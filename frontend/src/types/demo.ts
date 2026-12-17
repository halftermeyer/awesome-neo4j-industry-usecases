export type PillarCode = "V" | "E" | "M" | "A";

export interface IndustryMeta {
  id: string;
  name: string;
  shortName: string;
  color: string;
  sectorAngle: number;
  description: string;
}

export interface DatabaseMeta {
  name: string;
  purpose: string;
}

export interface PlaylistMeta {
  id: string;
  name: string;
  description: string;
  useCaseIds: string[];
}

export interface UseCaseNarrative {
  tagline: string;
  hook: string;
  discoveryPrompt: string;
  ahaMoment: string;
  businessTakeaway: string;
  kpiValue: string;
  kpiLabel: string;
}

export interface OfficialQuery {
  id: string;
  label: string;
  writeMode: string;
  cypher: string;
}

export interface SqlContrast {
  joinCount: number;
  estimatedSqlMs: number;
  sqlQuery: string;
}

export interface UseCaseMeta {
  id: string;
  number: number;
  title: string;
  industry: string;
  subDomain: string;
  database: string;
  isFlagship: boolean;
  writeMode: string;
  pillars: PillarCode[];
  gdsAlgorithms: string[];
  sharedModels: string[];
  relatedUseCases: string[];
  docUrl: string;
  labels: string[];
  relationships: string[];
  narrative: UseCaseNarrative;
  cypherQuery: string;
  officialQueries?: OfficialQuery[];
  sqlContrast: SqlContrast;
}

export interface AtlasNode {
  id: string;
  kind: "core" | "industry" | "use_case";
  industryId?: string;
  title: string;
  subtitle: string;
  isFlagship?: boolean;
  pillars?: PillarCode[];
  database?: string;
  writeMode?: string;
  x: number;
  y: number;
  color: string;
  radius: number;
}

export interface AtlasEdge {
  source: string;
  target: string;
  kind: "core-industry" | "industry-usecase" | "cross-pattern";
  color?: string;
  label?: string;
}

export interface RuntimeInfo {
  mode: "live" | "offline";
  neo4jConnected: boolean;
  dbEngine: string;
  agaConfigured: boolean;
  agaMemory: string;
}

export interface CatalogPayload {
  version: string;
  totalUseCases: number;
  databases: DatabaseMeta[];
  industries: IndustryMeta[];
  playlists: PlaylistMeta[];
  useCases: UseCaseMeta[];
  atlas: {
    nodes: AtlasNode[];
    edges: AtlasEdge[];
  };
  runtime?: RuntimeInfo;
}

export interface GraphNode {
  id: string;
  label: string;
  extraLabels?: string[];
  title: string;
  role: "root" | "entity" | "alert";
  risk: number;
  community: number;
  centrality: number;
  hop: number;
  x: number;
  y: number;
  onCriticalPath: boolean;
  highlightColor?: string | null;
  properties: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  properties: Record<string, unknown>;
  onCriticalPath: boolean;
  weight: number;
}

export interface WhatIfScenario {
  title: string;
  description: string;
  affectedNodeIds: string[];
  metricDelta: string;
}

export interface GdsMeta {
  algorithm: string;
  highlightMetric: "centrality" | "community";
  topFindings: string[];
}

export interface TelemetryData {
  dbHits: number;
  rows: number;
  elapsedMs: number;
  sqlJoins: number;
  sqlMs: number;
  sqlDbHits: number;
  liveVerified?: boolean;
  executionMode?: "live" | "offline" | "precomputed";
  precomputedReason?: string;
}

export interface UseCaseGraphPayload {
  useCase: UseCaseMeta;
  disposableDatabase?: string;
  rootId: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  explainabilityPath: string[];
  explainabilitySummary: string;
  telemetry: TelemetryData;
  whatIf: WhatIfScenario;
  gds: GdsMeta;
  source?: string;
  whatIfActive?: boolean;
}

export interface AgaRunResult {
  useCaseId: string;
  algorithm: string;
  resolvedAlgorithm?: string;
  highlightMetric: string;
  topFindings: string[];
  scores: Array<{
    id: string;
    title: string;
    community: number;
    centrality: number;
    risk: number;
  }>;
  mode: string;
  transport?: string;
  writeMode: string;
  elapsedMs: number;
  cacheHit: boolean;
  coalesced: boolean;
}

export interface AgaStatus {
  configured: boolean;
  localGdsAvailable?: boolean;
  mode: string;
  sessionName: string;
  memory: string;
  ttlMinutes: number;
  state: string;
  cachedResults: number;
  coalescedRequests: number;
  jobsExecuted: number;
  maxConcurrentJobs: number;
}

export interface WhatIfExecutionResult {
  useCaseId: string;
  database?: string;
  scenario: WhatIfScenario;
  resetAfter: boolean;
  executionMode: string;
  elapsedMs: number;
}
