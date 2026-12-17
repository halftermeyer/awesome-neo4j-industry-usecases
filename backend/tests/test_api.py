"""Comprehensive pytest suite for Neo4j Industry Use Cases Demo Suite backend."""

from __future__ import annotations

import asyncio
import sys
import types
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.aga_manager import BUILTIN_AGA_ALGORITHMS, is_custom_pregel, resolve_algorithm_key
from app.config import load_settings
from app.main import create_app
from app.neo4j_pool import contains_apoc, disposable_db_name, is_write_query


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    for key in [
        "NEO4J_URI",
        "NEO4J_USERNAME",
        "NEO4J_PASSWORD",
        "RELATE_NEO4J_URI",
        "RELATE_NEO4J_USERNAME",
        "RELATE_NEO4J_PASSWORD",
        "AURA_API_CLIENT_ID",
        "AURA_API_CLIENT_SECRET",
        "AURA_TENANT_ID",
        "AGA_CLOUD_LOCATION",
        "AGA_SESSION_MEMORY",
        "DISPOSABLE_DB_PREFIX",
        "DISPOSABLE_DB_AUTO_DROP",
    ]:
        monkeypatch.delenv(key, raising=False)
    app = create_app(load_settings())
    with TestClient(app) as c:
        yield c


def test_env_var_names_and_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("NEO4J_URI", "bolt://localhost:7687")
    monkeypatch.setenv("NEO4J_USERNAME", "neo4j")
    monkeypatch.setenv("NEO4J_PASSWORD", "local-relate-password")
    monkeypatch.setenv("AURA_API_CLIENT_ID", "cid-123")
    monkeypatch.setenv("AURA_API_CLIENT_SECRET", "csec-456")
    monkeypatch.setenv("AURA_TENANT_ID", "tenant-789")
    monkeypatch.setenv("AGA_CLOUD_LOCATION", "gcp:europe-west1")
    monkeypatch.setenv("AGA_SESSION_MEMORY", "m_8GB")
    monkeypatch.setenv("DISPOSABLE_DB_PREFIX", "demo-")
    monkeypatch.setenv("DISPOSABLE_DB_AUTO_DROP", "true")

    cfg = load_settings()
    assert cfg.local_db_configured is True
    assert cfg.aga_configured is True
    assert cfg.effective_mode == "live"
    assert cfg.aura_tenant_id == "tenant-789"
    assert cfg.aga_cloud_location == "gcp:europe-west1"
    assert cfg.aga_session_memory == "m_8GB"
    assert cfg.disposable_db_prefix == "demo-"
    assert cfg.disposable_db_auto_drop is True


def test_aga_configured_independently_of_local_db(monkeypatch: pytest.MonkeyPatch) -> None:
    """Aura is used ONLY for AGA serverless sessions and does not require an AuraDB URI."""
    for key in ["NEO4J_URI", "NEO4J_USERNAME", "NEO4J_PASSWORD", "RELATE_NEO4J_URI"]:
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("AURA_API_CLIENT_ID", "cid-aga")
    monkeypatch.setenv("AURA_API_CLIENT_SECRET", "csec-aga")

    cfg = load_settings()
    assert cfg.local_db_configured is False
    assert cfg.aga_configured is True
    assert cfg.effective_mode == "offline"


def test_offline_mode_when_env_unset(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["mode"] == "offline"
    assert body["neo4jConnected"] is False
    assert body["dbEngine"] == "relate-disposable"
    assert body["agaConfigured"] is False
    assert body["agaMemory"] == "m_4GB"


def test_catalog_contains_all_37_flagship_use_cases_and_no_rbac(client: TestClient) -> None:
    resp = client.get("/api/catalog")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["useCases"]) == 37
    assert len(data["industries"]) == 6
    assert len(data["databases"]) == 9
    assert len(data["playlists"]) == 4
    assert all(pl["id"] != "zero-trust-rbac" for pl in data["playlists"])
    flagships = [uc for uc in data["useCases"] if uc["isFlagship"]]
    assert len(flagships) == 37
    assert len(data["atlas"]["nodes"]) == 1 + 6 + 37

    for uc in data["useCases"]:
        assert "rbacPersonas" not in uc
        assert "G" not in (uc.get("pillars") or [])


