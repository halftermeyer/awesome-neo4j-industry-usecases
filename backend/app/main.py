"""FastAPI application for the Neo4j Industry Use Cases Demo Suite."""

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


class AgaRunRequest(BaseModel):
    algorithm: str = "default"


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or load_settings()
    snapshots = SnapshotStore(cfg.snapshots_root)
    pool = Neo4jDemoPool(cfg, snapshots)
    aga = AgaSessionManager(cfg, snapshots)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        pool.connect()
        try:
            yield
        finally:
            pool.close()

    app = FastAPI(
        title="Neo4j Industry Use Cases Demo Suite API",
        version="1.0.0",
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
            "auraConnected": pool.is_live,
            "auraInstanceName": cfg.aura_instance_name or None,
            "agaConfigured": cfg.aga_configured,
            "agaMemory": cfg.aga_session_memory,
        }

    @app.get("/api/catalog")
    async def get_catalog() -> dict[str, Any]:
        return {
            **snapshots.get_catalog(),
            "runtime": {
                "mode": cfg.effective_mode,
                "auraConnected": pool.is_live,
                "agaConfigured": cfg.aga_configured,
                "agaMemory": cfg.aga_session_memory,
            },
        }

    @app.get("/api/use-cases/{use_case_id}")
    async def get_use_case(
        use_case_id: str,
        persona: str | None = Query(default=None),
        what_if: bool = Query(default=False),
    ) -> dict[str, Any]:
        data = pool.fetch_use_case_graph(use_case_id, persona=persona, what_if=what_if)
        if data is None:
            raise HTTPException(status_code=404, detail=f"Use case '{use_case_id}' not found")
        return data

    @app.post("/api/use-cases/{use_case_id}/what-if")
    async def run_what_if(use_case_id: str, body: WhatIfRequest) -> dict[str, Any]:
        res = pool.run_rollback_what_if(use_case_id, body.params)
        if res is None:
            raise HTTPException(status_code=404, detail=f"Use case '{use_case_id}' not found")
        return res

    @app.post("/api/use-cases/{use_case_id}/aga")
    async def run_aga(use_case_id: str, body: AgaRunRequest) -> dict[str, Any]:
        try:
            return await aga.run_algorithm(use_case_id, body.algorithm)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.get("/api/use-cases/{use_case_id}/aga/stream")
    async def stream_aga(use_case_id: str, algorithm: str = Query(default="default")) -> StreamingResponse:
        if snapshots.get_use_case_snapshot(use_case_id) is None:
            raise HTTPException(status_code=404, detail=f"Use case '{use_case_id}' not found")

        async def event_gen():
            async for ev in aga.stream_progress(use_case_id, algorithm):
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
