import assert from "node:assert/strict";
import {
  BASE_MAX_CAMERA_DISTANCE,
  MIN_CAMERA_DISTANCE,
  clampCameraDistance,
  computeFitCameraView,
  computeGraphWorldBounds,
  computeMaxCameraDistance,
  computePanTarget3D,
  computeZoomTowardCursor3D,
} from "../lib/cameraFit";
import {
  createOrbitCamera,
  project2D,
  project3D,
  screenDeltaToWorld3D,
  stepOrbitCamera,
} from "../lib/projection3d";

// 1. Empty graph
const emptyBounds = computeGraphWorldBounds([], []);
assert.equal(emptyBounds, null, "empty graph should have null bounds");
const emptyFit = computeFitCameraView(emptyBounds, 800, 600, 760, {
  is2D: true,
  fallbackDistance: 1120,
  fallbackCenter: { x: 0, y: 0, z: 0 },
});
assert.equal(emptyFit.targetDistance, 1120);
assert.deepEqual(emptyFit.targetCenter, { x: 0, y: 0, z: 0 });

// 2. Small graph preserves base max distance
const smallBounds = computeGraphWorldBounds(
  [
    { x: -120, y: -80, z: 0 },
    { x: 120, y: 80, z: 0 },
  ],
  [{ center: { x: 0, y: 0, z: 0 }, radius: 160 }]
);
assert.ok(smallBounds !== null);
const smallFit = computeFitCameraView(smallBounds, 800, 600, 760, { is2D: true });
assert.ok(smallFit.targetDistance >= MIN_CAMERA_DISTANCE);
assert.equal(
  computeMaxCameraDistance(smallFit.targetDistance),
  BASE_MAX_CAMERA_DISTANCE,
  "small graph should keep base max distance"
);

// 3. Large ontology (OpenStudyBuilder-scale: ~19,500 x 17,500 world units)
const largeBounds = computeGraphWorldBounds(
  [
    { x: -9200, y: -7900, z: 0 },
    { x: 10000, y: 9400, z: 0 },
  ],
  [
    { center: { x: -8500, y: -7200, z: 0 }, radius: 900 },
    { center: { x: 9300, y: 8600, z: 0 }, radius: 950 },
  ]
);
assert.ok(largeBounds !== null);
const vw = 760;
const vh = 680;
const fov = 760;
const largeFit = computeFitCameraView(largeBounds, vw, vh, fov, { is2D: true });
const largeMax = computeMaxCameraDistance(largeFit.targetDistance);
assert.ok(largeFit.targetDistance > 15000, "large ontology should require >15000 camera distance");
assert.ok(largeMax > largeFit.targetDistance, "max zoom distance must exceed fit distance");

// Verify all 4 corners of the large bounds project inside the viewport at largeFit
const cam = createOrbitCamera(0, 0, largeFit.targetDistance, fov);
cam.target = { ...largeFit.targetCenter };
const corners = [
  { x: largeBounds.minX, y: largeBounds.minY, z: 0 },
  { x: largeBounds.maxX, y: largeBounds.minY, z: 0 },
  { x: largeBounds.minX, y: largeBounds.maxY, z: 0 },
  { x: largeBounds.maxX, y: largeBounds.maxY, z: 0 },
];
for (const c of corners) {
  const p = project2D(c, cam, vw / 2, vh / 2);
  assert.ok(p.sx >= 0 && p.sx <= vw, `corner sx=${p.sx} must be inside [0, ${vw}]`);
  assert.ok(p.sy >= 0 && p.sy <= vh, `corner sy=${p.sy} must be inside [0, ${vh}]`);
}

// 4. 3D depth offset increases fit distance when depth > 0
const deepBounds = computeGraphWorldBounds([
  { x: -1000, y: -1000, z: -600 },
  { x: 1000, y: 1000, z: 600 },
]);
const fit2D = computeFitCameraView(deepBounds, 800, 600, 760, { is2D: true });
const fit3D = computeFitCameraView(deepBounds, 800, 600, 760, { is2D: false });
assert.ok(fit3D.targetDistance > fit2D.targetDistance, "3D fit should account for depth");

// 5. Clamp bounds
assert.equal(clampCameraDistance(100, MIN_CAMERA_DISTANCE, largeMax), MIN_CAMERA_DISTANCE);
assert.equal(clampCameraDistance(largeMax + 5000, MIN_CAMERA_DISTANCE, largeMax), largeMax);
assert.equal(
  clampCameraDistance(largeFit.targetDistance, MIN_CAMERA_DISTANCE, largeMax),
  largeFit.targetDistance
);

