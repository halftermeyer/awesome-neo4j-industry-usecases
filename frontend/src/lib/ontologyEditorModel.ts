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

export interface SupertypeHierarchy {
  /** All ancestor supertypes (direct + transitive) for each supertype label. */
  ancestors: Map<string, Set<string>>;
  /** All descendant supertypes (direct + transitive) for each supertype label. */
  descendants: Map<string, Set<string>>;
  /** Direct (Hasse-reduced) parent supertype labels for each supertype label. */
  directParents: Map<string, string[]>;
  /** Direct (Hasse-reduced) child supertype labels for each supertype label. */
  directChildren: Map<string, string[]>;
  /** Primary parent supertype for single-parent Venn tree rendering, or null for roots. */
  primaryParent: Map<string, string | null>;
  /** Direct child supertypes grouped by primaryParent (forms a forest rooted at `roots`). */
  treeChildren: Map<string, string[]>;
  /** Top-level supertypes (no parent supertype). */
  roots: string[];
  /** Nesting depth (0 for roots, 1 for direct child of root, etc.). */
  depth: Map<string, number>;
}

function isSubsetOf(sub: ReadonlySet<string>, sup: ReadonlySet<string>): boolean {
  for (const item of sub) {
    if (!sup.has(item)) return false;
  }
  return true;
}

/**
 * Compute the supertype containment hierarchy from explicit supertype-in-supertype
 * references in `supertypes[].childLabels` (and concrete supertypes' `parentLabels`).
 *
 * Explicit nesting guarantees that unrelated sibling supertypes (e.g. `SuperC` sharing
 * `{Entity1, Entity2}` alongside `SuperB > SuperA`) are never accidentally hijacked into
 * another supertype when a new member (`Entity3`) is added to `SuperA` or `SuperB`.
 * Formats without an explicit hierarchy section (such as OGS 2.0.0 `labels.implied`)
 * materialize strict-subset nesting once at parse time via `materializeStrictSubsetNesting`.
 */
