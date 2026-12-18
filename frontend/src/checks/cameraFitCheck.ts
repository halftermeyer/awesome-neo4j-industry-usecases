import assert from "node:assert/strict";
import {
  BASE_MAX_CAMERA_DISTANCE,
  MIN_CAMERA_DISTANCE,
  clampCameraDistance,
  computeFitCameraView,
  computeGraphWorldBounds,
  computeMaxCameraDistance,
} from "../lib/cameraFit";
import { createOrbitCamera, project2D } from "../lib/projection3d";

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

console.log(
  "cameraFit CI check: empty + small + OpenStudyBuilder-scale bounds/projection + 3D depth + clamp"
);
console.log("  ✓ All checks passed");
