import type { UseCaseGraphPayload } from "../types/demo";

export interface DerivedNodeType {
  label: string;
  count: number;
  properties: Array<{
    name: string;
    cypherType: string;
    required: boolean;
    rbacProtected: boolean;
  }>;
}

export interface DerivedRelType {
  type: string;
  sourceLabel: string;
  targetLabel: string;
  count: number;
  properties: Array<{ name: string; cypherType: string }>;
}

function inferCypherType(value: unknown): string {
  if (typeof value === "boolean") return "BOOLEAN";
  if (typeof value === "number") return Number.isInteger(value) ? "INTEGER" : "FLOAT";
  if (Array.isArray(value)) return "LIST<STRING>";
  return "STRING";
}

function safeVarName(label: string): string {
  const cleaned = label.replace(/[^A-Za-z0-9]/g, "");
  return cleaned ? cleaned.charAt(0).toLowerCase() + cleaned.slice(1) : "n";
}

export function extractGraphSchema(graph: UseCaseGraphPayload): {
  nodeTypes: DerivedNodeType[];
  relTypes: DerivedRelType[];
  summaryText: string;
} {
  const labelAgg = new Map<
    string,
    {
      count: number;
      propTypes: Map<string, string>;
      propFreq: Map<string, number>;
      redacted: Set<string>;
    }
  >();

  for (const n of graph.nodes) {
    const agg = labelAgg.get(n.label) || {
      count: 0,
      propTypes: new Map<string, string>(),
      propFreq: new Map<string, number>(),
      redacted: new Set<string>(),
    };
    agg.count += 1;
    for (const [k, v] of Object.entries(n.properties || {})) {
      if (!agg.propTypes.has(k)) agg.propTypes.set(k, inferCypherType(v));
      agg.propFreq.set(k, (agg.propFreq.get(k) || 0) + 1);
    }
    for (const rk of n.redactedFields || []) agg.redacted.add(rk);
    labelAgg.set(n.label, agg);
  }

  for (const lbl of graph.useCase.labels || []) {
    if (!labelAgg.has(lbl)) {
      const propTypes = new Map<string, string>([["name", "STRING"]]);
      const propFreq = new Map<string, number>([["name", 1]]);
      labelAgg.set(lbl, { count: 0, propTypes, propFreq, redacted: new Set() });
    }
  }

  const nodeTypes: DerivedNodeType[] = Array.from(labelAgg.entries()).map(([label, agg]) => {
    const props: DerivedNodeType["properties"] = [
      { name: "id", cypherType: "STRING", required: true, rbacProtected: false },
      { name: "title", cypherType: "STRING", required: true, rbacProtected: false },
    ];
    for (const [name, cypherType] of agg.propTypes.entries()) {
      if (name === "id" || name === "title") continue;
      const freq = agg.propFreq.get(name) || 0;
      props.push({
        name,
        cypherType,
        required: agg.count > 0 && freq === agg.count,
        rbacProtected: agg.redacted.has(name),
      });
    }
    return { label, count: agg.count, properties: props };
  });

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const relAgg = new Map<
    string,
    {
      type: string;
      sourceLabel: string;
      targetLabel: string;
      count: number;
      propTypes: Map<string, string>;
    }
  >();

  for (const e of graph.edges) {
    const s = nodeById.get(e.source);
    const t = nodeById.get(e.target);
    if (!s || !t) continue;
    const key = `${s.label}::${e.type}::${t.label}`;
    const agg = relAgg.get(key) || {
      type: e.type,
      sourceLabel: s.label,
      targetLabel: t.label,
      count: 0,
      propTypes: new Map<string, string>(),
    };
    agg.count += 1;
    for (const [k, v] of Object.entries(e.properties || {})) {
      if (!agg.propTypes.has(k)) agg.propTypes.set(k, inferCypherType(v));
    }
    relAgg.set(key, agg);
  }

  const relTypes: DerivedRelType[] = Array.from(relAgg.values()).map((r) => ({
    type: r.type,
    sourceLabel: r.sourceLabel,
    targetLabel: r.targetLabel,
    count: r.count,
    properties: Array.from(r.propTypes.entries()).map(([name, cypherType]) => ({
      name,
      cypherType,
    })),
  }));

  const lblPreview = nodeTypes
    .slice(0, 4)
    .map((n) => `:${n.label}`)
    .join(", ");
  const extraLbl = nodeTypes.length > 4 ? ` +${nodeTypes.length - 4}` : "";
  const relPreview = Array.from(new Set(relTypes.map((r) => `:${r.type}`)))
    .slice(0, 4)
    .join(", ");

  const summaryText = `Models ${nodeTypes.length} node types (${lblPreview}${extraLbl}) connected by ${relTypes.length} directed patterns (${relPreview}) in \`${graph.useCase.database}\`.`;

  return { nodeTypes, relTypes, summaryText };
}

