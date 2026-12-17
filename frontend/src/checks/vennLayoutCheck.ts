/**
 * CI check: regression tests for nested Venn supertype hierarchy, 2-item/N-item packing,
 * sibling supertype preservation on drop, dynamic bounding sphere enclosure during drag,
 * and hover-invariance of container geometry.
 *
 * Run: npx tsx src/checks/vennLayoutCheck.ts
 * Exits 0 on success, 1 on failure.
 */

import {
  addNodeType,
  addRelationship,
  addSupertype,
  computeSupertypeHierarchy,
  nestSupertype,
  setNodeSupertype,
} from "../lib/ontologyEditorModel";
import { BLANK_ONTOLOGY_EXAMPLE_ID, ONTOLOGY_EXAMPLES } from "../lib/ontologyExamples";
import { parseOntologyInput } from "../lib/ontologyParser";
import type { Vec3 } from "../lib/projection3d";
import type { ExtractedGraphSchema } from "../lib/schemaArtifacts";
import { hitSuperCollapseToggle, type ProjectedSuperAnchor } from "../lib/schemaCanvasHitTest";
import {
  computeDirectVisualNodes,
  computeVennBoundingSpheres,
  computeVennSeparatedLayout,
  mergeVennLivePositions,
  resolveCollapsedSupertypeState,
} from "../lib/vennLayout";

const errors: string[] = [];

function assert(cond: boolean, message: string): void {
  if (!cond) errors.push(message);
}

