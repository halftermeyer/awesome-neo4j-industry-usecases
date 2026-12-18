import { ONTOLOGY_EXAMPLES } from "../lib/ontologyExamples";
import { parseHashRoute } from "../lib/ontologyParser";
import {
  buildOntologyViewerHash,
  parseOntologyExampleFromHash,
  resolveOntologyExampleId,
} from "../lib/ontologyUrl";

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`ontologyUrlCheck failed: ${message}`);
  }
}

const validExampleIds = new Set(ONTOLOGY_EXAMPLES.map((ex) => ex.id));
const defaultExampleId = ONTOLOGY_EXAMPLES[0].id;
const validUseCaseIds = new Set(["configurable-bom", "process-monitoring-cpa"]);

// 1. Canonical query format (?example=<id>) and GH Pages #/ prefix
assert(
  parseOntologyExampleFromHash("#ontology-viewer?example=openstudybuilder-modular-json", validExampleIds) ===
    "openstudybuilder-modular-json",
  "Canonical #ontology-viewer?example=<id> must resolve"
);
assert(
  parseOntologyExampleFromHash("#/ontology-viewer?example=openstudybuilder-modular-json", validExampleIds) ===
    "openstudybuilder-modular-json",
  "GH Pages #/ontology-viewer?example=<id> must resolve"
);
assert(
  parseOntologyExampleFromHash("#ontology-viewer?foo=1&example=blank", validExampleIds) === "blank",
  "Extra query parameters must not interfere with ?example="
);

// 2. Aliases (?ontology=<id> and #ontology-viewer/<id>)
assert(
  parseOntologyExampleFromHash("#ontology-viewer?ontology=cbom-json", validExampleIds) === "cbom-json",
  "?ontology=<id> alias must resolve"
);
assert(
  parseOntologyExampleFromHash("#ontology-viewer/ubo-json", validExampleIds) === "ubo-json",
  "#ontology-viewer/<id> path alias must resolve"
);
assert(
  parseOntologyExampleFromHash("#/ontology-viewer/attack-json", validExampleIds) === "attack-json",
  "#/ontology-viewer/<id> path alias must resolve"
);
assert(
  parseHashRoute("#ontology-viewer/openstudybuilder-modular-json", validUseCaseIds).view === "ontology-viewer",
  "parseHashRoute must route #ontology-viewer/<id> to ontology-viewer"
);
assert(
  parseHashRoute("#/ontology-viewer/openstudybuilder-modular-json", validUseCaseIds).view === "ontology-viewer",
  "parseHashRoute must route #/ontology-viewer/<id> to ontology-viewer"
);

// 3. Plain #ontology-viewer, unknown IDs, malformed encoding, and other routes
assert(
  parseOntologyExampleFromHash("#ontology-viewer", validExampleIds) === undefined,
  "Plain #ontology-viewer must return undefined"
);
assert(
  resolveOntologyExampleId("#ontology-viewer", validExampleIds, defaultExampleId) === defaultExampleId,
  "Plain #ontology-viewer must fall back to default example"
);
assert(
  parseOntologyExampleFromHash("#ontology-viewer?example=does-not-exist", validExampleIds) === undefined,
  "Unknown example ID must return undefined"
);
assert(
  resolveOntologyExampleId("#ontology-viewer?example=does-not-exist", validExampleIds, defaultExampleId) ===
    defaultExampleId,
  "Unknown example ID must fall back to default example"
);
assert(
  parseOntologyExampleFromHash("#ontology-viewer/does-not-exist", validExampleIds) === undefined,
  "Unknown path example ID must return undefined"
);
assert(
  parseOntologyExampleFromHash("#ontology-viewer/%E0%A4%A", validExampleIds) === undefined,
  "Malformed URI encoding must be ignored gracefully"
);
assert(
  parseOntologyExampleFromHash("#list?example=cpa-json", validExampleIds) === undefined,
  "Non-ontology-viewer routes must return undefined"
);

// 4. Building canonical hashes and round-tripping all ONTOLOGY_EXAMPLES
assert(
  buildOntologyViewerHash() === "#ontology-viewer",
  "buildOntologyViewerHash() without ID must return #ontology-viewer"
);
assert(
  buildOntologyViewerHash("openstudybuilder-modular-json") ===
    "#ontology-viewer?example=openstudybuilder-modular-json",
  "buildOntologyViewerHash(id) must return canonical #ontology-viewer?example=<id>"
);

for (const ex of ONTOLOGY_EXAMPLES) {
  const hash = buildOntologyViewerHash(ex.id);
  const parsed = parseOntologyExampleFromHash(hash, validExampleIds);
  assert(parsed === ex.id, `Round-trip failed for example "${ex.id}" (got "${parsed}")`);
  assert(
    parseHashRoute(hash, validUseCaseIds).view === "ontology-viewer",
    `parseHashRoute failed for generated hash "${hash}"`
  );
}

console.log(
  `ontologyUrlCheck passed (${ONTOLOGY_EXAMPLES.length} examples round-tripped, aliases & fallbacks verified).`
);
