"""Application configuration for disposable per-use-case Neo4j (Relate/Enterprise) + AGA serverless GDS.

Live Cypher execution runs on disposable per-use-case databases hosted on a local
Neo4j Enterprise / Relate DBMS (pure Cypher 25, no APOC, no RBAC/PBAC/ABAC):
  - NEO4J_URI (or RELATE_NEO4J_URI), e.g. bolt://localhost:7687
  - NEO4J_USERNAME (or RELATE_NEO4J_USERNAME)
  - NEO4J_PASSWORD (or RELATE_NEO4J_PASSWORD)
  - DISPOSABLE_DB_PREFIX (optional, default "uc-")
  - DISPOSABLE_DB_AUTO_DROP (optional, default "false")

Aura is used ONLY for Aura Graph Analytics (AGA) standalone serverless GDS sessions
with Arrow/DataFrame graph upload via the Python `graphdatascience` client (`gds.graph.construct`):
  - AURA_API_CLIENT_ID
  - AURA_API_CLIENT_SECRET
  - AURA_TENANT_ID (optional)
  - AGA_CLOUD_LOCATION (optional, e.g. gcp:europe-west1)
  - AGA_SESSION_MEMORY (optional, default m_4GB)
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    neo4j_uri: str
    neo4j_username: str
    neo4j_password: str
    disposable_db_prefix: str
    disposable_db_auto_drop: bool

    aura_api_client_id: str
    aura_api_client_secret: str
    aura_tenant_id: str
    aga_cloud_location: str
    aga_session_memory: str

    demo_mode: str
    aga_pool_session_name: str
    aga_ttl_minutes: int
    aga_cache_ttl_seconds: int
    max_concurrent_aga_jobs: int
    presenter_passcode: str

    repo_root: Path
    catalog_path: Path
    snapshots_root: Path

    @property
    def local_db_configured(self) -> bool:
        return bool(self.neo4j_uri and self.neo4j_username and self.neo4j_password)

    @property
    def aga_configured(self) -> bool:
        return bool(self.aura_api_client_id and self.aura_api_client_secret)

    @property
    def effective_mode(self) -> str:
        if self.demo_mode == "offline":
            return "offline"
        if self.demo_mode == "live":
            return "live" if self.local_db_configured else "offline"
        return "live" if self.local_db_configured else "offline"


def load_settings() -> Settings:
    repo_root = Path(__file__).resolve().parents[2]
    neo4j_uri = (
        os.environ.get("NEO4J_URI", "").strip()
        or os.environ.get("RELATE_NEO4J_URI", "").strip()
    )
    neo4j_username = (
        os.environ.get("NEO4J_USERNAME", "").strip()
        or os.environ.get("RELATE_NEO4J_USERNAME", "").strip()
    )
    neo4j_password = (
        os.environ.get("NEO4J_PASSWORD", "").strip()
        or os.environ.get("RELATE_NEO4J_PASSWORD", "").strip()
    )
    auto_drop_raw = os.environ.get("DISPOSABLE_DB_AUTO_DROP", "false").strip().lower()
    return Settings(
        neo4j_uri=neo4j_uri,
        neo4j_username=neo4j_username,
        neo4j_password=neo4j_password,
        disposable_db_prefix=os.environ.get("DISPOSABLE_DB_PREFIX", "uc-").strip() or "uc-",
        disposable_db_auto_drop=auto_drop_raw in ("1", "true", "yes"),
        aura_api_client_id=os.environ.get("AURA_API_CLIENT_ID", "").strip(),
        aura_api_client_secret=os.environ.get("AURA_API_CLIENT_SECRET", "").strip(),
        aura_tenant_id=os.environ.get("AURA_TENANT_ID", "").strip(),
        aga_cloud_location=os.environ.get("AGA_CLOUD_LOCATION", "").strip(),
        aga_session_memory=os.environ.get("AGA_SESSION_MEMORY", "m_4GB").strip() or "m_4GB",
        demo_mode=os.environ.get("DEMO_MODE", "auto").strip().lower(),
        aga_pool_session_name=os.environ.get(
            "AGA_POOL_SESSION_NAME", "neo4j-industry-demos-pool"
        ).strip(),
        aga_ttl_minutes=int(os.environ.get("AGA_TTL_MINUTES", "30")),
        aga_cache_ttl_seconds=int(os.environ.get("AGA_CACHE_TTL_SECONDS", "120")),
        max_concurrent_aga_jobs=int(os.environ.get("MAX_CONCURRENT_AGA_JOBS", "3")),
        presenter_passcode=os.environ.get("PRESENTER_PASSCODE", "").strip(),
        repo_root=repo_root,
        catalog_path=repo_root / "catalog" / "use-cases.yaml",
        snapshots_root=repo_root / "frontend" / "src" / "data" / "snapshots",
    )
