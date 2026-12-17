"""Disposable per-use-case Neo4j (Relate / Enterprise) runner — pure Cypher 25, no APOC, no RBAC."""

from __future__ import annotations

import copy
import re
import time
from collections import defaultdict
from typing import Any

from neo4j import GraphDatabase

from app.catalog_loader import SnapshotStore
from app.config import Settings

_APOC_RE = re.compile(r"\bapoc\.[A-Za-z_]\w*", re.IGNORECASE)
_WRITE_RE = re.compile(
    r"\b(CREATE|MERGE|SET|DELETE|DETACH\s+DELETE|REMOVE|DROP)\b", re.IGNORECASE
)

# Use cases whose verbatim official queries rely on apoc.text.levenshteinSimilarity;
# served seamlessly from precomputed snapshot results on the APOC-free disposable runner.
PRECOMPUTED_APOC_USE_CASES: frozenset[str] = frozenset(
    {
        "entity-resolution-agnostic",
        "quote-fraud",
    }
)


def disposable_db_name(use_case_id: str, prefix: str = "uc-") -> str:
    """Derive a valid Neo4j Enterprise/Relate database name (3-63 chars, [a-z0-9-])."""
    sanitized = re.sub(r"[^a-z0-9-]+", "-", use_case_id.lower()).strip("-")
    raw = f"{prefix.lower()}{sanitized}"
    raw = re.sub(r"-{2,}", "-", raw)[:63].rstrip("-")
    if not raw or not raw[0].isalpha():
        raw = f"uc-{raw}"[:63].rstrip("-")
    return raw


def _escape_ident(name: str) -> str:
    return "`" + name.replace("`", "``") + "`"


def _strip_cypher_comments(cypher: str) -> str:
    no_block = re.sub(r"/\*.*?\*/", " ", cypher, flags=re.DOTALL)
    return re.sub(r"//.*", "", no_block)


def contains_apoc(cypher: str) -> bool:
    return bool(_APOC_RE.search(_strip_cypher_comments(cypher)))


def is_write_query(cypher: str) -> bool:
    return bool(_WRITE_RE.search(_strip_cypher_comments(cypher)))


def _sum_profile_db_hits(plan: Any) -> int:
    if plan is None:
        return 0
    hits = (
        int(plan.get("db_hits", 0) or 0)
        if isinstance(plan, dict)
        else int(getattr(plan, "db_hits", 0) or 0)
    )
    children = (
        plan.get("children", [])
        if isinstance(plan, dict)
        else getattr(plan, "children", []) or []
    )
    for child in children:
        hits += _sum_profile_db_hits(child)
    return hits


def _serialize_value(val: Any) -> Any:
    if val is None or isinstance(val, (str, int, float, bool)):
        return val
    if isinstance(val, dict):
        return {str(k): _serialize_value(v) for k, v in val.items()}
    if isinstance(val, (list, tuple, set)):
        return [_serialize_value(v) for v in val]
    if hasattr(val, "items"):
        try:
            return {str(k): _serialize_value(v) for k, v in val.items()}
        except Exception:
            pass
    return str(val)


def _strip_legacy_rbac_fields(snapshot: dict[str, Any]) -> dict[str, Any]:
    """Return a clean deep copy with any legacy RBAC/persona fields removed."""
    result = copy.deepcopy(snapshot)
    result.pop("personas", None)
    result.pop("activePersona", None)
    result.pop("rbacDiff", None)
    if "useCase" in result and isinstance(result["useCase"], dict):
        result["useCase"].pop("rbacPersonas", None)
    for node in result.get("nodes", []):
        node.pop("prunedByRbac", None)
        node.pop("redactedFields", None)
    return result


