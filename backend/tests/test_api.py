"""Comprehensive pytest suite for Neo4j Industry Use Cases Demo Suite backend."""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import load_settings
from app.main import create_app


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    for key in [
        "NEO4J_URI",
        "NEO4J_USERNAME",
        "NEO4J_PASSWORD",
        "AURA_API_CLIENT_ID",
        "AURA_API_CLIENT_SECRET",
        "AURA_INSTANCEID",
        "AURA_INSTANCENAME",
        "AGA_SESSION_MEMORY",
    ]:
        monkeypatch.delenv(key, raising=False)
    app = create_app(load_settings())
    with TestClient(app) as c:
        yield c


def test_exact_env_var_names_and_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NEO4J_URI", "neo4j+s://demo.databases.neo4j.io")
    monkeypatch.setenv("NEO4J_USERNAME", "neo4j")
    monkeypatch.setenv("NEO4J_PASSWORD", "super-secret-password-16chars")
    monkeypatch.setenv("AURA_API_CLIENT_ID", "cid-123")
    monkeypatch.setenv("AURA_API_CLIENT_SECRET", "csec-456")
    monkeypatch.setenv("AURA_INSTANCEID", "inst-789")
    monkeypatch.setenv("AURA_INSTANCENAME", "awesome-industry-demos")
    monkeypatch.setenv("AGA_SESSION_MEMORY", "m_8GB")

    cfg = load_settings()
    assert cfg.aura_db_configured is True
    assert cfg.aga_configured is True
    assert cfg.effective_mode == "live"
    assert cfg.aura_instance_id == "inst-789"
    assert cfg.aura_instance_name == "awesome-industry-demos"
    assert cfg.aga_session_memory == "m_8GB"


def test_offline_mode_when_env_unset(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["mode"] == "offline"
    assert body["auraConnected"] is False
    assert body["agaConfigured"] is False
    assert body["agaMemory"] == "m_4GB"


def test_catalog_contains_all_37_use_cases_and_8_flagships(client: TestClient) -> None:
    resp = client.get("/api/catalog")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["useCases"]) == 37
    assert len(data["industries"]) == 6
    assert len(data["databases"]) == 9
    assert len(data["playlists"]) == 5
    flagships = [uc for uc in data["useCases"] if uc["isFlagship"]]
    assert len(flagships) == 8
    assert len(data["atlas"]["nodes"]) == 1 + 6 + 37


def test_every_single_use_case_loads_cleanly(client: TestClient) -> None:
    catalog = client.get("/api/catalog").json()
    for uc in catalog["useCases"]:
        resp = client.get(f"/api/use-cases/{uc['id']}")
        assert resp.status_code == 200, f"Failed for {uc['id']}"
        payload = resp.json()
        assert len(payload["nodes"]) >= 12
        assert len(payload["edges"]) >= 12
        assert payload["rootId"]


def test_rbac_redaction_and_abac_pruning_diffs(client: TestClient) -> None:
    # 1. Property-level RBAC redaction on ATO Fraud
    tier1 = client.get("/api/use-cases/account-takeover-fraud?persona=fraud_tier1").json()
    assert tier1["rbacDiff"]["redactedFieldCount"] >= 10
    assert tier1["rbacDiff"]["prunedNodeCount"] == 0
    sarah = next(n for n in tier1["nodes"] if n["id"] == "cust_sarah")
    assert sarah["properties"]["ssn"] == "[REDACTED BY NEO4J RBAC]"

    # 2. Label-level PBAC pruning on Unified Quality Graph
    supplier = client.get("/api/use-cases/unified-quality-graph?persona=supplier_portal").json()
    assert supplier["rbacDiff"]["prunedNodeCount"] == 4
    assert "comp_772" in supplier["rbacDiff"]["prunedNodeIds"]

    # 3. Native ABAC User-Tag pruning on Attack Path Analysis
    abac = client.get("/api/use-cases/attack-path-analysis?persona=app_owner_abac").json()
    assert abac["rbacDiff"]["prunedNodeCount"] == 2
    assert set(abac["rbacDiff"]["prunedNodeIds"]) == {"ci_analytics", "ci_hr"}

    # 4. Sub-graph classification PBAC pruning on Effective Access Analysis
    ext = client.get("/api/use-cases/effective-access-analysis?persona=contractor_restricted").json()
    assert ext["rbacDiff"]["prunedNodeCount"] == 2
    assert set(ext["rbacDiff"]["prunedNodeIds"]) == {"res_erp", "res_ma"}


def test_what_if_acid_rollback_has_zero_persisted_writes(client: TestClient) -> None:
    resp = client.post(
        "/api/use-cases/process-monitoring-cpa/what-if",
        json={"params": {"delayHours": 6}},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["rolledBack"] is True
    assert body["persistedWrites"] == 0
    assert "st_module" in body["scenario"]["affectedNodeIds"]


def test_aga_singleflight_coalescing_and_teardown(client: TestClient) -> None:
    # Run 8 concurrent requests against the same AGA manager -> should execute only 1 job, coalesce 7
    aga = client.app.state.aga

    async def _burst():
        return await asyncio.gather(
            *[aga.run_algorithm("ubo-company-ownership", "default") for _ in range(8)]
        )

    results = asyncio.run(_burst())
    assert len(results) == 8
    status = client.get("/api/aga/status").json()
    assert status["jobsExecuted"] == 1
    assert status["coalescedRequests"] >= 7

    # SSE stream works cleanly
    sse = client.get("/api/use-cases/ubo-company-ownership/aga/stream")
    assert sse.status_code == 200
    assert "Aura Graph Analytics complete" in sse.text

    # Teardown clears cache & resets state
    td = client.delete("/api/aga/session").json()
    assert td["cacheCleared"] is True
    assert td["state"] == "idle"
