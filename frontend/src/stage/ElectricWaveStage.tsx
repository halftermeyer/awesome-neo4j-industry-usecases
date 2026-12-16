import React, { useEffect, useMemo, useRef, useState } from "react";
import { buildLabelColorMap } from "../lib/labelColors";
import {
  createOrbitCamera,
  draw3DFloorGrid,
  draw3DOrbitalRing,
  draw3DSphere,
  eval3DArc,
  project3D,
  screenDeltaToWorld3D,
  stepOrbitCamera,
  type ProjectedPoint,
  type Vec3,
} from "../lib/projection3d";
import type { GraphNode, UseCaseGraphPayload } from "../types/demo";

interface ElectricWaveStageProps {
  graph: UseCaseGraphPayload;
  theme: "nocturnal" | "boardroom";
  industryColor: string;
  speedMode: "story" | "lightning";
  xrayMode: boolean;
  whatIfActive: boolean;
  gdsActive: boolean;
  waveTrigger: number;
  activeRootId: string;
  selectedNodeId: string | null;
  onSelectNode: (node: GraphNode | null) => void;
  onRerootNode: (nodeId: string) => void;
}

const COMMUNITY_PALETTE = ["#5dd8ff", "#ff4d5e", "#4fe39a", "#ffd36b", "#b9a6ff", "#ffa24d"];

function computeDynamicHops(graph: UseCaseGraphPayload, rootId: string): Map<string, number> {
  const adj = new Map<string, string[]>();
  for (const n of graph.nodes) adj.set(n.id, []);
  for (const e of graph.edges) {
    adj.get(e.source)?.push(e.target);
    adj.get(e.target)?.push(e.source);
  }
  const dist = new Map<string, number>();
  const start = adj.has(rootId) ? rootId : graph.rootId;
  const q: string[] = [start];
  dist.set(start, 0);
  for (let i = 0; i < q.length; i++) {
    const curr = q[i];
    const d = dist.get(curr) ?? 0;
    for (const nxt of adj.get(curr) || []) {
      if (!dist.has(nxt)) {
        dist.set(nxt, d + 1);
        q.push(nxt);
      }
    }
  }
  const maxD = Math.max(...Array.from(dist.values()), 1);
  for (const n of graph.nodes) {
    if (!dist.has(n.id)) dist.set(n.id, maxD + 1);
  }
  return dist;
}

/**
 * Clean, spacious deterministic 3D Force-Directed Layout:
 *  - Initializes nodes on golden-angle stratified 3D shells by hop
 *  - Runs 180 warm-up iterations of strong 3D repulsion + Hooke's law edge springs + gentle gravity
 *  - Guarantees generous spacing so nodes and labels never collide or form a hairball
 */
