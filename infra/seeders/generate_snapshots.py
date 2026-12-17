#!/usr/bin/env python3
"""Generate deterministic offline JSON snapshots for the 37-node Atlas and all 37 use cases.

Outputs:
  - frontend/src/data/snapshots/catalog.json
  - frontend/src/data/snapshots/use-cases/{id}.json (37 files)
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import SNAPSHOT_ROOT, load_catalog
from domain_ontology import enrich_nodes_with_supertypes
from flagship_data import FLAGSHIP_BUILDERS, build_preview_graph


def assign_atlas_positions(catalog: dict) -> dict:
    """Deterministic 6-constellation orbital coordinates for the 37-node Graph Sitemap Atlas."""
    industries = catalog["industries"]
    use_cases = catalog["useCases"]
    ind_angles = {
        ind["id"]: math.radians(ind.get("sectorAngle", (idx / len(industries)) * 360.0))
        for idx, ind in enumerate(industries)
    }
    by_industry: dict[str, list[dict]] = {}
    for uc in use_cases:
        by_industry.setdefault(uc["industry"], []).append(uc)

    atlas_nodes = []
    atlas_edges = []

    atlas_nodes.append(
        {
            "id": "hub_neo4j",
            "kind": "core",
            "title": "Neo4j",
            "subtitle": f"{len(use_cases)} Industry Use Cases · Disposable Neo4j + AGA",
            "x": 0.0,
            "y": 0.0,
            "color": "#5dd8ff",
            "radius": 28,
        }
    )

    for ind in industries:
        ang = ind_angles[ind["id"]]
        hx = round(math.cos(ang) * 195.0, 1)
        hy = round(math.sin(ang) * 155.0, 1)
        ind_node_id = f"ind_{ind['id']}"
        members = by_industry.get(ind["id"], [])
        atlas_nodes.append(
            {
                "id": ind_node_id,
                "kind": "industry",
                "industryId": ind["id"],
                "title": ind["name"],
                "subtitle": f"{ind['shortName']} ({len(members)})",
                "x": hx,
                "y": hy,
                "color": ind["color"],
                "radius": 18,
            }
        )
        atlas_edges.append(
            {"source": "hub_neo4j", "target": ind_node_id, "kind": "core-industry", "color": ind["color"]}
        )

        count = len(members)
        for m_i, uc in enumerate(members):
            spread = 1.05 if count > 5 else 0.78
            rel_ang = ang + ((m_i - (count - 1) / 2.0) / max(count - 1, 1)) * spread
            ring = 315.0 + (54.0 if m_i % 2 == 1 else 0.0)
            ux = round(math.cos(rel_ang) * ring * 1.22, 1)
            uy = round(math.sin(rel_ang) * ring * 0.92, 1)
            is_flagship = bool(uc.get("isFlagship", False))
            atlas_nodes.append(
                {
                    "id": uc["id"],
                    "kind": "use_case",
                    "industryId": uc["industry"],
                    "title": uc["title"],
                    "subtitle": uc.get("narrative", {}).get("tagline", ""),
                    "isFlagship": is_flagship,
                    "pillars": uc.get("pillars", ["V"]),
                    "database": uc["database"],
                    "writeMode": uc["writeMode"],
                    "x": ux,
                    "y": uy,
                    "color": ind["color"],
                    "radius": 13 if is_flagship else 8,
                }
            )
            atlas_edges.append(
                {
                    "source": ind_node_id,
                    "target": uc["id"],
                    "kind": "industry-usecase",
                    "color": ind["color"],
                }
            )

    # Cross-industry pattern edges from relatedUseCases + curated flagship bridges
    seen_pairs: set[tuple[str, str]] = set()
    curated_cross = [
        ("account-takeover-fraud", "claims-fraud", "Shared Fraud Ring Pattern"),
        ("ubo-company-ownership", "attack-path-analysis", "Multi-Hop Transitive Risk"),
        ("attack-path-analysis", "effective-access-analysis", "IAM & Privilege Graph"),
        ("unified-quality-graph", "process-monitoring-cpa", "Supply Chain & BOM Genealogy"),
        ("patient-journey", "unified-quality-graph", "Regulated Life Sciences"),
        ("account-takeover-fraud", "ubo-company-ownership", "FinServ AML / KYC"),
    ]
    for s, t, label in curated_cross:
        key = tuple(sorted((s, t)))
        seen_pairs.add(key)
        atlas_edges.append({"source": s, "target": t, "kind": "cross-pattern", "label": label})

    # Populate full-atlas playlist dynamically with all 37 use cases
    playlists = []
    all_ids = [uc["id"] for uc in use_cases]
    for pl in catalog["playlists"]:
        pl_copy = dict(pl)
        if pl_copy["id"] == "full-atlas" and not pl_copy.get("useCaseIds"):
            pl_copy["useCaseIds"] = all_ids
        playlists.append(pl_copy)

    return {
        "version": catalog.get("version", "1.0"),
        "totalUseCases": len(use_cases),
        "databases": catalog["databases"],
        "industries": industries,
        "referenceModels": catalog.get("referenceModels", []),
        "playlists": playlists,
        "useCases": use_cases,
        "atlas": {"nodes": atlas_nodes, "edges": atlas_edges},
    }


def main() -> int:
    catalog = load_catalog()
    use_cases_dir = SNAPSHOT_ROOT / "use-cases"
    use_cases_dir.mkdir(parents=True, exist_ok=True)

    enriched_catalog = assign_atlas_positions(catalog)
    (SNAPSHOT_ROOT / "catalog.json").write_text(
        json.dumps(enriched_catalog, indent=2), encoding="utf-8"
    )

    flagship_count = 0
    for uc in catalog["useCases"]:
        uid = uc["id"]
        if uid in FLAGSHIP_BUILDERS:
            graph_payload = FLAGSHIP_BUILDERS[uid]()
            flagship_count += 1
        else:
            graph_payload = build_preview_graph(uc)

        enrich_nodes_with_supertypes(uc["database"], uid, graph_payload["nodes"])

        graph_payload.pop("personas", None)

        full_snapshot = {
            "useCase": uc,
            "disposableDatabase": f"uc-{uid}",
            **graph_payload,
        }
        (use_cases_dir / f"{uid}.json").write_text(
            json.dumps(full_snapshot, indent=2), encoding="utf-8"
        )

    print(
        f"Generated snapshots: 1 catalog.json + {len(catalog['useCases'])} use-case JSONs "
        f"({flagship_count} rich flagships, {len(catalog['useCases']) - flagship_count} interactive previews)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
