import type { UseCaseGraphPayload } from "../types/demo";

export type SchemaScope = "used" | "full";

export interface LabelSupertype {
  label: string;
  abstract: boolean;
  description: string;
  color: string;
  sharedProperties: Array<{ name: string; cypherType: string; required: boolean }>;
  childLabels: string[];
  usedInDemo: boolean;
}

export type RelCardinality = "1:1" | "1:N" | "N:1" | "N:M";

export type SupertypeRelDeclaration = "source" | "target" | "both";

export interface RedundantInheritanceEntry {
  nodeLabel: string;
  redundantParent: string;
  viaParents: string[];
}

export interface DerivedNodeType {
  label: string;
  count: number;
  usedInDemo: boolean;
  description?: string;
  parentLabels: string[];
  /** Optional mixin/facet labels from OGS 2.0.0 `labels.optional` (not IS_A supertypes). */
  optionalLabels?: string[];
  properties: Array<{
    name: string;
    cypherType: string;
    required: boolean;
    isKey?: boolean;
    description?: string;
    oneOf?: string[];
    dimension?: number;
  }>;
  inheritedProperties: Array<{
    name: string;
    cypherType: string;
    required: boolean;
    fromLabel: string;
  }>;
}

export interface DerivedRelType {
  type: string;
  sourceLabel: string;
  targetLabel: string;
  count: number;
  usedInDemo: boolean;
  description?: string;
  properties: Array<{
    name: string;
    cypherType: string;
    required?: boolean;
    isKey?: boolean;
    description?: string;
    oneOf?: string[];
    dimension?: number;
  }>;
  declaredOnSupertype?: boolean;
  declaredOn?: SupertypeRelDeclaration;
  appliesToSourceSubtypes?: string[];
  appliesToTargetSubtypes?: string[];
  cardinality?: RelCardinality;
}

export interface SchemaGeneratorMeta {
  id?: string;
  title?: string;
  industry?: string;
  subDomain?: string;
  database?: string;
  description?: string;
  sourceDocUrl?: string;
  scopeLabel?: string;
}

