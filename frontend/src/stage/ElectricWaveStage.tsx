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
import type { QueryTriggerId } from "../lib/scenarioQueries";
import type { GraphNode, UseCaseGraphPayload } from "../types/demo";

interface ElectricWaveStageProps {
  graph: UseCaseGraphPayload;
  theme: "nocturnal" | "boardroom";
  dimension: ViewDimension;
  industryColor: string;
  activeBeat: QueryTriggerId;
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
  dimension,
  industryColor,
  activeBeat,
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
  const is2D = dimension === "2d";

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

  // Mutable live positions so users can drag & reposition any individual node smoothly
  const livePosRef = useRef<Map<string, Vec3>>(new Map());
  useEffect(() => {
    const fresh = new Map<string, Vec3>();
    if (is2D) {
      // Clean flat orthographic 2D layout derived from node (x, y) centered around origin
      let mx = 0,
        my = 0;
      for (const n of graph.nodes) {
        mx += n.x;
        my += n.y;
      }
      mx /= Math.max(graph.nodes.length, 1);
      my /= Math.max(graph.nodes.length, 1);
      for (const n of graph.nodes) {
        fresh.set(n.id, { x: (n.x - mx) * 0.92, y: (n.y - my) * 0.92, z: 0 });
      }
    } else {
      for (const [id, p] of baseLayout.entries()) {
        fresh.set(id, { ...p });
      }
    }
    livePosRef.current = fresh;
  }, [baseLayout, graph.nodes, is2D]);

  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const whatIfSet = useMemo(() => new Set(graph.whatIf?.affectedNodeIds || []), [graph]);
  const explainSet = useMemo(() => new Set(graph.explainabilityPath || []), [graph]);

