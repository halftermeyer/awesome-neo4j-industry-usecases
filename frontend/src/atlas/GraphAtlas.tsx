import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  createOrbitCamera,
  draw3DSphere,
  eval3DArc,
  projectPoint,
  stepOrbitCamera,
  type ProjectedPoint,
  type Vec3,
  type ViewDimension,
} from "../lib/projection3d";
import type { AtlasNode, CatalogPayload, PillarCode } from "../types/demo";

interface GraphAtlasProps {
  catalog: CatalogPayload;
  theme: "nocturnal" | "boardroom";
  dimension: ViewDimension;
  onSelectUseCase: (id: string) => void;
}

const PILLARS: Array<{ code: PillarCode | "ALL" | "FLAGSHIP"; label: string }> = [
  { code: "ALL", label: "All 37 Flagships" },
  { code: "FLAGSHIP", label: "Highlights (8)" },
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
  // Place the 6 industry hubs as organic 3D starburst clusters at varied radial distances & depths
  // (some nearer with lush bokeh, others deeper & crystalline — just like neo4j.com/sitemap/#graph)
  const hubPosMap = new Map<string, Vec3>();
  const hubSpecs: Array<{ theta: number; radius: number; y: number }> = [
    { theta: -0.25, radius: 310, y: 78 },    // Foreground-right warm cluster
    { theta: 0.85, radius: 320, y: -115 },   // Upper-right cobalt cluster
    { theta: 1.95, radius: 305, y: 120 },    // Lower-left emerald cluster
    { theta: 2.95, radius: 345, y: -28 },    // Far-left amber dandelion
    { theta: -2.2, radius: 315, y: -135 },   // Upper-left ice-cyan cluster
    { theta: -1.15, radius: 325, y: 105 },   // Lower-right violet/mint cluster
  ];
  industries.forEach((ind, idx) => {
    const spec = hubSpecs[idx % hubSpecs.length];
    hubPosMap.set(ind.id, {
      x: Math.cos(spec.theta) * spec.radius,
      y: spec.y,
      z: Math.sin(spec.theta) * spec.radius,
    });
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
      const hp = hubPosMap.get(n.industryId) ?? { x: 200, y: 0, z: 0 };
      return { ...n, pos3d: hp };
    }
    const indId = n.industryId || "";
    const hub = hubPosMap.get(indId) ?? { x: 0, y: 0, z: 0 };
    const siblings = membersByIndustry.get(indId) || [n];
    const idx = Math.max(0, siblings.findIndex((s) => s.id === n.id));
    const count = siblings.length;

    // Radiate each industry's use cases in a spherical 3D dandelion starburst around its industry hub
    const goldenAngle = 2.399963229728653;
    const tFrac = (idx + 0.5) / Math.max(count, 1);
    const phi = Math.acos(1 - 2 * tFrac);
    const theta = idx * goldenAngle + indId.length * 0.7;
    const burstR = (n.isFlagship ? 102 : 76) + (idx % 3) * 18;

    return {
      ...n,
      pos3d: {
        x: hub.x + Math.sin(phi) * Math.cos(theta) * burstR,
        y: hub.y + Math.cos(phi) * burstR * 0.85,
        z: hub.z + Math.sin(phi) * Math.sin(theta) * burstR,
      },
    };
  });
}

function build2DAtlasNodes(catalog: CatalogPayload): AtlasNode3D[] {
  const industries = catalog.industries;
  const hubPosMap = new Map<string, Vec3>();
  industries.forEach((ind, idx) => {
    const theta = (idx / Math.max(industries.length, 1)) * Math.PI * 2 - Math.PI / 6;
    hubPosMap.set(ind.id, {
      x: Math.cos(theta) * 235,
      y: Math.sin(theta) * 185,
      z: 0,
    });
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
    if (n.kind === "core") return { ...n, pos3d: { x: 0, y: 0, z: 0 } };
    if (n.kind === "industry" && n.industryId) {
      return { ...n, pos3d: hubPosMap.get(n.industryId) ?? { x: 200, y: 0, z: 0 } };
    }
    const indId = n.industryId || "";
    const hub = hubPosMap.get(indId) ?? { x: 0, y: 0, z: 0 };
    const siblings = membersByIndustry.get(indId) || [n];
    const idx = Math.max(0, siblings.findIndex((s) => s.id === n.id));
    const count = siblings.length;
    const baseAngle = Math.atan2(hub.y, hub.x);
    const fan = count > 6 ? Math.PI * 1.45 : Math.PI * 1.15;
    const ang = baseAngle + ((idx - (count - 1) / 2) / Math.max(count - 1, 1)) * fan;
    const burstR = (n.isFlagship ? 96 : 74) + (idx % 2) * 18;
    return {
      ...n,
      pos3d: {
        x: hub.x + Math.cos(ang) * burstR,
        y: hub.y + Math.sin(ang) * burstR,
        z: 0,
      },
    };
  });
}

