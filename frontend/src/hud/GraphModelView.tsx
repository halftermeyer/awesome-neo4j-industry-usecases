import React, { useMemo, useState } from "react";
import { buildLabelColorMap } from "../lib/labelColors";
import {
  downloadTextFile,
  extractGraphSchema,
  generateCypherGraphType,
  generateOntologyGraphSpec,
  type SchemaScope,
} from "../lib/schemaArtifacts";
import { makeRelKey, type SchemaSelection } from "../stage/GraphModelStage";
import type { UseCaseGraphPayload } from "../types/demo";

interface GraphModelViewProps {
  graph: UseCaseGraphPayload;
  industryColor: string;
  scope: SchemaScope;
  selection: SchemaSelection;
  onSelect: (selection: SchemaSelection) => void;
}

type ModelSubTab = "schema" | "graph-type" | "ontology";

const CYPHER_DDL_TOKEN_RE =
  /(\/\/[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(:\s*`[^`]+`(?:&`[^`]+`)*|:[A-Z][A-Za-z0-9_]*)|\b(ALTER|CURRENT|GRAPH|TYPE|SET|REQUIRE|KEY|NOT|NULL|IS|NODE|RELATIONSHIP|CONSTRAINT|FOR|UNIQUE|CREATE|DROP|IF|EXISTS)\b|\b(STRING|INTEGER|FLOAT|BOOLEAN|DATE|DATETIME|TIME|DURATION|POINT|LIST)\b|\b([a-z][A-Za-z0-9_]*)(?=\s*::)|(\b\d+(?:\.\d+)?\b)|([{}()[\],;:=>&-]+)/g;

function highlightCypherGraphType(code: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  for (const m of code.matchAll(CYPHER_DDL_TOKEN_RE)) {
    const idx = m.index ?? 0;
    if (idx > lastIndex) out.push(code.slice(lastIndex, idx));
    const [full, cmt, str, lblOrRel, kw, dtype, prop, num, punct] = m;
    if (cmt) {
      out.push(<span key={key++} className="cy-cmt">{full}</span>);
    } else if (str) {
      out.push(<span key={key++} className="cy-str">{full}</span>);
    } else if (lblOrRel) {
      const isRel = /^:\s*`?[A-Z0-9_]+`?$/.test(lblOrRel) && !/[a-z]/.test(lblOrRel);
      out.push(<span key={key++} className={isRel ? "cy-rel" : "cy-lbl"}>{full}</span>);
    } else if (kw) {
      out.push(<span key={key++} className="cy-kw">{full}</span>);
    } else if (dtype) {
      out.push(<span key={key++} className="cy-type">{full}</span>);
    } else if (prop) {
      out.push(<span key={key++} className="cy-prop">{full}</span>);
    } else if (num) {
      out.push(<span key={key++} className="cy-num">{full}</span>);
    } else if (punct) {
      out.push(<span key={key++} className="cy-punct">{full}</span>);
    } else {
      out.push(full);
    }
    lastIndex = idx + full.length;
  }
  if (lastIndex < code.length) out.push(code.slice(lastIndex));
  return out;
}

const JSON_TOKEN_RE =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],:])/g;

function highlightJson(code: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;
  for (const m of code.matchAll(JSON_TOKEN_RE)) {
    const idx = m.index ?? 0;
    if (idx > lastIndex) out.push(code.slice(lastIndex, idx));
    const [full, str, colon, boolOrNull, num, punct] = m;
    if (str && colon) {
      out.push(
        <React.Fragment key={key++}>
          <span className="cy-prop">{str}</span>
          <span className="cy-punct">{colon}</span>
        </React.Fragment>
      );
    } else if (str) {
      out.push(<span key={key++} className="cy-str">{str}</span>);
    } else if (boolOrNull) {
      out.push(<span key={key++} className="cy-bool">{boolOrNull}</span>);
    } else if (num) {
      out.push(<span key={key++} className="cy-num">{num}</span>);
    } else if (punct) {
      out.push(<span key={key++} className="cy-punct">{punct}</span>);
    } else {
      out.push(full);
    }
    lastIndex = idx + full.length;
  }
  if (lastIndex < code.length) out.push(code.slice(lastIndex));
  return out;
}

