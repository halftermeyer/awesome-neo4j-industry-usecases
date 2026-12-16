import React, { useMemo } from "react";
import type { QueryTriggerId } from "../lib/scenarioQueries";
import { extractGraphSchema } from "../lib/schemaArtifacts";
import type {
  AgaRunResult,
  IndustryMeta,
  UseCaseGraphPayload,
  WhatIfExecutionResult,
} from "../types/demo";

export interface BeatDef {
  id: "model" | "hook" | "discovery" | "aha" | "takeaway";
  label: string;
  text: string;
  explain: string;
  runTag: string;
  isAha?: boolean;
}

interface NarrativeCardProps {
  graph: UseCaseGraphPayload;
  industry?: IndustryMeta;
  activeQueryId: QueryTriggerId;
  whatIfActive: boolean;
  whatIfResult: WhatIfExecutionResult | null;
  gdsActive: boolean;
  gdsRunning: boolean;
  gdsProgress: { progress: number; message: string } | null;
  gdsResult: AgaRunResult | null;
  onRunBeatQuery: (trigger: "model" | "hook" | "discovery" | "aha" | "takeaway") => void;
  onToggleWhatIf: () => void;
  onRunAga: () => void;
  onOpenModel: () => void;
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.lastIndexOf(" ", max);
  return s.slice(0, cut > 0 ? cut : max) + "…";
}

export function buildBeats(graph: UseCaseGraphPayload): BeatDef[] {
  const n = graph.useCase.narrative;
  const modelSummary = extractGraphSchema(graph).summaryText;
  return [
    { id: "model", label: "0 · Graph Model", text: graph.useCase.title, explain: modelSummary, runTag: "View Schema →" },
    { id: "hook", label: "1 · Executive Hook", text: truncate(n.hook, 60), explain: n.hook, runTag: "Run Cypher →" },
    { id: "discovery", label: "2 · Multi-Hop Discovery", text: n.discoveryPrompt, explain: `${n.discoveryPrompt} — ${n.tagline}`, runTag: "Run Cypher →" },
    { id: "aha", label: "3 · Aha! Moment", text: truncate(n.ahaMoment, 60), explain: n.ahaMoment, runTag: "Run Cypher →", isAha: true },
    { id: "takeaway", label: "4 · Business Takeaway", text: `${n.kpiValue} ${n.kpiLabel}`, explain: n.businessTakeaway, runTag: "Run Cypher →" },
  ];
}

