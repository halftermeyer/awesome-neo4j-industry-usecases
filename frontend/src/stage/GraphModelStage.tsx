import React, { useEffect, useMemo, useRef, useState } from "react";
import { buildLabelColorMap } from "../lib/labelColors";
import {
  createOrbitCamera,
  draw3DSphere,
  eval3DArc,
  project3D,
  screenDeltaToWorld3D,
  stepOrbitCamera,
  type ProjectedPoint,
  type Vec3,
} from "../lib/projection3d";
import { extractGraphSchema, type DerivedNodeType, type DerivedRelType } from "../lib/schemaArtifacts";
import type { UseCaseGraphPayload } from "../types/demo";

export type SchemaSelection =
  | { kind: "node"; label: string }
  | { kind: "rel"; key: string }
  | null;

interface GraphModelStageProps {
  graph: UseCaseGraphPayload;
  theme: "nocturnal" | "boardroom";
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

function computeSchemaLayout3D(nodeTypes: DerivedNodeType[]): Map<string, Vec3> {
  const map = new Map<string, Vec3>();
  const count = nodeTypes.length;
  if (count === 0) return map;
  if (count === 1) {
    map.set(nodeTypes[0].label, { x: 0, y: 0, z: 0 });
    return map;
  }

  // Spacious 3D constellation ring with gentle alternating elevation so every label & relationship breathes
  const radius = count <= 4 ? 195 : count <= 7 ? 235 : 265;
  nodeTypes.forEach((nt, idx) => {
    const theta = (idx / count) * Math.PI * 2 - Math.PI / 2;
    const elev = count <= 3 ? (idx === 0 ? -40 : 30) : Math.sin(idx * 1.65) * 78;
    const rJitter = radius + (idx % 2 === 0 ? 18 : -18);
    map.set(nt.label, {
      x: Math.cos(theta) * rJitter,
      y: elev,
      z: Math.sin(theta) * rJitter,
    });
  });
  return map;
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  tipX: number,
  tipY: number,
  size: number,
  color: string,
  alpha: number
): void {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - size * Math.cos(angle - 0.42), tipY - size * Math.sin(angle - 0.42));
  ctx.lineTo(tipX - size * Math.cos(angle + 0.42), tipY - size * Math.sin(angle + 0.42));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export const GraphModelStage: React.FC<GraphModelStageProps> = ({
  graph,
  theme,
  industryColor,
  selection,
  onSelect,
  onBackToInstance,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [cursorStyle, setCursorStyle] = useState<"default" | "grab" | "grabbing" | "pointer">("grab");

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

  const { nodeTypes, relTypes } = useMemo(() => extractGraphSchema(graph), [graph]);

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

  const baseLayout = useMemo(() => computeSchemaLayout3D(nodeTypes), [nodeTypes]);
  const livePosRef = useRef<Map<string, Vec3>>(new Map());
  useEffect(() => {
    const fresh = new Map<string, Vec3>();
    for (const [lbl, p] of baseLayout.entries()) fresh.set(lbl, { ...p });
    livePosRef.current = fresh;
  }, [baseLayout]);

  const camRef = useRef(createOrbitCamera(0.35, 0.28, 760, 760));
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
  const projectedNodesRef = useRef<Array<{ nt: DerivedNodeType; proj: ProjectedPoint; radius: number }>>([]);
  const projectedRelsRef = useRef<Array<{ key: string; lx: number; ly: number }>>([]);

  useEffect(() => {
    const cam = camRef.current;
    cam.distance = 920;
    cam.targetDistance = 740;
    cam.targetPitch = 0.28;
    cam.targetCenter = { x: 0, y: 0, z: 0 };
  }, [graph.useCase.id]);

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
      const cy = h * 0.5 - 8;
      const cam = camRef.current;
      const isLight = theme === "boardroom";
      const posMap = livePosRef.current;

      if (
        autoOrbit &&
        !orbitDragRef.current.active &&
        !nodeDragRef.current.active &&
        !reducedMotion
      ) {
        cam.targetYaw += dt * 0.1;
      }
      stepOrbitCamera(cam, 0.11);

      ctx.clearRect(0, 0, w, h);

      // 1. Subtle multi-hue cosmic starfield
      if (!isLight) {
        const starColors = ["180,218,255", "255,215,150", "160,240,215", "210,225,255"];
        for (let si = 0; si < stars.length; si++) {
          const s = stars[si];
          const p = project3D(s.pos, cam, cx, cy);
          if (!p.visible) continue;
          const twinkle = 0.12 + 0.15 * Math.sin(t * 0.85 + s.phase);
          ctx.fillStyle = `rgba(${starColors[si % starColors.length]}, ${(twinkle * p.fog).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, Math.max(0.5, s.size * p.scale * 0.9), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Active focus (hover takes temporary precedence over click selection)
      const activeNodeFocus =
        hoveredNodeRef.current || (selection?.kind === "node" ? selection.label : null);
      const activeRelFocus =
        hoveredRelRef.current || (selection?.kind === "rel" ? selection.key : null);

      const litLabels = new Set<string>();
      if (activeNodeFocus) {
        litLabels.add(activeNodeFocus);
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
      const hasFocus = Boolean(activeNodeFocus || activeRelFocus);

      // Pre-project all schema node labels
      const projMap = new Map<string, ProjectedPoint>();
      const projectedList: Array<{ nt: DerivedNodeType; proj: ProjectedPoint; radius: number }> = [];
      for (const nt of nodeTypes) {
        const p3 = posMap.get(nt.label) || { x: 0, y: 0, z: 0 };
        const proj = project3D(p3, cam, cx, cy);
        projMap.set(nt.label, proj);
        if (proj.visible) {
          const baseR = 11.5 + Math.min(4.5, Math.sqrt(Math.max(nt.count, 1)) * 1.4);
          projectedList.push({
            nt,
            proj,
            radius: Math.max(5.5, baseR * proj.scale * 1.05),
          });
        }
      }

      // 2. Draw hair-thin additive luminous directed relationship filaments + arrowheads + labels
      const relHitAnchors: Array<{ key: string; lx: number; ly: number }> = [];

      for (const se of schemaEdges) {
        const { rel, key, isSelfLoop, pairIndex, pairTotal } = se;
        const p3S = posMap.get(rel.sourceLabel);
        const p3T = posMap.get(rel.targetLabel);
        const prS = projMap.get(rel.sourceLabel);
        const prT = projMap.get(rel.targetLabel);
        if (!p3S || !p3T || !prS?.visible || !prT?.visible) continue;

        const srcColor = labelColorMap.get(rel.sourceLabel) || industryColor;
        const tgtColor = labelColorMap.get(rel.targetLabel) || industryColor;

        const isEdgeHot =
          !hasFocus ||
          activeRelFocus === key ||
          (activeNodeFocus !== null &&
            (rel.sourceLabel === activeNodeFocus || rel.targetLabel === activeNodeFocus));
        const isDirectlySelected = activeRelFocus === key;
        const avgFog = (prS.fog + prT.fog) * 0.5;
        const edgeAlpha = isDirectlySelected ? 1.0 : isEdgeHot ? 0.82 * avgFog : 0.14 * avgFog;

        if (isSelfLoop) {
          // True 3D Cubic Bezier teardrop self-loop anchored at p3S at BOTH u=0 and u=1
          // (stays seamlessly attached to the node at every 3D camera orbit angle!)
          const loopH = 92 + pairIndex * 34;
          const loopW = 72 + pairIndex * 24;

          // Orient the loop outward from graph center + upward so it never crowds interior edges
          const radLen = Math.hypot(p3S.x, p3S.z);
          const rx = radLen > 1 ? p3S.x / radLen : 0.7;
          const rz = radLen > 1 ? p3S.z / radLen : 0.7;
          const tilt = (pairIndex - (pairTotal - 1) / 2) * 0.55;
          const cosT = Math.cos(tilt);
          const sinT = Math.sin(tilt);
          // Outward + upward axis in 3D
          const ox = rx * 0.58 * cosT - rz * 0.58 * sinT;
          const oy = -0.82;
          const oz = rx * 0.58 * sinT + rz * 0.58 * cosT;
          // Perpendicular horizontal tangent axis for smooth teardrop width
          const sx = -rz * cosT - rx * sinT;
          const sy = 0;
          const sz = rx * cosT - rz * sinT;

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
            loopPts.push(project3D(evalCubic(i / steps), cam, cx, cy));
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

          // Subtle traveling directional light spark along the self-loop
          if (isEdgeHot && !reducedMotion) {
            const sparkU = (t * 0.45 + pairIndex * 0.27) % 1;
            const sp = project3D(evalCubic(sparkU), cam, cx, cy);
            if (sp.visible) {
              ctx.globalAlpha = isDirectlySelected ? 0.98 : 0.78 * avgFog;
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(sp.sx, sp.sy, Math.max(1.6, 2.4 * sp.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();

          // Directional arrowhead cleanly on the return leg pointing straight into the node
          const preTip = project3D(evalCubic(0.77), cam, cx, cy);
          const tip = project3D(evalCubic(0.83), cam, cx, cy);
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

          // Relationship label neatly at the loop apex (u = 0.5)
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
        const archH =
          pairTotal === 1
            ? 24
            : 18 + (pairIndex - (pairTotal - 1) / 2) * 44;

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

        // Soft outer glow when directly selected
        if (isDirectlySelected && !isLight) {
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = "#ffd36b";
          ctx.lineWidth = 5.5;
          ctx.beginPath();
          for (let i = 0; i <= 18; i++) {
            const pp = project3D(eval3DArc(p3S, p3T, archH, i / 18), cam, cx, cy);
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
          const pp = project3D(eval3DArc(p3S, p3T, archH, i / 18), cam, cx, cy);
          if (i === 0) ctx.moveTo(pp.sx, pp.sy);
          else ctx.lineTo(pp.sx, pp.sy);
        }
        ctx.stroke();

        // Subtle traveling directional light spark along lit schema filaments
        if (isEdgeHot && !reducedMotion) {
          const sparkU = (t * 0.42 + pairIndex * 0.31) % 1;
          const sp = project3D(eval3DArc(p3S, p3T, archH, sparkU), cam, cx, cy);
          if (sp.visible) {
            ctx.globalAlpha = isDirectlySelected ? 0.98 : 0.72 * avgFog;
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(sp.sx, sp.sy, Math.max(1.6, 2.4 * sp.scale), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();

        // Directional arrowhead near target node
        const preArr = project3D(eval3DArc(p3S, p3T, archH, 0.82), cam, cx, cy);
        const arrTip = project3D(eval3DArc(p3S, p3T, archH, 0.88), cam, cx, cy);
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

        // Relationship type label at arc midpoint
        const midPt = project3D(eval3DArc(p3S, p3T, archH, 0.5), cam, cx, cy);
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

      // 3. Painter's Algorithm Depth Sort & Additive Starlight Node Label Orbs
      projectedList.sort((a, b) => b.proj.zCam - a.proj.zCam);
      projectedNodesRef.current = projectedList;

      for (const item of projectedList) {
        const { nt, proj, radius } = item;
        const color = labelColorMap.get(nt.label) || industryColor;
        const isSelected = selection?.kind === "node" && selection.label === nt.label;
        const isHover = hoveredNodeRef.current === nt.label;
        const isDragged = nodeDragRef.current.active && nodeDragRef.current.label === nt.label;
        const isLit = !hasFocus || litLabels.has(nt.label);
        const alpha = isSelected || isHover ? 1.0 : isLit ? Math.min(1, proj.fog + 0.16) : 0.2 * proj.fog;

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

        // Crisp `:Label` + property count whisper-quiet typography
        ctx.save();
        ctx.globalAlpha = isSelected || isHover ? 1.0 : isLit ? Math.min(0.98, proj.fog + 0.2) : 0.22;
        const fontSize = Math.max(10.5, Math.round(12 * Math.min(1.16, Math.max(0.88, proj.scale * 1.05))));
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

        ctx.font = '500 9px "Fira Code", monospace';
        const meta = `${nt.properties.length} props · ${nt.count} nodes`;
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
    industryColor,
    labelColorMap,
    nodeTypes,
    schemaEdges,
    selection,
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
      if (Math.abs(clientX - r.lx) <= 42 && Math.abs(clientY - r.ly) <= 13) {
        return r.key;
      }
    }
    return null;
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas
        ref={canvasRef}
        aria-label={`3D Graph Model for ${graph.useCase.title}`}
        onMouseMove={(e) => {
          if (nodeDragRef.current.active && nodeDragRef.current.label) {
            const dx = e.clientX - nodeDragRef.current.lastX;
            const dy = e.clientY - nodeDragRef.current.lastY;
            if (Math.abs(dx) + Math.abs(dy) > 2) nodeDragRef.current.moved = true;
            const delta3D = screenDeltaToWorld3D(
              dx,
              dy,
              nodeDragRef.current.scaleAtNode,
              camRef.current
            );
            const cur = livePosRef.current.get(nodeDragRef.current.label);
            if (cur) {
              cur.x += delta3D.x;
              cur.y += delta3D.y;
              cur.z += delta3D.z;
            }
            nodeDragRef.current.lastX = e.clientX;
            nodeDragRef.current.lastY = e.clientY;
            return;
          }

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

          const nh = hitNode(e.clientX, e.clientY);
          if (nh) {
            hoveredNodeRef.current = nh.nt.label;
            hoveredRelRef.current = null;
            setCursorStyle("grab");
            return;
          }
          hoveredNodeRef.current = null;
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
            if (wasClick && lbl) {
              onSelect({ kind: "node", label: lbl });
            }
            return;
          }
          const wasBgClick = orbitDragRef.current.active && !orbitDragRef.current.moved;
          orbitDragRef.current.active = false;
          if (wasBgClick) {
            const rh = hitRel(e.clientX, e.clientY);
            if (rh) {
              onSelect({ kind: "rel", key: rh });
            } else {
              onSelect(null);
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
          setCursorStyle("default");
        }}
        onWheel={(e) => {
          const factor = e.deltaY > 0 ? 1.09 : 0.91;
          camRef.current.targetDistance = Math.max(
            420,
            Math.min(1350, camRef.current.targetDistance * factor)
          );
        }}
        style={{ display: "block", width: "100%", height: "100%", cursor: cursorStyle }}
      />

      {/* Compact Top-of-Stage Schema Controls Pill */}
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
        <span style={{ color: "var(--accent-cyan)", fontWeight: 700 }}>3D Graph Model</span>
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
            camRef.current.targetYaw = 0.35;
            camRef.current.targetPitch = 0.28;
            camRef.current.targetDistance = 740;
            camRef.current.targetCenter = { x: 0, y: 0, z: 0 };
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
