import type { Vec3 } from "./projection3d";

export interface SuperContainerBounds {
  center: Vec3;
  /** World-space radius of the Venn containment circle (2D) or sphere (3D). */
  radius: number;
}

export interface VennShellRadiusOptions {
  collapsed: boolean;
  depth: number;
  /** Minimum screen radius (px) for root (`depth === 0`) supertype shells from visual prominence LOD. */
  rootSuperMinRadius: number;
}

/**
 * Compute the drawn screen-space radius (px) of a Venn supertype shell at
 * projection `scale` (`fov / distance`). Shared by shell rendering, edge rim
 * anchoring, self-loops, and label containment so drawn rims and edge endpoints
 * stay locked together at every zoom level.
 */
export function computeVennShellScreenRadius(
  radius3D: number,
  scale: number,
  options: VennShellRadiusOptions
): number {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 0;
  const safeRadius = Number.isFinite(radius3D) && radius3D > 0 ? radius3D : 0;
  const minShellR = options.collapsed
    ? Math.max(8, Math.min(48, 48 * safeScale * 1.6))
    : Math.max(
        options.depth === 0 ? options.rootSuperMinRadius : 6,
        Math.min(46, 46 * safeScale * 1.6)
      );
  return Math.max(minShellR, safeRadius * safeScale);
}

/**
 * Compute the world-space Venn supertype radius used for edge endpoint anchoring,
 * self-loop attachment, and internal arc clamping.
 *
 * In 2D orthographic view, converts `computeVennShellScreenRadius` back to world
 * units (`screenR / scale`) so edges terminate on the exact drawn rim even when
 * zoomed far out on large ontologies. In 3D perspective view, preserves `radius3D`.
 */
export function computeEffectiveVennWorldRadius(
  radius3D: number,
  scale: number,
  options: VennShellRadiusOptions & { is2D: boolean }
): number {
  if (!options.is2D) {
    return radius3D;
  }
  const safeScale = Number.isFinite(scale) && scale > 0 ? Math.max(scale, 1e-4) : 1;
  return computeVennShellScreenRadius(radius3D, safeScale, options) / safeScale;
}

export type SchemaEndpoint =
  | { kind: "node"; pos: Vec3 }
  | { kind: "supertype"; container: SuperContainerBounds };

export interface ResolveEdgeEndpointsOptions {
  is2D: boolean;
  pairIndex: number;
  pairTotal: number;
  /**
   * True when sourceLabel > targetLabel lexicographically, so parallel and
   * bidirectional edges between the same unordered pair share a consistent
   * canonical axis and perpendicular normal without crossing.
   */
  flipCanonical?: boolean;
}

export interface ResolvedEdgeEndpoints {
  start: Vec3;
  end: Vec3;
  /** True when `start` lies on a Venn supertype perimeter. */
  startOnBoundary: boolean;
  /** True when `end` lies on a Venn supertype perimeter. */
  endOnBoundary: boolean;
  /**
   * Unit vector perpendicular to the canonical endpoint axis (in XY for 2D,
   * or orthogonal to the axis in 3D), used to bow curved & parallel edges
   * cleanly at any angle including vertical.
   */
  archNormal: Vec3;
  /** True when a concrete node endpoint lies inside the supertype container it connects to. */
  isInternalToSupertype: boolean;
}

const EPS = 1e-4;

function normalizeVec3(v: Vec3, fallback: Vec3 = { x: 1, y: 0, z: 0 }): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len <= EPS) return { ...fallback };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function negateVec3(v: Vec3): Vec3 {
  return { x: -v.x, y: -v.y, z: -v.z };
}

/**
 * Compute a unit vector strictly perpendicular to `dir`.
 * - In 2D (`z = 0`): returns `(dir.y, -dir.x, 0)` so horizontal left-to-right
 *   edges arch upward (`-y`) and vertical edges arch sideways (`±x`).
 * - In 3D: projects the reference up-depth vector `(0, -1, 0.35)` onto the plane
 *   orthogonal to `dir`, falling back to `(1, 0, 0)` when `dir` is parallel to it.
 */
