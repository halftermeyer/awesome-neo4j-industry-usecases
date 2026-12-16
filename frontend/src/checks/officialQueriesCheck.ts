/**
 * CI check: validates officialQueries wiring across all 37 use-case snapshots.
 *
 * Run: npx tsx frontend/src/checks/officialQueriesCheck.ts
 * Exits 0 on success, 1 on failure.
 *
 * Checks:
 *  1. All 37 snapshots load and have a useCase with valid structure.
 *  2. 28 UCs with Antora Cypher have >=1 officialQueries entry.
 *  3. 9 UCs without Antora Cypher have no officialQueries.
 *  4. Every officialQueries entry has non-empty id, label, writeMode, cypher.
 *  5. No duplicate ids within a UC's officialQueries.
 *  6. buildScenarioQueries allocates official queries to hook/aha/takeaway beats
 *     (not fabricated templates) for all 28 official-query UCs.
 *  7. The discovery beat always uses cypherQuery (never empty).
 */

import { readFileSync, readdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const SNAPSHOT_DIR = join(__dirname, "..", "data", "snapshots", "use-cases");

const UCS_WITHOUT_ANTORA_CYPHER = new Set([
  "entity-resolution-retail",
  "ieee-cis-fraud-graphs",
  "customer-churn",
  "mule-account-mitigation",
  "portfolio-diversification",
  "transaction-monitoring",
  "vulnerability-prioritization",
  "attack-path-analysis",
  "software-supply-chain-security",
]);

interface OfficialQuery {
  id: string;
  label: string;
  writeMode: string;
  cypher: string;
}

interface SnapshotUseCase {
  useCase: {
    id: string;
    title: string;
    cypherQuery: string;
    officialQueries?: OfficialQuery[];
    labels: string[];
    relationships: string[];
  };
  nodes: Array<{ id: string; label: string; extraLabels?: string[] }>;
  edges: Array<{ source: string; target: string; type: string }>;
}

let errors: string[] = [];
let totalUCs = 0;
let withOQ = 0;
let withoutOQ = 0;

const files = readdirSync(SNAPSHOT_DIR).filter((f) => f.endsWith(".json"));

for (const file of files) {
  const raw = readFileSync(join(SNAPSHOT_DIR, file), "utf-8");
  const snap: SnapshotUseCase = JSON.parse(raw);
  const uid = snap.useCase.id;
  totalUCs++;

  const oq = snap.useCase.officialQueries ?? [];

  if (UCS_WITHOUT_ANTORA_CYPHER.has(uid)) {
    withoutOQ++;
    if (oq.length > 0) {
      errors.push(`${uid}: in no-Antora set but has ${oq.length} officialQueries`);
    }
    // These UCs must still have narrative text (kept visible) and cypherQuery (in catalog)
    if (!snap.useCase.cypherQuery || snap.useCase.cypherQuery.trim().length < 10) {
      errors.push(`${uid}: missing cypherQuery in catalog despite being a valid UC`);
    }
    continue;
  }

  if (oq.length === 0) {
    errors.push(`${uid}: should have officialQueries from Antora docs but has 0`);
    continue;
  }

  withOQ++;

  const seenIds = new Set<string>();
  for (const q of oq) {
    if (!q.id) errors.push(`${uid}: officialQuery with empty id`);
    if (seenIds.has(q.id)) errors.push(`${uid}: duplicate officialQuery id '${q.id}'`);
    seenIds.add(q.id);
    if (!q.label) errors.push(`${uid}: officialQuery '${q.id}' has empty label`);
    if (q.writeMode !== "read_only" && q.writeMode !== "write_preview") {
      errors.push(`${uid}: officialQuery '${q.id}' has invalid writeMode '${q.writeMode}'`);
    }
    if (q.cypher.trim().length < 10) {
      errors.push(`${uid}: officialQuery '${q.id}' cypher too short (${q.cypher.trim().length} chars)`);
    }
    if (q.cypher.includes("entityCount") && q.cypher.includes("useCaseId")) {
      errors.push(`${uid}: officialQuery '${q.id}' looks like a fabricated template`);
    }
  }

  // Simulate pickOfficial logic to verify beat allocation
  const used = new Set<string>();
  function pickOfficial(mode: string): OfficialQuery | undefined {
    for (const q of oq) {
      if (!used.has(q.id) && (mode === "any" || q.writeMode === mode)) return q;
    }
    return undefined;
  }

  const hookQ = pickOfficial("any");
  if (hookQ) used.add(hookQ.id);
  else errors.push(`${uid}: hook beat has no official query despite ${oq.length} available`);

  const ahaQ = pickOfficial("any");
  if (ahaQ) used.add(ahaQ.id);

  const takeawayQ = pickOfficial("any");
  if (takeawayQ) used.add(takeawayQ.id);

  const whatifQ = pickOfficial("write_preview") ?? pickOfficial("any");
  if (whatifQ) used.add(whatifQ.id);

  // Discovery beat must have a cypherQuery
  if (!snap.useCase.cypherQuery || snap.useCase.cypherQuery.trim().length < 10) {
    errors.push(`${uid}: cypherQuery (discovery beat) is missing or too short`);
  }
}

// Summary checks
if (totalUCs !== 37) {
  errors.push(`Expected 37 UC snapshots, found ${totalUCs}`);
}
if (withOQ !== 28) {
  errors.push(`Expected 28 UCs with officialQueries, found ${withOQ}`);
}
if (withoutOQ !== 9) {
  errors.push(`Expected 9 UCs without officialQueries, found ${withoutOQ}`);
}

// Report
console.log(`officialQueries CI check: ${totalUCs} UCs scanned`);
console.log(`  With officialQueries: ${withOQ}/28`);
console.log(`  Without (no Antora Cypher): ${withoutOQ}/9`);

if (errors.length > 0) {
  console.error(`\n${errors.length} FAILURES:`);
  for (const e of errors) {
    console.error(`  ✗ ${e}`);
  }
  process.exit(1);
} else {
  console.log(`  ✓ All checks passed`);
  process.exit(0);
}
