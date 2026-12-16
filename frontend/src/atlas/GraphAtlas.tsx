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
import type { AtlasNode, CatalogPayload, PillarCode } from "../types/demo";

interface GraphAtlasProps {
  catalog: CatalogPayload;
  theme: "nocturnal" | "boardroom";
  onSelectUseCase: (id: string) => void;
}

const PILLARS: Array<{ code: PillarCode | "ALL" | "FLAGSHIP"; label: string }> = [
  { code: "ALL", label: "All 37" },
  { code: "FLAGSHIP", label: "8 Flagships" },
  { code: "V", label: "Value" },
  { code: "E", label: "Explainability" },
  { code: "G", label: "RBAC / Gov" },
  { code: "M", label: "Multi-Hop" },
  { code: "A", label: "Serverless GDS" },
];

interface AtlasNode3D extends AtlasNode {
  pos3d: Vec3;
}

function build3DAtlasNodes(catalog: CatalogPayload): AtlasNode3D[] {
  const industries = catalog.industries;
  const indAngleMap = new Map<string, number>();
  const indElevMap = new Map<string, number>();
  industries.forEach((ind, idx) => {
    const theta = (idx / industries.length) * Math.PI * 2 - Math.PI / 4;
    indAngleMap.set(ind.id, theta);
    // Alternate vertical elevation so the 6 constellations form a true 3D tilted galaxy
    indElevMap.set(ind.id, idx % 2 === 0 ? -78 : 74);
  });

  const membersByIndustry = new Map<string, AtlasNode[]>();
  for (const n of catalog.atlas.nodes) {
    if (n.kind === "use_case" && n.industryId) {
      const arr = membersByIndustry.get(n.industryId) || [];
      arr.push(n);
      membersByIndustry.set(n.industryId, arr);
    }
  }

  return catalog.atlas.nodes.map((n) => {
    if (n.kind === "core") {
      return { ...n, pos3d: { x: 0, y: 0, z: 0 } };
    }
    if (n.kind === "industry" && n.industryId) {
      const theta = indAngleMap.get(n.industryId) ?? 0;
      const elev = indElevMap.get(n.industryId) ?? 0;
      const r = 205;
      return {
        ...n,
        pos3d: {
          x: Math.cos(theta) * r,
          y: elev,
          z: Math.sin(theta) * r,
        },
      };
    }
    const indId = n.industryId || "";
    const baseTheta = indAngleMap.get(indId) ?? 0;
    const baseElev = indElevMap.get(indId) ?? 0;
    const siblings = membersByIndustry.get(indId) || [n];
    const idx = Math.max(0, siblings.findIndex((s) => s.id === n.id));
    const count = siblings.length;

    // Distribute use cases on a spherical constellation shell around their industry hub
    const azSpan = count > 6 ? 1.05 : 0.72;
    const az = baseTheta + ((idx - (count - 1) / 2) / Math.max(count - 1, 1)) * azSpan;
    const shellR = 355 + (idx % 3 === 1 ? 48 : idx % 3 === 2 ? -32 : 0);
    const phi = ((idx % 4) - 1.5) * 0.34;
    const yOffset = baseElev * 1.15 + Math.sin(phi) * 145;

    return {
      ...n,
      pos3d: {
        x: Math.cos(az) * shellR,
        y: yOffset,
        z: Math.sin(az) * shellR,
      },
    };
  });
}