export function computePerpendicularNormal(dir: Vec3, is2D: boolean): Vec3 {
  if (is2D) {
    const u = normalizeVec3({ x: dir.x, y: dir.y, z: 0 }, { x: 1, y: 0, z: 0 });
    return { x: u.y, y: -u.x, z: 0 };
  }
  const u = normalizeVec3(dir, { x: 1, y: 0, z: 0 });
  const ref: Vec3 = { x: 0, y: -1, z: 0.35 };
  const dot = ref.x * u.x + ref.y * u.y + ref.z * u.z;
  const perp: Vec3 = {
    x: ref.x - u.x * dot,
    y: ref.y - u.y * dot,
    z: ref.z - u.z * dot,
  };
  if (Math.hypot(perp.x, perp.y, perp.z) > 1e-3) {
    return normalizeVec3(perp);
  }
  const fallbackRef: Vec3 = { x: 1, y: 0, z: 0 };
  const fDot = fallbackRef.x * u.x + fallbackRef.y * u.y + fallbackRef.z * u.z;
  return normalizeVec3({
    x: fallbackRef.x - u.x * fDot,
    y: fallbackRef.y - u.y * fDot,
    z: fallbackRef.z - u.z * fDot,
  });
}

/**
 * Intersect a ray from `container.center` toward `toward` with the container's
 * circular (2D) or spherical (3D) boundary. When `toward` coincides with
 * `container.center`, uses `fallbackDir` (defaulting to east `(1, 0, 0)` to
 * stay clear of top/bottom `:Supertype` labels).
 */
export function projectRayToSupertypeBoundary(
  container: SuperContainerBounds,
  toward: Vec3,
  is2D: boolean,
  fallbackDir: Vec3 = { x: 1, y: 0, z: 0 }
): Vec3 {
  const dx = toward.x - container.center.x;
  const dy = toward.y - container.center.y;
  const dz = is2D ? 0 : toward.z - container.center.z;
  const dir = normalizeVec3({ x: dx, y: dy, z: dz }, fallbackDir);
  return {
    x: container.center.x + dir.x * container.radius,
    y: container.center.y + dir.y * container.radius,
    z: is2D ? 0 : container.center.z + dir.z * container.radius,
  };
}

function boundaryPointInDirection(
  container: SuperContainerBounds,
  outwardDir: Vec3,
  archNormal: Vec3,
  fanTan: number,
  effectiveRadius: number,
  is2D: boolean
): Vec3 {
  const dir = normalizeVec3(
    {
      x: outwardDir.x + archNormal.x * fanTan,
      y: outwardDir.y + archNormal.y * fanTan,
      z: is2D ? 0 : outwardDir.z + archNormal.z * fanTan,
    },
    outwardDir
  );
  return {
    x: container.center.x + dir.x * effectiveRadius,
    y: container.center.y + dir.y * effectiveRadius,
    z: is2D ? 0 : container.center.z + dir.z * effectiveRadius,
  };
}

/**
 * Resolve edge start/end world points for any combination of concrete nodes and
 * Venn supertype containers:
 *  - Supertype <-> Supertype: anchors on each container's facing boundary.
 *  - Supertype <-> Outside node: anchors on the container's boundary facing the node.
 *  - Supertype <-> Inside node: anchors on the closest boundary point along the
 *    outward ray from the container center through the child node.
 *  - Parallel/bidirectional edges (`pairTotal > 1`): fans boundary attachment
 *    points symmetrically along `archNormal` so edges stay separated and never cross.
 */