// 6. screenDeltaToWorld3D is the exact inverse of project3D on the target plane
{
  const cam3d = createOrbitCamera(0.62, 0.35, 1800, 760);
  cam3d.target = { x: 120, y: -45, z: 310 };
  const cx = 400;
  const cy = 300;
  const scale = cam3d.fov / cam3d.distance;
  const dx = 185;
  const dy = -112;
  const delta = screenDeltaToWorld3D(dx, dy, scale, cam3d);
  const worldPt = {
    x: cam3d.target.x + delta.x,
    y: cam3d.target.y + delta.y,
    z: cam3d.target.z + delta.z,
  };
  const proj = project3D(worldPt, cam3d, cx, cy);
  assert.ok(Math.abs(proj.sx - (cx + dx)) < 1e-6, `expected sx=${cx + dx}, got ${proj.sx}`);
  assert.ok(Math.abs(proj.sy - (cy + dy)) < 1e-6, `expected sy=${cy + dy}, got ${proj.sy}`);
  assert.ok(
    Math.abs(proj.zCam - cam3d.distance) < 1e-6,
    `expected target-plane zCam=${cam3d.distance}, got ${proj.zCam}`
  );
}

// 7. 3D zoom toward cursor keeps an off-center 3D point (with non-zero depth) anchored under cursor
{
  const cx = 480;
  const cy = 340;
  const cam3d = createOrbitCamera(0.45, 0.28, 16000, 760);
  // Near-side supertype on a large 3D XZ ring (rz << 0, where target-plane zoom would clip past it)
  const offCenterSuper = { x: -4200, y: 12, z: -7200 };
  const initialProj = project3D(offCenterSuper, cam3d, cx, cy);
  assert.ok(initialProj.visible, "off-center supertype should be visible initially");
  assert.ok(initialProj.zCam < cam3d.distance - 3000, "test point should be far in front of target plane");
  const cursorOffsetX = initialProj.sx - cx;
  const cursorOffsetY = initialProj.sy - cy;
  assert.ok(Math.hypot(cursorOffsetX, cursorOffsetY) > 100, "test point must be well off-center");

  const maxDist = 28000;
  let trackedDepth = initialProj.zCam;
  for (let i = 0; i < 30; i++) {
    const prevDist = cam3d.targetDistance;
    const next = computeZoomTowardCursor3D({
      targetCenter: cam3d.targetCenter,
      targetYaw: cam3d.targetYaw,
      targetPitch: cam3d.targetPitch,
      targetDistance: prevDist,
      fov: cam3d.fov,
      zoomFactor: 0.91,
      cursorOffsetX,
      cursorOffsetY,
      anchorDepth: trackedDepth,
      minDistance: MIN_CAMERA_DISTANCE,
      maxDistance: maxDist,
    });
    trackedDepth *= next.targetDistance / prevDist;
    cam3d.targetDistance = next.targetDistance;
    cam3d.targetCenter = next.targetCenter;
  }

  // Verify intermediate damped frames stay locked under the cursor and visible
  for (let frame = 0; frame < 8; frame++) {
    stepOrbitCamera(cam3d, 0.15);
    const midProj = project3D(offCenterSuper, cam3d, cx, cy);
    assert.ok(midProj.visible, `damped frame ${frame} must remain in front of camera`);
    assert.ok(
      Math.abs(midProj.sx - initialProj.sx) < 1e-4,
      `damped frame ${frame} sx drifted: ${midProj.sx} vs ${initialProj.sx}`
    );
    assert.ok(
      Math.abs(midProj.sy - initialProj.sy) < 1e-4,
      `damped frame ${frame} sy drifted: ${midProj.sy} vs ${initialProj.sy}`
    );
  }

  // Snap to target state and verify final anchor + visibility + magnification + 3D convergence
  cam3d.distance = cam3d.targetDistance;
  cam3d.target = { ...cam3d.targetCenter };
  const zoomedProj = project3D(offCenterSuper, cam3d, cx, cy);
  assert.ok(zoomedProj.visible, "near-side supertype must remain visible even after 30 zoom-in ticks");
  assert.ok(
    Math.abs(zoomedProj.sx - initialProj.sx) < 1e-4,
    `zoomed sx should remain anchored (${zoomedProj.sx} vs ${initialProj.sx})`
  );
  assert.ok(
    Math.abs(zoomedProj.sy - initialProj.sy) < 1e-4,
    `zoomed sy should remain anchored (${zoomedProj.sy} vs ${initialProj.sy})`
  );
  assert.ok(
    zoomedProj.scale > initialProj.scale * 10,
    "off-center supertype should be magnified >10x after 30 zoom-in ticks"
  );
  const distToSuper = Math.hypot(
    cam3d.target.x - offCenterSuper.x,
    cam3d.target.y - offCenterSuper.y,
    cam3d.target.z - offCenterSuper.z
  );
  assert.ok(
    distToSuper < 600,
    `camera target should converge close to off-center supertype in 3D (got dist=${distToSuper})`
  );

  // Zoom back out the exact inverse factor 30 times -> returns to origin target
  for (let i = 0; i < 30; i++) {
    const prevDist = cam3d.targetDistance;
    const next = computeZoomTowardCursor3D({
      targetCenter: cam3d.targetCenter,
      targetYaw: cam3d.targetYaw,
      targetPitch: cam3d.targetPitch,
      targetDistance: prevDist,
      fov: cam3d.fov,
      zoomFactor: 1 / 0.91,
      cursorOffsetX,
      cursorOffsetY,
      anchorDepth: trackedDepth,
      minDistance: MIN_CAMERA_DISTANCE,
      maxDistance: maxDist,
    });
    trackedDepth *= next.targetDistance / prevDist;
    cam3d.targetDistance = next.targetDistance;
    cam3d.targetCenter = next.targetCenter;
  }
  assert.ok(Math.abs(cam3d.targetDistance - 16000) < 1e-4, "round-trip distance should match");
  assert.ok(Math.abs(cam3d.targetCenter.x) < 1e-4, "round-trip targetCenter.x should return to 0");
  assert.ok(Math.abs(cam3d.targetCenter.y) < 1e-4, "round-trip targetCenter.y should return to 0");
  assert.ok(Math.abs(cam3d.targetCenter.z) < 1e-4, "round-trip targetCenter.z should return to 0");
}

