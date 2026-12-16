"""Shared utilities for deterministic Neo4j seeding and offline snapshot generation."""

from __future__ import annotations

import math
import os
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parents[2]
CATALOG_PATH = REPO_ROOT / "catalog" / "use-cases.yaml"
SNAPSHOT_ROOT = REPO_ROOT / "frontend" / "src" / "data" / "snapshots"


def load_catalog() -> dict[str, Any]:
    with CATALOG_PATH.open("r", encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def compute_hop_distances(
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    root_id: str,
) -> dict[str, int]:
    """BFS hop distance from root_id (undirected fallback so every node gets a deterministic wave hop)."""
    adj: dict[str, list[str]] = {n["id"]: [] for n in nodes}
    for e in edges:
        if e["source"] in adj and e["target"] in adj:
            adj[e["source"]].append(e["target"])
            adj[e["target"]].append(e["source"])
    dist: dict[str, int] = {}
    if root_id not in adj and nodes:
        root_id = nodes[0]["id"]
    queue = [root_id]
    dist[root_id] = 0
    idx = 0
    while idx < len(queue):
        curr = queue[idx]
        idx += 1
        for nxt in adj.get(curr, []):
            if nxt not in dist:
                dist[nxt] = dist[curr] + 1
                queue.append(nxt)
    max_d = max(dist.values(), default=0)
    for n in nodes:
        if n["id"] not in dist:
            dist[n["id"]] = max_d + 1
    return dist


def apply_radial_layout(
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    root_id: str,
    width: float = 1120.0,
    height: float = 680.0,
    seed_angle: float = -math.pi / 2,
) -> list[dict[str, Any]]:
    """Deterministic multi-ring radial layout grouped by BFS hop for crisp 60fps Electric Wave visuals."""
    hops = compute_hop_distances(nodes, edges, root_id)
    by_hop: dict[int, list[dict[str, Any]]] = {}
    for n in nodes:
        h = hops[n["id"]]
        n["hop"] = h
        by_hop.setdefault(h, []).append(n)

    cx, cy = width * 0.5, height * 0.5
    max_hop = max(by_hop.keys(), default=1)
    max_rx = width * 0.41
    max_ry = height * 0.39

    for h, group in sorted(by_hop.items()):
        count = len(group)
        if h == 0 and count == 1:
            group[0]["x"] = round(cx, 1)
            group[0]["y"] = round(cy, 1)
            continue
        frac = h / max(max_hop, 1)
        rx = max_rx * (0.28 + 0.72 * frac)
        ry = max_ry * (0.28 + 0.72 * frac)
        angle_offset = seed_angle + (h * 0.42)
        for i, node in enumerate(group):
            theta = angle_offset + (2 * math.pi * i) / max(count, 1)
            jitter = 1.0 + (0.06 if i % 2 == 0 else -0.05)
            node["x"] = round(cx + math.cos(theta) * rx * jitter, 1)
            node["y"] = round(cy + math.sin(theta) * ry * jitter, 1)
    return nodes