export function resolveSchemaEdgeEndpoints(
  source: SchemaEndpoint,
  target: SchemaEndpoint,
  options: ResolveEdgeEndpointsOptions
): ResolvedEdgeEndpoints {
  const { is2D, pairIndex, pairTotal, flipCanonical = false } = options;
  const cS = source.kind === "supertype" ? source.container.center : source.pos;
  const cT = target.kind === "supertype" ? target.container.center : target.pos;

  const raw: Vec3 = {
    x: cT.x - cS.x,
    y: cT.y - cS.y,
    z: is2D ? 0 : cT.z - cS.z,
  };
  const dist = Math.hypot(raw.x, raw.y, raw.z);
  const uST = dist > EPS ? { x: raw.x / dist, y: raw.y / dist, z: raw.z / dist } : { x: 1, y: 0, z: 0 };
  const canonDir = flipCanonical ? negateVec3(uST) : uST;
  const archNormal = computePerpendicularNormal(canonDir, is2D);

  const offsetIndex = pairTotal > 1 ? pairIndex - (pairTotal - 1) / 2 : 0;
  const fanTan = Math.max(-0.48, Math.min(0.48, offsetIndex * 0.16));

  if (source.kind === "node" && target.kind === "node") {
    return {
      start: { x: cS.x, y: cS.y, z: is2D ? 0 : cS.z },
      end: { x: cT.x, y: cT.y, z: is2D ? 0 : cT.z },
      startOnBoundary: false,
      endOnBoundary: false,
      archNormal,
      isInternalToSupertype: false,
    };
  }

  if (source.kind === "supertype" && target.kind === "supertype") {
    const rS = source.container.radius;
    const rT = target.container.radius;
    // Nested supertype containers (one strictly inside the other): anchor on both facing rims
    // along the outward ray from the outer container's center through the inner container's center.
    const nestedSourceInTarget = dist + rS < rT - 2;
    const nestedTargetInSource = dist + rT < rS - 2;
    if (nestedSourceInTarget || nestedTargetInSource) {
      const outDir = nestedSourceInTarget
        ? dist > EPS
          ? negateVec3(uST)
          : { x: 1, y: 0, z: 0 }
        : dist > EPS
          ? uST
          : { x: 1, y: 0, z: 0 };
      const nestedArchNormal = computePerpendicularNormal(
        flipCanonical ? negateVec3(outDir) : outDir,
        is2D
      );
      const start = boundaryPointInDirection(
        source.container,
        outDir,
        nestedArchNormal,
        fanTan,
        rS,
        is2D
      );
      const end = boundaryPointInDirection(
        target.container,
        outDir,
        nestedArchNormal,
        fanTan,
        rT,
        is2D
      );
      return {
        start,
        end,
        startOnBoundary: true,
        endOnBoundary: true,
        archNormal: nestedArchNormal,
        isInternalToSupertype: true,
      };
    }

    const overlapping = dist <= rS + rT + 6;
    const effRS = overlapping ? Math.min(rS, Math.max(0, (dist - 8) * 0.5)) : rS;
    const effRT = overlapping ? Math.min(rT, Math.max(0, (dist - 8) * 0.5)) : rT;
    const start = boundaryPointInDirection(source.container, uST, archNormal, fanTan, effRS, is2D);
    const end = boundaryPointInDirection(
      target.container,
      negateVec3(uST),
      archNormal,
      fanTan,
      effRT,
      is2D
    );
    return {
      start,
      end,
      startOnBoundary: !overlapping,
      endOnBoundary: !overlapping,
      archNormal,
      isInternalToSupertype: false,
    };
  }

  if (source.kind === "supertype" && target.kind === "node") {
    const rS = source.container.radius;
    const isInternal = dist < rS - 4;
    const start = boundaryPointInDirection(source.container, uST, archNormal, fanTan, rS, is2D);
    return {
      start,
      end: { x: cT.x, y: cT.y, z: is2D ? 0 : cT.z },
      startOnBoundary: true,
      endOnBoundary: false,
      archNormal,
      isInternalToSupertype: isInternal,
    };
  }

  // source.kind === "node" && target.kind === "supertype"
  const targetContainer = (target as { kind: "supertype"; container: SuperContainerBounds }).container;
  const rT = targetContainer.radius;
  const isInternal = dist < rT - 4;
  // Ray from target.center toward source node (both when outside and when inside).
  const outDir = dist > EPS ? negateVec3(uST) : { x: 1, y: 0, z: 0 };
  const end = boundaryPointInDirection(targetContainer, outDir, archNormal, fanTan, rT, is2D);
  return {
    start: { x: cS.x, y: cS.y, z: is2D ? 0 : cS.z },
    end,
    startOnBoundary: false,
    endOnBoundary: true,
    archNormal,
    isInternalToSupertype: isInternal,
  };
}

