import { SHARED_LABEL_PALETTE } from "./labelColors";
import {
  detectRedundantInheritance,
  type DerivedNodeType,
  type DerivedRelType,
  type ExtractedGraphSchema,
  type LabelSupertype,
  type RelCardinality,
  type SupertypeRelDeclaration,
} from "./schemaArtifacts";

export type OntologyInputFormat = "json" | "cypher";

export type ParsedOntologyResult =
  | {
      ok: true;
      format: OntologyInputFormat;
      schema: ExtractedGraphSchema;
      title: string;
      description?: string;
      warnings: string[];
    }
  | {
      ok: false;
      format: OntologyInputFormat | "unknown";
      error: string;
      line?: number;
      column?: number;
    };

export type AppHashView = "atlas" | "list" | "stage" | "ontology-viewer";

export interface ParsedHashRoute {
  view: AppHashView;
  useCaseId?: string;
}

/**
 * Resolve window.location.hash to an application view.
 * Accepts both `#ontology-viewer` and GitHub Pages 404-redirected `#/ontology-viewer` forms.
 */
export function parseHashRoute(
  rawHash: string,
  validUseCaseIds: ReadonlySet<string>
): ParsedHashRoute {
  const withoutHash = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  const pathPart = withoutHash.split("?")[0].replace(/^\/+/, "").replace(/\/+$/, "");

  if (pathPart === "ontology-viewer" || pathPart.startsWith("ontology-viewer/")) {
    return { view: "ontology-viewer" };
  }
  if (pathPart === "list") {
    return { view: "list" };
  }
  if (pathPart.startsWith("demo/")) {
    const id = decodeURIComponent(pathPart.slice("demo/".length));
    if (validUseCaseIds.has(id)) {
      return { view: "stage", useCaseId: id };
    }
  }
  return { view: "atlas" };
}

const SUPERTYPE_PALETTE = [
  "#5dd8ff",
  "#ffd36b",
  "#4fe39a",
  "#ff4d5e",
  "#b9a6ff",
  "#ffa24d",
  ...SHARED_LABEL_PALETTE,
];

function pickSupertypeColor(index: number): string {
  return SUPERTYPE_PALETTE[index % SUPERTYPE_PALETTE.length];
}

function offsetToLineCol(text: string, offset: number): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lastNewline = i;
    }
  }
  return { line, column: clamped - lastNewline };
}

function extractJsonErrorPosition(
  raw: string,
  message: string
): { line?: number; column?: number } {
  const lineColMatch = message.match(/line\s+(\d+)\s+column\s+(\d+)/i);
  if (lineColMatch) {
    return { line: Number(lineColMatch[1]), column: Number(lineColMatch[2]) };
  }
  const posMatch = message.match(/position\s+(\d+)/i);
  if (posMatch) {
    return offsetToLineCol(raw, Number(posMatch[1]));
  }
  return {};
}

function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    return [value.trim()];
  }
  return [];
}

const VALID_CARDINALITIES = new Set<RelCardinality>(["1:1", "1:N", "N:1", "N:M"]);

function parseCardinality(value: unknown): RelCardinality | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().toUpperCase();
  return VALID_CARDINALITIES.has(trimmed as RelCardinality)
    ? (trimmed as RelCardinality)
    : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

interface NormalizedProperty {
  name: string;
  cypherType: string;
  required: boolean;
  isKey?: boolean;
  description?: string;
  oneOf?: string[];
  dimension?: number;
}

function normalizeProperty(raw: unknown): NormalizedProperty | null {
  if (!isPlainObject(raw)) return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) return null;
  const typeVal =
    typeof raw.cypherType === "string"
      ? raw.cypherType.trim()
      : typeof raw.type === "string"
        ? raw.type.trim()
        : "STRING";
  const isKey = typeof raw.isKey === "boolean" ? raw.isKey : undefined;
  const description =
    typeof raw.description === "string" && raw.description.trim()
      ? raw.description.trim()
      : undefined;
  const rawOneOf = Array.isArray(raw.one_of)
    ? raw.one_of
    : Array.isArray(raw.oneOf)
      ? raw.oneOf
      : null;
  const oneOf =
    rawOneOf && rawOneOf.length > 0
      ? rawOneOf.map((v) => String(v)).filter(Boolean)
      : undefined;
  const dimension =
    typeof raw.dimension === "number" && Number.isFinite(raw.dimension)
      ? raw.dimension
      : undefined;
  return {
    name,
    cypherType: typeVal || "STRING",
    required: Boolean(raw.required) || Boolean(isKey),
    ...(isKey !== undefined ? { isKey } : {}),
    ...(description ? { description } : {}),
    ...(oneOf && oneOf.length > 0 ? { oneOf } : {}),
    ...(dimension !== undefined ? { dimension } : {}),
  };
}

function parseOgs2PropertyMap(rawProps: unknown): NormalizedProperty[] {
  if (!isPlainObject(rawProps)) return [];
  const props: NormalizedProperty[] = [];
  for (const [propName, rawVal] of Object.entries(rawProps)) {
    const cleanName = propName.trim();
    if (!cleanName || !isPlainObject(rawVal)) continue;
    const normalized = normalizeProperty({ ...rawVal, name: cleanName });
    if (normalized) props.push(normalized);
  }
  return props;
}

function applyOgs2Constraints(
  properties: NormalizedProperty[],
  rawConstraints: unknown
): void {
  const list = Array.isArray(rawConstraints)
    ? rawConstraints
    : isPlainObject(rawConstraints)
      ? Object.values(rawConstraints)
      : [];
  const propByName = new Map(properties.map((p) => [p.name, p]));
  for (const item of list) {
    if (!isPlainObject(item)) continue;
    const cType = typeof item.type === "string" ? item.type.trim().toUpperCase() : "";
    const propNames = asStringArray(item.properties);
    const isKeyConstraint =
      cType === "KEY" ||
      cType === "NODE_KEY" ||
      cType === "RELATIONSHIP_KEY" ||
      cType === "UNIQUE" ||
      cType === "UNIQUENESS";
    const isRequiredConstraint =
      isKeyConstraint || cType === "EXISTS" || cType === "NOT NULL" || cType === "NOT_NULL";
    if (!isRequiredConstraint) continue;
    for (const pName of propNames) {
      let prop = propByName.get(pName);
      if (!prop) {
        prop = { name: pName, cypherType: "STRING", required: true };
        properties.push(prop);
        propByName.set(pName, prop);
      }
      prop.required = true;
      if (isKeyConstraint) {
        prop.isKey = true;
      }
    }
  }
}

