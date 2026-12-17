/**
 * CI check: verifies Ontology Viewer parser (Ontology JSON + Cypher Graph Type DDL),
 * preloaded examples, JSON formatting, and hash routing (#ontology-viewer).
 *
 * Run: npx tsx src/checks/ontologyParserCheck.ts
 * Exits 0 on success, 1 on failure.
 */

import { ONTOLOGY_EXAMPLES } from "../lib/ontologyExamples";
import {
  formatOntologyJson,
  parseHashRoute,
  parseOntologyInput,
} from "../lib/ontologyParser";

const errors: string[] = [];

function assert(cond: boolean, message: string): void {
  if (!cond) errors.push(message);
}

// 1. Every preloaded example must parse cleanly with matching format and non-empty schema
for (const ex of ONTOLOGY_EXAMPLES) {
  const res = parseOntologyInput(ex.content);
  assert(res.ok, `Example "${ex.id}" failed to parse: ${res.ok ? "" : res.error}`);
  if (res.ok) {
    assert(
      res.format === ex.format,
      `Example "${ex.id}" format mismatch: expected ${ex.format}, got ${res.format}`
    );
    assert(
      res.schema.nodeTypes.length > 0,
      `Example "${ex.id}" produced 0 nodeTypes`
    );
    assert(
      res.schema.relTypes.length > 0,
      `Example "${ex.id}" produced 0 relTypes`
    );
  }
}

// 2. CPA Ontology JSON & Cypher Graph Type must preserve :WorkflowStep supertype and :PRECEDES self-loop
const cpaJson = ONTOLOGY_EXAMPLES.find((e) => e.id === "cpa-json");
assert(Boolean(cpaJson), "Missing cpa-json example");
if (cpaJson) {
  const parsed = parseOntologyInput(cpaJson.content);
  assert(parsed.ok, "cpa-json should parse");
  if (parsed.ok) {
    const wf = parsed.schema.supertypes.find((s) => s.label === "WorkflowStep");
    assert(Boolean(wf), "cpa-json must include :WorkflowStep supertype");
    const precedes = parsed.schema.relTypes.find(
      (r) =>
        r.type === "PRECEDES" &&
        r.sourceLabel === "WorkflowStep" &&
        r.targetLabel === "WorkflowStep"
    );
    assert(Boolean(precedes?.declaredOnSupertype), "cpa-json must preserve supertype self-loop :PRECEDES");
  }
}

const cpaCypher = ONTOLOGY_EXAMPLES.find((e) => e.id === "cpa-cypher");
assert(Boolean(cpaCypher), "Missing cpa-cypher example");
if (cpaCypher) {
  const parsed = parseOntologyInput(cpaCypher.content);
  assert(parsed.ok, "cpa-cypher should parse");
  if (parsed.ok) {
    const op = parsed.schema.nodeTypes.find((n) => n.label === "Operation");
    assert(
      Boolean(op && op.parentLabels.includes("WorkflowStep") && op.parentLabels.includes("Resource")),
      "cpa-cypher :Operation must inherit both :WorkflowStep and :Resource"
    );
    const precedes = parsed.schema.relTypes.find(
      (r) =>
        r.type === "PRECEDES" &&
        r.sourceLabel === "WorkflowStep" &&
        r.targetLabel === "WorkflowStep"
    );
    assert(Boolean(precedes?.declaredOnSupertype), "cpa-cypher must detect :PRECEDES on :WorkflowStep supertype");
  }
}

// 3. Custom CREATE GRAPH TYPE syntax (reversed arrow, inline props without =>, self-loop)
const customCypher = `
CREATE OR REPLACE GRAPH TYPE CustomNet {
  (a:Service&Infra { id :: STRING NOT NULL, tier :: INTEGER }),
  (b:Database&Infra => { id :: STRING NOT NULL }),
  (:Service)-[:CALLS { latencyMs :: FLOAT }]->(:Service),
  (:Database)<-[:READS_FROM]-(:Service)
};
`;
const customParsed = parseOntologyInput(customCypher);
assert(customParsed.ok, `Custom CREATE GRAPH TYPE failed: ${customParsed.ok ? "" : customParsed.error}`);
if (customParsed.ok) {
  assert(customParsed.format === "cypher", "Custom CREATE GRAPH TYPE should detect cypher format");
  assert(customParsed.title === "CustomNet", `Expected title CustomNet, got ${customParsed.title}`);
  assert(customParsed.schema.supertypes.some((s) => s.label === "Infra"), "Expected :Infra supertype");
  const readsFrom = customParsed.schema.relTypes.find((r) => r.type === "READS_FROM");
  assert(
    Boolean(readsFrom && readsFrom.sourceLabel === "Service" && readsFrom.targetLabel === "Database"),
    "Reversed arrow (:Database)<-[:READS_FROM]-(:Service) must normalize to Service -> Database"
  );
}

// 4. Error handling: empty, broken JSON, invalid root, garbage Cypher must fail cleanly
const emptyRes = parseOntologyInput("   ");
assert(!emptyRes.ok, "Empty input must fail validation");

const badJsonRes = parseOntologyInput('{ "nodeTypes": [ }');
assert(!badJsonRes.ok && badJsonRes.format === "json", "Broken JSON must return json error");

const missingFieldsRes = parseOntologyInput('{ "hello": "world" }');
assert(!missingFieldsRes.ok, "JSON without nodeTypes/relationshipTypes must fail");

const badCypherRes = parseOntologyInput("SELECT * FROM users;");
assert(!badCypherRes.ok && badCypherRes.format === "cypher", "Non-graph-type text must fail cleanly");

// 5. JSON formatter helper
const fmtOk = formatOntologyJson('{"nodeTypes":[{"label":"A"}]}');
assert(fmtOk.ok && fmtOk.formatted.includes("\n  "), "formatOntologyJson should pretty-print valid JSON");
const fmtBad = formatOntologyJson("{bad");
assert(!fmtBad.ok, "formatOntologyJson should fail on invalid JSON");

// 6. Hash routing (#ontology-viewer, GitHub Pages #/ontology-viewer, #list, #demo/<id>)
const validIds = new Set(["configurable-bom", "process-monitoring-cpa"]);
assert(parseHashRoute("#ontology-viewer", validIds).view === "ontology-viewer", "#ontology-viewer must route to ontology-viewer");
assert(parseHashRoute("#/ontology-viewer", validIds).view === "ontology-viewer", "#/ontology-viewer (GH Pages 404 fallback) must route to ontology-viewer");
assert(parseHashRoute("#ontology-viewer?example=cpa", validIds).view === "ontology-viewer", "#ontology-viewer with query must route to ontology-viewer");
assert(parseHashRoute("#list", validIds).view === "list", "#list must route to list");
assert(parseHashRoute("#demo/configurable-bom", validIds).view === "stage", "#demo/configurable-bom must route to stage");
assert(parseHashRoute("#graph", validIds).view === "atlas", "#graph must route to atlas");
assert(parseHashRoute("", validIds).view === "atlas", "empty hash must route to atlas");

console.log(`ontologyParser CI check: ${ONTOLOGY_EXAMPLES.length} examples + syntax/error/hash-route cases`);
if (errors.length > 0) {
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
} else {
  console.log("  ✓ All checks passed");
  process.exit(0);
}