/**
 * Evaluate a quadratic Bézier arc between `start` and `end` bowed along
 * `archNormal` by `archHeight`.
 */
export function evalPerpendicularArc(
  start: Vec3,
  end: Vec3,
  archNormal: Vec3,
  archHeight: number,
  t: number
): Vec3 {
  const mx = (start.x + end.x) * 0.5 + archNormal.x * archHeight;
  const my = (start.y + end.y) * 0.5 + archNormal.y * archHeight;
  const mz = (start.z + end.z) * 0.5 + archNormal.z * archHeight;
  const u = 1 - t;
  return {
    x: u * u * start.x + 2 * u * t * mx + t * t * end.x,
    y: u * u * start.y + 2 * u * t * my + t * t * end.y,
    z: u * u * start.z + 2 * u * t * mz + t * t * end.z,
  };
}

/**
 * Compute arrowhead sample parameters `(preT, tipT)` along `[0, 1]`.
 * - When `endOnBoundary` is true, the tip lands directly on the Venn rim (`0.995`).
 * - When `endOnBoundary` is false (target is a node orb center), stops cleanly
 *   outside `nodeClearance` world units before the center.
 */
export function computeArrowheadT(
  edgeLength: number,
  endOnBoundary: boolean,
  nodeClearance = 18
): { preT: number; tipT: number } {
  if (endOnBoundary) {
    return { preT: 0.92, tipT: 0.995 };
  }
  const safeLen = Math.max(edgeLength, 24);
  const tipT = Math.max(0.68, Math.min(0.95, 1 - nodeClearance / safeLen));
  const preT = Math.max(0.5, tipT - 0.06);
  return { preT, tipT };
}

/**
 * Compute a clean outward base angle (radians) for a 2D Venn supertype self-loop
 * so it bows outward away from the cluster centroid and clears the `:Supertype`
 * header label (placed at top `-π/2` for upper containers, bottom `+π/2` for lower).
 */
export function computeVennSelfLoopAngle2D(
  center: Vec3,
  clusterCentroid: Vec3,
  supertypeCount: number
): number {
  if (supertypeCount <= 1) {
    return -Math.PI * 0.16;
  }
  const dx = center.x - clusterCentroid.x;
  const dy = center.y - clusterCentroid.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) {
    return -Math.PI * 0.16;
  }
  let ang = Math.atan2(dy, dx);
  const uy = dy / dist;
  // Match GraphModelStage's header placement: lower circles put header at +π/2, upper at -π/2.
  const headerAng = uy > 0.15 ? Math.PI / 2 : -Math.PI / 2;
  const diff = Math.atan2(Math.sin(ang - headerAng), Math.cos(ang - headerAng));
  const minClearance = 0.58;
  if (Math.abs(diff) < minClearance) {
    const side = diff >= 0 ? 1 : -1;
    ang = headerAng + side * minClearance;
  }
  return ang;
}

function angleDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

/**
 * Compute a 2D self-loop outward angle for a concrete node so the loop and its
 * `:REL` label never overlap the node's bottom caption (`:Label` + `N props`)
 * located around `+π/2` (downward in screen coordinates).
 */
