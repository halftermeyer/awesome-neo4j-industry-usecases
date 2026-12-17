import React, { useEffect, useMemo, useRef, useState } from "react";
import { buildLabelColorMap, buildSchemaLabelColorMap } from "../lib/labelColors";
import {
  computeSupertypeHierarchy,
  type SupertypeHierarchy,
} from "../lib/ontologyEditorModel";
import {
  createOrbitCamera,
  draw3DOrbitalRing,
  draw3DSphere,
  eval3DArc,
  projectPoint,
  screenDeltaToWorld3D,
  stepOrbitCamera,
  type ProjectedPoint,
  type Vec3,
  type ViewDimension,
} from "../lib/projection3d";
import {
  extractGraphSchema,
  type DerivedNodeType,
  type DerivedRelType,
  type ExtractedGraphSchema,
  type LabelSupertype,
  type SchemaScope,
} from "../lib/schemaArtifacts";
import {
  computeArrowheadT,
  computeVennSelfLoopAngle2D,
  evalPerpendicularArc,
  resolveSchemaEdgeEndpoints,
  type SchemaEndpoint,
} from "../lib/schemaEdgeGeometry";
import type { UseCaseGraphPayload } from "../types/demo";

export type SchemaSelection =
  | { kind: "node"; label: string }
  | { kind: "rel"; key: string }
  | { kind: "supertype"; label: string }
  | null;

type HierarchyMode = "venn" | "isa";
export type CanvasEditorTool = "select" | "connect";

interface GraphModelStageProps {
  graph?: UseCaseGraphPayload;
  schema?: ExtractedGraphSchema;
  schemaKey?: string;
  title?: string;
  embedded?: boolean;
  theme: "nocturnal" | "boardroom";
  dimension: ViewDimension;
  scope: SchemaScope;
  onChangeScope?: (scope: SchemaScope) => void;
  industryColor: string;
  selection: SchemaSelection;
  onSelect: (selection: SchemaSelection) => void;
  onBackToInstance?: () => void;
  /** Enable interactive visual ontology editing on the canvas. */
  editable?: boolean;
  onAddNode?: () => string | void;
  onAddSupertype?: () => string | void;
  onConnectNodes?: (sourceLabel: string, targetLabel: string) => void;
  onSetSupertype?: (childLabel: string, targetLabel: string) => void;
  onNestSupertype?: (childSuper: string, parentSuper: string) => void;
  onRenameNode?: (oldLabel: string, newExpr: string) => { ok: boolean; error?: string } | void;
  onRenameSupertype?: (oldLabel: string, newLabel: string) => { ok: boolean; error?: string } | void;
  onRenameRel?: (relKey: string, newType: string) => { ok: boolean; error?: string } | void;
  onRequestDelete?: (target: NonNullable<SchemaSelection>) => void;
}

export function makeRelKey(r: Pick<DerivedRelType, "sourceLabel" | "type" | "targetLabel">): string {
  return `${r.sourceLabel}::${r.type}::${r.targetLabel}`;
}

interface SchemaEdgeRender {
  rel: DerivedRelType;
  key: string;
  isSelfLoop: boolean;
  pairIndex: number;
  pairTotal: number;
}

interface RenderNodeInstance {
  key: string;
  nt: DerivedNodeType;
  supertypeLabel: string | null;
  isDuplicate: boolean;
}

function superZoneRadius(childCount: number): number {
  if (childCount <= 1) return 72;
  if (childCount === 2) return 98;
  if (childCount === 3) return 116;
  if (childCount === 4) return 132;
  return 154;
}

/**
 * Compute concrete nodes that belong directly to each supertype's visual container
 * (excluding nodes already rendered inside a nested child supertype of that container).
 */
function computeDirectVisualNodes(
  nodeTypes: DerivedNodeType[],
  supertypes: LabelSupertype[],
  hierarchy: SupertypeHierarchy
): Map<string, DerivedNodeType[]> {
  const superLabelSet = new Set(supertypes.map((s) => s.label));
  const nodeByLabel = new Map(nodeTypes.map((n) => [n.label, n]));
  const result = new Map<string, DerivedNodeType[]>();

  for (const st of supertypes) {
    const childSupers = hierarchy.treeChildren.get(st.label) || [];
    const direct: DerivedNodeType[] = [];
    for (const lbl of st.childLabels) {
      if (superLabelSet.has(lbl)) continue;
      const nt = nodeByLabel.get(lbl);
      if (!nt) continue;
      const coveredByChildSuper = childSupers.some((cs) => nt.parentLabels.includes(cs));
      if (!coveredByChildSuper) {
        direct.push(nt);
      }
    }
    result.set(st.label, direct);
  }
  return result;
}

/**
 * Non-overlapping Venn layout (both 2D & 3D) with nested supertype containment:
 *  - Top-level root supertypes get cleanly separated container circles/spheres
 *  - Nested supertypes (`B ⊂ A`) are packed cleanly inside their parent supertype container
 *    with generous padding so borders and `:Supertype` header labels never collide
 *  - Multi-label intersection nodes across sibling supertypes are duplicated with `≡` links
 */
function computeVennSeparatedLayout(
  nodeTypes: DerivedNodeType[],
  supertypes: LabelSupertype[],
  hierarchy: SupertypeHierarchy,
  is2D: boolean
): {
  instances: RenderNodeInstance[];
  nodePos: Map<string, Vec3>;
  superAnchors: Map<string, Vec3>;
} {
  const instances: RenderNodeInstance[] = [];
  const nodePos = new Map<string, Vec3>();
  const superAnchors = new Map<string, Vec3>();
  const superByLabel = new Map(supertypes.map((s) => [s.label, s]));
  const directVisualNodes = computeDirectVisualNodes(nodeTypes, supertypes, hierarchy);

  // Bottom-up pass: compute each supertype's required radius and local offsets for nested items
  const localRadius = new Map<string, number>();
  const localChildSuperOffsets = new Map<string, Map<string, Vec3>>();
  const localDirectNodeOffsets = new Map<string, Map<string, Vec3>>();

  const computeSubtree = (stLabel: string): number => {
    const cached = localRadius.get(stLabel);
    if (cached !== undefined) return cached;

    const childSupers = hierarchy.treeChildren.get(stLabel) || [];
    const directNodes = directVisualNodes.get(stLabel) || [];

    if (childSupers.length === 0) {
      const r = superZoneRadius(directNodes.length);
      localRadius.set(stLabel, r);
      return r;
    }

    const childSuperRadii = childSupers.map((cs) => ({
      label: cs,
      r: computeSubtree(cs),
    }));

    const superOffsets = new Map<string, Vec3>();
    const nodeOffsets = new Map<string, Vec3>();
    localChildSuperOffsets.set(stLabel, superOffsets);
    localDirectNodeOffsets.set(stLabel, nodeOffsets);

    type PackItem =
      | { kind: "super"; label: string; rawR: number; effR: number }
      | { kind: "node"; label: string; rawR: number; effR: number };

    const items: PackItem[] = [
      ...childSuperRadii.map((c) => ({
        kind: "super" as const,
        label: c.label,
        rawR: c.r,
        effR: c.r + 18,
      })),
      ...directNodes.map((nt) => ({
        kind: "node" as const,
        label: nt.label,
        rawR: 28,
        effR: 38,
      })),
    ];

    let outerR: number;
    if (items.length === 1 && items[0].kind === "super") {
      // Single nested supertype inside parent: slight downward offset leaves generous room for both top headers
      superOffsets.set(items[0].label, { x: 0, y: 10, z: 0 });
      outerR = items[0].rawR + 48;
    } else if (items.length === 2) {
      const gap = 22;
      const span = items[0].effR + gap + items[1].effR;
      const x0 = -span * 0.5 + items[0].effR;
      const x1 = span * 0.5 - items[1].effR;
      const yOff = 8;
      const p0: Vec3 = { x: x0, y: yOff, z: 0 };
      const p1: Vec3 = { x: x1, y: yOff, z: 0 };
      if (items[0].kind === "super") superOffsets.set(items[0].label, p0);
      else nodeOffsets.set(items[0].label, p0);
      if (items[1].kind === "super") superOffsets.set(items[1].label, p1);
      else nodeOffsets.set(items[1].label, p1);
      outerR =
        Math.max(
          Math.hypot(x0, yOff) + items[0].rawR,
          Math.hypot(x1, yOff) + items[1].rawR
        ) + 42;
    } else {
      const maxEffR = Math.max(...items.map((it) => it.effR));
      const maxRawR = Math.max(...items.map((it) => it.rawR));
      const ringR = Math.max(
        maxEffR + 18,
        (maxEffR * 2 + 20) / (2 * Math.sin(Math.PI / items.length))
      );
      items.forEach((it, idx) => {
        const ang = -Math.PI / 6 + (idx / items.length) * Math.PI * 2;
        const pos: Vec3 = is2D
          ? { x: Math.cos(ang) * ringR, y: Math.sin(ang) * ringR * 0.92 + 6, z: 0 }
          : {
              x: Math.cos(ang) * ringR,
              y: Math.sin(ang * 2) * 16,
              z: Math.sin(ang) * ringR,
            };
        if (it.kind === "super") superOffsets.set(it.label, pos);
        else nodeOffsets.set(it.label, pos);
      });
      outerR = ringR + maxRawR + 44;
    }

    localRadius.set(stLabel, outerR);
    return outerR;
  };

  for (const rootLbl of hierarchy.roots) {
    computeSubtree(rootLbl);
  }

  // Place top-level root supertypes cleanly separated
  const rootSupers = hierarchy.roots
    .map((lbl) => superByLabel.get(lbl))
    .filter((s): s is LabelSupertype => Boolean(s));
  const rootCount = rootSupers.length;
  const rootRadii = rootSupers.map((st) => localRadius.get(st.label) ?? superZoneRadius(0));
  const maxR = rootRadii.length > 0 ? Math.max(...rootRadii) : 90;
  const gap = is2D ? 72 : 68;

  rootSupers.forEach((st, idx) => {
    if (rootCount === 1) {
      superAnchors.set(st.label, { x: 0, y: 12, z: 0 });
    } else if (rootCount === 2) {
      const halfSpan = (rootRadii[0] + rootRadii[1]) * 0.5 + gap * 0.65;
      superAnchors.set(st.label, { x: idx === 0 ? -halfSpan : halfSpan, y: 12, z: 0 });
    } else if (rootCount === 3 && is2D) {
      const sep = maxR * 2 + gap;
      if (idx === 0) {
        superAnchors.set(st.label, { x: 0, y: -sep * 0.42 + 12, z: 0 });
      } else if (idx === 1) {
        superAnchors.set(st.label, { x: sep * 0.56, y: sep * 0.36 + 12, z: 0 });
      } else {
        superAnchors.set(st.label, { x: -sep * 0.56, y: sep * 0.36 + 12, z: 0 });
      }
    } else {
      const ringR = Math.max(
        maxR * 1.45 + gap * 0.6,
        (maxR * 2 + gap) / (2 * Math.sin(Math.PI / Math.max(rootCount, 3)))
      );
      const ang = (idx / rootCount) * Math.PI * 2 - Math.PI / 2;
      if (is2D) {
        superAnchors.set(st.label, {
          x: Math.cos(ang) * ringR,
          y: Math.sin(ang) * ringR * 0.86 + 12,
          z: 0,
        });
      } else {
        superAnchors.set(st.label, {
          x: Math.cos(ang) * ringR,
          y: idx % 2 === 0 ? 18 : -18,
          z: Math.sin(ang) * ringR,
        });
      }
    }
  });

  // Top-down pass: resolve world anchors for nested child supertypes
  const resolveNestedAnchors = (parentLbl: string) => {
    const parentAnchor = superAnchors.get(parentLbl) || { x: 0, y: 0, z: 0 };
    const offsets = localChildSuperOffsets.get(parentLbl);
    for (const childLbl of hierarchy.treeChildren.get(parentLbl) || []) {
      const off = offsets?.get(childLbl) || { x: 0, y: 0, z: 0 };
      superAnchors.set(childLbl, {
        x: parentAnchor.x + off.x,
        y: parentAnchor.y + off.y,
        z: is2D ? 0 : parentAnchor.z + off.z,
      });
      resolveNestedAnchors(childLbl);
    }
  };
  for (const rootLbl of hierarchy.roots) {
    resolveNestedAnchors(rootLbl);
  }

  // Count how many visual containers each concrete node appears in (only true cross-sibling duplicates get `≡`)
  const visualAppearanceCount = new Map<string, number>();
  for (const st of supertypes) {
    for (const nt of directVisualNodes.get(st.label) || []) {
      visualAppearanceCount.set(nt.label, (visualAppearanceCount.get(nt.label) || 0) + 1);
    }
  }

  // Populate each supertype container with its direct concrete child instances
  for (const st of supertypes) {
    const anchor = superAnchors.get(st.label) || { x: 0, y: 0, z: 0 };
    const children = directVisualNodes.get(st.label) || [];
    if (children.length === 0) continue;

    const precomputedOffsets = localDirectNodeOffsets.get(st.label);
    if (precomputedOffsets && precomputedOffsets.size > 0) {
      for (const nt of children) {
        const key = `${st.label}::${nt.label}`;
        const off = precomputedOffsets.get(nt.label) || { x: 0, y: 0, z: 0 };
        instances.push({
          key,
          nt,
          supertypeLabel: st.label,
          isDuplicate: (visualAppearanceCount.get(nt.label) || 0) > 1,
        });
        nodePos.set(key, {
          x: anchor.x + off.x,
          y: anchor.y + off.y,
          z: is2D ? 0 : anchor.z + off.z,
        });
      }
      continue;
    }

    // Leaf supertype: sort children by preferred angle toward their other sibling supertype(s)
    const withAngles = children.map((nt, idx) => {
      const otherParents = nt.parentLabels.filter(
        (p) => p !== st.label && !hierarchy.ancestors.get(st.label)?.has(p)
      );
      let prefAngle: number | null = null;
      if (otherParents.length > 0) {
        let tx = 0,
          ty = 0;
        for (const op of otherParents) {
          const oa = superAnchors.get(op);
          if (oa) {
            tx += oa.x - anchor.x;
            ty += is2D ? oa.y - anchor.y : oa.z - anchor.z;
          }
        }
        if (Math.hypot(tx, ty) > 1) prefAngle = Math.atan2(ty, tx);
      }
      return { nt, idx, prefAngle };
    });

    const childCount = withAngles.length;
    const childRingR =
      childCount <= 1
        ? 0
        : childCount === 2
          ? 48
          : childCount === 3
            ? 60
            : childCount === 4
              ? 72
              : 88;

    let baseAngle = -Math.PI / 2;
    const firstMulti = withAngles.find((w) => w.prefAngle !== null);
    if (firstMulti && firstMulti.prefAngle !== null) {
      baseAngle = firstMulti.prefAngle;
    }
    const slots = Array.from(
      { length: childCount },
      (_, i) => baseAngle + (i / childCount) * Math.PI * 2
    );
    const usedSlots = new Set<number>();
    const assigned = new Map<string, number>();

    for (const item of withAngles) {
      if (item.prefAngle === null) continue;
      let bestSlot = 0;
      let bestDiff = Infinity;
      for (let s = 0; s < slots.length; s++) {
        if (usedSlots.has(s)) continue;
        const diff = Math.abs(
          Math.atan2(Math.sin(slots[s] - item.prefAngle), Math.cos(slots[s] - item.prefAngle))
        );
        if (diff < bestDiff) {
          bestDiff = diff;
          bestSlot = s;
        }
      }
      usedSlots.add(bestSlot);
      assigned.set(item.nt.label, slots[bestSlot]);
    }
    let nextSlot = 0;
    for (const item of withAngles) {
      if (!assigned.has(item.nt.label)) {
        while (usedSlots.has(nextSlot)) nextSlot++;
        usedSlots.add(nextSlot);
        assigned.set(item.nt.label, slots[nextSlot] ?? 0);
      }
    }

    for (const { nt } of withAngles) {
      const key = `${st.label}::${nt.label}`;
      const ang = assigned.get(nt.label) ?? 0;
      instances.push({
        key,
        nt,
        supertypeLabel: st.label,
        isDuplicate: (visualAppearanceCount.get(nt.label) || 0) > 1,
      });
      if (childCount === 1) {
        nodePos.set(key, { x: anchor.x, y: anchor.y, z: anchor.z });
      } else if (is2D) {
        nodePos.set(key, {
          x: anchor.x + Math.cos(ang) * childRingR,
          y: anchor.y + Math.sin(ang) * childRingR * 0.9,
          z: 0,
        });
      } else {
        nodePos.set(key, {
          x: anchor.x + Math.cos(ang) * childRingR,
          y: anchor.y + Math.sin(ang * 2) * 20,
          z: anchor.z + Math.sin(ang) * childRingR,
        });
      }
    }
  }

  // Standalone nodes (no parent supertype, and not themselves a concrete supertype container)
  const superLabelSet = new Set(supertypes.map((s) => s.label));
  const standalones = nodeTypes.filter(
    (nt) => nt.parentLabels.length === 0 && !superLabelSet.has(nt.label)
  );
  const bottomY =
    rootSupers.reduce((m, st, i) => {
      const a = superAnchors.get(st.label);
      return Math.max(m, (a?.y ?? 0) + rootRadii[i]);
    }, 100) + 64;

  const standalonesPerRow =
    standalones.length <= 7
      ? standalones.length
      : Math.min(7, Math.ceil(Math.sqrt(standalones.length * 1.5)));
  standalones.forEach((nt, idx) => {
    const key = `__standalone__::${nt.label}`;
    instances.push({ key, nt, supertypeLabel: null, isDuplicate: false });
    const row = standalonesPerRow > 0 ? Math.floor(idx / standalonesPerRow) : 0;
    const col = standalonesPerRow > 0 ? idx % standalonesPerRow : idx;
    const colsInRow =
      standalonesPerRow > 0
        ? Math.min(standalonesPerRow, standalones.length - row * standalonesPerRow)
        : standalones.length;
    const x = (col - (colsInRow - 1) / 2) * 124;
    nodePos.set(key, { x, y: bottomY + row * 108, z: 0 });
  });

  return { instances, nodePos, superAnchors };
}