  // Sequential step index along explainabilityPath for deterministic Aha! wave choreography
  const explainIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    (graph.explainabilityPath || []).forEach((id, idx) => {
      if (!map.has(id)) map.set(id, idx);
    });
    return map;
  }, [graph]);

  // Map consecutive explainabilityPath edges (source->target or target->source) to their exact wave step
  const explainEdgeStepMap = useMemo(() => {
    const map = new Map<string, { step: number; forward: boolean }>();
    const path = graph.explainabilityPath || [];
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      map.set(`${a}->${b}`, { step: i, forward: true });
      map.set(`${b}->${a}`, { step: i, forward: false });
    }
    return map;
  }, [graph]);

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
  }, [waveTrigger, speedMode, activeBeat]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    // Subtle cosmic starfield for neo4j.com/sitemap/#graph atmosphere
    const stageStars = Array.from({ length: 110 }, (_, i) => {
      const theta = i * 2.39996;
      const u = ((i * 0.6180339) % 1) * 2 - 1;
      const r = 680 + (i % 5) * 130;
      const s = Math.sqrt(1 - u * u);
      return {
        pos: { x: r * s * Math.cos(theta), y: r * u * 0.72, z: r * s * Math.sin(theta) },
        size: 0.7 + (i % 3) * 0.45,
        phase: i * 0.8,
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
      const cy = h * 0.5 - 10;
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
        cam.targetYaw += dt * 0.12;
      }
      stepOrbitCamera(cam, 0.11);

      const project3D = (pt: Vec3, c: typeof cam, x0: number, y0: number) =>
        projectPoint(pt, c, x0, y0, dimension);

      const isAhaMode = activeBeat === "aha" && explainIndexMap.size >= 2;
      const hopRate = speedMode === "lightning" ? 7.5 : isAhaMode ? 1.55 : 1.35;
      const elapsedSec = Math.max(0, (now - waveStartRef.current) / 1000);
      const waveFront = elapsedSec * hopRate;

      ctx.clearRect(0, 0, w, h);

      // Subtle multi-hue cosmic starfield matching neo4j.com/sitemap/#graph
      if (!isLight) {
        const starColors = ["180,218,255", "255,215,150", "160,240,215", "210,225,255"];
        for (let si = 0; si < stageStars.length; si++) {
          const s = stageStars[si];
          const p = project3D(s.pos, cam, cx, cy);
          if (!p.visible) continue;
          const twinkle = 0.12 + 0.15 * Math.sin(t * 0.85 + s.phase);
          ctx.fillStyle = `rgba(${starColors[si % starColors.length]}, ${(twinkle * p.fog).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, Math.max(0.5, s.size * p.scale * 0.9), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Subtle expanding shockwave pulse only at the root on wave start
      const rootPos = posMap.get(activeRootId) || { x: 0, y: 0, z: 0 };
      if (!isAhaMode && waveFront <= maxHop + 1.1 && !reducedMotion) {
        const waveR = Math.max(12, waveFront * 82);
        const alpha = Math.max(0, 0.28 * (1 - waveFront / (maxHop + 1.2)));
        draw3DOrbitalRing(ctx, cam, cx, cy, rootPos, waveR, 0, 0, "#5dd8ff", alpha, 1.4);
      }

      // Hover / manual selection spotlight (NEVER suppresses active Aha! critical-path wave)
      const hoverId = hoveredIdRef.current;
      const focusId = hoverId || (!isAhaMode ? selectedNodeId : null);
      const litSet = new Set<string>();
      if (focusId) {
        litSet.add(focusId);
        for (const e of graph.edges) {
          if (e.source === focusId) litSet.add(e.target);
          if (e.target === focusId) litSet.add(e.source);
        }
      }

      // Pre-project all nodes with crisp sitemap-style radii
      const projMap = new Map<string, ProjectedPoint>();
      const projectedList: Array<{ node: GraphNode; proj: ProjectedPoint; radius: number }> = [];
      for (const n of graph.nodes) {
        const p3 = posMap.get(n.id) || { x: 0, y: 0, z: 0 };
        const proj = project3D(p3, cam, cx, cy);
        projMap.set(n.id, proj);
        if (proj.visible) {
          const isRoot = n.id === activeRootId;
          const baseR =
            (isRoot ? 10.5 : n.role === "alert" ? 9 : 7.5) +
            (gdsActive ? n.centrality * 4.2 : 0);
          projectedList.push({
            node: n,
            proj,
            radius: Math.max(4, baseR * proj.scale * 1.05),
          });
        }
      }

      // 3. Draw Razor-Sharp Filaments & High-Contrast Electric Wave Bolts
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
        const pathEntry = explainEdgeStepMap.get(`${src.id}->${tgt.id}`);
        const isExplainEdge =
          Boolean(pathEntry) ||
          Boolean(e.onCriticalPath) ||
          (explainSet.has(src.id) && explainSet.has(tgt.id));
        const isWhatIfEdge = whatIfActive && whatIfSet.has(src.id) && whatIfSet.has(tgt.id);

        // Determine traversal direction and wave progress along this edge
        let from3: Vec3;
        let to3: Vec3;
        let startStep: number;
        let edgeProg: number;

        if (isAhaMode) {
          if (pathEntry) {
            from3 = pathEntry.forward ? p3S : p3T;
            to3 = pathEntry.forward ? p3T : p3S;
            startStep = pathEntry.step;
            edgeProg = Math.max(0, Math.min(1, waveFront - startStep));
          } else if (isExplainEdge) {
            const idxS = explainIndexMap.get(src.id) ?? hopMap.get(src.id) ?? 0;
            const idxT = explainIndexMap.get(tgt.id) ?? hopMap.get(tgt.id) ?? 0;
            from3 = idxS <= idxT ? p3S : p3T;
            to3 = idxS <= idxT ? p3T : p3S;
            startStep = Math.min(idxS, idxT);
            edgeProg = Math.max(0, Math.min(1, waveFront - startStep));
          } else {
            // Non-path background edge during Aha! beat stays softly dimmed so the critical path pops
            from3 = p3S;
            to3 = p3T;
            startStep = 99;
            edgeProg = 0;
          }
        } else {
          const hS = hopMap.get(src.id) ?? 0;
          const hT = hopMap.get(tgt.id) ?? 0;
          from3 = hS <= hT ? p3S : p3T;
          to3 = hS <= hT ? p3T : p3S;
          startStep = Math.min(hS, hT);
          edgeProg = Math.max(0, Math.min(1, waveFront - startStep));
        }

        const isSpotlight = !focusId || (litSet.has(src.id) && litSet.has(tgt.id));
        const avgFog = (prS.fog + prT.fog) * 0.5;
        const archH = isExplainEdge ? 22 : 12;

        if (prunedEdge) {
          ctx.save();
          ctx.strokeStyle = "rgba(255, 77, 94, 0.32)";
          ctx.setLineDash([4, 6]);
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          const mid = project3D(eval3DArc(from3, to3, 10, 0.5), cam, cx, cy);
          ctx.moveTo(prS.sx, prS.sy);
          ctx.quadraticCurveTo(mid.sx, mid.sy, prT.sx, prT.sy);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        // Base hair-thin additive filament
        ctx.save();
        if (!isLight) ctx.globalCompositeOperation = "lighter";
        const baseEdgeAlpha = isAhaMode
          ? isExplainEdge
            ? 0.24
            : 0.14
          : xrayMode
          ? 0.6
          : isSpotlight
          ? 0.3
          : 0.08;
        ctx.globalAlpha = baseEdgeAlpha * avgFog;
        ctx.strokeStyle = isLight ? "#64748b" : "#93c5fd";
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        const midBase = project3D(eval3DArc(from3, to3, archH, 0.5), cam, cx, cy);
        const pFrom = project3D(from3, cam, cx, cy);
        const pTo = project3D(to3, cam, cx, cy);
        ctx.moveTo(pFrom.sx, pFrom.sy);
        ctx.quadraticCurveTo(midBase.sx, midBase.sy, pTo.sx, pTo.sy);
        ctx.stroke();
        ctx.restore();

        // Energized Electric Wave Beam — explicitly turns ON full visibility (alpha = 1.0) once traversed!
        if (edgeProg > 0) {
          const isPathHighlight = isExplainEdge || isWhatIfEdge;
          const strokeColor = isWhatIfEdge
            ? "#ff4d5e"
            : isAhaMode && isExplainEdge
            ? "#ffd36b"
            : isExplainEdge
            ? "#4fe39a"
            : industryColor;

          // Never crush traversed path visibility under focusId/fog!
          const beamAlpha =
            isAhaMode && isExplainEdge
              ? 1.0
              : isWhatIfEdge
              ? 1.0
              : isSpotlight
              ? isPathHighlight
                ? 0.96
                : 0.72 * avgFog
              : 0.2;

          const steps = 16;
          const tracePath = () => {
            ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
              const u = (i / steps) * edgeProg;
              const pp = project3D(eval3DArc(from3, to3, archH, u), cam, cx, cy);
              if (i === 0) ctx.moveTo(pp.sx, pp.sy);
              else ctx.lineTo(pp.sx, pp.sy);
            }
          };

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";

          // Outer luminous plasma bloom for path / traveling edges
          if (isPathHighlight || edgeProg < 0.99) {
            ctx.globalAlpha = beamAlpha * (isAhaMode ? 0.42 : 0.28);
            ctx.strokeStyle = strokeColor;
            ctx.lineWidth = (isAhaMode ? 6.5 : 4.8) * Math.max(0.75, (prS.scale + prT.scale) * 0.5);
            ctx.lineCap = "round";
            tracePath();
            ctx.stroke();
          }

          // Razor-sharp vivid core beam
          ctx.globalAlpha = beamAlpha;
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth =
            (isWhatIfEdge ? 2.8 : isAhaMode && isExplainEdge ? 2.8 : isExplainEdge ? 2.2 : 1.5) *
            Math.max(0.75, (prS.scale + prT.scale) * 0.5);
          ctx.lineCap = "round";
          tracePath();
          ctx.stroke();

          // White-hot traveling plasma head while wave is crossing this edge
          if (edgeProg < 0.99) {
            const head = project3D(eval3DArc(from3, to3, archH, edgeProg), cam, cx, cy);
            if (head.visible) {
              const boltR = Math.max(3.5, 5.5 * head.scale);
              const boltGrad = ctx.createRadialGradient(head.sx, head.sy, 0.5, head.sx, head.sy, boltR * 2.4);
              boltGrad.addColorStop(0, "#ffffff");
              boltGrad.addColorStop(0.4, strokeColor);
              boltGrad.addColorStop(1, "rgba(0,0,0,0)");
              ctx.globalAlpha = 1.0;
              ctx.fillStyle = boltGrad;
              ctx.beginPath();
              ctx.arc(head.sx, head.sy, boltR * 2.4, 0, Math.PI * 2);
              ctx.fill();

              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(head.sx, head.sy, Math.max(2.2, 3.4 * head.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Sustained flowing pulse beads along illuminated critical/what-if path
          if (edgeProg >= 0.99 && isPathHighlight && !reducedMotion) {
            const p = (t * 0.72 + startStep * 0.21) % 1;
            const pp = project3D(eval3DArc(from3, to3, archH, p), cam, cx, cy);
            if (pp.visible) {
              ctx.globalAlpha = 0.95;
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(pp.sx, pp.sy, Math.max(2.2, 3.1 * pp.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }

        // Edge relationship labels on X-Ray, hover neighborhood, or lit Aha! path
        const showEdgeLabel =
          xrayMode ||
          (isAhaMode && isExplainEdge && edgeProg >= 0.85) ||
          (focusId && isSpotlight && (src.id === focusId || tgt.id === focusId));
        if (showEdgeLabel) {
          const apex = project3D(eval3DArc(from3, to3, archH, 0.5), cam, cx, cy);
          if (apex.visible) {
            ctx.save();
            ctx.globalAlpha = isAhaMode && isExplainEdge ? 0.95 : apex.fog;
            ctx.font = '600 9px "Fira Code", monospace';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.lineWidth = 3;
            ctx.strokeStyle = isLight ? "rgba(244,247,252,0.9)" : "rgba(4,8,18,0.88)";
            ctx.strokeText(e.type, apex.sx, apex.sy - 6);
            ctx.fillStyle = isAhaMode && isExplainEdge ? "#ffd36b" : isLight ? "#0f172a" : "#a8dcff";
            ctx.fillText(e.type, apex.sx, apex.sy - 6);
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
        const isPathNode = explainIndexMap.has(n.id) || Boolean(n.onCriticalPath);
        const stepIdx = isAhaMode
          ? explainIndexMap.get(n.id) ?? (n.onCriticalPath ? hopMap.get(n.id) ?? 0 : 99)
          : hopMap.get(n.id) ?? 0;

        const activated = isAhaMode ? isPathNode && waveFront >= stepIdx : waveFront >= stepIdx;
        const justHit = activated && waveFront >= stepIdx && waveFront < stepIdx + 0.85;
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

        // Explicit visibility rule:
        //  - In Aha! mode: reached path nodes turn ON full alpha = 1.0 (unreached / off-path dim softly to 0.22)
        //  - In standard wave mode: reached nodes turn ON full visibility (hover spotlight dims non-neighbors to 0.22)
        const nodeAlpha = isAhaMode
          ? activated || isHover
            ? 1.0
            : 0.22 * proj.fog
          : !activated
          ? 0.24 * proj.fog
          : isSpotlight || isWhatIfHit
          ? Math.min(1, proj.fog + 0.14)
          : 0.22 * proj.fog;

        // Bright arrival flash ring the moment the electric wave ignites this node!
        if (justHit && !reducedMotion) {
          const frac = (waveFront - stepIdx) / 0.85;
          const ringColor = isAhaMode ? "#ffd36b" : isWhatIfHit ? "#ff4d5e" : nodeColor;
          draw3DOrbitalRing(
            ctx,
            cam,
            cx,
            cy,
            p3,
            12 + frac * 34,
            0.35,
            0.2,
            ringColor,
            (1 - frac) * 0.92,
            2.2
          );
        }

        // Sustained golden critical-path halo ring on lit Aha! path nodes
        if (isAhaMode && activated) {
          draw3DOrbitalRing(
            ctx,
            cam,
            cx,
            cy,
            p3,
            15 + Math.sin(t * 3 + stepIdx) * 1.2,
            0.45,
            t * 0.5,
            "#ffd36b",
            0.85,
            1.6
          );
        }

        // Alert or What-If crimson outer indicator ring (keeps inner orb color faithful to :Label!)
        if ((isWhatIfHit || n.role === "alert") && (!isAhaMode || activated)) {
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
            isWhatIfHit ? 0.92 : 0.55 * proj.fog,
            isWhatIfHit ? 1.7 : 1.2,
            true
          );
        }

        // Root subtle gyroscopic ring
        if (isRoot) {
          draw3DOrbitalRing(ctx, cam, cx, cy, p3, 17, 0.55, t * 0.7, "#5dd8ff", 0.72 * proj.fog, 1.3);
        }

        // Crisp Neo4j sitemap-style luminous orb
        const litBoost =
          isAhaMode && activated
            ? 1.45
            : isRoot || isWhatIfHit || isSelected || isHover || isDragged
            ? 1.25
            : 0.95;

        draw3DSphere(
          ctx,
          proj.sx,
          proj.sy,
          isAhaMode && activated ? radius * 1.14 : radius,
          nodeColor,
          nodeAlpha,
          isLight,
          litBoost,
          isSelected || isHover || isDragged || (isAhaMode && activated)
        );

        // X-Ray hop badge or GDS centrality score above orb
        if (xrayMode || gdsActive) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, nodeAlpha + 0.15);
          ctx.font = '700 8.5px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "bottom";
          ctx.fillStyle = nodeColor;
          ctx.fillText(
            xrayMode ? `H${hopMap.get(n.id) ?? 0}` : n.centrality.toFixed(2),
            proj.sx,
            proj.sy - radius - 4
          );
          ctx.restore();
        }

        // RBAC Redacted Shield Indicator
        if (hasRedacted) {
          const bx = proj.sx + radius * 0.85;
          const by = proj.sy - radius * 0.85;
          ctx.save();
          ctx.globalAlpha = Math.max(0.45, nodeAlpha);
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

        // Crisp Depth-Scaled Node Title + color-matched :Label with clean canvas text halo
        ctx.save();
        ctx.globalAlpha = isAhaMode
          ? activated || isHover
            ? 1.0
            : 0.22
          : Math.min(1, !activated ? 0.28 : isSpotlight ? proj.fog + 0.2 : 0.2);
        const fontSize = Math.max(
          9.5,
          Math.round(10.5 * Math.min(1.12, Math.max(0.86, proj.scale * 1.05)))
        );
        ctx.font =
          (isAhaMode && activated) || isRoot || isSelected || isHover || isDragged
            ? `700 ${fontSize}px "Public Sans", sans-serif`
            : `600 ${fontSize}px "Public Sans", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const displayTitle = n.title.length > 24 ? `${n.title.slice(0, 22)}…` : n.title;
        const labelY = proj.sy + radius + 6;
        ctx.lineWidth = 3;
        ctx.lineJoin = "round";
        ctx.strokeStyle = isLight ? "rgba(244,247,252,0.92)" : "rgba(4,8,18,0.88)";
        ctx.strokeText(displayTitle, proj.sx, labelY);
        ctx.fillStyle = isLight ? "#0b162e" : activated ? "#ffffff" : "#8ea4c8";
        ctx.fillText(displayTitle, proj.sx, labelY);

        ctx.font = '600 8.5px "Fira Code", monospace';
        ctx.strokeText(`:${n.label}`, proj.sx, labelY + fontSize + 2);
        ctx.fillStyle = labelColor;
        ctx.fillText(`:${n.label}`, proj.sx, labelY + fontSize + 2);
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
    activeBeat,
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
    explainIndexMap,
    explainEdgeStepMap,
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
          // 1. Individual Node Dragging (1:1 in 2D, camera-plane in 3D)
          if (nodeDragRef.current.active && nodeDragRef.current.nodeId) {
            const dx = e.clientX - nodeDragRef.current.lastX;
            const dy = e.clientY - nodeDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) nodeDragRef.current.moved = true;
            const cur = livePosRef.current.get(nodeDragRef.current.nodeId);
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

          // 2. Empty Background Pan (2D) or Camera Orbit (3D)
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
        <span style={{ color: "var(--text-muted)" }}>
          {is2D ? "Drag node / pan" : "Drag node / orbit"}
        </span>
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