def test_every_single_use_case_meets_flagship_quality_gate(client: TestClient) -> None:
    """Quality gate across all 37 use cases:
    - Unique, non-boilerplate seeded graph & snapshot (no '#01'/'#02' placeholder titles)
    - Valid connected multi-hop explainabilityPath (length >= 3)
    - Canonical supertype extraLabels on seeded nodes
    - No RBAC/PBAC/ABAC persona scaffolding
    - Deterministic disposable database name (`uc-<id>`)
    - Official neo4j.com/developer/industry-use-cases/ docUrl
    - Every relationship type in catalog relationships is a valid non-boolean string
    """
    import re

    catalog = client.get("/api/catalog").json()
    seen_root_titles: set[str] = set()
    seen_db_names: set[str] = set()

    for uc in catalog["useCases"]:
        uid = uc["id"]
        # 1. Official Neo4j docs URL
        assert uc.get("docUrl", "").startswith(
            "https://neo4j.com/developer/industry-use-cases/"
        ), f"Invalid docUrl for {uid}: {uc.get('docUrl')}"

        # 2. Complete 4-beat narrative
        narr = uc.get("narrative", {})
        for beat in ("hook", "discoveryPrompt", "ahaMoment", "businessTakeaway"):
            assert narr.get(beat), f"Missing narrative.{beat} for {uid}"

        # 3. Clean string relationship types (no YAML boolean True bugs)
        for rel in uc.get("relationships", []):
            assert isinstance(rel, str) and rel.isupper(), f"Invalid rel {rel!r} in {uid}"

        # 4. Rich non-boilerplate graph payload with disposable DB & no RBAC
        resp = client.get(f"/api/use-cases/{uid}")
        assert resp.status_code == 200, f"Failed for {uid}"
        payload = resp.json()
        assert "personas" not in payload
        assert "rbacDiff" not in payload
        assert "activePersona" not in payload

        db_name = payload.get("disposableDatabase")
        assert db_name == disposable_db_name(uid)
        assert 3 <= len(db_name) <= 63
        assert db_name not in seen_db_names
        seen_db_names.add(db_name)

        nodes = payload["nodes"]
        edges = payload["edges"]
        assert len(nodes) >= 12, f"{uid} has too few nodes ({len(nodes)})"
        assert len(edges) >= 11, f"{uid} has too few edges ({len(edges)})"
        assert payload["rootId"]

        node_by_id = {n["id"]: n for n in nodes}
        assert payload["rootId"] in node_by_id, f"rootId missing in nodes for {uid}"

        root_title = node_by_id[payload["rootId"]]["title"]
        assert root_title not in seen_root_titles, f"Duplicate root title {root_title} in {uid}"
        seen_root_titles.add(root_title)

        for n in nodes:
            assert not re.search(r" #\d{2}$", n["title"]), f"Placeholder node title in {uid}: {n['title']}"
            assert "prunedByRbac" not in n
            assert "redactedFields" not in n

        # 5. Valid connected multi-hop explainabilityPath (length >= 3)
        epath = payload.get("explainabilityPath") or []
        assert len(epath) >= 3, f"{uid} explainabilityPath too short: {epath}"
        adj: set[tuple[str, str]] = set()
        for e in edges:
            adj.add((e["source"], e["target"]))
            adj.add((e["target"], e["source"]))
        for nid in epath:
            assert nid in node_by_id, f"{uid} explainabilityPath node {nid} missing"
        for u, v in zip(epath, epath[1:]):
            assert (u, v) in adj, f"{uid} explainabilityPath edge ({u} -> {v}) not connected in graph"

        # 6. Canonical supertype extraLabels present on seeded nodes
        labeled_count = sum(1 for n in nodes if n.get("extraLabels"))
        assert labeled_count >= len(nodes) // 2, f"{uid} missing canonical supertype extraLabels"

        # 7. Cypher query schema alignment: every explicit :Label and [:REL_TYPE] in cypherQuery exists in seeded graph
        seeded_labels = {n["label"] for n in nodes}
        for n in nodes:
            seeded_labels.update(n.get("extraLabels") or [])
        seeded_rels = {e["type"] for e in edges}

        cypher_no_comments = re.sub(r"//.*", "", uc.get("cypherQuery", ""))
        cypher_no_when = re.sub(r"\bWHEN\s+\w+:\w+", "", cypher_no_comments)
        found_labels: set[str] = set()
        for m in re.finditer(r"\([^)]*\)", cypher_no_when):
            seg = re.sub(r"\{[^}]*\}", "", m.group(0))
            for lm in re.finditer(r":([A-Z][A-Za-z0-9_]*)", seg):
                found_labels.add(lm.group(1))
        for lm in re.finditer(r"\bWHERE\s+[a-zA-Z_]\w*:([A-Z][A-Za-z0-9_]*)", cypher_no_when):
            found_labels.add(lm.group(1))
        for lbl in sorted(found_labels):
            assert lbl in seeded_labels, (
                f"{uid} cypherQuery references label :{lbl} missing from seeded graph ({sorted(seeded_labels)})"
            )

        found_rels: set[str] = set()
        for m in re.finditer(r"\[[^\]]*\]", cypher_no_comments):
            seg = re.sub(r"\{[^}]*\}", "", m.group(0))
            for rm in re.finditer(r"[:|]([A-Z][A-Z0-9_]*)", seg):
                found_rels.add(rm.group(1))
        for rtype in sorted(found_rels):
            assert rtype in seeded_rels, (
                f"{uid} cypherQuery references rel :{rtype} missing from seeded graph ({sorted(seeded_rels)})"
            )