function computeForceLayout3D(
  graph: UseCaseGraphPayload,
  hopMap: Map<string, number>,
  rootId: string
): Map<string, Vec3> {
  const nCount = graph.nodes.length;
  const ids = graph.nodes.map((n) => n.id);
  const idxById = new Map(ids.map((id, i) => [id, i]));
  const maxHop = Math.max(...Array.from(hopMap.values()), 1);

  const pos: Vec3[] = graph.nodes.map((n, i) => {
    if (n.id === rootId) return { x: 0, y: -32, z: 0 };
    const hop = hopMap.get(n.id) ?? 1;
    const frac = hop / Math.max(maxHop, 1);
    const r = 115 + frac * 175;
    // Golden-angle spiral avoids symmetry overlap
    const theta = i * 2.3999632 + hop * 0.6;
    const ySpread = ((i % 5) - 2) * 34 + (n.onCriticalPath ? -24 : 16);
    return {
      x: Math.cos(theta) * r,
      y: ySpread,
      z: Math.sin(theta) * r,
    };
  });

  const vel: Vec3[] = Array.from({ length: nCount }, () => ({ x: 0, y: 0, z: 0 }));

  const edgePairs: Array<[number, number]> = [];
  for (const e of graph.edges) {
    const a = idxById.get(e.source);
    const b = idxById.get(e.target);
    if (a !== undefined && b !== undefined && a !== b) {
      edgePairs.push([a, b]);
    }
  }

  const rootIdx = idxById.get(rootId) ?? 0;
  const kRepel = 46000;
  const restLength = 148;
  const kSpring = 0.042;
  const kGravity = 0.008;
  const damping = 0.82;

  for (let iter = 0; iter < 180; iter++) {
    const fx = new Float64Array(nCount);
    const fy = new Float64Array(nCount);
    const fz = new Float64Array(nCount);

    // 1. Strong 3D pairwise node repulsion (prevents label & orb overlap)
    for (let i = 0; i < nCount; i++) {
      for (let j = i + 1; j < nCount; j++) {
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        let dz = pos[i].z - pos[j].z;
        const distSq = dx * dx + dy * dy + dz * dz + 400;
        const dist = Math.sqrt(distSq);
        const force = kRepel / distSq;
        const ux = dx / dist;
        const uy = dy / dist;
        const uz = dz / dist;
        fx[i] += ux * force;
        fy[i] += uy * force * 0.65; // Slightly flatter vertical aspect for crisp horizontal labels
        fz[i] += uz * force;
        fx[j] -= ux * force;
        fy[j] -= uy * force * 0.65;
        fz[j] -= uz * force;
      }
    }

    // 2. Balanced edge springs
    for (const [a, b] of edgePairs) {
      const dx = pos[b].x - pos[a].x;
      const dy = pos[b].y - pos[a].y;
      const dz = pos[b].z - pos[a].z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const disp = (dist - restLength) * kSpring;
      const ux = dx / dist;
      const uy = dy / dist;
      const uz = dz / dist;
      fx[a] += ux * disp;
      fy[a] += uy * disp;
      fz[a] += uz * disp;
      fx[b] -= ux * disp;
      fy[b] -= uy * disp;
      fz[b] -= uz * disp;
    }

    // 3. Gentle centering gravity + soft hop-radius guidance
    for (let i = 0; i < nCount; i++) {
      if (i === rootIdx) continue;
      fx[i] -= pos[i].x * kGravity;
      fy[i] -= pos[i].y * (kGravity * 2.2);
      fz[i] -= pos[i].z * kGravity;

      vel[i].x = (vel[i].x + fx[i] * 0.14) * damping;
      vel[i].y = (vel[i].y + fy[i] * 0.14) * damping;
      vel[i].z = (vel[i].z + fz[i] * 0.14) * damping;

      pos[i].x += Math.max(-18, Math.min(18, vel[i].x));
      pos[i].y += Math.max(-12, Math.min(12, vel[i].y));
      pos[i].z += Math.max(-18, Math.min(18, vel[i].z));

      // Clamp gracefully within spacious 3D bounding volume
      const horiz = Math.hypot(pos[i].x, pos[i].z);
      if (horiz > 315) {
        const s = 315 / horiz;
        pos[i].x *= s;
        pos[i].z *= s;
      }
      pos[i].y = Math.max(-125, Math.min(115, pos[i].y));
    }
  }

  // Center centroid cleanly around origin
  let mx = 0,
    my = 0,
    mz = 0;
  for (const p of pos) {
    mx += p.x;
    my += p.y;
    mz += p.z;
  }
  mx /= Math.max(nCount, 1);
  my /= Math.max(nCount, 1);
  mz /= Math.max(nCount, 1);

  const map = new Map<string, Vec3>();
  graph.nodes.forEach((n, i) => {
    map.set(n.id, {
      x: pos[i].x - mx * 0.65,
      y: pos[i].y - my * 0.65,
      z: pos[i].z - mz * 0.65,
    });
  });
  return map;
}