export const GraphAtlas: React.FC<GraphAtlasProps> = ({ catalog, theme, onSelectUseCase }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [filter, setFilter] = useState<PillarCode | "ALL" | "FLAGSHIP">("ALL");
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [hovered, setHovered] = useState<{ node: AtlasNode3D; x: number; y: number } | null>(null);

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    []
  );

  const nodes3D = useMemo(() => build3DAtlasNodes(catalog), [catalog]);
  const nodeMap = useMemo(() => new Map(nodes3D.map((n) => [n.id, n])), [nodes3D]);
  const useCaseMap = useMemo(
    () => new Map(catalog.useCases.map((u) => [u.id, u])),
    [catalog]
  );

  const camRef = useRef(createOrbitCamera(0.56, 0.34, 960, 780));
  const dragRef = useRef({ active: false, moved: false, lastX: 0, lastY: 0 });
  const hoveredIdRef = useRef<string | null>(null);
  const projectedRef = useRef<Array<{ node: AtlasNode3D; proj: ProjectedPoint; radius: number }>>([]);
  const flyingRef = useRef(false);

  const matchesFilter = (n: AtlasNode): boolean => {
    if (n.kind !== "use_case") return true;
    if (filter === "ALL") return true;
    if (filter === "FLAGSHIP") return Boolean(n.isFlagship);
    return Boolean(n.pillars?.includes(filter));
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;

    // 3D parallax deep-space starfield
    const stars3D = Array.from({ length: 140 }, (_, i) => {
      const theta = i * 2.39996;
      const u = ((i * 0.6180339) % 1) * 2 - 1;
      const r = 720 + (i % 5) * 140;
      const s = Math.sqrt(1 - u * u);
      return {
        pos: { x: r * s * Math.cos(theta), y: r * u * 0.7, z: r * s * Math.sin(theta) },
        size: 0.8 + (i % 3) * 0.55,
        phase: i * 0.7,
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

      if (autoOrbit && !dragRef.current.active && !reducedMotion && !flyingRef.current) {
        cam.targetYaw += dt * 0.14;
      }
      stepOrbitCamera(cam, flyingRef.current ? 0.16 : 0.11);

      ctx.clearRect(0, 0, w, h);

      // 1. 3D Parallax Starfield
      if (!isLight) {
        for (const s of stars3D) {
          const p = project3D(s.pos, cam, cx, cy);
          if (!p.visible) continue;
          const twinkle = 0.18 + 0.22 * Math.sin(t * 1.1 + s.phase);
          ctx.fillStyle = `rgba(180, 218, 255, ${(twinkle * p.fog).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, Math.max(0.6, s.size * p.scale * 1.2), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 2. 3D Holographic Perspective Floor Grid
      draw3DFloorGrid(ctx, cam, cx, cy, 245, 480, 120, isLight);

      // 3. 3D Tilted Gyroscope Orbital Rings around the Neo4j Aura core
      draw3DOrbitalRing(ctx, cam, cx, cy, { x: 0, y: 0, z: 0 }, 205, 0.22, 0.14, "#5dd8ff", 0.2, 1.3);
      draw3DOrbitalRing(ctx, cam, cx, cy, { x: 0, y: 0, z: 0 }, 355, -0.18, 0.08, "#5dd8ff", 0.14, 1.1, true);
      draw3DOrbitalRing(ctx, cam, cx, cy, { x: 0, y: 0, z: 0 }, 118, 0.95, 0.55 + t * 0.12, "#4fe39a", 0.22, 1.1);

      // Project all 3D nodes
      const projectedList: Array<{ node: AtlasNode3D; proj: ProjectedPoint; radius: number }> = [];
      const projMap = new Map<string, ProjectedPoint>();
      for (const n of nodes3D) {
        const proj = project3D(n.pos3d, cam, cx, cy);
        projMap.set(n.id, proj);
        if (proj.visible) {
          projectedList.push({
            node: n,
            proj,
            radius: Math.max(4, n.radius * proj.scale * 1.18),
          });
        }
      }

      // 4. Draw 3D Edges & Curved Cross-Industry Plasma Arcs
      for (const e of catalog.atlas.edges) {
        const src = nodeMap.get(e.source);
        const tgt = nodeMap.get(e.target);
        if (!src || !tgt) continue;
        const pS = projMap.get(src.id);
        const pT = projMap.get(tgt.id);
        if (!pS?.visible || !pT?.visible) continue;

        const active = matchesFilter(src) && matchesFilter(tgt);
        const isHot = hoveredIdRef.current === src.id || hoveredIdRef.current === tgt.id;
        const avgFog = (pS.fog + pT.fog) * 0.5;

        if (e.kind === "cross-pattern") {
          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = isHot ? "#5dd8ff" : isLight ? "rgba(2,132,199,0.28)" : "rgba(93,216,255,0.26)";
          ctx.globalAlpha = !active ? 0.06 : isHot ? 0.85 : 0.42 * avgFog;
          ctx.lineWidth = isHot ? 2.2 : 1.3;
          ctx.setLineDash([5, 6]);
          ctx.lineDashOffset = -t * 18;
          ctx.beginPath();
          const steps = 18;
          for (let i = 0; i <= steps; i++) {
            const pt = eval3DArc(src.pos3d, tgt.pos3d, 95, i / steps);
            const pp = project3D(pt, cam, cx, cy);
            if (i === 0) ctx.moveTo(pp.sx, pp.sy);
            else ctx.lineTo(pp.sx, pp.sy);
          }
          ctx.stroke();

          // Traveling 3D plasma spark along cross-industry arc
          if (active && !reducedMotion) {
            const sparkT = (t * 0.25 + (src.pos3d.x + tgt.pos3d.z) * 0.001) % 1;
            const sp = project3D(eval3DArc(src.pos3d, tgt.pos3d, 95, sparkT), cam, cx, cy);
            if (sp.visible) {
              ctx.setLineDash([]);
              ctx.globalAlpha = 0.9 * sp.fog;
              ctx.fillStyle = "#ffffff";
              ctx.beginPath();
              ctx.arc(sp.sx, sp.sy, Math.max(1.8, 2.8 * sp.scale), 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
          continue;
        }

        // Curved 3D structural filament
        ctx.save();
        ctx.strokeStyle = e.color || "#5dd8ff";
        ctx.globalAlpha = !active
          ? 0.06
          : (isHot ? 0.9 : e.kind === "core-industry" ? 0.45 : 0.3) * avgFog;
        ctx.lineWidth = isHot ? 2.4 : e.kind === "core-industry" ? 1.8 : 1.15;
        ctx.beginPath();
        const arch = e.kind === "core-industry" ? 32 : 18;
        const midPt = project3D(eval3DArc(src.pos3d, tgt.pos3d, arch, 0.5), cam, cx, cy);
        ctx.moveTo(pS.sx, pS.sy);
        ctx.quadraticCurveTo(midPt.sx, midPt.sy, pT.sx, pT.sy);
        ctx.stroke();

        // Traveling spark on core-to-industry 3D spokes
        if (e.kind === "core-industry" && active && !reducedMotion) {
          const prog = (t * 0.32 + Math.abs(tgt.pos3d.x) * 0.003) % 1;
          const sp = project3D(eval3DArc(src.pos3d, tgt.pos3d, arch, prog), cam, cx, cy);
          if (sp.visible) {
            ctx.globalAlpha = 0.9 * sp.fog;
            ctx.fillStyle = e.color || "#5dd8ff";
            ctx.beginPath();
            ctx.arc(sp.sx, sp.sy, Math.max(2, 3 * sp.scale), 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // 5. Painter's Algorithm Depth Sort (back-to-front by zCam)
      projectedList.sort((a, b) => b.proj.zCam - a.proj.zCam);
      projectedRef.current = projectedList;

      for (const item of projectedList) {
        const { node: n, proj, radius } = item;
        const active = matchesFilter(n);
        const isHover = hoveredIdRef.current === n.id;
        const alpha = active ? proj.fog : 0.14;

        // Subtle vertical 3D drop-pin to floor plane for the 8 Flagships & Core
        if ((n.isFlagship || n.kind === "core") && active) {
          const floorPt = project3D({ x: n.pos3d.x, y: 245, z: n.pos3d.z }, cam, cx, cy);
          if (floorPt.visible) {
            ctx.save();
            ctx.strokeStyle = n.color;
            ctx.globalAlpha = 0.14 * proj.fog;
            ctx.setLineDash([2, 4]);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(proj.sx, proj.sy + radius);
            ctx.lineTo(floorPt.sx, floorPt.sy);
            ctx.stroke();
            ctx.fillStyle = n.color;
            ctx.globalAlpha = 0.25 * proj.fog;
            ctx.beginPath();
            ctx.ellipse(floorPt.sx, floorPt.sy, 5 * floorPt.scale, 2.2 * floorPt.scale, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }

        // Pulsing 3D tilted equatorial beacon ring for the 8 Flagships
        if (n.isFlagship && active) {
          draw3DOrbitalRing(
            ctx,
            cam,
            cx,
            cy,
            n.pos3d,
            n.radius + 9 + Math.sin(t * 2.4 + n.pos3d.x) * 1.6,
            0.75,
            t * 0.6,
            n.color,
            (isHover ? 0.95 : 0.65) * proj.fog,
            isHover ? 2.0 : 1.4
          );
        }

        // True 3D specular sphere orb
        draw3DSphere(
          ctx,
          proj.sx,
          proj.sy,
          radius,
          n.color,
          alpha,
          isLight,
          isHover ? 1.35 : n.isFlagship || n.kind === "core" ? 1.15 : 0.85,
          isHover
        );

        // Depth-scaled labels
        const showLabel =
          n.kind === "core" ||
          n.kind === "industry" ||
          n.isFlagship ||
          isHover ||
          filter !== "ALL";
        if (showLabel && active) {
          const fontSize = Math.max(
            9,
            Math.round((n.kind === "core" ? 13.5 : n.kind === "industry" ? 12 : 11) * Math.min(1.18, Math.max(0.8, proj.scale * 1.1)))
          );
          ctx.save();
          ctx.globalAlpha = Math.min(1, proj.fog + 0.15);
          ctx.font =
            n.kind === "core" || n.kind === "industry"
              ? `700 ${fontSize}px "Syne", sans-serif`
              : `600 ${fontSize}px "Public Sans", sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillStyle = isLight ? "#0b162e" : n.isFlagship || isHover ? "#ffffff" : "#cfe0fb";
          const label =
            n.title.length > 26 && n.kind === "use_case" ? `${n.title.slice(0, 24)}…` : n.title;
          ctx.fillText(label, proj.sx, proj.sy + radius + 6);
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [catalog, nodes3D, nodeMap, filter, theme, autoOrbit, reducedMotion]);

  const hitTest = (clientX: number, clientY: number): AtlasNode3D | null => {
    const list = projectedRef.current;
    // Check front-most nodes first (reverse of back-to-front painter's sort)
    for (let i = list.length - 1; i >= 0; i--) {
      const { node, proj, radius } = list[i];
      const dx = clientX - proj.sx;
      const dy = clientY - proj.sy;
      const hitR = Math.max(radius + 8, 16);
      if (dx * dx + dy * dy <= hitR * hitR) return node;
    }
    return null;
  };

  const handleMouseMove: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 2) dragRef.current.moved = true;
      camRef.current.targetYaw += dx * 0.0065;
      camRef.current.targetPitch = Math.max(
        -1.05,
        Math.min(1.05, camRef.current.targetPitch + dy * 0.0055)
      );
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      return;
    }
    const hit = hitTest(e.clientX, e.clientY);
    hoveredIdRef.current = hit?.id ?? null;
    setHovered(hit ? { node: hit, x: e.clientX, y: e.clientY } : null);
  };

  const handleMouseDown: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    dragRef.current = { active: true, moved: false, lastX: e.clientX, lastY: e.clientY };
    setAutoOrbit(false);
  };

  const handleMouseUp: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    const wasClick = dragRef.current.active && !dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasClick) return;
    const hit = hitTest(e.clientX, e.clientY);
    if (hit && hit.kind === "use_case") {
      // Smooth 3D fly-to zoom before transitioning into the 3D Electric Wave Stage
      flyingRef.current = true;
      camRef.current.targetCenter = { ...hit.pos3d };
      camRef.current.targetDistance = 280;
      window.setTimeout(() => {
        flyingRef.current = false;
        onSelectUseCase(hit.id);
      }, 280);
    }
  };

  const handleWheel: React.WheelEventHandler<HTMLCanvasElement> = (e) => {
    const factor = e.deltaY > 0 ? 1.09 : 0.91;
    camRef.current.targetDistance = Math.max(
      440,
      Math.min(1550, camRef.current.targetDistance * factor)
    );
  };

  const hoveredUc = hovered?.node.kind === "use_case" ? useCaseMap.get(hovered.node.id) : null;

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          dragRef.current.active = false;
        }}
        onWheel={handleWheel}
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          cursor: hovered?.node.kind === "use_case" ? "pointer" : "grab",
        }}
      />

      {/* 3D Atlas Legend & Orbit Control Overlay */}
      <div
        className="hud-panel"
        style={{
          position: "fixed",
          top: 68,
          left: 16,
          padding: "12px 14px",
          width: 274,
          zIndex: 25,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 4,
          }}
        >
          <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 13 }}>
            3D Industry Galaxy Atlas
          </span>
          <span className="kbd">3D Orbit</span>
        </div>
        <div style={{ fontSize: 11.5, color: "var(--text-secondary)", lineHeight: 1.45 }}>
          37 Neo4j use cases across 6 spherical industry constellations. Orbital rings mark the{" "}
          <strong style={{ color: "var(--accent-cyan)" }}>8 live flagships</strong>. Drag to orbit,
          scroll to zoom, or click any orb to fly in.
        </div>
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          <button
            className={`icon-btn ${autoOrbit ? "active" : ""}`}
            style={{ padding: "4px 9px", fontSize: 11, boxShadow: "none" }}
            onClick={() => setAutoOrbit((v) => !v)}
          >
            {autoOrbit ? "Orbit: On" : "Orbit: Paused"}
          </button>
          <button
            className="icon-btn"
            style={{ padding: "4px 9px", fontSize: 11, boxShadow: "none" }}
            onClick={() => {
              camRef.current.targetYaw = 0.56;
              camRef.current.targetPitch = 0.34;
              camRef.current.targetDistance = 960;
              camRef.current.targetCenter = { x: 0, y: 0, z: 0 };
            }}
          >
            Reset 3D View
          </button>
        </div>
      </div>

      {/* Pillar Filter Bar */}
      <div className="atlas-filters" role="group" aria-label="Filter use cases by pillar">
        {PILLARS.map((p) => (
          <button
            key={p.code}
            className={`icon-btn ${filter === p.code ? "active" : ""}`}
            style={{ boxShadow: "none", padding: "4px 10px" }}
            onClick={() => setFilter(p.code)}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Hover Tooltip */}
      {hovered && (
        <div
          className="atlas-tooltip"
          style={{
            left: Math.min(hovered.x + 16, window.innerWidth - 310),
            top: Math.min(hovered.y + 16, window.innerHeight - 170),
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span
              style={{
                fontFamily: "var(--font-display)",
                fontWeight: 700,
                fontSize: 13,
                color: hovered.node.color,
              }}
            >
              {hovered.node.title}
            </span>
            {hovered.node.isFlagship && (
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: "2px 6px",
                  borderRadius: 999,
                  background: "rgba(93, 216, 255, 0.18)",
                  color: "var(--accent-cyan)",
                }}
              >
                FLAGSHIP
              </span>
            )}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 4 }}>
            {hovered.node.subtitle}
          </div>
          {hoveredUc && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginTop: 8,
                paddingTop: 6,
                borderTop: "1px solid var(--panel-border)",
                fontSize: 11,
              }}
            >
              <span style={{ color: "var(--accent-emerald)", fontWeight: 700 }}>
                {hoveredUc.narrative.kpiValue} {hoveredUc.narrative.kpiLabel}
              </span>
              <span style={{ fontFamily: "var(--font-mono)", color: "var(--text-muted)" }}>
                db:{hoveredUc.database}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