export const GraphModelView: React.FC<GraphModelViewProps> = ({
  graph,
  industryColor,
  scope,
  selection,
  onSelect,
}) => {
  const [subTab, setSubTab] = useState<ModelSubTab>("schema");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const labelColorMap = useMemo(
    () => buildLabelColorMap(graph, industryColor),
    [graph, industryColor]
  );

  const { nodeTypes, relTypes, supertypes, totalNodeTypes, usedNodeCount } = useMemo(
    () => extractGraphSchema(graph, scope),
    [graph, scope]
  );
  const cypherGraphType = useMemo(() => generateCypherGraphType(graph, scope), [graph, scope]);
  const ontologySpecJson = useMemo(() => generateOntologyGraphSpec(graph, scope), [graph, scope]);

  const selectedNode = useMemo(() => {
    if (selection?.kind !== "node") return null;
    return nodeTypes.find((n) => n.label === selection.label) || null;
  }, [selection, nodeTypes]);

  const selectedRel = useMemo(() => {
    if (selection?.kind !== "rel") return null;
    return relTypes.find((r) => makeRelKey(r) === selection.key) || null;
  }, [selection, relTypes]);

  const selectedSupertype = useMemo(() => {
    if (selection?.kind !== "supertype") return null;
    return supertypes.find((s) => s.label === selection.label) || null;
  }, [selection, supertypes]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback if clipboard API unavailable
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
      <div>
        <div
          style={{
            fontFamily: "var(--font-display)",
            fontWeight: 700,
            fontSize: 13,
          }}
        >
          Graph Model — {graph.useCase.title}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 2 }}>
          {supertypes.length} Supertypes ·{" "}
          {scope === "used" && usedNodeCount < totalNodeTypes
            ? `${usedNodeCount} of ${totalNodeTypes} Node Types · Used in demo`
            : `${nodeTypes.length} Node Types · ${scope === "used" ? "Used in demo" : "Full domain"}`}{" "}
          · {relTypes.length} Rels · db:{graph.useCase.database}
        </div>
      </div>

      {/* Sub-view Switcher: Schema Inspector | Cypher Graph Type | Ontology Graph Spec */}
      <div className="segmented" style={{ alignSelf: "stretch", display: "flex" }}>
        <button
          style={{ flex: 1, fontSize: 10.5, padding: "4px 6px" }}
          className={subTab === "schema" ? "active" : ""}
          onClick={() => setSubTab("schema")}
        >
          Schema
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
        {subTab !== "schema" && (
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

      {subTab === "schema" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {/* Focused Supertype Card */}
          {selectedSupertype && (
            <div
              style={{
                padding: "9px 11px",
                borderRadius: 10,
                border: `1px solid ${selectedSupertype.color}`,
                background: "rgba(93, 216, 255, 0.08)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontWeight: 700,
                    fontSize: 12.5,
                    color: selectedSupertype.color,
                  }}
                >
                  :{selectedSupertype.label}{" "}
                  <span style={{ fontSize: 10, opacity: 0.78 }}>
                    ({selectedSupertype.abstract ? "abstract" : "concrete"})
                  </span>
                </span>
                <button
                  className="icon-btn"
                  style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                  onClick={() => onSelect(null)}
                >
                  Clear
                </button>
              </div>
              <div style={{ fontSize: 10.5, color: "var(--text-secondary)", marginTop: 4, lineHeight: 1.4 }}>
                {selectedSupertype.description}
              </div>
              <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 6 }}>
                Subtypes: {selectedSupertype.childLabels.map((c) => `:${c}`).join(", ")}
              </div>
              {selectedSupertype.sharedProperties.length > 0 && (
                <div style={{ marginTop: 6, fontFamily: "var(--font-mono)", fontSize: 10.5 }}>
                  {selectedSupertype.sharedProperties.map((p) => (
                    <div key={p.name} style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "var(--text-primary)" }}>{p.name}</span>
                      <span style={{ color: "var(--text-muted)" }}>
                        {p.cypherType}
                        {p.required ? " NOT NULL" : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Focused Node Label Detail Card separating Own vs Inherited Properties */}
          {selectedNode && (
            <div
              style={{
                padding: "9px 11px",
                borderRadius: 10,
                border: `1px solid ${labelColorMap.get(selectedNode.label) || industryColor}`,
                background: "rgba(93, 216, 255, 0.08)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontWeight: 700,
                    fontSize: 12.5,
                    color: labelColorMap.get(selectedNode.label) || industryColor,
                  }}
                >
                  (:{selectedNode.label})
                </span>
                <button
                  className="icon-btn"
                  style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                  onClick={() => onSelect(null)}
                >
                  Clear
                </button>
              </div>
              {selectedNode.parentLabels.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 5 }}>
                  <span style={{ fontSize: 10, color: "var(--text-muted)", alignSelf: "center" }}>
                    extends
                  </span>
                  {selectedNode.parentLabels.map((pl) => {
                    const st = supertypes.find((s) => s.label === pl);
                    return (
                      <button
                        key={pl}
                        onClick={() => onSelect({ kind: "supertype", label: pl })}
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: 10,
                          fontWeight: 600,
                          padding: "1px 6px",
                          borderRadius: 999,
                          border: `1px solid ${st?.color || "var(--accent-cyan)"}`,
                          color: st?.color || "var(--accent-cyan)",
                          background: "rgba(255,255,255,0.04)",
                          cursor: "pointer",
                        }}
                      >
                        :{pl}
                      </button>
                    );
                  })}
                </div>
              )}

              <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text-muted)", marginTop: 7, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Own Properties ({selectedNode.properties.length})
              </div>
              <div
                style={{
                  marginTop: 4,
                  display: "flex",
                  flexDirection: "column",
                  gap: 2.5,
                  fontFamily: "var(--font-mono)",
                  fontSize: 10.5,
                }}
              >
                {selectedNode.properties.map((p) => (
                  <div key={p.name} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ color: "var(--text-primary)" }}>
                      {p.name}
                    </span>
                    <span style={{ color: "var(--text-muted)" }}>
                      {p.cypherType}
                      {p.required ? " NOT NULL" : ""}
                    </span>
                  </div>
                ))}
              </div>

              {selectedNode.inheritedProperties.length > 0 && (
                <>
                  <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text-muted)", marginTop: 8, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    Inherited Properties ({selectedNode.inheritedProperties.length})
                  </div>
                  <div
                    style={{
                      marginTop: 4,
                      display: "flex",
                      flexDirection: "column",
                      gap: 2.5,
                      fontFamily: "var(--font-mono)",
                      fontSize: 10,
                    }}
                  >
                    {selectedNode.inheritedProperties.map((ip) => (
                      <div key={`${ip.fromLabel}-${ip.name}`} style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                        <span style={{ color: "var(--text-secondary)" }}>
                          {ip.name} <span style={{ opacity: 0.7 }}>← :{ip.fromLabel}</span>
                        </span>
                        <span style={{ color: "var(--text-muted)" }}>{ip.cypherType}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Focused Relationship Card */}
          {selectedRel && (
            <div
              style={{
                padding: "9px 11px",
                borderRadius: 10,
                border: "1px solid var(--accent-gold)",
                background: "rgba(255, 211, 107, 0.08)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <span
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontWeight: 700,
                    fontSize: 11.5,
                    color: "var(--accent-gold)",
                  }}
                >
                  (:{selectedRel.sourceLabel})-[:{selectedRel.type}]-&gt;(:{selectedRel.targetLabel})
                </span>
                <button
                  className="icon-btn"
                  style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                  onClick={() => onSelect(null)}
                >
                  Clear
                </button>
              </div>
              <div style={{ fontSize: 10.5, color: "var(--text-secondary)", marginTop: 3 }}>
                Directed relationship · {selectedRel.count} sample edges
              </div>
              {selectedRel.declaredOnSupertype ? (
                <div
                  style={{
                    marginTop: 5,
                    padding: "5px 7px",
                    borderRadius: 7,
                    background: "rgba(255, 211, 107, 0.1)",
                    border: "1px solid rgba(255, 211, 107, 0.28)",
                    fontSize: 10,
                    color: "var(--text-primary)",
                    lineHeight: 1.4,
                  }}
                >
                  Declared on{" "}
                  {selectedRel.declaredOn === "target" ? (
                    <>
                      target supertype <code>:{selectedRel.targetLabel}</code> (subtypes:{" "}
                      {(selectedRel.appliesToTargetSubtypes || []).map((s) => `:${s}`).join(", ") || "none"})
                    </>
                  ) : selectedRel.declaredOn === "source" ? (
                    <>
                      source supertype <code>:{selectedRel.sourceLabel}</code> (subtypes:{" "}
                      {(selectedRel.appliesToSourceSubtypes || []).map((s) => `:${s}`).join(", ") || "none"})
                    </>
                  ) : (
                    <>
                      supertypes <code>:{selectedRel.sourceLabel}</code> (
                      {(selectedRel.appliesToSourceSubtypes || []).map((s) => `:${s}`).join(", ") || "none"}) →{" "}
                      <code>:{selectedRel.targetLabel}</code> (
                      {(selectedRel.appliesToTargetSubtypes || []).map((s) => `:${s}`).join(", ") || "none"})
                    </>
                  )}{" "}
                  via multi-label inheritance.
                </div>
              ) : null}
              {selectedRel.properties.length > 0 && (
                <div style={{ marginTop: 6, fontFamily: "var(--font-mono)", fontSize: 10.5 }}>
                  {selectedRel.properties.map((p) => (
                    <div key={p.name} style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>{p.name}</span>
                      <span style={{ color: "var(--text-muted)" }}>{p.cypherType}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Label Hierarchy Supertypes Section */}
          {supertypes.length > 0 && (
            <>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--text-muted)" }}>
                Label Hierarchy ({supertypes.length} Supertypes)
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {supertypes.map((st) => {
                  const isSel = selection?.kind === "supertype" && selection.label === st.label;
                  return (
                    <button
                      key={st.label}
                      onClick={() => onSelect(isSel ? null : { kind: "supertype", label: st.label })}
                      style={{
                        padding: "4px 8px",
                        borderRadius: 999,
                        border: `1px solid ${isSel ? st.color : "var(--panel-border)"}`,
                        background: isSel ? "rgba(93, 216, 255, 0.14)" : "rgba(255, 255, 255, 0.03)",
                        fontFamily: "var(--font-mono)",
                        fontSize: 10.5,
                        fontWeight: 600,
                        color: st.color,
                        cursor: "pointer",
                      }}
                    >
                      :{st.label} ({st.childLabels.length})
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* Clickable Node Types List with extends badges */}
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--text-muted)", marginTop: 2 }}>
            {scope === "used" && usedNodeCount < totalNodeTypes
              ? `${usedNodeCount} of ${totalNodeTypes} Node Types · Used in demo`
              : `Node Types (${nodeTypes.length}) · ${scope === "used" ? "Used in demo" : "Full domain"}`}
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 5,
              maxHeight: 150,
              overflowY: "auto",
            }}
          >
            {nodeTypes.map((nt) => {
              const color = labelColorMap.get(nt.label) || industryColor;
              const isSelected = selection?.kind === "node" && selection.label === nt.label;
              const isUnused = !nt.usedInDemo;
              return (
                <button
                  key={nt.label}
                  onClick={() => onSelect(isSelected ? null : { kind: "node", label: nt.label })}
                  style={{
                    textAlign: "left",
                    padding: "6px 9px",
                    borderRadius: 9,
                    border: `1px solid ${isSelected ? color : "var(--panel-border)"}`,
                    background: isSelected ? "rgba(93, 216, 255, 0.1)" : "rgba(255, 255, 255, 0.025)",
                    opacity: isUnused && !isSelected ? 0.58 : 1,
                    cursor: "pointer",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700, fontSize: 11, color }}>
                        :{nt.label}
                      </span>
                      {isUnused && (
                        <span
                          style={{
                            fontSize: 8.5,
                            fontFamily: "var(--font-mono)",
                            textTransform: "uppercase",
                            letterSpacing: "0.04em",
                            padding: "1px 5px",
                            borderRadius: 999,
                            border: "1px solid var(--panel-border)",
                            color: "var(--text-muted)",
                            background: "rgba(255, 255, 255, 0.04)",
                          }}
                        >
                          unused
                        </span>
                      )}
                    </span>
                    <span style={{ fontSize: 9.5, color: "var(--text-muted)" }}>
                      {nt.parentLabels.length > 0
                        ? `extends ${nt.parentLabels.map((p) => `:${p}`).join(", ")}`
                        : `${nt.properties.length} props`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Clickable Directed Relationship Patterns List */}
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: "var(--text-muted)", marginTop: 2 }}>
            Relationship Types ({relTypes.length})
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              maxHeight: 120,
              overflowY: "auto",
            }}
          >
            {relTypes.map((rt) => {
              const key = makeRelKey(rt);
              const isSelected = selection?.kind === "rel" && selection.key === key;
              return (
                <button
                  key={key}
                  onClick={() => onSelect(isSelected ? null : { kind: "rel", key })}
                  style={{
                    textAlign: "left",
                    padding: "5px 9px",
                    borderRadius: 8,
                    border: `1px solid ${isSelected ? "var(--accent-gold)" : "var(--panel-border)"}`,
                    background: isSelected ? "rgba(255, 211, 107, 0.1)" : "rgba(255, 255, 255, 0.02)",
                    cursor: "pointer",
                    fontFamily: "var(--font-mono)",
                    fontSize: 10,
                    color: isSelected ? "var(--accent-gold)" : "var(--text-secondary)",
                  }}
                >
                  (:{rt.sourceLabel})-[:{rt.type}]-&gt;(:{rt.targetLabel})
                </button>
              );
            })}
          </div>
        </div>
      )}

      {subTab === "graph-type" && (
        <pre
          className="code-block"
          style={{ maxHeight: 360, overflowY: "auto", fontSize: 10.5 }}
        >
          {highlightCypherGraphType(cypherGraphType)}
        </pre>
      )}

      {subTab === "ontology" && (
        <pre
          className="code-block"
          style={{ maxHeight: 360, overflowY: "auto", fontSize: 10.5 }}
        >
          {highlightJson(ontologySpecJson)}
        </pre>
      )}
    </div>
  );
};
