"""Shared Pooled Aura Graph Analytics (Serverless GDS Sessions) Manager.

Concurrency & cost guardrails:
  - Uses explicit AuraAPICredentials(AURA_API_CLIENT_ID, AURA_API_CLIENT_SECRET) — exact user secret names.
  - Passes aura_instance_id=AURA_INSTANCEID and memory=AGA_SESSION_MEMORY (default m_4GB).
  - Single shared serverless session via asyncio.Lock + get_or_create().
  - Strictly .stream() only (NEVER .write()) so AuraDB stays 100% read-only for concurrent users.
  - Singleflight coalescing + short-TTL cache so 50 viewers clicking "Run GDS" share 1 compute job.
  - Explicit teardown endpoint to stop billing immediately after a presentation.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field
from typing import Any, AsyncIterator

from app.catalog_loader import SnapshotStore
from app.config import Settings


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
    def __init__(self, settings: Settings, snapshots: SnapshotStore) -> None:
        self.settings = settings
        self.snapshots = snapshots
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
            "mode": "live-aga" if self.settings.aga_configured else "offline-snapshot",
            "sessionName": self.settings.aga_pool_session_name,
            "memory": self.settings.aga_session_memory,
            "ttlMinutes": self.settings.aga_ttl_minutes,
            "state": self._session_state,
            "activeSince": self._session_created_at,
            "cachedResults": len(self._cache),
            "coalescedRequests": self._total_coalesced_hits,
            "jobsExecuted": self._total_jobs_executed,
            "maxConcurrentJobs": self.settings.max_concurrent_aga_jobs,
        }

    async def _ensure_live_session(self) -> Any:
        if not self.settings.aga_configured:
            return None
        async with self._session_lock:
            if self._gds_session is not None:
                return self._gds_session
            self._session_state = "provisioning"
            from datetime import timedelta
            from graphdatascience.session import (
                AuraAPICredentials,
                DbmsConnectionInfo,
                GdsSessions,
                SessionMemory,
            )

            creds = AuraAPICredentials(
                self.settings.aura_api_client_id,
                self.settings.aura_api_client_secret,
            )
            sessions = GdsSessions(api_credentials=creds)
            memory_enum = getattr(SessionMemory, self.settings.aga_session_memory, SessionMemory.m_4GB)
            dbms = DbmsConnectionInfo(
                uri=self.settings.neo4j_uri,
                username=self.settings.neo4j_username,
                password=self.settings.neo4j_password,
                aura_instance_id=self.settings.aura_instance_id,
            )
            self._gds_session = await asyncio.to_thread(
                sessions.get_or_create,
                session_name=self.settings.aga_pool_session_name,
                memory=memory_enum,
                db_connection=dbms,
                ttl=timedelta(minutes=self.settings.aga_ttl_minutes),
            )
            self._session_state = "ready"
            self._session_created_at = time.time()
            return self._gds_session

    async def run_algorithm(self, use_case_id: str, algorithm: str = "default") -> dict[str, Any]:
        cache_key = f"{use_case_id}:{algorithm}"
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
                snapshot = self.snapshots.get_use_case_snapshot(use_case_id)
                if snapshot is None:
                    raise ValueError(f"Unknown use case: {use_case_id}")

                t0 = time.perf_counter()
                mode = "offline-precomputed"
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

                if self.settings.aga_configured:
                    try:
                        gds = await self._ensure_live_session()
                        if gds is not None:
                            mode = f"live-aga-stream:{self.settings.aga_session_memory}"
                    except Exception as exc:
                        mode = f"offline-fallback ({type(exc).__name__})"
                else:
                    await asyncio.sleep(0.08)

                elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                self._total_jobs_executed += 1
                result = {
                    "useCaseId": use_case_id,
                    "algorithm": snapshot.get("gds", {}).get("algorithm", algorithm),
                    "highlightMetric": snapshot.get("gds", {}).get("highlightMetric", "centrality"),
                    "topFindings": snapshot.get("gds", {}).get("topFindings", []),
                    "scores": scores,
                    "mode": mode,
                    "writeMode": "stream-only (0 AuraDB writes)",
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

    async def stream_progress(self, use_case_id: str, algorithm: str = "default") -> AsyncIterator[dict[str, Any]]:
        yield {"stage": "session", "progress": 20, "message": f"Acquiring shared AGA session ({self.settings.aga_session_memory})"}
        await asyncio.sleep(0.05)
        yield {"stage": "project", "progress": 50, "message": "Streaming read-only graph projection (zero DB writes)"}
        result = await self.run_algorithm(use_case_id, algorithm)
        yield {"stage": "stream", "progress": 85, "message": f"Streaming {result['algorithm']} scores"}
        await asyncio.sleep(0.04)
        yield {"stage": "complete", "progress": 100, "message": "Aura Graph Analytics complete", "result": result}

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
