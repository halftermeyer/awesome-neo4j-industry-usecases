#!/usr/bin/env python3
"""Idempotently seed Neo4j Aura Business Critical databases with the Catalog + 8 Flagship demos.

Reads NEO4J_URI, NEO4J_USERNAME, and NEO4J_PASSWORD. Uses the 9 canonical database names directly.
Defaults to --dry-run; pass --apply to seed live Aura databases.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Any

from neo4j import GraphDatabase

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import load_catalog
from domain_ontology import enrich_nodes_with_supertypes
from flagship_data import FLAGSHIP_BUILDERS


def seed_catalog_db(driver: Any, catalog: dict[str, Any]) -> None:
    db_name = "catalog"
    with driver.session(database=db_name) as session:
        session.run("CREATE CONSTRAINT uc_id IF NOT EXISTS FOR (u:UseCase) REQUIRE u.id IS UNIQUE")
        session.run("CREATE CONSTRAINT ind_id IF NOT EXISTS FOR (i:Industry) REQUIRE i.id IS UNIQUE")
        for ind in catalog["industries"]:
            session.run(
                """
                MERGE (i:Industry {id: $id})
                SET i.name = $name, i.shortName = $shortName, i.color = $color
                """,
                **ind,
            )
        for uc in catalog["useCases"]:
            session.run(
                """
                MERGE (u:UseCase {id: $id})
                SET u.title = $title, u.tagline = $tagline, u.pillars = $pillars,
                    u.database = $database, u.isFlagship = $isFlagship, u.writeMode = $writeMode
                WITH u
                MATCH (i:Industry {id: $industry})
                MERGE (i)-[:HAS_USE_CASE]->(u)
                """,
                id=uc["id"],
                title=uc["title"],
                tagline=uc.get("narrative", {}).get("tagline", ""),
                pillars=uc.get("pillars", []),
                database=uc["database"],
                isFlagship=bool(uc.get("isFlagship", False)),
                writeMode=uc["writeMode"],
                industry=uc["industry"],
            )
    print(f"  [OK] Seeded catalog DB `{db_name}` with {len(catalog['useCases'])} use cases.")


def seed_flagship(driver: Any, uc: dict[str, Any]) -> None:
    uid = uc["id"]
    db_name = uc["database"]
    payload = FLAGSHIP_BUILDERS[uid]()
    enrich_nodes_with_supertypes(uc["database"], uid, payload["nodes"])
    with driver.session(database=db_name) as session:
        session.run(
            "CREATE CONSTRAINT demo_node_id IF NOT EXISTS FOR (n:DemoEntity) REQUIRE n.id IS UNIQUE"
        )
        for node in payload["nodes"]:
            label = node["label"]
            extra_labels = node.get("extraLabels") or []
            all_labels = [label, *[lbl for lbl in extra_labels if lbl != label]]
            label_clause = "".join(f":`{lbl}`" for lbl in all_labels)
            props = {
                **node["properties"],
                "id": node["id"],
                "useCaseId": uid,
                "title": node["title"],
                "role": node["role"],
                "risk": node["risk"],
                "community": node["community"],
                "centrality": node["centrality"],
                "hop": node["hop"],
                "x": node["x"],
                "y": node["y"],
                "onCriticalPath": node["onCriticalPath"],
            }
            session.run(
                f"MERGE (n:DemoEntity{label_clause} {{id: $id}}) SET n += $props",
                id=node["id"],
                props=props,
            )
        for edge in payload["edges"]:
            rel_type = edge["type"]
            eprops = {
                **edge["properties"],
                "id": edge["id"],
                "useCaseId": uid,
                "onCriticalPath": edge["onCriticalPath"],
                "weight": edge["weight"],
            }
            session.run(
                f"""
                MATCH (s:DemoEntity {{id: $src}}), (t:DemoEntity {{id: $tgt}})
                MERGE (s)-[r:`{rel_type}` {{id: $eid}}]->(t)
                SET r += $props
                """,
                src=edge["source"],
                tgt=edge["target"],
                eid=edge["id"],
                props=eprops,
            )
    print(
        f"  [OK] Seeded flagship `{uid}` into `{db_name}` "
        f"({len(payload['nodes'])} nodes, {len(payload['edges'])} rels)."
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed Neo4j Aura Business Critical databases.")
    parser.add_argument("--apply", action="store_true", help="Execute seed against NEO4J_URI.")
    args = parser.parse_args()

    catalog = load_catalog()
    flagships = [uc for uc in catalog["useCases"] if uc["id"] in FLAGSHIP_BUILDERS]

    print(f"Prepared seed plan: `catalog` + {len(flagships)} flagship use cases across domain DBs.")
    for uc in flagships:
        print(f"  - {uc['id']:28s} -> {uc['database']}")

    if not args.apply:
        print("\n[DRY-RUN] No writes executed. Pass --apply with NEO4J_URI/USERNAME/PASSWORD to seed.")
        return 0

    uri = os.environ.get("NEO4J_URI", "").strip()
    user = os.environ.get("NEO4J_USERNAME", "").strip()
    pw = os.environ.get("NEO4J_PASSWORD", "").strip()
    if not (uri and user and pw):
        print("ERROR: Set NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD before --apply.", file=sys.stderr)
        return 1

    with GraphDatabase.driver(uri, auth=(user, pw)) as driver:
        driver.verify_connectivity()
        seed_catalog_db(driver, catalog)
        for uc in flagships:
            seed_flagship(driver, uc)

    print("\nAuraDB seeding complete.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
