import { SHARED_LABEL_PALETTE } from "./labelColors";
import { parseLabelExpression } from "./ontologyParser";
import type {
  DerivedNodeType,
  DerivedRelType,
  ExtractedGraphSchema,
  LabelSupertype,
  RelCardinality,
} from "./schemaArtifacts";

export const CYPHER_PROPERTY_TYPES = [
  "STRING",
  "INTEGER",
  "FLOAT",
  "BOOLEAN",
  "DATE",
  "DATETIME",
  "ZONED DATETIME",
  "LIST<STRING>",
  "LIST<INTEGER>",
  "LIST<FLOAT>",
] as const;

export const REL_CARDINALITIES: RelCardinality[] = ["1:1", "1:N", "N:1", "N:M"];

const SUPERTYPE_COLORS = [
  "#5dd8ff",
  "#ffd36b",
  "#4fe39a",
  "#ff4d5e",
  "#b9a6ff",
  "#ffa24d",
  ...SHARED_LABEL_PALETTE,
];

export function makeEditorRelKey(
  r: Pick<DerivedRelType, "sourceLabel" | "type" | "targetLabel">
): string {
  return `${r.sourceLabel}::${r.type}::${r.targetLabel}`;
}

function pickNextSuperColor(existing: LabelSupertype[]): string {
  const used = new Set(existing.map((s) => s.color.toLowerCase()));
  for (const c of SUPERTYPE_COLORS) {
    if (!used.has(c.toLowerCase())) return c;
  }
  return SUPERTYPE_COLORS[existing.length % SUPERTYPE_COLORS.length];
}

