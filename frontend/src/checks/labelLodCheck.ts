/**
 * CI check: pure unit tests for semantic zoom / level-of-detail (LOD) label
 * visibility, progressive fade-in, bird's-eye supercategory prominence,
 * hover/selection always-visible overrides, and Labels mode toggling.
 *
 * Run: npx tsx src/checks/labelLodCheck.ts
 * Exits 0 on success, 1 on failure.
 */

import {
  DEFAULT_LABEL_LOD_THRESHOLDS,
  classifyZoomTier,
  computeNodeLabelLod,
  computeRelLabelLod,
  computeSupertypeLabelLod,
  computeVisualProminence,
  nextLabelDisplayMode,
} from "../lib/labelLod";

const errors: string[] = [];

function assert(cond: boolean, message: string): void {
  if (!cond) errors.push(message);
}

// 1. Mode cycling
assert(nextLabelDisplayMode("auto") === "all", "auto -> all");
assert(nextLabelDisplayMode("all") === "off", "all -> off");
assert(nextLabelDisplayMode("off") === "auto", "off -> auto");

// 2. Zoom tier classification
assert(classifyZoomTier(0.035) === "macro", "OpenStudyBuilder fitted scale (0.035) must be macro");
assert(classifyZoomTier(0.12) === "macro", "0.12 must be macro");
assert(classifyZoomTier(0.32) === "mid", "0.32 must be mid");
assert(classifyZoomTier(0.68) === "close", "Default small ontology scale (0.68) must be close");
assert(classifyZoomTier(1.2) === "close", "Fitted small ontology scale (1.2) must be close");

// 3. Macro zoom (bird's-eye on large ontology, e.g. OpenStudyBuilder at scale ~0.035)
{
  const s = 0.035;
  const rootSuper = computeSupertypeLabelLod(s, "auto", 0, false);
  const nestedSuper1 = computeSupertypeLabelLod(s, "auto", 1, false);
  const nestedSuper2 = computeSupertypeLabelLod(s, "auto", 2, false);
  const nodeLod = computeNodeLabelLod(s, "auto", false);
  const relLod = computeRelLabelLod(s, "auto", false);
  const prom = computeVisualProminence(s, "auto");

  assert(
    rootSuper.visible && rootSuper.opacity === 1 && rootSuper.fontScale >= 0.8 && rootSuper.compact,
    `Macro zoom must keep root supertype labels crisp and compact (got ${JSON.stringify(rootSuper)})`
  );
  assert(
    !nestedSuper1.visible && nestedSuper1.opacity === 0,
    "Macro zoom must hide depth-1 nested supertype headers"
  );
  assert(
    !nestedSuper2.visible && nestedSuper2.opacity === 0,
    "Macro zoom must hide depth-2+ nested supertype headers"
  );
  assert(
    !nodeLod.title.visible && nodeLod.title.opacity === 0 && !nodeLod.meta.visible && nodeLod.meta.opacity === 0,
    "Macro zoom must hide concrete node labels and property badges"
  );
  assert(
    !relLod.visible && relLod.opacity === 0,
    "Macro zoom must hide relationship label pills"
  );

  // Bird's-eye visual prominence: supercategories prominent, concrete entities & edges receded
  assert(
    prom.rootSuperRimBoost > 1.2 && prom.rootSuperFillBoost > 1.2 && prom.rootSuperMinRadius >= 12,
    `Macro zoom must boost root supercategory shell prominence (got ${JSON.stringify(prom)})`
  );
  assert(
    prom.nestedSuperRimScale < 0.8 && prom.nodeOpacityScale < 0.5 && prom.nodeMinRadius < 3.5,
    `Macro zoom must subtly recede nested shells and concrete node orbs (got ${JSON.stringify(prom)})`
  );
  assert(
    prom.edgeOpacityScale < 0.35 &&
      prom.superEdgeOpacityScale > prom.edgeOpacityScale &&
      !prom.showEdgeSparks,
    `Macro zoom must recede concrete edges more than supertype edges and disable ambient sparks (got ${JSON.stringify(prom)})`
  );
}

