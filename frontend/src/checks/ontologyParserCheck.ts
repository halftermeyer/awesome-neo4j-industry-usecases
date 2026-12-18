/**
 * CI check: verifies Ontology Viewer parser (Ontology JSON + Cypher Graph Type DDL),
 * preloaded examples, JSON formatting, and hash routing (#ontology-viewer).
 *
 * Run: npx tsx src/checks/ontologyParserCheck.ts
 * Exits 0 on success, 1 on failure.
 */

import { readFileSync } from "node:fs";
import {
  addNodeProperty,
  addNodeType,
  addRelProperty,
  addRelationship,
  addSupertype,
  addSupertypeProperty,
  computeSupertypeHierarchy,
  createEditorHistory,
  deleteNodeProperty,
  deleteNodeType,
  deleteRelProperty,
  deleteRelationship,
  deleteSupertype,
  isOntologySchemaEmpty,
  makeEditorRelKey,
  nestSupertype,
  pushEditorHistory,
  redoEditorHistory,
  renameNodeType,
  renameRelationship,
  renameSupertype,
  setNodeSupertype,
  toggleNodeSupertype,
  toggleSupertypeParent,
  undoEditorHistory,
  unnestSupertype,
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
  detectRedundantInheritance,
  generateCypherGraphTypeFromSchema,
  generateOntologyGraphSpecFromSchema,
  type ExtractedGraphSchema,
} from "../lib/schemaArtifacts";
import {
  resolveConnectEndpoint,
  shouldCommitConnection,
  type ProjectedNodeAnchor,
  type ProjectedSuperAnchor,
} from "../lib/schemaCanvasHitTest";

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
      assert(
        res.warnings.length === 0,
        `Example "${ex.id}" produced ${res.warnings.length} warning(s): ${res.warnings.join("; ")}`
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

// 10. OGS 2.0.0 fixture (agent-orchestra-poc.ogs.json): keyed maps, labels, constraints, supertypes, round-trip
const ogs2FixtureRaw = readFileSync(
  new URL("./fixtures/agent-orchestra-poc.ogs.json", import.meta.url),
  "utf8"
);
const ogs2Parsed = parseOntologyInput(ogs2FixtureRaw);
assert(
  ogs2Parsed.ok && ogs2Parsed.format === "json",
  `OGS 2.0.0 fixture failed to parse: ${ogs2Parsed.ok ? "" : ogs2Parsed.error}`
);
if (ogs2Parsed.ok) {
  const { schema, warnings } = ogs2Parsed;
  assert(
    schema.nodeTypes.length === 36,
    `OGS 2.0.0 fixture expected 36 nodeTypes, got ${schema.nodeTypes.length}`
  );
  assert(
    schema.relTypes.length === 57,
    `OGS 2.0.0 fixture expected 57 relTypes, got ${schema.relTypes.length}`
  );
  assert(
    warnings.length === 0,
    `OGS 2.0.0 fixture expected 0 warnings (zero unresolved endpoints), got ${warnings.length}: ${warnings.join("; ")}`
  );

  // Zero unresolved endpoints: every sourceLabel / targetLabel exists in nodeTypes or supertypes
  const knownEndpoints = new Set([
    ...schema.nodeTypes.map((n) => n.label),
    ...schema.supertypes.map((s) => s.label),
  ]);
  for (const rt of schema.relTypes) {
    assert(
      knownEndpoints.has(rt.sourceLabel) && knownEndpoints.has(rt.targetLabel),
      `OGS 2.0.0 unresolved endpoint in (${rt.sourceLabel})-[:${rt.type}]->(${rt.targetLabel})`
    );
  }

  // Concrete supertypes (Agent, Inbox, Ref, Entity) vs abstract supertype (Day)
  for (const concreteSuper of ["Agent", "Inbox", "Ref", "Entity"]) {
    const st = schema.supertypes.find((s) => s.label === concreteSuper);
    assert(
      Boolean(st && st.abstract === false && st.childLabels.length > 0),
      `OGS 2.0.0 concrete supertype :${concreteSuper} must be present with abstract=false`
    );
  }
  const daySuper = schema.supertypes.find((s) => s.label === "Day");
  assert(
    Boolean(
      daySuper &&
        daySuper.abstract === true &&
        daySuper.childLabels.includes("InboxDay") &&
        daySuper.childLabels.includes("WorkDay") &&
        !schema.nodeTypes.some((n) => n.label === "Day")
    ),
    "OGS 2.0.0 undeclared implied label :Day must become an abstract supertype for InboxDay & WorkDay"
  );

  // Optional labels on :Part must be preserved as optionalLabels, not promoted to supertypes
  const partNode = schema.nodeTypes.find((n) => n.label === "Part");
  assert(
    Boolean(
      partNode &&
        partNode.optionalLabels?.includes("Product") &&
        partNode.optionalLabels?.includes("Assembly") &&
        !partNode.parentLabels.includes("Product") &&
        !partNode.parentLabels.includes("Assembly")
    ),
    "OGS 2.0.0 :Part labels.optional must be stored in optionalLabels (not parentLabels)"
  );

  // Constraints (KEY & UNIQUE) and rich property metadata (one_of, dimension, description)
  const agentId = schema.nodeTypes.find((n) => n.label === "Agent")?.properties.find((p) => p.name === "id");
  assert(
    Boolean(agentId && agentId.required && agentId.isKey && agentId.description),
    "OGS 2.0.0 KEY constraint must mark Agent.id as required & isKey and keep description"
  );
  const refProps = schema.nodeTypes.find((n) => n.label === "Ref")?.properties || [];
  assert(
    refProps.filter((p) => p.isKey && p.required).map((p) => p.name).sort().join(",") === "db,key",
    "OGS 2.0.0 composite KEY constraint must mark Ref.db and Ref.key as required & isKey"
  );
  const avId = schema.nodeTypes.find((n) => n.label === "AgentVersion")?.properties.find((p) => p.name === "id");
  assert(
    Boolean(avId && avId.required && avId.isKey),
    "OGS 2.0.0 UNIQUE constraint must mark AgentVersion.id as required & isKey"
  );
  const saRole = schema.nodeTypes.find((n) => n.label === "SoftwareAgent")?.properties.find((p) => p.name === "role");
  assert(
    Boolean(saRole && saRole.oneOf && saRole.oneOf.length === 5 && saRole.oneOf.includes("coordinator")),
    "OGS 2.0.0 property one_of must be preserved on SoftwareAgent.role"
  );
  const factEmb = schema.nodeTypes.find((n) => n.label === "Fact")?.properties.find((p) => p.name === "embedding");
  assert(
    Boolean(factEmb && factEmb.cypherType === "LIST<FLOAT>" && factEmb.dimension === 768),
    "OGS 2.0.0 property dimension must be preserved on Fact.embedding"
  );

  // Round-trip through Ontology JSON generator
  const emittedOgsJson = generateOntologyGraphSpecFromSchema(schema, {
    title: ogs2Parsed.title,
    description: ogs2Parsed.description,
  });
  const reparsedOgsJson = parseOntologyInput(emittedOgsJson);
  assert(
    reparsedOgsJson.ok && reparsedOgsJson.format === "json",
    `OGS 2.0.0 round-trip model->JSON->model failed: ${reparsedOgsJson.ok ? "" : reparsedOgsJson.error}`
  );
  if (reparsedOgsJson.ok) {
    const sigBefore = canonicalSchemaSignature(schema, true);
    const sigAfter = canonicalSchemaSignature(reparsedOgsJson.schema, true);
    assert(
      sigBefore === sigAfter,
      `OGS 2.0.0 round-trip model->JSON->model drifted:\n  before: ${sigBefore}\n  after:  ${sigAfter}`
    );
    assert(
      reparsedOgsJson.schema.nodeTypes.length === 36 && reparsedOgsJson.schema.relTypes.length === 57,
      "OGS 2.0.0 JSON round-trip must preserve 36 nodes and 57 relationships"
    );
  }

  // Round-trip through Cypher Graph Type DDL generator
  const emittedOgsDdl1 = generateCypherGraphTypeFromSchema(schema, { title: ogs2Parsed.title });
  const reparsedOgsDdl1 = parseOntologyInput(emittedOgsDdl1);
  assert(
    reparsedOgsDdl1.ok && reparsedOgsDdl1.format === "cypher",
    `OGS 2.0.0 DDL round-trip parse 1 failed: ${reparsedOgsDdl1.ok ? "" : reparsedOgsDdl1.error}`
  );
  if (reparsedOgsDdl1.ok) {
    assert(
      reparsedOgsDdl1.schema.nodeTypes.length === 36 && reparsedOgsDdl1.schema.relTypes.length === 57,
      `OGS 2.0.0 DDL round-trip expected 36 nodes / 57 rels, got ${reparsedOgsDdl1.schema.nodeTypes.length} / ${reparsedOgsDdl1.schema.relTypes.length}`
    );
    const emittedOgsDdl2 = generateCypherGraphTypeFromSchema(reparsedOgsDdl1.schema, {
      title: reparsedOgsDdl1.title,
    });
    const reparsedOgsDdl2 = parseOntologyInput(emittedOgsDdl2);
    assert(
      reparsedOgsDdl2.ok && reparsedOgsDdl2.format === "cypher",
      `OGS 2.0.0 DDL round-trip parse 2 failed: ${reparsedOgsDdl2.ok ? "" : reparsedOgsDdl2.error}`
    );
    if (reparsedOgsDdl2.ok) {
      const ddlSig1 = canonicalSchemaSignature(reparsedOgsDdl1.schema, false);
      const ddlSig2 = canonicalSchemaSignature(reparsedOgsDdl2.schema, false);
      assert(ddlSig1 === ddlSig2, "OGS 2.0.0 DDL->model->DDL round-trip must be stable");
      const emittedOgsDdl3 = generateCypherGraphTypeFromSchema(reparsedOgsDdl2.schema, {
        title: reparsedOgsDdl2.title,
      });
      assert(emittedOgsDdl2 === emittedOgsDdl3, "OGS 2.0.0 canonical DDL generation must be idempotent");
    }
  }
}

// 11. OGS 2.0.0 endpoint fallback ({ node } without label)
const ogs2FallbackRes = parseOntologyInput(
  JSON.stringify({
    schema: "https://neo4j.com/docs/ontology-graph-spec/2.0.0/schema.json",
    name: "Fallback Endpoint Test",
    nodes: {
      "src-node": { labels: { identifier: "SourceNode" } },
      "tgt-node": { labels: { identifier: "TargetNode" } },
    },
    relationships: {
      link: { type: "LINKS_TO", from: { node: "src-node" }, to: { node: "tgt-node" } },
    },
  })
);
assert(
  ogs2FallbackRes.ok &&
    ogs2FallbackRes.warnings.length === 0 &&
    ogs2FallbackRes.schema.relTypes.length === 1 &&
    ogs2FallbackRes.schema.relTypes[0].sourceLabel === "SourceNode" &&
    ogs2FallbackRes.schema.relTypes[0].targetLabel === "TargetNode",
  "OGS 2.0.0 endpoints with only { node } must resolve via referenced node's labels.identifier"
);

// 12. Supertype-in-supertype nesting (pure multi-label set inclusion, transitive membership,
//     empty supertypes, cycle prevention, unnesting, rename/delete, and OGS 2.0 / JSON / DDL round-trips)
{
  const blankRes = parseOntologyInput(
    ONTOLOGY_EXAMPLES.find((e) => e.id === BLANK_ONTOLOGY_EXAMPLE_ID)!.content
  );
  assert(blankRes.ok, "Blank ontology must parse for nesting checks");
  if (blankRes.ok) {
    let s = blankRes.schema;
    // Create 3 supertypes: Animal, Mammal, Pet + concrete nodes Dog, Cat, Bird
    s = addNodeType(s, "Dog", [], "Animals").schema;
    s = addNodeType(s, "Cat", [], "Animals").schema;
    s = addNodeType(s, "Bird", [], "Animals").schema;
    s = addSupertype(s, "Animal", ["Bird"], "Animals").schema;
    s = addSupertype(s, "Mammal", ["Cat"], "Animals").schema;
    s = addSupertype(s, "Pet", ["Dog"], "Animals").schema;
    s = addSupertypeProperty(s, "Animal", { name: "species", cypherType: "STRING", required: true }, "Animals");

    // Nest Pet inside Mammal, then nest Mammal inside Animal (transitive 3-level hierarchy)
    s = nestSupertype(s, "Pet", "Mammal", "Animals");
    s = nestSupertype(s, "Mammal", "Animal", "Animals");

    const dog = s.nodeTypes.find((n) => n.label === "Dog")!;
    const cat = s.nodeTypes.find((n) => n.label === "Cat")!;
    const bird = s.nodeTypes.find((n) => n.label === "Bird")!;
    assert(
      dog.parentLabels.includes("Pet") &&
        dog.parentLabels.includes("Mammal") &&
        dog.parentLabels.includes("Animal"),
      "Transitive nesting must propagate :Mammal and :Animal to :Dog parentLabels"
    );
    assert(
      dog.inheritedProperties.some((ip) => ip.name === "species" && ip.fromLabel === "Animal"),
      "Transitively nested :Dog must inherit shared properties from :Animal"
    );
    assert(
      cat.parentLabels.includes("Mammal") && cat.parentLabels.includes("Animal"),
      "Nesting :Mammal inside :Animal must propagate :Animal to :Cat"
    );
    assert(
      bird.parentLabels.includes("Animal") && !bird.parentLabels.includes("Mammal"),
      ":Bird must remain only in :Animal"
    );

    const h = computeSupertypeHierarchy(s);
    assert(
      h.directParents.get("Pet")?.join(",") === "Mammal" &&
        h.directParents.get("Mammal")?.join(",") === "Animal" &&
        (h.directParents.get("Animal")?.length ?? -1) === 0,
      "computeSupertypeHierarchy must compute Hasse-reduced directParents Pet -> Mammal -> Animal"
    );
    assert(
      h.ancestors.get("Pet")?.has("Animal") &&
        h.descendants.get("Animal")?.has("Pet") &&
        h.depth.get("Animal") === 0 &&
        h.depth.get("Mammal") === 1 &&
        h.depth.get("Pet") === 2,
      "computeSupertypeHierarchy must compute transitive ancestors, descendants, and depth"
    );

    // Adding a new node to :Pet must transitively inherit :Mammal and :Animal
    s = addNodeType(s, "Hamster", [], "Animals").schema;
    s = setNodeSupertype(s, "Hamster", "Pet", "Animals");
    const hamster = s.nodeTypes.find((n) => n.label === "Hamster")!;
    assert(
      hamster.parentLabels.includes("Pet") &&
        hamster.parentLabels.includes("Mammal") &&
        hamster.parentLabels.includes("Animal"),
      "setNodeSupertype onto nested :Pet must transitively add :Mammal and :Animal"
    );

    // Cycle prevention: self-nesting and nesting ancestor into descendant must be no-ops
    const beforeCycle = canonicalSchemaSignature(s, true);
    s = nestSupertype(s, "Animal", "Animal", "Animals");
    s = nestSupertype(s, "Animal", "Pet", "Animals");
    s = nestSupertype(s, "Mammal", "Pet", "Animals");
    assert(
      canonicalSchemaSignature(s, true) === beforeCycle,
      "Cycle prevention must reject self-nesting and ancestor-into-descendant nesting"
    );

    // Empty supertype nesting before concrete members are added
    s = addSupertype(s, "EmptyOuter", [], "Animals").schema;
    s = addSupertype(s, "EmptyInner", [], "Animals").schema;
    s = nestSupertype(s, "EmptyInner", "EmptyOuter", "Animals");
    const hEmpty = computeSupertypeHierarchy(s);
    assert(
      hEmpty.directParents.get("EmptyInner")?.join(",") === "EmptyOuter",
      "Empty supertype :EmptyInner must nest cleanly inside :EmptyOuter"
    );

    // JSON round-trip preserves both populated and empty nested supertypes
    const nestedJson = generateOntologyGraphSpecFromSchema(s, { title: "Animals" });
    const reparsedJson = parseOntologyInput(nestedJson);
    assert(
      reparsedJson.ok &&
        canonicalSchemaSignature(reparsedJson.schema, true) === canonicalSchemaSignature(s, true),
      "Nested supertypes (populated + empty) must round-trip losslessly through Ontology JSON"
    );
    if (reparsedJson.ok) {
      const hJson = computeSupertypeHierarchy(reparsedJson.schema);
      assert(
        hJson.directParents.get("Pet")?.join(",") === "Mammal" &&
          hJson.directParents.get("Mammal")?.join(",") === "Animal" &&
          hJson.directParents.get("EmptyInner")?.join(",") === "EmptyOuter",
        "Hierarchy must be preserved after Ontology JSON round-trip"
      );
    }

    // Cypher 25 DDL round-trip preserves both populated and empty nested supertypes + idempotency
    const nestedDdl1 = generateCypherGraphTypeFromSchema(s, { title: "Animals" });
    const reparsedDdl1 = parseOntologyInput(nestedDdl1);
    assert(
      reparsedDdl1.ok && reparsedDdl1.format === "cypher",
      `Nested supertypes Cypher DDL round-trip parse failed: ${reparsedDdl1.ok ? "" : reparsedDdl1.error}`
    );
    if (reparsedDdl1.ok) {
      const hDdl = computeSupertypeHierarchy(reparsedDdl1.schema);
      assert(
        hDdl.directParents.get("Pet")?.join(",") === "Mammal" &&
          hDdl.directParents.get("Mammal")?.join(",") === "Animal" &&
          hDdl.directParents.get("EmptyInner")?.join(",") === "EmptyOuter",
        "Hierarchy must be preserved after Cypher 25 DDL round-trip"
      );
      const nestedDdl2 = generateCypherGraphTypeFromSchema(reparsedDdl1.schema, { title: "Animals" });
      assert(
        nestedDdl1 === nestedDdl2,
        "Nested supertypes Cypher 25 DDL generation must be idempotent"
      );
    }

    // Rename nested supertype updates parent's childLabels and concrete parentLabels
    const renamedInner = renameSupertype(s, "EmptyInner", "EmptyLeaf", "Animals");
    assert(renamedInner.ok, "renameSupertype on nested supertype must succeed");
    if (renamedInner.ok) {
      s = renamedInner.schema;
      const hRenamed = computeSupertypeHierarchy(s);
      assert(
        hRenamed.directParents.get("EmptyLeaf")?.join(",") === "EmptyOuter",
        "Renaming nested supertype must preserve parent-child nesting"
      );
    }

    // Unnesting: unnest :Mammal from :Animal (and empty :EmptyLeaf from :EmptyOuter)
    s = unnestSupertype(s, "Mammal", "Animal", "Animals");
    s = toggleSupertypeParent(s, "EmptyLeaf", "EmptyOuter", false, "Animals");
    const hUnnested = computeSupertypeHierarchy(s);
    assert(
      (hUnnested.directParents.get("Mammal")?.length ?? -1) === 0 &&
        hUnnested.directParents.get("Pet")?.join(",") === "Mammal" &&
        !s.nodeTypes.find((n) => n.label === "Cat")!.parentLabels.includes("Animal") &&
        !s.nodeTypes.find((n) => n.label === "Dog")!.parentLabels.includes("Animal") &&
        (hUnnested.directParents.get("EmptyLeaf")?.length ?? -1) === 0,
      "unnestSupertype must detach :Animal from :Mammal and its transitive concrete members, and unnest empty supertypes"
    );
  }

  // OGS 2.0.0 pure multi-label set inclusion via labels.implied (without explicit labelHierarchy)
  const ogs2NestedRes = parseOntologyInput(
    JSON.stringify({
      schema: "https://neo4j.com/docs/ontology-graph-spec/2.0.0/schema.json",
      name: "OGS2 Nested Set Inclusion",
      nodes: {
        dog: { labels: { identifier: "Dog", implied: ["Mammal", "Animal"] } },
        cat: { labels: { identifier: "Cat", implied: ["Mammal", "Animal"] } },
        bird: { labels: { identifier: "Bird", implied: ["Animal"] } },
      },
      relationships: {},
    })
  );
  assert(ogs2NestedRes.ok, "OGS 2.0.0 nested labels.implied sample must parse");
  if (ogs2NestedRes.ok) {
    const hOgs = computeSupertypeHierarchy(ogs2NestedRes.schema);
    assert(
      hOgs.directParents.get("Mammal")?.join(",") === "Animal" &&
        (hOgs.directParents.get("Animal")?.length ?? -1) === 0,
      "OGS 2.0.0 pure set inclusion (members(Mammal) ⊂ members(Animal)) must detect Mammal inside Animal"
    );
  }
}

// 13. All relationship combinations (node->node, node->supertype, supertype->node,
//     supertype->supertype, node self-loop, supertype self-loop — including empty & nested supertypes)
//     across model creation, JSON/DDL round-trip, and canvas Connect/Shift+Drag hit-testing
{
  const blankRes = parseOntologyInput(
    ONTOLOGY_EXAMPLES.find((e) => e.id === BLANK_ONTOLOGY_EXAMPLE_ID)!.content
  );
  assert(blankRes.ok, "Blank ontology must parse for relationship combination checks");
  if (blankRes.ok) {
    let s = blankRes.schema;
    s = addNodeType(s, "Alpha", [], "RelCombos").schema;
    s = addNodeType(s, "Beta", [], "RelCombos").schema;
    s = addSupertype(s, "SuperOuter", ["Alpha"], "RelCombos").schema;
    s = addSupertype(s, "SuperInner", [], "RelCombos").schema;
    s = nestSupertype(s, "SuperInner", "SuperOuter", "RelCombos");
    s = addSupertype(s, "SuperEmpty", [], "RelCombos").schema;

    // 1. node -> node
    s = addRelationship(s, "Alpha", "Beta", "NODE_TO_NODE", undefined, "RelCombos").schema;
    // 2. node -> supertype
    s = addRelationship(s, "Alpha", "SuperEmpty", "NODE_TO_SUPER", undefined, "RelCombos").schema;
    // 3. supertype -> node
    s = addRelationship(s, "SuperOuter", "Beta", "SUPER_TO_NODE", undefined, "RelCombos").schema;
    // 4. supertype -> supertype (sibling + nested outer->inner + nested inner->outer)
    s = addRelationship(s, "SuperOuter", "SuperEmpty", "SUPER_TO_SUPER", undefined, "RelCombos").schema;
    s = addRelationship(s, "SuperOuter", "SuperInner", "OUTER_TO_INNER", undefined, "RelCombos").schema;
    s = addRelationship(s, "SuperInner", "SuperOuter", "INNER_TO_OUTER", undefined, "RelCombos").schema;
    // 5. self-loop on node
    s = addRelationship(s, "Alpha", "Alpha", "NODE_SELF", undefined, "RelCombos").schema;
    // 6. self-loop on supertype (populated & empty)
    s = addRelationship(s, "SuperOuter", "SuperOuter", "SUPER_SELF", undefined, "RelCombos").schema;
    s = addRelationship(s, "SuperEmpty", "SuperEmpty", "EMPTY_SUPER_SELF", undefined, "RelCombos").schema;

    const expectedRels: Array<[string, string, string, boolean]> = [
      ["Alpha", "NODE_TO_NODE", "Beta", false],
      ["Alpha", "NODE_TO_SUPER", "SuperEmpty", true],
      ["SuperOuter", "SUPER_TO_NODE", "Beta", true],
      ["SuperOuter", "SUPER_TO_SUPER", "SuperEmpty", true],
      ["SuperOuter", "OUTER_TO_INNER", "SuperInner", true],
      ["SuperInner", "INNER_TO_OUTER", "SuperOuter", true],
      ["Alpha", "NODE_SELF", "Alpha", false],
      ["SuperOuter", "SUPER_SELF", "SuperOuter", true],
      ["SuperEmpty", "EMPTY_SUPER_SELF", "SuperEmpty", true],
    ];

    for (const [src, type, tgt, isSuper] of expectedRels) {
      const found = s.relTypes.find(
        (r) => r.sourceLabel === src && r.type === type && r.targetLabel === tgt
      );
      assert(
        Boolean(found && Boolean(found.declaredOnSupertype) === isSuper),
        `Model must preserve (${src})-[:${type}]->(${tgt}) with declaredOnSupertype=${isSuper}`
      );
    }

    // JSON round-trip preserves all 9 relationships (including empty & nested supertype edges)
    const comboJson = generateOntologyGraphSpecFromSchema(s, { title: "RelCombos" });
    const parsedComboJson = parseOntologyInput(comboJson);
    assert(
      parsedComboJson.ok &&
        canonicalSchemaSignature(parsedComboJson.schema, true) === canonicalSchemaSignature(s, true),
      "All 6 relationship endpoint combinations must round-trip losslessly through Ontology JSON"
    );

    // Cypher 25 DDL round-trip preserves all 9 relationships & stays idempotent
    const comboDdl1 = generateCypherGraphTypeFromSchema(s, { title: "RelCombos" });
    const parsedComboDdl1 = parseOntologyInput(comboDdl1);
    assert(
      parsedComboDdl1.ok && parsedComboDdl1.format === "cypher",
      `Relationship combinations Cypher DDL round-trip parse failed: ${parsedComboDdl1.ok ? "" : parsedComboDdl1.error}`
    );
    if (parsedComboDdl1.ok) {
      for (const [src, type, tgt, isSuper] of expectedRels) {
        const found = parsedComboDdl1.schema.relTypes.find(
          (r) => r.sourceLabel === src && r.type === type && r.targetLabel === tgt
        );
        assert(
          Boolean(found && Boolean(found.declaredOnSupertype) === isSuper),
          `Cypher DDL round-trip must preserve (${src})-[:${type}]->(${tgt})`
        );
      }
      const comboDdl2 = generateCypherGraphTypeFromSchema(parsedComboDdl1.schema, {
        title: "RelCombos",
      });
      assert(
        comboDdl1 === comboDdl2,
        "Relationship combinations Cypher 25 DDL generation must be idempotent"
      );
    }

    // Toggling isSelfLoop on a supertype relationship via updateRelationship
    const s2sKey = makeEditorRelKey({
      sourceLabel: "SuperOuter",
      type: "SUPER_TO_SUPER",
      targetLabel: "SuperEmpty",
    });
    const toggledSelf = updateRelationship(s, s2sKey, { isSelfLoop: true }, "RelCombos");
    assert(
      toggledSelf.schema.relTypes.some(
        (r) =>
          r.type === "SUPER_TO_SUPER" &&
          r.sourceLabel === "SuperOuter" &&
          r.targetLabel === "SuperOuter"
      ),
      "updateRelationship(isSelfLoop: true) on a supertype relationship must produce a supertype self-loop"
    );
  }

  // Canvas Connect / Shift+Drag hit-testing for all combinations (Venn & IS_A modes)
  const nodes: ProjectedNodeAnchor[] = [
    { label: "Alpha", sx: 160, sy: 210, radius: 14 }, // inside SuperOuter
    { label: "Beta", sx: 620, sy: 210, radius: 14 }, // standalone concrete node
  ];
  const vennSupers: ProjectedSuperAnchor[] = [
    { label: "SuperOuter", lx: 200, ly: 60, hitR: 84, sx: 200, sy: 200, screenR: 130, depth: 0 },
    { label: "SuperInner", lx: 245, ly: 145, hitR: 76, sx: 245, sy: 205, screenR: 52, depth: 1 },
    { label: "SuperEmpty", lx: 460, ly: 120, hitR: 76, sx: 460, sy: 200, screenR: 72, depth: 0 },
  ];

  // node -> node (concrete node orb inside SuperOuter wins over SuperOuter container)
  const hitAlpha = resolveConnectEndpoint(nodes, vennSupers, 160, 210, "venn");
  const hitBeta = resolveConnectEndpoint(nodes, vennSupers, 620, 210, "venn");
  assert(
    hitAlpha?.kind === "node" && hitAlpha.label === "Alpha" && hitBeta?.kind === "node" && hitBeta.label === "Beta",
    "Connect hit-test must resolve concrete node orbs (even inside Venn containers)"
  );

  // supertype -> supertype via Venn interior & rim (not just header!)
  const hitOuterInterior = resolveConnectEndpoint(nodes, vennSupers, 110, 200, "venn");
  const hitEmptyRim = resolveConnectEndpoint(nodes, vennSupers, 460 + 75, 200, "venn");
  assert(
    hitOuterInterior?.kind === "supertype" &&
      hitOuterInterior.label === "SuperOuter" &&
      hitEmptyRim?.kind === "supertype" &&
      hitEmptyRim.label === "SuperEmpty",
    "Connect hit-test must resolve supertype Venn interiors and rims for supertype -> supertype"
  );

  // supertype -> supertype on nested supertypes (inner depth=1 beats outer depth=0)
  const hitInnerInterior = resolveConnectEndpoint(nodes, vennSupers, 255, 215, "venn");
  assert(
    hitInnerInterior?.kind === "supertype" && hitInnerInterior.label === "SuperInner",
    "Connect hit-test must prioritize inner nested supertype over enclosing outer supertype"
  );

  // supertype header hit (including wide headers beyond 48px)
  const hitWideHeader = resolveConnectEndpoint(nodes, vennSupers, 200 + 70, 60, "venn");
  assert(
    hitWideHeader?.kind === "supertype" && hitWideHeader.label === "SuperOuter",
    "Connect hit-test must cover full measured width of supertype headers"
  );

  // IS_A mode supertype star hit-testing
  const isaSupers: ProjectedSuperAnchor[] = [
    { label: "SuperOuter", lx: 200, ly: 80, hitR: 23, sx: 200, sy: 80, screenR: 21, depth: 0 },
    { label: "SuperEmpty", lx: 420, ly: 80, hitR: 23, sx: 420, sy: 80, screenR: 21, depth: 0 },
  ];
  const isaSrc = resolveConnectEndpoint(nodes, isaSupers, 200, 80, "isa");
  const isaTgt = resolveConnectEndpoint(nodes, isaSupers, 420, 80, "isa");
  assert(
    isaSrc?.kind === "supertype" &&
      isaSrc.label === "SuperOuter" &&
      isaTgt?.kind === "supertype" &&
      isaTgt.label === "SuperEmpty",
    "IS_A mode connect hit-test must resolve elevated supertype stars"
  );

  // Commit rules: distinct endpoints always commit; self-loops require drag movement
  assert(
    shouldCommitConnection("SuperOuter", "SuperEmpty", false) === true &&
      shouldCommitConnection("Alpha", "SuperOuter", true) === true &&
      shouldCommitConnection("SuperOuter", "Beta", true) === true &&
      shouldCommitConnection("SuperOuter", "SuperOuter", true) === true &&
      shouldCommitConnection("Alpha", "Alpha", true) === true &&
      shouldCommitConnection("SuperOuter", "SuperOuter", false) === false &&
      shouldCommitConnection("Alpha", "Alpha", false) === false,
    "shouldCommitConnection must allow all distinct pairs, allow moved self-loops, and ignore stationary clicks"
  );
}

// 13. Endpoint-accurate supertype export descriptions, appliesToSourceSubtypes/appliesToTargetSubtypes/declaredOn,
//     redundant transitive inheritance detection + Hasse-reduced JSON export, and legacy appliesToSubtypes import
{
  const blankRes = parseOntologyInput(
    ONTOLOGY_EXAMPLES.find((e) => e.id === BLANK_ONTOLOGY_EXAMPLE_ID)!.content
  );
  if (blankRes.ok) {
    let s = blankRes.schema;
    s = addSupertype(s, "A", [], "Verification").schema;
    s = addSupertype(s, "B", [], "Verification").schema;
    s = addSupertype(s, "C", [], "Verification").schema;
    s = nestSupertype(s, "B", "C", "Verification");
    s = addNodeType(s, "Entity", ["A"], "Verification").schema;
    s = addNodeType(s, "Entity2", ["A", "B", "C"], "Verification").schema;
    s = addNodeType(s, "Entity3", ["C"], "Verification").schema;
    s = addRelationship(s, "Entity", "Entity", "RELATES_TO", undefined, "Verification").schema;
    s = addRelationship(s, "Entity2", "A", "RELATES_TO", undefined, "Verification").schema;
    s = addRelationship(s, "A", "B", "RELATES_TO", undefined, "Verification").schema;
    s = addRelationship(s, "Entity2", "Entity", "RELATES_TO", undefined, "Verification").schema;
    s = addRelationship(s, "Entity3", "B", "RELATES_TO", undefined, "Verification").schema;
    s = addRelationship(s, "C", "C", "RELATES_TO", undefined, "Verification").schema;

    // Redundant inheritance detection on Entity2 (C via B)
    const redundant = detectRedundantInheritance(s);
    assert(
      redundant.length === 1 &&
        redundant[0].nodeLabel === "Entity2" &&
        redundant[0].redundantParent === "C" &&
        redundant[0].viaParents.includes("B"),
      "detectRedundantInheritance must catch Entity2 -> C inherited transitively via B"
    );

    const exportedJson = generateOntologyGraphSpecFromSchema(s, { title: "Verification" });
    const parsedJson = JSON.parse(exportedJson) as {
      labelHierarchy: Array<{ label: string; subTypes: string[] }>;
      nodeTypes: Array<{ label: string; subClassOf: string[] }>;
      relationshipTypes: Array<{
        type: string;
        sourceNodeType: string;
        targetNodeType: string;
        declaredOnSupertype?: boolean;
        declaredOn?: string;
        appliesToSubtypes?: string[];
        appliesToSourceSubtypes?: string[];
        appliesToTargetSubtypes?: string[];
        description: string;
      }>;
    };

    // Export omits redundant transitive C from Entity2.subClassOf while keeping B in C.subTypes
    const e2Json = parsedJson.nodeTypes.find((n) => n.label === "Entity2");
    const cHier = parsedJson.labelHierarchy.find((h) => h.label === "C");
    assert(
      Boolean(e2Json && e2Json.subClassOf.includes("A") && e2Json.subClassOf.includes("B") && !e2Json.subClassOf.includes("C")),
      "JSON export must omit redundant transitive supertype :C from Entity2.subClassOf"
    );
    assert(
      Boolean(cHier && cHier.subTypes.includes("B") && cHier.subTypes.includes("Entity3") && !cHier.subTypes.includes("Entity2")),
      "JSON export labelHierarchy for :C must list direct subtypes [:Entity3, :B] without redundant :Entity2"
    );

    // Check all 6 relationshipTypes entries
    const findRel = (src: string, tgt: string) =>
      parsedJson.relationshipTypes.find((r) => r.sourceNodeType === src && r.targetNodeType === tgt);

    const rE1E1 = findRel("Entity", "Entity");
    const rE2A = findRel("Entity2", "A");
    const rAB = findRel("A", "B");
    const rE2E1 = findRel("Entity2", "Entity");
    const rE3B = findRel("Entity3", "B");
    const rCC = findRel("C", "C");

    assert(
      parsedJson.relationshipTypes.every((r) => r.appliesToSubtypes === undefined),
      "JSON export must replace legacy appliesToSubtypes with appliesToSourceSubtypes & appliesToTargetSubtypes"
    );
    assert(
      Boolean(rE1E1 && !rE1E1.declaredOnSupertype && !rE1E1.declaredOn),
      "Entity -> Entity must be a plain concrete relationship"
    );
    assert(
      Boolean(
        rE2A &&
          rE2A.declaredOnSupertype &&
          rE2A.declaredOn === "target" &&
          rE2A.appliesToSourceSubtypes?.length === 0 &&
          rE2A.appliesToTargetSubtypes?.includes("Entity") &&
          rE2A.appliesToTargetSubtypes?.includes("Entity2") &&
          rE2A.description.includes("abstract supertype :A") &&
          !rE2A.description.includes("abstract supertype :Entity2")
      ),
      "Entity2 -> A must set declaredOn='target', empty source subtypes, target subtypes, and name :A (not :Entity2) in description"
    );
    assert(
      Boolean(
        rAB &&
          rAB.declaredOnSupertype &&
          rAB.declaredOn === "both" &&
          rAB.appliesToSourceSubtypes?.includes("Entity") &&
          rAB.appliesToTargetSubtypes?.includes("Entity2") &&
          rAB.description.includes("abstract supertype :A") &&
          rAB.description.includes("abstract supertype :B")
      ),
      "A -> B must set declaredOn='both' and name both :A and :B with their subtypes in description"
    );
    assert(
      Boolean(rE2E1 && !rE2E1.declaredOnSupertype && !rE2E1.declaredOn),
      "Entity2 -> Entity must be a plain concrete relationship"
    );
    assert(
      Boolean(
        rE3B &&
          rE3B.declaredOnSupertype &&
          rE3B.declaredOn === "target" &&
          rE3B.appliesToSourceSubtypes?.length === 0 &&
          rE3B.appliesToTargetSubtypes?.includes("Entity2") &&
          rE3B.description.includes("abstract supertype :B") &&
          !rE3B.description.includes("abstract supertype :Entity3")
      ),
      "Entity3 -> B must set declaredOn='target', empty source subtypes, target subtypes, and name :B (not :Entity3) in description"
    );
    assert(
      Boolean(
        rCC &&
          rCC.declaredOnSupertype &&
          rCC.declaredOn === "both" &&
          rCC.appliesToSourceSubtypes?.includes("Entity2") &&
          rCC.appliesToSourceSubtypes?.includes("Entity3") &&
          rCC.appliesToSourceSubtypes?.includes("B") &&
          rCC.description.includes("abstract supertype :C")
      ),
      "C -> C must set declaredOn='both' and include Entity2, Entity3, B in source & target subtypes"
    );

    // Clean round-trip: re-importing exported JSON restores full multi-label closure without warnings
    const reimported = parseOntologyInput(exportedJson);
    assert(reimported.ok, "Re-importing exported JSON with Hasse-reduced subClassOf must succeed");
    if (reimported.ok) {
      assert(
        reimported.warnings.length === 0,
        `Re-importing clean exported JSON must emit 0 warnings (got: ${reimported.warnings.join("; ")})`
      );
      const reE2 = reimported.schema.nodeTypes.find((n) => n.label === "Entity2");
      const reHier = computeSupertypeHierarchy(reimported.schema);
      assert(
        Boolean(reE2 && reE2.parentLabels.includes("A") && reE2.parentLabels.includes("B") && reE2.parentLabels.includes("C")),
        "Re-importing exported JSON must restore Entity2 transitive membership in :C"
      );
      assert(
        reHier.primaryParent.get("B") === "C",
        "Re-importing exported JSON must preserve :B IS_A :C nesting"
      );
    }

    // Importing raw JSON with explicit redundant subClassOf ["A", "B", "C"] must warn
    const redundantRawJson = JSON.stringify({
      ...parsedJson,
      nodeTypes: parsedJson.nodeTypes.map((n) =>
        n.label === "Entity2" ? { ...n, subClassOf: ["A", "B", "C"] } : n
      ),
    });
    const redundantParsed = parseOntologyInput(redundantRawJson);
    assert(
      redundantParsed.ok &&
        redundantParsed.warnings.some((w) => w.includes("Redundant transitive inheritance") && w.includes(":Entity2")),
      "Importing raw JSON with redundant transitive subClassOf must emit a validation warning"
    );

    // Backward-compatible import of legacy JSON using `appliesToSubtypes`
    const legacyJson = JSON.stringify({
      ontology: { id: "legacy", name: "Legacy" },
      labelHierarchy: [{ label: "A", abstract: true, subTypes: ["Entity"] }],
      nodeTypes: [{ label: "Entity", subClassOf: ["A"], properties: [] }],
      relationshipTypes: [
        {
          type: "LINKS",
          sourceNodeType: "Entity",
          targetNodeType: "A",
          declaredOnSupertype: true,
          appliesToSubtypes: ["Entity"],
        },
      ],
    });
    const legacyParsed = parseOntologyInput(legacyJson);
    assert(legacyParsed.ok, "Legacy JSON with appliesToSubtypes must still import cleanly");
    if (legacyParsed.ok) {
      const legacyRel = legacyParsed.schema.relTypes[0];
      assert(
        Boolean(
          legacyRel &&
            legacyRel.declaredOn === "target" &&
            legacyRel.appliesToSourceSubtypes?.length === 0 &&
            legacyRel.appliesToTargetSubtypes?.includes("Entity")
        ),
        "Legacy appliesToSubtypes import must normalize to declaredOn + appliesToSourceSubtypes/appliesToTargetSubtypes"
      );
    }
  }
}

console.log(
  `ontologyParser CI check: ${ONTOLOGY_EXAMPLES.length} examples + OGS 2.0.0 fixture + supertype nesting + all rel combinations + round-trip (JSON & DDL) + visual editor ops + syntax/error/hash-route cases`
);
if (errors.length > 0) {
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
} else {
  console.log("  ✓ All checks passed");
  process.exit(0);
}
