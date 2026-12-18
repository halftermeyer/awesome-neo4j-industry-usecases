import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildSchemaLabelColorMap } from "../lib/labelColors";
import {
  addNodeProperty,
  addNodeType,
  addRelProperty,
  addRelationship,
  addSupertype,
  addSupertypeProperty,
  createEditorHistory,
  deleteNodeProperty,
  deleteNodeType,
  deleteRelProperty,
  deleteRelationship,
  deleteSupertype,
  deleteSupertypeProperty,
  isOntologySchemaEmpty,
  makeEditorRelKey,
  nestSupertype,
  pushEditorHistory,
  redoEditorHistory,
  renameNodeType,
  renameRelationship,
  renameSupertype,
  setNodeSupertype,
  toggleNodeSupertype,
  toggleSupertypeParent,
  undoEditorHistory,
  updateNodeProperty,
  updateRelProperty,
  updateRelationship,
  updateSupertypeDescription,
  updateSupertypeProperty,
  type EditorHistory,
} from "../lib/ontologyEditorModel";
import { BLANK_ONTOLOGY_EXAMPLE_ID, ONTOLOGY_EXAMPLES } from "../lib/ontologyExamples";
import {
  formatOntologyJson,
  parseOntologyInput,
  type OntologyInputFormat,
  type ParsedOntologyResult,
} from "../lib/ontologyParser";
import { buildOntologyViewerHash } from "../lib/ontologyUrl";
import type { ViewDimension } from "../lib/projection3d";
import {
  downloadTextFile,
  generateCypherGraphTypeFromSchema,
  generateOntologyGraphSpecFromSchema,
  type ExtractedGraphSchema,
  type RelCardinality,
} from "../lib/schemaArtifacts";
import {
  GraphModelStage,
  makeRelKey,
  type SchemaSelection,
} from "../stage/GraphModelStage";
import { OntologyInspectorPanel } from "./OntologyInspectorPanel";

interface OntologyViewerPageProps {
  theme: "nocturnal" | "boardroom";
  dimension: ViewDimension;
  requestedExampleId?: string;
}

interface EditorSnapshot {
  schema: ExtractedGraphSchema;
  title: string;
  description?: string;
}

const DEBOUNCE_MS = 240;
const ACCENT_COLOR = "#5dd8ff";

function parseInitialExample(exampleId: string): {
  snapshot: EditorSnapshot;
  format: OntologyInputFormat;
  jsonText: string;
  cypherText: string;
} {
  const ex = ONTOLOGY_EXAMPLES.find((e) => e.id === exampleId) || ONTOLOGY_EXAMPLES[0];
  const parsed = parseOntologyInput(ex.content);
  if (parsed.ok) {
    const snapshot: EditorSnapshot = {
      schema: parsed.schema,
      title: parsed.title,
      description: parsed.description,
    };
    const jsonText =
      ex.format === "json"
        ? ex.content
        : generateOntologyGraphSpecFromSchema(snapshot.schema, {
            title: snapshot.title,
            description: snapshot.description,
          });
    const cypherText =
      ex.format === "cypher"
        ? ex.content
        : generateCypherGraphTypeFromSchema(snapshot.schema, {
            title: snapshot.title,
          });
    return { snapshot, format: ex.format, jsonText, cypherText };
  }
  const fallback: ExtractedGraphSchema = {
    nodeTypes: [],
    relTypes: [],
    supertypes: [],
    summaryText: "",
    totalNodeTypes: 0,
    totalRelTypes: 0,
    totalSupertypes: 0,
    usedNodeCount: 0,
    scope: "full",
  };
  return {
    snapshot: { schema: fallback, title: "Custom Ontology" },
    format: "json",
    jsonText: "{}",
    cypherText: "",
  };
}

function generateBothFormats(snapshot: EditorSnapshot): {
  jsonText: string;
  cypherText: string;
} {
  return {
    jsonText: generateOntologyGraphSpecFromSchema(snapshot.schema, {
      title: snapshot.title,
      description: snapshot.description,
    }),
    cypherText: generateCypherGraphTypeFromSchema(snapshot.schema, {
      title: snapshot.title,
    }),
  };
}