// 4. Mid zoom progressive reveal & monotonicity
{
  const scales = [0.03, 0.1, 0.18, 0.26, 0.34, 0.44, 0.52, 0.65, 1.0];
  let prevNested1 = -1;
  let prevNested2 = -1;
  let prevNodeTitle = -1;
  let prevNodeMeta = -1;
  let prevRel = -1;

  for (const s of scales) {
    const n1 = computeSupertypeLabelLod(s, "auto", 1, false).opacity;
    const n2 = computeSupertypeLabelLod(s, "auto", 2, false).opacity;
    const nt = computeNodeLabelLod(s, "auto", false).title.opacity;
    const nm = computeNodeLabelLod(s, "auto", false).meta.opacity;
    const rl = computeRelLabelLod(s, "auto", false).opacity;

    assert(n1 >= prevNested1, `Depth-1 nested supertype opacity must be monotonic at scale=${s}`);
    assert(n2 >= prevNested2, `Depth-2 nested supertype opacity must be monotonic at scale=${s}`);
    assert(nt >= prevNodeTitle, `Node title opacity must be monotonic at scale=${s}`);
    assert(nm >= prevNodeMeta, `Node meta opacity must be monotonic at scale=${s}`);
    assert(rl >= prevRel, `Rel label opacity must be monotonic at scale=${s}`);

    prevNested1 = n1;
    prevNested2 = n2;
    prevNodeTitle = nt;
    prevNodeMeta = nm;
    prevRel = rl;
  }

  // At scale 0.20: depth-1 nested supertypes are fading in, concrete node labels and rel labels still hidden
  const at020Nested1 = computeSupertypeLabelLod(0.2, "auto", 1, false);
  const at020Node = computeNodeLabelLod(0.2, "auto", false);
  const at020Rel = computeRelLabelLod(0.2, "auto", false);
  assert(
    at020Nested1.visible && at020Nested1.opacity > 0 && at020Nested1.opacity < 1,
    "Depth-1 nested supertype headers should smoothly fade in around scale 0.20"
  );
  assert(!at020Node.title.visible && !at020Rel.visible, "Node & rel labels stay hidden at scale 0.20");

  // At scale 0.32: concrete node titles are fading in, rel labels still hidden
  const at032Node = computeNodeLabelLod(0.32, "auto", false);
  const at032Rel = computeRelLabelLod(0.32, "auto", false);
  assert(
    at032Node.title.visible && at032Node.title.opacity > 0 && at032Node.title.opacity < 1,
    "Concrete node labels should smoothly fade in around scale 0.32"
  );
  assert(!at032Rel.visible, "Relationship labels stay hidden at scale 0.32");

  // At scale 0.50: relationship labels are fading in
  const at050Rel = computeRelLabelLod(0.5, "auto", false);
  assert(
    at050Rel.visible && at050Rel.opacity > 0 && at050Rel.opacity < 1,
    "Relationship labels should smoothly fade in around scale 0.50"
  );
}

