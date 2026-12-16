import React from "react";
import type { GraphNode } from "../types/demo";

interface NodeInspectorProps {
  node: GraphNode | null;
  labelColor?: string;
  onClose: () => void;
  onReroot: (nodeId: string) => void;
}

export const NodeInspector: React.FC<NodeInspectorProps> = ({
  node,
  labelColor,
  onClose,
  onReroot,
}) => {
  if (!node) return null;

  return (
    <div className="hud-panel node-inspector">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 10.5,
              fontWeight: 700,
              color: labelColor || "var(--accent-cyan)",
            }}
          >
            ● :{node.label} · hop {node.hop}
          </span>
          <div style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 15 }}>
            {node.title}
          </div>
        </div>
        <button
          className="icon-btn"
          style={{ padding: "3px 8px", fontSize: 11, boxShadow: "none" }}
          onClick={onClose}
        >
          ✕
        </button>
      </div>

      {node.prunedByRbac ? (
        <div
          style={{
            marginTop: 10,
            padding: 10,
            borderRadius: 10,
            background: "rgba(255, 77, 94, 0.14)",
            border: "1px solid rgba(255, 77, 94, 0.35)",
            fontSize: 12,
          }}
        >
          This node is <strong>pruned at query execution</strong> by the active Neo4j PBAC / ABAC
          security policy. Switch back to the privileged persona to inspect it.
        </div>
      ) : (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr",
              gap: 6,
              margin: "10px 0",
              fontSize: 11,
            }}
          >
            <div className="telemetry-box">
              <div className="telemetry-label">Risk</div>
              <div style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>
                {Math.round(node.risk * 100)}%
              </div>
            </div>
            <div className="telemetry-box">
              <div className="telemetry-label">Centrality</div>
              <div style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>
                {node.centrality.toFixed(2)}
              </div>
            </div>
            <div className="telemetry-box">
              <div className="telemetry-label">Cluster</div>
              <div style={{ fontFamily: "var(--font-mono)", fontWeight: 700 }}>
                #{node.community}
              </div>
            </div>
          </div>

          <div
            style={{
              maxHeight: 150,
              overflowY: "auto",
              borderTop: "1px solid var(--panel-border)",
              paddingTop: 8,
            }}
          >
            {Object.entries(node.properties).map(([k, v]) => {
              const redacted = String(v).includes("REDACTED");
              return (
                <div
                  key={k}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 8,
                    fontSize: 11.5,
                    padding: "3px 0",
                  }}
                >
                  <span style={{ color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
                    {k}
                  </span>
                  <span
                    style={{
                      color: redacted ? "var(--accent-coral)" : "var(--text-primary)",
                      fontWeight: redacted ? 700 : 500,
                      textAlign: "right",
                    }}
                  >
                    {String(v)}
                  </span>
                </div>
              );
            })}
          </div>

          <button
            className="cta-btn"
            style={{ marginTop: 10 }}
            onClick={() => onReroot(node.id)}
          >
            <span>Fire Electric Wave from this Node</span>
            <span className="kbd">2× click</span>
          </button>
        </>
      )}
    </div>
  );
};
