import React from "react";
import type {
  AgaRunResult,
  IndustryMeta,
  UseCaseGraphPayload,
  WhatIfExecutionResult,
} from "../types/demo";

interface NarrativeCardProps {
  graph: UseCaseGraphPayload;
  industry?: IndustryMeta;
  whatIfActive: boolean;
  whatIfResult: WhatIfExecutionResult | null;
  gdsActive: boolean;
  gdsRunning: boolean;
  gdsProgress: { progress: number; message: string } | null;
  gdsResult: AgaRunResult | null;
  onToggleWhatIf: () => void;
  onRunAga: () => void;
}

export const NarrativeCard: React.FC<NarrativeCardProps> = ({
  graph,
  industry,
  whatIfActive,
  whatIfResult,
  gdsActive,
  gdsRunning,
  gdsProgress,
  gdsResult,
  onToggleWhatIf,
  onRunAga,
}) => {
  const { useCase } = graph;
  const n = useCase.narrative;

  return (
    <aside className="hud-panel narrative-card">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span className="industry-chip" style={{ color: industry?.color || "#5dd8ff" }}>
          {industry?.shortName || useCase.industry} · {useCase.subDomain}
        </span>
        <span
          style={{
            fontFamily: "var(--font-mono)",
            fontSize: 10.5,
            color: "var(--text-muted)",
          }}
        >
          db:{useCase.database}
        </span>
      </div>

      <h2 className="card-title">{useCase.title}</h2>

      <div className="kpi-banner">
        <span className="kpi-value">{n.kpiValue}</span>
        <span className="kpi-label">{n.kpiLabel}</span>
      </div>

      <div className="beat-block">
        <div className="beat-label">1 · Executive Hook</div>
        <p className="beat-text">{n.hook}</p>
      </div>

      <div className="beat-block">
        <div className="beat-label">2 · Multi-Hop Discovery</div>
        <p className="beat-text">{n.discoveryPrompt}</p>
      </div>

      <div className="beat-block aha">
        <div className="beat-label" style={{ color: "var(--accent-emerald)" }}>
          3 · Aha! Moment
        </div>
        <p className="beat-text">{n.ahaMoment}</p>
      </div>

      <div className="beat-block">
        <div className="beat-label">4 · Business Takeaway</div>
        <p className="beat-text">{n.businessTakeaway}</p>
      </div>

      <div className="action-stack">
        <button
          className={`cta-btn ${whatIfActive ? "whatif-active" : ""}`}
          onClick={onToggleWhatIf}
        >
          <span>{whatIfActive ? "Reset What-If Simulation" : `What-If: ${graph.whatIf.title}`}</span>
          <span className="kbd">0 writes</span>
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
          <span className="kbd">AGA</span>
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
