import React, { useEffect, useMemo, useRef, useState } from "react";
import { buildLabelColorMap } from "../lib/labelColors";
import {
  createOrbitCamera,
  draw3DOrbitalRing,
  draw3DSphere,
  eval3DArc,
  projectPoint,
  screenDeltaToWorld3D,
  stepOrbitCamera,
  type ProjectedPoint,
  type Vec3,
  type ViewDimension,
} from "../lib/projection3d";
import {
  extractGraphSchema,
  type DerivedNodeType,
  type DerivedRelType,
  type LabelSupertype,
} from "../lib/schemaArtifacts";
import type { UseCaseGraphPayload } from "../types/demo";

export type SchemaSelection =
  | { kind: "node"; label: string }
  | { kind: "rel"; key: string }
  | { kind: "supertype"; label: string }
  | null;

type HierarchyMode = "venn" | "isa";

interface GraphModelStageProps {
  graph: UseCaseGraphPayload;
  theme: "nocturnal" | "boardroom";
  dimension: ViewDimension;
  industryColor: string;
  selection: SchemaSelection;
  onSelect: (selection: SchemaSelection) => void;
  onBackToInstance: () => void;
}

export function makeRelKey(r: Pick<DerivedRelType, "sourceLabel" | "type" | "targetLabel">): string {
  return `${r.sourceLabel}::${r.type}::${r.targetLabel}`;
}

interface SchemaEdgeRender {
  rel: DerivedRelType;
  key: string;
  isSelfLoop: boolean;
  pairIndex: number;
  pairTotal: number;
}

/**
 * Hierarchy-aware 3D layout:
 *  - Groups subtypes around their supertype anchor
 *  - Places multi-label intersection subtypes (2+ parents) cleanly in the overlap zone between parent anchors
 *    so 3D Venn shells intersect organically!
 */
function computeSchemaLayout3D(
  nodeTypes: DerivedNodeType[],
  supertypes: LabelSupertype[]
): { nodePos: Map<string, Vec3>; superAnchors: Map<string, Vec3> } {
  const nodePos = new Map<string, Vec3>();
  const superAnchors = new Map<string, Vec3>();

  const stCount = supertypes.length;
  const stRingR = stCount <= 2 ? 155 : 185;
  supertypes.forEach((st, idx) => {
    const theta = (idx / Math.max(stCount, 1)) * Math.PI * 2 - Math.PI / 6;
    superAnchors.set(st.label, {
      x: Math.cos(theta) * stRingR,
      y: idx % 2 === 0 ? 18 : -16,
      z: Math.sin(theta) * stRingR,
    });
  });

  if (nodeTypes.length === 0) return { nodePos, superAnchors };
  if (nodeTypes.length === 1) {
    nodePos.set(nodeTypes[0].label, { x: 0, y: 0, z: 0 });
    return { nodePos, superAnchors };
  }

  // Group nodes by their parent signature so siblings spread cleanly without overlapping
  const bucketMap = new Map<string, DerivedNodeType[]>();
  for (const nt of nodeTypes) {
    const sig = [...nt.parentLabels].sort().join("|") || "__standalone__";
    const arr = bucketMap.get(sig) || [];
    arr.push(nt);
    bucketMap.set(sig, arr);
  }

  let standaloneIdx = 0;
  for (const [sig, members] of bucketMap.entries()) {
    if (sig === "__standalone__") {
      members.forEach((nt) => {
        const theta = (standaloneIdx / Math.max(members.length, 1)) * Math.PI * 2 + 0.8;
        standaloneIdx++;
        nodePos.set(nt.label, {
          x: Math.cos(theta) * 260,
          y: 65,
          z: Math.sin(theta) * 260,
        });
      });
      continue;
    }

    const parents = sig.split("|");
    // Centroid of parent supertype anchors (naturally lands in the Venn overlap zone when parents.length >= 2!)
    let cx = 0,
      cy = 0,
      cz = 0;
    for (const p of parents) {
      const a = superAnchors.get(p) || { x: 0, y: 0, z: 0 };
      cx += a.x;
      cy += a.y;
      cz += a.z;
    }
    cx /= parents.length;
    cy /= parents.length;
    cz /= parents.length;

    const spreadR = parents.length >= 2 ? 62 : 95;
    members.forEach((nt, idx) => {
      if (members.length === 1) {
        nodePos.set(nt.label, { x: cx, y: cy + 12, z: cz });
      } else {
        const ang = (idx / members.length) * Math.PI * 2 + parents.length * 0.6;
        const yOff = ((idx % 3) - 1) * 42;
        nodePos.set(nt.label, {
          x: cx + Math.cos(ang) * spreadR,
          y: cy + yOff,
          z: cz + Math.sin(ang) * spreadR,
        });
      }
    });
  }

  return { nodePos, superAnchors };
}

/**
 * Crisp orthographic 2D schema layout (z = 0):
 *  - Generous horizontal/triangular spacing so Venn circles, subtype nodes, and labels never overlap
 *  - Multi-label intersection subtypes sit cleanly between their parent Venn centers
 */
