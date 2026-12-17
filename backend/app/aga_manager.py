"""GDS pass-through via the Python `graphdatascience` client.

Two live execution paths (both using the Python `graphdatascience` client):
  1. Disposable local/Relate DB (`GraphDataScience`): projects directly on the use case's
     disposable database, runs the GDS algorithm, and drops the projection.
  2. Aura Graph Analytics (AGA) standalone serverless session (`GdsSessions`): uploads the
     use case's graph over Arrow/DataFrame (`gds.graph.construct(name, nodes_df, rels_df)`),
     runs built-in GDS algorithms only, and drops the in-memory graph.

Constraint:
  - Only built-in GDS algorithms can run on AGA serverless sessions.
  - Custom Java Pregel JARs cannot run on AGA serverless and are explicitly rejected.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field
from typing import Any, AsyncIterator

from app.catalog_loader import SnapshotStore
from app.config import Settings
from app.neo4j_pool import Neo4jDemoPool

# Built-in GDS algorithms supported on Aura Graph Analytics (AGA) serverless sessions.
BUILTIN_AGA_ALGORITHMS: frozenset[str] = frozenset(
    {
        "pageRank",
        "wcc",
        "louvain",
        "leiden",
        "betweenness",
        "degree",
        "fastRP",
        "dagLongestPath",
        "nodeSimilarity",
        "kcore",
        "shortestPath",
        "node2vec",
        "triangleCount",
        "localClusteringCoefficient",
        "closeness",
        "harmonic",
    }
)

_ALGO_ALIASES: dict[str, str] = {
    "pagerank": "pageRank",
    "page_rank": "pageRank",
    "wcc": "wcc",
    "weaklyconnectedcomponents": "wcc",
    "louvain": "louvain",
    "leiden": "leiden",
    "betweenness": "betweenness",
    "degree": "degree",
    "fastrp": "fastRP",
    "fast_rp": "fastRP",
    "daglongestpath": "dagLongestPath",
    "dag.longestpath": "dagLongestPath",
    "nodesimilarity": "nodeSimilarity",
    "node_similarity": "nodeSimilarity",
    "kcore": "kcore",
    "shortestpath": "shortestPath",
    "dijkstra": "shortestPath",
    "node2vec": "node2vec",
    "trianglecount": "triangleCount",
}


def is_custom_pregel(algorithm: str) -> bool:
    low = algorithm.lower()
    return "pregel" in low or low.startswith("custom.") or low.endswith(".jar")


def resolve_algorithm_key(algorithm: str, snapshot: dict[str, Any]) -> str:
    """Resolve an explicit algorithm name or 'default' to a canonical GDS algorithm key."""
    candidate = algorithm.strip()
    if not candidate or candidate.lower() == "default":
        uc_algos = snapshot.get("useCase", {}).get("gdsAlgorithms") or []
        if uc_algos:
            candidate = str(uc_algos[0])
        else:
            candidate = str(snapshot.get("gds", {}).get("algorithm") or "pageRank")

    if is_custom_pregel(candidate):
        return candidate

    normalized = candidate.lower().replace(" ", "").replace("-", "").replace("_", "")
    if normalized in _ALGO_ALIASES:
        return _ALGO_ALIASES[normalized]

    # Match against known substrings for composite labels like "Louvain + Betweenness"
    for alias, canonical in _ALGO_ALIASES.items():
        if alias in normalized:
            return canonical

    return candidate


def build_arrow_dataframes(
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
) -> tuple[Any, Any, dict[int, str]]:
    """Convert graph node/edge tables into pandas DataFrames for `gds.graph.construct()`."""
    import pandas as pd

    id_to_int: dict[str, int] = {}
    int_to_id: dict[int, str] = {}
    node_rows: list[dict[str, Any]] = []
    for idx, node in enumerate(nodes):
        nid = str(node["id"])
        id_to_int[nid] = idx
        int_to_id[idx] = nid
        labels = node.get("labels") or ["Entity"]
        node_rows.append(
            {
                "nodeId": idx,
                "labels": list(labels) if isinstance(labels, (list, tuple)) else [str(labels)],
                "risk": float(node.get("risk", 0.0)),
            }
        )

    rel_rows: list[dict[str, Any]] = []
    for edge in edges:
        src = id_to_int.get(str(edge["source"]))
        tgt = id_to_int.get(str(edge["target"]))
        if src is None or tgt is None:
            continue
        rel_rows.append(
            {
                "sourceNodeId": src,
                "targetNodeId": tgt,
                "relationshipType": str(edge.get("type", "RELATED")),
                "weight": float(edge.get("weight", 1.0)),
            }
        )

    nodes_df = pd.DataFrame(node_rows)
    rels_df = pd.DataFrame(
        rel_rows,
        columns=["sourceNodeId", "targetNodeId", "relationshipType", "weight"],
    )
    return nodes_df, rels_df, int_to_id


def _run_gds_algorithm_on_client(
    gds: Any,
    graph_obj: Any,
    algo_key: str,
    int_to_id: dict[int, str] | None,
    nodes_by_id: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Run a built-in GDS algorithm via the Python `graphdatascience` client and return score rows."""
    if algo_key == "pageRank":
        df = gds.pageRank.stream(graph_obj)
        metric_col = "score"
    elif algo_key == "wcc":
        df = gds.wcc.stream(graph_obj)
        metric_col = "componentId"
    elif algo_key == "louvain":
        df = gds.louvain.stream(graph_obj)
        metric_col = "communityId"
    elif algo_key == "leiden":
        df = gds.leiden.stream(graph_obj)
        metric_col = "communityId"
    elif algo_key == "betweenness":
        df = gds.betweenness.stream(graph_obj)
        metric_col = "score"
    elif algo_key == "degree":
        df = gds.degree.stream(graph_obj)
        metric_col = "score"
    elif algo_key == "fastRP":
        df = gds.fastRP.stream(graph_obj, embeddingDimension=64)
        metric_col = "embedding"
    elif algo_key == "dagLongestPath":
        df = gds.dag.longestPath.stream(graph_obj, relationshipWeightProperty="weight")
        metric_col = "totalCost"
    elif algo_key == "nodeSimilarity":
        df = gds.nodeSimilarity.stream(graph_obj)
        metric_col = "similarity"
    elif algo_key == "kcore":
        df = gds.kcore.stream(graph_obj)
        metric_col = "coreValue"
    elif algo_key == "node2vec":
        df = gds.node2vec.stream(graph_obj, embeddingDimension=32)
        metric_col = "embedding"
    else:
        df = gds.pageRank.stream(graph_obj)
        metric_col = "score"

    rows = df.to_dict(orient="records") if hasattr(df, "to_dict") else list(df)
    scores_by_id: dict[str, dict[str, Any]] = {}
    for row in rows:
        raw_nid = row.get("nodeId", row.get("targetNode", row.get("node1")))
        if raw_nid is None:
            continue
        if int_to_id is not None and int(raw_nid) in int_to_id:
            nid = int_to_id[int(raw_nid)]
        else:
            nid = str(raw_nid)
        base = nodes_by_id.get(nid, {"id": nid, "title": nid, "community": 0, "centrality": 0.0, "risk": 0.0})
        entry = {
            "id": nid,
            "title": base.get("title", nid),
            "community": int(base.get("community", 0)),
            "centrality": float(base.get("centrality", 0.0)),
            "risk": float(base.get("risk", 0.0)),
        }
        val = row.get(metric_col)
        if metric_col in ("componentId", "communityId", "coreValue") and val is not None:
            entry["community"] = int(val)
        elif metric_col in ("score", "totalCost", "similarity") and val is not None:
            entry["centrality"] = round(float(val), 4)
        scores_by_id[nid] = entry

    if not scores_by_id:
        return [
            {
                "id": n["id"],
                "title": n.get("title", n["id"]),
                "community": int(n.get("community", 0)),
                "centrality": float(n.get("centrality", 0.0)),
                "risk": float(n.get("risk", 0.0)),
            }
            for n in nodes_by_id.values()
        ]
    return list(scores_by_id.values())