export interface ExtractedGraphSchema {
  nodeTypes: DerivedNodeType[];
  relTypes: DerivedRelType[];
  supertypes: LabelSupertype[];
  summaryText: string;
  totalNodeTypes: number;
  totalRelTypes: number;
  totalSupertypes: number;
  usedNodeCount: number;
  scope: SchemaScope;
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

interface SupertypeTemplate {
  label: string;
  color: string;
  description: string;
  sharedProperties: Array<{ name: string; cypherType: string; required: boolean }>;
  match: (label: string, hasAlertNodes: boolean) => boolean;
}

const FLAGSHIP_HIERARCHIES: Record<string, SupertypeTemplate[]> = {
  "ubo-company-ownership": [
    {
      label: "LegalEntity",
      color: "#5dd8ff",
      description: "Legal actors capable of holding equity, board seats, or beneficial ownership.",
      sharedProperties: [
        { name: "id", cypherType: "STRING", required: true },
        { name: "jurisdiction", cypherType: "STRING", required: false },
      ],
      match: (l) => ["Company", "Person", "Jurisdiction", "Trust", "Shareholder"].includes(l),
    },
    {
      label: "HighRiskEntity",
      color: "#ff4d5e",
      description: "Entities subject to AML/KYC screening, sanctions matching, or ownership risk scoring.",
      sharedProperties: [
        { name: "riskScore", cypherType: "FLOAT", required: false },
        { name: "sanctionStatus", cypherType: "STRING", required: false },
      ],
      match: (l) => ["Company", "Person", "SanctionList", "Watchlist"].includes(l),
    },
    {
      label: "Location",
      color: "#4fe39a",
      description: "Physical or regulatory registration geographies.",
      sharedProperties: [{ name: "country", cypherType: "STRING", required: false }],
      match: (l) => ["Address", "Jurisdiction"].includes(l),
    },
  ],
  "process-monitoring-cpa": [
    {
      label: "WorkflowStep",
      color: "#ffd36b",
      description: "Scheduled manufacturing tasks participating in DAG dependency and slack calculations.",
      sharedProperties: [
        { name: "durationHrs", cypherType: "FLOAT", required: false },
        { name: "slackHrs", cypherType: "FLOAT", required: false },
      ],
      match: (l) => ["Operation", "Process", "KickOff", "Start", "End"].includes(l),
    },
    {
      label: "Resource",
      color: "#5dd8ff",
      description: "Plant-floor equipment, telemetry sensors, and external suppliers constraining throughput.",
      sharedProperties: [{ name: "status", cypherType: "STRING", required: false }],
      match: (l) => ["Operation", "Supplier", "Machine", "IoTSensor"].includes(l),
    },
    {
      label: "CommercialArtifact",
      color: "#4fe39a",
      description: "Customer commitments and supply contracts exposed to SLA delay penalties.",
      sharedProperties: [{ name: "slaDeadline", cypherType: "STRING", required: false }],
      match: (l) => ["Order", "Supplier"].includes(l),
    },
  ],
  "attack-path-analysis": [
    {
      label: "Principal",
      color: "#ff4d5e",
      description: "Identities, credentials, or roles capable of authenticating and escalating privileges.",
      sharedProperties: [
        { name: "privilegeLevel", cypherType: "STRING", required: false },
        { name: "mfaEnabled", cypherType: "BOOLEAN", required: false },
      ],
      match: (l) => /User|Identity|Role|Principal|Account|Attacker|Admin|Credential/i.test(l),
    },
    {
      label: "Infrastructure",
      color: "#5dd8ff",
      description: "Compute, network, and data assets forming the reachable attack surface.",
      sharedProperties: [
        { name: "exposure", cypherType: "STRING", required: false },
        { name: "criticality", cypherType: "STRING", required: false },
      ],
      match: (l) => /Server|Host|Asset|Workload|Database|Cloud|Subnet|VPC|Service|Machine|Cluster/i.test(l),
    },
    {
      label: "ExposureSignal",
      color: "#ffd36b",
      description: "Vulnerabilities, misconfigurations, or crown-jewel targets along blast-radius paths.",
      sharedProperties: [{ name: "cvssScore", cypherType: "FLOAT", required: false }],
      match: (l, hasAlert) => hasAlert || /Vuln|CVE|Finding|Alert|Crown|Secret|Key/i.test(l),
    },
  ],
  "patient-journey": [
    {
      label: "Actor",
      color: "#5dd8ff",
      description: "Patients, clinicians, and care organizations participating in care delivery.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) => /Patient|Provider|Physician|Clinician|Doctor|Care|Hospital|Facility/i.test(l),
    },
    {
      label: "ClinicalEvent",
      color: "#4fe39a",
      description: "Time-ordered diagnostic, therapeutic, and encounter records.",
      sharedProperties: [
        { name: "timestamp", cypherType: "STRING", required: false },
        { name: "clinicalCode", cypherType: "STRING", required: false },
      ],
      match: (l) => /Encounter|Visit|Diagnosis|Condition|Procedure|Medication|Drug|Lab|Trial|Symptom|Treatment|Event/i.test(l),
    },
  ],
};

const GENERIC_SUPERTYPES: SupertypeTemplate[] = [
  {
    label: "Actor",
    color: "#5dd8ff",
    description: "People, organizations, and autonomous principals initiating domain activity.",
    sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
    match: (l) =>
      /Person|Customer|User|Patient|Employee|Supplier|Vendor|Company|Org|Broker|Claimant|Policyholder|Merchant|Provider|Clinician|Driver|Officer|Identity|Role|Team|Bank|Counterparty/i.test(
        l
      ),
  },
  {
    label: "DomainAsset",
    color: "#b9a6ff",
    description: "Core managed assets, instruments, infrastructure, or scientific entities.",
    sharedProperties: [{ name: "status", cypherType: "STRING", required: false }],
    match: (l) =>
      /Account|Card|Device|Machine|Server|Host|Asset|Component|Part|Product|Vehicle|Policy|Contract|Drug|Compound|Target|Gene|Protein|Disease|Address|Location|Jurisdiction|Warehouse|Facility|Station|Sensor|Database|Service|Application|SKU|Material|Batch/i.test(
        l
      ),
  },
  {
    label: "DomainEvent",
    color: "#4fe39a",
    description: "Time-bound transactions, operations, claims, or clinical/operational steps.",
    sharedProperties: [{ name: "timestamp", cypherType: "STRING", required: false }],
    match: (l) =>
      /Transaction|Payment|Transfer|Claim|Order|Shipment|Operation|Process|Job|KickOff|Start|End|Encounter|Visit|Diagnosis|Procedure|Trial|Incident|Session|Route|Trip|Inspection|Batch|Event/i.test(
        l
      ),
  },
  {
    label: "RiskEntity",
    color: "#ff4d5e",
    description: "High-risk, monitored, or alert-bearing entities subject to governance or detection.",
    sharedProperties: [{ name: "riskScore", cypherType: "FLOAT", required: false }],
    match: (l, hasAlert) =>
      hasAlert || /Alert|Sanction|Watchlist|Fraud|Vuln|CVE|Risk|Anomaly|Threat|IoTSensor/i.test(l),
  },
];

/**
 * Canonical reusable domain ontologies across all 9 Neo4j Aura domain databases.
 * Mirrors `DATABASE_SUPERTYPES` in `infra/seeders/domain_ontology.py` so exported
 * Cypher Graph Types, Ontology Graph Specs, and seeded `extraLabels` stay 100% aligned.
 */
const DATABASE_ONTOLOGIES: Record<string, SupertypeTemplate[]> = {
  finserv_corp: [
    {
      label: "LegalEntity",
      color: "#5dd8ff",
      description: "Legal actors, funds, securities, and market entities in corporate finance.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) => ["Company", "Person", "Fund", "Holdings", "Stock", "Sector", "Institution"].includes(l),
    },
    {
      label: "GovernanceRule",
      color: "#ff4d5e",
      description: "Regulatory standards, statutory clauses, and sanction watchlists.",
      sharedProperties: [{ name: "status", cypherType: "STRING", required: false }],
      match: (l) => ["Standard", "Section", "SanctionList"].includes(l),
    },
    {
      label: "Location",
      color: "#4fe39a",
      description: "Physical or regulatory registration geographies.",
      sharedProperties: [{ name: "country", cypherType: "STRING", required: false }],
      match: (l) => ["Address", "Jurisdiction", "Country"].includes(l),
    },
  ],
  finserv_tx: [
    {
      label: "Party",
      color: "#5dd8ff",
      description: "Customers, accounts, merchants, and retail banking principals.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) => ["Customer", "User", "Account", "Merchant", "Identity"].includes(l),
    },
    {
      label: "IdentityCredential",
      color: "#b9a6ff",
      description: "Biometrics, devices, payment instruments, and PII verification anchors.",
      sharedProperties: [{ name: "verified", cypherType: "BOOLEAN", required: false }],
      match: (l) =>
        ["Device", "IP", "Email", "Phone", "Address", "Passport", "Face", "Card", "Session"].includes(l),
    },
    {
      label: "FinancialEvent",
      color: "#ffd36b",
      description: "Transactions, transfers, authentication steps, and risk signals.",
      sharedProperties: [{ name: "timestamp", cypherType: "STRING", required: false }],
      match: (l) =>
        [
          "Transaction",
          "Transfer",
          "Authentication",
          "ChangeEmail",
          "ChangePhone",
          "AddExternalAccount",
          "Alert",
          "Country",
          "HighRiskJurisdiction",
        ].includes(l),
    },
  ],
  insurance: [
    {
      label: "ClaimParty",
      color: "#5dd8ff",
      description: "Claimants, policyholders, witnesses, providers, and legal intermediaries.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) =>
        ["Claimant", "Person", "Policyholder", "Driver", "Witness", "Provider", "BodyShop", "Attorney", "Applicant"].includes(l),
    },
    {
      label: "InsuranceArtifact",
      color: "#b9a6ff",
      description: "Policies, claims, quotes, vehicles, and underwriting sessions.",
      sharedProperties: [{ name: "status", cypherType: "STRING", required: false }],
      match: (l) => ["Claim", "Policy", "Quote", "Vehicle", "Accident", "Device", "Session"].includes(l),
    },
  ],
  lifesci_rd: [
    {
      label: "ResearchActor",
      color: "#5dd8ff",
      description: "Biopharma sponsors, authors, patent assignees, and research institutes.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) => ["Company", "Author", "Institution", "Owner", "Project"].includes(l),
    },
    {
      label: "BiomedicalEntity",
      color: "#4fe39a",
      description: "Genes, proteins, drugs, targets, pathways, variants, and diseases.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) =>
        ["Drug", "Protein", "Gene", "Disease", "SNP", "Target", "Mechanism", "Pathway", "Tissue", "GO"].includes(l),
    },
    {
      label: "KnowledgeArtifact",
      color: "#ffd36b",
      description: "Clinical trials, publications, patents, claims, and omics assays.",
      sharedProperties: [{ name: "year", cypherType: "INTEGER", required: false }],
      match: (l) =>
        ["ClinicalTrial", "Phase", "Publication", "Patent", "Family", "Claim", "Experiment", "Sample", "Comparison"].includes(l),
    },
  ],
  lifesci_cq: [
    {
      label: "Actor",
      color: "#5dd8ff",
      description: "Patients, clinicians, GMP manufacturers, suppliers, and distributors.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) =>
        ["Patient", "Provider", "Physician", "Manufacturer", "Supplier", "Site", "Distributor", "Facility"].includes(l),
    },
    {
      label: "ClinicalOrQualityEvent",
      color: "#ff4d5e",
      description: "Clinical encounters, FAERS safety cases, GMP deviations, and CAPAs.",
      sharedProperties: [{ name: "status", cypherType: "STRING", required: false }],
      match: (l) =>
        [
          "Encounter",
          "Diagnosis",
          "Condition",
          "Procedure",
          "Case",
          "DrugCase",
          "MedDraTerm",
          "Outcome",
          "Deviation",
          "RootCause",
          "CAPA",
          "Complaint",
          "Audit",
          "Recall",
          "LabTest",
          "Observation",
        ].includes(l),
    },
    {
      label: "RegulatedMaterial",
      color: "#4fe39a",
      description: "Drugs, chemicals, raw materials, finished batches, and GMP equipment.",
      sharedProperties: [{ name: "status", cypherType: "STRING", required: false }],
      match: (l) =>
        ["Drug", "Medication", "Chemical", "Synonym", "Material", "Product", "Batch", "Component", "Equipment"].includes(l),
    },
  ],
  manufacturing: [
    {
      label: "WorkflowStep",
      color: "#ffd36b",
      description: "Scheduled manufacturing operations and EV routing waypoints.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) => ["Operation", "Process", "KickOff", "Start", "End", "City", "Geo"].includes(l),
    },
    {
      label: "Resource",
      color: "#5dd8ff",
      description: "Plant machines, sensors, vehicles, chargers, and suppliers.",
      sharedProperties: [{ name: "status", cypherType: "STRING", required: false }],
      match: (l) => ["Operation", "Supplier", "Machine", "IoTSensor", "ChargingStation", "Car", "Plant"].includes(l),
    },
    {
      label: "CommercialArtifact",
      color: "#4fe39a",
      description: "Products, 150% CBOM assemblies, parts, requirements, designs, and orders.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) =>
        ["Order", "Supplier", "Product", "ConfigGroup", "Assembly", "Part", "CustomerRequest", "Requirement", "Design", "TestCase"].includes(l),
    },
  ],
  cybersecurity: [
    {
      label: "Principal",
      color: "#ff4d5e",
      description: "Identities, IAM roles, policies, and workload credentials.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) => ["Identity", "IAMRole", "IAMPolicy", "User", "ServiceAccount", "Maintainer"].includes(l),
    },
    {
      label: "Infrastructure",
      color: "#5dd8ff",
      description: "Cloud assets, applications, SBOM libraries, OCI artifacts, and compute nodes.",
      sharedProperties: [{ name: "exposure", cypherType: "STRING", required: false }],
      match: (l) =>
        ["CloudAsset", "CloudService", "Application", "Library", "Artifact", "Repository", "ComputeInstance", "Database", "Host", "Subnet"].includes(l),
    },
    {
      label: "ExposureSignal",
      color: "#ffd36b",
      description: "CVEs, CISA KEV advisories, and crown-jewel blast-radius targets.",
      sharedProperties: [{ name: "cvss", cypherType: "FLOAT", required: false }],
      match: (l) => ["CVE", "CISA_KEV", "Vulnerability", "CrownJewel", "Finding", "Alert"].includes(l),
    },
  ],
  agnostic_ent: [
    {
      label: "Principal",
      color: "#5dd8ff",
      description: "Users, groups, roles, customers, and master-data entities.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) => ["User", "Group", "Role", "Customer", "Entity", "Person"].includes(l),
    },
    {
      label: "EnterpriseAsset",
      color: "#b9a6ff",
      description: "Datacenters, racks, servers, software, services, and identity attributes.",
      sharedProperties: [{ name: "id", cypherType: "STRING", required: true }],
      match: (l) =>
        ["Resource", "Datacenter", "Section", "Rack", "Server", "Software", "Service", "Email", "Phone", "Address", "Passport"].includes(l),
    },
    {
      label: "GovernanceSignal",
      color: "#ff4d5e",
      description: "IAM permissions, policies, and operational incidents.",
      sharedProperties: [{ name: "status", cypherType: "STRING", required: false }],
      match: (l) => ["Permission", "Policy", "Incident"].includes(l),
    },
  ],
};

function buildLabelHierarchy(
  graph: UseCaseGraphPayload,
  rawLabels: string[],
  alertLabels: Set<string>
): LabelSupertype[] {
  const templates =
    FLAGSHIP_HIERARCHIES[graph.useCase.id] ||
    DATABASE_ONTOLOGIES[graph.useCase.database] ||
    GENERIC_SUPERTYPES;
  const supertypes: LabelSupertype[] = [];

  for (const tpl of templates) {
    const matched = rawLabels.filter((lbl) => tpl.match(lbl, alertLabels.has(lbl)));
    // Only materialize a supertype if it groups at least 2 distinct child labels (meaningful hierarchy)
    if (matched.length >= 2) {
      supertypes.push({
        label: tpl.label,
        abstract: true,
        description: tpl.description,
        color: tpl.color,
        sharedProperties: tpl.sharedProperties,
        childLabels: matched,
        usedInDemo: false,
      });
    }
  }

  // Fallback for ultra-compact schemas: group all labels under a single domain root if >= 2 labels exist
  if (supertypes.length === 0 && rawLabels.length >= 2) {
    supertypes.push({
      label: "DomainEntity",
      abstract: true,
      description: `Shared abstract supertype for all ${graph.useCase.title} domain nodes.`,
      color: "#5dd8ff",
      sharedProperties: [
        { name: "id", cypherType: "STRING", required: true },
        { name: "title", cypherType: "STRING", required: true },
      ],
      childLabels: [...rawLabels],
      usedInDemo: false,
    });
  }

  return supertypes;
}

function buildSchemaSummary(
  nodeTypes: DerivedNodeType[],
  relTypes: DerivedRelType[],
  supertypes: LabelSupertype[],
  database: string,
  totalNodeTypes: number,
  scope: SchemaScope
): string {
  const lblPreview = nodeTypes
    .slice(0, 4)
    .map((n) => `:${n.label}`)
    .join(", ");
  const extraLbl = nodeTypes.length > 4 ? ` +${nodeTypes.length - 4}` : "";
  const relPreview = Array.from(new Set(relTypes.map((r) => `:${r.type}`)))
    .slice(0, 4)
    .join(", ");
  const hierarchyNote =
    supertypes.length > 0
      ? ` organized under ${supertypes.length} abstract supertypes (${supertypes
          .map((s) => `:${s.label}`)
          .join(", ")})`
      : "";

  if (scope === "used" && nodeTypes.length < totalNodeTypes) {
    return `Uses ${nodeTypes.length} of ${totalNodeTypes} domain node types (${lblPreview}${extraLbl})${hierarchyNote} connected by ${relTypes.length} active patterns (${relPreview}) in \`${database}\`.`;
  }
  return `Models ${nodeTypes.length} node types (${lblPreview}${extraLbl})${hierarchyNote} connected by ${relTypes.length} directed patterns (${relPreview}) in \`${database}\`.`;
}

export function filterGraphSchema(
  fullSchema: ExtractedGraphSchema,
  scope: SchemaScope,
  database?: string
): ExtractedGraphSchema {
  if (scope === "full") {
    return { ...fullSchema, scope: "full" };
  }
  const usedNodes = fullSchema.nodeTypes.filter((nt) => nt.usedInDemo);
  // Safeguard: never collapse to an empty schema if a snapshot somehow lacks nodes
  if (usedNodes.length === 0) {
    return { ...fullSchema, scope: "used" };
  }
  const usedNodeSet = new Set(usedNodes.map((n) => n.label));
  const usedRels = fullSchema.relTypes.filter((rt) => rt.usedInDemo);
  const activeRelEndpoints = new Set<string>();
  for (const r of usedRels) {
    activeRelEndpoints.add(r.sourceLabel);
    activeRelEndpoints.add(r.targetLabel);
  }
  const usedSupers = fullSchema.supertypes
    .filter((st) => st.usedInDemo)
    .map((st) => ({
      ...st,
      childLabels: st.childLabels.filter((c) => usedNodeSet.has(c)),
    }))
    .filter((st) => st.childLabels.length > 0 || activeRelEndpoints.has(st.label));

  const keptSuperSet = new Set(usedSupers.map((s) => s.label));
  const keptEndpointSet = new Set([...usedNodeSet, ...keptSuperSet]);
  const filteredNodes = usedNodes.map((nt) => ({
    ...nt,
    parentLabels: nt.parentLabels.filter((p) => keptSuperSet.has(p)),
    inheritedProperties: nt.inheritedProperties.filter((ip) => keptSuperSet.has(ip.fromLabel)),
  }));
  const filteredRels = usedRels.map((rt) =>
    rt.declaredOnSupertype
      ? {
          ...rt,
          appliesToSourceSubtypes: (rt.appliesToSourceSubtypes || []).filter((s) =>
            keptEndpointSet.has(s)
          ),
          appliesToTargetSubtypes: (rt.appliesToTargetSubtypes || []).filter((s) =>
            keptEndpointSet.has(s)
          ),
        }
      : rt
  );

  const dbName = database || "neo4j";
  return {
    nodeTypes: filteredNodes,
    relTypes: filteredRels,
    supertypes: usedSupers,
    summaryText: buildSchemaSummary(
      filteredNodes,
      filteredRels,
      usedSupers,
      dbName,
      fullSchema.totalNodeTypes,
      "used"
    ),
    totalNodeTypes: fullSchema.totalNodeTypes,
    totalRelTypes: fullSchema.totalRelTypes,
    totalSupertypes: fullSchema.totalSupertypes,
    usedNodeCount: filteredNodes.length,
    scope: "used",
  };
}

export function extractGraphSchema(
  graph: UseCaseGraphPayload,
  scope: SchemaScope = "full"
): ExtractedGraphSchema {
  const labelAgg = new Map<
    string,
    {
      count: number;
      propTypes: Map<string, string>;
      propFreq: Map<string, number>;
      hasAlert: boolean;
    }
  >();

  for (const n of graph.nodes) {
    const agg = labelAgg.get(n.label) || {
      count: 0,
      propTypes: new Map<string, string>(),
      propFreq: new Map<string, number>(),
      hasAlert: false,
    };
    agg.count += 1;
    if (n.role === "alert" || n.risk >= 0.8) agg.hasAlert = true;
    for (const [k, v] of Object.entries(n.properties || {})) {
      if (!agg.propTypes.has(k)) agg.propTypes.set(k, inferCypherType(v));
      agg.propFreq.set(k, (agg.propFreq.get(k) || 0) + 1);
    }
    labelAgg.set(n.label, agg);
  }

  for (const lbl of graph.useCase.labels || []) {
    if (!labelAgg.has(lbl)) {
      const propTypes = new Map<string, string>([["name", "STRING"]]);
      const propFreq = new Map<string, number>([["name", 1]]);
      labelAgg.set(lbl, {
        count: 0,
        propTypes,
        propFreq,
        hasAlert: false,
      });
    }
  }

  const rawLabels = Array.from(labelAgg.keys());
  const alertLabels = new Set(
    rawLabels.filter((lbl) => Boolean(labelAgg.get(lbl)?.hasAlert))
  );
  const supertypes = buildLabelHierarchy(graph, rawLabels, alertLabels);

  const nodeTypes: DerivedNodeType[] = Array.from(labelAgg.entries()).map(([label, agg]) => {
    const parentSupertypes = supertypes.filter((st) => st.childLabels.includes(label));
    const parentLabels = parentSupertypes.map((st) => st.label);

    const inheritedMap = new Map<
      string,
      { name: string; cypherType: string; required: boolean; fromLabel: string }
    >();
    for (const st of parentSupertypes) {
      for (const sp of st.sharedProperties) {
        if (!inheritedMap.has(sp.name)) {
          inheritedMap.set(sp.name, { ...sp, fromLabel: st.label });
        }
      }
    }

    const props: DerivedNodeType["properties"] = [
      { name: "id", cypherType: "STRING", required: true, isKey: true },
      { name: "title", cypherType: "STRING", required: true },
    ];
    for (const [name, cypherType] of agg.propTypes.entries()) {
      if (name === "id" || name === "title") continue;
      const freq = agg.propFreq.get(name) || 0;
      props.push({
        name,
        cypherType,
        required: agg.count > 0 && freq === agg.count,
      });
    }

    return {
      label,
      count: agg.count,
      usedInDemo: agg.count > 0,
      parentLabels,
      properties: props,
      inheritedProperties: Array.from(inheritedMap.values()),
    };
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

  const relTypes: DerivedRelType[] = Array.from(relAgg.values()).map((r) => {
    // Promote CPA :PRECEDES self-loop onto the :WorkflowStep supertype so it governs all workflow steps via multi-label inheritance
    if (
      graph.useCase.id === "process-monitoring-cpa" &&
      r.type === "PRECEDES" &&
      r.sourceLabel === r.targetLabel
    ) {
      const wfSuper = supertypes.find(
        (st) => st.label === "WorkflowStep" && st.childLabels.includes(r.sourceLabel)
      );
      if (wfSuper) {
        return {
          type: r.type,
          sourceLabel: wfSuper.label,
          targetLabel: wfSuper.label,
          count: r.count,
          usedInDemo: r.count > 0,
          properties: Array.from(r.propTypes.entries()).map(([name, cypherType]) => ({
            name,
            cypherType,
          })),
          declaredOnSupertype: true,
          declaredOn: "both" as const,
          appliesToSourceSubtypes: [...wfSuper.childLabels],
          appliesToTargetSubtypes: [...wfSuper.childLabels],
        };
      }
    }
    return {
      type: r.type,
      sourceLabel: r.sourceLabel,
      targetLabel: r.targetLabel,
      count: r.count,
      usedInDemo: r.count > 0,
      properties: Array.from(r.propTypes.entries()).map(([name, cypherType]) => ({
        name,
        cypherType,
      })),
    };
  });

  // Mark nodes referenced by active relationships as usedInDemo, and propagate to supertypes
  const activeRelLabels = new Set<string>();
  for (const rt of relTypes) {
    if (rt.usedInDemo) {
      activeRelLabels.add(rt.sourceLabel);
      activeRelLabels.add(rt.targetLabel);
    }
  }
  for (const nt of nodeTypes) {
    if (activeRelLabels.has(nt.label)) nt.usedInDemo = true;
  }
  const usedNodeLabelSet = new Set(nodeTypes.filter((n) => n.usedInDemo).map((n) => n.label));
  for (const st of supertypes) {
    st.usedInDemo =
      st.childLabels.some((c) => usedNodeLabelSet.has(c)) || activeRelLabels.has(st.label);
  }

  const fullSchema: ExtractedGraphSchema = {
    nodeTypes,
    relTypes,
    supertypes,
    summaryText: buildSchemaSummary(
      nodeTypes,
      relTypes,
      supertypes,
      graph.useCase.database,
      nodeTypes.length,
      "full"
    ),
    totalNodeTypes: nodeTypes.length,
    totalRelTypes: relTypes.length,
    totalSupertypes: supertypes.length,
    usedNodeCount: usedNodeLabelSet.size,
    scope: "full",
  };

  return scope === "used"
    ? filterGraphSchema(fullSchema, "used", graph.useCase.database)
    : fullSchema;
}

/**
 * Compute supertype ancestor map (cycle-safe transitive closure) from explicit
 * supertype-in-supertype declarations in `supertypes[].childLabels` and concrete
 * supertypes' `parentLabels`.
 */
function computeSupertypeAncestorsMap(
  schema: Pick<ExtractedGraphSchema, "nodeTypes" | "supertypes">
): Map<string, Set<string>> {
  const superLabels = schema.supertypes.map((s) => s.label);
  const superSet = new Set(superLabels);

  const concreteMembers = new Map<string, Set<string>>();
  for (const lbl of superLabels) concreteMembers.set(lbl, new Set());
  for (const nt of schema.nodeTypes) {
    if (superSet.has(nt.label)) continue;
    for (const p of nt.parentLabels) {
      concreteMembers.get(p)?.add(nt.label);
    }
  }

  const explicitParents = new Map<string, Set<string>>();
  for (const lbl of superLabels) explicitParents.set(lbl, new Set());
  for (const st of schema.supertypes) {
    for (const child of st.childLabels) {
      if (child !== st.label && superSet.has(child)) {
        explicitParents.get(child)?.add(st.label);
      }
    }
  }
  for (const nt of schema.nodeTypes) {
    if (!superSet.has(nt.label)) continue;
    for (const p of nt.parentLabels) {
      if (p !== nt.label && superSet.has(p)) {
        explicitParents.get(nt.label)?.add(p);
      }
    }
  }

  const rawParents = new Map<string, Set<string>>();
  for (const child of superLabels) {
    const parents = new Set<string>();
    const childMembers = concreteMembers.get(child)!;
    for (const parent of explicitParents.get(child)!) {
      if (parent === child) continue;
      if (explicitParents.get(parent)?.has(child)) continue;
      const parentMembers = concreteMembers.get(parent)!;
      let subset = true;
      for (const m of childMembers) {
        if (!parentMembers.has(m)) {
          subset = false;
          break;
        }
      }
      if (childMembers.size === 0 || subset) {
        parents.add(parent);
      }
    }
    rawParents.set(child, parents);
  }

  const ancestors = new Map<string, Set<string>>();
  for (const child of superLabels) {
    const visited = new Set<string>();
    const stack = Array.from(rawParents.get(child) || []);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur === child || visited.has(cur)) continue;
      visited.add(cur);
      for (const next of rawParents.get(cur) || []) {
        if (next !== child && !visited.has(next)) stack.push(next);
      }
    }
    ancestors.set(child, visited);
  }

  for (const a of superLabels) {
    for (const b of Array.from(ancestors.get(a) || [])) {
      if (ancestors.get(b)?.has(a)) {
        ancestors.get(a)!.delete(b);
        ancestors.get(b)!.delete(a);
      }
    }
  }

  return ancestors;
}

/**
 * Detect redundant transitive `subClassOf` links on concrete node types — e.g. when
 * `:Entity2` has `parentLabels: ["A", "B", "C"]` while `:B` is already a subtype of `:C`.
 */
export function detectRedundantInheritance(
  schema: Pick<ExtractedGraphSchema, "nodeTypes" | "supertypes">
): RedundantInheritanceEntry[] {
  const ancestors = computeSupertypeAncestorsMap(schema);
  const superSet = new Set(schema.supertypes.map((s) => s.label));
  const entries: RedundantInheritanceEntry[] = [];

  for (const nt of schema.nodeTypes) {
    if (superSet.has(nt.label)) continue;
    for (const parent of nt.parentLabels) {
      const viaParents = nt.parentLabels.filter(
        (other) => other !== parent && Boolean(ancestors.get(other)?.has(parent))
      );
      if (viaParents.length > 0) {
        entries.push({
          nodeLabel: nt.label,
          redundantParent: parent,
          viaParents,
        });
      }
    }
  }
  return entries;
}

/**
 * Resolve `declaredOn`, `appliesToSourceSubtypes`, and `appliesToTargetSubtypes`
 * for a relationship against the schema's supertypes.
 */
export function resolveSupertypeRelMeta(
  rt: Pick<
    DerivedRelType,
    | "sourceLabel"
    | "targetLabel"
    | "declaredOnSupertype"
    | "declaredOn"
    | "appliesToSourceSubtypes"
    | "appliesToTargetSubtypes"
  >,
  supertypes: readonly LabelSupertype[]
): {
  declaredOnSupertype: boolean;
  declaredOn?: SupertypeRelDeclaration;
  appliesToSourceSubtypes: string[];
  appliesToTargetSubtypes: string[];
  srcSuper?: LabelSupertype;
  tgtSuper?: LabelSupertype;
} {
  const superMap = new Map(supertypes.map((s) => [s.label, s]));
  const srcSuper = superMap.get(rt.sourceLabel);
  const tgtSuper = superMap.get(rt.targetLabel);
  const isSuper = Boolean(srcSuper || tgtSuper);

  if (!isSuper) {
    return {
      declaredOnSupertype: false,
      declaredOn: undefined,
      appliesToSourceSubtypes: [],
      appliesToTargetSubtypes: [],
    };
  }

  const declaredOn: SupertypeRelDeclaration =
    srcSuper && tgtSuper ? "both" : srcSuper ? "source" : "target";
  const appliesToSourceSubtypes = srcSuper
    ? [...srcSuper.childLabels]
    : [];
  const appliesToTargetSubtypes = tgtSuper
    ? [...tgtSuper.childLabels]
    : [];

  return {
    declaredOnSupertype: true,
    declaredOn,
    appliesToSourceSubtypes,
    appliesToTargetSubtypes,
    srcSuper,
    tgtSuper,
  };
}

function formatSubtypeList(subtypes: readonly string[]): string {
  return subtypes.length > 0 ? subtypes.map((s) => `:${s}`).join(", ") : "none";
}

/**
 * Build a clear, endpoint-accurate description for any relationship type.
 * Names only the endpoint(s) that are actually supertypes and lists their subtypes explicitly.
 */
export function buildRelationshipDescription(
  rt: Pick<
    DerivedRelType,
    | "type"
    | "sourceLabel"
    | "targetLabel"
    | "description"
    | "declaredOnSupertype"
    | "declaredOn"
    | "appliesToSourceSubtypes"
    | "appliesToTargetSubtypes"
  >,
  supertypes: readonly LabelSupertype[]
): string {
  if (rt.description) return rt.description;
  const meta = resolveSupertypeRelMeta(rt, supertypes);
  if (!meta.declaredOnSupertype || !meta.declaredOn) {
    return `Directed :${rt.type} relationship from :${rt.sourceLabel} to :${rt.targetLabel}.`;
  }

  const srcKind = meta.srcSuper?.abstract === false ? "concrete" : "abstract";
  const tgtKind = meta.tgtSuper?.abstract === false ? "concrete" : "abstract";

  if (meta.declaredOn === "source") {
    return `Directed :${rt.type} relationship from ${srcKind} supertype :${rt.sourceLabel} to :${rt.targetLabel} — applies to source subtypes (${formatSubtypeList(meta.appliesToSourceSubtypes)}) via multi-label inheritance.`;
  }
  if (meta.declaredOn === "target") {
    return `Directed :${rt.type} relationship from :${rt.sourceLabel} to ${tgtKind} supertype :${rt.targetLabel} — applies to target subtypes (${formatSubtypeList(meta.appliesToTargetSubtypes)}) via multi-label inheritance.`;
  }
  if (rt.sourceLabel === rt.targetLabel) {
    return `Directed :${rt.type} self-loop declared on ${srcKind} supertype :${rt.sourceLabel} — applies to source subtypes (${formatSubtypeList(meta.appliesToSourceSubtypes)}) and target subtypes (${formatSubtypeList(meta.appliesToTargetSubtypes)}) via multi-label inheritance.`;
  }
  return `Directed :${rt.type} relationship from ${srcKind} supertype :${rt.sourceLabel} (source subtypes: ${formatSubtypeList(meta.appliesToSourceSubtypes)}) to ${tgtKind} supertype :${rt.targetLabel} (target subtypes: ${formatSubtypeList(meta.appliesToTargetSubtypes)}) via multi-label inheritance.`;
}

/** Generate Neo4j Cypher 25 Graph Type DDL (`ALTER CURRENT GRAPH TYPE SET { ... }`) from any `ExtractedGraphSchema`. */
export function generateCypherGraphTypeFromSchema(
  schema: ExtractedGraphSchema,
  meta: SchemaGeneratorMeta = {}
): string {
  const { nodeTypes, relTypes, supertypes, totalNodeTypes, scope } = schema;
  const title = meta.title?.trim() || "Custom Ontology";
  const scopeLabel =
    meta.scopeLabel ||
    (scope === "used"
      ? `Used in demo (${nodeTypes.length} of ${totalNodeTypes} domain node types)`
      : `Full domain (${totalNodeTypes} node types)`);

  const lines: string[] = [
    `// Neo4j Cypher Graph Type — ${title}`,
    `// Scope: ${scopeLabel}`,
  ];
  if (meta.database || meta.industry) {
    lines.push(
      `// Database: ${meta.database || "neo4j"} | Industry: ${meta.industry || "custom"}`
    );
  }
  lines.push(`// Spec: https://neo4j.com/docs/cypher-manual/current/schema/graph-types/`);

  if (supertypes.length > 0) {
    lines.push(`// Supertype Label Hierarchy:`);
    for (const st of supertypes) {
      const childPart =
        st.childLabels.length > 0
          ? st.childLabels.map((c) => `:${c}`).join(", ")
          : "(none)";
      const kind = st.abstract ? "abstract" : "concrete";
      lines.push(`//   :${st.label} (${kind}) <- ${childPart}`);
    }
  }

  const entries: string[] = [];

  for (const nt of nodeTypes) {
    const v = safeVarName(nt.label);
    const labelExpr = [nt.label, ...nt.parentLabels].map((l) => `\`${l}\``).join("&");
    const seenProps = new Set<string>();
    const allProps: Array<{ name: string; cypherType: string; required: boolean; isKey?: boolean }> =
      [];
    for (const p of nt.properties) {
      seenProps.add(p.name);
      allProps.push({
        name: p.name,
        cypherType: p.cypherType,
        required: p.required,
        isKey: p.isKey,
      });
    }
    for (const ip of nt.inheritedProperties) {
      if (!seenProps.has(ip.name)) {
        seenProps.add(ip.name);
        allProps.push({ name: ip.name, cypherType: ip.cypherType, required: ip.required });
      }
    }

    const keyProps = allProps.filter((p) => p.isKey).map((p) => p.name);
    const requireClause =
      keyProps.length > 0
        ? ` REQUIRE (${keyProps.map((k) => `${v}.${k}`).join(", ")}) IS KEY`
        : "";

    if (allProps.length === 0) {
      entries.push(`  (${v}:${labelExpr})${requireClause}`);
    } else {
      const propLines = allProps.map(
        (p) => `    ${p.name} :: ${p.cypherType}${p.required ? " NOT NULL" : ""}`
      );
      entries.push(
        `  (${v}:${labelExpr} => {\n${propLines.join(",\n")}\n  })${requireClause}`
      );
    }
  }

  for (const rt of relTypes) {
    const propsBlock =
      rt.properties.length > 0
        ? ` => { ${rt.properties.map((p) => `${p.name} :: ${p.cypherType}`).join(", ")} }`
        : "";
    const commentLines: string[] = [];
    const relMeta = resolveSupertypeRelMeta(rt, supertypes);
    if (relMeta.declaredOnSupertype && relMeta.declaredOn) {
      if (relMeta.declaredOn === "source") {
        commentLines.push(
          `  // Supertype rule (source :${rt.sourceLabel}) — applies to source subtypes (${formatSubtypeList(
            relMeta.appliesToSourceSubtypes
          )}) via multi-label inheritance`
        );
      } else if (relMeta.declaredOn === "target") {
        commentLines.push(
          `  // Supertype rule (target :${rt.targetLabel}) — applies to target subtypes (${formatSubtypeList(
            relMeta.appliesToTargetSubtypes
          )}) via multi-label inheritance`
        );
      } else if (rt.sourceLabel === rt.targetLabel) {
        commentLines.push(
          `  // Supertype rule (both ends :${rt.sourceLabel}) — applies to subtypes (${formatSubtypeList(
            relMeta.appliesToSourceSubtypes
          )}) via multi-label inheritance`
        );
      } else {
        commentLines.push(
          `  // Supertype rule (source :${rt.sourceLabel} -> target :${rt.targetLabel}) — applies to source subtypes (${formatSubtypeList(
            relMeta.appliesToSourceSubtypes
          )}) and target subtypes (${formatSubtypeList(
            relMeta.appliesToTargetSubtypes
          )}) via multi-label inheritance`
        );
      }
    }
    if (rt.cardinality) {
      commentLines.push(`  // Cardinality: ${rt.cardinality}`);
    }
    const prefix = commentLines.length > 0 ? `${commentLines.join("\n")}\n` : "";
    entries.push(
      `${prefix}  (:\`${rt.sourceLabel}\`)-[:\`${rt.type}\`${propsBlock}]->(:\`${rt.targetLabel}\`)`
    );
  }

  if (entries.length === 0) {
    const rawName = title.replace(/[^A-Za-z0-9_]+/g, "");
    const graphTypeName = /^[A-Za-z_]/.test(rawName) ? rawName : "BlankOntology";
    lines.push(`CREATE GRAPH TYPE ${graphTypeName} {`);
    lines.push("};");
  } else {
    lines.push(`ALTER CURRENT GRAPH TYPE SET {`);
    lines.push(entries.join(",\n\n"));
    lines.push("};");
  }
  return lines.join("\n");
}

/** Generate Neo4j Cypher 25 Graph Type DDL (`ALTER CURRENT GRAPH TYPE SET { ... }`) with multi-label supertypes. */
export function generateCypherGraphType(
  graph: UseCaseGraphPayload,
  scope: SchemaScope = "used"
): string {
  const schema = extractGraphSchema(graph, scope);
  return generateCypherGraphTypeFromSchema(schema, {
    id: graph.useCase.id,
    title: graph.useCase.title,
    industry: graph.useCase.industry,
    database: graph.useCase.database,
  });
}

/** Generate Neo4j Ontology Graph Spec JSON (`https://neo4j.com/docs/ontology-graph-spec/`) from any `ExtractedGraphSchema`. */
export function generateOntologyGraphSpecFromSchema(
  schema: ExtractedGraphSchema,
  meta: SchemaGeneratorMeta = {}
): string {
  const { nodeTypes, relTypes, supertypes, summaryText, totalNodeTypes, scope } = schema;
  const title = meta.title?.trim() || "Custom Ontology";
  const slug =
    meta.id ||
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") ||
    "custom-ontology";

  const superSet = new Set(supertypes.map((s) => s.label));
  const superAncestors = computeSupertypeAncestorsMap(schema);
  const redundantEntries = detectRedundantInheritance(schema);
  const redundantByNode = new Map<string, Set<string>>();
  for (const entry of redundantEntries) {
    const set = redundantByNode.get(entry.nodeLabel) || new Set<string>();
    set.add(entry.redundantParent);
    redundantByNode.set(entry.nodeLabel, set);
  }

  const spec = {
    $schema: "https://neo4j.com/docs/ontology-graph-spec/schema.json",
    specVersion: "1.0",
    scope: scope === "used" ? "used-in-demo" : "full-domain",
    domainCoverage: {
      activeNodeTypes: nodeTypes.filter((n) => n.usedInDemo).length,
      totalDomainNodeTypes: totalNodeTypes,
    },
    ontology: {
      id: slug,
      name: title,
      ...(meta.industry ? { industry: meta.industry } : {}),
      ...(meta.subDomain ? { subDomain: meta.subDomain } : {}),
      ...(meta.database ? { database: meta.database } : {}),
      description: meta.description?.trim() || summaryText,
      ...(meta.sourceDocUrl ? { sourceDocUrl: meta.sourceDocUrl } : {}),
    },
    labelHierarchy: supertypes.map((st) => {
      const directSubTypes = st.childLabels.filter((child) => {
        if (superSet.has(child)) {
          // Omit transitive supertype-in-supertype links if another child supertype sits in between
          return !st.childLabels.some(
            (other) =>
              other !== child &&
              superSet.has(other) &&
              Boolean(superAncestors.get(child)?.has(other))
          );
        }
        // Omit concrete nodes already covered transitively through a nested child supertype
        return !redundantByNode.get(child)?.has(st.label);
      });
      return {
        label: st.label,
        abstract: st.abstract,
        description: st.description,
        subTypes: directSubTypes,
        sharedProperties: st.sharedProperties.map((p) => ({
          name: p.name,
          type: p.cypherType,
          required: p.required,
        })),
      };
    }),
    nodeTypes: nodeTypes.map((nt) => {
      const keyProps = nt.properties.filter((p) => p.isKey).map((p) => p.name);
      const identifyingProperty = keyProps[0];
      const redundantParents = redundantByNode.get(nt.label);
      const directSubClassOf = redundantParents
        ? nt.parentLabels.filter((p) => !redundantParents.has(p))
        : nt.parentLabels;
      return {
        label: nt.label,
        subClassOf: directSubClassOf,
        ...(nt.optionalLabels && nt.optionalLabels.length > 0
          ? { optionalLabels: nt.optionalLabels }
          : {}),
        ...(identifyingProperty ? { identifyingProperty } : {}),
        description:
          nt.description ||
          `${nt.label} domain entity in ${title}${nt.count > 0 ? ` (${nt.count} sample nodes)` : ""}.`,
        properties: nt.properties.map((p) => ({
          name: p.name,
          type: p.cypherType,
          required: p.required,
          ...(p.isKey ? { isKey: true } : {}),
          ...(p.description ? { description: p.description } : {}),
          ...(p.oneOf && p.oneOf.length > 0 ? { one_of: p.oneOf } : {}),
          ...(p.dimension !== undefined ? { dimension: p.dimension } : {}),
        })),
        inheritedProperties: nt.inheritedProperties.map((ip) => ({
          name: ip.name,
          type: ip.cypherType,
          required: ip.required,
          inheritedFrom: ip.fromLabel,
        })),
      };
    }),
    relationshipTypes: relTypes.map((rt) => {
      const relMeta = resolveSupertypeRelMeta(rt, supertypes);
      return {
        type: rt.type,
        sourceNodeType: rt.sourceLabel,
        targetNodeType: rt.targetLabel,
        directed: true,
        ...(rt.cardinality ? { cardinality: rt.cardinality } : {}),
        ...(relMeta.declaredOnSupertype && relMeta.declaredOn
          ? {
              declaredOnSupertype: true,
              declaredOn: relMeta.declaredOn,
              appliesToSourceSubtypes: relMeta.appliesToSourceSubtypes,
              appliesToTargetSubtypes: relMeta.appliesToTargetSubtypes,
            }
          : {}),
        description: buildRelationshipDescription(rt, supertypes),
        properties: rt.properties.map((p) => ({
          name: p.name,
          type: p.cypherType,
          ...(p.required ? { required: true } : {}),
          ...(p.isKey ? { isKey: true } : {}),
          ...(p.description ? { description: p.description } : {}),
          ...(p.oneOf && p.oneOf.length > 0 ? { one_of: p.oneOf } : {}),
          ...(p.dimension !== undefined ? { dimension: p.dimension } : {}),
        })),
      };
    }),
  };
  return JSON.stringify(spec, null, 2);
}

/** Generate Neo4j Ontology Graph Spec JSON (`https://neo4j.com/docs/ontology-graph-spec/`) with labelHierarchy. */
export function generateOntologyGraphSpec(
  graph: UseCaseGraphPayload,
  scope: SchemaScope = "used"
): string {
  const schema = extractGraphSchema(graph, scope);
  return generateOntologyGraphSpecFromSchema(schema, {
    id: graph.useCase.id,
    title: graph.useCase.title,
    industry: graph.useCase.industry,
    subDomain: graph.useCase.subDomain,
    database: graph.useCase.database,
    description: `${graph.useCase.narrative.tagline} ${schema.summaryText}`,
    sourceDocUrl: graph.useCase.docUrl,
  });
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
