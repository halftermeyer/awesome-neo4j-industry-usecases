#!/usr/bin/env python3
"""Manage disposable per-use-case Neo4j databases on a local Neo4j Enterprise / Relate DBMS.

Each use case receives its own isolated database (`uc-<use-case-id>`), seeded with pure
Cypher (no APOC plugin, no RBAC/PBAC/ABAC) so official read and write queries can execute
for real and reset or drop cleanly per run.

Defaults to --dry-run; pass --apply with NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD set.

Examples:
  python3 infra/relate/manage_disposable_dbs.py reset --use-case configurable-bom --apply
  python3 infra/relate/manage_disposable_dbs.py drop --use-case configurable-bom --apply
  python3 infra/relate/manage_disposable_dbs.py reset --all --apply
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.catalog_loader import SnapshotStore
from app.config import load_settings
from app.neo4j_pool import Neo4jDemoPool, disposable_db_name


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Manage disposable per-use-case Neo4j (Relate / Enterprise) databases."
    )
    parser.add_argument(
        "action",
        choices=["reset", "drop", "list"],
        help="Operation to perform: reset (create/replace + seed), drop, or list.",
    )
    parser.add_argument(
        "--use-case",
        action="append",
        dest="use_cases",
        help="Specific use case ID(s) to target (repeatable).",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        help="Target all 37 use cases in the catalog.",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Execute against the configured local/Relate Neo4j DBMS (default is dry-run).",
    )
    args = parser.parse_args()

    settings = load_settings()
    snapshots = SnapshotStore(settings.snapshots_root)
    catalog = snapshots.get_catalog()
    all_ids = [uc["id"] for uc in catalog["useCases"]]

    if args.all or (args.action == "list" and not args.use_cases):
        targets = all_ids
    elif args.use_cases:
        unknown = [u for u in args.use_cases if u not in all_ids]
        if unknown:
            print(f"ERROR: Unknown use case ID(s): {', '.join(unknown)}", file=sys.stderr)
            return 1
        targets = args.use_cases
    else:
        parser.error("Specify --use-case <id> or --all.")
        return 2

    if args.action == "list":
        print(f"Disposable database mapping (prefix={settings.disposable_db_prefix!r}):")
        for uid in targets:
            print(f"  - {uid:34s} -> {disposable_db_name(uid, settings.disposable_db_prefix)}")
        return 0

    print(
        f"Plan: {args.action} {len(targets)} disposable database(s) on "
        f"{settings.neo4j_uri or '(NEO4J_URI unset)'}"
    )
    for uid in targets:
        print(f"  - {uid:34s} -> {disposable_db_name(uid, settings.disposable_db_prefix)}")

    if not args.apply:
        print("\n[DRY-RUN] No database changes executed. Pass --apply with NEO4J_URI/USERNAME/PASSWORD set.")
        return 0

    if not settings.local_db_configured:
        print(
            "ERROR: Set NEO4J_URI, NEO4J_USERNAME, and NEO4J_PASSWORD before --apply.",
            file=sys.stderr,
        )
        return 1

    pool = Neo4jDemoPool(settings, snapshots)
    pool.connect()
    if not pool.is_live:
        print(f"ERROR: Could not connect to {settings.neo4j_uri}: {pool._last_error}", file=sys.stderr)
        return 1

    try:
        for uid in targets:
            if args.action == "reset":
                res = pool.ensure_seeded_database(uid, reset=True)
                print(
                    f"  [RESET] {res['database']:38s} "
                    f"({res['nodesSeeded']} nodes, {res['edgesSeeded']} rels, {res['elapsedMs']}ms)"
                )
            elif args.action == "drop":
                res = pool.drop_database(uid)
                print(f"  [DROP]  {res['database']}")
    finally:
        pool.close()

    print(f"\nDisposable database {args.action} complete.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