@dataclass
class CachedJobResult:
    payload: dict[str, Any]
    expires_at: float


@dataclass
class InFlightJob:
    event: asyncio.Event = field(default_factory=asyncio.Event)
    result: dict[str, Any] | None = None
    error: str | None = None


class AgaSessionManager:
    """Python `graphdatascience` pass-through for disposable local GDS and standalone AGA serverless."""

    def __init__(
        self,
        settings: Settings,
        snapshots: SnapshotStore,
        pool: Neo4jDemoPool | None = None,
    ) -> None:
        self.settings = settings
        self.snapshots = snapshots
        self.pool = pool
        self._session_lock = asyncio.Lock()
        self._semaphore = asyncio.Semaphore(settings.max_concurrent_aga_jobs)
        self._gds_session: Any = None
        self._session_state: str = "idle"
        self._session_created_at: float | None = None
        self._cache: dict[str, CachedJobResult] = {}
        self._in_flight: dict[str, InFlightJob] = {}
        self._total_coalesced_hits: int = 0
        self._total_jobs_executed: int = 0

    def status(self) -> dict[str, Any]:
        return {
            "configured": self.settings.aga_configured,
            "localGdsAvailable": bool(self.pool and self.pool.is_live),
            "mode": (
                "aga-serverless-arrow"
                if self.settings.aga_configured
                else "local-gds"
                if (self.pool and self.pool.is_live)
                else "offline-snapshot"
            ),
            "sessionName": self.settings.aga_pool_session_name,
            "memory": self.settings.aga_session_memory,
            "ttlMinutes": self.settings.aga_ttl_minutes,
            "state": self._session_state,
            "activeSince": self._session_created_at,
            "cachedResults": len(self._cache),
            "coalescedRequests": self._total_coalesced_hits,
            "jobsExecuted": self._total_jobs_executed,
            "maxConcurrentJobs": self.settings.max_concurrent_aga_jobs,
            "supportedAgaAlgorithms": sorted(BUILTIN_AGA_ALGORITHMS),
            "customPregelSupportedOnAga": False,
        }

    async def _ensure_aga_session(self) -> Any:
        """Create or reuse a standalone Aura Graph Analytics serverless session (no AuraDB attached)."""
        if not self.settings.aga_configured:
            return None
        async with self._session_lock:
            if self._gds_session is not None:
                return self._gds_session
            self._session_state = "provisioning"
            from datetime import timedelta
            from graphdatascience.session import (
                AuraAPICredentials,
                GdsSessions,
                SessionMemory,
            )

            cred_kwargs: dict[str, Any] = {}
            if self.settings.aura_tenant_id:
                cred_kwargs["project_id"] = self.settings.aura_tenant_id

            creds = AuraAPICredentials(
                self.settings.aura_api_client_id,
                self.settings.aura_api_client_secret,
                **cred_kwargs,
            )
            sessions = GdsSessions(api_credentials=creds)
            memory_enum = getattr(
                SessionMemory, self.settings.aga_session_memory, SessionMemory.m_4GB
            )
            create_kwargs: dict[str, Any] = {
                "session_name": self.settings.aga_pool_session_name,
                "memory": memory_enum,
                "ttl": timedelta(minutes=self.settings.aga_ttl_minutes),
            }
            if self.settings.aga_cloud_location:
                from graphdatascience.session import CloudLocation

                provider, _, region = self.settings.aga_cloud_location.partition(":")
                if provider and region:
                    create_kwargs["cloud_location"] = CloudLocation(
                        provider=provider, region=region
                    )

            self._gds_session = await asyncio.to_thread(
                sessions.get_or_create,
                **create_kwargs,
            )
            self._session_state = "ready"
            self._session_created_at = time.time()
            return self._gds_session

    def _run_on_aga_arrow_sync(
        self,
        gds_session: Any,
        use_case_id: str,
        algo_key: str,
        nodes: list[dict[str, Any]],
        edges: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        """Upload graph via Arrow/DataFrame (`gds.graph.construct`), run built-in algo, and drop."""
        nodes_df, rels_df, int_to_id = build_arrow_dataframes(nodes, edges)
        nodes_by_id = {str(n["id"]): n for n in nodes}
        graph_name = f"aga-{use_case_id}-{int(time.time() * 1000)}"
        G = gds_session.graph.construct(graph_name, nodes_df, rels_df)
        try:
            return _run_gds_algorithm_on_client(gds_session, G, algo_key, int_to_id, nodes_by_id)
        finally:
            try:
                G.drop()
            except Exception:
                pass

    def _run_on_local_disposable_sync(
        self,
        use_case_id: str,
        algo_key: str,
        snapshot: dict[str, Any],
    ) -> tuple[list[dict[str, Any]], str]:
        """Run GDS projection + built-in algorithm on the use case's disposable DB via GraphDataScience."""
        from graphdatascience import GraphDataScience

        assert self.pool is not None
        self.pool.ensure_seeded_database(use_case_id, reset=False)
        db_name = self.pool.db_name_for(use_case_id)
        nodes_by_id = {str(n["id"]): n for n in snapshot.get("nodes", [])}

        gds = GraphDataScience(
            self.settings.neo4j_uri,
            auth=(self.settings.neo4j_username, self.settings.neo4j_password),
            database=db_name,
        )
        graph_name = f"local-{use_case_id}-{int(time.time() * 1000)}"
        try:
            G, _ = gds.graph.project(
                graph_name,
                "DemoEntity",
                {"*": {"properties": {"weight": {"defaultValue": 1.0}}}},
            )
            try:
                scores = _run_gds_algorithm_on_client(gds, G, algo_key, None, nodes_by_id)
            finally:
                try:
                    G.drop()
                except Exception:
                    pass
        finally:
            try:
                gds.close()
            except Exception:
                pass
        return scores, db_name

    async def run_algorithm(
        self,
        use_case_id: str,
        algorithm: str = "default",
        target: str = "auto",
    ) -> dict[str, Any]:
        snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
        if snapshot is None:
            raise ValueError(f"Unknown use case: {use_case_id}")

        algo_key = resolve_algorithm_key(algorithm, snapshot)
        if target in ("aga", "auto") and is_custom_pregel(algo_key):
            raise ValueError(
                f"Algorithm '{algo_key}' requires a custom Java Pregel JAR, which cannot run on "
                "Aura Graph Analytics (AGA) serverless sessions. Only built-in GDS algorithms are supported."
            )
        if target == "aga" and algo_key not in BUILTIN_AGA_ALGORITHMS:
            raise ValueError(
                f"Algorithm '{algo_key}' is not a built-in AGA serverless GDS algorithm. "
                f"Supported: {sorted(BUILTIN_AGA_ALGORITHMS)}"
            )

        cache_key = f"{use_case_id}:{algo_key}:{target}"
        now = time.time()
        cached = self._cache.get(cache_key)
        if cached and cached.expires_at > now:
            self._total_coalesced_hits += 1
            return {**cached.payload, "cacheHit": True, "coalesced": True}

        if cache_key in self._in_flight:
            self._total_coalesced_hits += 1
            flight = self._in_flight[cache_key]
            await flight.event.wait()
            if flight.error:
                raise RuntimeError(flight.error)
            return {**(flight.result or {}), "coalesced": True}

        flight = InFlightJob()
        self._in_flight[cache_key] = flight

        try:
            async with self._semaphore:
                t0 = time.perf_counter()
                mode = "offline-precomputed"
                transport = "offline-snapshot"
                scores = [
                    {
                        "id": n["id"],
                        "title": n["title"],
                        "community": n["community"],
                        "centrality": n["centrality"],
                        "risk": n["risk"],
                    }
                    for n in snapshot["nodes"]
                ]

                use_aga = (
                    target == "aga"
                    or (target == "auto" and self.settings.aga_configured)
                )
                use_local = (
                    not use_aga
                    and (target == "local" or target == "auto")
                    and bool(self.pool and self.pool.is_live)
                )

                if use_aga and self.settings.aga_configured:
                    if algo_key not in BUILTIN_AGA_ALGORITHMS:
                        raise ValueError(
                            f"Algorithm '{algo_key}' is not a built-in AGA serverless GDS algorithm."
                        )
                    try:
                        gds_session = await self._ensure_aga_session()
                        if gds_session is not None:
                            exported = (
                                self.pool.export_graph_for_gds(use_case_id)
                                if self.pool is not None
                                else None
                            )
                            if exported is None:
                                nodes = [
                                    {
                                        "id": n["id"],
                                        "labels": [n["label"], *(n.get("extraLabels") or [])],
                                        "title": n.get("title", n["id"]),
                                        "risk": float(n.get("risk", 0.0)),
                                        "centrality": float(n.get("centrality", 0.0)),
                                        "community": int(n.get("community", 0)),
                                    }
                                    for n in snapshot["nodes"]
                                ]
                                edges = [
                                    {
                                        "source": e["source"],
                                        "target": e["target"],
                                        "type": e["type"],
                                        "weight": float(e.get("weight", 1.0)),
                                    }
                                    for e in snapshot["edges"]
                                ]
                            else:
                                nodes, edges = exported
                            scores = await asyncio.to_thread(
                                self._run_on_aga_arrow_sync,
                                gds_session,
                                use_case_id,
                                algo_key,
                                nodes,
                                edges,
                            )
                            mode = f"aga-serverless-arrow:{self.settings.aga_session_memory}"
                            transport = "arrow-dataframe (gds.graph.construct)"
                    except Exception as exc:
                        mode = f"offline-fallback ({type(exc).__name__})"
                elif use_local:
                    try:
                        scores, db_name = await asyncio.to_thread(
                            self._run_on_local_disposable_sync,
                            use_case_id,
                            algo_key,
                            snapshot,
                        )
                        mode = f"local-gds:{db_name}"
                        transport = "graphdatascience-python-client"
                    except Exception as exc:
                        mode = f"offline-fallback ({type(exc).__name__})"
                else:
                    await asyncio.sleep(0.08)

                elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                self._total_jobs_executed += 1
                result = {
                    "useCaseId": use_case_id,
                    "algorithm": snapshot.get("gds", {}).get("algorithm", algo_key),
                    "resolvedAlgorithm": algo_key,
                    "highlightMetric": snapshot.get("gds", {}).get("highlightMetric", "centrality"),
                    "topFindings": snapshot.get("gds", {}).get("topFindings", []),
                    "scores": scores,
                    "mode": mode,
                    "transport": transport,
                    "writeMode": "stream-only (Python graphdatascience pass-through)",
                    "elapsedMs": elapsed_ms,
                    "cacheHit": False,
                    "coalesced": False,
                }
                self._cache[cache_key] = CachedJobResult(
                    payload=result,
                    expires_at=time.time() + self.settings.aga_cache_ttl_seconds,
                )
                flight.result = result
                return result
        except Exception as exc:
            flight.error = str(exc)
            raise
        finally:
            flight.event.set()
            self._in_flight.pop(cache_key, None)

    async def stream_progress(
        self,
        use_case_id: str,
        algorithm: str = "default",
        target: str = "auto",
    ) -> AsyncIterator[dict[str, Any]]:
        yield {
            "stage": "session",
            "progress": 20,
            "message": (
                f"Acquiring AGA serverless session ({self.settings.aga_session_memory})"
                if self.settings.aga_configured
                else "Preparing Python graphdatascience client pass-through"
            ),
        }
        await asyncio.sleep(0.05)
        yield {
            "stage": "project",
            "progress": 50,
            "message": (
                "Uploading Arrow DataFrames via gds.graph.construct()"
                if self.settings.aga_configured
                else "Projecting disposable database graph via graphdatascience"
            ),
        }
        result = await self.run_algorithm(use_case_id, algorithm, target=target)
        yield {
            "stage": "stream",
            "progress": 85,
            "message": f"Streaming {result['algorithm']} scores",
        }
        await asyncio.sleep(0.04)
        yield {
            "stage": "complete",
            "progress": 100,
            "message": "Aura Graph Analytics complete",
            "result": result,
        }

    async def teardown(self) -> dict[str, Any]:
        async with self._session_lock:
            deleted = False
            if self._gds_session is not None:
                try:
                    await asyncio.to_thread(self._gds_session.delete)
                    deleted = True
                finally:
                    self._gds_session = None
            self._session_state = "idle"
            self._session_created_at = None
            self._cache.clear()
            return {"tornDown": deleted, "state": self._session_state, "cacheCleared": True}
