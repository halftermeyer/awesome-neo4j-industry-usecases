import React, { useEffect, useMemo, useRef } from "react";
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
  const cameraRef = useRef({ x: 0, y: 0, scale: 1.0, dragging: false, lastX: 0, lastY: 0 });
  const hoveredIdRef = useRef<string | null>(null);
  const waveStartRef = useRef<number>(performance.now());

  const hopMap = useMemo(() => computeDynamicHops(graph, activeRootId), [graph, activeRootId]);
  const maxHop = useMemo(() => Math.max(...Array.from(hopMap.values()), 1), [hopMap]);
  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const whatIfSet = useMemo(() => new Set(graph.whatIf?.affectedNodeIds || []), [graph]);
  const explainSet = useMemo(() => new Set(graph.explainabilityPath || []), [graph]);

  // Reset wave clock whenever use case, trigger, root, or speed changes
  useEffect(() => {
    waveStartRef.current = performance.now();
  }, [graph.useCase.id, waveTrigger, activeRootId, speedMode]);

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
      // Leave generous breathing room for left NarrativeCard & right CodePanel
      const stageW = Math.max(460, w - 770);
      const stageH = Math.max(360, h - 240);
      const fit = Math.min(stageW / 1060, stageH / 640, 1.05);
      cameraRef.current.scale = Math.max(0.58, fit);
      cameraRef.current.x = 0;
      cameraRef.current.y = -6;
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = (now: number) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const cam = cameraRef.current;
      const isLight = theme === "boardroom";
      const t = now * 0.001;

      // Wave progression (hops per second)
      const hopRate = speedMode === "lightning" ? 7.5 : 1.35;
      const elapsedSec = Math.max(0, (now - waveStartRef.current) / 1000);
      const waveFront = elapsedSec * hopRate;

      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.translate(w * 0.5 + cam.x, h * 0.5 + cam.y);
      ctx.scale(cam.scale, cam.scale);
      ctx.translate(-560, -340);

      // Subtle concentric hop-distance radar rings centered on active root
      const rootNode = nodeMap.get(activeRootId) || nodeMap.get(graph.rootId);
      if (rootNode) {
        ctx.save();
        ctx.strokeStyle = isLight ? "rgba(2, 132, 199, 0.08)" : "rgba(93, 216, 255, 0.065)";
        ctx.lineWidth = 1;
        for (let r = 1; r <= maxHop; r++) {
          ctx.beginPath();
          ctx.arc(rootNode.x, rootNode.y, r * 105, 0, Math.PI * 2);
          ctx.stroke();
        }
        // Expanding live plasma wavefront ring
        if (waveFront <= maxHop + 1.4) {
          const waveR = Math.max(8, waveFront * 105);
          const alpha = Math.max(0, 0.45 * (1 - waveFront / (maxHop + 1.5)));
          ctx.strokeStyle = isLight
            ? `rgba(2, 132, 199, ${alpha.toFixed(3)})`
            : `rgba(93, 216, 255, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(rootNode.x, rootNode.y, waveR, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Compute spotlight set when a node is selected or hovered
      const focusId = selectedNodeId || hoveredIdRef.current;
      const litSet = new Set<string>();
      if (focusId) {
        litSet.add(focusId);
        for (const e of graph.edges) {
          if (e.source === focusId) litSet.add(e.target);
          if (e.target === focusId) litSet.add(e.source);
        }
      }

      // 1. Draw Edges + Traveling Electric Wave Pulses
      for (const e of graph.edges) {
        const src = nodeMap.get(e.source);
        const tgt = nodeMap.get(e.target);
        if (!src || !tgt) continue;

        const prunedEdge = Boolean(src.prunedByRbac || tgt.prunedByRbac);
        const hS = hopMap.get(src.id) ?? 0;
        const hT = hopMap.get(tgt.id) ?? 0;
        const from = hS <= hT ? src : tgt;
        const to = hS <= hT ? tgt : src;
        const startHop = Math.min(hS, hT);
        const edgeProg = Math.max(0, Math.min(1, waveFront - startHop));

        const isExplainEdge =
          e.onCriticalPath || (explainSet.has(src.id) && explainSet.has(tgt.id));
        const isWhatIfEdge = whatIfActive && whatIfSet.has(src.id) && whatIfSet.has(tgt.id);
        const isSpotlight = !focusId || (litSet.has(src.id) && litSet.has(tgt.id));

        if (prunedEdge) {
          ctx.save();
          ctx.strokeStyle = "rgba(255, 77, 94, 0.25)";
          ctx.setLineDash([4, 6]);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(src.x, src.y);
          ctx.lineTo(tgt.x, tgt.y);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        // Base dim edge
        ctx.save();
        ctx.globalAlpha = xrayMode ? 0.9 : isSpotlight ? 0.28 : 0.08;
        ctx.strokeStyle = isLight ? "#64748b" : "#6ea2d8";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
        ctx.restore();

        // Energized plasma trace once wave reaches startHop
        if (edgeProg > 0) {
          const ex = from.x + (to.x - from.x) * edgeProg;
          const ey = from.y + (to.y - from.y) * edgeProg;
          const strokeColor = isWhatIfEdge
            ? "#ff4d5e"
            : isExplainEdge
            ? "#4fe39a"
            : industryColor;

          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = isSpotlight ? (isExplainEdge || isWhatIfEdge ? 0.92 : 0.62) : 0.14;
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = isWhatIfEdge ? 3.2 : isExplainEdge ? 2.8 : 1.9;
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();

          // Leading plasma bolt spark
          if (edgeProg < 0.99) {
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(ex, ey, 3.6, 0, Math.PI * 2);
            ctx.fill();
          }

          // Continuous subtle flow pulse along Explainability / Critical Path ribbon
          if (edgeProg >= 0.99 && (isExplainEdge || isWhatIfEdge)) {
            const p = (t * 0.65 + startHop * 0.23) % 1;
            const px = from.x + (to.x - from.x) * p;
            const py = from.y + (to.y - from.y) * p;
            ctx.fillStyle = isWhatIfEdge ? "#ffd5da" : "#d8ffec";
            ctx.beginPath();
            ctx.arc(px, py, 2.8, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // Relationship type pill in X-Ray mode or when spotlighted
        if (xrayMode || (focusId && isSpotlight && (src.id === focusId || tgt.id === focusId))) {
          const mx = (src.x + tgt.x) * 0.5;
          const my = (src.y + tgt.y) * 0.5;
          ctx.font = '600 9px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = isLight ? "#0f172a" : "#9fd8ff";
          ctx.fillText(e.type, mx, my - 6);
        }
      }

      // 2. Draw Nodes
      for (const n of graph.nodes) {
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

        const baseR =
          (isRoot ? 21 : n.role === "alert" ? 16 : 13) +
          (gdsActive ? n.centrality * 11 : 0);

        // Determine node color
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

        // Pruned by Neo4j PBAC / ABAC — draw ghosted red dashed silhouette with LOCKED tag
        if (isPruned) {
          ctx.save();
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = "#ff4d5e";
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(n.x, n.y, baseR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = '700 9px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#ff4d5e";
          ctx.fillText("PRUNED", n.x, n.y);
          ctx.font = '500 10px "Public Sans", sans-serif';
          ctx.fillStyle = isLight ? "#991b1b" : "rgba(255, 160, 170, 0.78)";
          ctx.fillText(n.label, n.x, n.y + baseR + 10);
          ctx.restore();
          continue;
        }

        ctx.save();
        ctx.globalAlpha = !activated ? 0.25 : isSpotlight ? 1 : 0.22;

        // Activation shockwave ring
        if (justHit) {
          const frac = (waveFront - hop) / 0.85;
          ctx.strokeStyle = nodeColor;
          ctx.globalAlpha = (1 - frac) * 0.75;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(n.x, n.y, baseR + frac * 34, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = isSpotlight ? 1 : 0.22;
        }

        // Glow halo
        if (activated) {
          const pulse = isRoot || isWhatIfHit || n.role === "alert" ? 1 + 0.14 * Math.sin(t * 3 + hop) : 1;
          const haloR = (baseR + (isSelected || isHover ? 18 : 13)) * pulse;
          const grad = ctx.createRadialGradient(n.x, n.y, baseR * 0.2, n.x, n.y, haloR);
          grad.addColorStop(0, nodeColor);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(n.x, n.y, haloR, 0, Math.PI * 2);
          ctx.fill();
        }

        // What-If crimson danger ring
        if (isWhatIfHit) {
          ctx.strokeStyle = "#ff4d5e";
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.arc(n.x, n.y, baseR + 7, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Node disk
        ctx.fillStyle = isLight ? "#ffffff" : "#061026";
        ctx.beginPath();
        ctx.arc(n.x, n.y, baseR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isSelected ? "#ffffff" : nodeColor;
        ctx.lineWidth = isSelected || isHover ? 3.2 : isRoot ? 3 : 2.2;
        ctx.stroke();

        // Inner badge (hop number in X-Ray or GDS score, else glowing core)
        if (xrayMode) {
          ctx.font = '700 10px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = nodeColor;
          ctx.fillText(`H${hop}`, n.x, n.y);
        } else if (gdsActive) {
          ctx.font = '700 9.5px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = nodeColor;
          ctx.fillText(n.centrality.toFixed(2), n.x, n.y);
        } else {
          ctx.fillStyle = nodeColor;
          ctx.beginPath();
          ctx.arc(n.x, n.y, baseR * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }

        // RBAC Redacted Shield Indicator
        if (hasRedacted) {
          ctx.fillStyle = "#ffa24d";
          ctx.beginPath();
          ctx.arc(n.x + baseR * 0.78, n.y - baseR * 0.78, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = '800 8px "Fira Code", monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#081024";
          ctx.fillText("R", n.x + baseR * 0.78, n.y - baseR * 0.78 + 0.5);
        }

        // Node Title + Label caption
        ctx.font = isRoot || isSelected || isHover
          ? '700 11.5px "Public Sans", sans-serif'
          : '600 10.5px "Public Sans", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = isLight ? "#0b162e" : activated ? "#f1f6ff" : "#7e95bc";
        const displayTitle = n.title.length > 26 ? `${n.title.slice(0, 24)}…` : n.title;
        ctx.fillText(displayTitle, n.x, n.y + baseR + 6);

        ctx.font = '500 9px "Fira Code", monospace';
        ctx.fillStyle = isLight ? "#475569" : "#8aa6d4";
        ctx.fillText(`:${n.label}`, n.x, n.y + baseR + 20);

        ctx.restore();
      }

      ctx.restore();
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
    nodeMap,
    whatIfSet,
    explainSet,
  ]);

  const toGraphCoords = (clientX: number, clientY: number) => {
    const cam = cameraRef.current;
    return {
      x: (clientX - window.innerWidth * 0.5 - cam.x) / cam.scale + 560,
      y: (clientY - window.innerHeight * 0.5 - cam.y) / cam.scale + 340,
    };
  };

  const hitNode = (clientX: number, clientY: number): GraphNode | null => {
    const pt = toGraphCoords(clientX, clientY);
    for (let i = graph.nodes.length - 1; i >= 0; i--) {
      const n = graph.nodes[i];
      const dx = pt.x - n.x;
      const dy = pt.y - n.y;
      if (dx * dx + dy * dy <= 28 * 28) return n;
    }
    return null;
  };

  return (
    <canvas
      ref={canvasRef}
      onMouseMove={(e) => {
        const cam = cameraRef.current;
        if (cam.dragging) {
          cam.x += e.clientX - cam.lastX;
          cam.y += e.clientY - cam.lastY;
          cam.lastX = e.clientX;
          cam.lastY = e.clientY;
          return;
        }
        hoveredIdRef.current = hitNode(e.clientX, e.clientY)?.id ?? null;
      }}
      onMouseDown={(e) => {
        const hit = hitNode(e.clientX, e.clientY);
        if (hit) {
          onSelectNode(hit);
          return;
        }
        onSelectNode(null);
        cameraRef.current.dragging = true;
        cameraRef.current.lastX = e.clientX;
        cameraRef.current.lastY = e.clientY;
      }}
      onDoubleClick={(e) => {
        const hit = hitNode(e.clientX, e.clientY);
        if (hit && !hit.prunedByRbac) {
          onRerootNode(hit.id);
        }
      }}
      onMouseUp={() => {
        cameraRef.current.dragging = false;
      }}
      onMouseLeave={() => {
        cameraRef.current.dragging = false;
      }}
      onWheel={(e) => {
        const factor = e.deltaY < 0 ? 1.08 : 0.92;
        cameraRef.current.scale = Math.max(0.45, Math.min(2.2, cameraRef.current.scale * factor));
      }}
      style={{ display: "block", width: "100%", height: "100%", cursor: "grab" }}
    />
  );
};
