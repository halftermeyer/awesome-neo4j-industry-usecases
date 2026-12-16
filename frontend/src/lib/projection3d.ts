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

  // Smooth depth-of-field fog factor (0.28 far -> 1.0 near)
  const normDepth = (zCam - (cam.distance - 420)) / 920;
  const fog = Math.max(0.24, Math.min(1.0, 1.08 - normDepth * 0.72));

  return { sx, sy, zCam, scale, fog, visible: true };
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
  // Camera down vector in world space:  (sinY * sinP, cosP, cosY * sinP)
  return {
    x: sdx * cosY + sdy * sinY * sinP,
    y: sdy * cosP,
    z: -sdx * sinY + sdy * cosY * sinP,
  };
}

/** Draw a true 3D specular-shaded crystal/plasma orb with Fresnel rim and refined volumetric halo. */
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
  if (radius < 1.5) return;
  ctx.save();
  ctx.globalAlpha = alpha;

  // Refined volumetric outer plasma bloom (compact so dense graphs stay crisp)
  const haloR = radius * (1.78 * glowBoost);
  const halo = ctx.createRadialGradient(sx, sy, radius * 0.25, sx, sy, haloR);
  halo.addColorStop(0, color);
  halo.addColorStop(0.42, `${color}48`);
  halo.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(sx, sy, haloR, 0, Math.PI * 2);
  ctx.fill();

  // 3D shaded sphere body (upper-left key light -> deep shadow terminator -> Fresnel rim)
  const specX = sx - radius * 0.34;
  const specY = sy - radius * 0.34;
  const body = ctx.createRadialGradient(specX, specY, radius * 0.08, sx, sy, radius);
  if (isLight) {
    body.addColorStop(0, "#ffffff");
    body.addColorStop(0.32, color);
    body.addColorStop(0.85, "#1e293b");
    body.addColorStop(1, color);
  } else {
    body.addColorStop(0, "#ffffff");
    body.addColorStop(0.26, color);
    body.addColorStop(0.76, "#07142b");
    body.addColorStop(1, color);
  }

  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(sx, sy, radius, 0, Math.PI * 2);
  ctx.fill();

  // Crisp Fresnel rim ring
  ctx.strokeStyle = selected ? "#ffffff" : color;
  ctx.lineWidth = selected ? 2.4 : Math.max(1.1, radius * 0.11);
  ctx.beginPath();
  ctx.arc(sx, sy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Tiny crisp specular catchlight dot
  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  ctx.beginPath();
  ctx.arc(sx - radius * 0.32, sy - radius * 0.32, Math.max(1.4, radius * 0.2), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}
