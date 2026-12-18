import type { Vec3 } from "./projection3d";

export const MIN_CAMERA_DISTANCE = 420;
export const BASE_MAX_CAMERA_DISTANCE = 1400;

export interface WorldShellBounds {
  center: Vec3;
  radius: number;
}

export interface GraphWorldBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  width: number;
  height: number;
  depth: number;
  center: Vec3;
}

export interface FitCameraView {
  targetCenter: Vec3;
  targetDistance: number;
}

export function computeGraphWorldBounds(
  positions: Iterable<Vec3>,
  shells: Iterable<WorldShellBounds> = [],
  nodeMargin = 48
): GraphWorldBounds | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let hasAny = false;

  for (const p of positions) {
    hasAny = true;
    if (p.x - nodeMargin < minX) minX = p.x - nodeMargin;
    if (p.x + nodeMargin > maxX) maxX = p.x + nodeMargin;
    if (p.y - nodeMargin < minY) minY = p.y - nodeMargin;
    if (p.y + nodeMargin > maxY) maxY = p.y + nodeMargin;
    if (p.z - nodeMargin < minZ) minZ = p.z - nodeMargin;
    if (p.z + nodeMargin > maxZ) maxZ = p.z + nodeMargin;
  }

  for (const sh of shells) {
    hasAny = true;
    const r = Math.max(0, sh.radius);
    if (sh.center.x - r < minX) minX = sh.center.x - r;
    if (sh.center.x + r > maxX) maxX = sh.center.x + r;
    if (sh.center.y - r < minY) minY = sh.center.y - r;
    if (sh.center.y + r > maxY) maxY = sh.center.y + r;
    if (sh.center.z - r < minZ) minZ = sh.center.z - r;
    if (sh.center.z + r > maxZ) maxZ = sh.center.z + r;
  }

  if (!hasAny) return null;

  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    depth: Math.max(0, maxZ - minZ),
    center: {
      x: (minX + maxX) * 0.5,
      y: (minY + maxY) * 0.5,
      z: (minZ + maxZ) * 0.5,
    },
  };
}

export function computeFitCameraView(
  bounds: GraphWorldBounds | null,
  viewportWidth: number,
  viewportHeight: number,
  fov: number,
  options: {
    is2D: boolean;
    minDistance?: number;
    paddingFactor?: number;
    fallbackDistance?: number;
    fallbackCenter?: Vec3;
  }
): FitCameraView {
  const minDistance = options.minDistance ?? MIN_CAMERA_DISTANCE;
  const paddingFactor = options.paddingFactor ?? 1.16;
  const fallbackDistance = options.fallbackDistance ?? BASE_MAX_CAMERA_DISTANCE;
  const fallbackCenter = options.fallbackCenter ?? { x: 0, y: 0, z: 0 };

  if (!bounds) {
    return {
      targetCenter: { ...fallbackCenter },
      targetDistance: fallbackDistance,
    };
  }

  const safeW = Math.max(120, viewportWidth);
  const safeH = Math.max(120, viewportHeight);
  const distX = (bounds.width * paddingFactor * fov) / safeW;
  const distY = (bounds.height * paddingFactor * fov) / safeH;
  const depthOffset = options.is2D ? 0 : bounds.depth * 0.5;
  const targetDistance = Math.max(minDistance, Math.ceil(Math.max(distX, distY) + depthOffset));

  return {
    targetCenter: { ...bounds.center },
    targetDistance,
  };
}

export function computeMaxCameraDistance(
  fitDistance: number,
  baseMaxDistance = BASE_MAX_CAMERA_DISTANCE
): number {
  if (!Number.isFinite(fitDistance) || fitDistance <= 0) {
    return baseMaxDistance;
  }
  return Math.max(baseMaxDistance, Math.ceil(fitDistance * 1.6));
}

export function clampCameraDistance(
  distance: number,
  minDistance = MIN_CAMERA_DISTANCE,
  maxDistance = BASE_MAX_CAMERA_DISTANCE
): number {
  const safeMax = Math.max(minDistance, maxDistance);
  return Math.max(minDistance, Math.min(safeMax, distance));
}