/**
 * IS_A taxonomy layout (single instance per concrete non-supertype node below tiered supertype rows).
 */
function computeIsaLayout(
  nodeTypes: DerivedNodeType[],
  supertypes: LabelSupertype[],
  hierarchy: SupertypeHierarchy,
  is2D: boolean
): {
  instances: RenderNodeInstance[];
  nodePos: Map<string, Vec3>;
  superAnchors: Map<string, Vec3>;
} {
  const superLabelSet = new Set(supertypes.map((s) => s.label));
  const concreteNodes = nodeTypes.filter((nt) => !superLabelSet.has(nt.label));
  const instances: RenderNodeInstance[] = concreteNodes.map((nt) => ({
    key: nt.label,
    nt,
    supertypeLabel: null,
    isDuplicate: false,
  }));
  const nodePos = new Map<string, Vec3>();
  const superAnchors = new Map<string, Vec3>();

  // Tier supertypes by containment depth: roots on top, nested child supertypes below them
  const tiers = new Map<number, LabelSupertype[]>();
  let maxDepth = 0;
  for (const st of supertypes) {
    const d = hierarchy.depth.get(st.label) ?? 0;
    if (d > maxDepth) maxDepth = d;
    const arr = tiers.get(d) || [];
    arr.push(st);
    tiers.set(d, arr);
  }
  const baseSuperY = maxDepth === 0 ? -185 : -148;
  const tierStepY = is2D ? 98 : 88;
  for (const [d, list] of tiers.entries()) {
    const y = baseSuperY - (maxDepth - d) * tierStepY;
    list.forEach((st, idx) => {
      const x = (idx - (list.length - 1) / 2) * 195;
      superAnchors.set(st.label, { x, y, z: 0 });
    });
  }

  const count = concreteNodes.length;
  if (count === 0) return { instances, nodePos, superAnchors };
  if (count === 1) {
    nodePos.set(concreteNodes[0].label, { x: 0, y: 40, z: 0 });
    return { instances, nodePos, superAnchors };
  }

  if (is2D) {
    // Clean horizontal rows below the supertype row
    const perRow =
      count <= 5 ? count : count <= 12 ? Math.ceil(count / 2) : Math.ceil(Math.sqrt(count * 1.6));
    concreteNodes.forEach((nt, idx) => {
      const row = Math.floor(idx / perRow);
      const col = idx % perRow;
      const colsInRow = Math.min(perRow, count - row * perRow);
      const x = (col - (colsInRow - 1) / 2) * 138;
      const y = 32 + row * 124;
      nodePos.set(nt.label, { x, y, z: 0 });
    });
  } else {
    const ringR = count <= 4 ? 145 : count <= 12 ? 195 : 265;
    concreteNodes.forEach((nt, idx) => {
      const theta = (idx / count) * Math.PI * 2 - Math.PI / 6;
      nodePos.set(nt.label, {
        x: Math.cos(theta) * ringR,
        y: 52 + (idx % 2 === 0 ? 14 : -14),
        z: Math.sin(theta) * ringR,
      });
    });
  }

  return { instances, nodePos, superAnchors };
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  tipX: number,
  tipY: number,
  size: number,
  color: string,
  alpha: number,
  hollow = false
): void {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - size * Math.cos(angle - 0.42), tipY - size * Math.sin(angle - 0.42));
  ctx.lineTo(tipX - size * Math.cos(angle + 0.42), tipY - size * Math.sin(angle + 0.42));
  ctx.closePath();
  if (hollow) {
    ctx.fillStyle = "#030814";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
}

