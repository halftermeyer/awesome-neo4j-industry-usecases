"""Application configuration using exact Cloud Agents secret environment variable names.

Live-mode variables (when unset, the app runs seamlessly in offline snapshot mode):
  - NEO4J_URI
  - NEO4J_USERNAME
  - NEO4J_PASSWORD
  - AURA_API_CLIENT_ID
  - AURA_API_CLIENT_SECRET
  - AURA_INSTANCEID
  - AURA_INSTANCENAME
  - AGA_SESSION_MEMORY (optional, default m_4GB)

Uses the 9 canonical database names directly as-is:
  catalog, finserv_tx, finserv_corp, insurance, lifesci_rd,
  lifesci_cq, manufacturing, cybersecurity, agnostic_ent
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
    aura_api_client_id: str
    aura_api_client_secret: str
    aura_instance_id: str
    aura_instance_name: str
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
    def aura_db_configured(self) -> bool:
        return bool(self.neo4j_uri and self.neo4j_username and self.neo4j_password)

    @property
    def aga_configured(self) -> bool:
        return bool(
            self.aura_db_configured
            and self.aura_api_client_id
            and self.aura_api_client_secret
            and self.aura_instance_id
        )

    @property
    def effective_mode(self) -> str:
        if self.demo_mode == "offline":
            return "offline"
        if self.demo_mode == "live":
            return "live" if self.aura_db_configured else "offline"
        return "live" if self.aura_db_configured else "offline"


def load_settings() -> Settings:
    repo_root = Path(__file__).resolve().parents[2]
    return Settings(
        neo4j_uri=os.environ.get("NEO4J_URI", "").strip(),
        neo4j_username=os.environ.get("NEO4J_USERNAME", "").strip(),
        neo4j_password=os.environ.get("NEO4J_PASSWORD", "").strip(),
        aura_api_client_id=os.environ.get("AURA_API_CLIENT_ID", "").strip(),
        aura_api_client_secret=os.environ.get("AURA_API_CLIENT_SECRET", "").strip(),
        aura_instance_id=os.environ.get("AURA_INSTANCEID", "").strip(),
        aura_instance_name=os.environ.get("AURA_INSTANCENAME", "").strip(),
        aga_session_memory=os.environ.get("AGA_SESSION_MEMORY", "m_4GB").strip() or "m_4GB",
        demo_mode=os.environ.get("DEMO_MODE", "auto").strip().lower(),
        aga_pool_session_name=os.environ.get("AGA_POOL_SESSION_NAME", "neo4j-industry-demos-pool").strip(),
        aga_ttl_minutes=int(os.environ.get("AGA_TTL_MINUTES", "30")),
        aga_cache_ttl_seconds=int(os.environ.get("AGA_CACHE_TTL_SECONDS", "120")),
        max_concurrent_aga_jobs=int(os.environ.get("MAX_CONCURRENT_AGA_JOBS", "3")),
        presenter_passcode=os.environ.get("PRESENTER_PASSCODE", "").strip(),
        repo_root=repo_root,
        catalog_path=repo_root / "catalog" / "use-cases.yaml",
        snapshots_root=repo_root / "frontend" / "src" / "data" / "snapshots",
    )
