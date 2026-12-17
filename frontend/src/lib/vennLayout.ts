import type { SupertypeHierarchy } from "./ontologyEditorModel";
import type { Vec3 } from "./projection3d";
import type { DerivedNodeType, DerivedRelType, LabelSupertype } from "./schemaArtifacts";

export const COLLAPSED_SUPER_RADIUS = 52;

export interface RenderNodeInstance {
  key: string;
  nt: DerivedNodeType;
  supertypeLabel: string | null;
  isDuplicate: boolean;
}

export interface VennSphereBounds {
  st: LabelSupertype;
  depth: number;
  center3D: Vec3;
  radius3D: number;
  isaPos3D: Vec3;
}

export function superZoneRadius(childCount: number): number {
  if (childCount <= 1) return 72;
  if (childCount === 2) return 102;
  if (childCount === 3) return 118;
  if (childCount === 4) return 134;
  return 156;
}

/**
 * Compute concrete nodes that belong directly to each supertype's visual container
 * (excluding nodes already rendered inside any nested descendant supertype in the Venn tree).
 */
export function computeDirectVisualNodes(
  nodeTypes: DerivedNodeType[],
  supertypes: LabelSupertype[],
  hierarchy: SupertypeHierarchy
): Map<string, DerivedNodeType[]> {
  const superLabelSet = new Set(supertypes.map((s) => s.label));
  const nodeByLabel = new Map(nodeTypes.map((n) => [n.label, n]));
  const result = new Map<string, DerivedNodeType[]>();

  const collectTreeDescendants = (lbl: string): string[] => {
    const out: string[] = [];
    const stack = [...(hierarchy.treeChildren.get(lbl) || [])];
    const visited = new Set<string>();
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      out.push(cur);
      for (const nxt of hierarchy.treeChildren.get(cur) || []) {
        if (!visited.has(nxt)) stack.push(nxt);
      }
    }
    return out;
  };

  for (const st of supertypes) {
    const descendantSupers = collectTreeDescendants(st.label);
    const direct: DerivedNodeType[] = [];
    for (const lbl of st.childLabels) {
      if (superLabelSet.has(lbl)) continue;
      const nt = nodeByLabel.get(lbl);
      if (!nt) continue;
      const coveredByChildSuper = descendantSupers.some((cs) => nt.parentLabels.includes(cs));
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
export function computeVennSeparatedLayout(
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
      // Two circles of radii r0, r1 with clear gap require total width 2*r0 + gap + 2*r1
      const gap = 26;
      const totalSpan = items[0].effR * 2 + gap + items[1].effR * 2;
      const x0 = -totalSpan * 0.5 + items[0].effR;
      const x1 = totalSpan * 0.5 - items[1].effR;
      const yOff = 10;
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
        (maxEffR * 2 + 24) / (2 * Math.sin(Math.PI / items.length))
      );
      items.forEach((it, idx) => {
        const ang = -Math.PI / 6 + (idx / items.length) * Math.PI * 2;
        const pos: Vec3 = is2D
          ? { x: Math.cos(ang) * ringR, y: Math.sin(ang) * ringR + 8, z: 0 }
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
          ? 52
          : childCount === 3
            ? 62
            : childCount === 4
              ? 74
              : 90;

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
 * Merge preserved manual node positions with a newly computed `baseLayout`,
 * ensuring any newly added node inside a supertype container never overlaps
 * existing sibling nodes in that container.
 */
export function mergeVennLivePositions(
  prev: ReadonlyMap<string, Vec3>,
  baseLayout: ReadonlyMap<string, Vec3>,
  pendingNewNodePos: { label: string; pos: Vec3 } | null,
  is2D: boolean
): { next: Map<string, Vec3>; consumedPending: boolean } {
  const next = new Map<string, Vec3>();
  let consumedPending = false;
  const newKeys: Array<{ key: string; pos: Vec3 }> = [];

  for (const [k, p] of baseLayout.entries()) {
    const existing = prev.get(k);
    if (existing) {
      next.set(k, { ...existing });
    } else if (
      pendingNewNodePos &&
      !consumedPending &&
      (k === pendingNewNodePos.label || k.endsWith(`::${pendingNewNodePos.label}`))
    ) {
      next.set(k, { ...pendingNewNodePos.pos });
      consumedPending = true;
    } else {
      newKeys.push({ key: k, pos: { ...p } });
    }
  }

  const MIN_SIBLING_DIST = 76;
  const distBetween = (a: Vec3, b: Vec3) =>
    is2D ? Math.hypot(a.x - b.x, a.y - b.y) : Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  for (const { key, pos } of newKeys) {
    const sepIdx = key.indexOf("::");
    const prefix = sepIdx > 0 ? key.slice(0, sepIdx) : null;
    if (prefix && prefix !== "__standalone__") {
      const sameContainer: Vec3[] = [];
      const allPlaced: Vec3[] = [];
      for (const [ek, ep] of next.entries()) {
        allPlaced.push(ep);
        if (ek.startsWith(`${prefix}::`)) sameContainer.push(ep);
      }
      if (allPlaced.length > 0 && allPlaced.some((s) => distBetween(pos, s) < MIN_SIBLING_DIST)) {
        const refPts = sameContainer.length > 0 ? sameContainer : [pos];
        const cx = refPts.reduce((acc, s) => acc + s.x, 0) / refPts.length;
        const cy = refPts.reduce((acc, s) => acc + s.y, 0) / refPts.length;
        const cz = is2D ? 0 : refPts.reduce((acc, s) => acc + s.z, 0) / refPts.length;
        const maxRefR = refPts.reduce(
          (m, s) => Math.max(m, distBetween(s, { x: cx, y: cy, z: cz })),
          0
        );
        const orbitR = Math.max(MIN_SIBLING_DIST, maxRefR + 18);
        let bestPos: Vec3 = pos;
        let bestMinDist = -1;
        for (let i = 0; i < 16; i++) {
          const ang = -Math.PI / 2 + (i / 16) * Math.PI * 2;
          const cand: Vec3 = is2D
            ? { x: cx + Math.cos(ang) * orbitR, y: cy + Math.sin(ang) * orbitR, z: 0 }
            : { x: cx + Math.cos(ang) * orbitR, y: cy, z: cz + Math.sin(ang) * orbitR };
          const minD = allPlaced.reduce((m, s) => Math.min(m, distBetween(cand, s)), Infinity);
          if (minD > bestMinDist) {
            bestMinDist = minD;
            bestPos = cand;
          }
        }
        next.set(key, bestPos);
        continue;
      }
    }
    next.set(key, pos);
  }

  return { next, consumedPending };
}

/**
 * Compute dynamic bounding spheres/circles bottom-up (deepest nested supertypes first)
 * so outer supertypes cleanly enclose both their direct concrete nodes and nested child supertypes.
 * Pure & deterministic: depends only on schema hierarchy and node positions (never hover/selection).
 */
export function computeVennBoundingSpheres(
  supertypes: LabelSupertype[],
  hierarchy: SupertypeHierarchy,
  directVisualNodes: ReadonlyMap<string, DerivedNodeType[]>,
  posMap: ReadonlyMap<string, Vec3>,
  superAnchors: ReadonlyMap<string, Vec3>,
  hierarchyMode: "venn" | "isa",
  is2D: boolean
): Map<string, VennSphereBounds> {
  const computed = new Map<string, VennSphereBounds>();
  const supertypesBottomUp = [...supertypes].sort(
    (a, b) => (hierarchy.depth.get(b.label) ?? 0) - (hierarchy.depth.get(a.label) ?? 0)
  );

  for (const st of supertypesBottomUp) {
    const depth = hierarchy.depth.get(st.label) ?? 0;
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
        ? (hierarchy.treeChildren.get(st.label) || [])
            .map((lbl) => computed.get(lbl))
            .filter((s): s is VennSphereBounds => Boolean(s))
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

    computed.set(st.label, {
      st,
      depth,
      center3D,
      radius3D,
      isaPos3D,
    });
  }

  return computed;
}

export interface CollapsedSupertypeSummary {
  /** Maps any collapsed supertype OR descendant hidden inside one -> outermost collapsed badge label. */
  topCollapsedAncestor: Map<string, string>;
  /** Nested supertypes hidden because an ancestor supertype is collapsed. */
  hiddenSupertypes: Set<string>;
  /** Collapsed supertypes actually rendered as compact badges. */
  visibleCollapsedSupers: Set<string>;
  /** Counts displayed on each collapsed supertype badge. */
  badgeCounts: Map<string, { subtypeCount: number; edgeCount: number }>;
}

/**
 * Compute collapsed supertype visibility, ancestor folding, and badge subtype/edge counts
 * for Venn mode.
 */
export function resolveCollapsedSupertypeState(
  supertypes: readonly LabelSupertype[],
  hierarchy: SupertypeHierarchy,
  relTypes: readonly Pick<DerivedRelType, "sourceLabel" | "targetLabel">[],
  collapsedSupertypes: ReadonlySet<string>
): CollapsedSupertypeSummary {
  const topCollapsedAncestor = new Map<string, string>();
  const hiddenSupertypes = new Set<string>();
  const visibleCollapsedSupers = new Set<string>();
  const badgeCounts = new Map<string, { subtypeCount: number; edgeCount: number }>();

  if (collapsedSupertypes.size === 0) {
    return {
      topCollapsedAncestor,
      hiddenSupertypes,
      visibleCollapsedSupers,
      badgeCounts,
    };
  }

  // Walk up primaryParent chain to find the outermost collapsed ancestor for each supertype
  for (const st of supertypes) {
    let outermost: string | null = collapsedSupertypes.has(st.label) ? st.label : null;
    let cur = hierarchy.primaryParent.get(st.label) ?? null;
    const seen = new Set<string>([st.label]);
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (collapsedSupertypes.has(cur)) {
        outermost = cur;
      }
      cur = hierarchy.primaryParent.get(cur) ?? null;
    }
    if (outermost) {
      topCollapsedAncestor.set(st.label, outermost);
      if (outermost === st.label) {
        visibleCollapsedSupers.add(st.label);
      } else {
        hiddenSupertypes.add(st.label);
      }
    }
  }

  for (const badgeLbl of visibleCollapsedSupers) {
    const st = supertypes.find((s) => s.label === badgeLbl);
    if (!st) continue;
    const members = new Set<string>([badgeLbl, ...st.childLabels]);
    for (const desc of hierarchy.descendants.get(badgeLbl) || []) {
      members.add(desc);
      const dst = supertypes.find((s) => s.label === desc);
      dst?.childLabels.forEach((c) => members.add(c));
    }
    const edgeCount = relTypes.filter(
      (r) => members.has(r.sourceLabel) || members.has(r.targetLabel)
    ).length;
    badgeCounts.set(badgeLbl, {
      subtypeCount: st.childLabels.length,
      edgeCount,
    });
  }

  return {
    topCollapsedAncestor,
    hiddenSupertypes,
    visibleCollapsedSupers,
    badgeCounts,
  };
}
