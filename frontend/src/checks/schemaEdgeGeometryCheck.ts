/**
 * CI check: verifies Venn supercategory perimeter edge anchoring, parallel/bidirectional
 * fan separation, internal node-to-supertype anchoring, perpendicular arc bowing,
 * arrowhead placement, and outward 2D Venn self-loop angles.
 *
 * Run: npx tsx src/checks/schemaEdgeGeometryCheck.ts
 * Exits 0 on success, 1 on failure.
 */

import type { Vec3 } from "../lib/projection3d";
import {
  clampArcHeightInsideContainer,
  computeArrowheadT,
  computeConcreteSelfLoopAngle2D,
  computeEffectiveVennWorldRadius,
  computePerpendicularNormal,
  computeVennSelfLoopAngle2D,
  computeVennShellScreenRadius,
  evalPerpendicularArc,
  projectRayToSupertypeBoundary,
  resolveEdgeLabelPosition2D,
  resolveSchemaEdgeEndpoints,
} from "../lib/schemaEdgeGeometry";

const errors: string[] = [];

function assert(cond: boolean, message: string): void {
  if (!cond) errors.push(message);
}

function approx(a: number, b: number, eps = 1e-5): boolean {
  return Math.abs(a - b) <= eps;
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

// 1. Supertype <-> Supertype (2D horizontal, vertical, diagonal + 3D)
{
  const src = { center: { x: -200, y: 0, z: 0 }, radius: 98 };
  const tgt = { center: { x: 200, y: 0, z: 0 }, radius: 72 };
  const res = resolveSchemaEdgeEndpoints(
    { kind: "supertype", container: src },
    { kind: "supertype", container: tgt },
    { is2D: true, pairIndex: 0, pairTotal: 1 }
  );
  assert(res.startOnBoundary && res.endOnBoundary, "Super-to-super must mark both endpoints on boundary");
  assert(!res.isInternalToSupertype, "Super-to-super must not be marked internal");
  assert(approx(dist3(res.start, src.center), src.radius), "Super-to-super start must lie on source perimeter");
  assert(approx(dist3(res.end, tgt.center), tgt.radius), "Super-to-super end must lie on target perimeter");
  assert(approx(res.start.x, -102) && approx(res.start.y, 0), "Horizontal super-to-super start should face east, not north pole");
  assert(approx(res.end.x, 128) && approx(res.end.y, 0), "Horizontal super-to-super end should face west, not north pole");

  // 3D sphere-to-sphere
  const src3 = { center: { x: 0, y: 0, z: 0 }, radius: 100 };
  const tgt3 = { center: { x: 300, y: -120, z: 240 }, radius: 80 };
  const res3 = resolveSchemaEdgeEndpoints(
    { kind: "supertype", container: src3 },
    { kind: "supertype", container: tgt3 },
    { is2D: false, pairIndex: 0, pairTotal: 1 }
  );
  assert(approx(dist3(res3.start, src3.center), src3.radius), "3D super-to-super start must lie on source sphere");
  assert(approx(dist3(res3.end, tgt3.center), tgt3.radius), "3D super-to-super end must lie on target sphere");
  const axis3 = { x: tgt3.center.x - src3.center.x, y: tgt3.center.y - src3.center.y, z: tgt3.center.z - src3.center.z };
  assert(
    dot3(
      { x: res3.start.x - src3.center.x, y: res3.start.y - src3.center.y, z: res3.start.z - src3.center.z },
      axis3
    ) > 0,
    "3D super-to-super start must face target"
  );
  assert(
    dot3(
      { x: res3.end.x - tgt3.center.x, y: res3.end.y - tgt3.center.y, z: res3.end.z - tgt3.center.z },
      axis3
    ) < 0,
    "3D super-to-super end must face source"
  );
}

// 2. Supertype <-> Outside Concrete Node in all 4 cardinal directions (proves no north-pole bunching)
{
  const superBox = { center: { x: 10, y: 20, z: 0 }, radius: 100 };
  const targets: Array<{ name: string; pos: Vec3; expected: Vec3 }> = [
    { name: "east", pos: { x: 310, y: 20, z: 0 }, expected: { x: 110, y: 20, z: 0 } },
    { name: "south", pos: { x: 10, y: 320, z: 0 }, expected: { x: 10, y: 120, z: 0 } },
    { name: "west", pos: { x: -290, y: 20, z: 0 }, expected: { x: -90, y: 20, z: 0 } },
    { name: "north", pos: { x: 10, y: -280, z: 0 }, expected: { x: 10, y: -80, z: 0 } },
  ];
  for (const t of targets) {
    const out = resolveSchemaEdgeEndpoints(
      { kind: "supertype", container: superBox },
      { kind: "node", pos: t.pos },
      { is2D: true, pairIndex: 0, pairTotal: 1 }
    );
    assert(
      out.startOnBoundary && !out.endOnBoundary && !out.isInternalToSupertype,
      `Super->node (${t.name}) flags mismatch`
    );
    assert(
      approx(out.start.x, t.expected.x) && approx(out.start.y, t.expected.y),
      `Super->node (${t.name}) expected (${t.expected.x},${t.expected.y}), got (${out.start.x},${out.start.y})`
    );

    const inc = resolveSchemaEdgeEndpoints(
      { kind: "node", pos: t.pos },
      { kind: "supertype", container: superBox },
      { is2D: true, pairIndex: 0, pairTotal: 1 }
    );
    assert(
      !inc.startOnBoundary && inc.endOnBoundary && !inc.isInternalToSupertype,
      `Node->super (${t.name}) flags mismatch`
    );
    assert(
      approx(inc.end.x, t.expected.x) && approx(inc.end.y, t.expected.y),
      `Node->super (${t.name}) expected (${t.expected.x},${t.expected.y}), got (${inc.end.x},${inc.end.y})`
    );
  }
}

// 3. Concrete Node INSIDE Supertype <-> its own Supertype (e.g. (SoftwareAgent)-[:AUDITS]->(Agent))
{
  const agent = { center: { x: 0, y: -200, z: 0 }, radius: 98 };
  const softwareAgent = { x: 0, y: -152, z: 0 }; // 48px south of center, inside Agent
  const audits = resolveSchemaEdgeEndpoints(
    { kind: "node", pos: softwareAgent },
    { kind: "supertype", container: agent },
    { is2D: true, pairIndex: 0, pairTotal: 1 }
  );
  assert(audits.isInternalToSupertype, "Node inside supertype must set isInternalToSupertype");
  assert(!audits.startOnBoundary && audits.endOnBoundary, "Internal node->super must end on boundary");
  assert(approx(dist3(audits.end, agent.center), agent.radius), "Internal node->super end must lie on rim");
  assert(
    approx(audits.end.x, 0) && approx(audits.end.y, -102),
    `Internal node->super should attach to nearest rim (0,-102), got (${audits.end.x},${audits.end.y})`
  );

  // Coincident center fallback (1-child container where child is at exact center)
  const singleCenter = resolveSchemaEdgeEndpoints(
    { kind: "node", pos: { ...agent.center } },
    { kind: "supertype", container: agent },
    { is2D: true, pairIndex: 0, pairTotal: 1 }
  );
  assert(singleCenter.isInternalToSupertype, "Center node->super must be internal");
  assert(
    approx(dist3(singleCenter.end, agent.center), agent.radius) &&
      approx(singleCenter.end.x, agent.center.x + agent.radius) &&
      approx(singleCenter.end.y, agent.center.y),
    "Center node->super fallback should attach to east rim, avoiding north/south labels"
  );

  // Reverse direction: Supertype -> inside node
  const rev = resolveSchemaEdgeEndpoints(
    { kind: "supertype", container: agent },
    { kind: "node", pos: softwareAgent },
    { is2D: true, pairIndex: 0, pairTotal: 1 }
  );
  assert(rev.isInternalToSupertype && rev.startOnBoundary && !rev.endOnBoundary, "Super->internal node flags mismatch");
  assert(approx(rev.start.x, 0) && approx(rev.start.y, -102), "Super->internal node should start on nearest rim");
}

// 4. Parallel & Bidirectional edges fan cleanly along container perimeter without crossing
{
  const sA = { center: { x: -220, y: 0, z: 0 }, radius: 100 };
  const sB = { center: { x: 220, y: 0, z: 0 }, radius: 100 };
  // Edge 0: A -> B (flipCanonical = false), Edge 1: B -> A (flipCanonical = true)
  const e0 = resolveSchemaEdgeEndpoints(
    { kind: "supertype", container: sA },
    { kind: "supertype", container: sB },
    { is2D: true, pairIndex: 0, pairTotal: 2, flipCanonical: false }
  );
  const e1 = resolveSchemaEdgeEndpoints(
    { kind: "supertype", container: sB },
    { kind: "supertype", container: sA },
    { is2D: true, pairIndex: 1, pairTotal: 2, flipCanonical: true }
  );
  assert(approx(dist3(e0.start, sA.center), sA.radius), "Parallel e0 start must stay on sA rim");
  assert(approx(dist3(e0.end, sB.center), sB.radius), "Parallel e0 end must stay on sB rim");
  assert(approx(dist3(e1.start, sB.center), sB.radius), "Parallel e1 start must stay on sB rim");
  assert(approx(dist3(e1.end, sA.center), sA.radius), "Parallel e1 end must stay on sA rim");
  // e0 stays on one side of y=0, e1 stays on the opposite side of y=0 (no crossing!)
  assert(
    Math.sign(e0.start.y) === Math.sign(e0.end.y) && e0.start.y !== 0,
    "Parallel e0 start & end must stay on same side of axis"
  );
  assert(
    Math.sign(e1.start.y) === Math.sign(e1.end.y) && Math.sign(e1.start.y) === -Math.sign(e0.start.y),
    "Bidirectional e1 must stay on opposite side of axis from e0 without crossing"
  );
  assert(
    approx(e0.archNormal.x, e1.archNormal.x) && approx(e0.archNormal.y, e1.archNormal.y),
    "Bidirectional edges with canonical flip must share identical archNormal"
  );
}

// 5. Vertical perpendicular arc bowing + arrowhead placement
{
  const a: Vec3 = { x: 0, y: 0, z: 0 };
  const b: Vec3 = { x: 0, y: 200, z: 0 };
  const n = computePerpendicularNormal({ x: 0, y: 1, z: 0 }, true);
  assert(approx(Math.abs(n.x), 1) && approx(n.y, 0), "2D vertical edge archNormal must point horizontally");
  const mid = evalPerpendicularArc(a, b, n, 30, 0.5);
  assert(Math.abs(mid.x) > 10 && approx(mid.y, 100), "Vertical edge arc must bow sideways instead of collapsing");
  const startPt = evalPerpendicularArc(a, b, n, 30, 0);
  const endPt = evalPerpendicularArc(a, b, n, 30, 1);
  assert(approx(dist3(startPt, a), 0) && approx(dist3(endPt, b), 0), "Arc endpoints at t=0,1 must match start,end");

  const boundaryArr = computeArrowheadT(240, true);
  assert(boundaryArr.tipT >= 0.99 && boundaryArr.preT < boundaryArr.tipT, "Boundary arrowhead tip must land on rim");
  const nodeArr = computeArrowheadT(240, false);
  assert(nodeArr.tipT < 0.96 && nodeArr.tipT > 0.85, "Node arrowhead tip must stop cleanly outside node orb");
}

// 6. Overlapping Venn containers never invert edge direction
{
  const sA = { center: { x: 0, y: 0, z: 0 }, radius: 100 };
  const sB = { center: { x: 60, y: 0, z: 0 }, radius: 100 };
  const res = resolveSchemaEdgeEndpoints(
    { kind: "supertype", container: sA },
    { kind: "supertype", container: sB },
    { is2D: true, pairIndex: 0, pairTotal: 1 }
  );
  assert(res.end.x >= res.start.x, "Overlapping containers must not invert edge direction");
}

// 7. 2D Venn self-loop angles on a 9-supertype ring point outward & clear :Supertype headers
{
  const count = 9;
  const ringR = 420;
  const centroid: Vec3 = { x: 0, y: 12, z: 0 };
  for (let i = 0; i < count; i++) {
    const theta = (i / count) * Math.PI * 2 - Math.PI / 2;
    const center: Vec3 = {
      x: Math.cos(theta) * ringR,
      y: Math.sin(theta) * ringR * 0.86 + 12,
      z: 0,
    };
    const loopAng = computeVennSelfLoopAngle2D(center, centroid, count);
    const outX = center.x - centroid.x;
    const outY = center.y - centroid.y;
    const outLen = Math.hypot(outX, outY);
    const outwardDot = (Math.cos(loopAng) * outX + Math.sin(loopAng) * outY) / outLen;
    assert(outwardDot > 0.65, `Ring supertype ${i} self-loop must point outward (dot=${outwardDot.toFixed(2)})`);

    const headerAng = outY / outLen > 0.15 ? Math.PI / 2 : -Math.PI / 2;
    const headerDiff = Math.abs(Math.atan2(Math.sin(loopAng - headerAng), Math.cos(loopAng - headerAng)));
    assert(headerDiff >= 0.55, `Ring supertype ${i} self-loop must clear header label (diff=${headerDiff.toFixed(2)})`);
  }
}

// 8. Direct ray-boundary projection helper sanity
{
  const c = { center: { x: 50, y: -50, z: 10 }, radius: 75 };
  const p = projectRayToSupertypeBoundary(c, { x: 50, y: -50, z: 10 }, false);
  assert(approx(dist3(p, c.center), 75), "Degenerate ray projection must still land on boundary radius");
}

// 9. Nested supertype-in-supertype Venn containers: anchor cleanly on both inner & outer perimeters
{
  const outer = { center: { x: 0, y: 0, z: 0 }, radius: 160 };
  const innerOffset = { center: { x: 30, y: 10, z: 0 }, radius: 72 };
  const innerToOuter = resolveSchemaEdgeEndpoints(
    { kind: "supertype", container: innerOffset },
    { kind: "supertype", container: outer },
    { is2D: true, pairIndex: 0, pairTotal: 1 }
  );
  assert(
    innerToOuter.startOnBoundary && innerToOuter.endOnBoundary && innerToOuter.isInternalToSupertype,
    "Nested inner->outer supertype edge must anchor on both boundaries and set isInternalToSupertype"
  );
  assert(
    approx(dist3(innerToOuter.start, innerOffset.center), innerOffset.radius),
    "Nested inner->outer start must lie on inner container perimeter"
  );
  assert(
    approx(dist3(innerToOuter.end, outer.center), outer.radius),
    "Nested inner->outer end must lie on outer container perimeter"
  );
  assert(
    dist3(innerToOuter.start, innerToOuter.end) > 40,
    "Nested inner->outer edge must span the annular gap cleanly instead of collapsing"
  );

  // Concentric nested containers (identical centers): fallback to east rim
  const innerConcentric = { center: { x: 0, y: 0, z: 0 }, radius: 72 };
  const outerToInner = resolveSchemaEdgeEndpoints(
    { kind: "supertype", container: outer },
    { kind: "supertype", container: innerConcentric },
    { is2D: true, pairIndex: 0, pairTotal: 1 }
  );
  assert(
    outerToInner.startOnBoundary && outerToInner.endOnBoundary && outerToInner.isInternalToSupertype,
    "Concentric outer->inner supertype edge must anchor on both boundaries"
  );
  assert(
    approx(outerToInner.start.x, 160) && approx(outerToInner.end.x, 72),
    "Concentric outer->inner edge must attach to east rims (160 -> 72)"
  );
}

// 10. Interior edge clamping keeps Entity2 -> A arc strictly inside enclosing supertype circle
{
  const circleA = { center: { x: -160, y: 12, z: 0 }, radius: 102 };
  const entity2 = { x: -108, y: 12, z: 0 };
  const res = resolveSchemaEdgeEndpoints(
    { kind: "node", pos: entity2 },
    { kind: "supertype", container: circleA },
    { is2D: true, pairIndex: 0, pairTotal: 1 }
  );
  const clampedH = clampArcHeightInsideContainer(
    res.start,
    res.end,
    res.archNormal,
    24,
    circleA,
    true,
    8
  );
  for (const t of [0.15, 0.3, 0.5, 0.7, 0.85]) {
    const pt = evalPerpendicularArc(res.start, res.end, res.archNormal, clampedH, t);
    const d = dist3(pt, circleA.center);
    assert(
      d <= circleA.radius - 7.5,
      `Clamped internal edge at t=${t} must stay strictly inside circle :A (dist=${d.toFixed(1)}, r=${circleA.radius})`
    );
  }
}

// 11. Concrete node self-loop angle clears the bottom `:Entity` / `2 props` caption cone (+π/2)
{
  const containerA = { center: { x: 0, y: 0, z: 0 }, radius: 100 };
  const bottomNode = { x: 5, y: 55, z: 0 }; // south of center -> naive outward angle points straight down over caption!
  const ang = computeConcreteSelfLoopAngle2D(bottomNode, containerA, 0, 1);
  const diffFromBottom = Math.abs(Math.atan2(Math.sin(ang - Math.PI / 2), Math.cos(ang - Math.PI / 2)));
  assert(
    diffFromBottom >= 1.05,
    `Concrete self-loop angle must stay clear of bottom caption cone (+π/2), got diff=${diffFromBottom.toFixed(2)}`
  );
}

// 12. Edge label anti-collision moves label clear of selection halo and stays inside enclosing circle
{
  const pos = resolveEdgeLabelPosition2D(
    100,
    100,
    0,
    -1,
    42,
    10,
    [
      {
        sx: 100,
        sy: 100,
        haloR: 26,
        captionMinX: 60,
        captionMaxX: 140,
        captionMinY: 118,
        captionMaxY: 152,
      },
    ],
    { sx: 60, sy: 100, screenR: 110 }
  );
  const nearX = Math.max(pos.x - 42, Math.min(100, pos.x + 42));
  const nearY = Math.max(pos.y - 10, Math.min(100, pos.y + 10));
  const distToHalo = Math.hypot(nearX - 100, nearY - 100);
  assert(
    distToHalo >= 24,
    `Resolved edge label must clear node selection halo (dist=${distToHalo.toFixed(1)})`
  );
}

// 13. Zoomed-out Venn shell rim alignment: effective world radius must match drawn screenR at every scale
{
  const cases: Array<{
    name: string;
    radius3D: number;
    scale: number;
    collapsed: boolean;
    depth: number;
    rootSuperMinRadius: number;
  }> = [
    { name: "macro nested depth=2", radius3D: 102, scale: 0.0368, collapsed: false, depth: 2, rootSuperMinRadius: 14 },
    { name: "macro nested depth=1 large", radius3D: 672.7, scale: 0.0368, collapsed: false, depth: 1, rootSuperMinRadius: 14 },
    { name: "macro root small", radius3D: 118, scale: 0.0368, collapsed: false, depth: 0, rootSuperMinRadius: 14 },
    { name: "macro collapsed", radius3D: 52, scale: 0.0368, collapsed: true, depth: 0, rootSuperMinRadius: 14 },
    { name: "mid zoom nested", radius3D: 134, scale: 0.14, collapsed: false, depth: 1, rootSuperMinRadius: 12 },
    { name: "close zoom small ontology", radius3D: 72, scale: 0.85, collapsed: false, depth: 0, rootSuperMinRadius: 6 },
    { name: "close zoom collapsed", radius3D: 52, scale: 0.85, collapsed: true, depth: 0, rootSuperMinRadius: 6 },
  ];

  for (const c of cases) {
    const drawnR = computeVennShellScreenRadius(c.radius3D, c.scale, {
      collapsed: c.collapsed,
      depth: c.depth,
      rootSuperMinRadius: c.rootSuperMinRadius,
    });
    const effWorldR = computeEffectiveVennWorldRadius(c.radius3D, c.scale, {
      is2D: true,
      collapsed: c.collapsed,
      depth: c.depth,
      rootSuperMinRadius: c.rootSuperMinRadius,
    });
    assert(
      approx(effWorldR * c.scale, drawnR, 1e-4),
      `[${c.name}] projected effective Venn radius (${(effWorldR * c.scale).toFixed(3)}px) must match drawn screenR (${drawnR.toFixed(3)}px)`
    );
    const eff3D = computeEffectiveVennWorldRadius(c.radius3D, c.scale, {
      is2D: false,
      collapsed: c.collapsed,
      depth: c.depth,
      rootSuperMinRadius: c.rootSuperMinRadius,
    });
    assert(approx(eff3D, c.radius3D), `[${c.name}] 3D effective Venn radius must preserve radius3D`);
  }

  // End-to-end regression: node -> nested supertype at macro zoom must terminate on the drawn 6px rim (not mid-air)
  const macroScale = 0.0368;
  const nestedCenter: Vec3 = { x: 400, y: 300, z: 0 };
  const nestedRadius3D = 118;
  const drawnRimPx = computeVennShellScreenRadius(nestedRadius3D, macroScale, {
    collapsed: false,
    depth: 2,
    rootSuperMinRadius: 14,
  });
  const effNestedR = computeEffectiveVennWorldRadius(nestedRadius3D, macroScale, {
    is2D: true,
    collapsed: false,
    depth: 2,
    rootSuperMinRadius: 14,
  });
  const outsideNode: Vec3 = { x: 0, y: 0, z: 0 }; // 500 world units (~18.4px) away — outside drawn 6px rim
  const edge = resolveSchemaEdgeEndpoints(
    { kind: "node", pos: outsideNode },
    { kind: "supertype", container: { center: nestedCenter, radius: effNestedR } },
    { is2D: true, pairIndex: 0, pairTotal: 1 }
  );
  assert(!edge.isInternalToSupertype, "Outside node at macro zoom must not be falsely treated as internal to nested supertype");
  assert(edge.endOnBoundary, "Node->nested supertype at macro zoom must end on boundary");
  const endRimPx = dist3(edge.end, nestedCenter) * macroScale;
  assert(
    approx(endRimPx, drawnRimPx, 1e-4),
    `Macro zoom edge endpoint must land on drawn rim (${drawnRimPx.toFixed(2)}px), got ${endRimPx.toFixed(2)}px`
  );
}

if (errors.length > 0) {
  console.error("schemaEdgeGeometry CI check FAILED:");
  for (const err of errors) console.error(`  ✗ ${err}`);
  process.exit(1);
}

console.log(
  "schemaEdgeGeometry CI check: super-to-super (2D/3D) + cardinal super-to-node + internal child-to-super + parallel/bidirectional fan + vertical arcs + 9-ring self-loops"
);
console.log("  ✓ All checks passed");