// 5. Close / normal zoom (small ontologies at default 0.6786 or fitted 1.13+)
for (const s of [DEFAULT_LABEL_LOD_THRESHOLDS.closeMinScale, 0.6786, 1.13]) {
  const rootSuper = computeSupertypeLabelLod(s, "auto", 0, false);
  const nestedSuper = computeSupertypeLabelLod(s, "auto", 2, false);
  const nodeLod = computeNodeLabelLod(s, "auto", false);
  const relLod = computeRelLabelLod(s, "auto", false);
  const prom = computeVisualProminence(s, "auto");

  assert(
    rootSuper.visible && rootSuper.opacity === 1 && rootSuper.fontScale === 1 && !rootSuper.compact,
    `Close zoom (${s}) must show full root supertype header`
  );
  assert(
    nestedSuper.visible && nestedSuper.opacity === 1 && nestedSuper.fontScale === 1 && !nestedSuper.compact,
    `Close zoom (${s}) must show full nested supertype header`
  );
  assert(
    nodeLod.title.visible &&
      nodeLod.title.opacity === 1 &&
      nodeLod.title.fontScale === 1 &&
      nodeLod.meta.visible &&
      nodeLod.meta.opacity === 1,
    `Close zoom (${s}) must show full node title and property count`
  );
  assert(
    relLod.visible && relLod.opacity === 1 && relLod.fontScale === 1,
    `Close zoom (${s}) must show full relationship pill`
  );
  assert(
    prom.rootSuperRimBoost === 1 &&
      prom.nodeOpacityScale === 1 &&
      prom.nodeMinRadius === 5.5 &&
      prom.edgeOpacityScale === 1 &&
      prom.showEdgeSparks,
    `Close zoom (${s}) must preserve exact existing visual prominence`
  );
}

// 6. Always-visible exception for hovered/selected items (both macro auto and off modes)
for (const mode of ["auto", "off"] as const) {
  const hiSuper = computeSupertypeLabelLod(0.03, mode, 2, true);
  const hiNode = computeNodeLabelLod(0.03, mode, true);
  const hiRel = computeRelLabelLod(0.03, mode, true);
  assert(
    hiSuper.visible && hiSuper.opacity === 1 && hiSuper.fontScale === 1 && !hiSuper.compact,
    `Highlighted supertype must stay fully visible in mode=${mode}`
  );
  assert(
    hiNode.title.visible && hiNode.title.opacity === 1 && hiNode.meta.visible && hiNode.meta.opacity === 1,
    `Highlighted node must stay fully visible in mode=${mode}`
  );
  assert(
    hiRel.visible && hiRel.opacity === 1 && hiRel.fontScale === 1,
    `Highlighted relationship must stay fully visible in mode=${mode}`
  );
}

// 7. Override modes: 'all' and 'off'
{
  const allNested = computeSupertypeLabelLod(0.03, "all", 2, false);
  const allNode = computeNodeLabelLod(0.03, "all", false);
  const allRel = computeRelLabelLod(0.03, "all", false);
  assert(
    allNested.visible && allNested.opacity === 1 && allNode.title.visible && allNode.meta.visible && allRel.visible,
    "'all' mode must show all labels even at macro zoom"
  );

  const offRoot = computeSupertypeLabelLod(1.2, "off", 0, false);
  const offNode = computeNodeLabelLod(1.2, "off", false);
  const offRel = computeRelLabelLod(1.2, "off", false);
  assert(
    !offRoot.visible && !offNode.title.visible && !offNode.meta.visible && !offRel.visible,
    "'off' mode must hide all non-highlighted labels even at close zoom"
  );
}

// 8. Non-finite / non-positive scales must never produce NaN
for (const bad of [0, -0.5, Number.NaN, Number.NEGATIVE_INFINITY]) {
  const r = computeSupertypeLabelLod(bad, "auto", 0, false);
  const n = computeNodeLabelLod(bad, "auto", false);
  const e = computeRelLabelLod(bad, "auto", false);
  const p = computeVisualProminence(bad, "auto");
  assert(
    Number.isFinite(r.opacity) &&
      Number.isFinite(r.fontScale) &&
      Number.isFinite(n.title.opacity) &&
      Number.isFinite(e.opacity) &&
      Number.isFinite(p.nodeOpacityScale),
    `LOD helpers must remain finite for scale=${bad}`
  );
}

console.log(
  "labelLod CI check: macro/mid/close LOD + bird's-eye prominence + monotonic fade-in + hover overrides + Auto/All/Off modes"
);
if (errors.length > 0) {
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
} else {
  console.log("  ✓ All checks passed");
  process.exit(0);
}
