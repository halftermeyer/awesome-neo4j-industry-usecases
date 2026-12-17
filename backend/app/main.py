"""FastAPI application for the Neo4j Industry Use Cases Demo Suite.

Live Cypher execution runs on disposable per-use-case Neo4j (Relate / Enterprise) databases
(pure Cypher 25, no APOC, no RBAC/PBAC/ABAC). GDS calls go through the Python
`graphdatascience` client as a pass-through (disposable local DB or Aura Graph Analytics
standalone serverless sessions via Arrow/DataFrame `gds.graph.construct`).
"""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.aga_manager import AgaSessionManager
from app.catalog_loader import SnapshotStore
from app.config import Settings, load_settings
from app.neo4j_pool import Neo4jDemoPool


class WhatIfRequest(BaseModel):
    params: dict[str, Any] = {}


class ExecuteCypherRequest(BaseModel):
    cypher: str
    params: dict[str, Any] = {}
    resetBefore: bool = False
    dropAfter: bool | None = None


class AgaRunRequest(BaseModel):
    algorithm: str = "default"
    target: str = "auto"


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or load_settings()
    snapshots = SnapshotStore(cfg.snapshots_root)
    pool = Neo4jDemoPool(cfg, snapshots)
    aga = AgaSessionManager(cfg, snapshots, pool=pool)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        pool.connect()
        try:
            yield
        finally:
            pool.close()

    app = FastAPI(
        title="Neo4j Industry Use Cases Demo Suite API",
        version="2.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.settings = cfg
    app.state.snapshots = snapshots
    app.state.pool = pool
    app.state.aga = aga

    @app.get("/api/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "mode": cfg.effective_mode,
            "neo4jConnected": pool.is_live,
            "dbEngine": "relate-disposable",
            "activeDatabases": pool.active_databases,
            "agaConfigured": cfg.aga_configured,
            "agaMemory": cfg.aga_session_memory,
        }

    @app.get("/api/catalog")
    async def get_catalog() -> dict[str, Any]:
        return {
            **snapshots.get_catalog(),
            "runtime": {
                "mode": cfg.effective_mode,
                "neo4jConnected": pool.is_live,
                "dbEngine": "relate-disposable",
                "agaConfigured": cfg.aga_configured,
                "agaMemory": cfg.aga_session_memory,
            },
        }

    @app.get("/api/use-cases/{use_case_id}")
    async def get_use_case(
        use_case_id: str,
        what_if: bool = Query(default=False),
    ) -> dict[str, Any]:
        data = pool.fetch_use_case_graph(use_case_id, what_if=what_if)
        if data is None:
            raise HTTPException(status_code=404, detail=f"Use case '{use_case_id}' not found")
        return data

    @app.post("/api/use-cases/{use_case_id}/execute")
    async def execute_cypher(
        use_case_id: str, body: ExecuteCypherRequest
    ) -> dict[str, Any]:
        res = pool.execute_cypher(
            use_case_id,
            body.cypher,
            params=body.params,
            reset_before=body.resetBefore,
            drop_after=body.dropAfter,
        )
        if res is None:
            raise HTTPException(status_code=404, detail=f"Use case '{use_case_id}' not found")
        return res

    @app.post("/api/use-cases/{use_case_id}/reset")
    async def reset_database(use_case_id: str) -> dict[str, Any]:
        res = pool.ensure_seeded_database(use_case_id, reset=True)
        if res is None:
            raise HTTPException(status_code=404, detail=f"Use case '{use_case_id}' not found")
        return res

    @app.delete("/api/use-cases/{use_case_id}/database")
    async def drop_database(use_case_id: str) -> dict[str, Any]:
        res = pool.drop_database(use_case_id)
        if res is None:
            raise HTTPException(status_code=404, detail=f"Use case '{use_case_id}' not found")
        return res

    @app.post("/api/use-cases/{use_case_id}/what-if")
    async def run_what_if(use_case_id: str, body: WhatIfRequest) -> dict[str, Any]:
        res = pool.run_what_if(use_case_id, body.params)
        if res is None:
            raise HTTPException(status_code=404, detail=f"Use case '{use_case_id}' not found")
        return res

    @app.post("/api/use-cases/{use_case_id}/aga")
    @app.post("/api/use-cases/{use_case_id}/gds")
    async def run_aga(use_case_id: str, body: AgaRunRequest) -> dict[str, Any]:
        try:
            return await aga.run_algorithm(
                use_case_id, body.algorithm, target=body.target
            )
        except ValueError as exc:
            msg = str(exc)
            status_code = 404 if msg.startswith("Unknown use case:") else 400
            raise HTTPException(status_code=status_code, detail=msg) from exc

    @app.get("/api/use-cases/{use_case_id}/aga/stream")
    @app.get("/api/use-cases/{use_case_id}/gds/stream")
    async def stream_aga(
        use_case_id: str,
        algorithm: str = Query(default="default"),
        target: str = Query(default="auto"),
    ) -> StreamingResponse:
        if snapshots.get_use_case_snapshot(use_case_id) is None:
            raise HTTPException(status_code=404, detail=f"Use case '{use_case_id}' not found")

        async def event_gen():
            async for ev in aga.stream_progress(use_case_id, algorithm, target=target):
                yield f"data: {json.dumps(ev)}\n\n"

        return StreamingResponse(event_gen(), media_type="text/event-stream")

    @app.get("/api/aga/status")
    async def aga_status() -> dict[str, Any]:
        return aga.status()

    @app.delete("/api/aga/session")
    async def aga_teardown() -> dict[str, Any]:
        return await aga.teardown()

    return app


app = create_app()