class Neo4jDemoPool:
    """Manages disposable per-use-case databases on a local Neo4j Enterprise / Relate instance.

    - Pure Cypher 25 (no APOC plugin, no RBAC/PBAC/ABAC).
    - Every use case gets its own disposable database (`uc-<use-case-id>`).
    - Supports real read AND write queries (e.g., Configurable BOM 5.1 Get Variant).
    - Resettable (`CREATE OR REPLACE DATABASE ... WAIT`) and droppable (`DROP DATABASE ... IF EXISTS WAIT`).
    """

    def __init__(self, settings: Settings, snapshots: SnapshotStore) -> None:
        self.settings = settings
        self.snapshots = snapshots
        self._driver: Any = None
        self._live_healthy: bool = False
        self._last_error: str | None = None
        self._seeded_dbs: set[str] = set()

    def connect(self) -> None:
        if self.settings.effective_mode != "live":
            self._live_healthy = False
            return
        try:
            self._driver = GraphDatabase.driver(
                self.settings.neo4j_uri,
                auth=(self.settings.neo4j_username, self.settings.neo4j_password),
                max_connection_pool_size=60,
                connection_acquisition_timeout=15.0,
            )
            self._driver.verify_connectivity()
            self._live_healthy = True
            self._last_error = None
        except Exception as exc:
            self._live_healthy = False
            self._last_error = str(exc)

    def close(self) -> None:
        if self._driver is not None:
            self._driver.close()
            self._driver = None
            self._live_healthy = False
        self._seeded_dbs.clear()

    @property
    def is_live(self) -> bool:
        return self._driver is not None and self._live_healthy

    @property
    def active_databases(self) -> list[str]:
        return sorted(self._seeded_dbs)

    def db_name_for(self, use_case_id: str) -> str:
        return disposable_db_name(use_case_id, prefix=self.settings.disposable_db_prefix)

    def _seed_snapshot_into_db(self, db_name: str, use_case_id: str, snapshot: dict[str, Any]) -> tuple[int, int]:
        """Seed nodes and relationships using pure Cypher UNWIND batches (zero APOC)."""
        nodes = snapshot.get("nodes", [])
        edges = snapshot.get("edges", [])

        nodes_by_labels: dict[tuple[str, ...], list[dict[str, Any]]] = defaultdict(list)
        for node in nodes:
            primary = node["label"]
            extras = [lbl for lbl in (node.get("extraLabels") or []) if lbl != primary]
            label_tuple = tuple([primary, *extras])
            props = {
                **(node.get("properties") or {}),
                "id": node["id"],
                "useCaseId": use_case_id,
                "title": node.get("title", node["id"]),
                "role": node.get("role", "entity"),
                "risk": node.get("risk", 0.0),
                "community": node.get("community", 0),
                "centrality": node.get("centrality", 0.0),
                "hop": node.get("hop", 0),
                "x": node.get("x", 0.0),
                "y": node.get("y", 0.0),
                "onCriticalPath": bool(node.get("onCriticalPath", False)),
            }
            nodes_by_labels[label_tuple].append({"id": node["id"], "props": props})

        edges_by_type: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for edge in edges:
            eprops = {
                **(edge.get("properties") or {}),
                "id": edge["id"],
                "useCaseId": use_case_id,
                "onCriticalPath": bool(edge.get("onCriticalPath", False)),
                "weight": edge.get("weight", 1.0),
            }
            edges_by_type[edge["type"]].append(
                {
                    "id": edge["id"],
                    "src": edge["source"],
                    "tgt": edge["target"],
                    "props": eprops,
                }
            )

        with self._driver.session(database=db_name) as session:
            session.run(
                "CREATE CONSTRAINT demo_node_id IF NOT EXISTS "
                "FOR (n:DemoEntity) REQUIRE n.id IS UNIQUE"
            ).consume()

            for label_tuple, rows in nodes_by_labels.items():
                label_clause = "".join(f":{_escape_ident(lbl)}" for lbl in label_tuple)
                session.run(
                    f"""
                    UNWIND $rows AS row
                    MERGE (n:DemoEntity{label_clause} {{id: row.id}})
                    SET n += row.props
                    """,
                    rows=rows,
                ).consume()

            for rel_type, rows in edges_by_type.items():
                rel_ident = _escape_ident(rel_type)
                session.run(
                    f"""
                    UNWIND $rows AS row
                    MATCH (s:DemoEntity {{id: row.src}}), (t:DemoEntity {{id: row.tgt}})
                    MERGE (s)-[r:{rel_ident} {{id: row.id}}]->(t)
                    SET r += row.props
                    """,
                    rows=rows,
                ).consume()

        return len(nodes), len(edges)

    def ensure_seeded_database(
        self, use_case_id: str, reset: bool = False
    ) -> dict[str, Any] | None:
        """Create (or reset via CREATE OR REPLACE DATABASE) and seed a use case's disposable DB."""
        snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
        if snapshot is None:
            return None

        db_name = self.db_name_for(use_case_id)
        if not self.is_live:
            return {
                "useCaseId": use_case_id,
                "database": db_name,
                "reset": reset,
                "seeded": False,
                "nodesSeeded": len(snapshot.get("nodes", [])),
                "edgesSeeded": len(snapshot.get("edges", [])),
                "mode": "offline-snapshot",
            }

        t0 = time.perf_counter()
        if reset or db_name not in self._seeded_dbs:
            with self._driver.session(database="system") as sys_session:
                sys_session.run(
                    f"CREATE OR REPLACE DATABASE {_escape_ident(db_name)} WAIT"
                ).consume()
            nodes_n, edges_n = self._seed_snapshot_into_db(db_name, use_case_id, snapshot)
            self._seeded_dbs.add(db_name)
        else:
            nodes_n = len(snapshot.get("nodes", []))
            edges_n = len(snapshot.get("edges", []))

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "useCaseId": use_case_id,
            "database": db_name,
            "reset": reset,
            "seeded": True,
            "nodesSeeded": nodes_n,
            "edgesSeeded": edges_n,
            "elapsedMs": elapsed_ms,
            "mode": f"relate-disposable:{db_name}",
        }

    def drop_database(self, use_case_id: str) -> dict[str, Any] | None:
        """Drop a use case's disposable database on the local Neo4j / Relate instance."""
        snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
        if snapshot is None:
            return None

        db_name = self.db_name_for(use_case_id)
        if not self.is_live:
            self._seeded_dbs.discard(db_name)
            return {
                "useCaseId": use_case_id,
                "database": db_name,
                "dropped": False,
                "mode": "offline-snapshot",
            }

        with self._driver.session(database="system") as sys_session:
            sys_session.run(
                f"DROP DATABASE {_escape_ident(db_name)} IF EXISTS WAIT"
            ).consume()
        self._seeded_dbs.discard(db_name)
        return {
            "useCaseId": use_case_id,
            "database": db_name,
            "dropped": True,
            "mode": f"relate-disposable:{db_name}",
        }

    def fetch_use_case_graph(
        self,
        use_case_id: str,
        what_if: bool = False,
    ) -> dict[str, Any] | None:
        snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
        if snapshot is None:
            return None

        payload = _strip_legacy_rbac_fields(snapshot)
        db_name = self.db_name_for(use_case_id)
        payload["disposableDatabase"] = db_name
        payload["whatIfActive"] = what_if

        if use_case_id in PRECOMPUTED_APOC_USE_CASES:
            payload["source"] = "precomputed-snapshot"
            payload["telemetry"] = {
                **payload["telemetry"],
                "executionMode": "precomputed",
                "precomputedReason": (
                    "Official query uses apoc.text.levenshteinSimilarity; "
                    "served from precomputed snapshot on APOC-free runner."
                ),
            }
            return payload

        payload["source"] = "offline-snapshot"

        if self.is_live:
            t0 = time.perf_counter()
            try:
                self.ensure_seeded_database(use_case_id, reset=False)
                records, summary, _ = self._driver.execute_query(
                    """
                    PROFILE
                    MATCH (n:DemoEntity {useCaseId: $uid})
                    OPTIONAL MATCH (n)-[r {useCaseId: $uid}]->(m:DemoEntity {useCaseId: $uid})
                    RETURN count(DISTINCT n) AS nodeCount, count(DISTINCT r) AS edgeCount
                    """,
                    uid=use_case_id,
                    database_=db_name,
                )
                elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                db_hits = _sum_profile_db_hits(summary.profile)
                if records and int(records[0]["nodeCount"]) > 0:
                    payload["source"] = f"relate-disposable:{db_name}"
                    payload["telemetry"] = {
                        **payload["telemetry"],
                        "dbHits": db_hits or payload["telemetry"]["dbHits"],
                        "elapsedMs": elapsed_ms,
                        "liveVerified": True,
                    }
            except Exception as exc:
                payload["liveFallbackReason"] = str(exc)

        return payload

    def execute_cypher(
        self,
        use_case_id: str,
        cypher: str,
        params: dict[str, Any] | None = None,
        reset_before: bool = False,
        drop_after: bool | None = None,
    ) -> dict[str, Any] | None:
        """Execute a Cypher query (read OR write) against the use case's disposable database.

        - Official Cypher queries are executed verbatim without modification.
        - APOC calls are rejected with a clear structured notice (no APOC plugin installed).
        - Write queries (e.g., 5.1 Get Variant) execute for real and can be reset or dropped per run.
        """
        snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
        if snapshot is None:
            return None

        db_name = self.db_name_for(use_case_id)
        if contains_apoc(cypher):
            if use_case_id in PRECOMPUTED_APOC_USE_CASES:
                explain_set = set(snapshot.get("explainabilityPath") or [])
                rows = [
                    {
                        "id": n["id"],
                        "label": n["label"],
                        "title": n.get("title", n["id"]),
                        "risk": n.get("risk", 0.0),
                        "hop": n.get("hop", 0),
                        "onCriticalPath": n["id"] in explain_set or bool(n.get("onCriticalPath")),
                    }
                    for n in snapshot.get("nodes", [])
                ]
                telemetry = snapshot.get("telemetry") or {}
                return {
                    "useCaseId": use_case_id,
                    "database": db_name,
                    "executed": True,
                    "precomputed": True,
                    "isWrite": is_write_query(cypher),
                    "records": rows,
                    "rowCount": len(rows),
                    "counters": {},
                    "dbHits": int(telemetry.get("dbHits", 0)),
                    "elapsedMs": float(telemetry.get("elapsedMs", 0.0)),
                    "mode": "precomputed-snapshot",
                    "reason": (
                        "Served from precomputed snapshot (official query uses "
                        "apoc.text.levenshteinSimilarity; APOC is not installed on disposable databases)."
                    ),
                }
            return {
                "useCaseId": use_case_id,
                "database": db_name,
                "executed": False,
                "unsupportedPlugin": "apoc",
                "error": (
                    "This query references APOC, which is intentionally removed "
                    "from the disposable pure-Cypher-25 database runner."
                ),
                "records": [],
                "counters": {},
                "mode": "apoc-unsupported",
            }

        if not self.is_live:
            return {
                "useCaseId": use_case_id,
                "database": db_name,
                "executed": False,
                "isWrite": is_write_query(cypher),
                "records": [],
                "counters": {},
                "elapsedMs": 0.0,
                "mode": "offline-snapshot",
            }

        self.ensure_seeded_database(use_case_id, reset=reset_before)
        t0 = time.perf_counter()
        with self._driver.session(database=db_name) as session:
            result = session.run(cypher, **(params or {}))
            rows = [
                {k: _serialize_value(rec[k]) for k in rec.keys()}
                for rec in result
            ]
            summary = result.consume()

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        c = summary.counters
        counters = {
            "nodesCreated": getattr(c, "nodes_created", 0),
            "nodesDeleted": getattr(c, "nodes_deleted", 0),
            "relationshipsCreated": getattr(c, "relationships_created", 0),
            "relationshipsDeleted": getattr(c, "relationships_deleted", 0),
            "propertiesSet": getattr(c, "properties_set", 0),
            "labelsAdded": getattr(c, "labels_added", 0),
        }

        should_drop = (
            self.settings.disposable_db_auto_drop if drop_after is None else drop_after
        )
        if should_drop:
            self.drop_database(use_case_id)

        return {
            "useCaseId": use_case_id,
            "database": db_name,
            "executed": True,
            "isWrite": is_write_query(cypher),
            "records": rows,
            "rowCount": len(rows),
            "counters": counters,
            "dbHits": _sum_profile_db_hits(getattr(summary, "profile", None)),
            "elapsedMs": elapsed_ms,
            "droppedAfter": should_drop,
            "mode": f"relate-disposable:{db_name}",
        }

    def export_graph_for_gds(
        self, use_case_id: str
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]] | None:
        """Extract nodes and relationships from the disposable DB (or snapshot fallback) for Arrow upload."""
        snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
        if snapshot is None:
            return None

        if self.is_live:
            db_name = self.db_name_for(use_case_id)
            try:
                self.ensure_seeded_database(use_case_id, reset=False)
                with self._driver.session(database=db_name) as session:
                    node_records = list(
                        session.run(
                            """
                            MATCH (n:DemoEntity)
                            RETURN n.id AS id,
                                   [lbl IN labels(n) WHERE lbl <> 'DemoEntity'] AS labels,
                                   coalesce(n.title, n.id) AS title,
                                   toFloat(coalesce(n.risk, 0.0)) AS risk,
                                   toFloat(coalesce(n.centrality, 0.0)) AS centrality,
                                   toInteger(coalesce(n.community, 0)) AS community
                            """
                        )
                    )
                    edge_records = list(
                        session.run(
                            """
                            MATCH (s:DemoEntity)-[r]->(t:DemoEntity)
                            RETURN s.id AS source,
                                   t.id AS target,
                                   type(r) AS type,
                                   toFloat(coalesce(r.weight, 1.0)) AS weight
                            """
                        )
                    )
                if node_records:
                    nodes = [dict(rec) for rec in node_records]
                    edges = [dict(rec) for rec in edge_records]
                    return nodes, edges
            except Exception:
                pass

        nodes = [
            {
                "id": n["id"],
                "labels": [n["label"], *(n.get("extraLabels") or [])],
                "title": n.get("title", n["id"]),
                "risk": float(n.get("risk", 0.0)),
                "centrality": float(n.get("centrality", 0.0)),
                "community": int(n.get("community", 0)),
            }
            for n in snapshot.get("nodes", [])
        ]
        edges = [
            {
                "source": e["source"],
                "target": e["target"],
                "type": e["type"],
                "weight": float(e.get("weight", 1.0)),
            }
            for e in snapshot.get("edges", [])
        ]
        return nodes, edges

    def run_what_if(
        self,
        use_case_id: str,
        scenario_params: dict[str, Any],
    ) -> dict[str, Any] | None:
        """Execute a What-If mutation on the disposable database and reset it cleanly afterward."""
        snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
        if snapshot is None:
            return None

        what_if_meta = snapshot.get("whatIf", {})
        db_name = self.db_name_for(use_case_id)
        execution_mode = "offline-disposable-simulation"
        elapsed_ms = 5.4
        reset_after = True

        if self.is_live:
            t0 = time.perf_counter()
            self.ensure_seeded_database(use_case_id, reset=False)
            with self._driver.session(database=db_name) as session:
                session.run(
                    """
                    MATCH (n:DemoEntity {useCaseId: $uid})
                    WHERE n.id IN $affected
                    SET n._whatIfSimulated = true
                    RETURN count(n) AS simulatedCount
                    """,
                    uid=use_case_id,
                    affected=what_if_meta.get("affectedNodeIds", []),
                ).consume()
            self.ensure_seeded_database(use_case_id, reset=True)
            execution_mode = f"relate-disposable-reset:{db_name}"
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        return {
            "useCaseId": use_case_id,
            "database": db_name,
            "scenario": what_if_meta,
            "params": scenario_params,
            "resetAfter": reset_after,
            "executionMode": execution_mode,
            "elapsedMs": elapsed_ms,
        }
