import attackPathSnapshot from "../data/snapshots/use-cases/attack-path-analysis.json";
import cbomSnapshot from "../data/snapshots/use-cases/configurable-bom.json";
import cpaSnapshot from "../data/snapshots/use-cases/process-monitoring-cpa.json";
import uboSnapshot from "../data/snapshots/use-cases/ubo-company-ownership.json";
import openStudyBuilderModularOntology from "../data/ontologies/openstudybuilder-clinical-mdr-structured.ontology.json";
import type { UseCaseGraphPayload } from "../types/demo";
import { generateCypherGraphType, generateOntologyGraphSpec } from "./schemaArtifacts";
import type { OntologyInputFormat } from "./ontologyParser";

export interface OntologyExample {
  id: string;
  label: string;
  format: OntologyInputFormat;
  content: string;
}

const MINIMAL_JSON_EXAMPLE = JSON.stringify(
  {
    $schema: "https://neo4j.com/docs/ontology-graph-spec/schema.json",
    specVersion: "1.0",
    ontology: {
      id: "minimal-supply-chain",
      name: "Minimal Supply Chain Ontology",
      description:
        "Compact multi-label template with 2 abstract supertypes, a multi-label intersection (:Factory), and a self-loop (:DEPENDS_ON).",
    },
    labelHierarchy: [
      {
        label: "Actor",
        abstract: true,
        description: "Organizations participating in fulfillment.",
        subTypes: ["Supplier", "Factory", "Customer"],
        sharedProperties: [
          { name: "id", type: "STRING", required: true },
          { name: "country", type: "STRING", required: false },
        ],
      },
      {
        label: "OperationalAsset",
        abstract: true,
        description: "Facilities and products tracked for capacity and lineage.",
        subTypes: ["Factory", "Product"],
        sharedProperties: [{ name: "status", type: "STRING", required: false }],
      },
    ],
    nodeTypes: [
      {
        label: "Supplier",
        subClassOf: ["Actor"],
        properties: [
          { name: "id", type: "STRING", required: true },
          { name: "name", type: "STRING", required: true },
          { name: "tier", type: "INTEGER", required: false },
        ],
      },
      {
        label: "Factory",
        subClassOf: ["Actor", "OperationalAsset"],
        properties: [
          { name: "id", type: "STRING", required: true },
          { name: "name", type: "STRING", required: true },
          { name: "utilizationPct", type: "FLOAT", required: false },
        ],
      },
      {
        label: "Product",
        subClassOf: ["OperationalAsset"],
        properties: [
          { name: "id", type: "STRING", required: true },
          { name: "sku", type: "STRING", required: true },
        ],
      },
      {
        label: "Customer",
        subClassOf: ["Actor"],
        properties: [
          { name: "id", type: "STRING", required: true },
          { name: "segment", type: "STRING", required: false },
        ],
      },
    ],
    relationshipTypes: [
      {
        type: "SUPPLIES",
        sourceNodeType: "Supplier",
        targetNodeType: "Factory",
        directed: true,
        properties: [{ name: "leadTimeDays", type: "INTEGER" }],
      },
      {
        type: "PRODUCES",
        sourceNodeType: "Factory",
        targetNodeType: "Product",
        directed: true,
      },
      {
        type: "DEPENDS_ON",
        sourceNodeType: "Product",
        targetNodeType: "Product",
        directed: true,
        properties: [{ name: "qty", type: "INTEGER" }],
      },
      {
        type: "ORDERS",
        sourceNodeType: "Customer",
        targetNodeType: "Product",
        directed: true,
      },
    ],
  },
  null,
  2
);

