#!/usr/bin/env python3
"""Apply RBAC / PBAC / ABAC roles and native demo users to Aura Business Critical `system` DB.

Uses >= 16-character passwords (per Neo4j Aura 2027.01 minimum password policy).
Defaults to --dry-run; pass --apply to execute against NEO4J_URI.
"""

from __future__ import annotations

import argparse
import os
import secrets
import sys
from pathlib import Path

from neo4j import GraphDatabase

CYPHER_PATH = Path(__file__).resolve().parent / "provision_rbac.cypher"

DEMO_USERS = [
    ("demo_atlas", ["atlas_reader"], []),
    ("demo_aml_lead", ["aml_investigator"], []),
    ("demo_fraud_tier1", ["fraud_tier1"], []),
    ("demo_compliance", ["compliance_officer"], []),
    ("demo_risk_analyst", ["risk_analyst"], []),
    ("demo_siu_lead", ["siu_investigator"], []),
    ("demo_adjuster", ["claims_adjuster"], []),
    ("demo_clinician", ["clinician_phi"], []),
    ("demo_researcher", ["researcher_deid"], []),
    ("demo_qa_auditor", ["qa_auditor"], []),
    ("demo_supplier", ["supplier_portal"], []),
    ("demo_ciso", ["ciso_full"], []),
    ("demo_team_alpha", ["app_owner_abac"], ["team-alpha", "eu-west"]),
    ("demo_iam_auditor", ["iam_auditor"], []),
    ("demo_ext_auditor", ["contractor_restricted"], []),
    ("demo_sandbox_tx", ["sandbox_tx"], []),
]


def render_statements() -> list[str]:
    raw = CYPHER_PATH.read_text(encoding="utf-8")
    db_keys = [
        "catalog",
        "finserv_tx",
        "finserv_corp",
        "insurance",
        "lifesci_rd",
        "lifesci_cq",
        "manufacturing",
        "cybersecurity",
        "agnostic_ent",
    ]
    for key in db_keys:
        raw = raw.replace(f"$db_{key}", f"`{key}`")
    lines = [l for l in raw.splitlines() if not l.strip().startswith("//")]
    return [stmt.strip() for stmt in "\n".join(lines).split(";") if stmt.strip()]


def main() -> int:
    parser = argparse.ArgumentParser(description="Provision Aura Business Critical RBAC/PBAC/ABAC.")
    parser.add_argument("--apply", action="store_true", help="Execute commands on system database.")
    args = parser.parse_args()

    stmts = render_statements()
    print(f"Prepared {len(stmts)} RBAC/PBAC/ABAC privilege statements and {len(DEMO_USERS)} demo users.")

    if not args.apply:
        print("\n[DRY-RUN] Previewing first 6 statements:")
        for s in stmts[:6]:
            print(f"  {s};")
        print("\nPass --apply with NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD to execute.")
        return 0

    uri = os.environ.get("NEO4J_URI", "").strip()
    user = os.environ.get("NEO4J_USERNAME", "").strip()
    pw = os.environ.get("NEO4J_PASSWORD", "").strip()
    if not (uri and user and pw):
        print("ERROR: Set NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD before --apply.", file=sys.stderr)
        return 1

    with GraphDatabase.driver(uri, auth=(user, pw)) as driver:
        with driver.session(database="system") as session:
            for stmt in stmts:
                session.run(stmt)
            print("Applied all role & privilege statements.")
            for uname, roles, tags in DEMO_USERS:
                gen_pw = os.environ.get(f"DEMO_PW_{uname.upper()}") or secrets.token_urlsafe(18)
                session.run(
                    "CREATE USER $u IF NOT EXISTS SET PASSWORD $p CHANGE NOT REQUIRED",
                    u=uname,
                    p=gen_pw,
                )
                for r in roles:
                    session.run(f"GRANT ROLE `{r}` TO $u", u=uname)
                if tags:
                    try:
                        session.run("ALTER USER $u SET TAGS $tags", u=uname, tags=tags)
                    except Exception as exc:  # pre-2026.06 fallback notice
                        print(f"  [WARN] Native user tags unavailable for {uname}: {exc}")
            print(f"Provisioned {len(DEMO_USERS)} demo users successfully.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