function buildSummary(
  nodeTypes: DerivedNodeType[],
  relTypes: DerivedRelType[],
  supertypes: LabelSupertype[],
  title: string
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
      ? ` under ${supertypes.length} supertypes (${supertypes.map((s) => `:${s.label}`).join(", ")})`
      : "";
  return `${title}: ${nodeTypes.length} node types (${lblPreview || "none"}${extraLbl})${hierarchyNote} and ${relTypes.length} relationships (${relPreview || "none"}).`;
}

function materializeStrictSubsetNesting(schema: ExtractedGraphSchema): void {
  const superLabels = schema.supertypes.map((s) => s.label);
  if (superLabels.length < 2) return;
  const superSet = new Set(superLabels);
  const superByLabel = new Map(schema.supertypes.map((s) => [s.label, s]));

  const concreteMembers = new Map<string, Set<string>>();
  for (const lbl of superLabels) concreteMembers.set(lbl, new Set());
  for (const nt of schema.nodeTypes) {
    if (superSet.has(nt.label)) continue;
    for (const p of nt.parentLabels) {
      concreteMembers.get(p)?.add(nt.label);
    }
  }

  const isStrictSubset = (sub: ReadonlySet<string>, sup: ReadonlySet<string>): boolean => {
    if (sub.size === 0 || sup.size <= sub.size) return false;
    for (const item of sub) {
      if (!sup.has(item)) return false;
    }
    return true;
  };

  // Compute strict subset ancestors then Hasse-reduce to direct parents
  const strictAncestors = new Map<string, Set<string>>();
  for (const child of superLabels) {
    const ancs = new Set<string>();
    const childMembers = concreteMembers.get(child)!;
    for (const parent of superLabels) {
      if (parent === child) continue;
      if (isStrictSubset(childMembers, concreteMembers.get(parent)!)) {
        ancs.add(parent);
      }
    }
    strictAncestors.set(child, ancs);
  }

  for (const child of superLabels) {
    const ancs = strictAncestors.get(child)!;
    for (const cand of ancs) {
      let hasMid = false;
      for (const mid of ancs) {
        if (mid !== cand && strictAncestors.get(mid)?.has(cand)) {
          hasMid = true;
          break;
        }
      }
      if (!hasMid) {
        const parentSt = superByLabel.get(cand);
        if (parentSt && !parentSt.childLabels.includes(child)) {
          parentSt.childLabels.push(child);
        }
      }
    }
  }
}

function finalizeSchema(
  nodeTypes: DerivedNodeType[],
  relTypes: DerivedRelType[],
  supertypes: LabelSupertype[],
  title: string
): ExtractedGraphSchema {
  const superMap = new Map(supertypes.map((s) => [s.label, s]));

  // Ensure every supertype's childLabels stay synced with nodeTypes.parentLabels
  for (const nt of nodeTypes) {
    for (const parent of nt.parentLabels) {
      let st = superMap.get(parent);
      if (!st) {
        st = {
          label: parent,
          abstract: true,
          description: `Abstract supertype :${parent}.`,
          color: pickSupertypeColor(supertypes.length),
          sharedProperties: [],
          childLabels: [],
          usedInDemo: true,
        };
        supertypes.push(st);
        superMap.set(parent, st);
      }
      if (!st.childLabels.includes(nt.label)) {
        st.childLabels.push(nt.label);
      }
    }
  }

  // Ensure every node listed in supertype.childLabels has that supertype in parentLabels,
  // and propagate transitive membership when a supertype references a nested child supertype.
  const nodeMap = new Map(nodeTypes.map((n) => [n.label, n]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const st of supertypes) {
      for (const child of [...st.childLabels]) {
        const nt = nodeMap.get(child);
        if (nt && !nt.parentLabels.includes(st.label)) {
          nt.parentLabels.push(st.label);
          changed = true;
        }
        const childSuper = superMap.get(child);
        if (childSuper && childSuper.label !== st.label) {
          for (const grandChild of childSuper.childLabels) {
            const gnt = nodeMap.get(grandChild);
            if (gnt) {
              if (!gnt.parentLabels.includes(st.label)) {
                gnt.parentLabels.push(st.label);
                changed = true;
              }
              if (!st.childLabels.includes(gnt.label)) {
                st.childLabels.push(gnt.label);
                changed = true;
              }
            }
          }
        }
      }
    }
  }

  // Populate inheritedProperties from supertypes when not already declared
  for (const nt of nodeTypes) {
    const seen = new Set(nt.inheritedProperties.map((p) => `${p.fromLabel}:${p.name}`));
    for (const parent of nt.parentLabels) {
      const st = superMap.get(parent);
      if (!st) continue;
      for (const sp of st.sharedProperties) {
        const key = `${st.label}:${sp.name}`;
        if (!seen.has(key)) {
          seen.add(key);
          nt.inheritedProperties.push({
            name: sp.name,
            cypherType: sp.cypherType,
            required: sp.required,
            fromLabel: st.label,
          });
        }
      }
    }
  }

  // Annotate relationships declared on supertypes (always compute endpoint-specific subtype lists)
  for (const rt of relTypes) {
    const srcSuper = superMap.get(rt.sourceLabel);
    const tgtSuper = superMap.get(rt.targetLabel);
    if (srcSuper || tgtSuper) {
      rt.declaredOnSupertype = true;
      rt.declaredOn = srcSuper && tgtSuper ? "both" : srcSuper ? "source" : "target";
      rt.appliesToSourceSubtypes = srcSuper ? [...srcSuper.childLabels] : [];
      rt.appliesToTargetSubtypes = tgtSuper ? [...tgtSuper.childLabels] : [];
    } else if (rt.declaredOnSupertype) {
      rt.appliesToSourceSubtypes = rt.appliesToSourceSubtypes || [];
      rt.appliesToTargetSubtypes = rt.appliesToTargetSubtypes || [];
    }
  }

  return {
    nodeTypes,
    relTypes,
    supertypes,
    summaryText: buildSummary(nodeTypes, relTypes, supertypes, title),
    totalNodeTypes: nodeTypes.length,
    totalRelTypes: relTypes.length,
    totalSupertypes: supertypes.length,
    usedNodeCount: nodeTypes.length,
    scope: "full",
  };
}