export const NarrativeCard: React.FC<NarrativeCardProps> = ({
  graph,
  industry,
  activeQueryId,
  whatIfActive,
  whatIfResult,
  gdsActive,
  gdsRunning,
  gdsProgress,
  gdsResult,
  onRunBeatQuery,
  onToggleWhatIf,
  onRunAga,
  onOpenModel,
}) => {
  const { useCase } = graph;
  const n = useCase.narrative;

  const beats = useMemo(() => buildBeats(graph), [graph]);

  return (
    <aside className="hud-panel narrative-card">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
        <span className="industry-chip" style={{ color: industry?.color || "#5dd8ff" }}>
          {industry?.shortName || useCase.industry} · {useCase.subDomain}
        </span>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <a
            href={useCase.docUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="icon-btn"
            style={{
              padding: "3px 8px",
              fontSize: 10.5,
              boxShadow: "none",
              textDecoration: "none",
              color: "var(--accent-cyan)",
            }}
            title={`Open official Neo4j Industry Use Case documentation for ${useCase.title}`}
          >
            Neo4j Docs ↗
          </a>
          <button
            className="icon-btn"
            style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
            onClick={onOpenModel}
            title="Inspect Graph Data Model (M)"
          >
            Model <span className="kbd">M</span>
          </button>
        </div>
      </div>

      <h2 className="card-title">{useCase.title}</h2>

      <div className="kpi-banner">
        <span className="kpi-value">{n.kpiValue}</span>
        <span className="kpi-label">{n.kpiLabel}</span>
      </div>

      <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginBottom: 6 }}>
        Click any beat or action below to run &amp; inspect its live Cypher query →
      </div>

      {beats.map((b) => {
        const isActive = activeQueryId === b.id;
        return (
          <button
            key={b.id}
            type="button"
            className={`beat-btn ${b.isAha ? "aha" : ""} ${isActive ? "active" : ""}`}
            onClick={() => onRunBeatQuery(b.id)}
          >
            <div className="beat-header-row">
              <span
                className="beat-label"
                style={{
                  marginBottom: 0,
                  color: b.isAha ? "var(--accent-emerald)" : undefined,
                }}
              >
                {b.label}
              </span>
              <span className="beat-run-tag">{isActive ? "▶ Active →" : b.runTag}</span>
            </div>
            <p className="beat-text">{b.text}</p>
          </button>
        );
      })}

      <div className="action-stack">
        <button
          className={`cta-btn ${whatIfActive ? "whatif-active" : ""}`}
          onClick={onToggleWhatIf}
        >
          <span>{whatIfActive ? "Reset What-If Simulation" : `What-If: ${graph.whatIf.title}`}</span>
          <span className="kbd">{activeQueryId === "whatif" ? "▶ →" : "0 writes"}</span>
        </button>

        {whatIfActive && (
          <div
            style={{
              fontSize: 11.5,
              padding: "8px 10px",
              borderRadius: 10,
              background: "rgba(255, 77, 94, 0.14)",
              border: "1px solid rgba(255, 77, 94, 0.35)",
              lineHeight: 1.45,
            }}
          >
            <strong style={{ color: "var(--accent-coral)" }}>{graph.whatIf.metricDelta}</strong>
            <div style={{ color: "var(--text-secondary)", marginTop: 3 }}>
              {whatIfResult
                ? `ACID rollback verified (${whatIfResult.executionMode} · ${whatIfResult.elapsedMs}ms · 0 persisted writes).`
                : graph.whatIf.description}
            </div>
          </div>
        )}

        <button
          className={`cta-btn ${gdsActive ? "gds-active" : ""}`}
          onClick={onRunAga}
          disabled={gdsRunning}
        >
          <span>
            {gdsRunning
              ? "Streaming Aura Graph Analytics..."
              : gdsActive
              ? "Clear Serverless GDS Overlay"
              : "Run Aura Graph Analytics (.stream)"}
          </span>
          <span className="kbd">{activeQueryId === "gds" ? "▶ →" : "AGA"}</span>
        </button>

        {gdsRunning && gdsProgress && (
          <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
            <div style={{ marginBottom: 4 }}>{gdsProgress.message}</div>
            <div
              style={{
                height: 5,
                borderRadius: 999,
                background: "rgba(185, 166, 255, 0.18)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${gdsProgress.progress}%`,
                  height: "100%",
                  background: "var(--accent-violet)",
                  transition: "width 0.18s ease",
                }}
              />
            </div>
          </div>
        )}

        {gdsActive && gdsResult && (
          <div
            style={{
              fontSize: 11.5,
              padding: "9px 10px",
              borderRadius: 10,
              background: "rgba(185, 166, 255, 0.12)",
              border: "1px solid rgba(185, 166, 255, 0.35)",
            }}
          >
            <div style={{ fontWeight: 700, color: "var(--accent-violet)", marginBottom: 4 }}>
              {gdsResult.algorithm}
            </div>
            <ul style={{ margin: 0, paddingLeft: 16, color: "var(--text-secondary)", lineHeight: 1.45 }}>
              {gdsResult.topFindings.map((f, idx) => (
                <li key={idx}>{f}</li>
              ))}
            </ul>
            <div
              style={{
                marginTop: 6,
                fontFamily: "var(--font-mono)",
                fontSize: 10,
                color: "var(--text-muted)",
              }}
            >
              {gdsResult.mode} · {gdsResult.writeMode} · {gdsResult.elapsedMs}ms
              {gdsResult.coalesced ? " · coalesced" : ""}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
