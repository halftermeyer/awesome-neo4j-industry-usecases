#!/usr/bin/env python3
"""Provision the 9 domain-grouped databases on Neo4j Aura Business Critical (Multi-DB).

Uses the Neo4j Aura API v2beta1:
  - Token exchange: POST https://api.neo4j.io/oauth/token
  - Org/Project discovery: GET /v2beta1/organizations, GET /v2beta1/organizations/{org}/projects
  - Multi-DB: GET/POST /v2beta1/organizations/{org}/projects/{project}/instances/{instance}/databases

Defaults to --dry-run so no Aura resources are modified without explicit --apply.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Any

import httpx
import yaml

AURA_API_BASE = os.environ.get("AURA_API_BASE", "https://api.neo4j.io")
CATALOG_PATH = Path(__file__).resolve().parents[2] / "catalog" / "use-cases.yaml"


def load_target_databases() -> list[dict[str, str]]:
    with CATALOG_PATH.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    return [{"name": entry["name"], "purpose": entry["purpose"]} for entry in data.get("databases", [])]


def get_oauth_token(client: httpx.Client, client_id: str, client_secret: str) -> str:
    resp = client.post(
        f"{AURA_API_BASE}/oauth/token",
        auth=(client_id, client_secret),
        data={"grant_type": "client_credentials"},
        timeout=30.0,
    )
    resp.raise_for_status()
    return resp.json()["access_token"]


def discover_org_and_project(
    client: httpx.Client, headers: dict[str, str], instance_id: str
) -> tuple[str, str]:
    orgs_resp = client.get(f"{AURA_API_BASE}/v2beta1/organizations", headers=headers, timeout=30.0)
    orgs_resp.raise_for_status()
    for org in orgs_resp.json().get("data", []):
        org_id = org["id"]
        proj_resp = client.get(
            f"{AURA_API_BASE}/v2beta1/organizations/{org_id}/projects",
            headers=headers,
            timeout=30.0,
        )
        proj_resp.raise_for_status()
        for proj in proj_resp.json().get("data", []):
            proj_id = proj["id"]
            inst_resp = client.get(
                f"{AURA_API_BASE}/v2beta1/organizations/{org_id}/projects/{proj_id}/instances",
                headers=headers,
                timeout=30.0,
            )
            if inst_resp.status_code != 200:
                continue
            for inst in inst_resp.json().get("data", []):
                if inst.get("id") == instance_id:
                    return org_id, proj_id
    raise RuntimeError(f"Could not locate Aura instance {instance_id} in any accessible org/project.")


def main() -> int:
    parser = argparse.ArgumentParser(description="Provision Aura Business Critical Multi-DB databases.")
    parser.add_argument("--apply", action="store_true", help="Actually create missing databases (default is dry-run).")
    args = parser.parse_args()

    targets = load_target_databases()
    instance_id = os.environ.get("AURA_INSTANCEID", "").strip()
    instance_name = os.environ.get("AURA_INSTANCENAME", "").strip()
    client_id = os.environ.get("AURA_API_CLIENT_ID", "").strip()
    client_secret = os.environ.get("AURA_API_CLIENT_SECRET", "").strip()

    label = f"{instance_name} ({instance_id})" if instance_name else (instance_id or "unset")
    print(f"Aura target instance: {label}")
    print(f"Target databases ({len(targets)}):")
    for db in targets:
        print(f"  - {db['name']:24s} | {db['purpose']}")

    if not args.apply:
        print("\n[DRY-RUN] No changes sent to Aura API. Pass --apply with Aura credentials set to provision.")
        return 0

    missing = [
        k
        for k, v in [
            ("AURA_API_CLIENT_ID", client_id),
            ("AURA_API_CLIENT_SECRET", client_secret),
            ("AURA_INSTANCEID", instance_id),
        ]
        if not v
    ]
    if missing:
        print(f"ERROR: Missing required environment variables: {', '.join(missing)}", file=sys.stderr)
        return 1

    with httpx.Client() as client:
        token = get_oauth_token(client, client_id, client_secret)
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        org_id, project_id = discover_org_and_project(client, headers, instance_id)
        db_url = (
            f"{AURA_API_BASE}/v2beta1/organizations/{org_id}/projects/{project_id}"
            f"/instances/{instance_id}/databases"
        )
        existing_resp = client.get(db_url, headers=headers, timeout=30.0)
        existing_resp.raise_for_status()
        existing_names = {
            d.get("name") or d.get("id") for d in existing_resp.json().get("data", [])
        }
        print(f"\nConnected to Aura instance {instance_id} (org={org_id}, project={project_id}).")
        print(f"Existing databases: {sorted(n for n in existing_names if n)}")

        for db in targets:
            if db["name"] in existing_names:
                print(f"  [OK]   {db['name']} already exists.")
                continue
            payload: dict[str, Any] = {"name": db["name"]}
            resp = client.post(db_url, headers=headers, json=payload, timeout=60.0)
            resp.raise_for_status()
            print(f"  [NEW]  Created database {db['name']}.")

    print("\nAura Multi-DB provisioning complete.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
