/**
 * Lightweight 60fps 3D perspective projection, spring-damped orbit camera,
 * volumetric 3D sphere shading, and curved 3D plasma arc helpers.
 * Inspired by the 3D spatial orbit & depth craft of halftermeyer/AoC-2026.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface OrbitCamera {
  yaw: number;
  pitch: number;
  distance: number;
  fov: number;
  target: Vec3;
  // Smooth damped targets for 3D fly-to & orbit inertia
  targetYaw: number;
  targetPitch: number;
  targetDistance: number;
  targetCenter: Vec3;
}

export interface ProjectedPoint {
  sx: number;
  sy: number;
  zCam: number;
  scale: number;
  fog: number; // 0 (far) .. 1 (near)
  visible: boolean;
}

export function createOrbitCamera(
  yaw = 0.48,
  pitch = 0.36,
  distance = 880,
  fov = 760
): OrbitCamera {
  return {
    yaw,
    pitch,
    distance,
    fov,
    target: { x: 0, y: 0, z: 0 },
    targetYaw: yaw,
    targetPitch: pitch,
    targetDistance: distance,
    targetCenter: { x: 0, y: 0, z: 0 },
  };
}

export function stepOrbitCamera(cam: OrbitCamera, damping = 0.12): void {
  cam.yaw += (cam.targetYaw - cam.yaw) * damping;
  cam.pitch += (cam.targetPitch - cam.pitch) * damping;
  cam.distance += (cam.targetDistance - cam.distance) * damping;
  cam.target.x += (cam.targetCenter.x - cam.target.x) * damping;
  cam.target.y += (cam.targetCenter.y - cam.target.y) * damping;
  cam.target.z += (cam.targetCenter.z - cam.target.z) * damping;
}

export function project3D(
  pt: Vec3,
  cam: OrbitCamera,
  cx: number,
  cy: number
): ProjectedPoint {
  const dx = pt.x - cam.target.x;
  const dy = pt.y - cam.target.y;
  const dz = pt.z - cam.target.z;

  const cosY = Math.cos(cam.yaw);
  const sinY = Math.sin(cam.yaw);
  const cosP = Math.cos(cam.pitch);
  const sinP = Math.sin(cam.pitch);

  // Rotate around Y (yaw)
  const rx = dx * cosY - dz * sinY;
  const rz1 = dx * sinY + dz * cosY;

  // Rotate around X (pitch)
  const ry = dy * cosP - rz1 * sinP;
  const rz = dy * sinP + rz1 * cosP;

  const zCam = rz + cam.distance;
  if (zCam <= 40) {
    return { sx: cx, sy: cy, zCam, scale: 0.01, fog: 0, visible: false };
  }

  const scale = cam.fov / zCam;
  const sx = cx + rx * scale;
  const sy = cy + ry * scale;

  // Gentle depth attenuation (keeps distant nodes crisp like neo4j.com/sitemap/#graph)
  const normDepth = (zCam - (cam.distance - 420)) / 980;
  const fog = Math.max(0.48, Math.min(1.0, 1.06 - normDepth * 0.48));

  return { sx, sy, zCam, scale, fog, visible: true };
}

export type ViewDimension = "2d" | "3d";

/** Orthographic 2D projection sharing the same OrbitCamera target (pan) and fov/distance (zoom). */
export function project2D(
  pt: Vec3,
  cam: OrbitCamera,
  cx: number,
  cy: number
): ProjectedPoint {
  const scale = cam.fov / Math.max(cam.distance, 120);
  const sx = cx + (pt.x - cam.target.x) * scale;
  const sy = cy + (pt.y - cam.target.y) * scale;
  return { sx, sy, zCam: cam.distance, scale, fog: 1.0, visible: true };
}

export function projectPoint(
  pt: Vec3,
  cam: OrbitCamera,
  cx: number,
  cy: number,
  dimension: ViewDimension
): ProjectedPoint {
  return dimension === "2d" ? project2D(pt, cam, cx, cy) : project3D(pt, cam, cx, cy);
}