export function computeConcreteSelfLoopAngle2D(
  nodePos: Vec3,
  hostContainer: SuperContainerBounds | undefined,
  pairIndex = 0,
  pairTotal = 1
): number {
  let baseAngle = -Math.PI / 2;
  if (hostContainer) {
    const dx = nodePos.x - hostContainer.center.x;
    const dy = nodePos.y - hostContainer.center.y;
    if (Math.hypot(dx, dy) > 6) {
      baseAngle = Math.atan2(dy, dx);
    }
  }
  const bottomConeHalf = 1.12; // ~64° around +π/2 covers `:Label` and `N props` below node
  const keepClearOfCaption = (ang: number): number => {
    const dBottom = angleDiff(ang, Math.PI / 2);
    if (Math.abs(dBottom) < bottomConeHalf) {
      // Deflect to upper-right or upper-left depending on which side the preferred angle leans
      return Math.cos(ang) >= 0 ? -0.42 : -Math.PI + 0.42;
    }
    return ang;
  };
  const safeBase = keepClearOfCaption(baseAngle);
  const fanned = safeBase + (pairIndex - (pairTotal - 1) / 2) * 0.58;
  return keepClearOfCaption(fanned);
}

/**
 * Clamp a quadratic Bézier arc height so every interior sample along `[0, 1]`
 * stays cleanly inside `container` (used when both edge endpoints are inside
 * the same supertype container or an interior node connects to its own enclosing
 * supertype's inner rim).
 */
export function clampArcHeightInsideContainer(
  start: Vec3,
  end: Vec3,
  archNormal: Vec3,
  desiredArchH: number,
  container: SuperContainerBounds,
  is2D: boolean,
  margin = 6
): number {
  const maxR = Math.max(8, container.radius - margin);
  const fits = (h: number): boolean => {
    const samples = [0.15, 0.3, 0.5, 0.7, 0.85];
    for (const t of samples) {
      const pt = evalPerpendicularArc(start, end, archNormal, h, t);
      const d = is2D
        ? Math.hypot(pt.x - container.center.x, pt.y - container.center.y)
        : Math.hypot(
            pt.x - container.center.x,
            pt.y - container.center.y,
            pt.z - container.center.z
          );
      if (d > maxR) return false;
    }
    return true;
  };

  if (fits(desiredArchH)) return desiredArchH;
  if (fits(-desiredArchH)) return -desiredArchH;

  // Binary search the largest magnitude along the better-fitting sign
  const bestSign = (() => {
    const posMid = evalPerpendicularArc(start, end, archNormal, desiredArchH, 0.5);
    const negMid = evalPerpendicularArc(start, end, archNormal, -desiredArchH, 0.5);
    const dPos = is2D
      ? Math.hypot(posMid.x - container.center.x, posMid.y - container.center.y)
      : Math.hypot(
          posMid.x - container.center.x,
          posMid.y - container.center.y,
          posMid.z - container.center.z
        );
    const dNeg = is2D
      ? Math.hypot(negMid.x - container.center.x, negMid.y - container.center.y)
      : Math.hypot(
          negMid.x - container.center.x,
          negMid.y - container.center.y,
          negMid.z - container.center.z
        );
    return dNeg <= dPos ? -1 : 1;
  })();

  let lo = 0;
  let hi = Math.abs(desiredArchH);
  for (let i = 0; i < 10; i++) {
    const mid = (lo + hi) * 0.5;
    if (fits(bestSign * mid)) lo = mid;
    else hi = mid;
  }
  return bestSign * lo;
}

export interface ScreenNodeExclusion {
  sx: number;
  sy: number;
  haloR: number;
  captionMinX: number;
  captionMaxX: number;
  captionMinY: number;
  captionMaxY: number;
}

export interface ScreenContainerCircle {
  sx: number;
  sy: number;
  screenR: number;
}

