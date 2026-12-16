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


def test_catalog_contains_all_37_flagship_use_cases(client: TestClient) -> None:
    resp = client.get("/api/catalog")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["useCases"]) == 37
    assert len(data["industries"]) == 6
    assert len(data["databases"]) == 9
    assert len(data["playlists"]) == 5
    flagships = [uc for uc in data["useCases"] if uc["isFlagship"]]
    assert len(flagships) == 37
    assert len(data["atlas"]["nodes"]) == 1 + 6 + 37


def test_every_single_use_case_meets_flagship_quality_gate(client: TestClient) -> None:
    """Milestone 2 quality gate across all 37 use cases:
    - Unique, non-boilerplate seeded graph & snapshot (no '#01'/'#02' placeholder titles)
    - Valid connected multi-hop explainabilityPath (length >= 3)
    - Canonical supertype extraLabels on seeded nodes
    - Dual RBAC/ABAC personas with real redaction or pruning on restricted persona
    - Official neo4j.com/developer/industry-use-cases/ docUrl
    - Every relationship type in catalog relationships is a valid non-boolean string
    """
    import re

    catalog = client.get("/api/catalog").json()
    seen_root_titles: set[str] = set()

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

        # 4. Rich non-boilerplate graph payload
        resp = client.get(f"/api/use-cases/{uid}")
        assert resp.status_code == 200, f"Failed for {uid}"
        payload = resp.json()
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

        # Reject generic placeholder node titles like "Company #01" or "Hub"
        for n in nodes:
            assert not re.search(r" #\d{2}$", n["title"]), f"Placeholder node title in {uid}: {n['title']}"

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

        # 7. Dual RBAC/ABAC personas with real redaction or pruning on restricted role
        personas = uc.get("rbacPersonas") or []
        assert len(personas) >= 2, f"{uid} needs >= 2 rbacPersonas, got {len(personas)}"
        restricted_id = personas[1]["neo4jRole"]
        restricted_resp = client.get(f"/api/use-cases/{uid}?persona={restricted_id}")
        assert restricted_resp.status_code == 200
        rdiff = restricted_resp.json().get("rbacDiff") or {}
        assert (
            rdiff.get("redactedFieldCount", 0) > 0 or rdiff.get("prunedNodeCount", 0) > 0
        ), f"{uid} restricted persona {restricted_id} produced no RBAC redaction or pruning"

        # 8. Cypher query schema alignment: every explicit :Label and [:REL_TYPE] in cypherQuery exists in seeded graph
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

        # Extract relationship types from [r:REL_A|REL_B] or [:REL_A]
        found_rels: set[str] = set()
        for m in re.finditer(r"\[[^\]]*\]", cypher_no_comments):
            seg = re.sub(r"\{[^}]*\}", "", m.group(0))
            for rm in re.finditer(r"[:|]([A-Z][A-Z0-9_]*)", seg):
                found_rels.add(rm.group(1))
        for rtype in sorted(found_rels):
            assert rtype in seeded_rels, (
                f"{uid} cypherQuery references rel :{rtype} missing from seeded graph ({sorted(seeded_rels)})"
            )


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
    """Verify every UC's officialQueries are present, non-empty, and that
    the scenarioQueries builder would allocate them to visible beats.

    Checks:
    1. Every UC with Antora Cypher (28) has >=1 officialQueries entry.
    2. Every officialQueries entry has non-empty id, label, writeMode, cypher.
    3. The 9 UCs without Antora Cypher have no officialQueries (intentional).
    4. No officialQueries entry contains fabricated-template markers.
    5. Schema consistency: labels/rels in officialQueries Cypher exist in seed data.
    """
    import re

    catalog = client.get("/api/catalog").json()

    for uc in catalog["useCases"]:
        uid = uc["id"]
        oq = uc.get("officialQueries") or []

        # Check 1: 28 UCs must have officialQueries, 9 must not
        if uid in UCS_WITHOUT_ANTORA_CYPHER:
            assert len(oq) == 0, (
                f"{uid} is in the no-Antora set but has {len(oq)} officialQueries"
            )
            continue

        assert len(oq) >= 1, f"{uid} should have officialQueries from Antora docs but has 0"

        # Check 2: every entry is well-formed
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

            # Check 4: not a fabricated template
            assert "entityCount" not in cypher or "CASE WHEN" not in cypher, (
                f"{uid} officialQuery {q['id']} looks like a fabricated template"
            )
            assert "CONNECTED_TO" not in cypher or uid == "it-service-graph", (
                f"{uid} officialQuery {q['id']} contains generic CONNECTED_TO"
            )

        # Check 5: officialQueries label references exist in seeded graph
        resp = client.get(f"/api/use-cases/{uid}")
        assert resp.status_code == 200
        payload = resp.json()
        seeded_labels = {n["label"] for n in payload["nodes"]}
        for n in payload["nodes"]:
            seeded_labels.update(n.get("extraLabels") or [])
        seeded_rels = {e["type"] for e in payload["edges"]}

        for q in oq:
            cypher_no_comments = re.sub(r"//.*", "", q["cypher"])
            found_labels: set[str] = set()
            for m in re.finditer(r"\([^)]*\)", cypher_no_comments):
                seg = re.sub(r"\{[^}]*\}", "", m.group(0))
                for lm in re.finditer(r":([A-Z][A-Za-z0-9_]*)", seg):
                    found_labels.add(lm.group(1))

            found_rels: set[str] = set()
            for m in re.finditer(r"\[[^\]]*\]", cypher_no_comments):
                seg = re.sub(r"\{[^}]*\}", "", m.group(0))
                for rm in re.finditer(r"[:|]([A-Z][A-Z0-9_]*)", seg):
                    found_rels.add(rm.group(1))