function sanitizeIdentifier(raw: string): string {
  return raw.trim().replace(/^:/, "").replace(/`/g, "").trim();
}

function uniqueLabel(base: string, existing: ReadonlySet<string>): string {
  if (!existing.has(base)) return base;
  let i = 2;
  while (existing.has(`${base}${i}`)) i += 1;
  return `${base}${i}`;
}

function uniqueRelType(
  base: string,
  sourceLabel: string,
  targetLabel: string,
  existingKeys: ReadonlySet<string>
): string {
  if (!existingKeys.has(`${sourceLabel}::${base}::${targetLabel}`)) return base;
  let i = 2;
  while (existingKeys.has(`${sourceLabel}::${base}_${i}::${targetLabel}`)) i += 1;
  return `${base}_${i}`;
}

function buildEditorSummary(
  nodeTypes: DerivedNodeType[],
  relTypes: DerivedRelType[],
  supertypes: LabelSupertype[],
  title?: string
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
  const prefix = title ? `${title}: ` : "";
  return `${prefix}${nodeTypes.length} node types (${lblPreview}${extraLbl})${hierarchyNote} and ${relTypes.length} relationships (${relPreview || "none"}).`;
}

/**
 * Normalize an `ExtractedGraphSchema` so nodeTypes.parentLabels, supertypes.childLabels,
 * inheritedProperties, and supertype-declared relationships stay 100% consistent.
 */
export function normalizeEditorSchema(
  schema: ExtractedGraphSchema,
  title?: string
): ExtractedGraphSchema {
  const nodeTypes: DerivedNodeType[] = schema.nodeTypes.map((nt) => ({
    ...nt,
    parentLabels: Array.from(new Set(nt.parentLabels.filter((p) => p && p !== nt.label))),
    ...(nt.optionalLabels && nt.optionalLabels.length > 0
      ? { optionalLabels: Array.from(new Set(nt.optionalLabels.filter((l) => l && l !== nt.label))) }
      : {}),
    properties: nt.properties.map((p) => ({
      ...p,
      required: Boolean(p.required || p.isKey),
    })),
    inheritedProperties: [],
  }));

  const nodeLabelSet = new Set(nodeTypes.map((n) => n.label));

  const supertypes: LabelSupertype[] = schema.supertypes.map((st) => ({
    ...st,
    sharedProperties: st.sharedProperties.map((p) => ({ ...p })),
    childLabels: [],
  }));

  const superMap = new Map(supertypes.map((s) => [s.label, s]));

  // Ensure every referenced parentLabel exists as a supertype and sync childLabels
  for (const nt of nodeTypes) {
    for (const parent of nt.parentLabels) {
      let st = superMap.get(parent);
      if (!st) {
        st = {
          label: parent,
          abstract: true,
          description: `Abstract supertype :${parent}.`,
          color: pickNextSuperColor(supertypes),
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

  // Recompute inheritedProperties from supertypes' sharedProperties
  for (const nt of nodeTypes) {
    const inherited: DerivedNodeType["inheritedProperties"] = [];
    const seen = new Set<string>();
    for (const parent of nt.parentLabels) {
      const st = superMap.get(parent);
      if (!st) continue;
      for (const sp of st.sharedProperties) {
        const key = `${st.label}:${sp.name}`;
        if (!seen.has(key)) {
          seen.add(key);
          inherited.push({
            name: sp.name,
            cypherType: sp.cypherType,
            required: sp.required,
            fromLabel: st.label,
          });
        }
      }
    }
    nt.inheritedProperties = inherited;
  }

  // Deduplicate relationships & sync supertype annotations
  const relSeen = new Set<string>();
  const relTypes: DerivedRelType[] = [];
  for (const rt of schema.relTypes) {
    if (
      (!nodeLabelSet.has(rt.sourceLabel) && !superMap.has(rt.sourceLabel)) ||
      (!nodeLabelSet.has(rt.targetLabel) && !superMap.has(rt.targetLabel))
    ) {
      continue;
    }
    const key = makeEditorRelKey(rt);
    if (relSeen.has(key)) continue;
    relSeen.add(key);

    const srcSuper = superMap.get(rt.sourceLabel);
    const tgtSuper = superMap.get(rt.targetLabel);
    const isSuperRel = Boolean(srcSuper || tgtSuper);
    const appliesToSubtypes = isSuperRel
      ? Array.from(
          new Set([...(srcSuper?.childLabels || []), ...(tgtSuper?.childLabels || [])])
        )
      : undefined;

    relTypes.push({
      ...rt,
      properties: rt.properties.map((p) => ({ ...p })),
      declaredOnSupertype: isSuperRel ? true : undefined,
      appliesToSubtypes: appliesToSubtypes && appliesToSubtypes.length > 0 ? appliesToSubtypes : undefined,
    });
  }

  return {
    nodeTypes,
    relTypes,
    supertypes,
    summaryText: buildEditorSummary(nodeTypes, relTypes, supertypes, title),
    totalNodeTypes: nodeTypes.length,
    totalRelTypes: relTypes.length,
    totalSupertypes: supertypes.length,
    usedNodeCount: nodeTypes.filter((n) => n.usedInDemo).length,
    scope: schema.scope,
  };
}

/** Add a concrete node type. Supports multi-label `&` or `:` syntax (e.g. `Plant&Actor`). */
export function addNodeType(
  schema: ExtractedGraphSchema,
  rawLabel?: string,
  extraParents: string[] = [],
  title?: string
): { schema: ExtractedGraphSchema; createdLabel: string } {
  const existing = new Set([
    ...schema.nodeTypes.map((n) => n.label),
    ...schema.supertypes.map((s) => s.label),
  ]);

  const parsedLabels = rawLabel ? parseLabelExpression(rawLabel) : [];
  const basePrimary = parsedLabels[0] || "Entity";
  const createdLabel = uniqueLabel(basePrimary, existing);
  const parentLabels = Array.from(
    new Set([...parsedLabels.slice(1), ...extraParents].filter((p) => p && p !== createdLabel))
  );

  const nextNode: DerivedNodeType = {
    label: createdLabel,
    count: 0,
    usedInDemo: true,
    parentLabels,
    properties: [
      { name: "id", cypherType: "STRING", required: true, isKey: true },
      { name: "name", cypherType: "STRING", required: false },
    ],
    inheritedProperties: [],
  };

  return {
    schema: normalizeEditorSchema(
      { ...schema, nodeTypes: [...schema.nodeTypes, nextNode] },
      title
    ),
    createdLabel,
  };
}

/**
 * Rename a concrete node type. Supports multi-label `&` / `:` syntax inline
 * (e.g. renaming `Factory` to `Plant&Actor&Asset` renames primary label to `Plant`
 * and sets parentLabels to `["Actor", "Asset"]`).
 */
export function renameNodeType(
  schema: ExtractedGraphSchema,
  oldLabel: string,
  rawNewExpr: string,
  title?: string
): { ok: true; schema: ExtractedGraphSchema; newLabel: string } | { ok: false; error: string } {
  const target = schema.nodeTypes.find((n) => n.label === oldLabel);
  if (!target) return { ok: false, error: `Node type :${oldLabel} not found.` };

  const labels = parseLabelExpression(rawNewExpr);
  const newPrimary = labels[0];
  if (!newPrimary) return { ok: false, error: "Node type label cannot be empty." };

  const hasMultiLabel = labels.length > 1;
  const newParents = hasMultiLabel
    ? Array.from(new Set(labels.slice(1).filter((p) => p !== newPrimary)))
    : target.parentLabels.filter((p) => p !== newPrimary);

  if (
    newPrimary !== oldLabel &&
    (schema.nodeTypes.some((n) => n.label === newPrimary) ||
      schema.supertypes.some((s) => s.label === newPrimary))
  ) {
    return { ok: false, error: `Type :${newPrimary} already exists.` };
  }

  const nextNodes = schema.nodeTypes.map((nt) =>
    nt.label === oldLabel
      ? { ...nt, label: newPrimary, parentLabels: newParents }
      : nt
  );

  const nextRels = schema.relTypes.map((rt) => ({
    ...rt,
    sourceLabel: rt.sourceLabel === oldLabel ? newPrimary : rt.sourceLabel,
    targetLabel: rt.targetLabel === oldLabel ? newPrimary : rt.targetLabel,
  }));

  return {
    ok: true,
    schema: normalizeEditorSchema({ ...schema, nodeTypes: nextNodes, relTypes: nextRels }, title),
    newLabel: newPrimary,
  };
}

/** Delete a node type and all relationships attached to it. */
export function deleteNodeType(
  schema: ExtractedGraphSchema,
  label: string,
  title?: string
): ExtractedGraphSchema {
  const nextNodes = schema.nodeTypes.filter((n) => n.label !== label);
  const nextRels = schema.relTypes.filter(
    (r) => r.sourceLabel !== label && r.targetLabel !== label
  );
  return normalizeEditorSchema({ ...schema, nodeTypes: nextNodes, relTypes: nextRels }, title);
}

/** Add a property to a node type. */
export function addNodeProperty(
  schema: ExtractedGraphSchema,
  nodeLabel: string,
  prop: { name: string; cypherType: string; required: boolean; isKey?: boolean },
  title?: string
): ExtractedGraphSchema {
  const nextNodes = schema.nodeTypes.map((nt) => {
    if (nt.label !== nodeLabel) return nt;
    const existingNames = new Set(nt.properties.map((p) => p.name));
    const name = uniqueLabel(sanitizeIdentifier(prop.name) || "prop", existingNames);
    return {
      ...nt,
      properties: [
        ...nt.properties,
        {
          name,
          cypherType: prop.cypherType || "STRING",
          required: Boolean(prop.required || prop.isKey),
          ...(prop.isKey ? { isKey: true } : {}),
        },
      ],
    };
  });
  return normalizeEditorSchema({ ...schema, nodeTypes: nextNodes }, title);
}

/** Update a property on a node type by index. */
export function updateNodeProperty(
  schema: ExtractedGraphSchema,
  nodeLabel: string,
  propIndex: number,
  patch: Partial<{ name: string; cypherType: string; required: boolean; isKey: boolean }>,
  title?: string
): ExtractedGraphSchema {
  const nextNodes = schema.nodeTypes.map((nt) => {
    if (nt.label !== nodeLabel) return nt;
    const nextProps = nt.properties.map((p, idx) => {
      if (idx !== propIndex) return p;
      const nextIsKey = patch.isKey !== undefined ? patch.isKey : p.isKey;
      const nextRequired =
        nextIsKey ? true : patch.required !== undefined ? patch.required : p.required;
      return {
        name: patch.name !== undefined ? sanitizeIdentifier(patch.name) || p.name : p.name,
        cypherType: patch.cypherType !== undefined ? patch.cypherType || "STRING" : p.cypherType,
        required: nextRequired,
        isKey: nextIsKey ? true : false,
      };
    });
    return { ...nt, properties: nextProps };
  });
  return normalizeEditorSchema({ ...schema, nodeTypes: nextNodes }, title);
}

/** Delete a property on a node type by index. */
export function deleteNodeProperty(
  schema: ExtractedGraphSchema,
  nodeLabel: string,
  propIndex: number,
  title?: string
): ExtractedGraphSchema {
  const nextNodes = schema.nodeTypes.map((nt) => {
    if (nt.label !== nodeLabel) return nt;
    return {
      ...nt,
      properties: nt.properties.filter((_, idx) => idx !== propIndex),
    };
  });
  return normalizeEditorSchema({ ...schema, nodeTypes: nextNodes }, title);
}

/** Add a new abstract supertype. */
export function addSupertype(
  schema: ExtractedGraphSchema,
  rawLabel?: string,
  initialChildren: string[] = [],
  title?: string
): { schema: ExtractedGraphSchema; createdLabel: string } {
  const existing = new Set([
    ...schema.nodeTypes.map((n) => n.label),
    ...schema.supertypes.map((s) => s.label),
  ]);
  const base = sanitizeIdentifier(rawLabel || "") || "Supertype";
  const createdLabel = uniqueLabel(base, existing);
  const newSuper: LabelSupertype = {
    label: createdLabel,
    abstract: true,
    description: `Abstract supertype :${createdLabel}.`,
    color: pickNextSuperColor(schema.supertypes),
    sharedProperties: [],
    childLabels: [],
    usedInDemo: true,
  };

  const childSet = new Set(initialChildren);
  const nextNodes = schema.nodeTypes.map((nt) =>
    childSet.has(nt.label) && !nt.parentLabels.includes(createdLabel)
      ? { ...nt, parentLabels: [...nt.parentLabels, createdLabel] }
      : nt
  );

  return {
    schema: normalizeEditorSchema(
      { ...schema, nodeTypes: nextNodes, supertypes: [...schema.supertypes, newSuper] },
      title
    ),
    createdLabel,
  };
}

/** Rename an abstract supertype and update all children & relationships referencing it. */
export function renameSupertype(
  schema: ExtractedGraphSchema,
  oldLabel: string,
  rawNewLabel: string,
  title?: string
): { ok: true; schema: ExtractedGraphSchema; newLabel: string } | { ok: false; error: string } {
  const newLabel = sanitizeIdentifier(rawNewLabel);
  if (!newLabel) return { ok: false, error: "Supertype label cannot be empty." };
  if (newLabel === oldLabel) {
    return { ok: true, schema, newLabel };
  }
  if (
    schema.supertypes.some((s) => s.label === newLabel) ||
    schema.nodeTypes.some((n) => n.label === newLabel)
  ) {
    return { ok: false, error: `Type :${newLabel} already exists.` };
  }

  const nextSupers = schema.supertypes.map((s) =>
    s.label === oldLabel ? { ...s, label: newLabel } : s
  );
  const nextNodes = schema.nodeTypes.map((nt) => ({
    ...nt,
    parentLabels: nt.parentLabels.map((p) => (p === oldLabel ? newLabel : p)),
  }));
  const nextRels = schema.relTypes.map((rt) => ({
    ...rt,
    sourceLabel: rt.sourceLabel === oldLabel ? newLabel : rt.sourceLabel,
    targetLabel: rt.targetLabel === oldLabel ? newLabel : rt.targetLabel,
  }));

  return {
    ok: true,
    schema: normalizeEditorSchema(
      { ...schema, supertypes: nextSupers, nodeTypes: nextNodes, relTypes: nextRels },
      title
    ),
    newLabel,
  };
}

/** Update a supertype's description. */
export function updateSupertypeDescription(
  schema: ExtractedGraphSchema,
  superLabel: string,
  description: string,
  title?: string
): ExtractedGraphSchema {
  const nextSupers = schema.supertypes.map((s) =>
    s.label === superLabel ? { ...s, description } : s
  );
  return normalizeEditorSchema({ ...schema, supertypes: nextSupers }, title);
}

/** Delete an abstract supertype and detach it from child nodes & supertype-declared relationships. */
export function deleteSupertype(
  schema: ExtractedGraphSchema,
  superLabel: string,
  title?: string
): ExtractedGraphSchema {
  const nextSupers = schema.supertypes.filter((s) => s.label !== superLabel);
  const nextNodes = schema.nodeTypes.map((nt) => ({
    ...nt,
    parentLabels: nt.parentLabels.filter((p) => p !== superLabel),
  }));
  const nextRels = schema.relTypes.filter(
    (r) => r.sourceLabel !== superLabel && r.targetLabel !== superLabel
  );
  return normalizeEditorSchema(
    { ...schema, supertypes: nextSupers, nodeTypes: nextNodes, relTypes: nextRels },
    title
  );
}

/**
 * Set `childLabel IS_A targetLabel`.
 * - If `targetLabel` is already a supertype: adds `targetLabel` to `childLabel.parentLabels`.
 * - If `targetLabel` is another concrete node type: promotes `targetLabel` to an abstract supertype
 *   (preserving its properties as sharedProperties and its relationships as supertype-declared rules)
 *   and sets `childLabel` as its subtype.
 */
export function setNodeSupertype(
  schema: ExtractedGraphSchema,
  childLabel: string,
  targetLabel: string,
  title?: string
): ExtractedGraphSchema {
  const cleanTarget = sanitizeIdentifier(targetLabel);
  if (!cleanTarget || childLabel === cleanTarget) return schema;
  const childNode = schema.nodeTypes.find((n) => n.label === childLabel);
  if (!childNode) return schema;

  const existingSuper = schema.supertypes.find((s) => s.label === cleanTarget);
  if (existingSuper) {
    if (childNode.parentLabels.includes(cleanTarget)) return schema;
    const nextNodes = schema.nodeTypes.map((nt) =>
      nt.label === childLabel
        ? { ...nt, parentLabels: [...nt.parentLabels, cleanTarget] }
        : nt
    );
    return normalizeEditorSchema({ ...schema, nodeTypes: nextNodes }, title);
  }

  const targetNode = schema.nodeTypes.find((n) => n.label === cleanTarget);
  if (targetNode) {
    // Promote concrete targetNode into an abstract supertype containing childLabel
    const promotedSuper: LabelSupertype = {
      label: targetNode.label,
      abstract: true,
      description: `Abstract supertype :${targetNode.label}.`,
      color: pickNextSuperColor(schema.supertypes),
      sharedProperties: targetNode.properties.map((p) => ({
        name: p.name,
        cypherType: p.cypherType,
        required: p.required,
      })),
      childLabels: [childLabel],
      usedInDemo: true,
    };
    const nextNodes = schema.nodeTypes
      .filter((nt) => nt.label !== targetNode.label)
      .map((nt) =>
        nt.label === childLabel
          ? {
              ...nt,
              parentLabels: Array.from(new Set([...nt.parentLabels, targetNode.label])),
            }
          : nt
      );
    return normalizeEditorSchema(
      {
        ...schema,
        nodeTypes: nextNodes,
        supertypes: [...schema.supertypes, promotedSuper],
      },
      title
    );
  }

  // Brand-new supertype name
  const nextNodes = schema.nodeTypes.map((nt) =>
    nt.label === childLabel
      ? { ...nt, parentLabels: [...nt.parentLabels, cleanTarget] }
      : nt
  );
  return normalizeEditorSchema({ ...schema, nodeTypes: nextNodes }, title);
}

/** Toggle membership of `childLabel` inside `superLabel`. */
export function toggleNodeSupertype(
  schema: ExtractedGraphSchema,
  childLabel: string,
  superLabel: string,
  enabled: boolean,
  title?: string
): ExtractedGraphSchema {
  if (enabled) {
    return setNodeSupertype(schema, childLabel, superLabel, title);
  }
  const nextNodes = schema.nodeTypes.map((nt) =>
    nt.label === childLabel
      ? { ...nt, parentLabels: nt.parentLabels.filter((p) => p !== superLabel) }
      : nt
  );
  return normalizeEditorSchema({ ...schema, nodeTypes: nextNodes }, title);
}

/** Add a shared property to a supertype. */
export function addSupertypeProperty(
  schema: ExtractedGraphSchema,
  superLabel: string,
  prop: { name: string; cypherType: string; required: boolean },
  title?: string
): ExtractedGraphSchema {
  const nextSupers = schema.supertypes.map((s) => {
    if (s.label !== superLabel) return s;
    const existing = new Set(s.sharedProperties.map((p) => p.name));
    const name = uniqueLabel(sanitizeIdentifier(prop.name) || "sharedProp", existing);
    return {
      ...s,
      sharedProperties: [
        ...s.sharedProperties,
        { name, cypherType: prop.cypherType || "STRING", required: Boolean(prop.required) },
      ],
    };
  });
  return normalizeEditorSchema({ ...schema, supertypes: nextSupers }, title);
}

/** Update a shared property on a supertype by index. */
export function updateSupertypeProperty(
  schema: ExtractedGraphSchema,
  superLabel: string,
  propIndex: number,
  patch: Partial<{ name: string; cypherType: string; required: boolean }>,
  title?: string
): ExtractedGraphSchema {
  const nextSupers = schema.supertypes.map((s) => {
    if (s.label !== superLabel) return s;
    return {
      ...s,
      sharedProperties: s.sharedProperties.map((p, idx) =>
        idx === propIndex
          ? {
              name: patch.name !== undefined ? sanitizeIdentifier(patch.name) || p.name : p.name,
              cypherType:
                patch.cypherType !== undefined ? patch.cypherType || "STRING" : p.cypherType,
              required: patch.required !== undefined ? patch.required : p.required,
            }
          : p
      ),
    };
  });
  return normalizeEditorSchema({ ...schema, supertypes: nextSupers }, title);
}

/** Delete a shared property on a supertype by index. */
export function deleteSupertypeProperty(
  schema: ExtractedGraphSchema,
  superLabel: string,
  propIndex: number,
  title?: string
): ExtractedGraphSchema {
  const nextSupers = schema.supertypes.map((s) => {
    if (s.label !== superLabel) return s;
    return {
      ...s,
      sharedProperties: s.sharedProperties.filter((_, idx) => idx !== propIndex),
    };
  });
  return normalizeEditorSchema({ ...schema, supertypes: nextSupers }, title);
}

/** Add a directed relationship between two node types (or supertypes), including self-loops. */
export function addRelationship(
  schema: ExtractedGraphSchema,
  sourceLabel: string,
  targetLabel: string,
  rawType = "RELATES_TO",
  options?: { cardinality?: RelCardinality; properties?: Array<{ name: string; cypherType: string }> },
  title?: string
): { schema: ExtractedGraphSchema; createdKey: string } {
  const existingKeys = new Set(schema.relTypes.map(makeEditorRelKey));
  const cleanBase = sanitizeIdentifier(rawType).toUpperCase().replace(/\s+/g, "_") || "RELATES_TO";
  const type = uniqueRelType(cleanBase, sourceLabel, targetLabel, existingKeys);

  const newRel: DerivedRelType = {
    type,
    sourceLabel,
    targetLabel,
    count: 0,
    usedInDemo: true,
    properties: options?.properties ? options.properties.map((p) => ({ ...p })) : [],
    ...(options?.cardinality ? { cardinality: options.cardinality } : {}),
  };

  const nextSchema = normalizeEditorSchema(
    { ...schema, relTypes: [...schema.relTypes, newRel] },
    title
  );
  return {
    schema: nextSchema,
    createdKey: makeEditorRelKey(newRel),
  };
}

/** Rename a relationship type inline. */
export function renameRelationship(
  schema: ExtractedGraphSchema,
  relKey: string,
  rawNewType: string,
  title?: string
): { ok: true; schema: ExtractedGraphSchema; newKey: string } | { ok: false; error: string } {
  const target = schema.relTypes.find((r) => makeEditorRelKey(r) === relKey);
  if (!target) return { ok: false, error: "Relationship not found." };

  const cleanType = sanitizeIdentifier(rawNewType).replace(/\s+/g, "_");
  if (!cleanType) return { ok: false, error: "Relationship type cannot be empty." };

  const nextKey = `${target.sourceLabel}::${cleanType}::${target.targetLabel}`;
  if (
    nextKey !== relKey &&
    schema.relTypes.some((r) => makeEditorRelKey(r) === nextKey)
  ) {
    return { ok: false, error: `Relationship :${cleanType} already exists between those types.` };
  }

  const nextRels = schema.relTypes.map((r) =>
    makeEditorRelKey(r) === relKey ? { ...r, type: cleanType } : r
  );
  return {
    ok: true,
    schema: normalizeEditorSchema({ ...schema, relTypes: nextRels }, title),
    newKey: nextKey,
  };
}

/** Update relationship endpoints, cardinality, or self-loop flag. */
export function updateRelationship(
  schema: ExtractedGraphSchema,
  relKey: string,
  patch: Partial<{
    type: string;
    sourceLabel: string;
    targetLabel: string;
    cardinality: RelCardinality | undefined;
    isSelfLoop: boolean;
  }>,
  title?: string
): { schema: ExtractedGraphSchema; nextKey: string } {
  const existing = schema.relTypes.find((r) => makeEditorRelKey(r) === relKey);
  if (!existing) return { schema, nextKey: relKey };

  const nextSource = patch.sourceLabel ?? existing.sourceLabel;
  let nextTarget = patch.targetLabel ?? existing.targetLabel;
  if (patch.isSelfLoop === true) {
    nextTarget = nextSource;
  } else if (patch.isSelfLoop === false && nextSource === nextTarget) {
    const other =
      schema.nodeTypes.find((n) => n.label !== nextSource)?.label ||
      schema.supertypes.find((s) => s.label !== nextSource)?.label;
    if (other) nextTarget = other;
  }

  const nextType =
    patch.type !== undefined
      ? sanitizeIdentifier(patch.type).replace(/\s+/g, "_") || existing.type
      : existing.type;

  const nextCardinality =
    "cardinality" in patch ? patch.cardinality : existing.cardinality;

  const updated: DerivedRelType = {
    ...existing,
    type: nextType,
    sourceLabel: nextSource,
    targetLabel: nextTarget,
    cardinality: nextCardinality,
  };

  const nextRels = schema.relTypes.map((r) =>
    makeEditorRelKey(r) === relKey ? updated : r
  );

  return {
    schema: normalizeEditorSchema({ ...schema, relTypes: nextRels }, title),
    nextKey: makeEditorRelKey(updated),
  };
}

/** Delete a relationship by key. */
export function deleteRelationship(
  schema: ExtractedGraphSchema,
  relKey: string,
  title?: string
): ExtractedGraphSchema {
  const nextRels = schema.relTypes.filter((r) => makeEditorRelKey(r) !== relKey);
  return normalizeEditorSchema({ ...schema, relTypes: nextRels }, title);
}

/** Add a property to a relationship. */
export function addRelProperty(
  schema: ExtractedGraphSchema,
  relKey: string,
  prop: { name: string; cypherType: string },
  title?: string
): ExtractedGraphSchema {
  const nextRels = schema.relTypes.map((r) => {
    if (makeEditorRelKey(r) !== relKey) return r;
    const existing = new Set(r.properties.map((p) => p.name));
    const name = uniqueLabel(sanitizeIdentifier(prop.name) || "weight", existing);
    return {
      ...r,
      properties: [...r.properties, { name, cypherType: prop.cypherType || "STRING" }],
    };
  });
  return normalizeEditorSchema({ ...schema, relTypes: nextRels }, title);
}

/** Update a property on a relationship by index. */
export function updateRelProperty(
  schema: ExtractedGraphSchema,
  relKey: string,
  propIndex: number,
  patch: Partial<{ name: string; cypherType: string }>,
  title?: string
): ExtractedGraphSchema {
  const nextRels = schema.relTypes.map((r) => {
    if (makeEditorRelKey(r) !== relKey) return r;
    return {
      ...r,
      properties: r.properties.map((p, idx) =>
        idx === propIndex
          ? {
              name: patch.name !== undefined ? sanitizeIdentifier(patch.name) || p.name : p.name,
              cypherType:
                patch.cypherType !== undefined ? patch.cypherType || "STRING" : p.cypherType,
            }
          : p
      ),
    };
  });
  return normalizeEditorSchema({ ...schema, relTypes: nextRels }, title);
}

/** Delete a property on a relationship by index. */
export function deleteRelProperty(
  schema: ExtractedGraphSchema,
  relKey: string,
  propIndex: number,
  title?: string
): ExtractedGraphSchema {
  const nextRels = schema.relTypes.map((r) => {
    if (makeEditorRelKey(r) !== relKey) return r;
    return {
      ...r,
      properties: r.properties.filter((_, idx) => idx !== propIndex),
    };
  });
  return normalizeEditorSchema({ ...schema, relTypes: nextRels }, title);
}

export interface EditorHistory<T> {
  past: T[];
  present: T;
  future: T[];
}

export function createEditorHistory<T>(initial: T): EditorHistory<T> {
  return { past: [], present: initial, future: [] };
}

export function pushEditorHistory<T>(
  history: EditorHistory<T>,
  next: T,
  maxPast = 60
): EditorHistory<T> {
  const past = [...history.past, history.present];
  if (past.length > maxPast) past.splice(0, past.length - maxPast);
  return { past, present: next, future: [] };
}

export function undoEditorHistory<T>(history: EditorHistory<T>): EditorHistory<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoEditorHistory<T>(history: EditorHistory<T>): EditorHistory<T> {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}

export function isOntologySchemaEmpty(schema: ExtractedGraphSchema): boolean {
  return (
    schema.nodeTypes.length === 0 &&
    schema.supertypes.length === 0 &&
    schema.relTypes.length === 0
  );
}