function parseOgs2Json(
  root: Record<string, unknown>,
  title: string,
  description: string | undefined,
  warnings: string[]
): ParsedOntologyResult {
  const rawNodesMap = isPlainObject(root.nodes) ? root.nodes : {};
  const rawRelsMap = isPlainObject(root.relationships) ? root.relationships : {};

  const nodeTypes: DerivedNodeType[] = [];
  const nodeMap = new Map<string, DerivedNodeType>();
  const nodeKeyToIdentifier = new Map<string, string>();
  const impliedOrder: string[] = [];
  const impliedSeen = new Set<string>();

  for (const [nodeKey, item] of Object.entries(rawNodesMap)) {
    if (!isPlainObject(item)) {
      warnings.push(`Skipped non-object node entry "${nodeKey}".`);
      continue;
    }
    const labelsObj = isPlainObject(item.labels) ? item.labels : null;
    const rawIdent =
      (typeof labelsObj?.identifier === "string" && labelsObj.identifier.trim()) ||
      (typeof item.label === "string" && item.label.trim()) ||
      "";
    const label = rawIdent || nodeKey.trim();
    if (!label) {
      warnings.push(`Skipped node entry "${nodeKey}" missing \`labels.identifier\`.`);
      continue;
    }
    if (!rawIdent) {
      warnings.push(`Node "${nodeKey}" missing \`labels.identifier\`; used key :${label}.`);
    }
    nodeKeyToIdentifier.set(nodeKey, label);

    if (nodeMap.has(label)) {
      warnings.push(`Duplicate node type :${label} ignored.`);
      continue;
    }

    const parentLabels = Array.from(
      new Set(asStringArray(labelsObj?.implied).filter((p) => p !== label))
    );
    for (const parent of parentLabels) {
      if (!impliedSeen.has(parent)) {
        impliedSeen.add(parent);
        impliedOrder.push(parent);
      }
    }

    const optionalLabels = Array.from(
      new Set(asStringArray(labelsObj?.optional).filter((l) => l !== label))
    );

    const properties = parseOgs2PropertyMap(item.properties);
    applyOgs2Constraints(properties, item.constraints);

    const nodeDesc =
      typeof item.description === "string" && item.description.trim()
        ? item.description.trim()
        : undefined;

    const nt: DerivedNodeType = {
      label,
      count: 0,
      usedInDemo: true,
      ...(nodeDesc ? { description: nodeDesc } : {}),
      parentLabels,
      ...(optionalLabels.length > 0 ? { optionalLabels } : {}),
      properties,
      inheritedProperties: [],
    };
    nodeTypes.push(nt);
    nodeMap.set(label, nt);
  }

  // Materialize supertypes from `labels.implied`:
  // - If the implied label is also declared in `nodes`, it becomes a concrete supertype (`abstract: false`)
  //   with its own properties as `sharedProperties` (rendered once as a supertype container, not duplicated).
  // - If not declared in `nodes`, it becomes an abstract supertype (`abstract: true`).
  const supertypes: LabelSupertype[] = [];
  const superSet = new Set<string>();
  for (const impliedLabel of impliedOrder) {
    const concreteNode = nodeMap.get(impliedLabel);
    superSet.add(impliedLabel);
    if (concreteNode) {
      supertypes.push({
        label: impliedLabel,
        abstract: false,
        description: concreteNode.description || `Concrete supertype :${impliedLabel}.`,
        color: pickSupertypeColor(supertypes.length),
        sharedProperties: concreteNode.properties.map((p) => ({
          name: p.name,
          cypherType: p.cypherType,
          required: p.required,
        })),
        childLabels: [],
        usedInDemo: true,
      });
    } else {
      supertypes.push({
        label: impliedLabel,
        abstract: true,
        description: `Abstract supertype :${impliedLabel}.`,
        color: pickSupertypeColor(supertypes.length),
        sharedProperties: [],
        childLabels: [],
        usedInDemo: true,
      });
    }
  }

  const resolveEndpoint = (ep: unknown): string => {
    if (isPlainObject(ep)) {
      if (typeof ep.label === "string" && ep.label.trim()) {
        return ep.label.trim();
      }
      if (typeof ep.node === "string" && ep.node.trim()) {
        return nodeKeyToIdentifier.get(ep.node.trim()) || "";
      }
      return "";
    }
    if (typeof ep === "string" && ep.trim()) {
      const trimmed = ep.trim();
      return nodeKeyToIdentifier.get(trimmed) || trimmed;
    }
    return "";
  };

  const relTypes: DerivedRelType[] = [];
  const relSeen = new Set<string>();

  for (const [relKey, item] of Object.entries(rawRelsMap)) {
    if (!isPlainObject(item)) {
      warnings.push(`Skipped non-object relationship entry "${relKey}".`);
      continue;
    }
    const type = typeof item.type === "string" ? item.type.trim() : "";
    const sourceLabel = resolveEndpoint(item.from);
    const targetLabel = resolveEndpoint(item.to);

    if (!type || !sourceLabel || !targetLabel) {
      warnings.push(
        `Skipped incomplete relationship "${relKey}" (${type || "unnamed"}: ${sourceLabel || "?"} -> ${targetLabel || "?"}).`
      );
      continue;
    }

    const key = `${sourceLabel}::${type}::${targetLabel}`;
    if (relSeen.has(key)) continue;
    relSeen.add(key);

    for (const endpoint of [sourceLabel, targetLabel]) {
      if (!nodeMap.has(endpoint) && !superSet.has(endpoint)) {
        const inferred: DerivedNodeType = {
          label: endpoint,
          count: 0,
          usedInDemo: true,
          parentLabels: [],
          properties: [],
          inheritedProperties: [],
        };
        nodeTypes.push(inferred);
        nodeMap.set(endpoint, inferred);
        warnings.push(`Inferred undeclared node type :${endpoint} referenced by :${type}.`);
      }
    }

    const relProps = parseOgs2PropertyMap(item.properties);
    applyOgs2Constraints(relProps, item.constraints);
    const properties: DerivedRelType["properties"] = relProps.map((p) => ({
      name: p.name,
      cypherType: p.cypherType,
      ...(p.required ? { required: true } : {}),
      ...(p.isKey ? { isKey: true } : {}),
      ...(p.description ? { description: p.description } : {}),
      ...(p.oneOf && p.oneOf.length > 0 ? { oneOf: p.oneOf } : {}),
      ...(p.dimension !== undefined ? { dimension: p.dimension } : {}),
    }));

    const relDesc =
      typeof item.description === "string" && item.description.trim()
        ? item.description.trim()
        : undefined;
    const cardinality = parseCardinality(item.cardinality);

    relTypes.push({
      type,
      sourceLabel,
      targetLabel,
      count: 0,
      usedInDemo: true,
      ...(relDesc ? { description: relDesc } : {}),
      properties,
      ...(cardinality ? { cardinality } : {}),
    });
  }

  if (nodeTypes.length === 0 && relTypes.length === 0) {
    return {
      ok: false,
      format: "json",
      error: "Ontology JSON contains no valid `nodes` or `relationships`.",
    };
  }

  const schema = finalizeSchema(nodeTypes, relTypes, supertypes, title);
  materializeStrictSubsetNesting(schema);
  return {
    ok: true,
    format: "json",
    schema,
    title,
    description,
    warnings,
  };
}