/** Draw a tilted 3D holographic floor grid to ground depth perception immediately. */
export function draw3DFloorGrid(
  ctx: CanvasRenderingContext2D,
  cam: OrbitCamera,
  cx: number,
  cy: number,
  yPlane: number,
  halfSize: number,
  step: number,
  isLight: boolean
): void {
  ctx.save();
  ctx.lineWidth = 1;
  const baseColor = isLight ? "15, 29, 64" : "93, 216, 255";

  for (let i = -halfSize; i <= halfSize; i += step) {
    const isAxis = i === 0;
    const alpha = isAxis ? (isLight ? 0.14 : 0.13) : isLight ? 0.055 : 0.05;
    ctx.strokeStyle = `rgba(${baseColor}, ${alpha})`;

    // Line along Z
    const a1 = project3D({ x: i, y: yPlane, z: -halfSize }, cam, cx, cy);
    const a2 = project3D({ x: i, y: yPlane, z: halfSize }, cam, cx, cy);
    if (a1.visible && a2.visible) {
      ctx.beginPath();
      ctx.moveTo(a1.sx, a1.sy);
      ctx.lineTo(a2.sx, a2.sy);
      ctx.stroke();
    }

    // Line along X
    const b1 = project3D({ x: -halfSize, y: yPlane, z: i }, cam, cx, cy);
    const b2 = project3D({ x: halfSize, y: yPlane, z: i }, cam, cx, cy);
    if (b1.visible && b2.visible) {
      ctx.beginPath();
      ctx.moveTo(b1.sx, b1.sy);
      ctx.lineTo(b2.sx, b2.sy);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Draw a 3D circular orbital ring in any tilted plane. */
export function draw3DOrbitalRing(
  ctx: CanvasRenderingContext2D,
  cam: OrbitCamera,
  cx: number,
  cy: number,
  center: Vec3,
  radius: number,
  tiltX: number,
  tiltZ: number,
  color: string,
  alpha: number,
  lineWidth = 1.2,
  dashed = false
): void {
  const segments = 64;
  const cosX = Math.cos(tiltX);
  const sinX = Math.sin(tiltX);
  const cosZ = Math.cos(tiltZ);
  const sinZ = Math.sin(tiltZ);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([5, 6]);
  ctx.beginPath();

  let started = false;
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const lx = Math.cos(theta) * radius;
    const lz = Math.sin(theta) * radius;
    // Tilt around X then Z
    const y1 = -lz * sinX;
    const z1 = lz * cosX;
    const x2 = lx * cosZ - y1 * sinZ;
    const y2 = lx * sinZ + y1 * cosZ;

    const p = project3D(
      { x: center.x + x2, y: center.y + y2, z: center.z + z1 },
      cam,
      cx,
      cy
    );
    if (!p.visible) continue;
    if (!started) {
      ctx.moveTo(p.sx, p.sy);
      started = true;
    } else {
      ctx.lineTo(p.sx, p.sy);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** Compute a 3D quadratic bezier point between A and B arched outward for sculptural 3D depth. */
export function eval3DArc(a: Vec3, b: Vec3, archHeight: number, t: number): Vec3 {
  const mx = (a.x + b.x) * 0.5;
  const my = (a.y + b.y) * 0.5 - archHeight;
  const mz = (a.z + b.z) * 0.5 + archHeight * 0.35;
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * mx + t * t * b.x,
    y: u * u * a.y + 2 * u * t * my + t * t * b.y,
    z: u * u * a.z + 2 * u * t * mz + t * t * b.z,
  };
}

/** Convert a 2D screen-space pointer delta (dx, dy) into a 3D world-space translation on the camera-facing plane. */
export function screenDeltaToWorld3D(
  dx: number,
  dy: number,
  scaleAtNode: number,
  cam: OrbitCamera
): Vec3 {
  const invScale = 1 / Math.max(scaleAtNode, 0.15);
  const sdx = dx * invScale;
  const sdy = dy * invScale;

  const cosY = Math.cos(cam.yaw);
  const sinY = Math.sin(cam.yaw);
  const cosP = Math.cos(cam.pitch);
  const sinP = Math.sin(cam.pitch);

  // Inverse of project3D's Y-yaw then X-pitch rotation for (sdx, sdy, 0)
  // Camera right vector in world space: (cosY, 0, -sinY)
  // Camera down vector in world space:  (-sinY * sinP, cosP, -cosY * sinP)
  return {
    x: sdx * cosY - sdy * sinY * sinP,
    y: sdy * cosP,
    z: -sdx * sinY - sdy * cosY * sinP,
  };
}

/** Draw a pure additive starlight / soft-bokeh orb of light matching neo4j.com/sitemap/#graph. */
export function draw3DSphere(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  color: string,
  alpha: number,
  isLight: boolean,
  glowBoost = 1.0,
  selected = false
): void {
  if (radius < 1.2 || alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);

  if (isLight) {
    // Crisp high-contrast jewel node for Boardroom Light projector mode
    const haloR = radius * (1.85 * glowBoost);
    const halo = ctx.createRadialGradient(sx, sy, radius * 0.3, sx, sy, haloR);
    halo.addColorStop(0, `${color}55`);
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sx, sy, haloR, 0, Math.PI * 2);
    ctx.fill();

    const body = ctx.createRadialGradient(
      sx - radius * 0.25,
      sy - radius * 0.25,
      radius * 0.08,
      sx,
      sy,
      radius
    );
    body.addColorStop(0, "#ffffff");
    body.addColorStop(0.35, color);
    body.addColorStop(1, color);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(sx, sy, radius, 0, Math.PI * 2);
    ctx.fill();

    if (selected) {
      ctx.strokeStyle = "#0b162e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, radius + 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Nocturnal cosmic mode: pure additive bloom — white-hot core fading seamlessly into colored starlight
  ctx.globalCompositeOperation = "lighter";

  // 1. Wide soft bokeh outer nebula halo
  const outerR = radius * (3.1 * glowBoost);
  const outer = ctx.createRadialGradient(sx, sy, 0, sx, sy, outerR);
  outer.addColorStop(0, `${color}99`);
  outer.addColorStop(0.28, `${color}48`);
  outer.addColorStop(0.62, `${color}16`);
  outer.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(sx, sy, outerR, 0, Math.PI * 2);
  ctx.fill();

  // 2. Luminous saturated orb body (no dark outline, no hard plastic edge)
  const midR = radius * 1.25;
  const mid = ctx.createRadialGradient(sx, sy, 0, sx, sy, midR);
  mid.addColorStop(0, "#ffffff");
  mid.addColorStop(0.32, `${color}ee`);
  mid.addColorStop(0.75, `${color}66`);
  mid.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = mid;
  ctx.beginPath();
  ctx.arc(sx, sy, midR, 0, Math.PI * 2);
  ctx.fill();

  // 3. Pure white-hot pinpoint star core
  const coreR = Math.max(1.5, radius * (selected ? 0.62 : 0.46));
  const core = ctx.createRadialGradient(sx, sy, 0, sx, sy, coreR);
  core.addColorStop(0, "#ffffff");
  core.addColorStop(0.6, "rgba(255,255,255,0.85)");
  core.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(sx, sy, coreR, 0, Math.PI * 2);
  ctx.fill();

  // Subtle crisp halo ring only when explicitly selected or hovered
  if (selected) {
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(sx, sy, radius * 1.65, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}
