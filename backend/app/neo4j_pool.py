"""Multi-user Neo4j Bolt Driver Pool with READ routing, PROFILE parsing, RBAC diffing, and ACID tx.rollback()."""

from __future__ import annotations

import copy
import time
from typing import Any

from neo4j import GraphDatabase, RoutingControl

from app.catalog_loader import SnapshotStore
from app.config import Settings


def _sum_profile_db_hits(plan: Any) -> int:
    if plan is None:
        return 0
    hits = int(plan.get("db_hits", 0) or 0) if isinstance(plan, dict) else int(getattr(plan, "db_hits", 0) or 0)
    children = plan.get("children", []) if isinstance(plan, dict) else getattr(plan, "children", []) or []
    for child in children:
        hits += _sum_profile_db_hits(child)
    return hits


def apply_persona_view(snapshot: dict[str, Any], persona: str | None) -> dict[str, Any]:
    """Apply RBAC/PBAC/ABAC persona redaction & sub-graph pruning and attach explicit visual diff metadata."""
    result = copy.deepcopy(snapshot)
    personas_map = result.get("personas", {})
    if not persona or persona not in personas_map:
        active_persona = next(iter(personas_map.keys()), "default_reader")
    else:
        active_persona = persona

    rule = personas_map.get(active_persona, {"redactedProperties": {}, "prunedNodeIds": [], "summary": ""})
    redacted_map: dict[str, list[str]] = rule.get("redactedProperties", {})
    pruned_set = set(rule.get("prunedNodeIds", []))

    redacted_field_count = 0
    redacted_node_count = 0
    for node in result["nodes"]:
        nid = node["id"]
        node["prunedByRbac"] = nid in pruned_set
        matched_keys: list[str] = []
        for lookup in [nid, node.get("label", ""), *(node.get("extraLabels") or [])]:
            if lookup and lookup in redacted_map:
                for k in redacted_map[lookup]:
                    if k not in matched_keys:
                        matched_keys.append(k)
        applied_keys: list[str] = []
        for k in matched_keys:
            if k in node["properties"]:
                node["properties"][k] = "[REDACTED BY NEO4J RBAC]"
                applied_keys.append(k)
                redacted_field_count += 1
        node["redactedFields"] = applied_keys
        if applied_keys:
            redacted_node_count += 1

    result["activePersona"] = active_persona
    result["rbacDiff"] = {
        "persona": active_persona,
        "summary": rule.get("summary", ""),
        "prunedNodeIds": sorted(pruned_set),
        "prunedNodeCount": len(pruned_set),
        "redactedNodeCount": redacted_node_count,
        "redactedFieldCount": redacted_field_count,
    }
    return result


class Neo4jDemoPool:
    """Manages read-only Bolt pools for live Aura Business Critical with automatic offline fallback."""

    def __init__(self, settings: Settings, snapshots: SnapshotStore) -> None:
        self.settings = settings
        self.snapshots = snapshots
        self._driver: Any = None
        self._live_healthy: bool = False
        self._last_error: str | None = None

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

    @property
    def is_live(self) -> bool:
        return self._driver is not None and self._live_healthy

    def fetch_use_case_graph(
        self,
        use_case_id: str,
        persona: str | None = None,
        what_if: bool = False,
    ) -> dict[str, Any] | None:
        snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
        if snapshot is None:
            return None

        payload = apply_persona_view(snapshot, persona)
        payload["source"] = "offline-snapshot"
        payload["whatIfActive"] = what_if

        if self.is_live and snapshot["useCase"].get("isFlagship"):
            db_name = snapshot["useCase"]["database"]
            t0 = time.perf_counter()
            try:
                records, summary, _ = self._driver.execute_query(
                    """
                    PROFILE
                    MATCH (n:DemoEntity {useCaseId: $uid})
                    OPTIONAL MATCH (n)-[r {useCaseId: $uid}]->(m:DemoEntity {useCaseId: $uid})
                    RETURN count(DISTINCT n) AS nodeCount, count(DISTINCT r) AS edgeCount
                    """,
                    uid=use_case_id,
                    database_=db_name,
                    routing_=RoutingControl.READ,
                )
                elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                db_hits = _sum_profile_db_hits(summary.profile)
                if records and int(records[0]["nodeCount"]) > 0:
                    payload["source"] = f"aura-live:{db_name}"
                    payload["telemetry"] = {
                        **payload["telemetry"],
                        "dbHits": db_hits or payload["telemetry"]["dbHits"],
                        "elapsedMs": elapsed_ms,
                        "liveVerified": True,
                    }
            except Exception as exc:
                payload["liveFallbackReason"] = str(exc)

        return payload

    def run_rollback_what_if(
        self,
        use_case_id: str,
        scenario_params: dict[str, Any],
    ) -> dict[str, Any] | None:
        """Execute a What-If simulation with strict ACID rollback isolation (zero persistent DB writes).

        In live Aura mode, executes inside `session.begin_transaction()` and unconditionally calls
        `tx.rollback()` in a `finally:` block so concurrent viewers never see another viewer's sandbox.
        """
        snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
        if snapshot is None:
            return None

        what_if_meta = snapshot.get("whatIf", {})
        rolled_back = True
        execution_mode = "offline-rollback-simulation"
        elapsed_ms = 5.4

        if self.is_live and snapshot["useCase"].get("isFlagship"):
            db_name = snapshot["useCase"]["database"]
            t0 = time.perf_counter()
            with self._driver.session(database=db_name) as session:
                tx = session.begin_transaction()
                try:
                    tx.run(
                        """
                        MATCH (n:DemoEntity {useCaseId: $uid})
                        WHERE n.id IN $affected
                        SET n._sandboxWhatIf = true
                        RETURN count(n) AS simulatedCount
                        """,
                        uid=use_case_id,
                        affected=what_if_meta.get("affectedNodeIds", []),
                    ).consume()
                    execution_mode = f"aura-acid-rollback:{db_name}"
                finally:
                    tx.rollback()
                    rolled_back = True
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        return {
            "useCaseId": use_case_id,
            "scenario": what_if_meta,
            "params": scenario_params,
            "rolledBack": rolled_back,
            "persistedWrites": 0,
            "executionMode": execution_mode,
            "elapsedMs": elapsed_ms,
        }