function parseOntologyJson(raw: string): ParsedOntologyResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid JSON syntax";
    const { line, column } = extractJsonErrorPosition(raw, msg);
    return {
      ok: false,
      format: "json",
      error: `JSON syntax error: ${msg}`,
      line,
      column,
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      format: "json",
      error: "Ontology JSON root must be a JSON object containing `nodeTypes` and/or `relationshipTypes`.",
    };
  }

  const root = parsed as Record<string, unknown>;
  const warnings: string[] = [];

  const ontologyMeta =
    root.ontology && typeof root.ontology === "object" && !Array.isArray(root.ontology)
      ? (root.ontology as Record<string, unknown>)
      : null;

  const title =
    (typeof ontologyMeta?.name === "string" && ontologyMeta.name.trim()) ||
    (typeof root.name === "string" && root.name.trim()) ||
    (typeof root.title === "string" && root.title.trim()) ||
    "Custom Ontology";

  const description =
    (typeof ontologyMeta?.description === "string" && ontologyMeta.description.trim()) ||
    (typeof root.description === "string" && root.description.trim()) ||
    undefined;

  const rawSupertypes = Array.isArray(root.labelHierarchy)
    ? root.labelHierarchy
    : Array.isArray(root.supertypes)
      ? root.supertypes
      : [];

  const supertypes: LabelSupertype[] = [];
  const superSet = new Set<string>();
  rawSupertypes.forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    if (!label || superSet.has(label)) return;
    superSet.add(label);
    const sharedPropsRaw = Array.isArray(obj.sharedProperties)
      ? obj.sharedProperties
      : Array.isArray(obj.properties)
        ? obj.properties
        : [];
    const sharedProperties = sharedPropsRaw
      .map(normalizeProperty)
      .filter((p): p is { name: string; cypherType: string; required: boolean } => Boolean(p));

    const childLabels = Array.isArray(obj.subTypes)
      ? asStringArray(obj.subTypes)
      : asStringArray(obj.childLabels);

    supertypes.push({
      label,
      abstract: obj.abstract !== false,
      description:
        typeof obj.description === "string" && obj.description.trim()
          ? obj.description.trim()
          : `Abstract supertype :${label}.`,
      color:
        typeof obj.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(obj.color.trim())
          ? obj.color.trim()
          : pickSupertypeColor(idx),
      sharedProperties,
      childLabels,
      usedInDemo: true,
    });
  });

  const rawNodes = Array.isArray(root.nodeTypes)
    ? root.nodeTypes
    : Array.isArray(root.nodes)
      ? root.nodes
      : null;

  const rawRels = Array.isArray(root.relationshipTypes)
    ? root.relationshipTypes
    : Array.isArray(root.relationships)
      ? root.relationships
      : Array.isArray(root.relTypes)
        ? root.relTypes
        : null;

  if (!rawNodes && !rawRels) {
    if (isPlainObject(root.nodes) || isPlainObject(root.relationships)) {
      return parseOgs2Json(root, title, description, warnings);
    }
    return {
      ok: false,
      format: "json",
      error:
        "Expected `nodeTypes`/`relationshipTypes` (arrays) or OGS 2.0 `nodes`/`relationships` (objects) in the ontology JSON.",
    };
  }

  const nodeTypes: DerivedNodeType[] = [];
  const nodeMap = new Map<string, DerivedNodeType>();

  for (const item of rawNodes || []) {
    if (!item || typeof item !== "object") {
      warnings.push("Skipped a non-object entry in `nodeTypes`.");
      continue;
    }
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    if (!label) {
      warnings.push("Skipped a `nodeTypes` entry missing a `label`.");
      continue;
    }
    if (nodeMap.has(label)) {
      warnings.push(`Duplicate node type :${label} ignored.`);
      continue;
    }

    const parentLabels = Array.isArray(obj.subClassOf)
      ? asStringArray(obj.subClassOf)
      : obj.subClassOf
        ? asStringArray(obj.subClassOf)
        : asStringArray(obj.parentLabels);

    const propsRaw = Array.isArray(obj.properties) ? obj.properties : [];
    const properties = propsRaw
      .map(normalizeProperty)
      .filter(
        (p): p is { name: string; cypherType: string; required: boolean; isKey?: boolean } =>
          Boolean(p)
      );

    const identifyingProp =
      typeof obj.identifyingProperty === "string" ? obj.identifyingProperty.trim() : "";
    if (identifyingProp) {
      const targetProp = properties.find((p) => p.name === identifyingProp);
      if (targetProp && targetProp.isKey === undefined) {
        targetProp.isKey = true;
      }
    }

    const inheritedRaw = Array.isArray(obj.inheritedProperties) ? obj.inheritedProperties : [];
    const inheritedProperties: DerivedNodeType["inheritedProperties"] = [];
    for (const ip of inheritedRaw) {
      if (!ip || typeof ip !== "object") continue;
      const ipObj = ip as Record<string, unknown>;
      const base = normalizeProperty(ipObj);
      if (!base) continue;
      const fromLabel =
        (typeof ipObj.inheritedFrom === "string" && ipObj.inheritedFrom.trim()) ||
        (typeof ipObj.fromLabel === "string" && ipObj.fromLabel.trim()) ||
        parentLabels[0] ||
        "Supertype";
      inheritedProperties.push({ ...base, fromLabel });
    }

    const optionalLabels = Array.from(
      new Set(asStringArray(obj.optionalLabels).filter((l) => l !== label))
    );
    const nodeDesc =
      typeof obj.description === "string" && obj.description.trim()
        ? obj.description.trim()
        : undefined;

    const count =
      typeof obj.count === "number" && Number.isFinite(obj.count) && obj.count >= 0
        ? obj.count
        : 0;

    const nt: DerivedNodeType = {
      label,
      count,
      usedInDemo: true,
      ...(nodeDesc ? { description: nodeDesc } : {}),
      parentLabels,
      ...(optionalLabels.length > 0 ? { optionalLabels } : {}),
      properties,
      inheritedProperties,
    };
    nodeTypes.push(nt);
    nodeMap.set(label, nt);
  }

  const relTypes: DerivedRelType[] = [];
  const relSeen = new Set<string>();

  for (const item of rawRels || []) {
    if (!item || typeof item !== "object") {
      warnings.push("Skipped a non-object entry in `relationshipTypes`.");
      continue;
    }
    const obj = item as Record<string, unknown>;
    const type = typeof obj.type === "string" ? obj.type.trim() : "";
    const sourceLabel =
      (typeof obj.sourceNodeType === "string" && obj.sourceNodeType.trim()) ||
      (typeof obj.sourceLabel === "string" && obj.sourceLabel.trim()) ||
      (typeof obj.source === "string" && obj.source.trim()) ||
      "";
    const targetLabel =
      (typeof obj.targetNodeType === "string" && obj.targetNodeType.trim()) ||
      (typeof obj.targetLabel === "string" && obj.targetLabel.trim()) ||
      (typeof obj.target === "string" && obj.target.trim()) ||
      "";

    if (!type || !sourceLabel || !targetLabel) {
      warnings.push(
        `Skipped incomplete relationship entry (${type || "unnamed"}: ${sourceLabel || "?"} -> ${targetLabel || "?"}).`
      );
      continue;
    }

    const key = `${sourceLabel}::${type}::${targetLabel}`;
    if (relSeen.has(key)) continue;
    relSeen.add(key);

    // Ensure referenced endpoints exist as either a known supertype or nodeType
    for (const endpoint of [sourceLabel, targetLabel]) {
      if (!nodeMap.has(endpoint) && !superSet.has(endpoint)) {
        const inferred: DerivedNodeType = {
          label: endpoint,
          count: 0,
          usedInDemo: true,
          parentLabels: [],
          properties: [],
          inheritedProperties: [],
        };
        nodeTypes.push(inferred);
        nodeMap.set(endpoint, inferred);
        warnings.push(`Inferred undeclared node type :${endpoint} referenced by :${type}.`);
      }
    }

    const propsRaw = Array.isArray(obj.properties) ? obj.properties : [];
    const properties: DerivedRelType["properties"] = propsRaw
      .map(normalizeProperty)
      .filter((p): p is NormalizedProperty => Boolean(p))
      .map((p) => ({
        name: p.name,
        cypherType: p.cypherType,
        ...(p.required ? { required: true } : {}),
        ...(p.isKey ? { isKey: true } : {}),
        ...(p.description ? { description: p.description } : {}),
        ...(p.oneOf && p.oneOf.length > 0 ? { oneOf: p.oneOf } : {}),
        ...(p.dimension !== undefined ? { dimension: p.dimension } : {}),
      }));

    const relDesc =
      typeof obj.description === "string" && obj.description.trim()
        ? obj.description.trim()
        : undefined;
    const declaredOnSupertype = Boolean(obj.declaredOnSupertype);
    const rawDeclaredOn =
      obj.declaredOn === "source" || obj.declaredOn === "target" || obj.declaredOn === "both"
        ? (obj.declaredOn as SupertypeRelDeclaration)
        : undefined;
    const rawSrcSubtypes = asStringArray(obj.appliesToSourceSubtypes);
    const rawTgtSubtypes = asStringArray(obj.appliesToTargetSubtypes);
    // Backward-compatible import for legacy `appliesToSubtypes`
    const legacySubtypes = asStringArray(obj.appliesToSubtypes);
    const hasExplicitSplit =
      Array.isArray(obj.appliesToSourceSubtypes) || Array.isArray(obj.appliesToTargetSubtypes);
    const appliesToSourceSubtypes = hasExplicitSplit
      ? rawSrcSubtypes
      : legacySubtypes.length > 0 && (superSet.has(sourceLabel) || !superSet.has(targetLabel))
        ? legacySubtypes
        : [];
    const appliesToTargetSubtypes = hasExplicitSplit
      ? rawTgtSubtypes
      : legacySubtypes.length > 0 && superSet.has(targetLabel)
        ? legacySubtypes
        : [];
    const cardinality = parseCardinality(obj.cardinality);

    relTypes.push({
      type,
      sourceLabel,
      targetLabel,
      count: typeof obj.count === "number" && Number.isFinite(obj.count) ? obj.count : 0,
      usedInDemo: true,
      ...(relDesc ? { description: relDesc } : {}),
      properties,
      ...(declaredOnSupertype ? { declaredOnSupertype: true } : {}),
      ...(rawDeclaredOn ? { declaredOn: rawDeclaredOn } : {}),
      ...(declaredOnSupertype || appliesToSourceSubtypes.length > 0
        ? { appliesToSourceSubtypes }
        : {}),
      ...(declaredOnSupertype || appliesToTargetSubtypes.length > 0
        ? { appliesToTargetSubtypes }
        : {}),
      ...(cardinality ? { cardinality } : {}),
    });
  }

  const hadRawEntries = (rawNodes?.length ?? 0) > 0 || (rawRels?.length ?? 0) > 0;
  if (hadRawEntries && nodeTypes.length === 0 && relTypes.length === 0 && supertypes.length === 0) {
    return {
      ok: false,
      format: "json",
      error: "Ontology JSON contains no valid `nodeTypes` or `relationshipTypes`.",
    };
  }

  const rawExplicitParents = new Map<string, Set<string>>(
    nodeTypes.map((nt) => [nt.label, new Set(nt.parentLabels)])
  );
  const schema = finalizeSchema(nodeTypes, relTypes, supertypes, title);
  for (const entry of detectRedundantInheritance(schema)) {
    if (rawExplicitParents.get(entry.nodeLabel)?.has(entry.redundantParent)) {
      warnings.push(
        `Redundant transitive inheritance: :${entry.nodeLabel} declares subClassOf :${entry.redundantParent} which is already inherited via ${entry.viaParents
          .map((v) => `:${v}`)
          .join(", ")}.`
      );
    }
  }
  return {
    ok: true,
    format: "json",
    schema,
    title,
    description,
    warnings,
  };
}