function dist2(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function blankSchema(): ExtractedGraphSchema {
  const res = parseOntologyInput(
    ONTOLOGY_EXAMPLES.find((e) => e.id === BLANK_ONTOLOGY_EXAMPLE_ID)!.content
  );
  if (!res.ok) throw new Error("Blank ontology example failed to parse");
  return res.schema;
}

// ---------------------------------------------------------------------------
// 1. Exact scenario: SuperB > SuperA + sibling SuperC sharing Entity1 & Entity2,
//    then dropping standalone Entity3 into SuperA
// ---------------------------------------------------------------------------
{
  let s = blankSchema();
  s = addNodeType(s, "Entity1", [], "NestedVenn").schema;
  s = addNodeType(s, "Entity2", [], "NestedVenn").schema;
  s = addNodeType(s, "Entity3", [], "NestedVenn").schema;
  s = addSupertype(s, "SuperB", [], "NestedVenn").schema;
  s = addSupertype(s, "SuperA", ["Entity1", "Entity2"], "NestedVenn").schema;
  s = addSupertype(s, "SuperC", ["Entity1", "Entity2"], "NestedVenn").schema;
  s = nestSupertype(s, "SuperA", "SuperB", "NestedVenn");

  const h0 = computeSupertypeHierarchy(s);
  assert(
    h0.roots.includes("SuperB") &&
      h0.roots.includes("SuperC") &&
      h0.primaryParent.get("SuperA") === "SuperB" &&
      h0.primaryParent.get("SuperC") === null,
    "Initial hierarchy must have roots [SuperB, SuperC] and SuperA nested in SuperB"
  );

  const layout0 = computeVennSeparatedLayout(s.nodeTypes, s.supertypes, h0, true);
  const pos0 = new Map<string, Vec3>(
    Array.from(layout0.nodePos.entries()).map(([k, p]) => [k, { ...p }])
  );

  const aE1 = pos0.get("SuperA::Entity1");
  const aE2 = pos0.get("SuperA::Entity2");
  const cE1 = pos0.get("SuperC::Entity1");
  const cE2 = pos0.get("SuperC::Entity2");
  assert(Boolean(aE1 && aE2 && cE1 && cE2), "Initial layout must place Entity1/Entity2 in both SuperA and SuperC");
  if (aE1 && aE2 && cE1 && cE2) {
    assert(
      dist2(aE1, aE2) >= 80,
      `Entity1 and Entity2 inside nested SuperA must not stack (got ${dist2(aE1, aE2).toFixed(1)}px)`
    );
    assert(
      dist2(cE1, cE2) >= 80,
      `Entity1 and Entity2 inside sibling SuperC must not stack (got ${dist2(cE1, cE2).toFixed(1)}px)`
    );
  }

  const dupE1 = layout0.instances.filter((i) => i.nt.label === "Entity1" && i.isDuplicate);
  const dupE2 = layout0.instances.filter((i) => i.nt.label === "Entity2" && i.isDuplicate);
  assert(
    dupE1.length === 2 && dupE2.length === 2,
    "Entity1 and Entity2 must render as duplicated multi-label copies with equivalence links across SuperA & SuperC"
  );

  // Drop Entity3 onto SuperA
  const sAfter = setNodeSupertype(s, "Entity3", "SuperA", "NestedVenn");
  const h1 = computeSupertypeHierarchy(sAfter);
  assert(
    h1.roots.includes("SuperB") &&
      h1.roots.includes("SuperC") &&
      h1.primaryParent.get("SuperC") === null &&
      h1.primaryParent.get("SuperA") === "SuperB",
    "Dropping Entity3 onto SuperA must NOT hijack sibling SuperC into SuperA or SuperB"
  );

  const layout1 = computeVennSeparatedLayout(sAfter.nodeTypes, sAfter.supertypes, h1, true);
  const direct1 = computeDirectVisualNodes(sAfter.nodeTypes, sAfter.supertypes, h1);
  const { next: livePos1 } = mergeVennLivePositions(pos0, layout1.nodePos, null, true);

  // SuperC must remain intact with Entity1 & Entity2 copies
  assert(
    (direct1.get("SuperC")?.length ?? 0) === 2 &&
      Boolean(livePos1.get("SuperC::Entity1")) &&
      Boolean(livePos1.get("SuperC::Entity2")),
    "Sibling SuperC and its Entity1/Entity2 copies must remain intact after dropping Entity3 onto SuperA"
  );

  // All 3 nodes in SuperA must be present and cleanly separated
  const p1 = livePos1.get("SuperA::Entity1");
  const p2 = livePos1.get("SuperA::Entity2");
  const p3 = livePos1.get("SuperA::Entity3");
  assert(Boolean(p1 && p2 && p3), "SuperA must contain Entity1, Entity2, and Entity3 after drop");
  if (p1 && p2 && p3) {
    assert(
      dist2(p1, p2) >= 64 && dist2(p1, p3) >= 64 && dist2(p2, p3) >= 64,
      `All 3 nodes in SuperA must be non-overlapping (got d12=${dist2(p1, p2).toFixed(1)}, d13=${dist2(p1, p3).toFixed(1)}, d23=${dist2(p2, p3).toFixed(1)})`
    );

    const bounds1 = computeVennBoundingSpheres(
      sAfter.supertypes,
      h1,
      direct1,
      livePos1,
      layout1.superAnchors,
      "venn",
      true
    );
    const bA = bounds1.get("SuperA")!;
    const bB = bounds1.get("SuperB")!;
    const bC = bounds1.get("SuperC")!;
    assert(Boolean(bA && bB && bC), "Bounding spheres must be computed for SuperA, SuperB, and SuperC");

    // SuperA encloses all 3 nodes; SuperB encloses SuperA (and all 3 nodes)
    for (const [lbl, pt] of [
      ["Entity1", p1],
      ["Entity2", p2],
      ["Entity3", p3],
    ] as const) {
      assert(
        dist2(pt, bA.center3D) + 40 <= bA.radius3D,
        `SuperA must enclose ${lbl} (dist=${dist2(pt, bA.center3D).toFixed(1)}, r=${bA.radius3D.toFixed(1)})`
      );
      assert(
        dist2(pt, bB.center3D) + 40 <= bB.radius3D,
        `SuperB must enclose ${lbl} (dist=${dist2(pt, bB.center3D).toFixed(1)}, r=${bB.radius3D.toFixed(1)})`
      );
    }
    assert(
      dist2(bA.center3D, bB.center3D) + bA.radius3D <= bB.radius3D,
      "SuperB must strictly enclose nested SuperA"
    );

    // Dragging Entity3 must smoothly update SuperA and SuperB to enclose ALL 3 nodes (no stranding!)
    const draggedPos = new Map(Array.from(livePos1.entries()).map(([k, v]) => [k, { ...v }]));
    draggedPos.get("SuperA::Entity3")!.x -= 130;
    draggedPos.get("SuperA::Entity3")!.y += 65;

    const boundsDragged = computeVennBoundingSpheres(
      sAfter.supertypes,
      h1,
      direct1,
      draggedPos,
      layout1.superAnchors,
      "venn",
      true
    );
    const bAD = boundsDragged.get("SuperA")!;
    const bBD = boundsDragged.get("SuperB")!;
    for (const lbl of ["Entity1", "Entity2", "Entity3"]) {
      const pt = draggedPos.get(`SuperA::${lbl}`)!;
      assert(
        dist2(pt, bAD.center3D) + 40 <= bAD.radius3D,
        `After dragging Entity3, SuperA must still enclose ${lbl}`
      );
      assert(
        dist2(pt, bBD.center3D) + 40 <= bBD.radius3D,
        `After dragging Entity3, SuperB must still enclose ${lbl}`
      );
    }

    // Hover invariance: bounding spheres are pure functions of hierarchy + positions (deterministic & unchanged)
    const boundsRepeat = computeVennBoundingSpheres(
      sAfter.supertypes,
      h1,
      direct1,
      draggedPos,
      layout1.superAnchors,
      "venn",
      true
    );
    for (const lbl of ["SuperA", "SuperB", "SuperC"]) {
      const x1 = boundsDragged.get(lbl)!;
      const x2 = boundsRepeat.get(lbl)!;
      assert(
        x1.center3D.x === x2.center3D.x &&
          x1.center3D.y === x2.center3D.y &&
          x1.radius3D === x2.radius3D,
        `Container geometry for ${lbl} must be deterministic and independent of hover state`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 2. 2-item packing regression (nested supertype + direct concrete node inside SuperB,
//    matching the exact user screen recording: Entity1 in SuperA/SuperB/SuperC,
//    Entity2 in SuperB/SuperC, then dropping Entity3 into SuperB)
// ---------------------------------------------------------------------------
{
  let s = blankSchema();
  s = addNodeType(s, "Entity1", [], "TwoItemPack").schema;
  s = addNodeType(s, "Entity2", [], "TwoItemPack").schema;
  s = addNodeType(s, "Entity3", [], "TwoItemPack").schema;
  s = addSupertype(s, "SuperB", ["Entity2"], "TwoItemPack").schema;
  s = addSupertype(s, "SuperA", ["Entity1"], "TwoItemPack").schema;
  s = addSupertype(s, "SuperC", ["Entity1", "Entity2"], "TwoItemPack").schema;
  s = nestSupertype(s, "SuperA", "SuperB", "TwoItemPack");

  const h0 = computeSupertypeHierarchy(s);
  const layout0 = computeVennSeparatedLayout(s.nodeTypes, s.supertypes, h0, true);
  const direct0 = computeDirectVisualNodes(s.nodeTypes, s.supertypes, h0);
  const bounds0 = computeVennBoundingSpheres(
    s.supertypes,
    h0,
    direct0,
    layout0.nodePos,
    layout0.superAnchors,
    "venn",
    true
  );

  const e1 = layout0.nodePos.get("SuperA::Entity1")!;
  const e2 = layout0.nodePos.get("SuperB::Entity2")!;
  const bA0 = bounds0.get("SuperA")!;
  const bB0 = bounds0.get("SuperB")!;

  assert(
    dist2(e1, e2) >= 120,
    `2-item packing inside SuperB must separate SuperA(Entity1) and direct Entity2 (got ${dist2(e1, e2).toFixed(1)}px)`
  );
  assert(
    dist2(e2, bA0.center3D) > bA0.radius3D + 20,
    `Direct node Entity2 in SuperB must sit cleanly OUTSIDE nested SuperA rim (dist=${dist2(e2, bA0.center3D).toFixed(1)}, rA=${bA0.radius3D.toFixed(1)})`
  );
  assert(
    dist2(e2, bB0.center3D) + 40 <= bB0.radius3D &&
      dist2(bA0.center3D, bB0.center3D) + bA0.radius3D <= bB0.radius3D,
    "SuperB must enclose both nested SuperA and direct Entity2"
  );

  // Drop Entity3 onto SuperB
  const sAfter = setNodeSupertype(s, "Entity3", "SuperB", "TwoItemPack");
  const h1 = computeSupertypeHierarchy(sAfter);
  assert(
    h1.roots.includes("SuperB") &&
      h1.roots.includes("SuperC") &&
      h1.primaryParent.get("SuperC") === null &&
      h1.primaryParent.get("SuperA") === "SuperB",
    "Dropping Entity3 onto SuperB must keep SuperC as a sibling root and SuperA nested directly in SuperB"
  );

  const layout1 = computeVennSeparatedLayout(sAfter.nodeTypes, sAfter.supertypes, h1, true);
  const direct1 = computeDirectVisualNodes(sAfter.nodeTypes, sAfter.supertypes, h1);
  const { next: livePos1 } = mergeVennLivePositions(layout0.nodePos, layout1.nodePos, null, true);

  const pE1 = livePos1.get("SuperA::Entity1")!;
  const pE2 = livePos1.get("SuperB::Entity2")!;
  const pE3 = livePos1.get("SuperB::Entity3")!;
  assert(
    dist2(pE1, pE2) >= 70 && dist2(pE1, pE3) >= 70 && dist2(pE2, pE3) >= 70,
    `After dropping Entity3 into SuperB, Entity1/Entity2/Entity3 must never stack (d12=${dist2(pE1, pE2).toFixed(1)}, d13=${dist2(pE1, pE3).toFixed(1)}, d23=${dist2(pE2, pE3).toFixed(1)})`
  );
}

// ---------------------------------------------------------------------------
// 3. Incremental 1 -> 2 node addition inside a nested supertype must not stack
// ---------------------------------------------------------------------------
{
  let s = blankSchema();
  s = addNodeType(s, "Entity1", [], "IncAdd").schema;
  s = addNodeType(s, "Entity2", [], "IncAdd").schema;
  s = addSupertype(s, "SuperB", [], "IncAdd").schema;
  s = addSupertype(s, "SuperA", ["Entity1"], "IncAdd").schema;
  s = nestSupertype(s, "SuperA", "SuperB", "IncAdd");

  const h0 = computeSupertypeHierarchy(s);
  const layout0 = computeVennSeparatedLayout(s.nodeTypes, s.supertypes, h0, true);

  const s1 = setNodeSupertype(s, "Entity2", "SuperA", "IncAdd");
  const h1 = computeSupertypeHierarchy(s1);
  const layout1 = computeVennSeparatedLayout(s1.nodeTypes, s1.supertypes, h1, true);
  const { next: livePos1 } = mergeVennLivePositions(layout0.nodePos, layout1.nodePos, null, true);

  const p1 = livePos1.get("SuperA::Entity1")!;
  const p2 = livePos1.get("SuperA::Entity2")!;
  assert(
    dist2(p1, p2) >= 72,
    `Adding a 2nd node to a 1-node nested supertype must not stack (got ${dist2(p1, p2).toFixed(1)}px)`
  );
}

// ---------------------------------------------------------------------------
// 4. Collapsible supertype circles: nested folding, badge counts & toggle hit-testing
// ---------------------------------------------------------------------------
{
  let s = blankSchema();
  s = addSupertype(s, "A", [], "CollapseTest").schema;
  s = addSupertype(s, "B", [], "CollapseTest").schema;
  s = addSupertype(s, "C", [], "CollapseTest").schema;
  s = nestSupertype(s, "B", "C", "CollapseTest");
  s = addNodeType(s, "Entity", ["A"], "CollapseTest").schema;
  s = addNodeType(s, "Entity2", ["A", "B", "C"], "CollapseTest").schema;
  s = addNodeType(s, "Entity3", ["C"], "CollapseTest").schema;
  s = addRelationship(s, "Entity", "Entity", "RELATES_TO", undefined, "CollapseTest").schema;
  s = addRelationship(s, "Entity2", "A", "RELATES_TO", undefined, "CollapseTest").schema;
  s = addRelationship(s, "A", "B", "RELATES_TO", undefined, "CollapseTest").schema;
  s = addRelationship(s, "Entity2", "Entity", "RELATES_TO", undefined, "CollapseTest").schema;
  s = addRelationship(s, "Entity3", "B", "RELATES_TO", undefined, "CollapseTest").schema;
  s = addRelationship(s, "C", "C", "RELATES_TO", undefined, "CollapseTest").schema;

  const h = computeSupertypeHierarchy(s);
  const collapsed = resolveCollapsedSupertypeState(s.supertypes, h, s.relTypes, new Set(["C"]));
  assert(
    collapsed.visibleCollapsedSupers.has("C") &&
      collapsed.hiddenSupertypes.has("B") &&
      collapsed.topCollapsedAncestor.get("B") === "C" &&
      !collapsed.topCollapsedAncestor.has("A"),
    "Collapsing :C must fold nested :B into :C while leaving sibling :A expanded"
  );
  const cCounts = collapsed.badgeCounts.get("C");
  assert(
    Boolean(cCounts && cCounts.subtypeCount === 3 && cCounts.edgeCount === 5),
    `Collapsed :C badge must report 3 subtypes and 5 connected edges (got ${JSON.stringify(cCounts)})`
  );

  const anchors: ProjectedSuperAnchor[] = [
    {
      label: "C",
      lx: 300,
      ly: 120,
      hitR: 50,
      sx: 300,
      sy: 200,
      screenR: 44,
      depth: 0,
      toggleX: 332,
      toggleY: 168,
      toggleR: 12,
      collapsed: true,
    },
  ];
  const hit = hitSuperCollapseToggle(anchors, 334, 166);
  const miss = hitSuperCollapseToggle(anchors, 300, 200);
  assert(
    hit?.label === "C" && miss === null,
    "hitSuperCollapseToggle must hit only the collapse/expand icon on the supertype header or badge"
  );
}

console.log(
  "vennLayout CI check: nested SuperB>SuperA + sibling SuperC drop + 2-item packing + drag enclosure + hover invariance + incremental 1->2 spacing"
);
if (errors.length > 0) {
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
} else {
  console.log("  ✓ All checks passed");
  process.exit(0);
}
