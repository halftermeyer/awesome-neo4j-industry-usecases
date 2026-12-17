# Neo4j Industry Use Cases Demo Suite

**[Live Site](https://halftermeyer.github.io/awesome-neo4j-industry-usecases/)** — browse all 37 use cases interactively, no backend required.

An interactive showcase covering all **37 Neo4j Industry Use Cases** across **6 industry verticals**, powered by:

- **Disposable Per-Use-Case Neo4j Databases (Relate / Local Neo4j Enterprise):** Each use case gets its own isolated database (`uc-<use-case-id>`) running pure Cypher 25 with no APOC plugin and no RBAC/PBAC/ABAC layer, so official read and write queries (such as Configurable BOM `5.1 Get Variant`) execute for real and reset or drop cleanly per run.
- **Aura Graph Analytics (AGA) Standalone Serverless GDS Sessions:** Aura is used solely for serverless GDS compute via the Python `graphdatascience` client as a pass-through. Local/Relate disposable databases run GDS projections directly via `GraphDataScience`, while AGA serverless sessions receive the graph over Arrow/DataFrame upload (`gds.graph.construct`) and execute built-in GDS algorithms only (custom Java Pregel JARs are not supported on AGA serverless).
- **Zero-Dependency Offline Snapshot Mode:** All 37 use cases run seamlessly with zero credentials or running database.

---

## Key Capabilities

- **37-Node Interactive Graph Atlas (`#graph` ↔ `#list` + `⌘K` Command Palette):** Deterministic 6-constellation layout across Financial Services, Cybersecurity, Life Sciences & Healthcare, Manufacturing, Insurance, and Industry-Agnostic use cases with Pillar filtering (`Value`, `Explainability`, `Multi-Hop`, `Serverless GDS`).
- **60fps Electric Wave Traversal Stage:** Hop-by-hop plasma waves radiating from the root entity (double-click any node to dynamically re-root BFS traversal), **Story Playback vs. Lightning Speed** toggle (`S`), **X-Ray mode** (`X`), Explainability Path Ribbon, and interactive Node Inspector.
- **Verbatim Official Cypher Queries:** Official Neo4j Industry Use Case queries from Antora documentation are preserved verbatim across all 28 documented use cases.
- **Disposable Per-Use-Case Database Lifecycle:**
  - `POST /api/use-cases/{id}/execute` — execute Cypher (read or write) on `uc-<id>` with optional `resetBefore` / `dropAfter`.
  - `POST /api/use-cases/{id}/reset` — `CREATE OR REPLACE DATABASE \`uc-<id>\` WAIT` + pure-Cypher seed.
  - `DELETE /api/use-cases/{id}/database` — `DROP DATABASE \`uc-<id>\` IF EXISTS WAIT`.
- **Python `graphdatascience` Pass-Through (Local GDS & AGA Serverless):**
  - Disposable local/Relate DB: `GraphDataScience` projects (`gds.graph.project`), streams built-in algorithms, and drops the projection.
  - Standalone AGA serverless session: `GdsSessions` + Arrow/DataFrame upload via `gds.graph.construct(name, nodes_df, rels_df)` with singleflight coalescing, short-TTL caching, SSE progress fan-out, and one-click Teardown.
- **Nocturnal Stage + Boardroom Light Theme:** One-click projector-ready light mode toggle and full presenter keyboard navigation (`←`/`→`, `Space`, `R`, `S`, `X`, `G`/`Esc`, `⌘K`).

---

## Environment Variables

Copy `.env.example` to `.env` (never commit real credentials). When these variables are unset, the backend and frontend automatically run in **Offline Snapshot Mode** with all 37 use cases fully interactive.

| Variable | Required for | Default | Description |
| --- | --- | --- | --- |
| `NEO4J_URI` | Live disposable DBs | *(unset → offline)* | Local Relate / Neo4j Enterprise Bolt URI (`bolt://localhost:7687`) |
| `NEO4J_USERNAME` | Live disposable DBs | *(unset → offline)* | Local Neo4j username |
| `NEO4J_PASSWORD` | Live disposable DBs | *(unset → offline)* | Local Neo4j password |
| `DISPOSABLE_DB_PREFIX` | Optional | `uc-` | Prefix for per-use-case disposable database names (`uc-<id>`) |
| `DISPOSABLE_DB_AUTO_DROP` | Optional | `false` | Automatically drop disposable DB after `/execute` |
| `AURA_API_CLIENT_ID` | AGA serverless GDS | *(unset)* | Neo4j Aura API OAuth client ID (AGA only) |
| `AURA_API_CLIENT_SECRET` | AGA serverless GDS | *(unset)* | Neo4j Aura API OAuth client secret (AGA only) |
| `AURA_TENANT_ID` | Optional (AGA) | *(unset)* | Optional Aura tenant/project ID for standalone AGA sessions |
| `AGA_CLOUD_LOCATION` | Optional (AGA) | *(unset)* | Optional cloud location for standalone AGA (e.g. `gcp:europe-west1`) |
| `AGA_SESSION_MEMORY` | Optional (AGA) | `m_4GB` | Aura Graph Analytics serverless session memory tier (`m_2GB`, `m_4GB`, `m_8GB`, etc.) |

Additional optional runtime guardrails (all have sensible defaults in `.env.example`): `DEMO_MODE` (`auto` | `live` | `offline`), `AGA_POOL_SESSION_NAME`, `AGA_TTL_MINUTES` (`30`), `AGA_CACHE_TTL_SECONDS` (`120`), `MAX_CONCURRENT_AGA_JOBS` (`3`).

---

## Quick Start

### 1. Run Locally (Offline Snapshot Mode — Zero Credentials Required)

```bash
# Terminal 1 — FastAPI backend
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Terminal 2 — React + Vite frontend
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

### 2. Manage Disposable Per-Use-Case Databases (Relate / Local Neo4j Enterprise)

Every CLI command defaults to `--dry-run`; pass `--apply` once your local `.env` variables are exported:

```bash
# List disposable database names for all 37 use cases
python3 infra/relate/manage_disposable_dbs.py list

# Reset (CREATE OR REPLACE DATABASE + pure-Cypher seed) one use case
python3 infra/relate/manage_disposable_dbs.py reset --use-case configurable-bom --apply

# Drop a disposable database after a run
python3 infra/relate/manage_disposable_dbs.py drop --use-case configurable-bom --apply

# Regenerate offline JSON snapshots (if catalog/data changed)
python3 infra/seeders/generate_snapshots.py
```

### 3. Run Tests & CI Checks

```bash
# Backend pytest suite
pytest backend/tests/test_api.py

# Frontend TypeScript + official query CI checks
cd frontend
npm run ci
npm run build
```

---

## Presenter Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Open Command Palette (fuzzy search across 37 use cases & playlists) |
| `→` / `←` | Step slide beats (or `Shift+→` / `Shift+←` for next/previous use case) |
| `Space` | Play / Pause Guided Tour auto-advance timer ring |
| `R` | Replay Electric Wave traversal from active root node |
| `S` | Toggle **Story Playback** vs. **Lightning Speed** wave velocity |
| `X` | Toggle **X-Ray Mode** (hop badges `H0..H5` and all relationship types) |
| `G` / `Esc` | Return to the 37-Node Interactive Graph Atlas |
| Double-click node | Re-root BFS hop calculation and fire Electric Wave from clicked node |