export function computeSupertypeHierarchy(
  schema: Pick<ExtractedGraphSchema, "nodeTypes" | "supertypes">
): SupertypeHierarchy {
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
  // Concrete supertypes (present in both nodeTypes and supertypes) may also carry parentLabels
  for (const nt of schema.nodeTypes) {
    if (!superSet.has(nt.label)) continue;
    for (const p of nt.parentLabels) {
      if (p !== nt.label && superSet.has(p)) {
        explicitParents.get(nt.label)?.add(p);
      }
    }
  }

  // Raw containment edges: child -> parent (explicit declarations validated against concrete members)
  const rawParents = new Map<string, Set<string>>();
  for (const child of superLabels) {
    const parents = new Set<string>();
    const childMembers = concreteMembers.get(child)!;
    const explicitForChild = explicitParents.get(child)!;

    for (const parent of explicitForChild) {
      if (parent === child) continue;
      if (explicitParents.get(parent)?.has(child)) continue;
      const parentMembers = concreteMembers.get(parent)!;
      if (childMembers.size === 0 || isSubsetOf(childMembers, parentMembers)) {
        parents.add(parent);
      }
    }
    rawParents.set(child, parents);
  }

  // Cycle-safe transitive closure -> ancestors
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

  // Break any mutual-reachability cycles deterministically
  for (const a of superLabels) {
    for (const b of Array.from(ancestors.get(a) || [])) {
      if (ancestors.get(b)?.has(a)) {
        ancestors.get(a)!.delete(b);
        ancestors.get(b)!.delete(a);
      }
    }
  }

  const descendants = new Map<string, Set<string>>();
  for (const lbl of superLabels) descendants.set(lbl, new Set());
  for (const [child, ancSet] of ancestors.entries()) {
    for (const anc of ancSet) {
      descendants.get(anc)?.add(child);
    }
  }

  // Transitive reduction (Hasse diagram) -> directParents & directChildren
  const directParents = new Map<string, string[]>();
  const directChildren = new Map<string, string[]>();
  for (const lbl of superLabels) {
    directParents.set(lbl, []);
    directChildren.set(lbl, []);
  }

  for (const child of superLabels) {
    const ancSet = ancestors.get(child)!;
    const direct = superLabels.filter((cand) => {
      if (!ancSet.has(cand)) return false;
      for (const mid of ancSet) {
        if (mid !== cand && ancestors.get(mid)?.has(cand)) return false;
      }
      return true;
    });
    directParents.set(child, direct);
    for (const p of direct) {
      directChildren.get(p)!.push(child);
    }
  }

  // Build single-parent Venn tree (pick first direct parent deterministically)
  const primaryParent = new Map<string, string | null>();
  const treeChildren = new Map<string, string[]>();
  const roots: string[] = [];
  for (const lbl of superLabels) treeChildren.set(lbl, []);

  for (const lbl of superLabels) {
    const dp = directParents.get(lbl)!;
    if (dp.length === 0) {
      primaryParent.set(lbl, null);
      roots.push(lbl);
    } else {
      primaryParent.set(lbl, dp[0]);
      treeChildren.get(dp[0])!.push(lbl);
    }
  }

  const depth = new Map<string, number>();
  const computeDepth = (lbl: string, trail: Set<string>): number => {
    const cached = depth.get(lbl);
    if (cached !== undefined) return cached;
    if (trail.has(lbl)) return 0;
    trail.add(lbl);
    const dp = directParents.get(lbl) || [];
    const d = dp.length === 0 ? 0 : 1 + Math.max(...dp.map((p) => computeDepth(p, trail)));
    trail.delete(lbl);
    depth.set(lbl, d);
    return d;
  };
  for (const lbl of superLabels) computeDepth(lbl, new Set());

  return {
    ancestors,
    descendants,
    directParents,
    directChildren,
    primaryParent,
    treeChildren,
    roots,
    depth,
  };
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
  const rawSuperChildLabels = new Map<string, string[]>(
    schema.supertypes.map((st) => [st.label, [...st.childLabels]])
  );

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

  // Preserve valid explicit supertype-in-supertype childLabels (cycle-free and consistent with concrete set inclusion)
  const concreteMembersBySuper = new Map<string, Set<string>>();
  for (const st of supertypes) concreteMembersBySuper.set(st.label, new Set());
  for (const nt of nodeTypes) {
    if (superMap.has(nt.label)) continue;
    for (const p of nt.parentLabels) {
      concreteMembersBySuper.get(p)?.add(nt.label);
    }
  }
  for (const st of supertypes) {
    const rawChildren = rawSuperChildLabels.get(st.label) || [];
    const parentMembers = concreteMembersBySuper.get(st.label)!;
    for (const child of rawChildren) {
      if (child === st.label || !superMap.has(child)) continue;
      const childMembers = concreteMembersBySuper.get(child)!;
      if (childMembers.size === 0 || isSubsetOf(childMembers, parentMembers)) {
        if (!st.childLabels.includes(child)) {
          st.childLabels.push(child);
        }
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
    const declaredOn =
      srcSuper && tgtSuper ? "both" : srcSuper ? "source" : tgtSuper ? "target" : undefined;

    relTypes.push({
      ...rt,
      properties: rt.properties.map((p) => ({ ...p })),
      declaredOnSupertype: isSuperRel ? true : undefined,
      declaredOn,
      appliesToSourceSubtypes: isSuperRel ? (srcSuper ? [...srcSuper.childLabels] : []) : undefined,
      appliesToTargetSubtypes: isSuperRel ? (tgtSuper ? [...tgtSuper.childLabels] : []) : undefined,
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

function expandParentSupertypes(
  schema: Pick<ExtractedGraphSchema, "nodeTypes" | "supertypes">,
  parents: string[],
  selfLabel: string
): string[] {
  if (parents.length === 0) return [];
  const hierarchy = computeSupertypeHierarchy(schema);
  const out = new Set<string>();
  for (const p of parents) {
    if (!p || p === selfLabel) continue;
    out.add(p);
    for (const anc of hierarchy.ancestors.get(p) || []) {
      if (anc !== selfLabel) out.add(anc);
    }
  }
  return Array.from(out);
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
  const parentLabels = expandParentSupertypes(
    schema,
    [...parsedLabels.slice(1), ...extraParents],
    createdLabel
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
    ? expandParentSupertypes(schema, labels.slice(1), newPrimary)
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

  const nextSupers = schema.supertypes.map((s) => ({
    ...s,
    label: s.label === oldLabel ? newLabel : s.label,
    childLabels: s.childLabels.map((c) => (c === oldLabel ? newLabel : c)),
  }));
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
  const nextSupers = schema.supertypes
    .filter((s) => s.label !== superLabel)
    .map((s) => ({
      ...s,
      childLabels: s.childLabels.filter((c) => c !== superLabel),
    }));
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
 * Nest supertype `childSuper` inside supertype `parentSuper` (`childSuper IS_A parentSuper`)
 * using pure multi-label set inclusion:
 * - Adds `parentSuper` (and all ancestors of `parentSuper`) to `parentLabels` of every concrete
 *   member of `childSuper` (recursively across nested descendant supertypes).
 * - Adds `childSuper` to `parentSuper.childLabels` so empty or co-extensive supertypes also nest.
 * - Creates `parentSuper` as a new abstract supertype if it does not exist yet (and is not a concrete node).
 * - Prevents cycles (`childSuper === parentSuper`, or nesting into one of its own descendants).
 */
export function nestSupertype(
  schema: ExtractedGraphSchema,
  childSuper: string,
  parentSuper: string,
  title?: string
): ExtractedGraphSchema {
  const cleanChild = sanitizeIdentifier(childSuper);
  const cleanParent = sanitizeIdentifier(parentSuper);
  if (!cleanChild || !cleanParent || cleanChild === cleanParent) return schema;

  const childExists = schema.supertypes.some((s) => s.label === cleanChild);
  if (!childExists) return schema;

  const superSet = new Set(schema.supertypes.map((s) => s.label));
  // Do not silently clobber a non-supertype concrete node when nesting supertypes
  if (!superSet.has(cleanParent) && schema.nodeTypes.some((n) => n.label === cleanParent)) {
    return schema;
  }

  const hierarchy = computeSupertypeHierarchy(schema);
  // Cycle prevention: cannot nest childSuper inside one of its own descendants
  if (hierarchy.descendants.get(cleanChild)?.has(cleanParent)) {
    return schema;
  }

  const parentAncestors = new Set<string>([
    cleanParent,
    ...(hierarchy.ancestors.get(cleanParent) || []),
  ]);
  const affectedSupers = new Set<string>([
    cleanChild,
    ...(hierarchy.descendants.get(cleanChild) || []),
  ]);

  const nextNodes = schema.nodeTypes.map((nt) => {
    const belongsToChild =
      nt.label === cleanChild ||
      affectedSupers.has(nt.label) ||
      nt.parentLabels.some((p) => affectedSupers.has(p));
    if (!belongsToChild) return nt;
    const toAdd = Array.from(parentAncestors).filter(
      (anc) => anc !== nt.label && !nt.parentLabels.includes(anc)
    );
    if (toAdd.length === 0) return nt;
    return { ...nt, parentLabels: [...nt.parentLabels, ...toAdd] };
  });

  let nextSupers: LabelSupertype[];
  if (superSet.has(cleanParent)) {
    nextSupers = schema.supertypes.map((s) =>
      s.label === cleanParent && !s.childLabels.includes(cleanChild)
        ? { ...s, childLabels: [...s.childLabels, cleanChild] }
        : s
    );
  } else {
    const createdParent: LabelSupertype = {
      label: cleanParent,
      abstract: true,
      description: `Abstract supertype :${cleanParent}.`,
      color: pickNextSuperColor(schema.supertypes),
      sharedProperties: [],
      childLabels: [cleanChild],
      usedInDemo: true,
    };
    nextSupers = [...schema.supertypes, createdParent];
  }

  return normalizeEditorSchema(
    { ...schema, nodeTypes: nextNodes, supertypes: nextSupers },
    title
  );
}

/**
 * Unnest supertype `childSuper` from `parentSuper`:
 * - Removes `childSuper` from `parentSuper.childLabels`.
 * - Removes `parentSuper` from `parentLabels` of every concrete member of `childSuper`
 *   (and its nested descendant supertypes) so `members(childSuper) ⊄ members(parentSuper)`.
 */
export function unnestSupertype(
  schema: ExtractedGraphSchema,
  childSuper: string,
  parentSuper: string,
  title?: string
): ExtractedGraphSchema {
  const cleanChild = sanitizeIdentifier(childSuper);
  const cleanParent = sanitizeIdentifier(parentSuper);
  if (!cleanChild || !cleanParent || cleanChild === cleanParent) return schema;
  if (
    !schema.supertypes.some((s) => s.label === cleanChild) ||
    !schema.supertypes.some((s) => s.label === cleanParent)
  ) {
    return schema;
  }

  const hierarchy = computeSupertypeHierarchy(schema);
  const affectedSupers = new Set<string>([
    cleanChild,
    ...(hierarchy.descendants.get(cleanChild) || []),
  ]);

  const nextSupers = schema.supertypes.map((s) =>
    s.label === cleanParent
      ? { ...s, childLabels: s.childLabels.filter((c) => c !== cleanChild) }
      : s
  );

  const nextNodes = schema.nodeTypes.map((nt) => {
    const belongsToChild =
      nt.label === cleanChild ||
      affectedSupers.has(nt.label) ||
      nt.parentLabels.some((p) => affectedSupers.has(p));
    if (!belongsToChild || !nt.parentLabels.includes(cleanParent)) return nt;
    return {
      ...nt,
      parentLabels: nt.parentLabels.filter((p) => p !== cleanParent),
    };
  });

  return normalizeEditorSchema(
    { ...schema, nodeTypes: nextNodes, supertypes: nextSupers },
    title
  );
}

/** Toggle nesting of supertype `childSuper` inside `parentSuper`. */
export function toggleSupertypeParent(
  schema: ExtractedGraphSchema,
  childSuper: string,
  parentSuper: string,
  enabled: boolean,
  title?: string
): ExtractedGraphSchema {
  return enabled
    ? nestSupertype(schema, childSuper, parentSuper, title)
    : unnestSupertype(schema, childSuper, parentSuper, title);
}

/**
 * Set `childLabel IS_A targetLabel`.
 * - If `childLabel` is a supertype: delegates to `nestSupertype(schema, childLabel, targetLabel)`.
 * - If `targetLabel` is already a supertype: adds `targetLabel` (and its ancestor supertypes)
 *   to `childLabel.parentLabels`.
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
  if (schema.supertypes.some((s) => s.label === childLabel)) {
    return nestSupertype(schema, childLabel, cleanTarget, title);
  }
  const childNode = schema.nodeTypes.find((n) => n.label === childLabel);
  if (!childNode) return schema;

  const existingSuper = schema.supertypes.find((s) => s.label === cleanTarget);
  if (existingSuper) {
    const hierarchy = computeSupertypeHierarchy(schema);
    const toAdd = [cleanTarget, ...(hierarchy.ancestors.get(cleanTarget) || [])].filter(
      (anc) => anc !== childLabel && !childNode.parentLabels.includes(anc)
    );
    if (toAdd.length === 0) return schema;
    const nextNodes = schema.nodeTypes.map((nt) =>
      nt.label === childLabel
        ? { ...nt, parentLabels: [...nt.parentLabels, ...toAdd] }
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
