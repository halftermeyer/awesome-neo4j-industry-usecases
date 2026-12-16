import React from "react";
import type { ActiveQuerySpec } from "../lib/scenarioQueries";
import { NO_OFFICIAL_QUERY } from "../lib/scenarioQueries";
import type { SchemaScope } from "../lib/schemaArtifacts";
import type { SchemaSelection } from "../stage/GraphModelStage";
import type { UseCaseGraphPayload } from "../types/demo";
import { GraphModelView } from "./GraphModelView";

export type CodePanelTab = "cypher" | "model" | "sql" | "rbac" | "gds";

interface CodeTelemetryPanelProps {
  graph: UseCaseGraphPayload;
  industryColor: string;
  activeTab: CodePanelTab;
  activeQuery: ActiveQuerySpec;
  gdsQuery: string;
  rbacQuery: string;
  queryPulseKey: number;
  collapsed: boolean;
  isModelStage: boolean;
  schemaScope: SchemaScope;
  schemaSelection: SchemaSelection;
  onSelectSchema: (selection: SchemaSelection) => void;
  onSelectTab: (tab: CodePanelTab) => void;
  onToggleCollapse: () => void;
  onToggleModelStage: () => void;
}

function highlightCypher(code: string): React.ReactNode {
  const keywords =
    /\b(MATCH|OPTIONAL|WHERE|RETURN|WITH|ORDER BY|ASC|DESC|LIMIT|PROFILE|CALL|YIELD|GRANT|DENY|READ|TRAVERSE|ON|GRAPH|NODES|FOR|IN|AND|OR|AS|DISTINCT|CASE|WHEN|THEN|ELSE|END|REDUCE|COUNT|COLLECT|SUM|LENGTH|SET|COALESCE|ROUND|LABELS|ALL|SHORTEST)\b/g;
  const parts = code.split(keywords);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span key={idx} className="cy-kw">
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const CodeTelemetryPanel: React.FC<CodeTelemetryPanelProps> = ({
  graph,
  industryColor,
  activeTab,
  activeQuery,
  gdsQuery,
  rbacQuery,
  queryPulseKey,
  collapsed,
  isModelStage,
  schemaScope,
  schemaSelection,
  onSelectSchema,
  onSelectTab,
  onToggleCollapse,
  onToggleModelStage,
}) => {
  const { useCase, telemetry } = graph;
  const speedup = Math.max(1, Math.round(telemetry.sqlMs / Math.max(telemetry.elapsedMs, 0.5)));

  if (collapsed) {
    return (
      <button
        className="icon-btn"
        style={{ position: "fixed", top: 68, right: 16, zIndex: 30 }}
        onClick={onToggleCollapse}
      >
        Show Query, Model &amp; Telemetry
      </button>
    );
  }

  return (
    <aside className="hud-panel code-panel">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 8,
        }}
      >
        <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 13 }}>
          Live Query &amp; Graph Model
        </span>
        <div style={{ display: "flex", gap: 6 }}>
          {activeTab === "model" && (
            <button
              className={`icon-btn ${isModelStage ? "active" : ""}`}
              style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
              onClick={onToggleModelStage}
            >
              {isModelStage ? "Instance Graph" : "3D Model"} <span className="kbd">M</span>
            </button>
          )}
          <button
            className="icon-btn"
            style={{ padding: "3px 8px", fontSize: 11, boxShadow: "none" }}
            onClick={onToggleCollapse}
          >
            Hide
          </button>
        </div>
      </div>

      <div className="tab-row">
        <button className={activeTab === "cypher" ? "active" : ""} onClick={() => onSelectTab("cypher")}>
          Cypher
        </button>
        <button className={activeTab === "model" ? "active" : ""} onClick={() => onSelectTab("model")}>
          Model
        </button>
        <button className={activeTab === "sql" ? "active" : ""} onClick={() => onSelectTab("sql")}>
          SQL ({telemetry.sqlJoins})
        </button>
        <button className={activeTab === "rbac" ? "active" : ""} onClick={() => onSelectTab("rbac")}>
          RBAC
        </button>
        <button className={activeTab === "gds" ? "active" : ""} onClick={() => onSelectTab("gds")}>
          GDS
        </button>
      </div>

      {/* Live Trigger Banner linking Left Click -> Right Query */}
      {activeTab !== "model" && (
        <div
          key={`banner-${queryPulseKey}`}
          className="query-pulse"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            padding: "6px 10px",
            marginBottom: 8,
            borderRadius: 9,
            background: "rgba(93, 216, 255, 0.1)",
            border: "1px solid rgba(93, 216, 255, 0.3)",
            fontSize: 11,
          }}
        >
          <span style={{ color: "var(--accent-cyan)", fontWeight: 700 }}>
            ▶ {activeQuery.label}
          </span>
          <span style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--text-muted)" }}>
            db:{useCase.database}
          </span>
        </div>
      )}

      {activeTab === "model" ? (
        <div key={`model-${queryPulseKey}`} className="query-pulse" style={{ borderRadius: 12 }}>
          <GraphModelView
            graph={graph}
            industryColor={industryColor}
            scope={schemaScope}
            selection={schemaSelection}
            onSelect={onSelectSchema}
          />
        </div>
      ) : (() => {
        const cypherText = activeTab === "cypher" ? activeQuery.cypher.trim() : "";
        const gdsText = activeTab === "gds" ? gdsQuery.trim() : "";
        const isHidden =
          (activeTab === "cypher" && cypherText === NO_OFFICIAL_QUERY.trim()) ||
          (activeTab === "gds" && gdsText === NO_OFFICIAL_QUERY.trim());

        if (isHidden) {
          return (
            <div
              key={`code-${queryPulseKey}-${activeTab}`}
              className="query-pulse"
              style={{
                padding: "18px 14px",
                borderRadius: 10,
                background: "rgba(93, 216, 255, 0.04)",
                border: "1px solid var(--panel-border)",
                textAlign: "center",
                fontSize: 12,
                color: "var(--text-muted)",
                fontStyle: "italic",
              }}
            >
              No official Neo4j query for this use case yet.
            </div>
          );
        }

        return (
          <pre key={`code-${queryPulseKey}-${activeTab}`} className="code-block query-pulse">
            {activeTab === "cypher" && highlightCypher(cypherText)}
            {activeTab === "sql" &&
              (useCase.sqlContrast?.sqlQuery || "-- Equivalent recursive SQL JOINs").trim()}
            {activeTab === "rbac" && highlightCypher(rbacQuery.trim())}
            {activeTab === "gds" && highlightCypher(gdsText)}
          </pre>
        );
      })()}

      {/* Live PROFILE vs RDBMS Telemetry Comparison */}
      <div className="telemetry-grid">
        <div className="telemetry-box neo4j">
          <div className="telemetry-label">Neo4j PROFILE</div>
          <div className="telemetry-val" style={{ color: "var(--accent-emerald)" }}>
            {telemetry.elapsedMs} ms
          </div>
          <div
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 10,
              color: "var(--text-secondary)",
              marginTop: 2,
            }}
          >
            {telemetry.dbHits.toLocaleString()} dbHits · {telemetry.rows} rows
          </div>
        </div>

        <div className="telemetry-box sql">
          <div className="telemetry-label">RDBMS Equivalent</div>
          <div className="telemetry-val" style={{ color: "var(--accent-coral)" }}>
            ~{telemetry.sqlMs.toLocaleString()} ms
          </div>
          <div
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 10,
              color: "var(--text-secondary)",
              marginTop: 2,
            }}
          >
            {telemetry.sqlJoins} JOINs · ~{(telemetry.sqlDbHits / 1000).toFixed(0)}k page scans
          </div>
        </div>
      </div>

      <div
        style={{
          marginTop: 10,
          padding: "7px 10px",
          borderRadius: 10,
          background: "rgba(93, 216, 255, 0.08)",
          border: "1px solid var(--panel-border)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 11,
        }}
      >
        <span style={{ color: "var(--text-secondary)" }}>Index-free adjacency advantage</span>
        <strong style={{ color: "var(--accent-cyan)", fontFamily: "var(--font-mono)" }}>
          {speedup}x faster
        </strong>
      </div>

      <div
        style={{
          marginTop: 8,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 10.5,
          color: "var(--text-muted)",
        }}
      >
        <span>Source: {graph.source || "offline-snapshot"}</span>
        <a
          href={useCase.docUrl}
          target="_blank"
          rel="noreferrer"
          style={{ color: "var(--accent-cyan)", textDecoration: "none" }}
        >
          Neo4j Docs ↗
        </a>
      </div>
    </aside>
  );
};
