import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildSchemaLabelColorMap } from "../lib/labelColors";
import { ONTOLOGY_EXAMPLES } from "../lib/ontologyExamples";
import {
  formatOntologyJson,
  parseOntologyInput,
  type OntologyInputFormat,
  type ParsedOntologyResult,
} from "../lib/ontologyParser";
import type { ViewDimension } from "../lib/projection3d";
import { downloadTextFile, type ExtractedGraphSchema } from "../lib/schemaArtifacts";
import {
  GraphModelStage,
  makeRelKey,
  type SchemaSelection,
} from "../stage/GraphModelStage";

interface OntologyViewerPageProps {
  theme: "nocturnal" | "boardroom";
  dimension: ViewDimension;
}

const DEBOUNCE_MS = 220;
const ACCENT_COLOR = "#5dd8ff";

export const OntologyViewerPage: React.FC<OntologyViewerPageProps> = ({
  theme,
  dimension,
}) => {
  const defaultExample = ONTOLOGY_EXAMPLES[0];
  const [selectedExampleId, setSelectedExampleId] = useState<string>(defaultExample.id);
  const [editorText, setEditorText] = useState<string>(defaultExample.content);
  const [debouncedText, setDebouncedText] = useState<string>(defaultExample.content);
  const [selection, setSelection] = useState<SchemaSelection>(null);
  const [copied, setCopied] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [schemaVersion, setSchemaVersion] = useState(0);

  // Resizable split-pane width percentage for the left editor pane
  const [leftPct, setLeftPct] = useState<number>(42);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const draggingSplitRef = useRef(false);

  // Debounce live parsing on edit/paste
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedText(editorText);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [editorText]);

  const parseResult: ParsedOntologyResult = useMemo(
    () => parseOntologyInput(debouncedText),
    [debouncedText]
  );

  // Keep last valid schema so transient syntax errors during typing never blank or crash the viewer
  const [lastValid, setLastValid] = useState<{
    schema: ExtractedGraphSchema;
    title: string;
    format: OntologyInputFormat;
  } | null>(() => {
    const initial = parseOntologyInput(defaultExample.content);
    return initial.ok
      ? { schema: initial.schema, title: initial.title, format: initial.format }
      : null;
  });

  useEffect(() => {
    if (parseResult.ok) {
      setLastValid({
        schema: parseResult.schema,
        title: parseResult.title,
        format: parseResult.format,
      });
    }
  }, [parseResult]);

  // Clear stale selection if the selected label/rel/supertype no longer exists in the active schema
  const activeSchema = parseResult.ok ? parseResult.schema : lastValid?.schema ?? null;
  const activeTitle = parseResult.ok ? parseResult.title : lastValid?.title ?? "Ontology Viewer";
  const detectedFormat: OntologyInputFormat | "unknown" = parseResult.ok
    ? parseResult.format
    : parseResult.format;

  useEffect(() => {
    if (!selection || !activeSchema) return;
    if (
      selection.kind === "node" &&
      !activeSchema.nodeTypes.some((n) => n.label === selection.label)
    ) {
      setSelection(null);
    } else if (
      selection.kind === "supertype" &&
      !activeSchema.supertypes.some((s) => s.label === selection.label)
    ) {
      setSelection(null);
    } else if (
      selection.kind === "rel" &&
      !activeSchema.relTypes.some((r) => makeRelKey(r) === selection.key)
    ) {
      setSelection(null);
    }
  }, [activeSchema, selection]);

  const labelColorMap = useMemo(
    () => (activeSchema ? buildSchemaLabelColorMap(activeSchema, ACCENT_COLOR) : new Map<string, string>()),
    [activeSchema]
  );

  const handleLoadExample = useCallback((exampleId: string) => {
    const ex = ONTOLOGY_EXAMPLES.find((e) => e.id === exampleId);
    if (!ex) return;
    setSelectedExampleId(ex.id);
    setEditorText(ex.content);
    setDebouncedText(ex.content);
    setSelection(null);
    setFormatError(null);
    setSchemaVersion((v) => v + 1);
  }, []);

  const handleFormatJson = useCallback(() => {
    const res = formatOntologyJson(editorText);
    if (res.ok) {
      setEditorText(res.formatted);
      setDebouncedText(res.formatted);
      setFormatError(null);
    } else {
      setFormatError(`Format JSON failed: ${res.error}`);
    }
  }, [editorText]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(editorText);
    } catch {
      // Clipboard API may be unavailable in insecure contexts
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }, [editorText]);

  const handleDownload = useCallback(() => {
    const isCypher = detectedFormat === "cypher";
    const slug = activeTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "ontology";
    downloadTextFile(
      isCypher ? `${slug}-graph-type.cypher` : `${slug}-ontology.json`,
      editorText,
      isCypher ? "text/plain;charset=utf-8" : "application/json;charset=utf-8"
    );
  }, [activeTitle, detectedFormat, editorText]);

  const handleEditorKeyDown: React.KeyboardEventHandler<HTMLTextAreaElement> = (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${editorText.slice(0, start)}  ${editorText.slice(end)}`;
      setEditorText(next);
      window.requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  // Drag-to-resize splitter handlers
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingSplitRef.current || !shellRef.current) return;
      const rect = shellRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setLeftPct(Math.max(26, Math.min(62, pct)));
    };
    const onMouseUp = () => {
      draggingSplitRef.current = false;
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  const selectedNode = useMemo(() => {
    if (!activeSchema || selection?.kind !== "node") return null;
    return activeSchema.nodeTypes.find((n) => n.label === selection.label) || null;
  }, [activeSchema, selection]);

  const selectedRel = useMemo(() => {
    if (!activeSchema || selection?.kind !== "rel") return null;
    return activeSchema.relTypes.find((r) => makeRelKey(r) === selection.key) || null;
  }, [activeSchema, selection]);

  const selectedSupertype = useMemo(() => {
    if (!activeSchema || selection?.kind !== "supertype") return null;
    return activeSchema.supertypes.find((s) => s.label === selection.label) || null;
  }, [activeSchema, selection]);

  const canFormatJson = editorText.trim().startsWith("{") || editorText.trim().startsWith("[");

  return (
    <div ref={shellRef} className="ontology-shell">
      {/* Left Editor Pane */}
      <section
        className="hud-panel ontology-editor-pane"
        style={{ width: `${leftPct}%` }}
        aria-label="Ontology editor"
      >
        <div className="ontology-pane-header">
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span
              style={{
                fontFamily: "var(--font-display)",
                fontWeight: 700,
                fontSize: 15,
                whiteSpace: "nowrap",
              }}
            >
              Ontology Viewer
            </span>
            <span className="ontology-format-badge">
              {detectedFormat === "json"
                ? "Ontology JSON"
                : detectedFormat === "cypher"
                  ? "Cypher Graph Type"
                  : "Unrecognized"}
            </span>
          </div>
          {activeSchema && (
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 10.5,
                color: "var(--text-secondary)",
                whiteSpace: "nowrap",
              }}
            >
              {activeSchema.supertypes.length} supers · {activeSchema.nodeTypes.length} nodes ·{" "}
              {activeSchema.relTypes.length} rels
            </span>
          )}
        </div>

        {/* Example Loader + Toolbar */}
        <div className="ontology-toolbar">
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              flex: "1 1 210px",
              minWidth: 0,
            }}
          >
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "var(--text-secondary)",
                whiteSpace: "nowrap",
              }}
            >
              Load example
            </span>
            <select
              aria-label="Load ontology example"
              value={selectedExampleId}
              onChange={(e) => handleLoadExample(e.target.value)}
              className="ontology-select"
            >
              {ONTOLOGY_EXAMPLES.map((ex) => (
                <option key={ex.id} value={ex.id} style={{ background: "#081024", color: "#eef4ff" }}>
                  {ex.label}
                </option>
              ))}
            </select>
          </label>

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <button
              className="icon-btn"
              style={{
                padding: "4px 10px",
                fontSize: 11,
                boxShadow: "none",
                opacity: canFormatJson ? 1 : 0.45,
                cursor: canFormatJson ? "pointer" : "not-allowed",
              }}
              disabled={!canFormatJson}
              onClick={handleFormatJson}
              title="Pretty-print Ontology JSON (2-space indent)"
            >
              Format JSON
            </button>
            <button
              className={`icon-btn ${copied ? "active" : ""}`}
              style={{ padding: "4px 10px", fontSize: 11, boxShadow: "none" }}
              onClick={handleCopy}
              title="Copy editor contents to clipboard"
            >
              {copied ? "Copied ✓" : "Copy"}
            </button>
            <button
              className="icon-btn"
              style={{ padding: "4px 10px", fontSize: 11, boxShadow: "none" }}
              onClick={handleDownload}
              title="Download ontology file (.json or .cypher)"
            >
              ↓ Download
            </button>
          </div>
        </div>

        {/* Code Textarea */}
        <div className="ontology-editor-wrap">
          <textarea
            aria-label="Ontology JSON or Cypher Graph Type input"
            className="ontology-textarea"
            value={editorText}
            onChange={(e) => {
              setEditorText(e.target.value);
              if (formatError) setFormatError(null);
            }}
            onKeyDown={handleEditorKeyDown}
            spellCheck={false}
            placeholder="Paste Neo4j Ontology Graph Spec JSON or Cypher 25 Graph Type DDL (CREATE GRAPH TYPE ... { ... })..."
          />
        </div>

        {/* Inline Validation / Parse Status */}
        <div
          className={`ontology-status ${parseResult.ok && !formatError ? "valid" : "error"}`}
          role="status"
          aria-live="polite"
        >
          {formatError ? (
            <div>
              <strong>Format error:</strong> {formatError}
            </div>
          ) : parseResult.ok ? (
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span>
                  <strong>✓ Parsed {parseResult.format === "json" ? "Ontology JSON" : "Cypher Graph Type"}</strong>
                  {" — "}
                  {parseResult.title}
                </span>
                <span style={{ opacity: 0.8, fontSize: 10 }}>Live · {DEBOUNCE_MS}ms</span>
              </div>
              {parseResult.warnings.length > 0 && (
                <div style={{ marginTop: 4, fontSize: 10.5, color: "var(--accent-gold)" }}>
                  {parseResult.warnings.slice(0, 3).map((w, idx) => (
                    <div key={idx}>⚠ {w}</div>
                  ))}
                  {parseResult.warnings.length > 3 && (
                    <div>+{parseResult.warnings.length - 3} more warnings</div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              <div>
                <strong>Parse error</strong>
                {parseResult.line ? ` (line ${parseResult.line}${parseResult.column ? `, col ${parseResult.column}` : ""})` : ""}
                {": "}
                {parseResult.error}
              </div>
              {lastValid && (
                <div style={{ marginTop: 3, fontSize: 10.5, opacity: 0.85 }}>
                  Showing last valid graph ({lastValid.title}). Fix the input above to update live.
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Draggable Split Divider */}
      <div
        className="ontology-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize editor and graph panes"
        onMouseDown={() => {
          draggingSplitRef.current = true;
        }}
        title="Drag to resize panes"
      />

      {/* Right Live Graph Model Visualization Pane */}
      <section
        className="hud-panel ontology-canvas-pane"
        aria-label="Live ontology graph visualization"
      >
        {activeSchema ? (
          <>
            <GraphModelStage
              embedded
              schema={activeSchema}
              schemaKey={`${selectedExampleId}-${schemaVersion}`}
              title={activeTitle}
              theme={theme}
              dimension={dimension}
              scope="full"
              industryColor={ACCENT_COLOR}
              selection={selection}
              onSelect={setSelection}
            />

            {/* Floating Selection Detail Card (Node / Relationship / Supertype) */}
            {(selectedSupertype || selectedNode || selectedRel) && (
              <div className="hud-panel ontology-selection-card">
                {selectedSupertype && (
                  <div>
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
                        <span style={{ fontSize: 10, opacity: 0.78 }}>(abstract)</span>
                      </span>
                      <button
                        className="icon-btn"
                        style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                        onClick={() => setSelection(null)}
                      >
                        Clear
                      </button>
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 4, lineHeight: 1.4 }}>
                      {selectedSupertype.description}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginTop: 6 }}>
                      Subtypes: {selectedSupertype.childLabels.map((c) => `:${c}`).join(", ")}
                    </div>
                    {selectedSupertype.sharedProperties.length > 0 && (
                      <div style={{ marginTop: 6, fontFamily: "var(--font-mono)", fontSize: 10.5 }}>
                        {selectedSupertype.sharedProperties.map((p) => (
                          <div key={p.name} style={{ display: "flex", justifyContent: "space-between" }}>
                            <span>{p.name}</span>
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

                {selectedNode && (
                  <div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontWeight: 700,
                          fontSize: 12.5,
                          color: labelColorMap.get(selectedNode.label) || ACCENT_COLOR,
                        }}
                      >
                        (:{selectedNode.label})
                      </span>
                      <button
                        className="icon-btn"
                        style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                        onClick={() => setSelection(null)}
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
                          const st = activeSchema.supertypes.find((s) => s.label === pl);
                          return (
                            <button
                              key={pl}
                              onClick={() => setSelection({ kind: "supertype", label: pl })}
                              style={{
                                fontFamily: "var(--font-mono)",
                                fontSize: 10,
                                fontWeight: 600,
                                padding: "1px 6px",
                                borderRadius: 999,
                                border: `1px solid ${st?.color || ACCENT_COLOR}`,
                                color: st?.color || ACCENT_COLOR,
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
                    <div
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        color: "var(--text-muted)",
                        marginTop: 7,
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                      }}
                    >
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
                      {selectedNode.properties.length === 0 ? (
                        <span style={{ color: "var(--text-muted)" }}>None declared</span>
                      ) : (
                        selectedNode.properties.map((p) => (
                          <div key={p.name} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                            <span>{p.name}</span>
                            <span style={{ color: "var(--text-muted)" }}>
                              {p.cypherType}
                              {p.required ? " NOT NULL" : ""}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                    {selectedNode.inheritedProperties.length > 0 && (
                      <>
                        <div
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            color: "var(--text-muted)",
                            marginTop: 8,
                            textTransform: "uppercase",
                            letterSpacing: "0.06em",
                          }}
                        >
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
                            <div
                              key={`${ip.fromLabel}-${ip.name}`}
                              style={{ display: "flex", justifyContent: "space-between", gap: 6 }}
                            >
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

                {selectedRel && (
                  <div>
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
                        onClick={() => setSelection(null)}
                      >
                        Clear
                      </button>
                    </div>
                    {selectedRel.declaredOnSupertype && selectedRel.appliesToSubtypes?.length ? (
                      <div
                        style={{
                          marginTop: 6,
                          padding: "5px 7px",
                          borderRadius: 7,
                          background: "rgba(255, 211, 107, 0.1)",
                          border: "1px solid rgba(255, 211, 107, 0.28)",
                          fontSize: 10,
                          lineHeight: 1.4,
                        }}
                      >
                        Declared on <code>:{selectedRel.sourceLabel}</code> supertype — applies to{" "}
                        {selectedRel.appliesToSubtypes.map((s) => `:${s}`).join(", ")}.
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
              </div>
            )}
          </>
        ) : (
          <div className="ontology-empty-state">
            <div style={{ fontFamily: "var(--font-display)", fontSize: 16, fontWeight: 700 }}>
              No Valid Ontology to Render
            </div>
            <div style={{ fontSize: 12.5, color: "var(--text-secondary)", maxWidth: 380, lineHeight: 1.5 }}>
              Paste Neo4j Ontology Graph Spec JSON or Cypher 25 Graph Type DDL in the editor on the
              left, or choose a preloaded example.
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
