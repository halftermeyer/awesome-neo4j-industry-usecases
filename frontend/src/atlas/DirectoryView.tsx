import React from "react";
import type { CatalogPayload } from "../types/demo";

interface DirectoryViewProps {
  catalog: CatalogPayload;
  onSelectUseCase: (id: string) => void;
}

export const DirectoryView: React.FC<DirectoryViewProps> = ({ catalog, onSelectUseCase }) => {
  return (
    <div className="directory-scroll">
      <div style={{ maxWidth: 1320, margin: "0 auto" }}>
        <div style={{ marginBottom: 20 }}>
          <h1 style={{ fontFamily: "var(--font-display)", fontSize: 26, margin: "0 0 6px" }}>
            Neo4j Industry Use Cases Directory ({catalog.totalUseCases})
          </h1>
          <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 13.5 }}>
            Structured list counterpart to the Graph Sitemap Atlas — grouped by industry vertical,
            routed across 9 domain databases on Aura Business Critical.
          </p>
        </div>

        {catalog.industries.map((ind) => {
          const items = catalog.useCases.filter((u) => u.industry === ind.id);
          return (
            <section key={ind.id} style={{ marginBottom: 28 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                <span className="industry-chip" style={{ color: ind.color }}>
                  {ind.name}
                </span>
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {items.length} use cases · {ind.description}
                </span>
              </div>

              <div className="directory-grid">
                {items.map((uc) => (
                  <div
                    key={uc.id}
                    role="button"
                    tabIndex={0}
                    className={`uc-card ${uc.isFlagship ? "flagship" : ""}`}
                    onClick={() => onSelectUseCase(uc.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectUseCase(uc.id);
                      }
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        marginBottom: 6,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: 10.5,
                          color: "var(--text-muted)",
                        }}
                      >
                        #{String(uc.number).padStart(2, "0")} · db:{uc.database}
                      </span>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <a
                          href={uc.docUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            fontSize: 10,
                            fontWeight: 600,
                            padding: "2px 7px",
                            borderRadius: 999,
                            border: "1px solid var(--panel-border)",
                            color: "var(--accent-cyan)",
                            textDecoration: "none",
                            background: "rgba(93, 216, 255, 0.08)",
                          }}
                          title={`Open official Neo4j documentation for ${uc.title}`}
                        >
                          Neo4j Docs ↗
                        </a>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            padding: "2px 7px",
                            borderRadius: 999,
                            background: "rgba(93, 216, 255, 0.2)",
                            color: "var(--accent-cyan)",
                          }}
                        >
                          FLAGSHIP
                        </span>
                      </span>
                    </div>
                    <div
                      style={{
                        fontFamily: "var(--font-display)",
                        fontSize: 15,
                        fontWeight: 700,
                        marginBottom: 5,
                      }}
                    >
                      {uc.title}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: "var(--text-secondary)",
                        lineHeight: 1.45,
                        marginBottom: 10,
                      }}
                    >
                      {uc.narrative.tagline}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        fontSize: 11,
                      }}
                    >
                      <span style={{ color: "var(--accent-emerald)", fontWeight: 700 }}>
                        {uc.narrative.kpiValue} {uc.narrative.kpiLabel}
                      </span>
                      <span style={{ fontFamily: "var(--font-mono)", color: "var(--text-muted)" }}>
                        {uc.pillars.join(" · ")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