/** Generate Neo4j Cypher 25 Graph Type DDL (`ALTER CURRENT GRAPH TYPE SET { ... }`). */
export function generateCypherGraphType(graph: UseCaseGraphPayload): string {
  const { nodeTypes, relTypes } = extractGraphSchema(graph);
  const lines: string[] = [
    `// Neo4j Cypher Graph Type — ${graph.useCase.title}`,
    `// Database: ${graph.useCase.database} | Industry: ${graph.useCase.industry}`,
    `// Spec: https://neo4j.com/docs/cypher-manual/current/schema/graph-types/`,
    `ALTER CURRENT GRAPH TYPE SET {`,
  ];

  const entries: string[] = [];

  for (const nt of nodeTypes) {
    const v = safeVarName(nt.label);
    const propLines = nt.properties.map(
      (p) => `    ${p.name} :: ${p.cypherType}${p.required ? " NOT NULL" : ""}`
    );
    entries.push(
      `  (${v}:\`${nt.label}\` => {\n${propLines.join(",\n")}\n  }) REQUIRE (${v}.id) IS KEY`
    );
  }

  for (const rt of relTypes) {
    const propsBlock =
      rt.properties.length > 0
        ? ` => { ${rt.properties.map((p) => `${p.name} :: ${p.cypherType}`).join(", ")} }`
        : "";
    entries.push(
      `  (:\`${rt.sourceLabel}\`)-[:\`${rt.type}\`${propsBlock}]->(:\`${rt.targetLabel}\`)`
    );
  }

  lines.push(entries.join(",\n\n"));
  lines.push("};");
  return lines.join("\n");
}

/** Generate Neo4j Ontology Graph Spec JSON (`https://neo4j.com/docs/ontology-graph-spec/`). */
export function generateOntologyGraphSpec(graph: UseCaseGraphPayload): string {
  const { nodeTypes, relTypes, summaryText } = extractGraphSchema(graph);
  const spec = {
    $schema: "https://neo4j.com/docs/ontology-graph-spec/schema.json",
    specVersion: "1.0",
    ontology: {
      id: graph.useCase.id,
      name: graph.useCase.title,
      industry: graph.useCase.industry,
      subDomain: graph.useCase.subDomain,
      database: graph.useCase.database,
      description: `${graph.useCase.narrative.tagline} ${summaryText}`,
      sourceDocUrl: graph.useCase.docUrl,
    },
    nodeTypes: nodeTypes.map((nt) => ({
      label: nt.label,
      identifyingProperty: "id",
      description: `${nt.label} domain entity in ${graph.useCase.title} (${nt.count} sample nodes).`,
      properties: nt.properties.map((p) => ({
        name: p.name,
        type: p.cypherType,
        required: p.required,
        ...(p.rbacProtected ? { securityPolicy: "RBAC DENY READ for restricted personas" } : {}),
      })),
    })),
    relationshipTypes: relTypes.map((rt) => ({
      type: rt.type,
      sourceNodeType: rt.sourceLabel,
      targetNodeType: rt.targetLabel,
      directed: true,
      description: `Directed :${rt.type} relationship from :${rt.sourceLabel} to :${rt.targetLabel}.`,
      properties: rt.properties.map((p) => ({
        name: p.name,
        type: p.cypherType,
      })),
    })),
  };
  return JSON.stringify(spec, null, 2);
}

/** Trigger a browser file download for `.cypher` or `.json` schema artifacts. */
export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
