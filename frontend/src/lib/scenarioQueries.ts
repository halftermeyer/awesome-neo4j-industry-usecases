import type { OfficialQuery, UseCaseGraphPayload } from "../types/demo";

export type QueryTriggerId =
  | "model"
  | "hook"
  | "discovery"
  | "aha"
  | "takeaway"
  | "whatif"
  | "gds"
  | "rbac";

export interface ActiveQuerySpec {
  id: QueryTriggerId;
  label: string;
  tab: "cypher" | "model" | "gds" | "rbac";
  cypher: string;
  description: string;
}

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
  const liveEdgeTypes = Array.from(new Set(graph.edges.map((e) => e.type)));
  const relPool =
    liveEdgeTypes.length > 0
      ? liveEdgeTypes
      : useCase.relationships.length > 0
      ? useCase.relationships
      : ["CONNECTED_TO"];
  const relList = relPool.slice(0, 4).join("|");
  const affectedIds = JSON.stringify((graph.whatIf?.affectedNodeIds || []).slice(0, 5));
  const gdsAlgos =
    useCase.gdsAlgorithms.length > 0
      ? useCase.gdsAlgorithms[0]
      : graph.gds?.algorithm || "Louvain + PageRank";

  const oq = useCase.officialQueries ?? [];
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
    : `// 1 · Executive Hook — Root Entity & 1-Hop Context (${useCase.database})
MATCH (root:${rootLabel} {id: '${graph.rootId}'})
OPTIONAL MATCH (root)-[r:${relList}]-(neighbor)
RETURN root, r, neighbor
LIMIT 25`;

  const ahaCypher = ahaOfficial
    ? `// Official Neo4j Query — ${ahaOfficial.label}\n${ahaOfficial.cypher.trim()}`
    : discoveryCypher;

  const takeawayCypher = takeawayOfficial
    ? `// Official Neo4j Query — ${takeawayOfficial.label}\n${takeawayOfficial.cypher.trim()}`
    : `// 4 · Business Takeaway — Executive KPI Rollup (${useCase.narrative.kpiValue} ${useCase.narrative.kpiLabel})
MATCH (n)
WHERE n.useCaseId = '${useCase.id}'
RETURN labels(n)[0] AS entityType,
       count(n) AS entityCount,
       sum(CASE WHEN coalesce(n.risk, 0) >= 0.8 THEN 1 ELSE 0 END) AS highRiskCount,
       round(avg(coalesce(n.centrality, 0.0)), 3) AS avgCentrality
ORDER BY highRiskCount DESC, entityCount DESC`;

  const whatIfCypher = whatIfOfficial
    ? `// Official Neo4j Query — ${whatIfOfficial.label} (Write Preview — ACID Rollback)\n${whatIfOfficial.cypher.trim()}`
    : `// What-If Simulation — Strict ACID Rollback Isolation (0 Persisted Writes)
// Scenario: ${graph.whatIf?.title || "Impact Propagation"}
// Executed inside FastAPI session.begin_transaction() -> ALWAYS tx.rollback()
MATCH (n)
WHERE n.id IN ${affectedIds}
OPTIONAL MATCH p = (n)-[:${relList}*1..3]-(impacted)
SET n._sandboxWhatIf = true   // Rolled back immediately before response
RETURN count(DISTINCT impacted) AS blastRadiusNodes,
       collect(DISTINCT coalesce(impacted.title, impacted.id))[..8] AS affectedEntities
// Outcome: ${graph.whatIf?.metricDelta || "0 writes persisted to AuraDB"}`;

  const gdsCypher = isCpa
    ? `// Shared Serverless Aura Graph Analytics (.stream ONLY — 0 AuraDB writes)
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
LIMIT 5`
    : `// Shared Serverless Aura Graph Analytics (.stream ONLY — 0 AuraDB writes)
// Algorithm: ${gdsAlgos}
CALL gds.graph.project(
  '${useCase.id}-proj',
  ${JSON.stringify(useCase.labels.slice(0, 5))},
  ${JSON.stringify(relPool.slice(0, 5))}
)
YIELD graphName, nodeCount, relationshipCount;

CALL gds.pageRank.stream('${useCase.id}-proj')
YIELD nodeId, score
WITH gds.util.asNode(nodeId) AS node, round(score, 3) AS centrality
RETURN coalesce(node.title, '${rootTitle}') AS entity, labels(node)[0] AS label, centrality
ORDER BY centrality DESC
LIMIT 10`;

  const rbacCypher = `// Neo4j Aura Business Critical RBAC / PBAC / ABAC Policy
// Active Persona: ${graph.activePersona || "default_reader"} on database \`${useCase.database}\`
// ${graph.rbacDiff?.summary || "Read-only demo role enforced natively at Bolt query execution."}

GRANT ACCESS ON DATABASE \`${useCase.database}\` TO ${graph.activePersona || "atlas_reader"};
GRANT MATCH {*} ON GRAPH \`${useCase.database}\` ELEMENTS * TO ${
    graph.activePersona || "atlas_reader"
  };`;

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
      cypher: discoveryCypher,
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
      label: whatIfOfficial ? `What-If · ${whatIfOfficial.label}` : "What-If Simulation (0 Writes)",
      tab: "cypher",
      cypher: whatIfCypher,
      description: whatIfOfficial?.label ?? graph.whatIf?.title ?? "Rollback-safe simulation",
    },
    gds: {
      id: "gds",
      label: "Aura Graph Analytics (.stream)",
      tab: "gds",
      cypher: gdsCypher,
      description: graph.gds?.algorithm || "Serverless GDS stream",
    },
    rbac: {
      id: "rbac",
      label: `RBAC Persona (${graph.activePersona || "default"})`,
      tab: "rbac",
      cypher: rbacCypher,
      description: graph.rbacDiff?.summary || "Native Neo4j security",
    },
  };
}
