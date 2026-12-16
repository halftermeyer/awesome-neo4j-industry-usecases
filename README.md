# Neo4j Industry Use Cases Demo Suite

**[Live Site](https://halftermeyer.github.io/awesome-neo4j-industry-usecases/)** — browse all 37 use cases interactively, no backend required.

An executive-grade, multi-user interactive showcase covering all **37 Neo4j Industry Use Cases** across **6 industry verticals**, powered by **Neo4j Aura Business Critical (Multi-DB)**, **Aura Graph Analytics (Serverless GDS Sessions)**, and native **RBAC / PBAC / ABAC** security.

Inspired by `halftermeyer/AoC-2026`'s nocturnal electric-wave stagecraft and Neo4j's `#graph` ↔ `#list` sitemap navigator, Milestone 1 delivers the complete **37-node Interactive Graph Atlas** plus **8 cross-industry Flagship Demos** (with interactive preview graphs for the remaining 29 catalog entries) and runs seamlessly in both **Live Aura Mode** and **Zero-Dependency Offline Snapshot Mode**.

---

## Key Capabilities (Milestone 1)

- **37-Node Interactive Graph Atlas (`#graph` ↔ `#list` + `⌘K` Command Palette):** Deterministic 6-constellation layout across Financial Services, Cybersecurity, Life Sciences & Healthcare, Manufacturing, Insurance, and Industry-Agnostic use cases with Pillar filtering (`Value`, `Explainability`, `RBAC/Gov`, `Multi-Hop`, `Serverless GDS`).
- **60fps Electric Wave Traversal Stage:** Hop-by-hop plasma waves radiating from the root entity (double-click any node to dynamically re-root BFS traversal), **Story Playback vs. Lightning Speed** toggle (`S`), **X-Ray mode** (`X`), Explainability Path Ribbon, and interactive Node Inspector.
- **8 Cross-Industry Live Flagship Demos:**
  1. `ubo-company-ownership` — Company Ownership & UBO (`finserv_corp`)
  2. `account-takeover-fraud` — Account Takeover (ATO) Fraud (`finserv_tx`)
  3. `claims-fraud` — Staged-Accident Claims Fraud (`insurance`)
  4. `unified-quality-graph` — Unified GMP Quality Graph (`lifesci_cq`)
  5. `patient-journey` — Longitudinal Patient Journey (`lifesci_cq`)
  6. `process-monitoring-cpa` — Shop-Floor Critical Path Analysis (`manufacturing`)
  7. `attack-path-analysis` — Lateral-Movement Attack Path Analysis (`cybersecurity`)
  8. `effective-access-analysis` — IAM Effective Access Analysis (`agnostic_ent`)
- **Live Neo4j RBAC / PBAC / ABAC Persona Switcher:** Instant visual redaction & sub-graph pruning diff (`DENY READ` on PII/PHI/SIU fields, `DENY MATCH` on QA complaints, `FOR (r:Resource) WHERE r.classification = 'public'`, and Neo4j 2026.06+ native user tags `abac.native.user_tags()`).
- **Multi-User Concurrency & Zero-Write Safety:**
  - Read-only RBAC roles + `RoutingControl.READ` Bolt pools.
  - Interactive What-If simulations execute inside strict ACID `tx.rollback()` isolation (`0` persisted writes).
  - Single shared pooled **Aura Graph Analytics** serverless session (`asyncio.Lock`, `.stream()`-only, singleflight request coalescing, short-TTL caching, SSE progress fan-out, and one-click Teardown).
- **Nocturnal Stage + Boardroom Light Theme:** One-click projector-ready light mode toggle and full presenter keyboard navigation (`←`/`→`, `Space`, `R`, `S`, `X`, `G`/`Esc`, `⌘K`).

---

## Environment Variables

Copy `.env.example` to `.env` (never commit real credentials). When these variables are unset, the backend and frontend automatically run in **Offline Snapshot Mode** with all 37 use cases fully interactive. When set, the app automatically switches to **Live AuraDB + Aura Graph Analytics Mode**.

| Variable | Required for Live Mode | Default | Description |
| --- | --- | --- | --- |
| `NEO4J_URI` | Yes | *(unset → offline)* | Neo4j Aura Business Critical connection URI (`neo4j+s://...`) |
| `NEO4J_USERNAME` | Yes | *(unset → offline)* | Database username |
| `NEO4J_PASSWORD` | Yes | *(unset → offline)* | Database password |
| `AURA_API_CLIENT_ID` | For live AGA / Multi-DB API | *(unset)* | Neo4j Aura API OAuth client ID |
| `AURA_API_CLIENT_SECRET` | For live AGA / Multi-DB API | *(unset)* | Neo4j Aura API OAuth client secret |
| `AURA_INSTANCEID` | For live AGA / Multi-DB API | *(unset)* | Aura Business Critical instance ID (no underscore before `ID`) |
| `AURA_INSTANCENAME` | Optional metadata | *(unset)* | Aura Business Critical instance name |
| `AGA_SESSION_MEMORY` | Optional | `m_4GB` | Aura Graph Analytics serverless session memory tier (`m_2GB`, `m_4GB`, `m_8GB`, etc.) |

Additional optional runtime guardrails (all have sensible defaults in `.env.example`): `DEMO_MODE` (`auto` | `live` | `offline`), `AGA_POOL_SESSION_NAME`, `AGA_TTL_MINUTES` (`30`), `AGA_CACHE_TTL_SECONDS` (`120`), `MAX_CONCURRENT_AGA_JOBS` (`3`).

---

## 9 Canonical Domain Databases (Aura Business Critical Multi-DB)

Database names are used directly as-is with no prefix:

| Database | Scope |
| --- | --- |
| `catalog` | 37-node Atlas Meta-Graph & curated tour playlists |
| `finserv_tx` | Retail banking transactions, ATO, synthetic ID, fraud rings, mules |
| `finserv_corp` | Investment banking, UBO ownership, mutual funds, portfolio contagion |
| `insurance` | Claims fraud rings & sequential quote-manipulation fraud |
| `lifesci_rd` | Competitive intelligence & single/multi-omics R&D |
| `lifesci_cq` | Clinical patient journey, drug safety (FAERS), GMP unified quality graph |
| `manufacturing` | EV route planning, configurable BOM, engineering traceability, process CPA |
| `cybersecurity` | Unified Security Knowledge Graph (VPEM, attack path analysis, SBOM) |
| `agnostic_ent` | Entity resolution, IT service blast radius, IAM effective access analysis |

### Recommended Aura Business Critical Sizing

- **Presenter / Small Team (1–10 concurrent users):** **8 GB RAM** Aura Business Critical instance + 1 shared `m_2GB` or `m_4GB` Aura Graph Analytics session.
- **Workshops & Public Multi-User Events (50–100+ concurrent users):** **16 GB RAM** Aura Business Critical instance + 1 shared `m_4GB` AGA session with singleflight coalescing (`MAX_CONCURRENT_AGA_JOBS=3`).
- **Mass-Audience Keynotes (500+ QR viewers):** Serve the static offline snapshot build (`cd frontend && npm run build`) from any CDN/static host for zero Aura load.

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

### 2. Run with Docker Compose

```bash
cp .env.example .env   # optionally fill in Aura credentials
docker compose up --build
```

### 3. Provision & Seed Live Aura Business Critical (Dry-Run by Default)

Every provisioning script defaults to `--dry-run`; pass `--apply` once your `.env` secrets are exported:

```bash
# 1. Provision the 9 domain databases via Aura API v2beta1
python3 infra/aura/provision_multidb.py          # dry-run
python3 infra/aura/provision_multidb.py --apply  # live apply

# 2. Apply read-only RBAC / PBAC / ABAC roles & demo users on `system` DB
python3 infra/security/apply_rbac.py             # dry-run
python3 infra/security/apply_rbac.py --apply     # live apply

# 3. Idempotently seed `catalog` + 8 flagship demos
python3 infra/seeders/seed_aura.py               # dry-run
python3 infra/seeders/seed_aura.py --apply       # live apply

# 4. Regenerate offline JSON snapshots (if catalog/data changed)
python3 infra/seeders/generate_snapshots.py
```

### 4. Build Static Offline Bundle

```bash
cd frontend
npm run typecheck
npm run build
# Deploy frontend/dist/ to any static host — all 37 use cases work with zero backend.
```

---

## Presenter Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Open Command Palette (fuzzy search across 37 use cases, 9 DBs, 5 playlists) |
| `→` / `←` | Next / Previous stop in active Guided Tour playlist |
| `Space` | Play / Pause Guided Tour auto-advance timer ring |
| `R` | Replay Electric Wave traversal from active root node |
| `S` | Toggle **Story Playback** vs. **Lightning Speed** wave velocity |
| `X` | Toggle **X-Ray Mode** (hop badges `H0..H5` and all relationship types) |
| `G` / `Esc` | Return to the 37-Node Interactive Graph Atlas |
| Double-click node | Re-root BFS hop calculation and fire Electric Wave from clicked node |
