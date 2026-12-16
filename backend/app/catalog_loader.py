"""Loads canonical 37-use-case catalog and deterministic offline snapshots."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any


class SnapshotStore:
    def __init__(self, snapshots_root: Path) -> None:
        self.snapshots_root = snapshots_root

    @lru_cache(maxsize=1)
    def get_catalog(self) -> dict[str, Any]:
        catalog_file = self.snapshots_root / "catalog.json"
        return json.loads(catalog_file.read_text(encoding="utf-8"))

    @lru_cache(maxsize=64)
    def get_use_case_snapshot(self, use_case_id: str) -> dict[str, Any] | None:
        safe_id = use_case_id.replace("/", "").replace("..", "")
        path = self.snapshots_root / "use-cases" / f"{safe_id}.json"
        if not path.exists():
            return None
        return json.loads(path.read_text(encoding="utf-8"))
