import React, { useEffect, useMemo, useRef, useState } from "react";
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

export const GraphAtlas: React.FC<GraphAtlasProps> = ({ catalog, theme, onSelectUseCase }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [filter, setFilter] = useState<PillarCode | "ALL" | "FLAGSHIP">("ALL");
  const [hovered, setHovered] = useState<{ node: AtlasNode; x: number; y: number } | null>(null);

  const cameraRef = useRef({ x: 0, y: 0, scale: 1.0, dragging: false, lastX: 0, lastY: 0 });
  const hoveredIdRef = useRef<string | null>(null);

  const nodeMap = useMemo(() => {
    const m = new Map<string, AtlasNode>();
    for (const n of catalog.atlas.nodes) m.set(n.id, n);
    return m;
  }, [catalog]);

  const useCaseMap = useMemo(() => {
    const m = new Map(catalog.useCases.map((u) => [u.id, u]));
    return m;
  }, [catalog]);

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
    const stars = Array.from({ length: 90 }, (_, i) => ({
      x: ((i * 197.3) % 1) * 2 - 1,
      y: ((i * 311.7) % 1) * 2 - 1,
      r: 0.7 + (i % 3) * 0.5,
      phase: i * 0.7,
    }));

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Fit full 37-node constellation cleanly inside viewport
      const fit = Math.min((w - 80) / 960, (h - 190) / 760, 1.15);
      cameraRef.current.scale = Math.max(0.68, fit);
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = (tMs: number) => {
      const t = tMs * 0.001;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const cam = cameraRef.current;
      const isLight = theme === "boardroom";

      ctx.clearRect(0, 0, w, h);

      // Ambient starfield in nocturnal mode
      if (!isLight) {
        for (const s of stars) {
          const sx = w * 0.5 + s.x * w * 0.5;
          const sy = h * 0.5 + s.y * h * 0.5;
          const alpha = 0.14 + 0.18 * Math.sin(t * 0.9 + s.phase);
          ctx.fillStyle = `rgba(180, 215, 255, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.save();
      ctx.translate(w * 0.5 + cam.x, h * 0.5 + cam.y - 8);
      ctx.scale(cam.scale, cam.scale);

      // Subtle concentric orbital guide rings
      ctx.strokeStyle = isLight ? "rgba(15, 29, 64, 0.06)" : "rgba(143, 216, 255, 0.06)";
      ctx.lineWidth = 1;
      for (const [rx, ry] of [
        [195, 155],
        [385, 295],
      ]) {
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Draw edges
      for (const e of catalog.atlas.edges) {
        const src = nodeMap.get(e.source);
        const tgt = nodeMap.get(e.target);
        if (!src || !tgt) continue;
        const active = matchesFilter(src) && matchesFilter(tgt);
        const isHot =
          hoveredIdRef.current === src.id || hoveredIdRef.current === tgt.id;

        if (e.kind === "cross-pattern") {
          ctx.save();
          ctx.strokeStyle = isHot
            ? "rgba(93, 216, 255, 0.72)"
            : isLight
            ? "rgba(2, 132, 199, 0.16)"
            : "rgba(93, 216, 255, 0.14)";
          ctx.lineWidth = isHot ? 2 : 1.1;
          ctx.setLineDash([5, 6]);
          ctx.lineDashOffset = -t * 14;
          ctx.beginPath();
          const mx = (src.x + tgt.x) * 0.42;
          const my = (src.y + tgt.y) * 0.42;
          ctx.moveTo(src.x, src.y);
          ctx.quadraticCurveTo(mx, my, tgt.x, tgt.y);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        ctx.strokeStyle = e.color || "#5dd8ff";
        ctx.globalAlpha = !active ? 0.07 : isHot ? 0.85 : e.kind === "core-industry" ? 0.34 : 0.24;
        ctx.lineWidth = isHot ? 2.2 : e.kind === "core-industry" ? 1.8 : 1.1;
        ctx.beginPath();
        ctx.moveTo(src.x, src.y);
        ctx.lineTo(tgt.x, tgt.y);
        ctx.stroke();

        // Subtle traveling spark along core-to-industry spokes
        if (e.kind === "core-industry" && active) {
          const prog = (t * 0.28 + (src.x + tgt.y) * 0.002) % 1;
          const px = src.x + (tgt.x - src.x) * prog;
          const py = src.y + (tgt.y - src.y) * prog;
          ctx.globalAlpha = 0.75;
          ctx.fillStyle = e.color || "#5dd8ff";
          ctx.beginPath();
          ctx.arc(px, py, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      // Draw nodes
      for (const n of catalog.atlas.nodes) {
        const active = matchesFilter(n);
        const isHover = hoveredIdRef.current === n.id;
        const alpha = active ? 1 : 0.16;
        ctx.globalAlpha = alpha;

        // Glow halo
        const pulse = n.isFlagship || n.kind === "core" ? 1 + 0.16 * Math.sin(t * 2.4 + n.x * 0.03) : 1;
        const glowR = (n.radius + (isHover ? 16 : n.isFlagship ? 12 : 7)) * pulse;
        const grad = ctx.createRadialGradient(n.x, n.y, n.radius * 0.2, n.x, n.y, glowR);
        grad.addColorStop(0, n.color);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(n.x, n.y, glowR, 0, Math.PI * 2);
        ctx.fill();

        // Outer beacon ring for the 8 Flagships
        if (n.isFlagship) {
          ctx.strokeStyle = n.color;
          ctx.lineWidth = isHover ? 2.4 : 1.5;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.radius + 4.5 * pulse, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Core disk
        ctx.fillStyle = isLight ? "#ffffff" : "#071026";
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = n.color;
        ctx.lineWidth = n.kind === "core" ? 3 : isHover ? 3 : 2;
        ctx.stroke();

        // Inner dot
        ctx.fillStyle = n.color;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius * 0.45, 0, Math.PI * 2);
        ctx.fill();

        // Labels
        const showLabel =
          n.kind === "core" ||
          n.kind === "industry" ||
          n.isFlagship ||
          isHover ||
          filter !== "ALL";
        if (showLabel) {
          ctx.font =
            n.kind === "core"
              ? '700 13px "Syne", sans-serif'
              : n.kind === "industry"
              ? '700 11.5px "Syne", sans-serif'
              : n.isFlagship
              ? '600 10.5px "Public Sans", sans-serif'
              : '500 9.5px "Public Sans", sans-serif';
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          const labelY = n.y + n.radius + (n.isFlagship ? 8 : 5);
          ctx.fillStyle = isLight ? "#0b162e" : n.isFlagship || isHover ? "#ffffff" : "#c8d9f5";
          const shortTitle =
            n.title.length > 26 && n.kind === "use_case"
              ? `${n.title.slice(0, 24)}…`
              : n.title;
          ctx.fillText(shortTitle, n.x, labelY);
        }
      }

      ctx.restore();
      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [catalog, filter, nodeMap, theme]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const cam = cameraRef.current;
    return {
      x: (clientX - window.innerWidth * 0.5 - cam.x) / cam.scale,
      y: (clientY - window.innerHeight * 0.5 - cam.y + 8) / cam.scale,
    };
  };

  const hitTest = (clientX: number, clientY: number): AtlasNode | null => {
    const pt = screenToWorld(clientX, clientY);
    for (let i = catalog.atlas.nodes.length - 1; i >= 0; i--) {
      const n = catalog.atlas.nodes[i];
      const dx = pt.x - n.x;
      const dy = pt.y - n.y;
      if (dx * dx + dy * dy <= (n.radius + 9) * (n.radius + 9)) {
        return n;
      }
    }
    return null;
  };

  const handleMouseMove: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    const cam = cameraRef.current;
    if (cam.dragging) {
      cam.x += e.clientX - cam.lastX;
      cam.y += e.clientY - cam.lastY;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
      return;
    }
    const hit = hitTest(e.clientX, e.clientY);
    hoveredIdRef.current = hit?.id ?? null;
    if (hit) {
      setHovered({ node: hit, x: e.clientX, y: e.clientY });
    } else {
      setHovered(null);
    }
  };

  const handleMouseDown: React.MouseEventHandler<HTMLCanvasElement> = (e) => {
    const hit = hitTest(e.clientX, e.clientY);
    if (hit && hit.kind === "use_case") {
      onSelectUseCase(hit.id);
      return;
    }
    cameraRef.current.dragging = true;
    cameraRef.current.lastX = e.clientX;
    cameraRef.current.lastY = e.clientY;
  };

  const handleMouseUp = () => {
    cameraRef.current.dragging = false;
  };

  const handleWheel: React.WheelEventHandler<HTMLCanvasElement> = (e) => {
    const factor = e.deltaY < 0 ? 1.09 : 0.92;
    cameraRef.current.scale = Math.max(0.45, Math.min(2.4, cameraRef.current.scale * factor));
  };

  const hoveredUc = hovered?.node.kind === "use_case" ? useCaseMap.get(hovered.node.id) : null;

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          cursor: hovered?.node.kind === "use_case" ? "pointer" : "grab",
        }}
      />

      {/* Atlas Legend Overlay (top-left) */}
      <div
        className="hud-panel"
        style={{
          position: "fixed",
          top: 68,
          left: 16,
          padding: "12px 14px",
          width: 264,
          zIndex: 25,
        }}
      >
        <div
          style={{
            fontFamily: "var(--font-display)",
            fontWeight: 700,
            fontSize: 13,
            marginBottom: 4,
          }}
        >
          Interactive Industry Atlas
        </div>
        <div style={{ fontSize: 11.5, color: "var(--text-secondary)", lineHeight: 1.45 }}>
          37 Neo4j use cases across 6 industry constellations. Double-ring beacons mark the{" "}
          <strong style={{ color: "var(--accent-cyan)" }}>8 live flagships</strong>. Click any node
          to launch its Electric Wave stage.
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