export const ElectricWaveStage: React.FC<ElectricWaveStageProps> = ({
  graph,
  theme,
  industryColor,
  speedMode,
  xrayMode,
  whatIfActive,
  gdsActive,
  waveTrigger,
  activeRootId,
  selectedNodeId,
  onSelectNode,
  onRerootNode,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [cursorStyle, setCursorStyle] = useState<"default" | "grab" | "grabbing">("grab");

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    []
  );

  // Single shared :Label -> color map (identical to GraphModelView & NodeInspector)
  const labelColorMap = useMemo(
    () => buildLabelColorMap(graph, industryColor),
    [graph, industryColor]
  );

  const camRef = useRef(createOrbitCamera(0.45, 0.36, 860, 740));
  const orbitDragRef = useRef({ active: false, moved: false, lastX: 0, lastY: 0 });
  const nodeDragRef = useRef<{
    active: boolean;
    nodeId: string | null;
    moved: boolean;
    lastX: number;
    lastY: number;
    scaleAtNode: number;
  }>({ active: false, nodeId: null, moved: false, lastX: 0, lastY: 0, scaleAtNode: 1 });

  const hoveredIdRef = useRef<string | null>(null);
  const waveStartRef = useRef<number>(performance.now());
  const projectedRef = useRef<Array<{ node: GraphNode; proj: ProjectedPoint; radius: number }>>([]);

  const hopMap = useMemo(() => computeDynamicHops(graph, activeRootId), [graph, activeRootId]);
  const maxHop = useMemo(() => Math.max(...Array.from(hopMap.values()), 1), [hopMap]);
  const baseLayout = useMemo(
    () => computeForceLayout3D(graph, hopMap, activeRootId),
    [graph, hopMap, activeRootId]
  );

  // Mutable live 3D positions so users can drag & reposition any individual node smoothly
  const livePosRef = useRef<Map<string, Vec3>>(new Map());
  useEffect(() => {
    const fresh = new Map<string, Vec3>();
    for (const [id, p] of baseLayout.entries()) {
      fresh.set(id, { ...p });
    }
    livePosRef.current = fresh;
  }, [baseLayout]);

  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const whatIfSet = useMemo(() => new Set(graph.whatIf?.affectedNodeIds || []), [graph]);
  const explainSet = useMemo(() => new Set(graph.explainabilityPath || []), [graph]);

  // Smooth 3D fly-in choreography on use case switch
  useEffect(() => {
    waveStartRef.current = performance.now();
    const cam = camRef.current;
    cam.distance = 1040;
    cam.targetDistance = 850;
    cam.targetPitch = 0.34;
    cam.targetCenter = { x: 0, y: 0, z: 0 };
  }, [graph.useCase.id, activeRootId]);

  useEffect(() => {
    waveStartRef.current = performance.now();
  }, [waveTrigger, speedMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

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
      const cy = h * 0.5 - 10;
      const cam = camRef.current;
      const isLight = theme === "boardroom";
      const posMap = livePosRef.current;

      if (
        autoOrbit &&
        !orbitDragRef.current.active &&
        !nodeDragRef.current.active &&
        !reducedMotion
      ) {
        cam.targetYaw += dt * 0.12;
      }
      stepOrbitCamera(cam, 0.11);

      const hopRate = speedMode === "lightning" ? 7.5 : 1.35;
      const elapsedSec = Math.max(0, (now - waveStartRef.current) / 1000);
      const waveFront = elapsedSec * hopRate;

      ctx.clearRect(0, 0, w, h);

      // 1. 3D Perspective Holographic Floor Grid
      const floorY = 190;
      draw3DFloorGrid(ctx, cam, cx, cy, floorY, 390, 97.5, isLight);

      // 2. Concentric 3D Hop Rings + Expanding Geodesic Shockwave
      const rootPos = posMap.get(activeRootId) || { x: 0, y: 0, z: 0 };
      for (let r = 1; r <= maxHop; r++) {
        draw3DOrbitalRing(
          ctx,
          cam,
          cx,
          cy,
          { x: 0, y: floorY - 1, z: 0 },
          85 + r * 72,
          0,
          0,
          isLight ? "#0284c7" : "#5dd8ff",
          0.09,
          1
        );
      }

      if (waveFront <= maxHop + 1.5 && !reducedMotion) {
        const waveR = Math.max(12, waveFront * 86);
        const alpha = Math.max(0, 0.42 * (1 - waveFront / (maxHop + 1.6)));
        draw3DOrbitalRing(ctx, cam, cx, cy, rootPos, waveR, 0, 0, "#5dd8ff", alpha, 1.8);
        draw3DOrbitalRing(ctx, cam, cx, cy, rootPos, waveR, Math.PI / 2, 0.35, "#4fe39a", alpha * 0.55, 1.2);
      }

      // Spotlight focus set
      const focusId = selectedNodeId || hoveredIdRef.current;
      const litSet = new Set<string>();
      if (focusId) {
        litSet.add(focusId);
        for (const e of graph.edges) {
          if (e.source === focusId) litSet.add(e.target);
          if (e.target === focusId) litSet.add(e.source);
        }
      }

      // Pre-project all nodes with refined, crisp ~45% smaller radii
      const projMap = new Map<string, ProjectedPoint>();
      const projectedList: Array<{ node: GraphNode; proj: ProjectedPoint; radius: number }> = [];
      for (const n of graph.nodes) {
        const p3 = posMap.get(n.id) || { x: 0, y: 0, z: 0 };
        const proj = project3D(p3, cam, cx, cy);
        projMap.set(n.id, proj);
        if (proj.visible) {
          const isRoot = n.id === activeRootId;
          const baseR =
            (isRoot ? 11 : n.role === "alert" ? 9.5 : 8) +
            (gdsActive ? n.centrality * 4.5 : 0);
          projectedList.push({
            node: n,
            proj,
            radius: Math.max(4, baseR * proj.scale * 1.05),
          });
        }
      }

      // 3. Draw Curved 3D Plasma Arcs & Traveling Electric Wave Bolts
      for (const e of graph.edges) {
        const src = nodeMap.get(e.source);
        const tgt = nodeMap.get(e.target);
        if (!src || !tgt) continue;
        const p3S = posMap.get(src.id);
        const p3T = posMap.get(tgt.id);
        const prS = projMap.get(src.id);
        const prT = projMap.get(tgt.id);
        if (!p3S || !p3T || !prS?.visible || !prT?.visible) continue;

        const prunedEdge = Boolean(src.prunedByRbac || tgt.prunedByRbac);
        const hS = hopMap.get(src.id) ?? 0;
        const hT = hopMap.get(tgt.id) ?? 0;
        const from3 = hS <= hT ? p3S : p3T;
        const to3 = hS <= hT ? p3T : p3S;
        const startHop = Math.min(hS, hT);
        const edgeProg = Math.max(0, Math.min(1, waveFront - startHop));

        const isExplainEdge =
          e.onCriticalPath || (explainSet.has(src.id) && explainSet.has(tgt.id));
        const isWhatIfEdge = whatIfActive && whatIfSet.has(src.id) && whatIfSet.has(tgt.id);
        const isSpotlight = !focusId || (litSet.has(src.id) && litSet.has(tgt.id));
        const avgFog = (prS.fog + prT.fog) * 0.5;
        const archH = isExplainEdge ? 38 : 18;

        if (prunedEdge) {
          ctx.save();
          ctx.strokeStyle = "rgba(255, 77, 94, 0.28)";
          ctx.setLineDash([4, 6]);
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          const mid = project3D(eval3DArc(from3, to3, 14, 0.5), cam, cx, cy);
          ctx.moveTo(prS.sx, prS.sy);
          ctx.quadraticCurveTo(mid.sx, mid.sy, prT.sx, prT.sy);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        // Base subtle edge
        ctx.save();
        ctx.globalAlpha = (xrayMode ? 0.8 : isSpotlight ? 0.34 : 0.08) * avgFog;
        ctx.strokeStyle = isLight ? "#64748b" : "#7cb2e8";
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        const midBase = project3D(eval3DArc(from3, to3, archH, 0.5), cam, cx, cy);
        const pFrom = project3D(from3, cam, cx, cy);
        const pTo = project3D(to3, cam, cx, cy);
        ctx.moveTo(pFrom.sx, pFrom.sy);
        ctx.quadraticCurveTo(midBase.sx, midBase.sy, pTo.sx, pTo.sy);
        ctx.stroke();
        ctx.restore();

        // Energized 3D Plasma Arc
        if (edgeProg > 0) {
          const strokeColor = isWhatIfEdge
            ? "#ff4d5e"
            : isExplainEdge
            ? "#4fe39a"
            : industryColor;

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha =
            (isSpotlight ? (isExplainEdge || isWhatIfEdge ? 0.92 : 0.6) : 0.14) * avgFog;
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth =
            (isWhatIfEdge ? 2.6 : isExplainEdge ? 2.3 : 1.5) *
            Math.max(0.7, (prS.scale + prT.scale) * 0.5);

          const steps = 14;
          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const u = (i / steps) * edgeProg;
            const pp = project3D(eval3DArc(from3, to3, archH, u), cam, cx, cy);
            if (i === 0) ctx.moveTo(pp.sx, pp.sy);
            else ctx.lineTo(pp.sx, pp.sy);
          }
          ctx.stroke();

          if (edgeProg < 0.99) {
            const head = project3D(eval3DArc(from3, to3, archH, edgeProg), cam, cx, cy);
            if (head.visible) {
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(head.sx, head.sy, Math.max(2, 3.2 * head.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }

          if (edgeProg >= 0.99 && (isExplainEdge || isWhatIfEdge) && !reducedMotion) {
            const p = (t * 0.6 + startHop * 0.23) % 1;
            const pp = project3D(eval3DArc(from3, to3, archH, p), cam, cx, cy);
            if (pp.visible) {
              ctx.fillStyle = isWhatIfEdge ? "#ffd5da" : "#e3fff1";
              ctx.beginPath();
              ctx.arc(pp.sx, pp.sy, Math.max(1.8, 2.8 * pp.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }

        if (xrayMode || (focusId && isSpotlight && (src.id === focusId || tgt.id === focusId))) {
          const apex = project3D(eval3DArc(from3, to3, archH, 0.5), cam, cx, cy);
          if (apex.visible) {
            ctx.save();
            ctx.globalAlpha = apex.fog;
            ctx.font = '600 9px "Fira Code", monospace';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = isLight ? "#0f172a" : "#a8dcff";
            ctx.fillText(e.type, apex.sx, apex.sy - 5);
            ctx.restore();
          }
        }
      }

      // 4. Painter's Algorithm Depth Sort (back-to-front by zCam)
      projectedList.sort((a, b) => b.proj.zCam - a.proj.zCam);
      projectedRef.current = projectedList;

      for (const item of projectedList) {
        const { node: n, proj, radius } = item;
        const p3 = posMap.get(n.id) || { x: 0, y: 0, z: 0 };
        const hop = hopMap.get(n.id) ?? 0;
        const activated = waveFront >= hop;
        const justHit = waveFront >= hop && waveFront < hop + 0.85;
        const isRoot = n.id === activeRootId;
        const isSelected = n.id === selectedNodeId;
        const isHover = n.id === hoveredIdRef.current;
        const isDragged = nodeDragRef.current.active && nodeDragRef.current.nodeId === n.id;
        const isSpotlight = !focusId || litSet.has(n.id);
        const isWhatIfHit = whatIfActive && whatIfSet.has(n.id);
        const isPruned = Boolean(n.prunedByRbac);
        const hasRedacted = Boolean(n.redactedFields && n.redactedFields.length > 0);

        // Unified :Label color from shared buildLabelColorMap (exact match with GraphModelView!)
        const labelColor = labelColorMap.get(n.label) || industryColor;
        const nodeColor = gdsActive
          ? COMMUNITY_PALETTE[n.community % COMMUNITY_PALETTE.length]
          : labelColor;

        // Subtle vertical drop-line to 3D floor plane
        if (!isPruned && (isRoot || n.onCriticalPath || isSelected || isDragged)) {
          const floorPt = project3D({ x: p3.x, y: floorY, z: p3.z }, cam, cx, cy);
          if (floorPt.visible) {
            ctx.save();
            ctx.strokeStyle = nodeColor;
            ctx.globalAlpha = (isSpotlight ? 0.2 : 0.05) * proj.fog;
            ctx.setLineDash([2, 4]);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(proj.sx, proj.sy + radius);
            ctx.lineTo(floorPt.sx, floorPt.sy);
            ctx.stroke();
            ctx.fillStyle = nodeColor;
            ctx.globalAlpha = (isSpotlight ? 0.3 : 0.07) * floorPt.fog;
            ctx.beginPath();
            ctx.ellipse(
              floorPt.sx,
              floorPt.sy,
              Math.max(2.5, 5 * floorPt.scale),
              Math.max(1.2, 2.2 * floorPt.scale),
              0,
              0,
              Math.PI * 2
            );
            ctx.fill();
            ctx.restore();
          }
        }

        // Pruned by Neo4j PBAC / ABAC -> compact 3D red dashed wireframe cage
        if (isPruned) {
          draw3DOrbitalRing(ctx, cam, cx, cy, p3, 13, 0.4, t * 0.5, "#ff4d5e", 0.72 * proj.fog, 1.3, true);
          draw3DOrbitalRing(ctx, cam, cx, cy, p3, 13, -0.9, -t * 0.4, "#ff4d5e", 0.52 * proj.fog, 1.1, true);
          ctx.save();
          ctx.globalAlpha = 0.85 * proj.fog;
          ctx.font = '700 8.5px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#ff4d5e";
          ctx.fillText("PRUNED", proj.sx, proj.sy);
          ctx.font = '500 9.5px "Public Sans", sans-serif';
          ctx.fillStyle = isLight ? "#991b1b" : "rgba(255, 165, 175, 0.82)";
          ctx.fillText(`:${n.label}`, proj.sx, proj.sy + radius + 9);
          ctx.restore();
          continue;
        }

        const nodeAlpha = (!activated ? 0.28 : isSpotlight ? 1 : 0.22) * proj.fog;

        // 3D wave activation shockwave ring
        if (justHit && !reducedMotion) {
          const frac = (waveFront - hop) / 0.85;
          draw3DOrbitalRing(
            ctx,
            cam,
            cx,
            cy,
            p3,
            13 + frac * 34,
            0.35,
            0.2,
            nodeColor,
            (1 - frac) * 0.75 * proj.fog,
            1.8
          );
        }

        // Alert or What-If crimson outer indicator ring (keeps inner orb color faithful to :Label!)
        if (isWhatIfHit || n.role === "alert") {
          draw3DOrbitalRing(
            ctx,
            cam,
            cx,
            cy,
            p3,
            isWhatIfHit ? 18 + Math.sin(t * 4) * 2 : 14,
            0.65,
            t * 0.7,
            "#ff4d5e",
            (isWhatIfHit ? 0.9 : 0.55) * proj.fog,
            isWhatIfHit ? 1.7 : 1.2,
            true
          );
        }

        // Root 3D gyroscopic ring
        if (isRoot) {
          draw3DOrbitalRing(ctx, cam, cx, cy, p3, 18, 0.55, t * 0.7, "#5dd8ff", 0.75 * proj.fog, 1.3);
        }

        // Refined smaller 3D specular sphere orb
        draw3DSphere(
          ctx,
          proj.sx,
          proj.sy,
          radius,
          nodeColor,
          nodeAlpha,
          isLight,
          isRoot || isWhatIfHit || isSelected || isHover || isDragged ? 1.2 : 0.95,
          isSelected || isHover || isDragged
        );

        // X-Ray hop badge or GDS centrality score beside/above orb so small orbs stay clean
        if (xrayMode || gdsActive) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, nodeAlpha + 0.15);
          ctx.font = '700 8.5px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillStyle = nodeColor;
          ctx.fillText(xrayMode ? `H${hop}` : n.centrality.toFixed(2), proj.sx, proj.sy - radius - 4);
          ctx.restore();
        }

        // RBAC Redacted Shield Indicator
        if (hasRedacted) {
          const bx = proj.sx + radius * 0.85;
          const by = proj.sy - radius * 0.85;
          ctx.save();
          ctx.globalAlpha = proj.fog;
          ctx.fillStyle = "#ffa24d";
          ctx.beginPath();
          ctx.arc(bx, by, Math.max(4.5, 5.5 * proj.scale), 0, Math.PI * 2);
          ctx.fill();
          ctx.font = '800 7.5px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#081024";
          ctx.fillText("R", bx, by + 0.5);
          ctx.restore();
        }

        // Crisp Depth-Scaled Node Title + color-matched :Label
        ctx.save();
        ctx.globalAlpha = Math.min(1, !activated ? 0.35 : isSpotlight ? proj.fog + 0.15 : 0.2);
        const fontSize = Math.max(
          9.5,
          Math.round(10.5 * Math.min(1.12, Math.max(0.84, proj.scale * 1.05)))
        );
        ctx.font =
          isRoot || isSelected || isHover || isDragged
            ? `700 ${fontSize}px "Public Sans", sans-serif`
            : `600 ${fontSize}px "Public Sans", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = isLight ? "#0b162e" : activated ? "#f1f6ff" : "#7e95bc";
        const displayTitle = n.title.length > 24 ? `${n.title.slice(0, 22)}…` : n.title;
        ctx.fillText(displayTitle, proj.sx, proj.sy + radius + 5);

        ctx.font = '600 8.5px "Fira Code", monospace';
        ctx.fillStyle = labelColor;
        ctx.fillText(`:${n.label}`, proj.sx, proj.sy + radius + 5 + fontSize + 2);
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
    industryColor,
    labelColorMap,
    speedMode,
    xrayMode,
    whatIfActive,
    gdsActive,
    activeRootId,
    selectedNodeId,
    hopMap,
    maxHop,
    nodeMap,
    whatIfSet,
    explainSet,
    autoOrbit,
    reducedMotion,
  ]);

  const hitNode = (
    clientX: number,
    clientY: number
  ): { node: GraphNode; proj: ProjectedPoint; radius: number } | null => {
    const list = projectedRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const item = list[i];
      const dx = clientX - item.proj.sx;
      const dy = clientY - item.proj.sy;
      const hitR = Math.max(item.radius + 9, 15);
      if (dx * dx + dy * dy <= hitR * hitR) return item;
    }
    return null;
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas
        ref={canvasRef}
        onMouseMove={(e) => {
          // 1. Individual 3D Node Dragging
          if (nodeDragRef.current.active && nodeDragRef.current.nodeId) {
            const dx = e.clientX - nodeDragRef.current.lastX;
            const dy = e.clientY - nodeDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) nodeDragRef.current.moved = true;
            const delta3D = screenDeltaToWorld3D(
              dx,
              dy,
              nodeDragRef.current.scaleAtNode,
              camRef.current
            );
            const cur = livePosRef.current.get(nodeDragRef.current.nodeId);
            if (cur) {
              cur.x += delta3D.x;
              cur.y += delta3D.y;
              cur.z += delta3D.z;
            }
            nodeDragRef.current.lastX = e.clientX;
            nodeDragRef.current.lastY = e.clientY;
            return;
          }

          // 2. Empty Background 3D Camera Orbit
          if (orbitDragRef.current.active) {
            const dx = e.clientX - orbitDragRef.current.lastX;
            const dy = e.clientY - orbitDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) orbitDragRef.current.moved = true;
            camRef.current.targetYaw += dx * 0.0068;
            camRef.current.targetPitch = Math.max(
              -1.05,
              Math.min(1.05, camRef.current.targetPitch + dy * 0.0055)
            );
            orbitDragRef.current.lastX = e.clientX;
            orbitDragRef.current.lastY = e.clientY;
            return;
          }

          // 3. Hover feedback
          const hit = hitNode(e.clientX, e.clientY);
          hoveredIdRef.current = hit?.node.id ?? null;
          setCursorStyle(hit ? "grab" : "default");
        }}
        onMouseDown={(e) => {
          const hit = hitNode(e.clientX, e.clientY);
          setAutoOrbit(false);
          if (hit) {
            nodeDragRef.current = {
              active: true,
              nodeId: hit.node.id,
              moved: false,
              lastX: e.clientX,
              lastY: e.clientY,
              scaleAtNode: hit.proj.scale,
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
            const id = nodeDragRef.current.nodeId;
            nodeDragRef.current.active = false;
            nodeDragRef.current.nodeId = null;
            setCursorStyle("grab");
            if (wasClick && id) {
              const found = nodeMap.get(id) || null;
              onSelectNode(found);
            }
            return;
          }
          const wasBgClick = orbitDragRef.current.active && !orbitDragRef.current.moved;
          orbitDragRef.current.active = false;
          setCursorStyle(hitNode(e.clientX, e.clientY) ? "grab" : "default");
          if (wasBgClick) {
            onSelectNode(null);
          }
        }}
        onDoubleClick={(e) => {
          const hit = hitNode(e.clientX, e.clientY);
          if (hit && !hit.node.prunedByRbac) {
            onRerootNode(hit.node.id);
          }
        }}
        onMouseLeave={() => {
          nodeDragRef.current.active = false;
          nodeDragRef.current.nodeId = null;
          orbitDragRef.current.active = false;
          setCursorStyle("default");
        }}
        onWheel={(e) => {
          const factor = e.deltaY > 0 ? 1.09 : 0.91;
          camRef.current.targetDistance = Math.max(
            420,
            Math.min(1450, camRef.current.targetDistance * factor)
          );
        }}
        style={{ display: "block", width: "100%", height: "100%", cursor: cursorStyle }}
      />

      {/* Compact 3D Orbit & Layout Reset Pill */}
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
        <span style={{ color: "var(--text-muted)" }}>Drag node / bg</span>
        <button
          className={`icon-btn ${autoOrbit ? "active" : ""}`}
          style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
          onClick={() => setAutoOrbit((v) => !v)}
        >
          {autoOrbit ? "Orbit: On" : "Orbit: Off"}
        </button>
        <button
          className="icon-btn"
          style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
          onClick={() => {
            camRef.current.targetYaw = 0.45;
            camRef.current.targetPitch = 0.34;
            camRef.current.targetDistance = 850;
            camRef.current.targetCenter = { x: 0, y: 0, z: 0 };
            const fresh = new Map<string, Vec3>();
            for (const [id, p] of baseLayout.entries()) fresh.set(id, { ...p });
            livePosRef.current = fresh;
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
};
