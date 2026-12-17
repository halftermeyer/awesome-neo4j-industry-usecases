import type { OfficialQuery, UseCaseGraphPayload } from "../types/demo";

export type QueryTriggerId =
  | "model"
  | "hook"
  | "discovery"
  | "aha"
  | "takeaway"
  | "whatif"
  | "gds";

export interface ActiveQuerySpec {
  id: QueryTriggerId;
  label: string;
  tab: "cypher" | "model" | "gds";
  cypher: string;
  description: string;
}

export const NO_OFFICIAL_QUERY = "// No official Neo4j query for this use case yet.";

function pickOfficial(
  pool: OfficialQuery[],
  mode: "read_only" | "write_preview" | "any",
  used: Set<string>
): OfficialQuery | undefined {
  const candidates = pool.filter(
    (q) => !used.has(q.id) && (mode === "any" || q.writeMode === mode)
  );
  return candidates[0];
}

/** Build executable, schema-accurate Cypher/GDS queries for each interactive left-side trigger. */
export function buildScenarioQueries(
  graph: UseCaseGraphPayload
): Record<QueryTriggerId, ActiveQuerySpec> {
  const { useCase } = graph;
  const isCpa = useCase.id === "process-monitoring-cpa";
  const rootNode = graph.nodes.find((n) => n.id === graph.rootId) || graph.nodes[0];
  const rootLabel = isCpa ? "WorkflowStep" : rootNode?.label || useCase.labels[0] || "Entity";
  const rootTitle = (rootNode?.title || useCase.title).replace(/'/g, "\\'");
  const disposableDb = graph.disposableDatabase || `uc-${useCase.id}`;
  const liveEdgeTypes = Array.from(new Set(graph.edges.map((e) => e.type)));
  const relPool =
    liveEdgeTypes.length > 0
      ? liveEdgeTypes
      : useCase.relationships.length > 0
      ? useCase.relationships
      : ["CONNECTED_TO"];
  const gdsAlgo =
    useCase.gdsAlgorithms.length > 0
      ? useCase.gdsAlgorithms[0]
      : graph.gds?.algorithm || "pageRank";

  const oq = useCase.officialQueries ?? [];
  const hasOfficial = oq.length > 0;
  const used = new Set<string>();

  const discoveryCypher = useCase.cypherQuery.trim();

  const hookOfficial = pickOfficial(oq, "any", used);
  if (hookOfficial) used.add(hookOfficial.id);

  const ahaOfficial = pickOfficial(oq, "any", used);
  if (ahaOfficial) used.add(ahaOfficial.id);

  const takeawayOfficial = pickOfficial(oq, "any", used);
  if (takeawayOfficial) used.add(takeawayOfficial.id);

  const whatIfOfficial = pickOfficial(oq, "write_preview", used) ?? pickOfficial(oq, "any", used);
  if (whatIfOfficial) used.add(whatIfOfficial.id);

  const hookCypher = hookOfficial
    ? `// Official Neo4j Query — ${hookOfficial.label}\n${hookOfficial.cypher.trim()}`
    : NO_OFFICIAL_QUERY;

  const ahaCypher = ahaOfficial
    ? `// Official Neo4j Query — ${ahaOfficial.label}\n${ahaOfficial.cypher.trim()}`
    : hasOfficial
      ? discoveryCypher
      : NO_OFFICIAL_QUERY;

  const takeawayCypher = takeawayOfficial
    ? `// Official Neo4j Query — ${takeawayOfficial.label}\n${takeawayOfficial.cypher.trim()}`
    : NO_OFFICIAL_QUERY;

  const whatIfCypher = whatIfOfficial
    ? `// Official Neo4j Query — ${whatIfOfficial.label} (Disposable DB: ${disposableDb})\n${whatIfOfficial.cypher.trim()}`
    : NO_OFFICIAL_QUERY;

  const algoStreamCall =
    gdsAlgo === "wcc"
      ? `CALL gds.wcc.stream('${useCase.id}-proj')
YIELD nodeId, componentId
RETURN gds.util.asNode(nodeId).title AS entity, componentId
ORDER BY componentId, entity
LIMIT 15`
      : gdsAlgo === "louvain"
      ? `CALL gds.louvain.stream('${useCase.id}-proj')
YIELD nodeId, communityId
RETURN gds.util.asNode(nodeId).title AS entity, communityId
ORDER BY communityId, entity
LIMIT 15`
      : gdsAlgo === "betweenness"
      ? `CALL gds.betweenness.stream('${useCase.id}-proj')
YIELD nodeId, score
WITH gds.util.asNode(nodeId) AS node, round(score, 3) AS centrality
RETURN coalesce(node.title, '${rootTitle}') AS entity, labels(node)[0] AS label, centrality
ORDER BY centrality DESC
LIMIT 10`
      : gdsAlgo === "fastRP"
      ? `CALL gds.fastRP.stream('${useCase.id}-proj', { embeddingDimension: 64 })
YIELD nodeId, embedding
RETURN gds.util.asNode(nodeId).title AS entity, embedding[0..4] AS embeddingPreview
LIMIT 10`
      : `CALL gds.pageRank.stream('${useCase.id}-proj')
YIELD nodeId, score
WITH gds.util.asNode(nodeId) AS node, round(score, 3) AS centrality
RETURN coalesce(node.title, '${rootTitle}') AS entity, labels(node)[0] AS label, centrality
ORDER BY centrality DESC
LIMIT 10`;

  const gdsCypher = hasOfficial
    ? (isCpa
        ? `// Aura Graph Analytics (.stream — built-in GDS algorithms)
// Algorithm: dagLongestPath (Critical Path Analysis over :WorkflowStep & :PRECEDES)
CALL gds.graph.project(
  'process-monitoring-cpa-proj',
  ["WorkflowStep", "Operation", "Order", "Supplier", "IoTSensor"],
  { PRECEDES: { properties: "weight" }, FULFILLS: { properties: "weight" } }
)
YIELD graphName, nodeCount, relationshipCount;

CALL gds.dag.longestPath.stream('process-monitoring-cpa-proj', {
  relationshipWeightProperty: 'weight'
})
YIELD sourceNode, targetNode, totalCost, nodeIds
RETURN gds.util.asNode(sourceNode).title AS startStep,
       gds.util.asNode(targetNode).title AS endStep,
       round(totalCost, 1) AS criticalPathHrs,
       [id IN nodeIds | gds.util.asNode(id).title] AS criticalChain
ORDER BY criticalPathHrs DESC
LIMIT 5;

CALL gds.graph.drop('process-monitoring-cpa-proj', false);`
        : `// Aura Graph Analytics (.stream — built-in GDS algorithms)
// Algorithm: ${gdsAlgo}
CALL gds.graph.project(
  '${useCase.id}-proj',
  ${JSON.stringify(useCase.labels.slice(0, 5))},
  ${JSON.stringify(relPool.slice(0, 5))}
)
YIELD graphName, nodeCount, relationshipCount;

${algoStreamCall};

CALL gds.graph.drop('${useCase.id}-proj', false);`)
    : NO_OFFICIAL_QUERY;

  return {
    model: {
      id: "model",
      label: "0 · Graph Model & Schema",
      tab: "model",
      cypher: `CALL db.schema.visualization()`,
      description: `Inspect ${useCase.title} node types, directed relationships, Cypher Graph Type & Ontology Spec`,
    },
    hook: {
      id: "hook",
      label: hookOfficial ? `1 · ${hookOfficial.label}` : "1 · Executive Hook",
      tab: "cypher",
      cypher: hookCypher,
      description: hookOfficial?.label ?? `Inspect root :${rootLabel} neighborhood`,
    },
    discovery: {
      id: "discovery",
      label: "2 · Multi-Hop Discovery",
      tab: "cypher",
      cypher: hasOfficial ? discoveryCypher : NO_OFFICIAL_QUERY,
      description: useCase.narrative.discoveryPrompt,
    },
    aha: {
      id: "aha",
      label: ahaOfficial ? `3 · ${ahaOfficial.label}` : "3 · Aha! Moment (Critical Path)",
      tab: "cypher",
      cypher: ahaCypher,
      description: ahaOfficial?.label ?? "Trace the explainability chain across hops",
    },
    takeaway: {
      id: "takeaway",
      label: takeawayOfficial ? `4 · ${takeawayOfficial.label}` : "4 · Business Takeaway (KPI)",
      tab: "cypher",
      cypher: takeawayCypher,
      description: takeawayOfficial?.label ?? "Aggregate executive KPIs & risk exposure",
    },
    whatif: {
      id: "whatif",
      label: whatIfOfficial ? `What-If · ${whatIfOfficial.label}` : "What-If (Disposable DB)",
      tab: "cypher",
      cypher: whatIfCypher,
      description: whatIfOfficial?.label ?? graph.whatIf?.title ?? "Disposable DB simulation",
    },
    gds: {
      id: "gds",
      label: "Aura Graph Analytics (.stream)",
      tab: "gds",
      cypher: gdsCypher,
      description: graph.gds?.algorithm || "Serverless GDS stream",
    },
  };
}