export const GraphModelStage: React.FC<GraphModelStageProps> = ({
  graph,
  schema: externalSchema,
  schemaKey,
  title,
  embedded = false,
  theme,
  dimension,
  scope,
  onChangeScope,
  industryColor,
  selection,
  onSelect,
  onBackToInstance,
  editable = false,
  onAddNode,
  onAddSupertype,
  onConnectNodes,
  onSetSupertype,
  onNestSupertype,
  onRenameNode,
  onRenameSupertype,
  onRenameRel,
  onRequestDelete,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ w: number; h: number }>({
    w: typeof window !== "undefined" ? window.innerWidth : 1200,
    h: typeof window !== "undefined" ? window.innerHeight : 800,
  });
  const [hierarchyMode, setHierarchyMode] = useState<HierarchyMode>("venn");
  const [editorTool, setEditorTool] = useState<CanvasEditorTool>("select");
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [cursorStyle, setCursorStyle] = useState<
    "default" | "grab" | "grabbing" | "pointer" | "crosshair"
  >("grab");
  const [inlineEdit, setInlineEdit] = useState<{
    kind: "node" | "supertype" | "rel";
    id: string;
    value: string;
    x: number;
    y: number;
    error?: string;
  } | null>(null);
  const is2D = dimension === "2d";

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    []
  );

  const resolvedSchema = useMemo<ExtractedGraphSchema>(() => {
    if (externalSchema) return externalSchema;
    if (graph) return extractGraphSchema(graph, scope);
    return {
      nodeTypes: [],
      relTypes: [],
      supertypes: [],
      summaryText: "",
      totalNodeTypes: 0,
      totalRelTypes: 0,
      totalSupertypes: 0,
      usedNodeCount: 0,
      scope,
    };
  }, [externalSchema, graph, scope]);

  const labelColorMap = useMemo(
    () =>
      graph && !externalSchema
        ? buildLabelColorMap(graph, industryColor)
        : buildSchemaLabelColorMap(resolvedSchema, industryColor),
    [graph, externalSchema, resolvedSchema, industryColor]
  );

  const { nodeTypes, relTypes, supertypes, totalNodeTypes, usedNodeCount } = resolvedSchema;
  const resolvedKey = schemaKey ?? graph?.useCase.id ?? "custom-schema";
  const resolvedTitle = title ?? graph?.useCase.title ?? "Ontology";

  const schemaEdges: SchemaEdgeRender[] = useMemo(() => {
    const pairGroups = new Map<string, DerivedRelType[]>();
    for (const r of relTypes) {
      const pk = [r.sourceLabel, r.targetLabel].sort().join("--");
      const arr = pairGroups.get(pk) || [];
      arr.push(r);
      pairGroups.set(pk, arr);
    }
    const list: SchemaEdgeRender[] = [];
    for (const group of pairGroups.values()) {
      group.forEach((rel, i) => {
        list.push({
          rel,
          key: makeRelKey(rel),
          isSelfLoop: rel.sourceLabel === rel.targetLabel,
          pairIndex: i,
          pairTotal: group.length,
        });
      });
    }
    return list;
  }, [relTypes]);

  const superHierarchy = useMemo(
    () => computeSupertypeHierarchy({ nodeTypes, supertypes }),
    [nodeTypes, supertypes]
  );

  const directVisualNodes = useMemo(
    () => computeDirectVisualNodes(nodeTypes, supertypes, superHierarchy),
    [nodeTypes, supertypes, superHierarchy]
  );

  const nestingSig = useMemo(
    () =>
      supertypes
        .map((s) => `${s.label}:${superHierarchy.primaryParent.get(s.label) || ""}`)
        .join(","),
    [supertypes, superHierarchy]
  );

  const { instances: renderInstances, nodePos: baseLayout, superAnchors } = useMemo(
    () =>
      hierarchyMode === "venn"
        ? computeVennSeparatedLayout(nodeTypes, supertypes, superHierarchy, is2D)
        : computeIsaLayout(nodeTypes, supertypes, superHierarchy, is2D),
    [nodeTypes, supertypes, superHierarchy, hierarchyMode, is2D]
  );

  const livePosRef = useRef<Map<string, Vec3>>(new Map());
  const lastLayoutResetKeyRef = useRef<string>("");
  const pendingNewNodePosRef = useRef<{ label: string; pos: Vec3 } | null>(null);

  useEffect(() => {
    const resetSig = `${resolvedKey}|${hierarchyMode}|${is2D}|${nestingSig}`;
    if (lastLayoutResetKeyRef.current !== resetSig) {
      lastLayoutResetKeyRef.current = resetSig;
      const fresh = new Map<string, Vec3>();
      for (const [k, p] of baseLayout.entries()) fresh.set(k, { ...p });
      livePosRef.current = fresh;
      return;
    }
    // Preserve manually dragged positions for existing keys; initialize only newly added keys
    const prev = livePosRef.current;
    const next = new Map<string, Vec3>();
    for (const [k, p] of baseLayout.entries()) {
      const existing = prev.get(k);
      if (existing) {
        next.set(k, existing);
      } else if (
        pendingNewNodePosRef.current &&
        (k === pendingNewNodePosRef.current.label ||
          k.endsWith(`::${pendingNewNodePosRef.current.label}`))
      ) {
        next.set(k, { ...pendingNewNodePosRef.current.pos });
        pendingNewNodePosRef.current = null;
      } else {
        next.set(k, { ...p });
      }
    }
    livePosRef.current = next;
  }, [baseLayout, resolvedKey, hierarchyMode, is2D, nestingSig]);

  const camRef = useRef(createOrbitCamera(0.38, 0.28, 820, 760));
  const orbitDragRef = useRef({ active: false, moved: false, lastX: 0, lastY: 0 });
  const nodeDragRef = useRef<{
    active: boolean;
    key: string | null;
    label: string | null;
    moved: boolean;
    lastX: number;
    lastY: number;
    scaleAtNode: number;
  }>({ active: false, key: null, label: null, moved: false, lastX: 0, lastY: 0, scaleAtNode: 1 });

  const superDragRef = useRef<{
    active: boolean;
    label: string | null;
    moved: boolean;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  }>({
    active: false,
    label: null,
    moved: false,
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0,
  });

  const connectDragRef = useRef<{
    active: boolean;
    sourceLabel: string | null;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    targetLabel: string | null;
    targetX: number;
    targetY: number;
  }>({
    active: false,
    sourceLabel: null,
    startX: 0,
    startY: 0,
    curX: 0,
    curY: 0,
    targetLabel: null,
    targetX: 0,
    targetY: 0,
  });

  const superDropTargetRef = useRef<{
    label: string;
    kind: "node" | "supertype";
    sx: number;
    sy: number;
    radius: number;
  } | null>(null);

  const hoveredNodeRef = useRef<string | null>(null);
  const hoveredRelRef = useRef<string | null>(null);
  const hoveredSuperRef = useRef<string | null>(null);
  const projectedNodesRef = useRef<Array<{ inst: RenderNodeInstance; proj: ProjectedPoint; radius: number }>>([]);
  const projectedRelsRef = useRef<Array<{ key: string; lx: number; ly: number }>>([]);
  const projectedSupersRef = useRef<
    Array<{
      label: string;
      lx: number;
      ly: number;
      hitR: number;
      sx: number;
      sy: number;
      screenR: number;
      depth: number;
    }>
  >([]);

  useEffect(() => {
    const cam = camRef.current;
    cam.targetDistance = embedded ? (is2D ? 980 : 840) : is2D ? 1120 : 900;
    cam.targetPitch = 0.28;
    cam.targetCenter = { x: 0, y: embedded ? 0 : is2D ? -30 : 0, z: 0 };
  }, [resolvedKey, is2D, hierarchyMode, scope, embedded]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    // Subtle multi-hue cosmic starfield matching GraphAtlas & ElectricWaveStage
    const stars = Array.from({ length: 115 }, (_, i) => {
      const theta = i * 2.39996;
      const u = ((i * 0.6180339) % 1) * 2 - 1;
      const r = 680 + (i % 5) * 130;
      const s = Math.sqrt(1 - u * u);
      return {
        pos: { x: r * s * Math.cos(theta), y: r * u * 0.72, z: r * s * Math.sin(theta) },
        size: 0.7 + (i % 3) * 0.45,
        phase: i * 0.75,
      };
    });

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const container = containerRef.current;
      const w = container && container.clientWidth > 0 ? container.clientWidth : window.innerWidth;
      const h = container && container.clientHeight > 0 ? container.clientHeight : window.innerHeight;
      sizeRef.current = { w, h };
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    const ro =
      typeof ResizeObserver !== "undefined" && containerRef.current
        ? new ResizeObserver(() => resize())
        : null;
    if (ro && containerRef.current) {
      ro.observe(containerRef.current);
    }

    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now * 0.001;
      const { w, h } = sizeRef.current;
      const cx = w * 0.5;
      const cy = h * 0.5 - 6;
      const cam = camRef.current;
      const isLight = theme === "boardroom";
      const posMap = livePosRef.current;

      if (
        !is2D &&
        autoOrbit &&
        !orbitDragRef.current.active &&
        !nodeDragRef.current.active &&
        !superDragRef.current.active &&
        !reducedMotion
      ) {
        cam.targetYaw += dt * 0.095;
      }
      stepOrbitCamera(cam, 0.11);

      const projPt = (p: Vec3): ProjectedPoint => projectPoint(p, cam, cx, cy, dimension);

      ctx.clearRect(0, 0, w, h);

      // 1. Subtle multi-hue cosmic starfield
      if (!isLight) {
        const starColors = ["180,218,255", "255,215,150", "160,240,215", "210,225,255"];
        for (let si = 0; si < stars.length; si++) {
          const s = stars[si];
          const p = projPt(s.pos);
          if (!p.visible) continue;
          const twinkle = 0.12 + 0.15 * Math.sin(t * 0.85 + s.phase);
          ctx.fillStyle = `rgba(${starColors[si % starColors.length]}, ${(twinkle * p.fog).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, Math.max(0.5, s.size * p.scale * 0.9), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Active focus sets (supertype focus illuminates entire inheritance family!)
      const activeNodeFocus =
        hoveredNodeRef.current || (selection?.kind === "node" ? selection.label : null);
      const activeRelFocus =
        hoveredRelRef.current || (selection?.kind === "rel" ? selection.key : null);
      const activeSuperFocus =
        hoveredSuperRef.current || (selection?.kind === "supertype" ? selection.label : null);

      const litLabels = new Set<string>();
      const litSupers = new Set<string>();

      if (activeSuperFocus) {
        litSupers.add(activeSuperFocus);
        const desc = superHierarchy.descendants.get(activeSuperFocus);
        if (desc) desc.forEach((d) => litSupers.add(d));
        const st = supertypes.find((s) => s.label === activeSuperFocus);
        if (st) st.childLabels.forEach((c) => litLabels.add(c));
      } else if (activeNodeFocus) {
        litLabels.add(activeNodeFocus);
        const nt = nodeTypes.find((n) => n.label === activeNodeFocus);
        if (nt) nt.parentLabels.forEach((p) => litSupers.add(p));
        for (const se of schemaEdges) {
          if (se.rel.sourceLabel === activeNodeFocus) litLabels.add(se.rel.targetLabel);
          if (se.rel.targetLabel === activeNodeFocus) litLabels.add(se.rel.sourceLabel);
        }
      } else if (activeRelFocus) {
        const match = schemaEdges.find((se) => se.key === activeRelFocus);
        if (match) {
          litLabels.add(match.rel.sourceLabel);
          litLabels.add(match.rel.targetLabel);
        }
      }
      const hasFocus = Boolean(activeNodeFocus || activeRelFocus || activeSuperFocus);

      // Compute dynamic bounding spheres/circles bottom-up (deepest nested supertypes first)
      // so outer supertypes cleanly enclose both their direct concrete nodes and nested child supertypes.
      type SuperSphereInfo = {
        st: LabelSupertype;
        depth: number;
        center3D: Vec3;
        radius3D: number;
        proj: ProjectedPoint;
        isaPos3D: Vec3;
        isaProj: ProjectedPoint;
      };
      const superHitAnchors: Array<{
        label: string;
        lx: number;
        ly: number;
        hitR: number;
        sx: number;
        sy: number;
        screenR: number;
        depth: number;
      }> = [];
      const computedSphereByLabel = new Map<string, SuperSphereInfo>();
      const supertypesBottomUp = [...supertypes].sort(
        (a, b) => (superHierarchy.depth.get(b.label) ?? 0) - (superHierarchy.depth.get(a.label) ?? 0)
      );

      for (const st of supertypesBottomUp) {
        const depth = superHierarchy.depth.get(st.label) ?? 0;
        const directNodes = directVisualNodes.get(st.label) || [];
        const childPts =
          hierarchyMode === "venn"
            ? directNodes
                .map((nt) => posMap.get(`${st.label}::${nt.label}`))
                .filter((p): p is Vec3 => Boolean(p))
            : st.childLabels
                .map((lbl) => posMap.get(lbl))
                .filter((p): p is Vec3 => Boolean(p));

        const childSuperSpheres =
          hierarchyMode === "venn"
            ? (superHierarchy.treeChildren.get(st.label) || [])
                .map((lbl) => computedSphereByLabel.get(lbl))
                .filter((s): s is SuperSphereInfo => Boolean(s))
            : [];

        let center3D: Vec3;
        let radius3D: number;

        if (childSuperSpheres.length === 1 && childPts.length === 0) {
          // Single nested supertype inside parent: slight upward center offset keeps top headers separated
          const inner = childSuperSpheres[0];
          center3D = {
            x: inner.center3D.x,
            y: inner.center3D.y - 10,
            z: is2D ? 0 : inner.center3D.z,
          };
          radius3D = inner.radius3D + 48;
        } else if (childPts.length > 0 || childSuperSpheres.length > 0) {
          let sumX = 0,
            sumY = 0,
            sumZ = 0,
            totalW = 0;
          for (const p of childPts) {
            sumX += p.x;
            sumY += p.y;
            sumZ += p.z;
            totalW += 1;
          }
          for (const cs of childSuperSpheres) {
            const weight = Math.max(1.5, cs.radius3D / 45);
            sumX += cs.center3D.x * weight;
            sumY += cs.center3D.y * weight;
            sumZ += cs.center3D.z * weight;
            totalW += weight;
          }
          const cx3 = sumX / totalW;
          const cy3 = sumY / totalW;
          const cz3 = is2D ? 0 : sumZ / totalW;
          center3D = { x: cx3, y: cy3, z: cz3 };

          let maxExtent = superZoneRadius(childPts.length);
          for (const p of childPts) {
            const d = is2D
              ? Math.hypot(p.x - cx3, p.y - cy3)
              : Math.hypot(p.x - cx3, p.y - cy3, p.z - cz3);
            if (d + 48 > maxExtent) maxExtent = d + 48;
          }
          for (const cs of childSuperSpheres) {
            const d = is2D
              ? Math.hypot(cs.center3D.x - cx3, cs.center3D.y - cy3)
              : Math.hypot(cs.center3D.x - cx3, cs.center3D.y - cy3, cs.center3D.z - cz3);
            const needed = d + cs.radius3D + 38;
            if (needed > maxExtent) maxExtent = needed;
          }
          radius3D = maxExtent;
        } else {
          const a = superAnchors.get(st.label) || { x: 0, y: 0, z: 0 };
          center3D = { x: a.x, y: a.y, z: is2D ? 0 : a.z };
          radius3D = superZoneRadius(0);
        }

        const isaAnchor = superAnchors.get(st.label) || { x: center3D.x, y: -185, z: 0 };
        const isaPos3D: Vec3 = is2D
          ? { x: isaAnchor.x, y: isaAnchor.y, z: 0 }
          : { x: isaAnchor.x, y: isaAnchor.y, z: center3D.z * 0.45 };

        computedSphereByLabel.set(st.label, {
          st,
          depth,
          center3D,
          radius3D,
          proj: projPt(center3D),
          isaPos3D,
          isaProj: projPt(isaPos3D),
        });
      }

      const superSpheres: SuperSphereInfo[] = supertypes
        .map((st) => computedSphereByLabel.get(st.label))
        .filter((s): s is SuperSphereInfo => Boolean(s));

      // 2A. VENN MODE: Translucent 3D Cosmic Nebula / Glass Containment Shells (outermost first, inner on top)
      if (hierarchyMode === "venn") {
        const sortedShells = [...superSpheres].sort(
          (a, b) => a.depth - b.depth || b.proj.zCam - a.proj.zCam
        );
        let groupCx = 0,
          groupCy = 0,
          visCount = 0;
        for (const s of sortedShells) {
          if (!s.proj.visible || s.depth > 0) continue;
          groupCx += s.proj.sx;
          groupCy += s.proj.sy;
          visCount++;
        }
        if (visCount > 0) {
          groupCx /= visCount;
          groupCy /= visCount;
        }
        for (const sh of sortedShells) {
          if (!sh.proj.visible) continue;
          const { st, depth, center3D, radius3D, proj } = sh;
          const screenR = Math.max(46, radius3D * proj.scale);
          const isHot = !hasFocus || litSupers.has(st.label);
          const isDirect = activeSuperFocus === st.label;

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";

          // Soft translucent nebula/glass sphere fill (blends cleanly in Venn intersections & nesting!)
          const fillAlpha = isDirect ? 0.22 : isHot ? (depth > 0 ? 0.14 : 0.12) : 0.03;
          const grad = ctx.createRadialGradient(
            proj.sx - screenR * 0.22,
            proj.sy - screenR * 0.22,
            screenR * 0.08,
            proj.sx,
            proj.sy,
            screenR
          );
          grad.addColorStop(0, `${st.color}38`);
          grad.addColorStop(0.55, `${st.color}20`);
          grad.addColorStop(0.88, `${st.color}32`);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.globalAlpha = Math.min(1, fillAlpha * 3.8 * proj.fog);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(proj.sx, proj.sy, screenR, 0, Math.PI * 2);
          ctx.fill();

          // Luminous outer glass rim
          ctx.globalAlpha = isDirect ? 0.85 : isHot ? (depth > 0 ? 0.56 : 0.42) * proj.fog : 0.1 * proj.fog;
          ctx.strokeStyle = st.color;
          ctx.lineWidth = isDirect ? 2.0 : depth > 0 ? 1.35 : 1.15;
          ctx.beginPath();
          ctx.arc(proj.sx, proj.sy, screenR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          // Subtle 3D equatorial meridian ellipse only in 3D mode (2D stays a razor-clean Venn circle)
          if (!is2D) {
            draw3DOrbitalRing(
              ctx,
              cam,
              cx,
              cy,
              center3D,
              radius3D * 0.96,
              0.22,
              0.12,
              st.color,
              isDirect ? 0.42 : isHot ? 0.18 * proj.fog : 0.04,
              0.9,
              true
            );
          }

          // Place `:Supertype (abstract)` cleanly on the rim:
          // - Root containers: outward-facing rim away from cluster centroid
          // - Nested containers (depth > 0): top rim inside parent padding gap
          let headerX = proj.sx;
          let headerY = proj.sy - screenR - (depth > 0 ? 5 : 8);
          let align: CanvasTextAlign = "center";
          let baseline: CanvasTextBaseline = "bottom";
          if (depth === 0 && visCount >= 2 && is2D) {
            const dx = proj.sx - groupCx;
            const dy = proj.sy - groupCy;
            const dist = Math.hypot(dx, dy) || 1;
            const ux = dx / dist;
            const uy = dy / dist;
            if (uy > 0.15) {
              headerX = proj.sx + ux * screenR * 0.35;
              headerY = proj.sy + screenR + 10;
              align = "center";
              baseline = "top";
            } else {
              headerX = proj.sx;
              headerY = proj.sy - screenR - 10;
              align = "center";
              baseline = "bottom";
            }
          }
          superHitAnchors.push({
            label: st.label,
            lx: headerX,
            ly: headerY,
            hitR: 48,
            sx: proj.sx,
            sy: proj.sy,
            screenR,
            depth,
          });

          ctx.save();
          ctx.globalAlpha = isDirect ? 1.0 : isHot ? 0.92 : 0.22;
          ctx.font = '700 10.5px "Fira Code", monospace';
          ctx.textAlign = align;
          ctx.textBaseline = baseline;
          const hdr = st.abstract ? `:${st.label} (abstract)` : `:${st.label}`;
          ctx.lineWidth = 3;
          ctx.lineJoin = "round";
          ctx.strokeStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(2,5,13,0.92)";
          ctx.strokeText(hdr, headerX, headerY);
          ctx.fillStyle = st.color;
          ctx.fillText(hdr, headerX, headerY);
          ctx.restore();
        }
      }

      // Pre-project all concrete schema node instances (duplicated across supertypes in Venn mode!)
      const projMap = new Map<string, ProjectedPoint>();
      const copiesByLabel = new Map<string, Array<{ inst: RenderNodeInstance; pos3D: Vec3; proj: ProjectedPoint }>>();
      const projectedList: Array<{ inst: RenderNodeInstance; proj: ProjectedPoint; radius: number }> = [];
      for (const inst of renderInstances) {
        const p3 = posMap.get(inst.key) || { x: 0, y: 0, z: 0 };
        const proj = projPt(p3);
        projMap.set(inst.key, proj);
        const list = copiesByLabel.get(inst.nt.label) || [];
        list.push({ inst, pos3D: p3, proj });
        copiesByLabel.set(inst.nt.label, list);
        if (proj.visible) {
          const baseR = 11 + Math.min(4.2, Math.sqrt(Math.max(inst.nt.count, 1)) * 1.35);
          projectedList.push({
            inst,
            proj,
            radius: Math.max(5.5, baseR * proj.scale * 1.05),
          });
        }
      }

      // 2A-eq. VENN MODE: Subtle dotted `≡` equivalence links connecting duplicated multi-label node copies
      if (hierarchyMode === "venn") {
        for (const [lbl, copies] of copiesByLabel.entries()) {
          if (copies.length < 2) continue;
          const color = labelColorMap.get(lbl) || industryColor;
          const isHot = !hasFocus || activeNodeFocus === lbl || litLabels.has(lbl);
          const isDirect = activeNodeFocus === lbl;
          for (let ci = 0; ci < copies.length - 1; ci++) {
            const a = copies[ci];
            const b = copies[ci + 1];
            if (!a.proj.visible || !b.proj.visible) continue;
            const eqAlpha = isDirect ? 0.88 : isHot ? 0.38 : 0.09;

            ctx.save();
            ctx.strokeStyle = color;
            ctx.globalAlpha = eqAlpha;
            ctx.lineWidth = isDirect ? 1.6 : 1.05;
            ctx.setLineDash([3, 5]);
            ctx.beginPath();
            for (let s = 0; s <= 14; s++) {
              const pp = projPt(eval3DArc(a.pos3D, b.pos3D, is2D ? 10 : 18, s / 14));
              if (s === 0) ctx.moveTo(pp.sx, pp.sy);
              else ctx.lineTo(pp.sx, pp.sy);
            }
            ctx.stroke();
            ctx.restore();

            // Tiny crisp `≡` equivalence pill badge at midpoint
            const mid = projPt(eval3DArc(a.pos3D, b.pos3D, is2D ? 10 : 18, 0.5));
            if (mid.visible) {
              ctx.save();
              ctx.globalAlpha = isDirect ? 0.96 : isHot ? 0.68 : 0.16;
              ctx.fillStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(4,10,24,0.9)";
              ctx.strokeStyle = color;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.arc(mid.sx, mid.sy, 7.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
              ctx.font = '700 9.5px "Fira Code", monospace';
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.fillStyle = color;
              ctx.fillText("≡", mid.sx, mid.sy + 0.5);
              ctx.restore();
            }
          }
        }
      }

      // 2B. IS_A MODE: Dashed `:IS_A` inheritance filaments pointing UP to elevated supertype stars
      if (hierarchyMode === "isa") {
        const drawIsaLink = (
          from3D: Vec3,
          to3D: Vec3,
          color: string,
          isIsaHot: boolean,
          isIsaDirect: boolean
        ) => {
          const isaAlpha = isIsaDirect ? 0.92 : isIsaHot ? 0.56 : 0.1;
          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = color;
          ctx.globalAlpha = isaAlpha;
          ctx.lineWidth = isIsaDirect ? 1.8 : 1.1;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          for (let i = 0; i <= 14; i++) {
            const pp = projPt(eval3DArc(from3D, to3D, is2D ? 8 : 16, i / 14));
            if (i === 0) ctx.moveTo(pp.sx, pp.sy);
            else ctx.lineTo(pp.sx, pp.sy);
          }
          ctx.stroke();
          ctx.restore();

          const preArr = projPt(eval3DArc(from3D, to3D, is2D ? 8 : 16, 0.8));
          const tipArr = projPt(eval3DArc(from3D, to3D, is2D ? 8 : 16, 0.88));
          if (preArr.visible && tipArr.visible) {
            drawArrowhead(ctx, preArr.sx, preArr.sy, tipArr.sx, tipArr.sy, 8, color, isaAlpha, true);
          }

          if (isIsaHot) {
            const mid = projPt(eval3DArc(from3D, to3D, is2D ? 8 : 16, 0.5));
            if (mid.visible) {
              ctx.save();
              ctx.globalAlpha = Math.min(0.9, isaAlpha + 0.15);
              ctx.font = '600 8.5px "Fira Code", monospace';
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              ctx.lineWidth = 2.5;
              ctx.strokeStyle = isLight ? "rgba(244,247,252,0.9)" : "rgba(2,5,13,0.9)";
              ctx.strokeText(":IS_A", mid.sx, mid.sy);
              ctx.fillStyle = color;
              ctx.fillText(":IS_A", mid.sx, mid.sy);
              ctx.restore();
            }
          }
        };

        const nodeByLabelMap = new Map(nodeTypes.map((n) => [n.label, n]));

        for (const sh of superSpheres) {
          const { st, depth, isaPos3D, isaProj } = sh;
          if (!isaProj.visible) continue;
          const isSuperHot = !hasFocus || litSupers.has(st.label);
          const isSuperDirect = activeSuperFocus === st.label;

          // Supertype-to-supertype IS_A arrows (B -> directParent A)
          for (const parentSuperLbl of superHierarchy.directParents.get(st.label) || []) {
            const parentSh = computedSphereByLabel.get(parentSuperLbl);
            if (!parentSh || !parentSh.isaProj.visible) continue;
            const isLinkDirect =
              activeSuperFocus === st.label || activeSuperFocus === parentSuperLbl;
            const isLinkHot =
              !hasFocus || isLinkDirect || (litSupers.has(st.label) && litSupers.has(parentSuperLbl));
            drawIsaLink(isaPos3D, parentSh.isaPos3D, parentSh.st.color, isLinkHot, isLinkDirect);
          }

          // Concrete node -> direct (most-specific) supertype IS_A arrows
          const directChildSupers = superHierarchy.directChildren.get(st.label) || [];
          for (const childLbl of st.childLabels) {
            const c3 = posMap.get(childLbl);
            const cProj = projMap.get(childLbl);
            if (!c3 || !cProj?.visible) continue;
            const nt = nodeByLabelMap.get(childLbl);
            if (nt && directChildSupers.some((cs) => nt.parentLabels.includes(cs))) {
              // Avoid redundant transitive arrow; child already points to its more specific supertype
              continue;
            }
            const isLinkDirect = isSuperDirect || activeNodeFocus === childLbl;
            const isIsaHot = !hasFocus || isLinkDirect;
            drawIsaLink(c3, isaPos3D, st.color, isIsaHot, isLinkDirect);
          }

          // Render elevated abstract supertype star with outer dashed taxonomic halo
          const starR = Math.max(6.5, 11 * isaProj.scale);
          superHitAnchors.push({
            label: st.label,
            lx: isaProj.sx,
            ly: isaProj.sy,
            hitR: Math.max(20, starR + 12),
            sx: isaProj.sx,
            sy: isaProj.sy,
            screenR: starR + 10,
            depth,
          });

          if (!is2D) {
            draw3DOrbitalRing(
              ctx,
              cam,
              cx,
              cy,
              isaPos3D,
              19,
              0.65,
              t * 0.4,
              st.color,
              isSuperDirect ? 0.92 : isSuperHot ? 0.55 : 0.14,
              1.3,
              true
            );
          } else {
            ctx.save();
            ctx.strokeStyle = st.color;
            ctx.globalAlpha = isSuperDirect ? 0.92 : isSuperHot ? 0.55 : 0.14;
            ctx.lineWidth = 1.2;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.arc(isaProj.sx, isaProj.sy, starR + 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          draw3DSphere(
            ctx,
            isaProj.sx,
            isaProj.sy,
            isSuperDirect ? starR * 1.2 : starR,
            st.color,
            isSuperDirect ? 1.0 : isSuperHot ? 0.95 : 0.22,
            isLight,
            isSuperDirect ? 1.65 : 1.3,
            isSuperDirect
          );

          ctx.save();
          ctx.globalAlpha = isSuperDirect ? 1.0 : isSuperHot ? 0.96 : 0.24;
          ctx.font = '700 11px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.lineWidth = 3;
          ctx.strokeStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(2,5,13,0.92)";
          ctx.strokeText(`:${st.label}`, isaProj.sx, isaProj.sy - starR - 8);
          ctx.fillStyle = st.color;
          ctx.fillText(`:${st.label}`, isaProj.sx, isaProj.sy - starR - 8);

          const badge = st.abstract ? "«abstract»" : "«concrete»";
          ctx.font = '500 8.5px "Fira Code", monospace';
          ctx.strokeText(badge, isaProj.sx, isaProj.sy - starR - 21);
          ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
          ctx.fillText(badge, isaProj.sx, isaProj.sy - starR - 21);
          ctx.restore();
        }
      }

      projectedSupersRef.current = superHitAnchors;

      // Lookup supertype 3D spheres by label so supertype-declared relationships (e.g. (:WorkflowStep)-[:PRECEDES]->(:WorkflowStep))
      // anchor cleanly onto the Venn shell rim in Venn mode or onto the abstract star in IS_A mode!
      const superSphereByLabel = new Map(superSpheres.map((sh) => [sh.st.label, sh]));
      const superClusterCentroid3D: Vec3 =
        superSpheres.length > 0
          ? {
              x: superSpheres.reduce((acc, sh) => acc + sh.center3D.x, 0) / superSpheres.length,
              y: superSpheres.reduce((acc, sh) => acc + sh.center3D.y, 0) / superSpheres.length,
              z: is2D
                ? 0
                : superSpheres.reduce((acc, sh) => acc + sh.center3D.z, 0) / superSpheres.length,
            }
          : { x: 0, y: 0, z: 0 };
      const effectiveVennRadius = (sh: (typeof superSpheres)[number]): number =>
        is2D ? Math.max(sh.radius3D, 46 / Math.max(sh.proj.scale, 0.05)) : sh.radius3D;

      const pickCopyClosestToSuper = (
        copies: Array<{ inst: RenderNodeInstance; pos3D: Vec3; proj: ProjectedPoint }>,
        superMatch: (typeof superSpheres)[number]
      ): Vec3 | undefined => {
        if (copies.length === 0) return undefined;
        const insideCopy = copies.find((c) => c.inst.supertypeLabel === superMatch.st.label);
        if (insideCopy) return insideCopy.pos3D;
        const ref = hierarchyMode === "isa" ? superMatch.isaPos3D : superMatch.center3D;
        let best = copies[0];
        let bestD = Infinity;
        for (const c of copies) {
          const d = Math.hypot(
            c.pos3D.x - ref.x,
            c.pos3D.y - ref.y,
            is2D ? 0 : c.pos3D.z - ref.z
          );
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        return best.pos3D;
      };

      // 3. Draw Solid Domain Directed Relationship Filaments + Arrowheads + Labels
      const relHitAnchors: Array<{ key: string; lx: number; ly: number }> = [];

      for (const se of schemaEdges) {
        const { rel, key, isSelfLoop, pairIndex, pairTotal } = se;
        const superSrc = superSphereByLabel.get(rel.sourceLabel);
        const superTgt = superSphereByLabel.get(rel.targetLabel);

        let srcEndpoint: SchemaEndpoint | undefined = superSrc
          ? hierarchyMode === "venn"
            ? {
                kind: "supertype",
                container: {
                  center: superSrc.center3D,
                  radius: effectiveVennRadius(superSrc),
                },
              }
            : { kind: "node", pos: superSrc.isaPos3D }
          : undefined;
        let tgtEndpoint: SchemaEndpoint | undefined = superTgt
          ? hierarchyMode === "venn"
            ? {
                kind: "supertype",
                container: {
                  center: superTgt.center3D,
                  radius: effectiveVennRadius(superTgt),
                },
              }
            : { kind: "node", pos: superTgt.isaPos3D }
          : undefined;

        if (!srcEndpoint || !tgtEndpoint) {
          const srcCopies = copiesByLabel.get(rel.sourceLabel) || [];
          const tgtCopies = copiesByLabel.get(rel.targetLabel) || [];
          if (!srcEndpoint && !tgtEndpoint && srcCopies.length > 0 && tgtCopies.length > 0) {
            // Route once between the best pair of copies (preferring copies inside the SAME supertype container!)
            let bestS = srcCopies[0];
            let bestT = tgtCopies[0];
            let bestScore = Infinity;
            for (const sc of srcCopies) {
              for (const tc of tgtCopies) {
                const d = Math.hypot(
                  sc.pos3D.x - tc.pos3D.x,
                  sc.pos3D.y - tc.pos3D.y,
                  sc.pos3D.z - tc.pos3D.z
                );
                const sameZone =
                  sc.inst.supertypeLabel &&
                  sc.inst.supertypeLabel === tc.inst.supertypeLabel;
                const score = sameZone ? d * 0.45 : d;
                if (score < bestScore) {
                  bestScore = score;
                  bestS = sc;
                  bestT = tc;
                }
              }
            }
            srcEndpoint = { kind: "node", pos: bestS.pos3D };
            tgtEndpoint = { kind: "node", pos: bestT.pos3D };
          } else {
            if (!srcEndpoint && srcCopies.length > 0) {
              const pos = superTgt ? pickCopyClosestToSuper(srcCopies, superTgt) : srcCopies[0].pos3D;
              if (pos) srcEndpoint = { kind: "node", pos };
            }
            if (!tgtEndpoint && tgtCopies.length > 0) {
              const pos = superSrc ? pickCopyClosestToSuper(tgtCopies, superSrc) : tgtCopies[0].pos3D;
              if (pos) tgtEndpoint = { kind: "node", pos };
            }
          }
        }

        if (!srcEndpoint || !tgtEndpoint) continue;

        const resolvedEdge = isSelfLoop
          ? null
          : resolveSchemaEdgeEndpoints(srcEndpoint, tgtEndpoint, {
              is2D,
              pairIndex,
              pairTotal,
              flipCanonical: rel.sourceLabel > rel.targetLabel,
            });
        const p3S: Vec3 = resolvedEdge
          ? resolvedEdge.start
          : srcEndpoint.kind === "supertype"
            ? srcEndpoint.container.center
            : srcEndpoint.pos;
        const p3T: Vec3 = resolvedEdge
          ? resolvedEdge.end
          : tgtEndpoint.kind === "supertype"
            ? tgtEndpoint.container.center
            : tgtEndpoint.pos;

        const prS = projPt(p3S);
        const prT = projPt(p3T);
        if (!prS.visible || !prT.visible) continue;

        const srcColor = superSrc?.st.color || labelColorMap.get(rel.sourceLabel) || industryColor;
        const tgtColor = superTgt?.st.color || labelColorMap.get(rel.targetLabel) || industryColor;

        const isEdgeHot =
          !hasFocus ||
          activeRelFocus === key ||
          (activeNodeFocus !== null &&
            (rel.sourceLabel === activeNodeFocus ||
              rel.targetLabel === activeNodeFocus ||
              Boolean(rel.appliesToSubtypes?.includes(activeNodeFocus)))) ||
          (activeSuperFocus !== null &&
            (rel.sourceLabel === activeSuperFocus ||
              rel.targetLabel === activeSuperFocus ||
              (litLabels.has(rel.sourceLabel) && litLabels.has(rel.targetLabel))));
        const isDirectlySelected = activeRelFocus === key;
        const avgFog = (prS.fog + prT.fog) * 0.5;
        const edgeAlpha = isDirectlySelected ? 1.0 : isEdgeHot ? 0.85 * avgFog : 0.14 * avgFog;

        if (isSelfLoop) {
          // Sleek, generous circular arc self-loop (Bloom / Arrows.app style) anchored symmetrically
          // on the node or supertype perimeter — never a pinched teardrop.
          const isVennSuper = Boolean(superSrc && hierarchyMode === "venn");
          const isIsaSuper = Boolean(superSrc && hierarchyMode === "isa");
          const anchorCenter: Vec3 = isVennSuper
            ? superSrc!.center3D
            : isIsaSuper
              ? superSrc!.isaPos3D
              : p3S;
          const anchorRadius = isVennSuper
            ? effectiveVennRadius(superSrc!)
            : isIsaSuper
              ? 18
              : 16;

          // Compute clean outward unit normal N and orthonormal tangent T
          let nx = 0;
          let ny = -1;
          let nz = 0;
          let tx = 1;
          let ty = 0;
          let tz = 0;

          if (is2D) {
            let baseAngle = -Math.PI / 2;
            if (isVennSuper) {
              baseAngle = computeVennSelfLoopAngle2D(
                anchorCenter,
                superClusterCentroid3D,
                superSpheres.length
              );
            } else if (isIsaSuper) {
              // Clear the `:Supertype` + `«abstract»` labels above the star by bowing cleanly to the upper-left/right
              baseAngle = anchorCenter.x <= 0 ? -Math.PI * 0.82 : -Math.PI * 0.18;
            } else if (hierarchyMode === "venn") {
              // Point outward from containing supertype center when possible
              const hostCopy = (copiesByLabel.get(rel.sourceLabel) || [])[0];
              const hostSuper = hostCopy?.inst.supertypeLabel
                ? superSphereByLabel.get(hostCopy.inst.supertypeLabel)
                : undefined;
              if (hostSuper) {
                const dx = anchorCenter.x - hostSuper.center3D.x;
                const dy = anchorCenter.y - hostSuper.center3D.y;
                if (Math.hypot(dx, dy) > 6) {
                  baseAngle = Math.atan2(dy, dx);
                }
              }
            }
            const fanAngle = baseAngle + (pairIndex - (pairTotal - 1) / 2) * 0.58;
            nx = Math.cos(fanAngle);
            ny = Math.sin(fanAngle);
            nz = 0;
            tx = -ny;
            ty = nx;
            tz = 0;
          } else {
            const radLen = Math.hypot(anchorCenter.x, anchorCenter.z);
            const rx = radLen > 1 ? anchorCenter.x / radLen : 0.7;
            const rz = radLen > 1 ? anchorCenter.z / radLen : 0.7;
            const tilt = (pairIndex - (pairTotal - 1) / 2) * 0.52 + (isVennSuper ? 0.45 : 0);
            const cosT = Math.cos(tilt);
            const sinT = Math.sin(tilt);
            const rawNx = rx * 0.55 * cosT - rz * 0.55 * sinT;
            const rawNy = -0.83;
            const rawNz = rx * 0.55 * sinT + rz * 0.55 * cosT;
            const nLen = Math.hypot(rawNx, rawNy, rawNz) || 1;
            nx = rawNx / nLen;
            ny = rawNy / nLen;
            nz = rawNz / nLen;
            // Tangent perpendicular to N in the horizontal-ish plane
            const rawTx = -nz;
            const rawTy = 0;
            const rawTz = nx;
            const tLen = Math.hypot(rawTx, rawTy, rawTz) || 1;
            tx = rawTx / tLen;
            ty = rawTy / tLen;
            tz = rawTz / tLen;
          }

          // Exact circular arc intersecting host perimeter at symmetric ±halfAlpha (~38° on nodes, ~18° on Venn shells)
          const halfAlpha = isVennSuper ? 0.31 : 0.66;
          const halfChord = anchorRadius * Math.sin(halfAlpha);
          const loopRadius = isVennSuper
            ? Math.max(36, halfChord * 1.24) + pairIndex * 18
            : 27 + pairIndex * 14;
          const b = Math.sqrt(Math.max(4, loopRadius * loopRadius - halfChord * halfChord));
          const centerDist = anchorRadius * Math.cos(halfAlpha) + b;
          const loopCenter: Vec3 = {
            x: anchorCenter.x + nx * centerDist,
            y: anchorCenter.y + ny * centerDist,
            z: anchorCenter.z + nz * centerDist,
          };

          const phiEdge = Math.atan2(halfChord, b);
          const sweepHalf = Math.PI - phiEdge;
          const evalLoop = (u: number): Vec3 => {
            const phi = -sweepHalf + u * (2 * sweepHalf);
            const c = Math.cos(phi);
            const s = Math.sin(phi);
            return {
              x: loopCenter.x + loopRadius * (c * nx + s * tx),
              y: loopCenter.y + loopRadius * (c * ny + s * ty),
              z: loopCenter.z + loopRadius * (c * nz + s * tz),
            };
          };

          const steps = 36;
          const loopPts: ProjectedPoint[] = [];
          for (let i = 0; i <= steps; i++) {
            loopPts.push(projPt(evalLoop(i / steps)));
          }

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";

          if (isDirectlySelected && !isLight) {
            ctx.globalAlpha = 0.35;
            ctx.strokeStyle = "#ffd36b";
            ctx.lineWidth = 5.5;
            ctx.beginPath();
            loopPts.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(pt.sx, pt.sy);
              else ctx.lineTo(pt.sx, pt.sy);
            });
            ctx.stroke();
          }

          ctx.strokeStyle = isDirectlySelected ? "#ffd36b" : srcColor;
          ctx.globalAlpha = edgeAlpha;
          ctx.lineWidth = isDirectlySelected ? 2.4 : isEdgeHot ? 1.45 : 0.85;
          ctx.beginPath();
          loopPts.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.sx, pt.sy);
            else ctx.lineTo(pt.sx, pt.sy);
          });
          ctx.stroke();

          if (isEdgeHot && !reducedMotion) {
            const sparkU = (t * 0.45 + pairIndex * 0.27) % 1;
            const sp = projPt(evalLoop(sparkU));
            if (sp.visible) {
              ctx.globalAlpha = isDirectlySelected ? 0.98 : 0.78 * avgFog;
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(sp.sx, sp.sy, Math.max(1.6, 2.4 * sp.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();

          // Crisp directional arrowhead tangent at the return perimeter entry point
          const preTip = projPt(evalLoop(0.92));
          const tip = projPt(evalLoop(0.99));
          if (preTip.visible && tip.visible) {
            drawArrowhead(
              ctx,
              preTip.sx,
              preTip.sy,
              tip.sx,
              tip.sy,
              isDirectlySelected ? 8 : 6.5,
              isDirectlySelected ? "#ffd36b" : srcColor,
              edgeAlpha
            );
          }

          // Place `:RELATIONSHIP` cleanly outside the outer apex with generous padding
          const apexPt = projPt(evalLoop(0.5));
          const centerProj = projPt(loopCenter);
          if (apexPt.visible) {
            let outDx = apexPt.sx - centerProj.sx;
            let outDy = apexPt.sy - centerProj.sy;
            const outLen = Math.hypot(outDx, outDy);
            if (outLen > 0.5) {
              outDx /= outLen;
              outDy /= outLen;
            } else {
              outDx = 0;
              outDy = -1;
            }
            const labelPad = 17;
            const lx = apexPt.sx + outDx * labelPad;
            const ly = apexPt.sy + outDy * labelPad;
            relHitAnchors.push({ key, lx, ly });
            ctx.save();
            ctx.globalAlpha = isEdgeHot ? 0.96 : 0.22;
            ctx.font = `${isDirectlySelected ? 700 : 600} 9.5px "Fira Code", monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.lineWidth = 3;
            ctx.strokeStyle = isLight ? "rgba(244,247,252,0.9)" : "rgba(2,5,13,0.9)";
            const relDisplay = rel.cardinality ? `:${rel.type} [${rel.cardinality}]` : `:${rel.type}`;
            ctx.strokeText(relDisplay, lx, ly);
            ctx.fillStyle = isDirectlySelected ? "#ffd36b" : isLight ? "#0f172a" : "#e2f2ff";
            ctx.fillText(relDisplay, lx, ly);
            ctx.restore();
          }
          continue;
        }

        // Directed curved 3D filament between distinct node labels
        const edgeLen = Math.hypot(
          p3T.x - p3S.x,
          p3T.y - p3S.y,
          is2D ? 0 : p3T.z - p3S.z
        );
        const archNormal = resolvedEdge!.archNormal;
        const archH =
          pairTotal === 1
            ? Math.min(26, Math.max(12, edgeLen * 0.14))
            : (pairIndex - (pairTotal - 1) / 2) * Math.min(44, Math.max(24, edgeLen * 0.24));

        ctx.save();
        if (!isLight) ctx.globalCompositeOperation = "lighter";
        const grad = ctx.createLinearGradient(prS.sx, prS.sy, prT.sx, prT.sy);
        if (isDirectlySelected) {
          grad.addColorStop(0, "#ffffff");
          grad.addColorStop(0.5, "#ffd36b");
          grad.addColorStop(1, "#ffffff");
        } else {
          grad.addColorStop(0, srcColor);
          grad.addColorStop(0.5, isLight ? "#475569" : "#bae6fd");
          grad.addColorStop(1, tgtColor);
        }

        if (isDirectlySelected && !isLight) {
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = "#ffd36b";
          ctx.lineWidth = 5.5;
          ctx.beginPath();
          for (let i = 0; i <= 18; i++) {
            const pp = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, i / 18));
            if (i === 0) ctx.moveTo(pp.sx, pp.sy);
            else ctx.lineTo(pp.sx, pp.sy);
          }
          ctx.stroke();
        }

        ctx.globalAlpha = edgeAlpha;
        ctx.strokeStyle = grad;
        ctx.lineWidth = isDirectlySelected ? 2.4 : isEdgeHot ? 1.3 : 0.8;
        ctx.beginPath();
        for (let i = 0; i <= 18; i++) {
          const pp = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, i / 18));
          if (i === 0) ctx.moveTo(pp.sx, pp.sy);
          else ctx.lineTo(pp.sx, pp.sy);
        }
        ctx.stroke();

        if (isEdgeHot && !reducedMotion) {
          const sparkU = (t * 0.42 + pairIndex * 0.31) % 1;
          const sp = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, sparkU));
          if (sp.visible) {
            ctx.globalAlpha = isDirectlySelected ? 0.98 : 0.72 * avgFog;
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(sp.sx, sp.sy, Math.max(1.6, 2.4 * sp.scale), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();

        const { preT, tipT } = computeArrowheadT(edgeLen, resolvedEdge!.endOnBoundary);
        const preArr = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, preT));
        const arrTip = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, tipT));
        if (preArr.visible && arrTip.visible) {
          drawArrowhead(
            ctx,
            preArr.sx,
            preArr.sy,
            arrTip.sx,
            arrTip.sy,
            isDirectlySelected ? 8 : 6.5,
            isDirectlySelected ? "#ffd36b" : isLight ? "#0284c7" : "#bae6fd",
            edgeAlpha
          );
        }

        const midPt = projPt(evalPerpendicularArc(p3S, p3T, archNormal, archH, 0.5));
        if (midPt.visible) {
          relHitAnchors.push({ key, lx: midPt.sx, ly: midPt.sy - 6 });
          ctx.save();
          ctx.globalAlpha = isEdgeHot ? 0.95 : 0.2;
          ctx.font = `${isDirectlySelected ? 700 : 600} 9.5px "Fira Code", monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.lineWidth = 3;
          ctx.strokeStyle = isLight ? "rgba(244,247,252,0.9)" : "rgba(2,5,13,0.9)";
          const relDisplay = rel.cardinality ? `:${rel.type} [${rel.cardinality}]` : `:${rel.type}`;
          ctx.strokeText(relDisplay, midPt.sx, midPt.sy - 6);
          ctx.fillStyle = isDirectlySelected ? "#ffd36b" : isLight ? "#0f172a" : "#ccecff";
          ctx.fillText(relDisplay, midPt.sx, midPt.sy - 6);
          ctx.restore();
        }
      }

      projectedRelsRef.current = relHitAnchors;

      // 4. Painter's Algorithm Depth Sort & Additive Starlight Node Label Orbs
      projectedList.sort((a, b) => b.proj.zCam - a.proj.zCam);
      projectedNodesRef.current = projectedList;

      for (const item of projectedList) {
        const { inst, proj, radius } = item;
        const { nt, isDuplicate } = inst;
        const color = labelColorMap.get(nt.label) || industryColor;
        const isSelected = selection?.kind === "node" && selection.label === nt.label;
        const isHover = hoveredNodeRef.current === nt.label;
        const isDragged = nodeDragRef.current.active && nodeDragRef.current.key === inst.key;
        const isLit = !hasFocus || litLabels.has(nt.label);
        const isUnusedInFull = scope === "full" && !nt.usedInDemo;
        const baseAlpha =
          isSelected || isHover ? 1.0 : isLit ? Math.min(1, proj.fog + 0.16) : 0.2 * proj.fog;
        const alpha = isUnusedInFull && !isSelected && !isHover ? baseAlpha * 0.42 : baseAlpha;

        draw3DSphere(
          ctx,
          proj.sx,
          proj.sy,
          isSelected || isHover ? radius * 1.18 : isUnusedInFull ? radius * 0.86 : radius,
          color,
          alpha,
          isLight,
          isSelected || isHover || isDragged ? 1.6 : isUnusedInFull ? 0.85 : 1.18,
          isSelected || isHover || isDragged
        );

        // Subtle dashed outer ring on duplicated multi-label instances so it's unmistakable they're linked copies
        if (isDuplicate && hierarchyMode === "venn") {
          ctx.save();
          ctx.globalAlpha = isSelected || isHover ? 0.9 : alpha * 0.55;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.1;
          ctx.setLineDash([2.5, 3]);
          ctx.beginPath();
          ctx.arc(proj.sx, proj.sy, radius + 4.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        const labelBaseAlpha =
          isSelected || isHover ? 1.0 : isLit ? Math.min(0.98, proj.fog + 0.2) : 0.22;
        ctx.globalAlpha =
          isUnusedInFull && !isSelected && !isHover ? labelBaseAlpha * 0.5 : labelBaseAlpha;
        const fontSize = Math.max(
          10.5,
          Math.round(12 * Math.min(1.16, Math.max(0.88, proj.scale * 1.05)))
        );
        ctx.font = `700 ${fontSize}px "Public Sans", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const ly = proj.sy + radius + 8;
        ctx.lineWidth = 3;
        ctx.lineJoin = "round";
        ctx.strokeStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(2,5,13,0.9)";
        const titleText = isDuplicate && hierarchyMode === "venn" ? `:${nt.label} ≡` : `:${nt.label}`;
        ctx.strokeText(titleText, proj.sx, ly);
        ctx.fillStyle = isLight ? "#0b162e" : "#ffffff";
        ctx.fillText(titleText, proj.sx, ly);

        ctx.font = '500 8.8px "Fira Code", monospace';
        const meta = isUnusedInFull
          ? nt.parentLabels.length > 0
            ? `unused · ${nt.parentLabels.map((p) => `:${p}`).join(" & ")}`
            : `unused · 0 nodes`
          : isDuplicate && hierarchyMode === "venn"
            ? `${nt.parentLabels.map((p) => `:${p}`).join(" ∩ ")}`
            : nt.count > 0
              ? `${nt.properties.length} props · ${nt.count} nodes`
              : `${nt.properties.length} props`;
        ctx.strokeText(meta, proj.sx, ly + fontSize + 3);
        ctx.fillStyle = isUnusedInFull ? "rgba(148, 179, 214, 0.78)" : color;
        ctx.fillText(meta, proj.sx, ly + fontSize + 3);
        ctx.restore();
      }

      // 5. Visual editor overlays: live drag-to-connect preview & supertype drop target
      const cd = connectDragRef.current;
      if (editable && cd.active && cd.sourceLabel) {
        const endX = cd.targetLabel ? cd.targetX : cd.curX;
        const endY = cd.targetLabel ? cd.targetY : cd.curY;
        const isSelf = cd.targetLabel === cd.sourceLabel;
        ctx.save();
        ctx.strokeStyle = isSelf ? "#ffd36b" : "#5dd8ff";
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        if (isSelf) {
          ctx.arc(cd.startX, cd.startY - 26, 22, 0.3, Math.PI * 2 - 0.3);
        } else {
          ctx.moveTo(cd.startX, cd.startY);
          const mx = (cd.startX + endX) * 0.5;
          const my = (cd.startY + endY) * 0.5 - 24;
          ctx.quadraticCurveTo(mx, my, endX, endY);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (!isSelf && Math.hypot(endX - cd.startX, endY - cd.startY) > 10) {
          drawArrowhead(ctx, cd.startX, cd.startY, endX, endY, 8.5, "#5dd8ff", 0.96);
        }
        if (cd.targetLabel) {
          ctx.strokeStyle = isSelf ? "#ffd36b" : "#4fe39a";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(endX, endY, 22, 0, Math.PI * 2);
          ctx.stroke();
          const badge = isSelf
            ? `Self-loop on :${cd.sourceLabel}`
            : `Connect :${cd.sourceLabel} → :${cd.targetLabel}`;
          ctx.font = '700 10.5px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.lineWidth = 3;
          ctx.strokeStyle = isLight ? "rgba(244,247,252,0.94)" : "rgba(2,5,13,0.94)";
          ctx.strokeText(badge, endX, endY - 28);
          ctx.fillStyle = isSelf ? "#ffd36b" : "#4fe39a";
          ctx.fillText(badge, endX, endY - 28);
        }
        ctx.restore();
      }

      const sd = superDropTargetRef.current;
      const draggedLabel =
        nodeDragRef.current.active && nodeDragRef.current.label
          ? nodeDragRef.current.label
          : superDragRef.current.active && superDragRef.current.moved && superDragRef.current.label
            ? superDragRef.current.label
            : null;

      if (editable && superDragRef.current.active && superDragRef.current.moved && superDragRef.current.label) {
        const sdr = superDragRef.current;
        ctx.save();
        ctx.strokeStyle = "#b9a6ff";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(sdr.startX, sdr.startY);
        ctx.lineTo(sdr.curX, sdr.curY);
        ctx.stroke();
        ctx.setLineDash([]);
        const dragPill = `:${sdr.label}`;
        ctx.font = '700 10.5px "Fira Code", monospace';
        const pillW = ctx.measureText(dragPill).width + 14;
        ctx.fillStyle = isLight ? "rgba(244,247,252,0.95)" : "rgba(10,18,38,0.92)";
        ctx.strokeStyle = "#b9a6ff";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(sdr.curX - pillW * 0.5, sdr.curY - 11, pillW, 22, 11);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#b9a6ff";
        ctx.fillText(dragPill, sdr.curX, sdr.curY);
        ctx.restore();
      }

      if (editable && draggedLabel && sd) {
        ctx.save();
        ctx.strokeStyle = "#b9a6ff";
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(sd.sx, sd.sy, sd.radius + 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        const hint = `Drop to set :${draggedLabel} IS_A :${sd.label}`;
        ctx.font = '700 10.5px "Fira Code", monospace';
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.lineWidth = 3;
        ctx.strokeStyle = isLight ? "rgba(244,247,252,0.94)" : "rgba(2,5,13,0.94)";
        ctx.strokeText(hint, sd.sx, sd.sy - sd.radius - 14);
        ctx.fillStyle = "#b9a6ff";
        ctx.fillText(hint, sd.sx, sd.sy - sd.radius - 14);
        ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      ro?.disconnect();
    };
  }, [
    resolvedKey,
    theme,
    dimension,
    scope,
    is2D,
    industryColor,
    labelColorMap,
    nodeTypes,
    renderInstances,
    supertypes,
    superHierarchy,
    directVisualNodes,
    superAnchors,
    schemaEdges,
    selection,
    hierarchyMode,
    autoOrbit,
    reducedMotion,
    editable,
  ]);

  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: e.clientX, y: e.clientY };
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const screenToWorld = (localX: number, localY: number): Vec3 => {
    const { w, h } = sizeRef.current;
    const cx = w * 0.5;
    const cy = h * 0.5 - 6;
    const cam = camRef.current;
    const scale = cam.fov / Math.max(cam.distance, 120);
    if (is2D) {
      return {
        x: cam.target.x + (localX - cx) / scale,
        y: cam.target.y + (localY - cy) / scale,
        z: 0,
      };
    }
    const delta = screenDeltaToWorld3D(localX - cx, localY - cy, scale, cam);
    return {
      x: cam.target.x + delta.x,
      y: cam.target.y + delta.y,
      z: cam.target.z + delta.z,
    };
  };

  const hitNode = (localX: number, localY: number, excludeLabel?: string) => {
    const list = projectedNodesRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      if (excludeLabel && item.inst.nt.label === excludeLabel) continue;
      const dx = localX - item.proj.sx;
      const dy = localY - item.proj.sy;
      const hitR = Math.max(item.radius + 10, 18);
      if (dx * dx + dy * dy <= hitR * hitR) return item;
    }
    return null;
  };

  const hitRel = (localX: number, localY: number) => {
    for (const r of projectedRelsRef.current) {
      if (Math.abs(localX - r.lx) <= 46 && Math.abs(localY - r.ly) <= 13) return r;
    }
    return null;
  };

  // Prioritize inner nested supertype headers (higher depth) over outer ones
  const hitSuper = (localX: number, localY: number, excludeLabel?: string) => {
    const sorted = [...projectedSupersRef.current].sort((a, b) => b.depth - a.depth);
    for (const s of sorted) {
      if (excludeLabel && s.label === excludeLabel) continue;
      if (Math.abs(localX - s.lx) <= s.hitR && Math.abs(localY - s.ly) <= 18) return s;
    }
    return null;
  };

  // Hit-test Venn container interior (prioritizing innermost / smallest nested container)
  const hitSuperContainer = (localX: number, localY: number, excludeLabel?: string) => {
    if (hierarchyMode !== "venn") return null;
    const sorted = [...projectedSupersRef.current].sort(
      (a, b) => b.depth - a.depth || a.screenR - b.screenR
    );
    for (const s of sorted) {
      if (excludeLabel && s.label === excludeLabel) continue;
      const dx = localX - s.sx;
      const dy = localY - s.sy;
      if (dx * dx + dy * dy <= s.screenR * s.screenR) return s;
    }
    return null;
  };

  const commitInlineEdit = () => {
    if (!inlineEdit) return;
    const trimmed = inlineEdit.value.trim();
    if (!trimmed) {
      setInlineEdit(null);
      return;
    }
    let res: { ok: boolean; error?: string } | void;
    if (inlineEdit.kind === "node") {
      res = onRenameNode?.(inlineEdit.id, trimmed);
    } else if (inlineEdit.kind === "supertype") {
      res = onRenameSupertype?.(inlineEdit.id, trimmed);
    } else {
      res = onRenameRel?.(inlineEdit.id, trimmed);
    }
    if (res && !res.ok) {
      setInlineEdit((prev) => (prev ? { ...prev, error: res.error || "Invalid name" } : null));
      return;
    }
    setInlineEdit(null);
  };

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas
        ref={canvasRef}
        aria-label={`${dimension.toUpperCase()} Graph Model (${hierarchyMode.toUpperCase()}) for ${resolvedTitle}`}
        onDoubleClick={(e) => {
          if (!editable) return;
          const { x, y } = getCanvasCoords(e);
          const nh = hitNode(x, y);
          if (nh) {
            const nt = nh.inst.nt;
            const expr =
              nt.parentLabels.length > 0
                ? `${nt.label}&${nt.parentLabels.join("&")}`
                : nt.label;
            setInlineEdit({
              kind: "node",
              id: nt.label,
              value: expr,
              x: nh.proj.sx,
              y: nh.proj.sy,
            });
            return;
          }
          const sh = hitSuper(x, y);
          if (sh) {
            setInlineEdit({
              kind: "supertype",
              id: sh.label,
              value: sh.label,
              x: sh.lx,
              y: sh.ly,
            });
            return;
          }
          const rh = hitRel(x, y);
          if (rh) {
            const relObj = relTypes.find((r) => makeRelKey(r) === rh.key);
            setInlineEdit({
              kind: "rel",
              id: rh.key,
              value: relObj?.type || "",
              x: rh.lx,
              y: rh.ly,
            });
            return;
          }
          // Double-click empty canvas -> add a new node type at this position
          if (onAddNode) {
            const worldPos = screenToWorld(x, y);
            const created = onAddNode();
            if (typeof created === "string" && created) {
              pendingNewNodePosRef.current = { label: created, pos: worldPos };
            }
          }
        }}
        onMouseMove={(e) => {
          const { x, y } = getCanvasCoords(e);

          if (editable && connectDragRef.current.active) {
            connectDragRef.current.curX = x;
            connectDragRef.current.curY = y;
            const targetNode = hitNode(x, y);
            if (targetNode) {
              connectDragRef.current.targetLabel = targetNode.inst.nt.label;
              connectDragRef.current.targetX = targetNode.proj.sx;
              connectDragRef.current.targetY = targetNode.proj.sy;
            } else {
              const targetSuper = hitSuper(x, y);
              if (targetSuper) {
                connectDragRef.current.targetLabel = targetSuper.label;
                connectDragRef.current.targetX = targetSuper.lx;
                connectDragRef.current.targetY = targetSuper.ly;
              } else {
                connectDragRef.current.targetLabel = null;
              }
            }
            setCursorStyle("crosshair");
            return;
          }

          if (editable && superDragRef.current.active && superDragRef.current.label) {
            const draggedSuper = superDragRef.current.label;
            superDragRef.current.curX = x;
            superDragRef.current.curY = y;
            if (
              Math.hypot(x - superDragRef.current.startX, y - superDragRef.current.startY) > 4
            ) {
              superDragRef.current.moved = true;
            }
            if (superDragRef.current.moved) {
              const overHeader = hitSuper(x, y, draggedSuper);
              const overContainer = !overHeader ? hitSuperContainer(x, y, draggedSuper) : null;
              const overSuper = overHeader || overContainer;
              const descendants = superHierarchy.descendants.get(draggedSuper);
              const directParents = superHierarchy.directParents.get(draggedSuper) || [];
              if (
                overSuper &&
                !descendants?.has(overSuper.label) &&
                !directParents.includes(overSuper.label)
              ) {
                superDropTargetRef.current = {
                  label: overSuper.label,
                  kind: "supertype",
                  sx: overHeader ? overSuper.lx : overSuper.sx,
                  sy: overHeader ? overSuper.ly : overSuper.sy,
                  radius: overHeader ? 16 : Math.max(20, overSuper.screenR),
                };
              } else {
                superDropTargetRef.current = null;
              }
            }
            setCursorStyle("grabbing");
            return;
          }

          if (nodeDragRef.current.active && nodeDragRef.current.key) {
            const dx = e.clientX - nodeDragRef.current.lastX;
            const dy = e.clientY - nodeDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) nodeDragRef.current.moved = true;
            const cur = livePosRef.current.get(nodeDragRef.current.key);
            if (cur) {
              if (is2D) {
                const inv = 1 / Math.max(nodeDragRef.current.scaleAtNode, 0.15);
                cur.x += dx * inv;
                cur.y += dy * inv;
              } else {
                const delta3D = screenDeltaToWorld3D(
                  dx,
                  dy,
                  nodeDragRef.current.scaleAtNode,
                  camRef.current
                );
                cur.x += delta3D.x;
                cur.y += delta3D.y;
                cur.z += delta3D.z;
              }
            }
            nodeDragRef.current.lastX = e.clientX;
            nodeDragRef.current.lastY = e.clientY;

            // Detect drop onto another node or supertype to assign IS_A / supertype
            if (editable && nodeDragRef.current.moved && nodeDragRef.current.label) {
              const draggedLbl = nodeDragRef.current.label;
              const draggedNt = nodeTypes.find((n) => n.label === draggedLbl);
              const overNode = hitNode(x, y, draggedLbl);
              if (overNode) {
                superDropTargetRef.current = {
                  label: overNode.inst.nt.label,
                  kind: "node",
                  sx: overNode.proj.sx,
                  sy: overNode.proj.sy,
                  radius: overNode.radius,
                };
              } else {
                const overSuper = hitSuper(x, y);
                if (overSuper && !draggedNt?.parentLabels.includes(overSuper.label)) {
                  superDropTargetRef.current = {
                    label: overSuper.label,
                    kind: "supertype",
                    sx: overSuper.lx,
                    sy: overSuper.ly,
                    radius: 16,
                  };
                } else {
                  superDropTargetRef.current = null;
                }
              }
            }
            return;
          }

          if (orbitDragRef.current.active) {
            const dx = e.clientX - orbitDragRef.current.lastX;
            const dy = e.clientY - orbitDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) orbitDragRef.current.moved = true;
            if (is2D) {
              const scale = camRef.current.fov / Math.max(camRef.current.distance, 120);
              camRef.current.targetCenter.x -= dx / scale;
              camRef.current.targetCenter.y -= dy / scale;
            } else {
              camRef.current.targetYaw += dx * 0.0068;
              camRef.current.targetPitch = Math.max(
                -1.05,
                Math.min(1.05, camRef.current.targetPitch + dy * 0.0055)
              );
            }
            orbitDragRef.current.lastX = e.clientX;
            orbitDragRef.current.lastY = e.clientY;
            return;
          }

          const nh = hitNode(x, y);
          if (nh) {
            hoveredNodeRef.current = nh.inst.nt.label;
            hoveredRelRef.current = null;
            hoveredSuperRef.current = null;
            setCursorStyle(editable && editorTool === "connect" ? "crosshair" : "grab");
            return;
          }
          hoveredNodeRef.current = null;

          const sh = hitSuper(x, y);
          if (sh) {
            hoveredSuperRef.current = sh.label;
            hoveredRelRef.current = null;
            setCursorStyle(
              editable && editorTool === "connect"
                ? "crosshair"
                : editable
                  ? "grab"
                  : "pointer"
            );
            return;
          }
          hoveredSuperRef.current = null;

          const rh = hitRel(x, y);
          hoveredRelRef.current = rh ? rh.key : null;
          setCursorStyle(
            rh ? "pointer" : editable && editorTool === "connect" ? "crosshair" : "default"
          );
        }}
        onMouseDown={(e) => {
          if (inlineEdit) setInlineEdit(null);
          const { x, y } = getCanvasCoords(e);
          const nh = hitNode(x, y);
          const sh = !nh ? hitSuper(x, y) : null;
          setAutoOrbit(false);

          // Draw relationship in Connect tool mode or Shift+Drag from a node/supertype
          if (editable && (editorTool === "connect" || e.shiftKey) && (nh || sh)) {
            const sourceLabel = nh ? nh.inst.nt.label : sh!.label;
            const startX = nh ? nh.proj.sx : sh!.lx;
            const startY = nh ? nh.proj.sy : sh!.ly;
            connectDragRef.current = {
              active: true,
              sourceLabel,
              startX,
              startY,
              curX: x,
              curY: y,
              targetLabel: null,
              targetX: startX,
              targetY: startY,
            };
            setCursorStyle("crosshair");
            return;
          }

          if (nh) {
            nodeDragRef.current = {
              active: true,
              key: nh.inst.key,
              label: nh.inst.nt.label,
              moved: false,
              lastX: e.clientX,
              lastY: e.clientY,
              scaleAtNode: nh.proj.scale,
            };
            superDropTargetRef.current = null;
            setCursorStyle("grabbing");
            return;
          }
          if (editable && sh) {
            superDragRef.current = {
              active: true,
              label: sh.label,
              moved: false,
              startX: x,
              startY: y,
              curX: x,
              curY: y,
            };
            superDropTargetRef.current = null;
            setCursorStyle("grabbing");
            return;
          }
          orbitDragRef.current = {
            active: true,
            moved: false,
            lastX: e.clientX,
            lastY: e.clientY,
          };
          setCursorStyle("grabbing");
        }}
        onMouseUp={(e) => {
          const { x, y } = getCanvasCoords(e);

          if (editable && connectDragRef.current.active) {
            const { sourceLabel, targetLabel } = connectDragRef.current;
            connectDragRef.current.active = false;
            connectDragRef.current.sourceLabel = null;
            connectDragRef.current.targetLabel = null;
            setCursorStyle(editorTool === "connect" ? "crosshair" : "default");
            if (sourceLabel && targetLabel) {
              onConnectNodes?.(sourceLabel, targetLabel);
            }
            return;
          }

          if (superDragRef.current.active) {
            const wasClick = !superDragRef.current.moved;
            const draggedSuper = superDragRef.current.label;
            const dropTarget = superDropTargetRef.current;
            superDragRef.current.active = false;
            superDragRef.current.label = null;
            superDragRef.current.moved = false;
            superDropTargetRef.current = null;
            setCursorStyle(editable ? "grab" : "pointer");
            if (wasClick && draggedSuper) {
              onSelect({ kind: "supertype", label: draggedSuper });
            } else if (editable && draggedSuper && dropTarget) {
              if (onNestSupertype) {
                onNestSupertype(draggedSuper, dropTarget.label);
              } else {
                onSetSupertype?.(draggedSuper, dropTarget.label);
              }
            }
            return;
          }

          if (nodeDragRef.current.active) {
            const wasClick = !nodeDragRef.current.moved;
            const lbl = nodeDragRef.current.label;
            const dropTarget = superDropTargetRef.current;
            nodeDragRef.current.active = false;
            nodeDragRef.current.label = null;
            superDropTargetRef.current = null;
            setCursorStyle("grab");
            if (wasClick && lbl) {
              onSelect({ kind: "node", label: lbl });
            } else if (editable && lbl && dropTarget) {
              onSetSupertype?.(lbl, dropTarget.label);
            }
            return;
          }
          const wasBgClick = orbitDragRef.current.active && !orbitDragRef.current.moved;
          orbitDragRef.current.active = false;
          if (wasBgClick) {
            const sh = hitSuper(x, y);
            if (sh) {
              onSelect({ kind: "supertype", label: sh.label });
            } else {
              const rh = hitRel(x, y);
              onSelect(rh ? { kind: "rel", key: rh.key } : null);
            }
          }
          setCursorStyle(hitNode(x, y) ? "grab" : "default");
        }}
        onMouseLeave={() => {
          nodeDragRef.current.active = false;
          nodeDragRef.current.label = null;
          superDragRef.current.active = false;
          superDragRef.current.label = null;
          superDragRef.current.moved = false;
          connectDragRef.current.active = false;
          connectDragRef.current.sourceLabel = null;
          superDropTargetRef.current = null;
          orbitDragRef.current.active = false;
          hoveredNodeRef.current = null;
          hoveredRelRef.current = null;
          hoveredSuperRef.current = null;
          setCursorStyle("default");
        }}
        onWheel={(e) => {
          const factor = e.deltaY > 0 ? 1.09 : 0.91;
          camRef.current.targetDistance = Math.max(
            420,
            Math.min(1400, camRef.current.targetDistance * factor)
          );
        }}
        style={{ display: "block", width: "100%", height: "100%", cursor: cursorStyle }}
      />

      {/* Inline Rename Floating Input on Canvas */}
      {editable && inlineEdit && (
        <div
          className="ontology-inline-rename"
          style={{
            left: Math.max(96, Math.min(sizeRef.current.w - 96, inlineEdit.x)),
            top: Math.max(54, Math.min(sizeRef.current.h - 48, inlineEdit.y)),
          }}
        >
          <input
            autoFocus
            aria-label={`Rename ${inlineEdit.kind}`}
            value={inlineEdit.value}
            onChange={(e) =>
              setInlineEdit((prev) =>
                prev ? { ...prev, value: e.target.value, error: undefined } : null
              )
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitInlineEdit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setInlineEdit(null);
              }
            }}
            onBlur={commitInlineEdit}
            placeholder={
              inlineEdit.kind === "node"
                ? "Label or Label&Super"
                : inlineEdit.kind === "rel"
                  ? "REL_TYPE"
                  : "Supertype"
            }
          />
          {inlineEdit.error && (
            <div style={{ fontSize: 10, color: "#ff4d5e", marginTop: 3 }}>
              {inlineEdit.error}
            </div>
          )}
        </div>
      )}

      {/* Compact Top-of-Stage Schema Controls Pill with Venn | IS_A Toggle */}
      <div
        className="glass-pill"
        style={
          embedded
            ? {
                position: "absolute",
                top: 12,
                left: 12,
                zIndex: 10,
                padding: "4px 8px",
                fontSize: 11,
                flexWrap: "wrap",
              }
            : {
                position: "fixed",
                top: 114,
                left: 376,
                zIndex: 28,
                padding: "4px 8px",
                fontSize: 11,
              }
        }
      >
        <span style={{ color: "var(--accent-cyan)", fontWeight: 700 }}>
          {dimension.toUpperCase()} Graph Model
        </span>
        <div
          className="segmented"
          role="group"
          aria-label="Label hierarchy visualization mode"
          style={{ padding: 2, boxShadow: "none" }}
        >
          <button
            className={hierarchyMode === "venn" ? "active" : ""}
            style={{ padding: "2px 8px", fontSize: 10.5 }}
            onClick={() => setHierarchyMode("venn")}
            title="Translucent Venn/Euler containment shells"
          >
            Venn
          </button>
          <button
            className={hierarchyMode === "isa" ? "active" : ""}
            style={{ padding: "2px 8px", fontSize: 10.5 }}
            onClick={() => setHierarchyMode("isa")}
            title="Taxonomy :IS_A inheritance view"
          >
            IS_A
          </button>
        </div>
        {onChangeScope && (
          <div
            className="segmented"
            role="group"
            aria-label="Graph model domain scope"
            style={{ padding: 2, boxShadow: "none" }}
          >
            <button
              className={scope === "used" ? "active" : ""}
              style={{ padding: "2px 8px", fontSize: 10.5 }}
              onClick={() => onChangeScope("used")}
              title={`Used in demo (${usedNodeCount} of ${totalNodeTypes} domain node types)`}
            >
              Used
            </button>
            <button
              className={scope === "full" ? "active" : ""}
              style={{ padding: "2px 8px", fontSize: 10.5 }}
              onClick={() => onChangeScope("full")}
              title={`Full domain (${totalNodeTypes} node types in shared database)`}
            >
              Full
            </button>
          </div>
        )}
        {!is2D && (
          <button
            className={`icon-btn ${autoOrbit ? "active" : ""}`}
            style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
            onClick={() => setAutoOrbit((v) => !v)}
          >
            {autoOrbit ? "Orbit: On" : "Orbit: Off"}
          </button>
        )}
        {editable && (
          <>
            <div
              className="segmented"
              role="group"
              aria-label="Canvas editor tool"
              style={{ padding: 2, boxShadow: "none" }}
            >
              <button
                className={editorTool === "select" ? "active" : ""}
                style={{ padding: "2px 8px", fontSize: 10.5 }}
                onClick={() => setEditorTool("select")}
                title="Select, move nodes, or drag a node/supertype onto another to set IS_A (Shift+Drag to connect)"
              >
                Select
              </button>
              <button
                className={editorTool === "connect" ? "active" : ""}
                style={{ padding: "2px 8px", fontSize: 10.5 }}
                onClick={() => setEditorTool("connect")}
                title="Drag from one node type to another (or onto itself for a self-loop) to draw a relationship"
              >
                Connect
              </button>
            </div>
            {onAddNode && (
              <button
                className="icon-btn"
                style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
                onClick={() => onAddNode()}
                title="Add a new node type (or double-click empty canvas)"
              >
                + Node
              </button>
            )}
            {onAddSupertype && (
              <button
                className="icon-btn"
                style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
                onClick={() => onAddSupertype()}
                title="Add a new abstract supertype"
              >
                + Supertype
              </button>
            )}
            {selection && onRequestDelete && (
              <button
                className="icon-btn danger"
                style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
                onClick={() => onRequestDelete(selection)}
                title="Delete selected item (with confirmation)"
              >
                Delete
              </button>
            )}
          </>
        )}
        <button
          className="icon-btn"
          style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
          onClick={() => {
            camRef.current.targetYaw = 0.38;
            camRef.current.targetPitch = 0.28;
            camRef.current.targetDistance = embedded ? (is2D ? 980 : 840) : is2D ? 1120 : 900;
            camRef.current.targetCenter = { x: 0, y: embedded ? 0 : is2D ? -30 : 0, z: 0 };
            const fresh = new Map<string, Vec3>();
            for (const [lbl, p] of baseLayout.entries()) fresh.set(lbl, { ...p });
            livePosRef.current = fresh;
          }}
        >
          Reset Layout
        </button>
        {onBackToInstance && (
          <button
            className="icon-btn active"
            style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
            onClick={onBackToInstance}
          >
            Back to Graph <span className="kbd">M</span>
          </button>
        )}
      </div>
    </div>
  );
};
