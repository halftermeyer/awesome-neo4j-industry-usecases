import type { Vec3 } from "./projection3d";

export interface SuperContainerBounds {
  center: Vec3;
  /** World-space radius of the Venn containment circle (2D) or sphere (3D). */
  radius: number;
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