export const OntologyViewerPage: React.FC<OntologyViewerPageProps> = ({
  theme,
  dimension,
  requestedExampleId,
}) => {
  const defaultExample = ONTOLOGY_EXAMPLES[0];
  const initialExampleId =
    requestedExampleId && ONTOLOGY_EXAMPLES.some((e) => e.id === requestedExampleId)
      ? requestedExampleId
      : defaultExample.id;
  const initialData = useMemo(() => parseInitialExample(initialExampleId), [initialExampleId]);

  const [selectedExampleId, setSelectedExampleId] = useState<string>(initialExampleId);
  const selectedExampleIdRef = useRef<string>(initialExampleId);
  selectedExampleIdRef.current = selectedExampleId;
  const [history, setHistory] = useState<EditorHistory<EditorSnapshot>>(() =>
    createEditorHistory(initialData.snapshot)
  );
  const [activeTab, setActiveTab] = useState<OntologyInputFormat>(initialData.format);
  const [jsonText, setJsonText] = useState<string>(initialData.jsonText);
  const [cypherText, setCypherText] = useState<string>(initialData.cypherText);

  const [selection, setSelection] = useState<SchemaSelection>(null);
  const [collapsedSupertypes, setCollapsedSupertypes] = useState<Set<string>>(() => new Set());
  const [pendingDelete, setPendingDelete] = useState<NonNullable<SchemaSelection> | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<"json" | "cypher" | null>(null);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [parseStatus, setParseStatus] = useState<ParsedOntologyResult>(() =>
    parseOntologyInput(defaultExample.content)
  );
  const [schemaVersion, setSchemaVersion] = useState(0);

  // Resizable split-pane width percentage for the left code pane
  const [leftPct, setLeftPct] = useState<number>(33);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const draggingSplitRef = useRef(false);
  const textEditTimerRef = useRef<number | null>(null);

  const activeSnapshot = history.present;
  const activeSchema = activeSnapshot.schema;
  const activeTitle = activeSnapshot.title;
  const editorText = activeTab === "json" ? jsonText : cypherText;

  // Commit a visual / side-panel mutation to the single source of truth & regenerate both text formats
  const commitVisualChange = useCallback(
    (updater: (current: EditorSnapshot) => EditorSnapshot) => {
      if (textEditTimerRef.current) {
        window.clearTimeout(textEditTimerRef.current);
        textEditTimerRef.current = null;
      }
      setHistory((prev) => {
        const nextSnap = updater(prev.present);
        const { jsonText: nextJson, cypherText: nextCypher } = generateBothFormats(nextSnap);
        setJsonText(nextJson);
        setCypherText(nextCypher);
        setFormatError(null);
        setParseStatus({
          ok: true,
          format: activeTab,
          schema: nextSnap.schema,
          title: nextSnap.title,
          description: nextSnap.description,
          warnings: [],
        });
        return pushEditorHistory(prev, nextSnap);
      });
    },
    [activeTab]
  );

  // Undo & Redo
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const next = undoEditorHistory(prev);
      const { jsonText: nextJson, cypherText: nextCypher } = generateBothFormats(next.present);
      setJsonText(nextJson);
      setCypherText(nextCypher);
      setFormatError(null);
      setParseStatus({
        ok: true,
        format: activeTab,
        schema: next.present.schema,
        title: next.present.title,
        description: next.present.description,
        warnings: [],
      });
      return next;
    });
  }, [activeTab]);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = redoEditorHistory(prev);
      const { jsonText: nextJson, cypherText: nextCypher } = generateBothFormats(next.present);
      setJsonText(nextJson);
      setCypherText(nextCypher);
      setFormatError(null);
      setParseStatus({
        ok: true,
        format: activeTab,
        schema: next.present.schema,
        title: next.present.title,
        description: next.present.description,
        warnings: [],
      });
      return next;
    });
  }, [activeTab]);

  // Handle text edits in either JSON or Cypher tab (two-way sync -> updates internal model & other tab)
  const handleEditorTextChange = useCallback(
    (nextRaw: string) => {
      if (activeTab === "json") setJsonText(nextRaw);
      else setCypherText(nextRaw);
      if (formatError) setFormatError(null);

      if (textEditTimerRef.current) {
        window.clearTimeout(textEditTimerRef.current);
      }

      const sourceTab = activeTab;
      textEditTimerRef.current = window.setTimeout(() => {
        const res = parseOntologyInput(nextRaw);
        setParseStatus(res);
        if (!res.ok) return;

        const nextSnap: EditorSnapshot = {
          schema: res.schema,
          title: res.title,
          description: res.description,
        };
        setHistory((prev) => pushEditorHistory(prev, nextSnap));

        // Sync the other format tab from the updated single source of truth
        if (res.format === "json") {
          setCypherText(
            generateCypherGraphTypeFromSchema(nextSnap.schema, { title: nextSnap.title })
          );
          if (sourceTab !== "json") {
            setJsonText(nextRaw);
            setActiveTab("json");
          }
        } else {
          setJsonText(
            generateOntologyGraphSpecFromSchema(nextSnap.schema, {
              title: nextSnap.title,
              description: nextSnap.description,
            })
          );
          if (sourceTab !== "cypher") {
            setCypherText(nextRaw);
            setActiveTab("cypher");
          }
        }
      }, DEBOUNCE_MS);
    },
    [activeTab, formatError]
  );

  useEffect(() => {
    return () => {
      if (textEditTimerRef.current) window.clearTimeout(textEditTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts: Cmd/Ctrl+Z (Undo), Cmd/Ctrl+Shift+Z or Ctrl+Y (Redo), Delete/Backspace (delete selected)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (inField) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection && !pendingDelete) {
        e.preventDefault();
        setPendingDelete(selection);
      } else if (e.key === "Escape" && pendingDelete) {
        e.preventDefault();
        setPendingDelete(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo, selection, pendingDelete]);

  // Clear stale selection if the selected label/rel/supertype no longer exists
  useEffect(() => {
    if (!selection) return;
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
    () => buildSchemaLabelColorMap(activeSchema, ACCENT_COLOR),
    [activeSchema]
  );

  const handleToggleCollapseSupertype = useCallback((superLabel: string) => {
    setCollapsedSupertypes((prev) => {
      const next = new Set(prev);
      if (next.has(superLabel)) next.delete(superLabel);
      else next.add(superLabel);
      return next;
    });
  }, []);

  // Clear stale collapsed supertypes if a supertype is deleted or renamed
  useEffect(() => {
    const validSupers = new Set(activeSchema.supertypes.map((s) => s.label));
    setCollapsedSupertypes((prev) => {
      let changed = false;
      for (const lbl of prev) {
        if (!validSupers.has(lbl)) {
          changed = true;
          break;
        }
      }
      if (!changed) return prev;
      return new Set(Array.from(prev).filter((lbl) => validSupers.has(lbl)));
    });
  }, [activeSchema]);

  const loadExampleById = useCallback(
    (exampleId: string, pushToHistory = false, syncUrl = true) => {
      if (textEditTimerRef.current) {
        window.clearTimeout(textEditTimerRef.current);
        textEditTimerRef.current = null;
      }
      const data = parseInitialExample(exampleId);
      setSelectedExampleId(exampleId);
      setActiveTab(data.format);
      setJsonText(data.jsonText);
      setCypherText(data.cypherText);
      setSelection(null);
      setCollapsedSupertypes(new Set());
      setPendingDelete(null);
      setFormatError(null);
      setParseStatus({
        ok: true,
        format: data.format,
        schema: data.snapshot.schema,
        title: data.snapshot.title,
        description: data.snapshot.description,
        warnings: [],
      });
      setSchemaVersion((v) => v + 1);
      setHistory((prev) =>
        pushToHistory ? pushEditorHistory(prev, data.snapshot) : createEditorHistory(data.snapshot)
      );
      if (syncUrl && typeof window !== "undefined") {
        const nextHash = buildOntologyViewerHash(exampleId);
        if (window.location.hash !== nextHash) {
          window.history.replaceState(null, "", nextHash);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!requestedExampleId) return;
    if (requestedExampleId === selectedExampleIdRef.current) return;
    if (!ONTOLOGY_EXAMPLES.some((e) => e.id === requestedExampleId)) return;
    loadExampleById(requestedExampleId, false, false);
  }, [requestedExampleId, loadExampleById]);

  const handleResetToExample = useCallback(() => {
    loadExampleById(selectedExampleId, true);
  }, [loadExampleById, selectedExampleId]);

  const handleNewBlankOntology = useCallback(() => {
    loadExampleById(BLANK_ONTOLOGY_EXAMPLE_ID, true);
  }, [loadExampleById]);

  const handleFormatJson = useCallback(() => {
    const res = formatOntologyJson(jsonText);
    if (res.ok) {
      setJsonText(res.formatted);
      setFormatError(null);
    } else {
      setFormatError(`Format JSON failed: ${res.error}`);
    }
  }, [jsonText]);

  const handleCopy = useCallback(
    async (format: OntologyInputFormat) => {
      const content = format === "json" ? jsonText : cypherText;
      try {
        await navigator.clipboard.writeText(content);
      } catch {
        // Clipboard API may be unavailable in insecure contexts
      }
      setCopiedTarget(format);
      window.setTimeout(() => setCopiedTarget((cur) => (cur === format ? null : cur)), 1500);
    },
    [jsonText, cypherText]
  );

  const handleDownload = useCallback(
    (format: OntologyInputFormat) => {
      const content = format === "json" ? jsonText : cypherText;
      const slug =
        activeTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "ontology";
      downloadTextFile(
        format === "cypher" ? `${slug}-graph-type.cypher` : `${slug}-ontology.json`,
        content,
        format === "cypher" ? "text/plain;charset=utf-8" : "application/json;charset=utf-8"
      );
    },
    [activeTitle, jsonText, cypherText]
  );

  const handleEditorKeyDown: React.KeyboardEventHandler<HTMLTextAreaElement> = (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${editorText.slice(0, start)}  ${editorText.slice(end)}`;
      handleEditorTextChange(next);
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
      setLeftPct(Math.max(22, Math.min(50, pct)));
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

  // Visual editor action handlers
  const handleAddNode = useCallback((): string => {
    let createdLabel = "";
    commitVisualChange((cur) => {
      const res = addNodeType(cur.schema, undefined, [], cur.title);
      createdLabel = res.createdLabel;
      return { ...cur, schema: res.schema };
    });
    if (createdLabel) setSelection({ kind: "node", label: createdLabel });
    return createdLabel;
  }, [commitVisualChange]);

  const handleAddSupertype = useCallback((): string => {
    let createdLabel = "";
    commitVisualChange((cur) => {
      const res = addSupertype(cur.schema, undefined, [], cur.title);
      createdLabel = res.createdLabel;
      return { ...cur, schema: res.schema };
    });
    if (createdLabel) setSelection({ kind: "supertype", label: createdLabel });
    return createdLabel;
  }, [commitVisualChange]);

  const handleConnectNodes = useCallback(
    (sourceLabel: string, targetLabel: string) => {
      const preview = addRelationship(
        activeSchema,
        sourceLabel,
        targetLabel,
        "RELATES_TO",
        undefined,
        activeTitle
      );
      let createdKey = preview.createdKey;
      commitVisualChange((cur) => {
        const res = addRelationship(cur.schema, sourceLabel, targetLabel, "RELATES_TO", undefined, cur.title);
        createdKey = res.createdKey;
        return { ...cur, schema: res.schema };
      });
      if (createdKey) setSelection({ kind: "rel", key: createdKey });
    },
    [activeSchema, activeTitle, commitVisualChange]
  );

  const handleSetSupertype = useCallback(
    (childLabel: string, targetLabel: string) => {
      commitVisualChange((cur) => ({
        ...cur,
        schema: setNodeSupertype(cur.schema, childLabel, targetLabel, cur.title),
      }));
      setSelection({ kind: "node", label: childLabel });
    },
    [commitVisualChange]
  );

  const handleNestSupertype = useCallback(
    (childSuper: string, parentSuper: string) => {
      commitVisualChange((cur) => ({
        ...cur,
        schema: nestSupertype(cur.schema, childSuper, parentSuper, cur.title),
      }));
      setSelection({ kind: "supertype", label: childSuper });
    },
    [commitVisualChange]
  );

  const handleToggleNodeSupertype = useCallback(
    (childLabel: string, superLabel: string, enabled: boolean) => {
      commitVisualChange((cur) => ({
        ...cur,
        schema: toggleNodeSupertype(cur.schema, childLabel, superLabel, enabled, cur.title),
      }));
    },
    [commitVisualChange]
  );

  const handleToggleSupertypeParent = useCallback(
    (childSuper: string, parentSuper: string, enabled: boolean) => {
      commitVisualChange((cur) => ({
        ...cur,
        schema: toggleSupertypeParent(cur.schema, childSuper, parentSuper, enabled, cur.title),
      }));
    },
    [commitVisualChange]
  );

  const handleRenameNode = useCallback(
    (oldLabel: string, newExpr: string): { ok: boolean; error?: string } => {
      const check = renameNodeType(activeSchema, oldLabel, newExpr, activeTitle);
      if (!check.ok) return check;
      commitVisualChange((cur) => {
        const res = renameNodeType(cur.schema, oldLabel, newExpr, cur.title);
        return res.ok ? { ...cur, schema: res.schema } : cur;
      });
      setSelection({ kind: "node", label: check.newLabel });
      return { ok: true };
    },
    [activeSchema, activeTitle, commitVisualChange]
  );

  const handleRenameSupertype = useCallback(
    (oldLabel: string, newLabel: string): { ok: boolean; error?: string } => {
      const check = renameSupertype(activeSchema, oldLabel, newLabel, activeTitle);
      if (!check.ok) return check;
      commitVisualChange((cur) => {
        const res = renameSupertype(cur.schema, oldLabel, newLabel, cur.title);
        return res.ok ? { ...cur, schema: res.schema } : cur;
      });
      setSelection({ kind: "supertype", label: check.newLabel });
      return { ok: true };
    },
    [activeSchema, activeTitle, commitVisualChange]
  );

  const handleRenameRel = useCallback(
    (relKey: string, newType: string): { ok: boolean; error?: string } => {
      const check = renameRelationship(activeSchema, relKey, newType, activeTitle);
      if (!check.ok) return check;
      commitVisualChange((cur) => {
        const res = renameRelationship(cur.schema, relKey, newType, cur.title);
        return res.ok ? { ...cur, schema: res.schema } : cur;
      });
      setSelection({ kind: "rel", key: check.newKey });
      return { ok: true };
    },
    [activeSchema, activeTitle, commitVisualChange]
  );

  const handleConfirmDelete = useCallback(() => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    commitVisualChange((cur) => {
      if (target.kind === "node") {
        return { ...cur, schema: deleteNodeType(cur.schema, target.label, cur.title) };
      }
      if (target.kind === "supertype") {
        return { ...cur, schema: deleteSupertype(cur.schema, target.label, cur.title) };
      }
      return { ...cur, schema: deleteRelationship(cur.schema, target.key, cur.title) };
    });
    setPendingDelete(null);
    setSelection(null);
  }, [pendingDelete, commitVisualChange]);

  const deleteSummary = useMemo(() => {
    if (!pendingDelete) return null;
    if (pendingDelete.kind === "node") {
      const attachedRels = activeSchema.relTypes.filter(
        (r) => r.sourceLabel === pendingDelete.label || r.targetLabel === pendingDelete.label
      ).length;
      return {
        heading: `Delete node type :${pendingDelete.label}?`,
        detail:
          attachedRels > 0
            ? `This will also remove ${attachedRels} connected relationship${attachedRels > 1 ? "s" : ""}. You can undo this action.`
            : "You can undo this action with Undo (⌘Z).",
      };
    }
    if (pendingDelete.kind === "supertype") {
      const st = activeSchema.supertypes.find((s) => s.label === pendingDelete.label);
      const childCount = st?.childLabels.length || 0;
      return {
        heading: `Delete supertype :${pendingDelete.label}?`,
        detail:
          childCount > 0
            ? `This detaches ${childCount} subtype${childCount > 1 ? "s" : ""} and removes any relationships declared on :${pendingDelete.label}.`
            : "You can undo this action with Undo (⌘Z).",
      };
    }
    const rel = activeSchema.relTypes.find((r) => makeEditorRelKey(r) === pendingDelete.key);
    return {
      heading: rel
        ? `Delete (:${rel.sourceLabel})-[:${rel.type}]->(:${rel.targetLabel})?`
        : "Delete relationship?",
      detail: "You can undo this action with Undo (⌘Z).",
    };
  }, [pendingDelete, activeSchema]);

  return (
    <div ref={shellRef} className="ontology-shell">
      {/* Left Code & Two-Way Sync Pane */}
      <section
        className="hud-panel ontology-editor-pane"
        style={{ width: `${leftPct}%` }}
        aria-label="Ontology code editor"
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
              Ontology Editor
            </span>
            <span
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: 10.5,
                color: "var(--text-secondary)",
                whiteSpace: "nowrap",
              }}
            >
              {activeSchema.supertypes.length}s · {activeSchema.nodeTypes.length}n ·{" "}
              {activeSchema.relTypes.length}r
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <button
              className="icon-btn"
              style={{
                padding: "3px 8px",
                fontSize: 10.5,
                boxShadow: "none",
                opacity: canUndo ? 1 : 0.4,
                cursor: canUndo ? "pointer" : "not-allowed",
              }}
              disabled={!canUndo}
              onClick={handleUndo}
              title="Undo (⌘Z / Ctrl+Z)"
            >
              ↶ Undo
            </button>
            <button
              className="icon-btn"
              style={{
                padding: "3px 8px",
                fontSize: 10.5,
                boxShadow: "none",
                opacity: canRedo ? 1 : 0.4,
                cursor: canRedo ? "pointer" : "not-allowed",
              }}
              disabled={!canRedo}
              onClick={handleRedo}
              title="Redo (⌘⇧Z / Ctrl+Y)"
            >
              ↷ Redo
            </button>
          </div>
        </div>

        {/* Example Loader + Reset */}
        <div className="ontology-toolbar">
          <select
            aria-label="Load ontology example"
            value={selectedExampleId}
            onChange={(e) => loadExampleById(e.target.value, false)}
            className="ontology-select"
          >
            {ONTOLOGY_EXAMPLES.map((ex) => (
              <option key={ex.id} value={ex.id} style={{ background: "#081024", color: "#eef4ff" }}>
                {ex.label}
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            style={{ padding: "4px 9px", fontSize: 10.5, boxShadow: "none", whiteSpace: "nowrap" }}
            onClick={handleNewBlankOntology}
            title="Start a new blank ontology (undoable with Undo)"
          >
            New Blank
          </button>
          <button
            className="icon-btn"
            style={{ padding: "4px 9px", fontSize: 10.5, boxShadow: "none", whiteSpace: "nowrap" }}
            onClick={handleResetToExample}
            title="Reset schema back to the selected preloaded example"
          >
            Reset to Example
          </button>
        </div>

        {/* Format Tabs (Two-Way Synced) + Copy/Download for JSON & DDL */}
        <div className="ontology-toolbar">
          <div className="segmented" role="tablist" aria-label="Schema text format" style={{ padding: 2 }}>
            <button
              role="tab"
              aria-selected={activeTab === "json"}
              className={activeTab === "json" ? "active" : ""}
              style={{ padding: "3px 9px", fontSize: 10.5 }}
              onClick={() => setActiveTab("json")}
            >
              Ontology JSON
            </button>
            <button
              role="tab"
              aria-selected={activeTab === "cypher"}
              className={activeTab === "cypher" ? "active" : ""}
              style={{ padding: "3px 9px", fontSize: 10.5 }}
              onClick={() => setActiveTab("cypher")}
            >
              Cypher 25 DDL
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            {activeTab === "json" && (
              <button
                className="icon-btn"
                style={{ padding: "3px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={handleFormatJson}
                title="Pretty-print Ontology JSON (2-space indent)"
              >
                Format
              </button>
            )}
            <button
              className={`icon-btn ${copiedTarget === "json" ? "active" : ""}`}
              style={{ padding: "3px 7px", fontSize: 10, boxShadow: "none" }}
              onClick={() => handleCopy("json")}
              title="Copy Ontology JSON"
            >
              {copiedTarget === "json" ? "JSON ✓" : "Copy JSON"}
            </button>
            <button
              className={`icon-btn ${copiedTarget === "cypher" ? "active" : ""}`}
              style={{ padding: "3px 7px", fontSize: 10, boxShadow: "none" }}
              onClick={() => handleCopy("cypher")}
              title="Copy Cypher 25 Graph Type DDL"
            >
              {copiedTarget === "cypher" ? "DDL ✓" : "Copy DDL"}
            </button>
            <button
              className="icon-btn"
              style={{ padding: "3px 7px", fontSize: 10, boxShadow: "none" }}
              onClick={() => handleDownload("json")}
              title="Download .json file"
            >
              ↓ JSON
            </button>
            <button
              className="icon-btn"
              style={{ padding: "3px 7px", fontSize: 10, boxShadow: "none" }}
              onClick={() => handleDownload("cypher")}
              title="Download .cypher DDL file"
            >
              ↓ DDL
            </button>
          </div>
        </div>

        {/* Code Textarea */}
        <div className="ontology-editor-wrap">
          <textarea
            aria-label={
              activeTab === "json" ? "Ontology JSON editor" : "Cypher 25 Graph Type DDL editor"
            }
            className="ontology-textarea"
            value={editorText}
            onChange={(e) => handleEditorTextChange(e.target.value)}
            onKeyDown={handleEditorKeyDown}
            spellCheck={false}
            placeholder="Paste or edit Neo4j Ontology Graph Spec JSON or Cypher 25 Graph Type DDL..."
          />
        </div>

        {/* Inline Validation / Sync Status */}
        <div
          className={`ontology-status ${parseStatus.ok && !formatError ? "valid" : "error"}`}
          role="status"
          aria-live="polite"
        >
          {formatError ? (
            <div>
              <strong>Format error:</strong> {formatError}
            </div>
          ) : parseStatus.ok ? (
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span>
                  <strong>✓ Two-way synced</strong> — {activeTitle}
                </span>
                <span style={{ opacity: 0.8, fontSize: 10 }}>
                  JSON ↔ Canvas ↔ DDL
                </span>
              </div>
              {parseStatus.warnings.length > 0 && (
                <div style={{ marginTop: 4, fontSize: 10.5, color: "var(--accent-gold)" }}>
                  {parseStatus.warnings.slice(0, 2).map((w, idx) => (
                    <div key={idx}>⚠ {w}</div>
                  ))}
                  {parseStatus.warnings.length > 2 && (
                    <div>+{parseStatus.warnings.length - 2} more warnings</div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              <div>
                <strong>Parse error</strong>
                {parseStatus.line
                  ? ` (line ${parseStatus.line}${parseStatus.column ? `, col ${parseStatus.column}` : ""})`
                  : ""}
                {": "}
                {parseStatus.error}
              </div>
              <div style={{ marginTop: 3, fontSize: 10.5, opacity: 0.85 }}>
                Canvas shows last valid schema ({activeTitle}). Fix syntax to sync.
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Draggable Split Divider */}
      <div
        className="ontology-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize editor and canvas panes"
        onMouseDown={() => {
          draggingSplitRef.current = true;
        }}
        title="Drag to resize panes"
      />

      {/* Center Interactive Graph Model Canvas */}
      <section
        className="hud-panel ontology-canvas-pane"
        aria-label="Interactive ontology graph canvas"
      >
        <GraphModelStage
          embedded
          editable
          schema={activeSchema}
          schemaKey={`${selectedExampleId}-${schemaVersion}`}
          title={activeTitle}
          theme={theme}
          dimension={dimension}
          scope="full"
          industryColor={ACCENT_COLOR}
          selection={selection}
          onSelect={setSelection}
          onAddNode={handleAddNode}
          onAddSupertype={handleAddSupertype}
          onConnectNodes={handleConnectNodes}
          onSetSupertype={handleSetSupertype}
          onNestSupertype={handleNestSupertype}
          onRenameNode={handleRenameNode}
          onRenameSupertype={handleRenameSupertype}
          onRenameRel={handleRenameRel}
          onRequestDelete={setPendingDelete}
          collapsedSupertypes={collapsedSupertypes}
          onToggleCollapseSupertype={handleToggleCollapseSupertype}
        />

        {/* Empty-Canvas Starting State */}
        {isOntologySchemaEmpty(activeSchema) && (
          <div className="ontology-canvas-empty-overlay" aria-label="Empty ontology getting started">
            <div className="hud-panel ontology-canvas-empty-card">
              <div className="ontology-canvas-empty-title">Start a blank ontology</div>
              <ul className="ontology-canvas-empty-steps">
                <li>
                  <strong>Add a node type</strong> — double-click the canvas or click{" "}
                  <span className="kbd">+ Node</span>
                </li>
                <li>
                  <strong>Add a supertype</strong> — click <span className="kbd">+ Supertype</span>
                </li>
                <li>
                  <strong>Connect two types</strong> — switch to{" "}
                  <span className="kbd">Connect</span> or <span className="kbd">Shift+Drag</span>
                </li>
              </ul>
              <div className="ontology-canvas-empty-actions">
                <button
                  className="icon-btn active"
                  style={{ padding: "5px 11px", fontSize: 11, boxShadow: "none" }}
                  onClick={() => handleAddNode()}
                >
                  + Node
                </button>
                <button
                  className="icon-btn"
                  style={{ padding: "5px 11px", fontSize: 11, boxShadow: "none" }}
                  onClick={() => handleAddSupertype()}
                >
                  + Supertype
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Confirmation Dialog */}
        {pendingDelete && deleteSummary && (
          <div className="ontology-confirm-backdrop" role="dialog" aria-modal="true">
            <div className="hud-panel ontology-confirm-dialog">
              <div style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 14 }}>
                {deleteSummary.heading}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)", lineHeight: 1.45 }}>
                {deleteSummary.detail}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                <button
                  className="icon-btn"
                  style={{ padding: "5px 11px", fontSize: 11, boxShadow: "none" }}
                  onClick={() => setPendingDelete(null)}
                >
                  Cancel
                </button>
                <button
                  className="icon-btn danger"
                  style={{ padding: "5px 11px", fontSize: 11, boxShadow: "none" }}
                  onClick={handleConfirmDelete}
                >
                  Confirm Delete
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Right Side Inspector Panel */}
      <OntologyInspectorPanel
        schema={activeSchema}
        title={activeTitle}
        selection={selection}
        labelColorMap={labelColorMap}
        accentColor={ACCENT_COLOR}
        onSelect={setSelection}
        onChangeTitle={(nextTitle) =>
          commitVisualChange((cur) => ({ ...cur, title: nextTitle }))
        }
        onAddNode={handleAddNode}
        onAddSupertype={handleAddSupertype}
        onAddRel={handleConnectNodes}
        onRenameNode={handleRenameNode}
        onRenameSupertype={handleRenameSupertype}
        onRenameRel={handleRenameRel}
        onRequestDelete={setPendingDelete}
        onToggleNodeSupertype={handleToggleNodeSupertype}
        onToggleSupertypeParent={handleToggleSupertypeParent}
        onAddNodeProp={(nodeLabel) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: addNodeProperty(
              cur.schema,
              nodeLabel,
              { name: "property", cypherType: "STRING", required: false },
              cur.title
            ),
          }))
        }
        onUpdateNodeProp={(nodeLabel, idx, patch) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: updateNodeProperty(cur.schema, nodeLabel, idx, patch, cur.title),
          }))
        }
        onDeleteNodeProp={(nodeLabel, idx) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: deleteNodeProperty(cur.schema, nodeLabel, idx, cur.title),
          }))
        }
        onUpdateSupertypeDescription={(superLabel, description) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: updateSupertypeDescription(cur.schema, superLabel, description, cur.title),
          }))
        }
        onAddSupertypeProp={(superLabel) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: addSupertypeProperty(
              cur.schema,
              superLabel,
              { name: "sharedProp", cypherType: "STRING", required: false },
              cur.title
            ),
          }))
        }
        onUpdateSupertypeProp={(superLabel, idx, patch) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: updateSupertypeProperty(cur.schema, superLabel, idx, patch, cur.title),
          }))
        }
        onDeleteSupertypeProp={(superLabel, idx) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: deleteSupertypeProperty(cur.schema, superLabel, idx, cur.title),
          }))
        }
        onUpdateRel={(relKey, patch: Partial<{
          type: string;
          sourceLabel: string;
          targetLabel: string;
          cardinality: RelCardinality | undefined;
          isSelfLoop: boolean;
        }>) => {
          let nextKey = relKey;
          commitVisualChange((cur) => {
            const res = updateRelationship(cur.schema, relKey, patch, cur.title);
            nextKey = res.nextKey;
            return { ...cur, schema: res.schema };
          });
          setSelection({ kind: "rel", key: nextKey });
        }}
        onAddRelProp={(relKey) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: addRelProperty(
              cur.schema,
              relKey,
              { name: "weight", cypherType: "FLOAT" },
              cur.title
            ),
          }))
        }
        onUpdateRelProp={(relKey, idx, patch) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: updateRelProperty(cur.schema, relKey, idx, patch, cur.title),
          }))
        }
        onDeleteRelProp={(relKey, idx) =>
          commitVisualChange((cur) => ({
            ...cur,
            schema: deleteRelProperty(cur.schema, relKey, idx, cur.title),
          }))
        }
        collapsedSupertypes={collapsedSupertypes}
        onToggleCollapseSupertype={handleToggleCollapseSupertype}
      />
    </div>
  );
};
