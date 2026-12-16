import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  createOrbitCamera,
  draw3DFloorGrid,
  draw3DOrbitalRing,
  draw3DSphere,
  eval3DArc,
  project3D,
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

/** Deterministic 3D spherical-dome coordinates grouped by BFS hop for unmistakable 3D spatial depth. */
function build3DNodePositions(
  graph: UseCaseGraphPayload,
  hopMap: Map<string, number>,
  rootId: string
): Map<string, Vec3> {
  const byHop = new Map<number, GraphNode[]>();
  for (const n of graph.nodes) {
    const h = hopMap.get(n.id) ?? 0;
    const arr = byHop.get(h) || [];
    arr.push(n);
    byHop.set(h, arr);
  }

  const posMap = new Map<string, Vec3>();
  const maxHop = Math.max(...Array.from(byHop.keys()), 1);

  for (const [hop, group] of Array.from(byHop.entries()).sort((a, b) => a[0] - b[0])) {
    if (hop === 0 && group.length === 1) {
      // Elevate root node slightly above the equatorial plane as the focal beacon
      posMap.set(group[0].id, { x: 0, y: -42, z: 0 });
      continue;
    }
    const frac = hop / Math.max(maxHop, 1);
    const radius = 120 + frac * 190;
    const count = group.length;
    group.forEach((node, idx) => {
      const angle = (idx / Math.max(count, 1)) * Math.PI * 2 + hop * 0.72;
      // Sculpted 3D elevation wave: critical-path nodes float higher; outer hops descend toward floor
      const elevWave =
        (node.onCriticalPath ? -48 : 18) +
        Math.sin(angle * 2 + hop) * 58 +
        (frac - 0.35) * 70;
      const radialJitter = 1 + (idx % 2 === 0 ? 0.08 : -0.07);
      posMap.set(node.id, {
        x: Math.cos(angle) * radius * radialJitter,
        y: elevWave,
        z: Math.sin(angle) * radius * radialJitter,
      });
    });
  }

  // Fallback safeguard
  if (!posMap.has(rootId) && graph.nodes[0]) {
    posMap.set(graph.nodes[0].id, { x: 0, y: -42, z: 0 });
  }
  return posMap;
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

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    []
  );

  const camRef = useRef(createOrbitCamera(0.45, 0.38, 760, 740));
  const dragRef = useRef({ active: false, moved: false, lastX: 0, lastY: 0 });
  const hoveredIdRef = useRef<string | null>(null);
  const waveStartRef = useRef<number>(performance.now());
  const projectedRef = useRef<Array<{ node: GraphNode; proj: ProjectedPoint; radius: number }>>([]);

  const hopMap = useMemo(() => computeDynamicHops(graph, activeRootId), [graph, activeRootId]);
  const maxHop = useMemo(() => Math.max(...Array.from(hopMap.values()), 1), [hopMap]);
  const pos3DMap = useMemo(
    () => build3DNodePositions(graph, hopMap, activeRootId),
    [graph, hopMap, activeRootId]
  );
  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const whatIfSet = useMemo(() => new Set(graph.whatIf?.affectedNodeIds || []), [graph]);
  const explainSet = useMemo(() => new Set(graph.explainabilityPath || []), [graph]);

  // Smooth 3D fly-in camera choreography whenever switching use cases or re-rooting
  useEffect(() => {
    waveStartRef.current = performance.now();
    const cam = camRef.current;
    // Start slightly zoomed out & higher pitch so camera smoothly swoops into the 3D graph
    cam.distance = 980;
    cam.targetDistance = 740;
    cam.targetPitch = 0.36;
    const rootPos = pos3DMap.get(activeRootId) || { x: 0, y: 0, z: 0 };
    cam.targetCenter = { x: rootPos.x * 0.2, y: rootPos.y * 0.2, z: rootPos.z * 0.2 };
  }, [graph.useCase.id, activeRootId, pos3DMap]);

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
      const cy = h * 0.5 - 12;
      const cam = camRef.current;
      const isLight = theme === "boardroom";

      if (autoOrbit && !dragRef.current.active && !reducedMotion) {
        cam.targetYaw += dt * 0.16;
      }
      stepOrbitCamera(cam, 0.11);

      const hopRate = speedMode === "lightning" ? 7.5 : 1.35;
      const elapsedSec = Math.max(0, (now - waveStartRef.current) / 1000);
      const waveFront = elapsedSec * hopRate;

      ctx.clearRect(0, 0, w, h);

      // 1. 3D Perspective Holographic Floor Grid
      const floorY = 185;
      draw3DFloorGrid(ctx, cam, cx, cy, floorY, 380, 95, isLight);

      // 2. 3D Concentric Hop-Horizon Rings + Expanding Geodesic Shockwave Sphere
      const rootPos = pos3DMap.get(activeRootId) || { x: 0, y: -42, z: 0 };
      for (let r = 1; r <= maxHop; r++) {
        draw3DOrbitalRing(
          ctx,
          cam,
          cx,
          cy,
          { x: 0, y: floorY - 1, z: 0 },
          80 + r * 72,
          0,
          0,
          isLight ? "#0284c7" : "#5dd8ff",
          0.11,
          1
        );
      }

      if (waveFront <= maxHop + 1.5 && !reducedMotion) {
        const waveR = Math.max(12, waveFront * 88);
        const alpha = Math.max(0, 0.5 * (1 - waveFront / (maxHop + 1.6)));
        draw3DOrbitalRing(ctx, cam, cx, cy, rootPos, waveR, 0, 0, "#5dd8ff", alpha, 2.2);
        draw3DOrbitalRing(ctx, cam, cx, cy, rootPos, waveR, Math.PI / 2, 0.35, "#4fe39a", alpha * 0.65, 1.4);
      }

      // Focus spotlight set
      const focusId = selectedNodeId || hoveredIdRef.current;
      const litSet = new Set<string>();
      if (focusId) {
        litSet.add(focusId);
        for (const e of graph.edges) {
          if (e.source === focusId) litSet.add(e.target);
          if (e.target === focusId) litSet.add(e.source);
        }
      }

      // Pre-project all nodes
      const projMap = new Map<string, ProjectedPoint>();
      const projectedList: Array<{ node: GraphNode; proj: ProjectedPoint; radius: number }> = [];
      for (const n of graph.nodes) {
        const p3 = pos3DMap.get(n.id) || { x: 0, y: 0, z: 0 };
        const proj = project3D(p3, cam, cx, cy);
        projMap.set(n.id, proj);
        if (proj.visible) {
          const isRoot = n.id === activeRootId;
          const baseR =
            (isRoot ? 19 : n.role === "alert" ? 15 : 12.5) +
            (gdsActive ? n.centrality * 9 : 0);
          projectedList.push({
            node: n,
            proj,
            radius: Math.max(5, baseR * proj.scale * 1.15),
          });
        }
      }

      // 3. Draw Curved 3D Plasma Arcs & Traveling 3D Electric Wave Bolts
      for (const e of graph.edges) {
        const src = nodeMap.get(e.source);
        const tgt = nodeMap.get(e.target);
        if (!src || !tgt) continue;
        const p3S = pos3DMap.get(src.id);
        const p3T = pos3DMap.get(tgt.id);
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
        const archH = isExplainEdge ? 46 : 24;

        if (prunedEdge) {
          ctx.save();
          ctx.strokeStyle = "rgba(255, 77, 94, 0.3)";
          ctx.setLineDash([4, 6]);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          const mid = project3D(eval3DArc(from3, to3, 18, 0.5), cam, cx, cy);
          ctx.moveTo(prS.sx, prS.sy);
          ctx.quadraticCurveTo(mid.sx, mid.sy, prT.sx, prT.sy);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        // Base dim 3D arc
        ctx.save();
        ctx.globalAlpha = (xrayMode ? 0.85 : isSpotlight ? 0.32 : 0.08) * avgFog;
        ctx.strokeStyle = isLight ? "#64748b" : "#7cb2e8";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        const midBase = project3D(eval3DArc(from3, to3, archH, 0.5), cam, cx, cy);
        const pFrom = project3D(from3, cam, cx, cy);
        const pTo = project3D(to3, cam, cx, cy);
        ctx.moveTo(pFrom.sx, pFrom.sy);
        ctx.quadraticCurveTo(midBase.sx, midBase.sy, pTo.sx, pTo.sy);
        ctx.stroke();
        ctx.restore();

        // Energized 3D Plasma Arc as Electric Wave travels through 3D space
        if (edgeProg > 0) {
          const strokeColor = isWhatIfEdge
            ? "#ff4d5e"
            : isExplainEdge
            ? "#4fe39a"
            : industryColor;

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha =
            (isSpotlight ? (isExplainEdge || isWhatIfEdge ? 0.94 : 0.66) : 0.14) * avgFog;
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = (isWhatIfEdge ? 3.2 : isExplainEdge ? 2.8 : 1.9) * Math.max(0.7, (prS.scale + prT.scale) * 0.5);

          const steps = 14;
          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const u = (i / steps) * edgeProg;
            const pp = project3D(eval3DArc(from3, to3, archH, u), cam, cx, cy);
            if (i === 0) ctx.moveTo(pp.sx, pp.sy);
            else ctx.lineTo(pp.sx, pp.sy);
          }
          ctx.stroke();

          // Leading 3D plasma bolt head
          if (edgeProg < 0.99) {
            const head = project3D(eval3DArc(from3, to3, archH, edgeProg), cam, cx, cy);
            if (head.visible) {
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(head.sx, head.sy, Math.max(2.5, 4.2 * head.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Continuous 3D energy pulse particles gliding along Explainability / What-If paths
          if (edgeProg >= 0.99 && (isExplainEdge || isWhatIfEdge) && !reducedMotion) {
            const p = (t * 0.6 + startHop * 0.23) % 1;
            const pp = project3D(eval3DArc(from3, to3, archH, p), cam, cx, cy);
            if (pp.visible) {
              ctx.fillStyle = isWhatIfEdge ? "#ffd5da" : "#e3fff1";
              ctx.beginPath();
              ctx.arc(pp.sx, pp.sy, Math.max(2.2, 3.6 * pp.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }

        // X-Ray or Spotlight 3D relationship label at arc apex
        if (xrayMode || (focusId && isSpotlight && (src.id === focusId || tgt.id === focusId))) {
          const apex = project3D(eval3DArc(from3, to3, archH, 0.5), cam, cx, cy);
          if (apex.visible) {
            ctx.save();
            ctx.globalAlpha = apex.fog;
            ctx.font = '600 9.5px "Fira Code", monospace';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillStyle = isLight ? "#0f172a" : "#a8dcff";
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
        const p3 = pos3DMap.get(n.id) || { x: 0, y: 0, z: 0 };
        const hop = hopMap.get(n.id) ?? 0;
        const activated = waveFront >= hop;
        const justHit = waveFront >= hop && waveFront < hop + 0.85;
        const isRoot = n.id === activeRootId;
        const isSelected = n.id === selectedNodeId;
        const isHover = n.id === hoveredIdRef.current;
        const isSpotlight = !focusId || litSet.has(n.id);
        const isWhatIfHit = whatIfActive && whatIfSet.has(n.id);
        const isPruned = Boolean(n.prunedByRbac);
        const hasRedacted = Boolean(n.redactedFields && n.redactedFields.length > 0);

        let nodeColor = industryColor;
        if (gdsActive) {
          nodeColor = COMMUNITY_PALETTE[n.community % COMMUNITY_PALETTE.length];
        } else if (isWhatIfHit) {
          nodeColor = "#ff4d5e";
        } else if (isRoot) {
          nodeColor = "#5dd8ff";
        } else if (n.role === "alert") {
          nodeColor = "#ff4d5e";
        } else if (n.onCriticalPath) {
          nodeColor = "#4fe39a";
        }

        // Spatial 3D drop-line + floor shadow anchor (makes 3D elevation crystal clear)
        if (!isPruned && (isRoot || n.onCriticalPath || n.role === "alert" || isSelected)) {
          const floorPt = project3D({ x: p3.x, y: floorY, z: p3.z }, cam, cx, cy);
          if (floorPt.visible) {
            ctx.save();
            ctx.strokeStyle = nodeColor;
            ctx.globalAlpha = (isSpotlight ? 0.22 : 0.06) * proj.fog;
            ctx.setLineDash([2, 4]);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(proj.sx, proj.sy + radius);
            ctx.lineTo(floorPt.sx, floorPt.sy);
            ctx.stroke();
            ctx.fillStyle = nodeColor;
            ctx.globalAlpha = (isSpotlight ? 0.34 : 0.08) * floorPt.fog;
            ctx.beginPath();
            ctx.ellipse(
              floorPt.sx,
              floorPt.sy,
              Math.max(3, 7 * floorPt.scale),
              Math.max(1.5, 3 * floorPt.scale),
              0,
              0,
              Math.PI * 2
            );
            ctx.fill();
            ctx.restore();
          }
        }

        // Pruned by Neo4j PBAC / ABAC -> 3D wireframe red cage + PRUNED tag
        if (isPruned) {
          draw3DOrbitalRing(ctx, cam, cx, cy, p3, 20, 0.4, t * 0.5, "#ff4d5e", 0.7 * proj.fog, 1.5, true);
          draw3DOrbitalRing(ctx, cam, cx, cy, p3, 20, -0.9, -t * 0.4, "#ff4d5e", 0.5 * proj.fog, 1.2, true);
          ctx.save();
          ctx.globalAlpha = 0.85 * proj.fog;
          ctx.font = '700 9.5px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#ff4d5e";
          ctx.fillText("PRUNED", proj.sx, proj.sy);
          ctx.font = '500 10px "Public Sans", sans-serif';
          ctx.fillStyle = isLight ? "#991b1b" : "rgba(255, 165, 175, 0.82)";
          ctx.fillText(`:${n.label}`, proj.sx, proj.sy + radius + 10);
          ctx.restore();
          continue;
        }

        const nodeAlpha = (!activated ? 0.25 : isSpotlight ? 1 : 0.22) * proj.fog;

        // 3D activation shockwave ring
        if (justHit && !reducedMotion) {
          const frac = (waveFront - hop) / 0.85;
          draw3DOrbitalRing(
            ctx,
            cam,
            cx,
            cy,
            p3,
            18 + frac * 44,
            0.35,
            0.2,
            nodeColor,
            (1 - frac) * 0.8 * proj.fog,
            2.2
          );
        }

        // What-If crimson 3D blast halo ring
        if (isWhatIfHit) {
          draw3DOrbitalRing(
            ctx,
            cam,
            cx,
            cy,
            p3,
            26 + Math.sin(t * 4) * 3,
            0.65,
            t * 0.8,
            "#ff4d5e",
            0.85 * proj.fog,
            1.8,
            true
          );
        }

        // Root 3D gyroscopic ring
        if (isRoot) {
          draw3DOrbitalRing(ctx, cam, cx, cy, p3, 28, 0.55, t * 0.7, "#5dd8ff", 0.75 * proj.fog, 1.5);
        }

        // True 3D specular sphere orb
        draw3DSphere(
          ctx,
          proj.sx,
          proj.sy,
          radius,
          nodeColor,
          nodeAlpha,
          isLight,
          isRoot || isWhatIfHit || isSelected || isHover ? 1.3 : 1.0,
          isSelected || isHover
        );

        // X-Ray hop badge or GDS centrality score inside orb
        if (xrayMode || gdsActive) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, nodeAlpha + 0.15);
          ctx.font = `700 ${Math.max(8, Math.round(9.5 * proj.scale))}px "Fira Code", monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#ffffff";
          ctx.fillText(xrayMode ? `H${hop}` : n.centrality.toFixed(2), proj.sx, proj.sy);
          ctx.restore();
        }

        // RBAC Redacted Shield Indicator
        if (hasRedacted) {
          const bx = proj.sx + radius * 0.78;
          const by = proj.sy - radius * 0.78;
          ctx.save();
          ctx.globalAlpha = proj.fog;
          ctx.fillStyle = "#ffa24d";
          ctx.beginPath();
          ctx.arc(bx, by, Math.max(5, 6.5 * proj.scale), 0, Math.PI * 2);
          ctx.fill();
          ctx.font = '800 8px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#081024";
          ctx.fillText("R", bx, by + 0.5);
          ctx.restore();
        }

        // Depth-scaled Node Title + :Label
        ctx.save();
        ctx.globalAlpha = Math.min(1, (!activated ? 0.35 : isSpotlight ? proj.fog + 0.12 : 0.2));
        const fontSize = Math.max(9.5, Math.round(11 * Math.min(1.16, Math.max(0.82, proj.scale * 1.08))));
        ctx.font =
          isRoot || isSelected || isHover
            ? `700 ${fontSize}px "Public Sans", sans-serif`
            : `600 ${fontSize}px "Public Sans", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = isLight ? "#0b162e" : activated ? "#f1f6ff" : "#7e95bc";
        const displayTitle = n.title.length > 26 ? `${n.title.slice(0, 24)}…` : n.title;
        ctx.fillText(displayTitle, proj.sx, proj.sy + radius + 5);

        ctx.font = '500 9px "Fira Code", monospace';
        ctx.fillStyle = isLight ? "#475569" : "#8aa6d4";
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
    speedMode,
    xrayMode,
    whatIfActive,
    gdsActive,
    activeRootId,
    selectedNodeId,
    hopMap,
    maxHop,
    pos3DMap,
    nodeMap,
    whatIfSet,
    explainSet,
    autoOrbit,
    reducedMotion,
  ]);

  const hitNode = (clientX: number, clientY: number): GraphNode | null => {
    const list = projectedRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const { node, proj, radius } = list[i];
      const dx = clientX - proj.sx;
      const dy = clientY - proj.sy;
      const hitR = Math.max(radius + 9, 18);
      if (dx * dx + dy * dy <= hitR * hitR) return node;
    }
    return null;
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas
        ref={canvasRef}
        onMouseMove={(e) => {
          if (dragRef.current.active) {
            const dx = e.clientX - dragRef.current.lastX;
            const dy = e.clientY - dragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) dragRef.current.moved = true;
            camRef.current.targetYaw += dx * 0.0068;
            camRef.current.targetPitch = Math.max(
              -1.05,
              Math.min(1.05, camRef.current.targetPitch + dy * 0.0055)
            );
            dragRef.current.lastX = e.clientX;
            dragRef.current.lastY = e.clientY;
            return;
          }
          hoveredIdRef.current = hitNode(e.clientX, e.clientY)?.id ?? null;
        }}
        onMouseDown={(e) => {
          dragRef.current = { active: true, moved: false, lastX: e.clientX, lastY: e.clientY };
          setAutoOrbit(false);
        }}
        onMouseUp={(e) => {
          const wasClick = dragRef.current.active && !dragRef.current.moved;
          dragRef.current.active = false;
          if (!wasClick) return;
          const hit = hitNode(e.clientX, e.clientY);
          onSelectNode(hit);
        }}
        onDoubleClick={(e) => {
          const hit = hitNode(e.clientX, e.clientY);
          if (hit && !hit.prunedByRbac) {
            onRerootNode(hit.id);
          }
        }}
        onMouseLeave={() => {
          dragRef.current.active = false;
        }}
        onWheel={(e) => {
          const factor = e.deltaY > 0 ? 1.09 : 0.91;
          camRef.current.targetDistance = Math.max(
            380,
            Math.min(1350, camRef.current.targetDistance * factor)
          );
        }}
        style={{ display: "block", width: "100%", height: "100%", cursor: "grab" }}
      />

      {/* Compact 3D Orbit Camera Control Pill */}
      <div
        className="glass-pill"
        style={{
          position: "fixed",
          top: 68,
          left: 376,
          zIndex: 28,
          padding: "4px 8px",
          fontSize: 11,
        }}
      >
        <span style={{ color: "var(--text-muted)" }}>3D Stage</span>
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
            camRef.current.targetPitch = 0.38;
            camRef.current.targetDistance = 740;
            camRef.current.targetCenter = { x: 0, y: 0, z: 0 };
          }}
        >
          Reset
        </button>
      </div>
    </div>
  );
};