/**
 * Strip Cypher comments while preserving line structure.
 * Also extracts optional `// :Super (abstract) <- :Child1, :Child2` metadata lines.
 */
function stripCypherComments(raw: string): {
  cleaned: string;
  titleHint: string | null;
  superHints: Map<string, string[]>;
  superAbstractHints: Map<string, boolean>;
  cardinalityHints: Map<string, RelCardinality>;
} {
  let titleHint: string | null = null;
  const superHints = new Map<string, string[]>();
  const superAbstractHints = new Map<string, boolean>();
  const cardinalityHints = new Map<string, RelCardinality>();

  const lines = raw.split(/\r?\n/);
  let pendingCardinality: RelCardinality | undefined;
  for (const line of lines) {
    const titleMatch = line.match(/^\s*\/\/\s*Neo4j Cypher Graph Type\s*[—–-]\s*(.+)$/i);
    if (titleMatch && !titleHint) {
      titleHint = titleMatch[1].trim();
    }
    const superMatch = line.match(
      /^\s*\/\/\s*:([A-Za-z_][A-Za-z0-9_]*)\s*\((abstract|concrete)\)\s*<-\s*(.+)$/i
    );
    if (superMatch) {
      const stLabel = superMatch[1].trim();
      const isAbstract = superMatch[2].toLowerCase() !== "concrete";
      superAbstractHints.set(stLabel, isAbstract);
      const rawChildren = superMatch[3].trim();
      if (/^\(none\)$/i.test(rawChildren)) {
        superHints.set(stLabel, []);
      } else {
        const children = rawChildren
          .split(",")
          .map((c) => c.trim().replace(/^:/, "").replace(/`/g, ""))
          .filter(Boolean);
        superHints.set(stLabel, children);
      }
    }
    const cardMatch = line.match(/^\s*\/\/\s*Cardinality:\s*([0-9NM]+:[0-9NM]+)\s*$/i);
    if (cardMatch) {
      pendingCardinality = parseCardinality(cardMatch[1]);
      continue;
    }
    if (pendingCardinality && !/^\s*\/\//.test(line) && line.trim()) {
      const relLineMatch = line.match(
        /\(\s*(?:[^:)]*)?:\s*([^)=>{}]+?)\s*\)\s*(<-|-)\[\s*(?:[^:\]]*)?:\s*(`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)[\s\S]*?\](->|-)\s*\(\s*(?:[^:)]*)?:\s*([^)=>{}]+?)\s*\)/
      );
      if (relLineMatch) {
        const leftLabels = parseLabelExpression(relLineMatch[1]);
        const rightLabels = parseLabelExpression(relLineMatch[5]);
        const relType = cleanIdentifier(relLineMatch[3]);
        const isReversed = relLineMatch[2] === "<-" && relLineMatch[4] === "-";
        const src = isReversed ? rightLabels[0] : leftLabels[0];
        const tgt = isReversed ? leftLabels[0] : rightLabels[0];
        if (src && tgt && relType) {
          cardinalityHints.set(`${src}::${relType}::${tgt}`, pendingCardinality);
        }
      }
      pendingCardinality = undefined;
    }
  }

  // Remove /* ... */ and // ... comments outside quotes/backticks
  let out = "";
  let i = 0;
  let quote: string | null = null;
  while (i < raw.length) {
    const ch = raw[i];
    const next = raw[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && quote !== "`" && i + 1 < raw.length) {
        out += raw[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < raw.length && raw[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) {
        if (raw[i] === "\n") out += "\n";
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }

  return { cleaned: out, titleHint, superHints, superAbstractHints, cardinalityHints };
}

/**
 * Split a Cypher Graph Type body into top-level comma/semicolon-separated entries,
 * respecting nested (), {}, [], backticks, and strings.
 */
function splitTopLevelEntries(body: string): string[] {
  const entries: string[] = [];
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let quote: string | null = null;
  let start = 0;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      if (ch === "\\" && quote !== "`") {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(") depthParen += 1;
    else if (ch === ")") depthParen = Math.max(0, depthParen - 1);
    else if (ch === "{") depthBrace += 1;
    else if (ch === "}") depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === "[") depthBracket += 1;
    else if (ch === "]") depthBracket = Math.max(0, depthBracket - 1);
    else if (
      (ch === "," || ch === ";") &&
      depthParen === 0 &&
      depthBrace === 0 &&
      depthBracket === 0
    ) {
      const slice = body.slice(start, i).trim();
      if (slice) entries.push(slice);
      start = i + 1;
    }
  }
  const tail = body.slice(start).trim();
  if (tail) entries.push(tail);
  return entries;
}

function cleanIdentifier(token: string): string {
  return token.trim().replace(/^`/, "").replace(/`$/, "").trim();
}

export function parseLabelExpression(expr: string): string[] {
  const trimmed = expr.trim().replace(/^:/, "").trim();
  if (!trimmed) return [];
  return trimmed
    .split(/[&:|]/)
    .map(cleanIdentifier)
    .filter(Boolean);
}

function parseCypherPropsBlock(
  propsBody: string
): Array<{ name: string; cypherType: string; required: boolean }> {
  const props: Array<{ name: string; cypherType: string; required: boolean }> = [];
  if (!propsBody.trim()) return props;

  // Split by top-level commas (respecting LIST<...> or nested generics)
  const items: string[] = [];
  let angle = 0;
  let paren = 0;
  let start = 0;
  for (let i = 0; i < propsBody.length; i++) {
    const ch = propsBody[i];
    if (ch === "<") angle += 1;
    else if (ch === ">") angle = Math.max(0, angle - 1);
    else if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "," && angle === 0 && paren === 0) {
      const part = propsBody.slice(start, i).trim();
      if (part) items.push(part);
      start = i + 1;
    }
  }
  const tail = propsBody.slice(start).trim();
  if (tail) items.push(tail);

  for (const item of items) {
    // Support `prop :: TYPE [NOT NULL]` or `prop: TYPE [NOT NULL]`
    const m = item.match(/^(`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)\s*(?:::|:)\s*(.+)$/);
    if (!m) continue;
    const name = cleanIdentifier(m[1]);
    let typeRaw = m[2].trim();
    const required = /\bNOT\s+NULL\b/i.test(typeRaw);
    typeRaw = typeRaw.replace(/\bNOT\s+NULL\b/gi, "").trim();
    // Collapse extra whitespace
    const cypherType = typeRaw.replace(/\s+/g, " ") || "STRING";
    props.push({ name, cypherType, required });
  }
  return props;
}

function parseCypherGraphType(raw: string): ParsedOntologyResult {
  const { cleaned, titleHint, superHints, superAbstractHints, cardinalityHints } =
    stripCypherComments(raw);
  const trimmed = cleaned.trim();
  if (!trimmed) {
    return {
      ok: false,
      format: "cypher",
      error: "Input is empty. Paste an Ontology JSON document or a Cypher Graph Type definition.",
    };
  }

  let title = titleHint || "Cypher Graph Type";
  let body = trimmed;

  // Match CREATE [OR REPLACE] GRAPH TYPE [IF NOT EXISTS] [name] [AS] { ... }
  // or ALTER CURRENT GRAPH TYPE [SET|ADD] { ... }
  const createHeader = trimmed.match(
    /^(?:CREATE\s+(?:OR\s+REPLACE\s+)?GRAPH\s+TYPE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)\s+)?(?:AS\s+)?|ALTER\s+CURRENT\s+GRAPH\s+TYPE\s+(?:SET|ADD)\s*)\{([\s\S]*)\}\s*;?\s*$/i
  );
  if (createHeader) {
    if (createHeader[1] && !titleHint) {
      title = cleanIdentifier(createHeader[1]);
    }
    body = createHeader[2];
  } else if (/^\{[\s\S]*\}\s*;?\s*$/.test(trimmed)) {
    body = trimmed.replace(/^\{/, "").replace(/\}\s*;?\s*$/, "");
  }

  const entries = splitTopLevelEntries(body);
  if (entries.length === 0 && !createHeader) {
    return {
      ok: false,
      format: "cypher",
      error: "No node or relationship type definitions found inside the Cypher Graph Type.",
    };
  }

  const warnings: string[] = [];
  const nodeMap = new Map<string, DerivedNodeType>();
  const nodeOrder: string[] = [];
  const relTypes: DerivedRelType[] = [];
  const relSeen = new Set<string>();
  const inferredSupers = new Map<string, Set<string>>();

  // Seed supertype hints from comments if provided
  for (const [st, children] of superHints.entries()) {
    inferredSupers.set(st, new Set(children));
  }

  const ensureNode = (label: string): DerivedNodeType => {
    let existing = nodeMap.get(label);
    if (!existing) {
      existing = {
        label,
        count: 0,
        usedInDemo: true,
        parentLabels: [],
        properties: [],
        inheritedProperties: [],
      };
      nodeMap.set(label, existing);
      nodeOrder.push(label);
    }
    return existing;
  };

  for (const entry of entries) {
    // 1. Relationship pattern: (src)-[:REL ...]->(tgt) or (src)<-[:REL ...]-(tgt)
    const relMatch = entry.match(
      /^\(\s*(?:(?:`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)\s*)?:\s*([^)=>{}]+?)\s*(?:(?:=>)?\s*\{[\s\S]*?\})?\s*\)\s*(<-|-)\[\s*(?:(?:`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)\s*)?:\s*(`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)\s*(?:(?:=>)?\s*\{([\s\S]*?)\})?\s*\](->|-)\s*\(\s*(?:(?:`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)\s*)?:\s*([^)=>{}]+?)\s*(?:(?:=>)?\s*\{[\s\S]*?\})?\s*\)(?:[\s\S]*)$/
    );

    if (relMatch) {
      const leftLabels = parseLabelExpression(relMatch[1]);
      const leftArrow = relMatch[2];
      const relType = cleanIdentifier(relMatch[3]);
      const relPropsRaw = relMatch[4] || "";
      const rightArrow = relMatch[5];
      const rightLabels = parseLabelExpression(relMatch[6]);

      const leftPrimary = leftLabels[0];
      const rightPrimary = rightLabels[0];
      if (!leftPrimary || !rightPrimary || !relType) {
        warnings.push(`Skipped malformed relationship pattern: ${entry.slice(0, 60)}`);
        continue;
      }

      const isReversed = leftArrow === "<-" && rightArrow === "-";
      const sourceLabel = isReversed ? rightPrimary : leftPrimary;
      const targetLabel = isReversed ? leftPrimary : rightPrimary;

      const key = `${sourceLabel}::${relType}::${targetLabel}`;
      if (!relSeen.has(key)) {
        relSeen.add(key);
        const props = parseCypherPropsBlock(relPropsRaw).map(({ name, cypherType }) => ({
          name,
          cypherType,
        }));
        const cardinality = cardinalityHints.get(key);
        relTypes.push({
          type: relType,
          sourceLabel,
          targetLabel,
          count: 0,
          usedInDemo: true,
          properties: props,
          ...(cardinality ? { cardinality } : {}),
        });
      }
      continue;
    }

    // 2. Node type pattern: (var?:Label1&Label2 => { props }) [REQUIRE ...]
    const nodeMatch = entry.match(
      /^\(\s*(?:(`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)\s*)?:\s*([^)=>{}]+?)\s*(?:(?:=>)?\s*\{([\s\S]*?)\})?\s*\)([\s\S]*)$/
    );

    if (nodeMatch) {
      const labels = parseLabelExpression(nodeMatch[2]);
      const propsRaw = nodeMatch[3] || "";
      const constraintTail = nodeMatch[4] || "";

      if (labels.length === 0) {
        warnings.push(`Skipped node definition without labels: ${entry.slice(0, 60)}`);
        continue;
      }

      const primary = labels[0];
      const parents = labels.slice(1);
      const nt = ensureNode(primary);

      for (const p of parents) {
        if (!nt.parentLabels.includes(p)) nt.parentLabels.push(p);
        const set = inferredSupers.get(p) || new Set<string>();
        set.add(primary);
        inferredSupers.set(p, set);
      }

      const parsedProps = parseCypherPropsBlock(propsRaw);
      const existingPropNames = new Set(nt.properties.map((p) => p.name));
      for (const prop of parsedProps) {
        if (!existingPropNames.has(prop.name)) {
          existingPropNames.add(prop.name);
          nt.properties.push(prop);
        }
      }

      // Mark key / unique properties from REQUIRE (v.prop[, v.prop2]) IS KEY / IS UNIQUE / IS NOT NULL
      for (const reqMatch of constraintTail.matchAll(
        /REQUIRE\s*\(([^)]+)\)\s+IS\s+(KEY|UNIQUE|NOT\s+NULL)/gi
      )) {
        const inner = reqMatch[1];
        const kind = reqMatch[2].toUpperCase();
        for (const propRef of inner.split(",")) {
          const pm = propRef.trim().match(/^[A-Za-z_][A-Za-z0-9_]*\.(`[^`]+`|[A-Za-z_][A-Za-z0-9_]*)$/);
          if (!pm) continue;
          const keyProp = cleanIdentifier(pm[1]);
          const found = nt.properties.find((p) => p.name === keyProp);
          if (found) {
            found.required = true;
            if (kind === "KEY") found.isKey = true;
          }
        }
      }
      continue;
    }

    warnings.push(`Unrecognized Cypher Graph Type clause: ${entry.slice(0, 72)}`);
  }

  // Build supertypes from multi-label expressions (and comment hints)
  const supertypes: LabelSupertype[] = [];
  const superNames = new Set<string>();
  let colorIdx = 0;
  for (const [stLabel, childSet] of inferredSupers.entries()) {
    if (childSet.size === 0 && !superHints.has(stLabel)) continue;
    superNames.add(stLabel);
    const concreteNode = nodeMap.get(stLabel);
    const isAbstract = concreteNode ? false : (superAbstractHints.get(stLabel) ?? true);
    supertypes.push({
      label: stLabel,
      abstract: isAbstract,
      description: isAbstract
        ? `Abstract supertype :${stLabel} inferred from multi-label definitions.`
        : `Concrete supertype :${stLabel}.`,
      color: pickSupertypeColor(colorIdx++),
      sharedProperties: concreteNode
        ? concreteNode.properties.map((p) => ({
            name: p.name,
            cypherType: p.cypherType,
            required: p.required,
          }))
        : [],
      childLabels: Array.from(childSet),
      usedInDemo: true,
    });
  }

  // Ensure any relationship endpoint that isn't a supertype exists as a concrete node type
  for (const rt of relTypes) {
    for (const ep of [rt.sourceLabel, rt.targetLabel]) {
      if (!nodeMap.has(ep) && !superNames.has(ep)) {
        ensureNode(ep);
      }
    }
  }

  const nodeTypes = nodeOrder
    .map((lbl) => nodeMap.get(lbl))
    .filter((n): n is DerivedNodeType => Boolean(n));

  if (
    nodeTypes.length === 0 &&
    relTypes.length === 0 &&
    supertypes.length === 0 &&
    (!createHeader || entries.length > 0)
  ) {
    return {
      ok: false,
      format: "cypher",
      error:
        "Could not parse any node or relationship types. Expected Cypher Graph Type syntax such as `(n:Person => { id :: STRING NOT NULL })` or `(:Person)-[:KNOWS]->(:Person)`.",
    };
  }

  const schema = finalizeSchema(nodeTypes, relTypes, supertypes, title);
  return {
    ok: true,
    format: "cypher",
    schema,
    title,
    warnings,
  };
}

/**
 * Parse either Ontology Graph Spec JSON or Neo4j Cypher 25 Graph Type DDL
 * into the shared `ExtractedGraphSchema` structure used by `GraphModelStage`.
 */
export function parseOntologyInput(raw: string): ParsedOntologyResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      format: "unknown",
      error: "Editor is empty. Paste Ontology JSON or Cypher Graph Type DDL, or load an example.",
    };
  }

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    // Distinguish bare `{ (:A)-[:R]->(:B) }` Cypher block from JSON object
    const looksLikeCypherBlock =
      trimmed.startsWith("{") && /^\{\s*(?:\/\/|\/\*|\()/.test(trimmed);
    if (!looksLikeCypherBlock) {
      return parseOntologyJson(raw);
    }
  }

  return parseCypherGraphType(raw);
}

/** Pretty-print Ontology JSON with 2-space indentation. */
export function formatOntologyJson(
  raw: string
): { ok: true; formatted: string } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw);
    return { ok: true, formatted: JSON.stringify(parsed, null, 2) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid JSON",
    };
  }
}