// 8. Cursor at viewport center and clamped zoom bounds produce zero target drift
{
  const centered = computeZoomTowardCursor3D({
    targetCenter: { x: 50, y: -20, z: 30 },
    targetYaw: 0.4,
    targetPitch: 0.3,
    targetDistance: 1000,
    fov: 760,
    zoomFactor: 0.91,
    cursorOffsetX: 0,
    cursorOffsetY: 0,
    minDistance: MIN_CAMERA_DISTANCE,
    maxDistance: 5000,
  });
  assert.deepEqual(centered.targetCenter, { x: 50, y: -20, z: 30 });
  assert.equal(centered.targetDistance, 910);

  const clampedMin = computeZoomTowardCursor3D({
    targetCenter: { x: 50, y: -20, z: 30 },
    targetYaw: 0.4,
    targetPitch: 0.3,
    targetDistance: MIN_CAMERA_DISTANCE,
    fov: 760,
    zoomFactor: 0.91,
    cursorOffsetX: 250,
    cursorOffsetY: -180,
    minDistance: MIN_CAMERA_DISTANCE,
    maxDistance: 5000,
  });
  assert.deepEqual(clampedMin.targetCenter, { x: 50, y: -20, z: 30 });
  assert.equal(clampedMin.targetDistance, MIN_CAMERA_DISTANCE);
}

// 9. 3D pan shifts target-plane world points 1:1 with screen drag
{
  const cx = 480;
  const cy = 340;
  const cam3d = createOrbitCamera(0.55, 0.32, 2400, 760);
  cam3d.target = { x: 200, y: -80, z: 150 };
  cam3d.targetCenter = { ...cam3d.target };
  const before = project3D(cam3d.target, cam3d, cx, cy);
  const worldAnchor = { ...cam3d.target };
  const nextCenter = computePanTarget3D({
    targetCenter: cam3d.targetCenter,
    targetYaw: cam3d.targetYaw,
    targetPitch: cam3d.targetPitch,
    targetDistance: cam3d.targetDistance,
    fov: cam3d.fov,
    deltaX: 95,
    deltaY: -60,
  });
  cam3d.target = nextCenter;
  cam3d.targetCenter = nextCenter;
  const after = project3D(worldAnchor, cam3d, cx, cy);
  assert.ok(Math.abs(after.sx - (before.sx + 95)) < 1e-5, `pan sx mismatch: ${after.sx}`);
  assert.ok(Math.abs(after.sy - (before.sy - 60)) < 1e-5, `pan sy mismatch: ${after.sy}`);
}

console.log(
  "cameraFit CI check: empty + small + OpenStudyBuilder-scale bounds/projection + 3D depth + clamp + 3D zoom-toward-cursor + 3D pan"
);
console.log("  ✓ All checks passed");