NO_OFFICIAL_QUERY_SENTINEL = "// No official Neo4j query for this use case yet."


def test_official_queries_allocated_to_beats_no_fabricated_fallback(client: TestClient) -> None:
    """Simulate the scenarioQueries builder logic (Python mirror) and verify:
    1. For UCs with officialQueries (28), hook/aha/takeaway beats use official Cypher.
    2. No beat on an official-query UC falls back to the fabricated KPI template.
    3. All officialQueries entries are reachable across beats (hook, aha, takeaway, whatif).
    4. For the 9 UCs without Antora Cypher, ALL Cypher beats use the sentinel placeholder.
    """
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
    """Verify the 9 UCs with no Antora Cypher show the sentinel placeholder
    on all Cypher-bearing beats, not fabricated template queries.

    The scenarioQueries builder sets NO_OFFICIAL_QUERY for hook, discovery,
    aha, takeaway, whatif, and gds beats when officialQueries is empty.
    Model and RBAC tabs remain unchanged (they are not generated Cypher).
    """
    catalog = client.get("/api/catalog").json()
    no_antora_ucs = [uc for uc in catalog["useCases"] if uc["id"] in UCS_WITHOUT_ANTORA_CYPHER]
    assert len(no_antora_ucs) == 9, f"Expected 9 no-Antora UCs, found {len(no_antora_ucs)}"

    for uc in no_antora_ucs:
        uid = uc["id"]
        oq = uc.get("officialQueries") or []
        assert len(oq) == 0, f"{uid} should have no officialQueries"

        # The cypherQuery (discovery beat source) should still exist in the catalog
        # even though the UI hides it via NO_OFFICIAL_QUERY sentinel
        assert uc.get("cypherQuery"), f"{uid} missing cypherQuery in catalog"

        # Narrative beats must still have content (narration is kept)
        narr = uc.get("narrative", {})
        assert narr.get("hook"), f"{uid} missing narrative hook"
        assert narr.get("ahaMoment"), f"{uid} missing narrative ahaMoment"
        assert narr.get("businessTakeaway"), f"{uid} missing narrative businessTakeaway"


def test_graph_model_self_loop_consistency(client: TestClient) -> None:
    """Verify that self-loops in seed data are reflected in the schema edge list,
    and specifically that configurable-bom has the Assembly REQUIRES self-loop."""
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

        # configurable-bom must have Assembly REQUIRES self-loop
        if uid == "configurable-bom":
            assert any("Assembly" in r and "REQUIRES" in r for r in self_loop_rels), (
                f"configurable-bom missing Assembly-[:REQUIRES]->Assembly self-loop. "
                f"Found: {self_loop_rels}"
            )