function computeSchemaLayout2D(
  nodeTypes: DerivedNodeType[],
  supertypes: LabelSupertype[]
): { nodePos: Map<string, Vec3>; superAnchors: Map<string, Vec3> } {
  const nodePos = new Map<string, Vec3>();
  const superAnchors = new Map<string, Vec3>();

  const stCount = supertypes.length;
  supertypes.forEach((st, idx) => {
    if (stCount === 1) {
      superAnchors.set(st.label, { x: 0, y: 20, z: 0 });
    } else if (stCount === 2) {
      superAnchors.set(st.label, { x: idx === 0 ? -175 : 175, y: 20, z: 0 });
    } else {
      // Clean spacious triangle / polygon in 2D XY
      const ang = (idx / stCount) * Math.PI * 2 - Math.PI / 2;
      superAnchors.set(st.label, {
        x: Math.cos(ang) * 215,
        y: Math.sin(ang) * 145 + 32,
        z: 0,
      });
    }
  });

  if (nodeTypes.length === 0) return { nodePos, superAnchors };
  if (nodeTypes.length === 1) {
    nodePos.set(nodeTypes[0].label, { x: 0, y: 0, z: 0 });
    return { nodePos, superAnchors };
  }

  const bucketMap = new Map<string, DerivedNodeType[]>();
  for (const nt of nodeTypes) {
    const sig = [...nt.parentLabels].sort().join("|") || "__standalone__";
    const arr = bucketMap.get(sig) || [];
    arr.push(nt);
    bucketMap.set(sig, arr);
  }

  let standaloneIdx = 0;
  for (const [sig, members] of bucketMap.entries()) {
    if (sig === "__standalone__") {
      members.forEach((nt) => {
        const x = (standaloneIdx - (members.length - 1) / 2) * 120;
        standaloneIdx++;
        nodePos.set(nt.label, { x, y: 200, z: 0 });
      });
      continue;
    }

    const parents = sig.split("|");
    let cx = 0,
      cy = 0;
    for (const p of parents) {
      const a = superAnchors.get(p) || { x: 0, y: 0, z: 0 };
      cx += a.x;
      cy += a.y;
    }
    cx /= parents.length;
    cy /= parents.length;

    if (members.length === 1) {
      nodePos.set(members[0].label, { x: cx, y: cy, z: 0 });
    } else if (parents.length >= 2) {
      // Stack shared multi-label intersection subtypes cleanly along the overlap corridor
      members.forEach((nt, idx) => {
        const offset = (idx - (members.length - 1) / 2) * 76;
        nodePos.set(nt.label, { x: cx + (idx % 2 === 0 ? -10 : 10), y: cy + offset, z: 0 });
      });
    } else {
      // Spread single-parent subtypes cleanly in a generous 2D ring around their supertype center
      const r = members.length <= 3 ? 96 : 114;
      members.forEach((nt, idx) => {
        const ang = (idx / members.length) * Math.PI * 2 - Math.PI / 4;
        nodePos.set(nt.label, {
          x: cx + Math.cos(ang) * r,
          y: cy + Math.sin(ang) * r * 0.85,
          z: 0,
        });
      });
    }
  }

  return { nodePos, superAnchors };
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  tipX: number,
  tipY: number,
  size: number,
  color: string,
  alpha: number,
  hollow = false
): void {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - size * Math.cos(angle - 0.42), tipY - size * Math.sin(angle - 0.42));
  ctx.lineTo(tipX - size * Math.cos(angle + 0.42), tipY - size * Math.sin(angle + 0.42));
  ctx.closePath();
  if (hollow) {
    ctx.fillStyle = "#030814";
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else {
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.restore();
}

export const GraphModelStage: React.FC<GraphModelStageProps> = ({
  graph,
  theme,
  dimension,
  industryColor,
  selection,
  onSelect,
  onBackToInstance,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hierarchyMode, setHierarchyMode] = useState<HierarchyMode>("venn");
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [cursorStyle, setCursorStyle] = useState<"default" | "grab" | "grabbing" | "pointer">("grab");
  const is2D = dimension === "2d";

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    []
  );

  const labelColorMap = useMemo(
    () => buildLabelColorMap(graph, industryColor),
    [graph, industryColor]
  );

  const { nodeTypes, relTypes, supertypes } = useMemo(() => extractGraphSchema(graph), [graph]);

  const schemaEdges: SchemaEdgeRender[] = useMemo(() => {
    const pairGroups = new Map<string, DerivedRelType[]>();
    for (const r of relTypes) {
      const pk = [r.sourceLabel, r.targetLabel].sort().join("--");
      const arr = pairGroups.get(pk) || [];
      arr.push(r);
      pairGroups.set(pk, arr);
    }
    const list: SchemaEdgeRender[] = [];
    for (const group of pairGroups.values()) {
      group.forEach((rel, i) => {
        list.push({
          rel,
          key: makeRelKey(rel),
          isSelfLoop: rel.sourceLabel === rel.targetLabel,
          pairIndex: i,
          pairTotal: group.length,
        });
      });
    }
    return list;
  }, [relTypes]);

  const { nodePos: baseLayout, superAnchors } = useMemo(
    () =>
      is2D
        ? computeSchemaLayout2D(nodeTypes, supertypes)
        : computeSchemaLayout3D(nodeTypes, supertypes),
    [nodeTypes, supertypes, is2D]
  );

  const livePosRef = useRef<Map<string, Vec3>>(new Map());
  useEffect(() => {
    const fresh = new Map<string, Vec3>();
    for (const [lbl, p] of baseLayout.entries()) fresh.set(lbl, { ...p });
    livePosRef.current = fresh;
  }, [baseLayout]);

  const camRef = useRef(createOrbitCamera(0.38, 0.28, 820, 760));
  const orbitDragRef = useRef({ active: false, moved: false, lastX: 0, lastY: 0 });
  const nodeDragRef = useRef<{
    active: boolean;
    label: string | null;
    moved: boolean;
    lastX: number;
    lastY: number;
    scaleAtNode: number;
  }>({ active: false, label: null, moved: false, lastX: 0, lastY: 0, scaleAtNode: 1 });

  const hoveredNodeRef = useRef<string | null>(null);
  const hoveredRelRef = useRef<string | null>(null);
  const hoveredSuperRef = useRef<string | null>(null);
  const projectedNodesRef = useRef<Array<{ nt: DerivedNodeType; proj: ProjectedPoint; radius: number }>>([]);
  const projectedRelsRef = useRef<Array<{ key: string; lx: number; ly: number }>>([]);
  const projectedSupersRef = useRef<Array<{ label: string; lx: number; ly: number; hitR: number }>>([]);

  useEffect(() => {
    const cam = camRef.current;
    cam.targetDistance = is2D ? 1050 : 810;
    cam.targetPitch = 0.28;
    cam.targetCenter = { x: 0, y: is2D ? -44 : 0, z: 0 };
  }, [graph.useCase.id, is2D]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    // Subtle multi-hue cosmic starfield matching GraphAtlas & ElectricWaveStage
    const stars = Array.from({ length: 115 }, (_, i) => {
      const theta = i * 2.39996;
      const u = ((i * 0.6180339) % 1) * 2 - 1;
      const r = 680 + (i % 5) * 130;
      const s = Math.sqrt(1 - u * u);
      return {
        pos: { x: r * s * Math.cos(theta), y: r * u * 0.72, z: r * s * Math.sin(theta) },
        size: 0.7 + (i % 3) * 0.45,
        phase: i * 0.75,
      };
    });

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now * 0.001;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const cx = w * 0.5;
      const cy = h * 0.5 - 6;
      const cam = camRef.current;
      const isLight = theme === "boardroom";
      const posMap = livePosRef.current;

      if (
        !is2D &&
        autoOrbit &&
        !orbitDragRef.current.active &&
        !nodeDragRef.current.active &&
        !reducedMotion
      ) {
        cam.targetYaw += dt * 0.095;
      }
      stepOrbitCamera(cam, 0.11);

      const projPt = (p: Vec3): ProjectedPoint => projectPoint(p, cam, cx, cy, dimension);

      ctx.clearRect(0, 0, w, h);

      // 1. Subtle multi-hue cosmic starfield
      if (!isLight) {
        const starColors = ["180,218,255", "255,215,150", "160,240,215", "210,225,255"];
        for (let si = 0; si < stars.length; si++) {
          const s = stars[si];
          const p = projPt(s.pos);
          if (!p.visible) continue;
          const twinkle = 0.12 + 0.15 * Math.sin(t * 0.85 + s.phase);
          ctx.fillStyle = `rgba(${starColors[si % starColors.length]}, ${(twinkle * p.fog).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, Math.max(0.5, s.size * p.scale * 0.9), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Active focus sets (supertype focus illuminates entire inheritance family!)
      const activeNodeFocus =
        hoveredNodeRef.current || (selection?.kind === "node" ? selection.label : null);
      const activeRelFocus =
        hoveredRelRef.current || (selection?.kind === "rel" ? selection.key : null);
      const activeSuperFocus =
        hoveredSuperRef.current || (selection?.kind === "supertype" ? selection.label : null);

      const litLabels = new Set<string>();
      const litSupers = new Set<string>();

      if (activeSuperFocus) {
        litSupers.add(activeSuperFocus);
        const st = supertypes.find((s) => s.label === activeSuperFocus);
        if (st) st.childLabels.forEach((c) => litLabels.add(c));
      } else if (activeNodeFocus) {
        litLabels.add(activeNodeFocus);
        const nt = nodeTypes.find((n) => n.label === activeNodeFocus);
        if (nt) nt.parentLabels.forEach((p) => litSupers.add(p));
        for (const se of schemaEdges) {
          if (se.rel.sourceLabel === activeNodeFocus) litLabels.add(se.rel.targetLabel);
          if (se.rel.targetLabel === activeNodeFocus) litLabels.add(se.rel.sourceLabel);
        }
      } else if (activeRelFocus) {
        const match = schemaEdges.find((se) => se.key === activeRelFocus);
        if (match) {
          litLabels.add(match.rel.sourceLabel);
          litLabels.add(match.rel.targetLabel);
        }
      }
      const hasFocus = Boolean(activeNodeFocus || activeRelFocus || activeSuperFocus);

      // Compute dynamic bounding spheres/circles for each supertype (encloses current live child positions!)
      const superHitAnchors: Array<{ label: string; lx: number; ly: number; hitR: number }> = [];
      const superSpheres = supertypes.map((st, stIdx) => {
        const childPts = st.childLabels
          .map((lbl) => posMap.get(lbl))
          .filter((p): p is Vec3 => Boolean(p));
        let cx3 = 0,
          cy3 = 0,
          cz3 = 0;
        if (childPts.length > 0) {
          for (const p of childPts) {
            cx3 += p.x;
            cy3 += p.y;
            cz3 += p.z;
          }
          cx3 /= childPts.length;
          cy3 /= childPts.length;
          cz3 /= childPts.length;
        } else {
          const a = superAnchors.get(st.label) || { x: 0, y: 0, z: 0 };
          cx3 = a.x;
          cy3 = a.y;
          cz3 = a.z;
        }
        let maxD = 58;
        for (const p of childPts) {
          const d = is2D
            ? Math.hypot(p.x - cx3, p.y - cy3)
            : Math.hypot(p.x - cx3, p.y - cy3, p.z - cz3);
          if (d > maxD) maxD = d;
        }
        const center3D: Vec3 = { x: cx3, y: cy3, z: is2D ? 0 : cz3 };
        const radius3D = maxD + 52;
        // Upper taxonomy row (clean horizontal row in 2D, elevated plane in 3D)
        const isaPos3D: Vec3 = is2D
          ? {
              x: (stIdx - (supertypes.length - 1) / 2) * 195,
              y: -195,
              z: 0,
            }
          : { x: cx3 * 0.72, y: -168, z: cz3 * 0.72 };
        return {
          st,
          center3D,
          radius3D,
          proj: projPt(center3D),
          isaPos3D,
          isaProj: projPt(isaPos3D),
        };
      });

      // 2A. VENN MODE: Translucent 3D Cosmic Nebula / Glass Containment Shells (sorted back-to-front)
      if (hierarchyMode === "venn") {
        const sortedShells = [...superSpheres].sort((a, b) => b.proj.zCam - a.proj.zCam);
        let groupCx = 0,
          groupCy = 0,
          visCount = 0;
        for (const s of sortedShells) {
          if (!s.proj.visible) continue;
          groupCx += s.proj.sx;
          groupCy += s.proj.sy;
          visCount++;
        }
        if (visCount > 0) {
          groupCx /= visCount;
          groupCy /= visCount;
        }
        for (const sh of sortedShells) {
          if (!sh.proj.visible) continue;
          const { st, center3D, radius3D, proj } = sh;
          const screenR = Math.max(46, radius3D * proj.scale);
          const isHot = !hasFocus || litSupers.has(st.label);
          const isDirect = activeSuperFocus === st.label;

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";

          // Soft translucent nebula/glass sphere fill (blends cleanly in Venn intersections!)
          const fillAlpha = isDirect ? 0.22 : isHot ? 0.12 : 0.03;
          const grad = ctx.createRadialGradient(
            proj.sx - screenR * 0.22,
            proj.sy - screenR * 0.22,
            screenR * 0.08,
            proj.sx,
            proj.sy,
            screenR
          );
          grad.addColorStop(0, `${st.color}38`);
          grad.addColorStop(0.55, `${st.color}20`);
          grad.addColorStop(0.88, `${st.color}32`);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.globalAlpha = Math.min(1, fillAlpha * 3.8 * proj.fog);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(proj.sx, proj.sy, screenR, 0, Math.PI * 2);
          ctx.fill();

          // Luminous outer glass rim
          ctx.globalAlpha = isDirect ? 0.85 : isHot ? 0.42 * proj.fog : 0.1 * proj.fog;
          ctx.strokeStyle = st.color;
          ctx.lineWidth = isDirect ? 2.0 : 1.15;
          ctx.beginPath();
          ctx.arc(proj.sx, proj.sy, screenR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          // Subtle 3D equatorial meridian ellipse only in 3D mode (2D stays a razor-clean Venn circle)
          if (!is2D) {
            draw3DOrbitalRing(
              ctx,
              cam,
              cx,
              cy,
              center3D,
              radius3D * 0.96,
              0.22,
              0.12,
              st.color,
              isDirect ? 0.42 : isHot ? 0.18 * proj.fog : 0.04,
              0.9,
              true
            );
          }

          // Place `:Supertype (abstract)` on the outward-facing rim away from the Venn cluster centroid
          // so lower circles never overlap upper nodes!
          let headerX = proj.sx;
          let headerY = proj.sy - screenR - 8;
          let align: CanvasTextAlign = "center";
          let baseline: CanvasTextBaseline = "bottom";
          if (visCount >= 2 && is2D) {
            const dx = proj.sx - groupCx;
            const dy = proj.sy - groupCy;
            const dist = Math.hypot(dx, dy) || 1;
            const ux = dx / dist;
            const uy = dy / dist;
            if (uy > 0.15) {
              // Lower-left or lower-right Venn circle -> anchor cleanly below the circle rim, staying inside stage bounds
              headerX = proj.sx + ux * screenR * 0.35;
              headerY = proj.sy + screenR + 10;
              align = "center";
              baseline = "top";
            } else {
              // Top Venn circle -> anchor cleanly at top rim (shifted slightly left of top self-loop if any)
              headerX = proj.sx;
              headerY = proj.sy - screenR - 10;
              align = "center";
              baseline = "bottom";
            }
          }
          superHitAnchors.push({ label: st.label, lx: headerX, ly: headerY, hitR: 48 });

          ctx.save();
          ctx.globalAlpha = isDirect ? 1.0 : isHot ? 0.92 : 0.22;
          ctx.font = '700 10.5px "Fira Code", monospace';
          ctx.textAlign = align;
          ctx.textBaseline = baseline;
          const hdr = `:${st.label} (abstract)`;
          ctx.lineWidth = 3;
          ctx.lineJoin = "round";
          ctx.strokeStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(2,5,13,0.92)";
          ctx.strokeText(hdr, headerX, headerY);
          ctx.fillStyle = st.color;
          ctx.fillText(hdr, headerX, headerY);
          ctx.restore();
        }
      }

      // Pre-project all concrete schema node labels
      const projMap = new Map<string, ProjectedPoint>();
      const projectedList: Array<{ nt: DerivedNodeType; proj: ProjectedPoint; radius: number }> = [];
      for (const nt of nodeTypes) {
        const p3 = posMap.get(nt.label) || { x: 0, y: 0, z: 0 };
        const proj = projPt(p3);
        projMap.set(nt.label, proj);
        if (proj.visible) {
          const baseR = 11 + Math.min(4.2, Math.sqrt(Math.max(nt.count, 1)) * 1.35);
          projectedList.push({
            nt,
            proj,
            radius: Math.max(5.5, baseR * proj.scale * 1.05),
          });
        }
      }

      // 2B. IS_A MODE: Dashed `:IS_A` inheritance filaments pointing UP to elevated supertype stars
      if (hierarchyMode === "isa") {
        for (const sh of superSpheres) {
          const { st, isaPos3D, isaProj } = sh;
          if (!isaProj.visible) continue;
          const isSuperHot = !hasFocus || litSupers.has(st.label);
          const isSuperDirect = activeSuperFocus === st.label;

          for (const childLbl of st.childLabels) {
            const c3 = posMap.get(childLbl);
            const cProj = projMap.get(childLbl);
            if (!c3 || !cProj?.visible) continue;
            const isIsaHot =
              !hasFocus ||
              isSuperDirect ||
              activeNodeFocus === childLbl;
            const isaAlpha = isSuperDirect || activeNodeFocus === childLbl ? 0.92 : isIsaHot ? 0.56 : 0.1;

            ctx.save();
            if (!isLight) ctx.globalCompositeOperation = "lighter";
            ctx.strokeStyle = st.color;
            ctx.globalAlpha = isaAlpha;
            ctx.lineWidth = isSuperDirect || activeNodeFocus === childLbl ? 1.8 : 1.1;
            ctx.setLineDash([5, 5]);
            ctx.beginPath();
            for (let i = 0; i <= 14; i++) {
              const pp = projPt(eval3DArc(c3, isaPos3D, is2D ? 8 : 16, i / 14));
              if (i === 0) ctx.moveTo(pp.sx, pp.sy);
              else ctx.lineTo(pp.sx, pp.sy);
            }
            ctx.stroke();
            ctx.restore();

            // Hollow UML/ontology IS_A arrowhead pointing up to the abstract supertype star
            const preArr = projPt(eval3DArc(c3, isaPos3D, is2D ? 8 : 16, 0.8));
            const tipArr = projPt(eval3DArc(c3, isaPos3D, is2D ? 8 : 16, 0.88));
            if (preArr.visible && tipArr.visible) {
              drawArrowhead(ctx, preArr.sx, preArr.sy, tipArr.sx, tipArr.sy, 8, st.color, isaAlpha, true);
            }

            // `:IS_A` midpoint micro-label
            if (isIsaHot) {
              const mid = projPt(eval3DArc(c3, isaPos3D, is2D ? 8 : 16, 0.5));
              if (mid.visible) {
                ctx.save();
                ctx.globalAlpha = Math.min(0.9, isaAlpha + 0.15);
                ctx.font = '600 8.5px "Fira Code", monospace';
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.lineWidth = 2.5;
                ctx.strokeStyle = isLight ? "rgba(244,247,252,0.9)" : "rgba(2,5,13,0.9)";
                ctx.strokeText(":IS_A", mid.sx, mid.sy);
                ctx.fillStyle = st.color;
                ctx.fillText(":IS_A", mid.sx, mid.sy);
                ctx.restore();
              }
            }
          }

          // Render elevated abstract supertype star with outer dashed taxonomic halo
          const starR = Math.max(6.5, 11 * isaProj.scale);
          superHitAnchors.push({ label: st.label, lx: isaProj.sx, ly: isaProj.sy, hitR: Math.max(20, starR + 12) });

          if (!is2D) {
            draw3DOrbitalRing(
              ctx,
              cam,
              cx,
              cy,
              isaPos3D,
              19,
              0.65,
              t * 0.4,
              st.color,
              isSuperDirect ? 0.92 : isSuperHot ? 0.55 : 0.14,
              1.3,
              true
            );
          } else {
            ctx.save();
            ctx.strokeStyle = st.color;
            ctx.globalAlpha = isSuperDirect ? 0.92 : isSuperHot ? 0.55 : 0.14;
            ctx.lineWidth = 1.2;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.arc(isaProj.sx, isaProj.sy, starR + 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          draw3DSphere(
            ctx,
            isaProj.sx,
            isaProj.sy,
            isSuperDirect ? starR * 1.2 : starR,
            st.color,
            isSuperDirect ? 1.0 : isSuperHot ? 0.95 : 0.22,
            isLight,
            isSuperDirect ? 1.65 : 1.3,
            isSuperDirect
          );

          ctx.save();
          ctx.globalAlpha = isSuperDirect ? 1.0 : isSuperHot ? 0.96 : 0.24;
          ctx.font = '700 11px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.lineWidth = 3;
          ctx.strokeStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(2,5,13,0.92)";
          ctx.strokeText(`:${st.label}`, isaProj.sx, isaProj.sy - starR - 8);
          ctx.fillStyle = st.color;
          ctx.fillText(`:${st.label}`, isaProj.sx, isaProj.sy - starR - 8);

          ctx.font = '500 8.5px "Fira Code", monospace';
          ctx.strokeText("«abstract»", isaProj.sx, isaProj.sy - starR - 21);
          ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
          ctx.fillText("«abstract»", isaProj.sx, isaProj.sy - starR - 21);
          ctx.restore();
        }
      }

      projectedSupersRef.current = superHitAnchors;

      // Lookup supertype 3D spheres by label so supertype-declared relationships (e.g. (:WorkflowStep)-[:PRECEDES]->(:WorkflowStep))
      // anchor cleanly onto the Venn shell rim in Venn mode or onto the abstract star in IS_A mode!
      const superSphereByLabel = new Map(superSpheres.map((sh) => [sh.st.label, sh]));

      // 3. Draw Solid Domain Directed Relationship Filaments + Arrowheads + Labels
      const relHitAnchors: Array<{ key: string; lx: number; ly: number }> = [];

      for (const se of schemaEdges) {
        const { rel, key, isSelfLoop, pairIndex, pairTotal } = se;
        const superSrc = superSphereByLabel.get(rel.sourceLabel);
        const superTgt = superSphereByLabel.get(rel.targetLabel);

        const resolveEndpoint = (lbl: string, superMatch: typeof superSrc): Vec3 | undefined => {
          if (superMatch) {
            if (hierarchyMode === "isa") return superMatch.isaPos3D;
            // In Venn mode, anchor cleanly onto the top rim of the translucent 3D Venn shell so the loop blooms upward in open space
            const c = superMatch.center3D;
            return {
              x: c.x,
              y: c.y - superMatch.radius3D * 0.96,
              z: c.z,
            };
          }
          return posMap.get(lbl);
        };

        const p3S = resolveEndpoint(rel.sourceLabel, superSrc);
        const p3T = resolveEndpoint(rel.targetLabel, superTgt);
        const prS = p3S ? projPt(p3S) : undefined;
        const prT = p3T ? projPt(p3T) : undefined;
        if (!p3S || !p3T || !prS?.visible || !prT?.visible) continue;

        const srcColor = superSrc?.st.color || labelColorMap.get(rel.sourceLabel) || industryColor;
        const tgtColor = superTgt?.st.color || labelColorMap.get(rel.targetLabel) || industryColor;

        const isEdgeHot =
          !hasFocus ||
          activeRelFocus === key ||
          (activeNodeFocus !== null &&
            (rel.sourceLabel === activeNodeFocus ||
              rel.targetLabel === activeNodeFocus ||
              Boolean(rel.appliesToSubtypes?.includes(activeNodeFocus)))) ||
          (activeSuperFocus !== null &&
            (rel.sourceLabel === activeSuperFocus ||
              rel.targetLabel === activeSuperFocus ||
              (litLabels.has(rel.sourceLabel) && litLabels.has(rel.targetLabel))));
        const isDirectlySelected = activeRelFocus === key;
        const avgFog = (prS.fog + prT.fog) * 0.5;
        const edgeAlpha = isDirectlySelected ? 1.0 : isEdgeHot ? 0.85 * avgFog : 0.14 * avgFog;

        if (isSelfLoop) {
          // True 3D Cubic Bezier teardrop self-loop anchored at p3S at BOTH u=0 and u=1
          const loopH = 92 + pairIndex * 34;
          const loopW = 72 + pairIndex * 24;

          const radLen = Math.hypot(p3S.x, p3S.z);
          const rx = radLen > 1 ? p3S.x / radLen : 0.7;
          const rz = radLen > 1 ? p3S.z / radLen : 0.7;
          const tilt = (pairIndex - (pairTotal - 1) / 2) * 0.55;
          const cosT = Math.cos(tilt);
          const sinT = Math.sin(tilt);
          const ox = is2D ? 0 : rx * 0.58 * cosT - rz * 0.58 * sinT;
          const oy = is2D ? -1.0 : -0.82;
          const oz = is2D ? 0 : rx * 0.58 * sinT + rz * 0.58 * cosT;
          const sx = is2D ? 1.0 : -rz * cosT - rx * sinT;
          const sy = 0;
          const sz = is2D ? 0 : rx * cosT - rz * sinT;

          const c1: Vec3 = {
            x: p3S.x + ox * loopH + sx * loopW,
            y: p3S.y + oy * loopH + sy * loopW,
            z: p3S.z + oz * loopH + sz * loopW,
          };
          const c2: Vec3 = {
            x: p3S.x + ox * loopH - sx * loopW,
            y: p3S.y + oy * loopH - sy * loopW,
            z: p3S.z + oz * loopH - sz * loopW,
          };

          const evalCubic = (u: number): Vec3 => {
            const v = 1 - u;
            const b0 = v * v * v;
            const b1 = 3 * v * v * u;
            const b2 = 3 * v * u * u;
            const b3 = u * u * u;
            return {
              x: b0 * p3S.x + b1 * c1.x + b2 * c2.x + b3 * p3S.x,
              y: b0 * p3S.y + b1 * c1.y + b2 * c2.y + b3 * p3S.y,
              z: b0 * p3S.z + b1 * c1.z + b2 * c2.z + b3 * p3S.z,
            };
          };

          const steps = 32;
          const loopPts: ProjectedPoint[] = [];
          for (let i = 0; i <= steps; i++) {
            loopPts.push(projPt(evalCubic(i / steps)));
          }

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";

          if (isDirectlySelected && !isLight) {
            ctx.globalAlpha = 0.35;
            ctx.strokeStyle = "#ffd36b";
            ctx.lineWidth = 5.5;
            ctx.beginPath();
            loopPts.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(pt.sx, pt.sy);
              else ctx.lineTo(pt.sx, pt.sy);
            });
            ctx.stroke();
          }

          ctx.strokeStyle = isDirectlySelected ? "#ffd36b" : srcColor;
          ctx.globalAlpha = edgeAlpha;
          ctx.lineWidth = isDirectlySelected ? 2.4 : isEdgeHot ? 1.35 : 0.85;
          ctx.beginPath();
          loopPts.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.sx, pt.sy);
            else ctx.lineTo(pt.sx, pt.sy);
          });
          ctx.stroke();

          if (isEdgeHot && !reducedMotion) {
            const sparkU = (t * 0.45 + pairIndex * 0.27) % 1;
            const sp = projPt(evalCubic(sparkU));
            if (sp.visible) {
              ctx.globalAlpha = isDirectlySelected ? 0.98 : 0.78 * avgFog;
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(sp.sx, sp.sy, Math.max(1.6, 2.4 * sp.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();

          const preTip = projPt(evalCubic(0.77));
          const tip = projPt(evalCubic(0.83));
          if (preTip.visible && tip.visible) {
            drawArrowhead(
              ctx,
              preTip.sx,
              preTip.sy,
              tip.sx,
              tip.sy,
              isDirectlySelected ? 8 : 6.5,
              isDirectlySelected ? "#ffd36b" : srcColor,
              edgeAlpha
            );
          }

          const apex = loopPts[Math.floor(steps * 0.5)];
          if (apex?.visible) {
            relHitAnchors.push({ key, lx: apex.sx, ly: apex.sy - 8 });
            ctx.save();
            ctx.globalAlpha = isEdgeHot ? 0.96 : 0.22;
            ctx.font = `${isDirectlySelected ? 700 : 600} 9.5px "Fira Code", monospace`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.lineWidth = 3;
            ctx.strokeStyle = isLight ? "rgba(244,247,252,0.9)" : "rgba(2,5,13,0.9)";
            ctx.strokeText(`:${rel.type}`, apex.sx, apex.sy - 8);
            ctx.fillStyle = isDirectlySelected ? "#ffd36b" : isLight ? "#0f172a" : "#e2f2ff";
            ctx.fillText(`:${rel.type}`, apex.sx, apex.sy - 8);
            ctx.restore();
          }
          continue;
        }

        // Directed curved 3D filament between distinct node labels
        const archH = pairTotal === 1 ? 24 : 18 + (pairIndex - (pairTotal - 1) / 2) * 44;

        ctx.save();
        if (!isLight) ctx.globalCompositeOperation = "lighter";
        const grad = ctx.createLinearGradient(prS.sx, prS.sy, prT.sx, prT.sy);
        if (isDirectlySelected) {
          grad.addColorStop(0, "#ffffff");
          grad.addColorStop(0.5, "#ffd36b");
          grad.addColorStop(1, "#ffffff");
        } else {
          grad.addColorStop(0, srcColor);
          grad.addColorStop(0.5, isLight ? "#475569" : "#bae6fd");
          grad.addColorStop(1, tgtColor);
        }

        if (isDirectlySelected && !isLight) {
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = "#ffd36b";
          ctx.lineWidth = 5.5;
          ctx.beginPath();
          for (let i = 0; i <= 18; i++) {
            const pp = projPt(eval3DArc(p3S, p3T, archH, i / 18));
            if (i === 0) ctx.moveTo(pp.sx, pp.sy);
            else ctx.lineTo(pp.sx, pp.sy);
          }
          ctx.stroke();
        }

        ctx.globalAlpha = edgeAlpha;
        ctx.strokeStyle = grad;
        ctx.lineWidth = isDirectlySelected ? 2.4 : isEdgeHot ? 1.3 : 0.8;
        ctx.beginPath();
        for (let i = 0; i <= 18; i++) {
          const pp = projPt(eval3DArc(p3S, p3T, archH, i / 18));
          if (i === 0) ctx.moveTo(pp.sx, pp.sy);
          else ctx.lineTo(pp.sx, pp.sy);
        }
        ctx.stroke();

        if (isEdgeHot && !reducedMotion) {
          const sparkU = (t * 0.42 + pairIndex * 0.31) % 1;
          const sp = projPt(eval3DArc(p3S, p3T, archH, sparkU));
          if (sp.visible) {
            ctx.globalAlpha = isDirectlySelected ? 0.98 : 0.72 * avgFog;
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(sp.sx, sp.sy, Math.max(1.6, 2.4 * sp.scale), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();

        const preArr = projPt(eval3DArc(p3S, p3T, archH, 0.82));
        const arrTip = projPt(eval3DArc(p3S, p3T, archH, 0.88));
        if (preArr.visible && arrTip.visible) {
          drawArrowhead(
            ctx,
            preArr.sx,
            preArr.sy,
            arrTip.sx,
            arrTip.sy,
            isDirectlySelected ? 8 : 6.5,
            isDirectlySelected ? "#ffd36b" : isLight ? "#0284c7" : "#bae6fd",
            edgeAlpha
          );
        }

        const midPt = projPt(eval3DArc(p3S, p3T, archH, 0.5));
        if (midPt.visible) {
          relHitAnchors.push({ key, lx: midPt.sx, ly: midPt.sy - 6 });
          ctx.save();
          ctx.globalAlpha = isEdgeHot ? 0.95 : 0.2;
          ctx.font = `${isDirectlySelected ? 700 : 600} 9.5px "Fira Code", monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.lineWidth = 3;
          ctx.strokeStyle = isLight ? "rgba(244,247,252,0.9)" : "rgba(2,5,13,0.9)";
          ctx.strokeText(`:${rel.type}`, midPt.sx, midPt.sy - 6);
          ctx.fillStyle = isDirectlySelected ? "#ffd36b" : isLight ? "#0f172a" : "#ccecff";
          ctx.fillText(`:${rel.type}`, midPt.sx, midPt.sy - 6);
          ctx.restore();
        }
      }

      projectedRelsRef.current = relHitAnchors;

      // 4. Painter's Algorithm Depth Sort & Additive Starlight Node Label Orbs
      projectedList.sort((a, b) => b.proj.zCam - a.proj.zCam);
      projectedNodesRef.current = projectedList;

      for (const item of projectedList) {
        const { nt, proj, radius } = item;
        const color = labelColorMap.get(nt.label) || industryColor;
        const isSelected = selection?.kind === "node" && selection.label === nt.label;
        const isHover = hoveredNodeRef.current === nt.label;
        const isDragged = nodeDragRef.current.active && nodeDragRef.current.label === nt.label;
        const isLit = !hasFocus || litLabels.has(nt.label);
        const alpha =
          isSelected || isHover ? 1.0 : isLit ? Math.min(1, proj.fog + 0.16) : 0.2 * proj.fog;

        draw3DSphere(
          ctx,
          proj.sx,
          proj.sy,
          isSelected || isHover ? radius * 1.18 : radius,
          color,
          alpha,
          isLight,
          isSelected || isHover || isDragged ? 1.6 : 1.18,
          isSelected || isHover || isDragged
        );

        ctx.save();
        ctx.globalAlpha =
          isSelected || isHover ? 1.0 : isLit ? Math.min(0.98, proj.fog + 0.2) : 0.22;
        const fontSize = Math.max(
          10.5,
          Math.round(12 * Math.min(1.16, Math.max(0.88, proj.scale * 1.05)))
        );
        ctx.font = `700 ${fontSize}px "Public Sans", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const ly = proj.sy + radius + 8;
        ctx.lineWidth = 3;
        ctx.lineJoin = "round";
        ctx.strokeStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(2,5,13,0.9)";
        ctx.strokeText(`:${nt.label}`, proj.sx, ly);
        ctx.fillStyle = isLight ? "#0b162e" : "#ffffff";
        ctx.fillText(`:${nt.label}`, proj.sx, ly);

        ctx.font = '500 8.8px "Fira Code", monospace';
        const meta =
          nt.parentLabels.length > 0
            ? `⊂ ${nt.parentLabels.map((p) => `:${p}`).join(" & ")}`
            : `${nt.properties.length} props · ${nt.count} nodes`;
        ctx.strokeText(meta, proj.sx, ly + fontSize + 3);
        ctx.fillStyle = color;
        ctx.fillText(meta, proj.sx, ly + fontSize + 3);
        ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [
    graph,
    theme,
    dimension,
    is2D,
    industryColor,
    labelColorMap,
    nodeTypes,
    supertypes,
    superAnchors,
    schemaEdges,
    selection,
    hierarchyMode,
    autoOrbit,
    reducedMotion,
  ]);

  const hitNode = (clientX: number, clientY: number) => {
    const list = projectedNodesRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      const dx = clientX - item.proj.sx;
      const dy = clientY - item.proj.sy;
      const hitR = Math.max(item.radius + 10, 18);
      if (dx * dx + dy * dy <= hitR * hitR) return item;
    }
    return null;
  };

  const hitRel = (clientX: number, clientY: number) => {
    for (const r of projectedRelsRef.current) {
      if (Math.abs(clientX - r.lx) <= 42 && Math.abs(clientY - r.ly) <= 13) return r.key;
    }
    return null;
  };

  const hitSuper = (clientX: number, clientY: number) => {
    for (const s of projectedSupersRef.current) {
      if (Math.abs(clientX - s.lx) <= s.hitR && Math.abs(clientY - s.ly) <= 18) return s.label;
    }
    return null;
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas
        ref={canvasRef}
        aria-label={`${dimension.toUpperCase()} Graph Model (${hierarchyMode.toUpperCase()}) for ${graph.useCase.title}`}
        onMouseMove={(e) => {
          if (nodeDragRef.current.active && nodeDragRef.current.label) {
            const dx = e.clientX - nodeDragRef.current.lastX;
            const dy = e.clientY - nodeDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) nodeDragRef.current.moved = true;
            const cur = livePosRef.current.get(nodeDragRef.current.label);
            if (cur) {
              if (is2D) {
                const inv = 1 / Math.max(nodeDragRef.current.scaleAtNode, 0.15);
                cur.x += dx * inv;
                cur.y += dy * inv;
              } else {
                const delta3D = screenDeltaToWorld3D(
                  dx,
                  dy,
                  nodeDragRef.current.scaleAtNode,
                  camRef.current
                );
                cur.x += delta3D.x;
                cur.y += delta3D.y;
                cur.z += delta3D.z;
              }
            }
            nodeDragRef.current.lastX = e.clientX;
            nodeDragRef.current.lastY = e.clientY;
            return;
          }

          if (orbitDragRef.current.active) {
            const dx = e.clientX - orbitDragRef.current.lastX;
            const dy = e.clientY - orbitDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) orbitDragRef.current.moved = true;
            if (is2D) {
              const scale = camRef.current.fov / Math.max(camRef.current.distance, 120);
              camRef.current.targetCenter.x -= dx / scale;
              camRef.current.targetCenter.y -= dy / scale;
            } else {
              camRef.current.targetYaw += dx * 0.0068;
              camRef.current.targetPitch = Math.max(
                -1.05,
                Math.min(1.05, camRef.current.targetPitch + dy * 0.0055)
              );
            }
            orbitDragRef.current.lastX = e.clientX;
            orbitDragRef.current.lastY = e.clientY;
            return;
          }

          const nh = hitNode(e.clientX, e.clientY);
          if (nh) {
            hoveredNodeRef.current = nh.nt.label;
            hoveredRelRef.current = null;
            hoveredSuperRef.current = null;
            setCursorStyle("grab");
            return;
          }
          hoveredNodeRef.current = null;

          const sh = hitSuper(e.clientX, e.clientY);
          if (sh) {
            hoveredSuperRef.current = sh;
            hoveredRelRef.current = null;
            setCursorStyle("pointer");
            return;
          }
          hoveredSuperRef.current = null;

          const rh = hitRel(e.clientX, e.clientY);
          hoveredRelRef.current = rh;
          setCursorStyle(rh ? "pointer" : "default");
        }}
        onMouseDown={(e) => {
          const nh = hitNode(e.clientX, e.clientY);
          setAutoOrbit(false);
          if (nh) {
            nodeDragRef.current = {
              active: true,
              label: nh.nt.label,
              moved: false,
              lastX: e.clientX,
              lastY: e.clientY,
              scaleAtNode: nh.proj.scale,
            };
            setCursorStyle("grabbing");
            return;
          }
          orbitDragRef.current = {
            active: true,
            moved: false,
            lastX: e.clientX,
            lastY: e.clientY,
          };
          setCursorStyle("grabbing");
        }}
        onMouseUp={(e) => {
          if (nodeDragRef.current.active) {
            const wasClick = !nodeDragRef.current.moved;
            const lbl = nodeDragRef.current.label;
            nodeDragRef.current.active = false;
            nodeDragRef.current.label = null;
            setCursorStyle("grab");
            if (wasClick && lbl) onSelect({ kind: "node", label: lbl });
            return;
          }
          const wasBgClick = orbitDragRef.current.active && !orbitDragRef.current.moved;
          orbitDragRef.current.active = false;
          if (wasBgClick) {
            const sh = hitSuper(e.clientX, e.clientY);
            if (sh) {
              onSelect({ kind: "supertype", label: sh });
            } else {
              const rh = hitRel(e.clientX, e.clientY);
              onSelect(rh ? { kind: "rel", key: rh } : null);
            }
          }
          setCursorStyle(hitNode(e.clientX, e.clientY) ? "grab" : "default");
        }}
        onMouseLeave={() => {
          nodeDragRef.current.active = false;
          nodeDragRef.current.label = null;
          orbitDragRef.current.active = false;
          hoveredNodeRef.current = null;
          hoveredRelRef.current = null;
          hoveredSuperRef.current = null;
          setCursorStyle("default");
        }}
        onWheel={(e) => {
          const factor = e.deltaY > 0 ? 1.09 : 0.91;
          camRef.current.targetDistance = Math.max(
            420,
            Math.min(1400, camRef.current.targetDistance * factor)
          );
        }}
        style={{ display: "block", width: "100%", height: "100%", cursor: cursorStyle }}
      />

      {/* Compact Top-of-Stage Schema Controls Pill with Venn | IS_A Toggle */}
      <div
        className="glass-pill"
        style={{
          position: "fixed",
          top: 114,
          left: 376,
          zIndex: 28,
          padding: "4px 8px",
          fontSize: 11,
        }}
      >
        <span style={{ color: "var(--accent-cyan)", fontWeight: 700 }}>
          {dimension.toUpperCase()} Graph Model
        </span>
        <div
          className="segmented"
          role="group"
          aria-label="Label hierarchy visualization mode"
          style={{ padding: 2, boxShadow: "none" }}
        >
          <button
            className={hierarchyMode === "venn" ? "active" : ""}
            style={{ padding: "2px 8px", fontSize: 10.5 }}
            onClick={() => setHierarchyMode("venn")}
            title="Translucent Venn/Euler containment shells"
          >
            Venn
          </button>
          <button
            className={hierarchyMode === "isa" ? "active" : ""}
            style={{ padding: "2px 8px", fontSize: 10.5 }}
            onClick={() => setHierarchyMode("isa")}
            title="Taxonomy :IS_A inheritance view"
          >
            IS_A
          </button>
        </div>
        {!is2D && (
          <button
            className={`icon-btn ${autoOrbit ? "active" : ""}`}
            style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
            onClick={() => setAutoOrbit((v) => !v)}
          >
            {autoOrbit ? "Orbit: On" : "Orbit: Off"}
          </button>
        )}
        <button
          className="icon-btn"
          style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
          onClick={() => {
            camRef.current.targetYaw = 0.38;
            camRef.current.targetPitch = 0.28;
            camRef.current.targetDistance = is2D ? 1050 : 810;
            camRef.current.targetCenter = { x: 0, y: is2D ? -44 : 0, z: 0 };
            const fresh = new Map<string, Vec3>();
            for (const [lbl, p] of baseLayout.entries()) fresh.set(lbl, { ...p });
            livePosRef.current = fresh;
          }}
        >
          Reset
        </button>
        <button
          className="icon-btn active"
          style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
          onClick={onBackToInstance}
        >
          Back to Graph <span className="kbd">M</span>
        </button>
      </div>
    </div>
  );
};