const MINIMAL_CYPHER_EXAMPLE = `// Neo4j Cypher Graph Type — Minimal Supply Chain Template
// Supports CREATE GRAPH TYPE, ALTER CURRENT GRAPH TYPE SET, multi-label (&) supertypes, and self-loops
CREATE GRAPH TYPE SupplyChainOntology {
  (s:Supplier&Actor => {
    id :: STRING NOT NULL,
    name :: STRING NOT NULL,
    tier :: INTEGER
  }) REQUIRE (s.id) IS KEY,

  (f:Factory&Actor&OperationalAsset => {
    id :: STRING NOT NULL,
    name :: STRING NOT NULL,
    utilizationPct :: FLOAT
  }) REQUIRE (f.id) IS KEY,

  (p:Product&OperationalAsset => {
    id :: STRING NOT NULL,
    sku :: STRING NOT NULL
  }) REQUIRE (p.id) IS KEY,

  (c:Customer&Actor => {
    id :: STRING NOT NULL,
    segment :: STRING
  }) REQUIRE (c.id) IS KEY,

  (:Supplier)-[:SUPPLIES => { leadTimeDays :: INTEGER }]->(:Factory),
  (:Factory)-[:PRODUCES]->(:Product),
  (:Product)-[:DEPENDS_ON => { qty :: INTEGER }]->(:Product),
  (:Customer)-[:ORDERS]->(:Product)
};`;

const cpaGraph = cpaSnapshot as unknown as UseCaseGraphPayload;
const cbomGraph = cbomSnapshot as unknown as UseCaseGraphPayload;
const uboGraph = uboSnapshot as unknown as UseCaseGraphPayload;
const attackGraph = attackPathSnapshot as unknown as UseCaseGraphPayload;

export const BLANK_ONTOLOGY_EXAMPLE_ID = "blank";

const BLANK_JSON_EXAMPLE = JSON.stringify(
  {
    $schema: "https://neo4j.com/docs/ontology-graph-spec/schema.json",
    specVersion: "1.0",
    ontology: {
      id: "blank-ontology",
      name: "Blank Ontology",
      description: "Empty ontology ready for visual or text editing.",
    },
    labelHierarchy: [],
    nodeTypes: [],
    relationshipTypes: [],
  },
  null,
  2
);

export const ONTOLOGY_EXAMPLES: OntologyExample[] = [
  {
    id: "cpa-json",
    label: "Process Monitoring — CPA (Ontology JSON)",
    format: "json",
    content: generateOntologyGraphSpec(cpaGraph, "used"),
  },
  {
    id: "cpa-cypher",
    label: "Process Monitoring — CPA (Cypher Graph Type)",
    format: "cypher",
    content: generateCypherGraphType(cpaGraph, "used"),
  },
  {
    id: "cbom-json",
    label: "Configurable BOM — 150% CBOM (Ontology JSON)",
    format: "json",
    content: generateOntologyGraphSpec(cbomGraph, "used"),
  },
  {
    id: "cbom-cypher",
    label: "Configurable BOM — 150% CBOM (Cypher Graph Type)",
    format: "cypher",
    content: generateCypherGraphType(cbomGraph, "used"),
  },
  {
    id: "ubo-json",
    label: "UBO Company Ownership (Ontology JSON)",
    format: "json",
    content: generateOntologyGraphSpec(uboGraph, "used"),
  },
  {
    id: "attack-json",
    label: "Attack Path Analysis (Ontology JSON)",
    format: "json",
    content: generateOntologyGraphSpec(attackGraph, "used"),
  },
  {
    id: "openstudybuilder-modular-json",
    label: "OpenStudyBuilder Clinical MDR (modular) (Ontology JSON)",
    format: "json",
    content: JSON.stringify(openStudyBuilderModularOntology, null, 2),
  },
  {
    id: "minimal-json",
    label: "Minimal Template (Ontology JSON)",
    format: "json",
    content: MINIMAL_JSON_EXAMPLE,
  },
  {
    id: "minimal-cypher",
    label: "Minimal Template (Cypher Graph Type)",
    format: "cypher",
    content: MINIMAL_CYPHER_EXAMPLE,
  },
  {
    id: BLANK_ONTOLOGY_EXAMPLE_ID,
    label: "Blank (Empty Ontology)",
    format: "json",
    content: BLANK_JSON_EXAMPLE,
  },
];