def test_disposable_db_lifecycle_and_apoc_rejection(client: TestClient) -> None:
    # Reset endpoint (offline returns structured status with disposable DB name)
    reset_resp = client.post("/api/use-cases/configurable-bom/reset")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["database"] == "uc-configurable-bom"
    assert reset_resp.json()["reset"] is True

    # Drop endpoint
    drop_resp = client.delete("/api/use-cases/configurable-bom/database")
    assert drop_resp.status_code == 200
    assert drop_resp.json()["database"] == "uc-configurable-bom"

    # Execute Cypher rejects APOC queries cleanly while preserving verbatim official text
    apoc_resp = client.post(
        "/api/use-cases/ubo-company-ownership/execute",
        json={"cypher": "MATCH (e:Company) CALL apoc.path.expandConfig(e, {}) YIELD path RETURN path"},
    )
    assert apoc_resp.status_code == 200
    apoc_body = apoc_resp.json()
    assert apoc_body["executed"] is False
    assert apoc_body["unsupportedPlugin"] == "apoc"

    # Pure Cypher write query is classified as write and accepted
    write_resp = client.post(
        "/api/use-cases/configurable-bom/execute",
        json={"cypher": "MERGE (v:Variant {id: 'v-test'}) RETURN v", "resetBefore": True},
    )
    assert write_resp.status_code == 200
    assert write_resp.json()["isWrite"] is True
    assert write_resp.json()["database"] == "uc-configurable-bom"

    assert contains_apoc("CALL apoc.coll.toSet([1,2])") is True
    assert contains_apoc("// apoc.coll.toSet in comment\nMATCH (n) RETURN n") is False
    assert is_write_query("MERGE (a:Part {id: 1}) RETURN a") is True
    assert is_write_query("MATCH (a:Part) RETURN a") is False


