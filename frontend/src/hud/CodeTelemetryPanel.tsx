import React, { useState } from "react";
import type { UseCaseGraphPayload } from "../types/demo";

interface CodeTelemetryPanelProps {
  graph: UseCaseGraphPayload;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

type CodeTab = "cypher" | "sql" | "rbac" | "gds";

function highlightCypher(code: string): React.ReactNode {
  const keywords =
    /\b(MATCH|OPTIONAL|WHERE|RETURN|WITH|ORDER BY|ASC|DESC|LIMIT|PROFILE|CALL|YIELD|GRANT|DENY|READ|TRAVERSE|ON|GRAPH|NODES|FOR|IN|AND|OR|AS|DISTINCT|CASE|WHEN|THEN|ELSE|END|REDUCE|COUNT|COLLECT|SUM|LENGTH)\b/g;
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
  collapsed,
  onToggleCollapse,
}) => {
  const [tab, setTab] = useState<CodeTab>("cypher");
  const { useCase, telemetry } = graph;
  const speedup = Math.max(1, Math.round(telemetry.sqlMs / Math.max(telemetry.elapsedMs, 0.5)));

  const rbacSnippet = `// Neo4j Aura Business Critical RBAC / PBAC / ABAC\n// Active Persona: ${
    graph.activePersona || "default_reader"
  }\n// Database: ${useCase.database} (RoutingControl.READ)\n\n${
    graph.rbacDiff?.summary || "Read-only role enforced natively inside Neo4j."
  }\n\nGRANT ACCESS ON DATABASE \`${useCase.database}\` TO ${
    graph.activePersona || "atlas_reader"
  };\nGRANT MATCH {*} ON GRAPH \`${useCase.database}\` ELEMENTS * TO ${
    graph.activePersona || "atlas_reader"
  };`;

  const gdsSnippet = `// Shared Serverless Aura Graph Analytics (.stream ONLY — 0 DB writes)\nCALL gds.graph.project(\n  '${useCase.id}-proj',\n  ${JSON.stringify(useCase.labels.slice(0, 4))},\n  ${JSON.stringify(useCase.relationships.slice(0, 4))}\n)\nYIELD graphName, nodeCount, relationshipCount;\n\n// Algorithm: ${graph.gds.algorithm}\n// Streamed directly to client without mutating AuraDB`;

  if (collapsed) {
    return (
      <button
        className="icon-btn"
        style={{ position: "fixed", top: 68, right: 16, zIndex: 30 }}
        onClick={onToggleCollapse}
      >
        Show Cypher & PROFILE Telemetry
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
          Live Query & Proof Engine
        </span>
        <button
          className="icon-btn"
          style={{ padding: "3px 8px", fontSize: 11, boxShadow: "none" }}
          onClick={onToggleCollapse}
        >
          Hide
        </button>
      </div>

      <div className="tab-row">
        <button className={tab === "cypher" ? "active" : ""} onClick={() => setTab("cypher")}>
          Cypher
        </button>
        <button className={tab === "sql" ? "active" : ""} onClick={() => setTab("sql")}>
          SQL ({telemetry.sqlJoins} JOINs)
        </button>
        <button className={tab === "rbac" ? "active" : ""} onClick={() => setTab("rbac")}>
          RBAC / ABAC
        </button>
        <button className={tab === "gds" ? "active" : ""} onClick={() => setTab("gds")}>
          GDS .stream
        </button>
      </div>

      <pre className="code-block">
        {tab === "cypher" && highlightCypher(useCase.cypherQuery.trim())}
        {tab === "sql" && (useCase.sqlContrast?.sqlQuery || "-- Equivalent recursive SQL JOINs").trim()}
        {tab === "rbac" && highlightCypher(rbacSnippet)}
        {tab === "gds" && highlightCypher(gdsSnippet)}
      </pre>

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
        <span style={{ color: "var(--text-secondary)" }}>
          Index-free adjacency advantage
        </span>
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