export interface PlacedLabelRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Find a screen-space `(x, y)` for an edge label pill near `anchor` that avoids
 * overlapping node selection halos, node captions (`:Label`, `N props`), and
 * already-placed edge label pills, while staying inside `enclosingContainer` when provided.
 */
export function resolveEdgeLabelPosition2D(
  anchorX: number,
  anchorY: number,
  perpX: number,
  perpY: number,
  labelHalfW: number,
  labelHalfH: number,
  exclusions: readonly ScreenNodeExclusion[],
  enclosingContainer?: ScreenContainerCircle,
  placedLabels: readonly PlacedLabelRect[] = []
): { x: number; y: number } {
  const collides = (cx: number, cy: number): number => {
    let penalty = 0;
    const minX = cx - labelHalfW;
    const maxX = cx + labelHalfW;
    const minY = cy - labelHalfH;
    const maxY = cy + labelHalfH;

    for (const ex of exclusions) {
      // Closest point on label rect to node center for halo clearance
      const nearX = Math.max(minX, Math.min(ex.sx, maxX));
      const nearY = Math.max(minY, Math.min(ex.sy, maxY));
      const dist = Math.hypot(nearX - ex.sx, nearY - ex.sy);
      if (dist < ex.haloR + 5) {
        penalty += (ex.haloR + 5 - dist) * 16;
      }
      // Overlap with node caption bounding box
      const ox = Math.min(maxX, ex.captionMaxX) - Math.max(minX, ex.captionMinX);
      const oy = Math.min(maxY, ex.captionMaxY) - Math.max(minY, ex.captionMinY);
      if (ox > 0 && oy > 0) {
        penalty += (ox + oy) * 10;
      }
    }

    for (const pl of placedLabels) {
      const ox = Math.min(maxX + 4, pl.maxX) - Math.max(minX - 4, pl.minX);
      const oy = Math.min(maxY + 3, pl.maxY) - Math.max(minY - 3, pl.minY);
      if (ox > 0 && oy > 0) {
        penalty += (ox + oy) * 12;
      }
    }

    if (enclosingContainer) {
      const margin = 5;
      const maxAllowed = Math.max(8, enclosingContainer.screenR - margin);
      const corners = [
        [minX, minY],
        [maxX, minY],
        [minX, maxY],
        [maxX, maxY],
      ];
      for (const [px, py] of corners) {
        const d = Math.hypot(px - enclosingContainer.sx, py - enclosingContainer.sy);
        if (d > maxAllowed) {
          penalty += (d - maxAllowed) * 10;
        }
      }
    }
    return penalty;
  };

  const tanX = -perpY;
  const tanY = perpX;
  const offsets: Array<[number, number]> = [
    [0, -10],
    [perpX * 16, perpY * 16],
    [-perpX * 16, -perpY * 16],
    [perpX * 26, perpY * 26],
    [-perpX * 26, -perpY * 26],
    [0, -28],
    [0, -38],
    [perpX * 36, perpY * 36],
    [-perpX * 36, -perpY * 36],
    [0, 26],
    [tanX * 18 + perpX * 24, tanY * 18 + perpY * 24],
    [-tanX * 18 + perpX * 24, -tanY * 18 + perpY * 24],
    [tanX * 18 - perpX * 24, tanY * 18 - perpY * 24],
    [-tanX * 18 - perpX * 24, -tanY * 18 - perpY * 24],
    [perpX * 44, perpY * 44],
    [-perpX * 44, -perpY * 44],
  ];

  let bestX = anchorX;
  let bestY = anchorY - 10;
  let bestScore = Infinity;

  for (let i = 0; i < offsets.length; i++) {
    const cx = anchorX + offsets[i][0];
    const cy = anchorY + offsets[i][1];
    const p = collides(cx, cy) + i * 0.25;
    if (p < bestScore) {
      bestScore = p;
      bestX = cx;
      bestY = cy;
      if (p <= i * 0.25) break; // zero collision
    }
  }

  return { x: bestX, y: bestY };
}