export const GraphAtlas: React.FC<GraphAtlasProps> = ({
  catalog,
  theme,
  dimension,
  onSelectUseCase,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [filter, setFilter] = useState<PillarCode | "ALL" | "FLAGSHIP">("ALL");
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [hovered, setHovered] = useState<{ node: AtlasNode3D; x: number; y: number } | null>(null);
  const is2D = dimension === "2d";

  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    []
  );

  const nodes3D = useMemo(
    () => (is2D ? build2DAtlasNodes(catalog) : build3DAtlasNodes(catalog)),
    [catalog, is2D]
  );
  const nodeMap = useMemo(() => new Map(nodes3D.map((n) => [n.id, n])), [nodes3D]);
  const useCaseMap = useMemo(
    () => new Map(catalog.useCases.map((u) => [u.id, u])),
    [catalog]
  );

  const camRef = useRef(createOrbitCamera(0.42, 0.24, 780, 780));
  const dragRef = useRef({ active: false, moved: false, lastX: 0, lastY: 0 });
  const hoveredIdRef = useRef<string | null>(null);
  const projectedRef = useRef<Array<{ node: AtlasNode3D; proj: ProjectedPoint; radius: number }>>([]);
  const flyingRef = useRef(false);

  const highlightIds = useMemo(() => {
    const pl = catalog.playlists.find((p) => p.id === "executive-highlights");
    return new Set(pl?.useCaseIds || []);
  }, [catalog.playlists]);

  const matchesFilter = (n: AtlasNode): boolean => {
    if (n.kind !== "use_case") return true;
    if (filter === "ALL") return true;
    if (filter === "FLAGSHIP") return highlightIds.has(n.id);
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

      if (!is2D && autoOrbit && !dragRef.current.active && !reducedMotion && !flyingRef.current) {
        cam.targetYaw += dt * 0.14;
      }
      stepOrbitCamera(cam, flyingRef.current ? 0.16 : 0.11);

      const project3D = (pt: Vec3, c: typeof cam, x0: number, y0: number) =>
        projectPoint(pt, c, x0, y0, dimension);

      ctx.clearRect(0, 0, w, h);

      // Subtle multi-hue cosmic starfield matching neo4j.com/sitemap/#graph
      if (!isLight) {
        const starColors = ["180,218,255", "255,215,150", "160,240,215", "210,225,255"];
        for (let si = 0; si < stars3D.length; si++) {
          const s = stars3D[si];
          const p = project3D(s.pos, cam, cx, cy);
          if (!p.visible) continue;
          const twinkle = 0.14 + 0.18 * Math.sin(t * 0.85 + s.phase);
          ctx.fillStyle = `rgba(${starColors[si % starColors.length]}, ${(twinkle * p.fog).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, Math.max(0.55, s.size * p.scale * 0.95), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Effortless hover-neighborhood set (neo4j.com/sitemap/#graph interaction)
      const hoverId = hoveredIdRef.current;
      const hoverNeighbors = new Set<string>();
      if (hoverId) {
        hoverNeighbors.add(hoverId);
        for (const e of catalog.atlas.edges) {
          if (e.source === hoverId) hoverNeighbors.add(e.target);
          if (e.target === hoverId) hoverNeighbors.add(e.source);
        }
      }

      // Project all 3D nodes — small glowing star orbs (central hub glows white-hot, leaves are delicate stars)
      const projectedList: Array<{ node: AtlasNode3D; proj: ProjectedPoint; radius: number }> = [];
      const projMap = new Map<string, ProjectedPoint>();
      for (const n of nodes3D) {
        const proj = project3D(n.pos3d, cam, cx, cy);
        projMap.set(n.id, proj);
        if (proj.visible) {
          const baseR =
            n.kind === "core" ? 13 : n.kind === "industry" ? 8.5 : n.isFlagship ? 5.6 : 3.8;
          projectedList.push({
            node: n,
            proj,
            radius: Math.max(2.6, baseR * proj.scale * 1.12),
          });
        }
      }

      // Draw hair-thin additive luminous filaments (overlapping spokes near hubs naturally glow white-hot!)
      for (const e of catalog.atlas.edges) {
        const src = nodeMap.get(e.source);
        const tgt = nodeMap.get(e.target);
        if (!src || !tgt) continue;
        const pS = projMap.get(src.id);
        const pT = projMap.get(tgt.id);
        if (!pS?.visible || !pT?.visible) continue;

        const active = matchesFilter(src) && matchesFilter(tgt);
        const isHot = hoverId ? hoverId === src.id || hoverId === tgt.id : false;
        const dimmedByHover = Boolean(hoverId) && !isHot;
        const avgFog = (pS.fog + pT.fog) * 0.5;

        if (e.kind === "cross-pattern") {
          ctx.save();
          if (!isLight) ctx.globalCompositeOperation = "lighter";
          ctx.strokeStyle = isHot
            ? "#ffffff"
            : isLight
            ? "rgba(2,132,199,0.2)"
            : "rgba(130,210,255,0.26)";
          ctx.globalAlpha = !active ? 0.03 : dimmedByHover ? 0.04 : isHot ? 0.9 : 0.24 * avgFog;
          ctx.lineWidth = isHot ? 1.5 : 0.7;
          ctx.beginPath();
          const midPt = project3D(eval3DArc(src.pos3d, tgt.pos3d, 55, 0.5), cam, cx, cy);
          ctx.moveTo(pS.sx, pS.sy);
          ctx.quadraticCurveTo(midPt.sx, midPt.sy, pT.sx, pT.sy);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        // Hair-thin additive light filament with subtle gradient from hub to leaf
        ctx.save();
        if (!isLight) ctx.globalCompositeOperation = "lighter";
        const edgeColor = e.color || "#5dd8ff";
        const grad = ctx.createLinearGradient(pS.sx, pS.sy, pT.sx, pT.sy);
        if (e.kind === "core-industry" && !isLight) {
          grad.addColorStop(0, "#ffffff");
          grad.addColorStop(0.35, edgeColor);
          grad.addColorStop(1, edgeColor);
        } else {
          grad.addColorStop(0, isLight ? "#94a3b8" : "#ffffff");
          grad.addColorStop(0.25, edgeColor);
          grad.addColorStop(1, edgeColor);
        }
        ctx.strokeStyle = isHot ? "#ffffff" : grad;
        ctx.globalAlpha = !active
          ? 0.03
          : dimmedByHover
          ? 0.06
          : isHot
          ? 0.95
          : (e.kind === "core-industry" ? 0.42 : 0.48) * avgFog;
        ctx.lineWidth = isHot ? 1.8 : e.kind === "core-industry" ? 1.15 : 0.85;
        ctx.beginPath();
        const arch = e.kind === "core-industry" ? 14 : 6;
        const midPt = project3D(eval3DArc(src.pos3d, tgt.pos3d, arch, 0.5), cam, cx, cy);
        ctx.moveTo(pS.sx, pS.sy);
        ctx.quadraticCurveTo(midPt.sx, midPt.sy, pT.sx, pT.sy);
        ctx.stroke();
        ctx.restore();
      }

      // Painter's Algorithm Depth Sort (back-to-front by zCam)
      projectedList.sort((a, b) => b.proj.zCam - a.proj.zCam);
      projectedRef.current = projectedList;

      for (const item of projectedList) {
        const { node: n, proj, radius } = item;
        const active = matchesFilter(n);
        const isHover = hoverId === n.id;
        const inNeighborhood = !hoverId || hoverNeighbors.has(n.id);
        const alpha = !active ? 0.08 : !inNeighborhood ? 0.16 : Math.min(1, proj.fog + 0.15);

        // Pure additive starlight orb (central Neo4j Aura star glows extra bright white-cyan!)
        draw3DSphere(
          ctx,
          proj.sx,
          proj.sy,
          isHover ? radius * 1.25 : radius,
          n.kind === "core" ? "#bae6fd" : n.color,
          alpha,
          isLight,
          n.kind === "core" ? 1.95 : isHover ? 1.65 : n.kind === "industry" ? 1.35 : n.isFlagship ? 1.15 : 0.9,
          isHover
        );

        // Whisper-quiet, minimal typography (core + 6 industry hubs + hovered/filtered nodes only!)
        const showLabel =
          n.kind === "core" ||
          n.kind === "industry" ||
          isHover ||
          (hoverId !== null && inNeighborhood) ||
          filter !== "ALL";
        if (showLabel && active) {
          const fontSize = Math.max(
            9.5,
            Math.round(
              (n.kind === "core" ? 12.5 : n.kind === "industry" ? 11 : 10) *
                Math.min(1.12, Math.max(0.84, proj.scale * 1.05))
            )
          );
          ctx.save();
          ctx.globalAlpha = !inNeighborhood ? 0.14 : Math.min(0.95, proj.fog + 0.18);
          ctx.font =
            n.kind === "core" || n.kind === "industry"
              ? `600 ${fontSize}px "Public Sans", sans-serif`
              : `500 ${fontSize}px "Public Sans", sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          const label =
            n.title.length > 26 && n.kind === "use_case" ? `${n.title.slice(0, 24)}…` : n.title;
          const ly = proj.sy + radius + 5;
          ctx.lineWidth = 2.5;
          ctx.lineJoin = "round";
          ctx.strokeStyle = isLight ? "rgba(244,247,252,0.88)" : "rgba(2,5,13,0.85)";
          ctx.strokeText(label, proj.sx, ly);
          ctx.fillStyle = isLight
            ? "#0b162e"
            : isHover || n.kind === "core"
            ? "#ffffff"
            : "rgba(232, 242, 255, 0.88)";
          ctx.fillText(label, proj.sx, ly);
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
  }, [catalog, nodes3D, nodeMap, filter, theme, dimension, is2D, autoOrbit, reducedMotion]);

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
      if (is2D) {
        const scale = camRef.current.fov / Math.max(camRef.current.distance, 120);
        camRef.current.targetCenter.x -= dx / scale;
        camRef.current.targetCenter.y -= dy / scale;
      } else {
        camRef.current.targetYaw += dx * 0.0065;
        camRef.current.targetPitch = Math.max(
          -1.05,
          Math.min(1.05, camRef.current.targetPitch + dy * 0.0055)
        );
      }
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
            {dimension.toUpperCase()} Industry Galaxy Atlas
          </span>
          <span className="kbd">{is2D ? "2D Pan" : "3D Orbit"}</span>
        </div>
        <div style={{ fontSize: 11.5, color: "var(--text-secondary)", lineHeight: 1.45 }}>
          37 Neo4j use cases across 6 industry starbursts. Brighter stars mark the{" "}
          <strong style={{ color: "var(--accent-cyan)" }}>8 live flagships</strong>.{" "}
          {is2D ? "Drag to pan" : "Drag to orbit"}, scroll to zoom, or click any star to fly in.
        </div>
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          {!is2D && (
            <button
              className={`icon-btn ${autoOrbit ? "active" : ""}`}
              style={{ padding: "4px 9px", fontSize: 11, boxShadow: "none" }}
              onClick={() => setAutoOrbit((v) => !v)}
            >
              {autoOrbit ? "Orbit: On" : "Orbit: Paused"}
            </button>
          )}
          <button
            className="icon-btn"
            style={{ padding: "4px 9px", fontSize: 11, boxShadow: "none" }}
            onClick={() => {
              camRef.current.targetYaw = 0.42;
              camRef.current.targetPitch = 0.24;
              camRef.current.targetDistance = 780;
              camRef.current.targetCenter = { x: 0, y: 0, z: 0 };
            }}
          >
            Reset View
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