def test_disposable_db_live_execution_reset_and_drop_with_mock_driver(
    client: TestClient,
) -> None:
    """Verify real CREATE OR REPLACE DATABASE, pure-Cypher seeding, write execution, and DROP DATABASE."""
    executed_queries: list[tuple[str, str]] = []

    class FakeCounters:
        nodes_created = 1
        nodes_deleted = 0
        relationships_created = 1
        relationships_deleted = 0
        properties_set = 2
        labels_added = 1

    class FakeSummary:
        counters = FakeCounters()
        profile = {"db_hits": 42, "children": []}

    class FakeResult:
        def __init__(self, rows: list[dict[str, Any]]) -> None:
            self._rows = rows

        def __iter__(self):
            return iter(self._rows)

        def consume(self) -> FakeSummary:
            return FakeSummary()

    class FakeSession:
        def __init__(self, database: str) -> None:
            self._database = database

        def __enter__(self) -> FakeSession:
            return self

        def __exit__(self, *args: Any) -> None:
            return None

        def run(self, cypher: str, **kwargs: Any) -> FakeResult:
            executed_queries.append((self._database, cypher.strip()))
            return FakeResult([{"created": 1}])

    class FakeDriver:
        def session(self, database: str = "neo4j") -> FakeSession:
            return FakeSession(database)

        def close(self) -> None:
            return None

    pool = client.app.state.pool
    pool._driver = FakeDriver()
    pool._live_healthy = True

    res = client.post(
        "/api/use-cases/configurable-bom/execute",
        json={
            "cypher": "CREATE (v:Variant {id: 'v-1'}) RETURN v.id AS created",
            "resetBefore": True,
            "dropAfter": True,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["executed"] is True
    assert body["isWrite"] is True
    assert body["droppedAfter"] is True
    assert body["counters"]["nodesCreated"] == 1
    assert body["database"] == "uc-configurable-bom"

    system_cmds = [q for db, q in executed_queries if db == "system"]
    assert any("CREATE OR REPLACE DATABASE `uc-configurable-bom` WAIT" in q for q in system_cmds)
    assert any("DROP DATABASE `uc-configurable-bom` IF EXISTS WAIT" in q for q in system_cmds)
    # Zero APOC in seeding queries
    assert all("apoc." not in q.lower() for _, q in executed_queries)


def test_what_if_disposable_db_resets_cleanly(client: TestClient) -> None:
    resp = client.post(
        "/api/use-cases/process-monitoring-cpa/what-if",
        json={"params": {"delayHours": 6}},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["resetAfter"] is True
    assert body["database"] == "uc-process-monitoring-cpa"
    assert "st_module" in body["scenario"]["affectedNodeIds"]


def test_aga_singleflight_coalescing_and_teardown(client: TestClient) -> None:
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
    assert status["customPregelSupportedOnAga"] is False

    sse = client.get("/api/use-cases/ubo-company-ownership/aga/stream")
    assert sse.status_code == 200
    assert "Aura Graph Analytics complete" in sse.text

    td = client.delete("/api/aga/session").json()
    assert td["cacheCleared"] is True
    assert td["state"] == "idle"


def test_aga_rejects_custom_java_pregel_jars(client: TestClient) -> None:
    assert is_custom_pregel("custom.pregel.cpa") is True
    assert is_custom_pregel("pageRank") is False
    assert "dagLongestPath" in BUILTIN_AGA_ALGORITHMS

    resp = client.post(
        "/api/use-cases/process-monitoring-cpa/aga",
        json={"algorithm": "custom.pregel.earlyLateSlack", "target": "aga"},
    )
    assert resp.status_code == 400
    assert "Pregel JAR" in resp.json()["detail"]


def test_aga_arrow_construct_passthrough(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify AGA serverless path uploads Arrow/DataFrames via gds.graph.construct and drops G."""
    monkeypatch.setenv("AURA_API_CLIENT_ID", "cid-test")
    monkeypatch.setenv("AURA_API_CLIENT_SECRET", "csec-test")

    # Provide lightweight fake pandas module if pandas is not installed in test env
    if "pandas" not in sys.modules:
        fake_pd = types.ModuleType("pandas")

        class FakeDF:
            def __init__(self, data: Any, columns: Any = None) -> None:
                self.data = list(data)
                self.columns = columns

            def to_dict(self, orient: str = "records") -> list[dict[str, Any]]:
                return self.data

        fake_pd.DataFrame = FakeDF  # type: ignore[attr-defined]
        monkeypatch.setitem(sys.modules, "pandas", fake_pd)

    calls: list[str] = []

    class FakeGraph:
        def drop(self) -> None:
            calls.append("drop")

    class FakeGraphApi:
        def construct(self, name: str, nodes_df: Any, rels_df: Any) -> FakeGraph:
            calls.append(f"construct:{name}")
            return FakeGraph()

    class FakePageRank:
        def stream(self, G: Any) -> list[dict[str, Any]]:
            calls.append("pageRank.stream")
            return [{"nodeId": 0, "score": 0.91}]

    class FakeGdsSession:
        graph = FakeGraphApi()
        pageRank = FakePageRank()

        def delete(self) -> None:
            calls.append("session.delete")

    app = create_app(load_settings())
    app.state.aga._gds_session = FakeGdsSession()

    with TestClient(app) as c:
        resp = c.post(
            "/api/use-cases/regulatory-dependency-mapping/gds",
            json={"algorithm": "pageRank", "target": "aga"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["transport"] == "arrow-dataframe (gds.graph.construct)"
        assert body["mode"].startswith("aga-serverless-arrow:")
        assert any(call.startswith("construct:aga-regulatory-dependency-mapping") for call in calls)
        assert "pageRank.stream" in calls
        assert "drop" in calls


UCS_WITHOUT_ANTORA_CYPHER = {
    "entity-resolution-retail",
    "ieee-cis-fraud-graphs",
    "customer-churn",
    "mule-account-mitigation",
    "portfolio-diversification",
    "transaction-monitoring",
    "vulnerability-prioritization",
    "attack-path-analysis",
    "software-supply-chain-security",
}


def test_official_queries_wired_and_rendered_all_37(client: TestClient) -> None:
    """Verify every UC's officialQueries are present, non-empty, and verbatim."""
    catalog = client.get("/api/catalog").json()

    for uc in catalog["useCases"]:
        uid = uc["id"]
        oq = uc.get("officialQueries") or []

        if uid in UCS_WITHOUT_ANTORA_CYPHER:
            assert len(oq) == 0, (
                f"{uid} is in the no-Antora set but has {len(oq)} officialQueries"
            )
            continue

        assert len(oq) >= 1, f"{uid} should have officialQueries from Antora docs but has 0"

        seen_ids: set[str] = set()
        for q in oq:
            assert q["id"], f"{uid} has officialQuery with empty id"
            assert q["id"] not in seen_ids, f"{uid} has duplicate officialQuery id: {q['id']}"
            seen_ids.add(q["id"])
            assert q["label"], f"{uid} officialQuery {q['id']} has empty label"
            assert q["writeMode"] in ("read_only", "write_preview"), (
                f"{uid} officialQuery {q['id']} has invalid writeMode: {q['writeMode']}"
            )
            cypher = q["cypher"].strip()
            assert len(cypher) >= 10, (
                f"{uid} officialQuery {q['id']} cypher is too short ({len(cypher)} chars)"
            )
            assert "entityCount" not in cypher or "CASE WHEN" not in cypher, (
                f"{uid} officialQuery {q['id']} looks like a fabricated template"
            )
            assert "CONNECTED_TO" not in cypher or uid == "it-service-graph", (
                f"{uid} officialQuery {q['id']} contains generic CONNECTED_TO"
            )


def test_official_queries_allocated_to_beats_no_fabricated_fallback(client: TestClient) -> None:
    catalog = client.get("/api/catalog").json()

    for uc in catalog["useCases"]:
        uid = uc["id"]
        oq = uc.get("officialQueries") or []

        if uid in UCS_WITHOUT_ANTORA_CYPHER:
            assert len(oq) == 0, f"{uid} should have no officialQueries"
            continue

        assert len(oq) >= 1, f"{uid} should have officialQueries"

        used: set[str] = set()

        def pick(mode: str) -> dict | None:
            for q in oq:
                if q["id"] not in used and (mode == "any" or q["writeMode"] == mode):
                    return q
            return None

        hook_q = pick("any")
        if hook_q:
            used.add(hook_q["id"])
        aha_q = pick("any")
        if aha_q:
            used.add(aha_q["id"])
        takeaway_q = pick("any")
        if takeaway_q:
            used.add(takeaway_q["id"])
        whatif_q = pick("write_preview") or pick("any")
        if whatif_q:
            used.add(whatif_q["id"])

        assert hook_q is not None, (
            f"{uid} has {len(oq)} officialQueries but hook beat would get no official query"
        )

        for beat_name, q in [("hook", hook_q), ("aha", aha_q), ("takeaway", takeaway_q)]:
            if q is None:
                continue
            cypher = q["cypher"]
            assert "entityCount" not in cypher or "useCaseId" not in cypher, (
                f"{uid} beat {beat_name} allocated officialQuery {q['id']} looks like a template"
            )

        if len(oq) >= 4:
            assert whatif_q is not None, (
                f"{uid} has {len(oq)} officialQueries but what-if beat has no official query"
            )


def test_no_antora_ucs_hide_generated_cypher(client: TestClient) -> None:
    catalog = client.get("/api/catalog").json()
    no_antora_ucs = [uc for uc in catalog["useCases"] if uc["id"] in UCS_WITHOUT_ANTORA_CYPHER]
    assert len(no_antora_ucs) == 9, f"Expected 9 no-Antora UCs, found {len(no_antora_ucs)}"

    for uc in no_antora_ucs:
        uid = uc["id"]
        oq = uc.get("officialQueries") or []
        assert len(oq) == 0, f"{uid} should have no officialQueries"
        assert uc.get("cypherQuery"), f"{uid} missing cypherQuery in catalog"
        narr = uc.get("narrative", {})
        assert narr.get("hook"), f"{uid} missing narrative hook"
        assert narr.get("ahaMoment"), f"{uid} missing narrative ahaMoment"
        assert narr.get("businessTakeaway"), f"{uid} missing narrative businessTakeaway"


def test_transaction_ring_and_ubo_are_pure_cypher25_no_apoc(client: TestClient) -> None:
    """Verify transaction-ring (coll.distinct) and ubo-company-ownership (QPP TRAIL) use pure Cypher 25 with zero APOC."""
    tr = client.get("/api/use-cases/transaction-ring").json()["useCase"]
    assert "CYPHER 25" in tr["cypherQuery"]
    assert "coll.distinct(" in tr["cypherQuery"]
    assert contains_apoc(tr["cypherQuery"]) is False
    for q in tr["officialQueries"]:
        assert contains_apoc(q["cypher"]) is False, f"transaction-ring/{q['id']} still contains APOC"
        if q["id"] in ("ring_with_dates", "ring_with_amounts", "ring_full_pattern"):
            assert "CYPHER 25" in q["cypher"]
            assert "coll.distinct(" in q["cypher"]

    ubo = client.get("/api/use-cases/ubo-company-ownership").json()["useCase"]
    assert "CYPHER 25" in ubo["cypherQuery"]
    assert "-[:OWNS]-+" in ubo["cypherQuery"]
    assert contains_apoc(ubo["cypherQuery"]) is False
    for q in ubo["officialQueries"]:
        assert contains_apoc(q["cypher"]) is False, f"ubo-company-ownership/{q['id']} still contains APOC"

    # quote-fraud and entity-resolution-agnostic remain untouched and serve precomputed results
    for uid in ("quote-fraud", "entity-resolution-agnostic"):
        uc_resp = client.get(f"/api/use-cases/{uid}")
        assert uc_resp.status_code == 200
        uc_payload = uc_resp.json()
        assert uc_payload["source"] == "precomputed-snapshot"
        assert uc_payload["telemetry"]["executionMode"] == "precomputed"
        apoc_queries = [
            q for q in (uc_payload["useCase"].get("officialQueries") or [])
            if "apoc.text.levenshteinSimilarity" in q["cypher"]
        ]
        assert len(apoc_queries) >= 1, f"{uid} should preserve verbatim apoc.text official query"
        exec_resp = client.post(
            f"/api/use-cases/{uid}/execute",
            json={"cypher": apoc_queries[0]["cypher"]},
        )
        assert exec_resp.status_code == 200
        exec_body = exec_resp.json()
        assert exec_body["executed"] is True
        assert exec_body["precomputed"] is True
        assert exec_body["mode"] == "precomputed-snapshot"
        assert exec_body["rowCount"] > 0
        assert "unsupportedPlugin" not in exec_body


def test_frontend_code_panel_never_exposes_python_gds() -> None:
    repo_root = Path(__file__).resolve().parents[2]
    for rel in [
        "frontend/src/lib/scenarioQueries.ts",
        "frontend/src/hud/CodeTelemetryPanel.tsx",
        "frontend/src/lib/api.ts",
    ]:
        text = (repo_root / rel).read_text(encoding="utf-8")
        assert "graphdatascience" not in text, f"Python client reference leaked into {rel}"
        assert "nodes_df" not in text, f"Python DataFrame leaked into {rel}"
        assert "gds.graph.construct" not in text, f"Python gds.graph.construct leaked into {rel}"


def test_graph_model_self_loop_consistency(client: TestClient) -> None:
    catalog = client.get("/api/catalog").json()

    for uc in catalog["useCases"]:
        uid = uc["id"]
        resp = client.get(f"/api/use-cases/{uid}")
        payload = resp.json()

        self_loop_rels: set[str] = set()
        for e in payload["edges"]:
            src_node = next((n for n in payload["nodes"] if n["id"] == e["source"]), None)
            tgt_node = next((n for n in payload["nodes"] if n["id"] == e["target"]), None)
            if src_node and tgt_node and src_node["label"] == tgt_node["label"]:
                self_loop_rels.add(f"{src_node['label']}-[:{e['type']}]->{tgt_node['label']}")

        if uid == "configurable-bom":
            assert any("Assembly" in r and "REQUIRES" in r for r in self_loop_rels), (
                f"configurable-bom missing Assembly-[:REQUIRES]->Assembly self-loop. "
                f"Found: {self_loop_rels}"
            )


def test_cpa_job_not_workflow_step(client: TestClient) -> None:
    resp = client.get("/api/use-cases/process-monitoring-cpa")
    assert resp.status_code == 200
    payload = resp.json()
    nodes = payload["nodes"]

    job_nodes = [n for n in nodes if n["label"] == "Job"]
    assert len(job_nodes) >= 1
    for n in job_nodes:
        assert "WorkflowStep" not in (n.get("extraLabels") or []), (
            f"Job node {n['id']} should not have :WorkflowStep supertype"
        )

    wf_nodes = [n for n in nodes if n["label"] in {"Operation", "Process"}]
    assert len(wf_nodes) >= 2
    for n in wf_nodes:
        assert "WorkflowStep" in (n.get("extraLabels") or []), (
            f"{n['label']} node {n['id']} should retain :WorkflowStep supertype"
        )

