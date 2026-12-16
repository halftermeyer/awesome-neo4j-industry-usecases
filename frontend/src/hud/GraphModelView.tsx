import React, { useMemo, useState } from "react";
import { buildLabelColorMap } from "../lib/labelColors";
import {
  downloadTextFile,
  generateCypherGraphType,
  generateOntologyGraphSpec,
} from "../lib/schemaArtifacts";
import type { UseCaseGraphPayload } from "../types/demo";

interface GraphModelViewProps {
  graph: UseCaseGraphPayload;
  industryColor: string;
  expanded?: boolean;
  onCloseModal?: () => void;
}

type ModelSubTab = "diagram" | "graph-type" | "ontology";

interface SchemaNode {
  label: string;
  color: string;
  count: number;
  properties: string[];
  redactedKeys: string[];
  x: number;
  y: number;
}

interface SchemaEdge {
  id: string;
  source: string;
  target: string;
  type: string;
  count: number;
  isSelfLoop: boolean;
  pairIndex: number;
  pairTotal: number;
}

export const GraphModelView: React.FC<GraphModelViewProps> = ({
  graph,
  industryColor,
  expanded = false,
  onCloseModal,
}) => {
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<ModelSubTab>("diagram");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const width = expanded ? 720 : 340;
  const height = expanded ? 370 : 218;

  const cypherGraphType = useMemo(() => generateCypherGraphType(graph), [graph]);
  const ontologySpecJson = useMemo(() => generateOntologyGraphSpec(graph), [graph]);

  const { schemaNodes, schemaEdges } = useMemo(() => {
    const labelMap = new Map<
      string,
      { count: number; props: Set<string>; redacted: Set<string> }
    >();

    for (const n of graph.nodes) {
      const entry = labelMap.get(n.label) || {
        count: 0,
        props: new Set<string>(),
        redacted: new Set<string>(),
      };
      entry.count += 1;
      for (const k of Object.keys(n.properties || {})) entry.props.add(k);
      for (const rk of n.redactedFields || []) entry.redacted.add(rk);
      labelMap.set(n.label, entry);
    }

    for (const lbl of graph.useCase.labels || []) {
      if (!labelMap.has(lbl)) {
        labelMap.set(lbl, { count: 0, props: new Set(["id", "name"]), redacted: new Set() });
      }
    }

    const labelColorMap = buildLabelColorMap(graph, industryColor);
    const labels = Array.from(labelMap.keys());
    const cx = width * 0.5;
    const cy = height * 0.5;
    const rx = width * (expanded ? 0.35 : 0.33);
    const ry = height * (expanded ? 0.33 : 0.31);

    const nodes: SchemaNode[] = labels.map((label, idx) => {
      const info = labelMap.get(label)!;
      const angle = (idx / Math.max(labels.length, 1)) * Math.PI * 2 - Math.PI / 2;
      const x = labels.length === 1 ? cx : cx + Math.cos(angle) * rx;
      const y = labels.length === 1 ? cy : cy + Math.sin(angle) * ry;
      return {
        label,
        color: labelColorMap.get(label) || industryColor,
        count: info.count,
        properties: Array.from(info.props).slice(0, 6),
        redactedKeys: Array.from(info.redacted),
        x,
        y,
      };
    });

    const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
    const edgeCounts = new Map<
      string,
      { source: string; target: string; type: string; count: number }
    >();

    for (const e of graph.edges) {
      const s = nodeById.get(e.source);
      const t = nodeById.get(e.target);
      if (!s || !t) continue;
      const key = `${s.label}::${e.type}::${t.label}`;
      const existing = edgeCounts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        edgeCounts.set(key, { source: s.label, target: t.label, type: e.type, count: 1 });
      }
    }

    const pairGroups = new Map<
      string,
      Array<{ source: string; target: string; type: string; count: number }>
    >();
    for (const rec of edgeCounts.values()) {
      const pk = [rec.source, rec.target].sort().join("--");
      const arr = pairGroups.get(pk) || [];
      arr.push(rec);
      pairGroups.set(pk, arr);
    }

    const edges: SchemaEdge[] = [];
    for (const group of pairGroups.values()) {
      group.forEach((rec, i) => {
        edges.push({
          id: `${rec.source}-${rec.type}-${rec.target}`,
          source: rec.source,
          target: rec.target,
          type: rec.type,
          count: rec.count,
          isSelfLoop: rec.source === rec.target,
          pairIndex: i,
          pairTotal: group.length,
        });
      });
    }

    return { schemaNodes: nodes, schemaEdges: edges };
  }, [graph, industryColor, width, height, expanded]);

  const nodeByLabel = useMemo(
    () => new Map(schemaNodes.map((n) => [n.label, n])),
    [schemaNodes]
  );

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback if clipboard API unavailable
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  const nodeRadius = expanded ? 29 : 20;

  const content = (
    <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <div>
          <div
            style={{
              fontFamily: "var(--font-display)",
              fontWeight: 700,
              fontSize: expanded ? 17 : 12.5,
            }}
          >
            Graph Model — {graph.useCase.title}
          </div>
          <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
            {schemaNodes.length} Node Types · {schemaEdges.length} Relationship Patterns · db:
            {graph.useCase.database}
          </div>
        </div>
        {expanded && onCloseModal && (
          <button className="icon-btn" onClick={onCloseModal} style={{ padding: "5px 10px" }}>
            Close <span className="kbd">M</span>
          </button>
        )}
      </div>

      {/* Sub-view Switcher: Visual Diagram | Cypher Graph Type | Ontology Graph Spec */}
      <div className="segmented" style={{ alignSelf: "stretch", display: "flex" }}>
        <button
          style={{ flex: 1, fontSize: 10.5, padding: "4px 6px" }}
          className={subTab === "diagram" ? "active" : ""}
          onClick={() => setSubTab("diagram")}
        >
          Visual Schema
        </button>
        <button
          style={{ flex: 1, fontSize: 10.5, padding: "4px 6px" }}
          className={subTab === "graph-type" ? "active" : ""}
          onClick={() => setSubTab("graph-type")}
        >
          Graph Type (.cypher)
        </button>
        <button
          style={{ flex: 1, fontSize: 10.5, padding: "4px 6px" }}
          className={subTab === "ontology" ? "active" : ""}
          onClick={() => setSubTab("ontology")}
        >
          Ontology (.json)
        </button>
      </div>

      {/* Quick Download Bar for Both Neo4j Schema Artifacts */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button
          className="icon-btn"
          style={{ padding: "4px 9px", fontSize: 10.5, boxShadow: "none" }}
          onClick={() =>
            downloadTextFile(
              `${graph.useCase.id}-graph-type.cypher`,
              cypherGraphType,
              "text/plain;charset=utf-8"
            )
          }
          title="Download Neo4j Cypher Graph Type (.cypher)"
        >
          ↓ Graph Type (.cypher)
        </button>
        <button
          className="icon-btn"
          style={{ padding: "4px 9px", fontSize: 10.5, boxShadow: "none" }}
          onClick={() =>
            downloadTextFile(
              `${graph.useCase.id}-ontology-spec.json`,
              ontologySpecJson,
              "application/json;charset=utf-8"
            )
          }
          title="Download Neo4j Ontology Graph Spec (.json)"
        >
          ↓ Ontology Spec (.json)
        </button>
        {subTab !== "diagram" && (
          <button
            className="icon-btn active"
            style={{ padding: "4px 9px", fontSize: 10.5, boxShadow: "none", marginLeft: "auto" }}
            onClick={() =>
              handleCopy(
                subTab,
                subTab === "graph-type" ? cypherGraphType : ontologySpecJson
              )
            }
          >
            {copiedKey === subTab ? "Copied ✓" : "Copy"}
          </button>
        )}
      </div>

      {subTab === "diagram" && (
        <>
          <div
            style={{
              borderRadius: 12,
              border: "1px solid var(--panel-border)",
              background: "rgba(3, 8, 22, 0.72)",
              overflow: "hidden",
            }}
          >
            <svg
              viewBox={`0 0 ${width} ${height}`}
              style={{ width: "100%", height: "auto", display: "block" }}
              role="img"
              aria-label={`Graph data model for ${graph.useCase.title}`}
            >
              <defs>
                <marker
                  id={`arrow-${expanded ? "modal" : "panel"}`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#7dd3fc" />
                </marker>
              </defs>

              {schemaEdges.map((e) => {
                const s = nodeByLabel.get(e.source);
                const t = nodeByLabel.get(e.target);
                if (!s || !t) return null;
                const isHot = !hoveredLabel || hoveredLabel === s.label || hoveredLabel === t.label;

                if (e.isSelfLoop) {
                  const lx = s.x + nodeRadius * 0.7;
                  const ly = s.y - nodeRadius * 0.7;
                  const loopPath = `M ${s.x + nodeRadius * 0.45} ${s.y - nodeRadius * 0.85} C ${
                    s.x + nodeRadius * 2.2
                  } ${s.y - nodeRadius * 2.4}, ${s.x + nodeRadius * 2.6} ${
                    s.y + nodeRadius * 0.4
                  }, ${s.x + nodeRadius * 0.95} ${s.y + nodeRadius * 0.25}`;
                  return (
                    <g key={e.id} opacity={isHot ? 0.92 : 0.2}>
                      <path
                        d={loopPath}
                        fill="none"
                        stroke="#4fe39a"
                        strokeWidth={1.6}
                        markerEnd={`url(#arrow-${expanded ? "modal" : "panel"})`}
                      />
                      <text
                        x={lx + nodeRadius * 1.15}
                        y={ly - nodeRadius * 0.5}
                        fill="#4fe39a"
                        fontSize={expanded ? 10 : 8.5}
                        fontFamily="Fira Code, monospace"
                        fontWeight={600}
                      >
                        :{e.type}
                      </text>
                    </g>
                  );
                }

                const dx = t.x - s.x;
                const dy = t.y - s.y;
                const dist = Math.hypot(dx, dy) || 1;
                const ux = dx / dist;
                const uy = dy / dist;
                const nx = -uy;
                const ny = ux;

                const curveOffset =
                  e.pairTotal === 1
                    ? 14
                    : (e.pairIndex - (e.pairTotal - 1) / 2) * (expanded ? 34 : 24);

                const sx = s.x + ux * (nodeRadius + 2);
                const sy = s.y + uy * (nodeRadius + 2);
                const tx = t.x - ux * (nodeRadius + 5);
                const ty = t.y - uy * (nodeRadius + 5);
                const mx = (sx + tx) * 0.5 + nx * curveOffset;
                const my = (sy + ty) * 0.5 + ny * curveOffset;

                return (
                  <g key={e.id} opacity={isHot ? 0.92 : 0.18}>
                    <path
                      d={`M ${sx} ${sy} Q ${mx} ${my} ${tx} ${ty}`}
                      fill="none"
                      stroke="#7dd3fc"
                      strokeWidth={expanded ? 1.7 : 1.3}
                      markerEnd={`url(#arrow-${expanded ? "modal" : "panel"})`}
                    />
                    <text
                      x={mx}
                      y={my - 4}
                      textAnchor="middle"
                      fill="#a5f3fc"
                      fontSize={expanded ? 9.5 : 8}
                      fontFamily="Fira Code, monospace"
                      fontWeight={600}
                    >
                      {e.type}
                    </text>
                  </g>
                );
              })}

              {schemaNodes.map((n) => {
                const isHot = !hoveredLabel || hoveredLabel === n.label;
                return (
                  <g
                    key={n.label}
                    style={{ cursor: "pointer" }}
                    opacity={isHot ? 1 : 0.28}
                    onMouseEnter={() => setHoveredLabel(n.label)}
                    onMouseLeave={() => setHoveredLabel(null)}
                  >
                    <circle cx={n.x} cy={n.y} r={nodeRadius + 6} fill={n.color} opacity={0.14} />
                    <circle
                      cx={n.x}
                      cy={n.y}
                      r={nodeRadius}
                      fill="#07122a"
                      stroke={n.color}
                      strokeWidth={2.2}
                    />
                    <text
                      x={n.x}
                      y={n.y + 1}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill="#f8fafc"
                      fontSize={expanded ? 11 : 8.5}
                      fontFamily="Public Sans, sans-serif"
                      fontWeight={700}
                    >
                      {n.label.length > 13 ? `${n.label.slice(0, 11)}…` : n.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: expanded ? "repeat(auto-fill, minmax(210px, 1fr))" : "1fr",
              gap: 6,
              maxHeight: expanded ? 190 : 155,
              overflowY: "auto",
            }}
          >
            {schemaNodes.map((n) => (
              <div
                key={n.label}
                onMouseEnter={() => setHoveredLabel(n.label)}
                onMouseLeave={() => setHoveredLabel(null)}
                style={{
                  padding: "7px 9px",
                  borderRadius: 9,
                  border: `1px solid ${hoveredLabel === n.label ? n.color : "var(--panel-border)"}`,
                  background: "rgba(255, 255, 255, 0.03)",
                  fontSize: 11,
                }}
              >
                <div
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}
                >
                  <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700, color: n.color }}>
                    :{n.label}
                  </span>
                  <span style={{ fontSize: 10, color: "var(--text-muted)" }}>{n.count} nodes</span>
                </div>
                <div
                  style={{
                    marginTop: 4,
                    fontFamily: "var(--font-mono)",
                    fontSize: 10,
                    color: "var(--text-secondary)",
                    lineHeight: 1.45,
                  }}
                >
                  {n.properties.map((p, idx) => {
                    const isRedacted = n.redactedKeys.includes(p);
                    return (
                      <span key={p}>
                        <span style={{ color: isRedacted ? "var(--accent-coral)" : undefined }}>
                          {p}
                          {isRedacted ? " [RBAC]" : ""}
                        </span>
                        {idx < n.properties.length - 1 ? ", " : ""}
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {subTab === "graph-type" && (
        <pre
          className="code-block"
          style={{ maxHeight: expanded ? 480 : 320, overflowY: "auto", fontSize: 10.5 }}
        >
          {cypherGraphType}
        </pre>
      )}

      {subTab === "ontology" && (
        <pre
          className="code-block"
          style={{ maxHeight: expanded ? 480 : 320, overflowY: "auto", fontSize: 10.5 }}
        >
          {ontologySpecJson}
        </pre>
      )}
    </div>
  );

  if (expanded) {
    return (
      <div className="modal-backdrop" onClick={onCloseModal} style={{ paddingTop: "6vh" }}>
        <div
          className="hud-panel"
          style={{
            width: "min(840px, calc(100vw - 32px))",
            maxHeight: "88vh",
            overflowY: "auto",
            padding: 18,
            background: "var(--panel-bg-strong)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {content}
        </div>
      </div>
    );
  }

  return content;
};
