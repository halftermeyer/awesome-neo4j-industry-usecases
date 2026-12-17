/**
 * CI check: verifies Ontology Viewer parser (Ontology JSON + Cypher Graph Type DDL),
 * preloaded examples, JSON formatting, and hash routing (#ontology-viewer).
 *
 * Run: npx tsx src/checks/ontologyParserCheck.ts
 * Exits 0 on success, 1 on failure.
 */

import {
  addNodeProperty,
  addNodeType,
  addRelProperty,
  addRelationship,
  addSupertype,
  addSupertypeProperty,
  createEditorHistory,
  deleteNodeProperty,
  deleteNodeType,
  deleteRelProperty,
  deleteRelationship,
  deleteSupertype,
  isOntologySchemaEmpty,
  makeEditorRelKey,
  pushEditorHistory,
  redoEditorHistory,
  renameNodeType,
  renameRelationship,
  renameSupertype,
  setNodeSupertype,
  toggleNodeSupertype,
  undoEditorHistory,
  updateNodeProperty,
  updateRelProperty,
  updateRelationship,
} from "../lib/ontologyEditorModel";
import { BLANK_ONTOLOGY_EXAMPLE_ID, ONTOLOGY_EXAMPLES } from "../lib/ontologyExamples";
import {
  formatOntologyJson,
  parseHashRoute,
  parseOntologyInput,
} from "../lib/ontologyParser";
import {
  generateCypherGraphTypeFromSchema,
  generateOntologyGraphSpecFromSchema,
  type ExtractedGraphSchema,
} from "../lib/schemaArtifacts";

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
    if (ex.id === BLANK_ONTOLOGY_EXAMPLE_ID) {
      assert(
        isOntologySchemaEmpty(res.schema),
        `Blank example "${ex.id}" must produce an empty schema`
      );
    } else {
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

// 7. Round-trip every preloaded example:
//    (a) canvas model -> JSON -> model
//    (b) DDL -> model -> DDL (and re-parse equivalence + idempotency)
function canonicalSchemaSignature(schema: ExtractedGraphSchema, includeSharedProps: boolean): string {
  const nodes = [...schema.nodeTypes]
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((n) => ({
      label: n.label,
      parents: [...n.parentLabels].sort(),
      props: [...n.properties]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((p) => `${p.name}:${p.cypherType}:${p.required ? "R" : "O"}:${p.isKey ? "K" : ""}`),
    }));
  const supers = [...schema.supertypes]
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((s) => ({
      label: s.label,
      children: [...s.childLabels].sort(),
      ...(includeSharedProps
        ? {
            shared: [...s.sharedProperties]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((p) => `${p.name}:${p.cypherType}:${p.required ? "R" : "O"}`),
          }
        : {}),
    }));
  const rels = [...schema.relTypes]
    .sort((a, b) => makeEditorRelKey(a).localeCompare(makeEditorRelKey(b)))
    .map((r) => ({
      key: makeEditorRelKey(r),
      super: Boolean(r.declaredOnSupertype),
      card: r.cardinality || "",
      props: [...r.properties]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((p) => `${p.name}:${p.cypherType}`),
    }));
  return JSON.stringify({ nodes, supers, rels });
}

for (const ex of ONTOLOGY_EXAMPLES) {
  const initial = parseOntologyInput(ex.content);
  if (!initial.ok) continue;

  // (a) canvas model -> JSON -> model
  const emittedJson = generateOntologyGraphSpecFromSchema(initial.schema, {
    title: initial.title,
    description: initial.description,
  });
  const reparsedFromJson = parseOntologyInput(emittedJson);
  assert(
    reparsedFromJson.ok && reparsedFromJson.format === "json",
    `Round-trip model->JSON->model failed for "${ex.id}": ${reparsedFromJson.ok ? "" : reparsedFromJson.error}`
  );
  if (reparsedFromJson.ok) {
    const sig1 = canonicalSchemaSignature(initial.schema, true);
    const sig2 = canonicalSchemaSignature(reparsedFromJson.schema, true);
    assert(
      sig1 === sig2,
      `Round-trip model->JSON->model drifted for "${ex.id}":\n  before: ${sig1}\n  after:  ${sig2}`
    );
  }

  // (b) DDL -> model -> DDL -> model
  const ddlStart =
    ex.format === "cypher"
      ? ex.content
      : generateCypherGraphTypeFromSchema(initial.schema, { title: initial.title });
  const ddlParsed1 = parseOntologyInput(ddlStart);
  assert(
    ddlParsed1.ok && ddlParsed1.format === "cypher",
    `DDL parse failed for "${ex.id}": ${ddlParsed1.ok ? "" : ddlParsed1.error}`
  );
  if (ddlParsed1.ok) {
    const ddlRegen1 = generateCypherGraphTypeFromSchema(ddlParsed1.schema, {
      title: ddlParsed1.title,
    });
    const ddlParsed2 = parseOntologyInput(ddlRegen1);
    assert(
      ddlParsed2.ok && ddlParsed2.format === "cypher",
      `Round-trip DDL->model->DDL re-parse failed for "${ex.id}": ${ddlParsed2.ok ? "" : ddlParsed2.error}`
    );
    if (ddlParsed2.ok) {
      const ddlSig1 = canonicalSchemaSignature(ddlParsed1.schema, false);
      const ddlSig2 = canonicalSchemaSignature(ddlParsed2.schema, false);
      assert(
        ddlSig1 === ddlSig2,
        `Round-trip DDL->model->DDL drifted for "${ex.id}":\n  before: ${ddlSig1}\n  after:  ${ddlSig2}`
      );
      const ddlRegen2 = generateCypherGraphTypeFromSchema(ddlParsed2.schema, {
        title: ddlParsed2.title,
      });
      assert(
        ddlRegen1 === ddlRegen2,
        `Canonical DDL generation is not idempotent for "${ex.id}"`
      );
    }
  }
}

// 8. Visual editor operations + two-way sync + undo/redo
const baseMinimal = parseOntologyInput(
  ONTOLOGY_EXAMPLES.find((e) => e.id === "minimal-json")!.content
);
assert(baseMinimal.ok, "minimal-json must parse for editor tests");
if (baseMinimal.ok) {
  let s = baseMinimal.schema;
  let hist = createEditorHistory(s);

  // Add node type
  const addedNode = addNodeType(s, "Warehouse", [], "Test");
  s = addedNode.schema;
  hist = pushEditorHistory(hist, s);
  assert(addedNode.createdLabel === "Warehouse", "addNodeType should create :Warehouse");
  assert(
    s.nodeTypes.some((n) => n.label === "Warehouse" && n.properties.some((p) => p.name === "id" && p.isKey)),
    "New node type should include default id IS KEY property"
  );

  // Add property & mark IS KEY (forces required=true)
  s = addNodeProperty(s, "Warehouse", { name: "code", cypherType: "STRING", required: false });
  const whBefore = s.nodeTypes.find((n) => n.label === "Warehouse")!;
  const codeIdx = whBefore.properties.findIndex((p) => p.name === "code");
  s = updateNodeProperty(s, "Warehouse", codeIdx, { isKey: true });
  const whAfter = s.nodeTypes.find((n) => n.label === "Warehouse")!;
  assert(
    whAfter.properties[codeIdx].isKey === true && whAfter.properties[codeIdx].required === true,
    "Setting IS KEY on a property must also mark it required (NOT NULL)"
  );

  // Verify composite REQUIRE (warehouse.id, warehouse.code) IS KEY round-trips through Cypher DDL
  const ddlWithKey = generateCypherGraphTypeFromSchema(s, { title: "Test" });
  assert(
    ddlWithKey.includes("REQUIRE (warehouse.id, warehouse.code) IS KEY"),
    "Generated Cypher DDL must emit composite REQUIRE (...) IS KEY"
  );
  const reparsedKey = parseOntologyInput(ddlWithKey);
  assert(
    reparsedKey.ok &&
      reparsedKey.schema.nodeTypes
        .find((n) => n.label === "Warehouse")!
        .properties.filter((p) => p.isKey)
        .map((p) => p.name)
        .join(",") === "id,code",
    "Composite IS KEY must round-trip through Cypher DDL"
  );

  // Delete property
  s = deleteNodeProperty(s, "Warehouse", codeIdx);
  assert(
    !s.nodeTypes.find((n) => n.label === "Warehouse")!.properties.some((p) => p.name === "code"),
    "deleteNodeProperty must remove the property"
  );

  // Draw relationship + cardinality + properties + self-loop toggle
  const addedRel = addRelationship(s, "Warehouse", "Product", "STORES", { cardinality: "1:N" });
  s = addedRel.schema;
  s = addRelProperty(s, addedRel.createdKey, { name: "aisle", cypherType: "INTEGER" });
  s = updateRelProperty(s, addedRel.createdKey, 0, { name: "binCount", cypherType: "INTEGER" });

  // Verify cardinality & rel property round-trip in BOTH JSON and Cypher DDL
  const jsonWithCard = generateOntologyGraphSpecFromSchema(s, { title: "Test" });
  const ddlWithCard = generateCypherGraphTypeFromSchema(s, { title: "Test" });
  const parsedJsonCard = parseOntologyInput(jsonWithCard);
  const parsedDdlCard = parseOntologyInput(ddlWithCard);
  assert(
    parsedJsonCard.ok &&
      parsedJsonCard.schema.relTypes.find((r) => r.type === "STORES")?.cardinality === "1:N",
    "Relationship cardinality must round-trip through Ontology JSON"
  );
  assert(
    parsedDdlCard.ok &&
      parsedDdlCard.schema.relTypes.find((r) => r.type === "STORES")?.cardinality === "1:N",
    "Relationship cardinality must round-trip through Cypher DDL"
  );

  // Toggle self-loop ON and rename relationship
  const selfUpdated = updateRelationship(s, addedRel.createdKey, { isSelfLoop: true });
  s = selfUpdated.schema;
  assert(
    s.relTypes.some((r) => r.type === "STORES" && r.sourceLabel === "Warehouse" && r.targetLabel === "Warehouse"),
    "Toggling isSelfLoop=true must set targetLabel === sourceLabel"
  );
  const renamedRel = renameRelationship(s, selfUpdated.nextKey, "TRANSFERS_TO");
  assert(renamedRel.ok, "renameRelationship should succeed");
  if (renamedRel.ok) {
    s = renamedRel.schema;
    s = deleteRelProperty(s, renamedRel.newKey, 0);
    s = deleteRelationship(s, renamedRel.newKey);
    assert(!s.relTypes.some((r) => r.type === "TRANSFERS_TO"), "deleteRelationship must remove relationship");
  }

  // Inline multi-label rename (& and :)
  const multiRenamed = renameNodeType(s, "Warehouse", "Hub&Actor:LogisticsAsset");
  assert(multiRenamed.ok, "renameNodeType with & and : multi-label syntax must succeed");
  if (multiRenamed.ok) {
    s = multiRenamed.schema;
    const hub = s.nodeTypes.find((n) => n.label === "Hub");
    assert(
      Boolean(hub && hub.parentLabels.includes("Actor") && hub.parentLabels.includes("LogisticsAsset")),
      "Multi-label inline rename must set primary label and parentLabels"
    );
    assert(
      s.supertypes.some((st) => st.label === "LogisticsAsset"),
      "Multi-label inline rename must materialize new supertype"
    );
  }

  // Supertype operations: add, rename, shared property inheritance, drag node onto node, delete
  const addedSuper = addSupertype(s, "Tracked", ["Hub"]);
  s = addedSuper.schema;
  s = addSupertypeProperty(s, "Tracked", { name: "trackingCode", cypherType: "STRING", required: true });
  assert(
    s.nodeTypes.find((n) => n.label === "Hub")!.inheritedProperties.some((ip) => ip.name === "trackingCode"),
    "Supertype shared properties must propagate to child inheritedProperties"
  );
  const renamedSuper = renameSupertype(s, "Tracked", "Traceable");
  assert(renamedSuper.ok, "renameSupertype must succeed");
  if (renamedSuper.ok) {
    s = renamedSuper.schema;
    assert(
      s.nodeTypes.find((n) => n.label === "Hub")!.parentLabels.includes("Traceable"),
      "renameSupertype must update child parentLabels"
    );
  }
  s = toggleNodeSupertype(s, "Hub", "Traceable", false);
  assert(
    !s.nodeTypes.find((n) => n.label === "Hub")!.parentLabels.includes("Traceable"),
    "toggleNodeSupertype(false) must detach supertype"
  );
  s = deleteSupertype(s, "Traceable");
  assert(!s.supertypes.some((st) => st.label === "Traceable"), "deleteSupertype must remove supertype");

  // Drag concrete node onto another concrete node -> promotes target to supertype
  s = setNodeSupertype(s, "Hub", "Customer");
  assert(
    s.supertypes.some((st) => st.label === "Customer" && st.childLabels.includes("Hub")),
    "setNodeSupertype onto a concrete node must promote target to abstract supertype"
  );

  // Delete node cascades attached relationships
  const beforeDel = s;
  s = deleteNodeType(s, "Hub");
  assert(!s.nodeTypes.some((n) => n.label === "Hub"), "deleteNodeType must remove node");

  // Undo / Redo
  hist = pushEditorHistory(hist, beforeDel);
  hist = pushEditorHistory(hist, s);
  const undone = undoEditorHistory(hist);
  assert(undone.present.nodeTypes.some((n) => n.label === "Hub"), "Undo must restore deleted node");
  const redone = redoEditorHistory(undone);
  assert(!redone.present.nodeTypes.some((n) => n.label === "Hub"), "Redo must reapply deletion");
}

// 9. Blank ontology round-trip (JSON + Format + Cypher 25 DDL) and empty-state rendering path
const blankExample = ONTOLOGY_EXAMPLES.find((e) => e.id === BLANK_ONTOLOGY_EXAMPLE_ID);
assert(Boolean(blankExample), "Missing blank ontology example");
if (blankExample) {
  const blankFormatted = formatOntologyJson(blankExample.content);
  assert(blankFormatted.ok, "formatOntologyJson must succeed on blank ontology JSON");

  const blankParsed = parseOntologyInput(blankExample.content);
  assert(
    blankParsed.ok && blankParsed.format === "json",
    `Blank ontology failed to parse: ${blankParsed.ok ? "" : blankParsed.error}`
  );
  if (blankParsed.ok) {
    assert(
      isOntologySchemaEmpty(blankParsed.schema),
      "Blank ontology must trigger empty-canvas starting state (isOntologySchemaEmpty === true)"
    );

    const blankJsonOut = generateOntologyGraphSpecFromSchema(blankParsed.schema, {
      title: blankParsed.title,
      description: blankParsed.description,
    });
    const blankJsonReparsed = parseOntologyInput(blankJsonOut);
    assert(
      blankJsonReparsed.ok && isOntologySchemaEmpty(blankJsonReparsed.schema),
      "Blank ontology JSON round-trip must succeed and remain empty"
    );

    const blankDdlOut = generateCypherGraphTypeFromSchema(blankParsed.schema, {
      title: blankParsed.title,
    });
    assert(
      blankDdlOut.includes("CREATE GRAPH TYPE"),
      "Blank ontology Cypher 25 DDL must emit a minimal CREATE GRAPH TYPE statement"
    );
    const blankDdlReparsed = parseOntologyInput(blankDdlOut);
    assert(
      blankDdlReparsed.ok &&
        blankDdlReparsed.format === "cypher" &&
        isOntologySchemaEmpty(blankDdlReparsed.schema),
      `Blank ontology Cypher DDL round-trip failed: ${blankDdlReparsed.ok ? "" : blankDdlReparsed.error}`
    );

    // Empty-state transitions to non-empty on adding first node or supertype
    const withNode = addNodeType(blankParsed.schema, "Entity", [], blankParsed.title);
    assert(
      !isOntologySchemaEmpty(withNode.schema),
      "Adding a node type to blank schema must dismiss empty-canvas state"
    );
    const withSuper = addSupertype(blankParsed.schema, "Asset", [], blankParsed.title);
    assert(
      !isOntologySchemaEmpty(withSuper.schema),
      "Adding a supertype to blank schema must dismiss empty-canvas state"
    );

    // Resetting to blank ontology is undoable
    let blankHist = createEditorHistory(withNode.schema);
    blankHist = pushEditorHistory(blankHist, blankParsed.schema);
    assert(isOntologySchemaEmpty(blankHist.present), "New blank ontology action must set empty schema");
    const restored = undoEditorHistory(blankHist);
    assert(
      !isOntologySchemaEmpty(restored.present) &&
        restored.present.nodeTypes.some((n) => n.label === "Entity"),
      "Undo after New blank ontology must restore previous schema"
    );
  }
}

console.log(
  `ontologyParser CI check: ${ONTOLOGY_EXAMPLES.length} examples + round-trip (JSON & DDL) + visual editor ops + syntax/error/hash-route cases`
);
if (errors.length > 0) {
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
} else {
  console.log("  ✓ All checks passed");
  process.exit(0);
}
