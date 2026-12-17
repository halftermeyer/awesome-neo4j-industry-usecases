import React, { useEffect, useState } from "react";
import {
  CYPHER_PROPERTY_TYPES,
  REL_CARDINALITIES,
  computeSupertypeHierarchy,
  makeEditorRelKey,
} from "../lib/ontologyEditorModel";
import {
  detectRedundantInheritance,
  type DerivedNodeType,
  type DerivedRelType,
  type ExtractedGraphSchema,
  type LabelSupertype,
  type RelCardinality,
} from "../lib/schemaArtifacts";
import type { SchemaSelection } from "../stage/GraphModelStage";

interface OntologyInspectorPanelProps {
  schema: ExtractedGraphSchema;
  title: string;
  selection: SchemaSelection;
  labelColorMap: Map<string, string>;
  accentColor: string;
  onSelect: (selection: SchemaSelection) => void;
  onChangeTitle: (nextTitle: string) => void;
  onAddNode: () => void;
  onAddSupertype: () => void;
  onAddRel: (sourceLabel: string, targetLabel: string) => void;
  onRenameNode: (oldLabel: string, newExpr: string) => { ok: boolean; error?: string };
  onRenameSupertype: (oldLabel: string, newLabel: string) => { ok: boolean; error?: string };
  onRenameRel: (relKey: string, newType: string) => { ok: boolean; error?: string };
  onRequestDelete: (target: NonNullable<SchemaSelection>) => void;
  onToggleNodeSupertype: (childLabel: string, superLabel: string, enabled: boolean) => void;
  onToggleSupertypeParent: (childSuper: string, parentSuper: string, enabled: boolean) => void;
  onAddNodeProp: (nodeLabel: string) => void;
  onUpdateNodeProp: (
    nodeLabel: string,
    propIndex: number,
    patch: Partial<{ name: string; cypherType: string; required: boolean; isKey: boolean }>
  ) => void;
  onDeleteNodeProp: (nodeLabel: string, propIndex: number) => void;
  onUpdateSupertypeDescription: (superLabel: string, description: string) => void;
  onAddSupertypeProp: (superLabel: string) => void;
  onUpdateSupertypeProp: (
    superLabel: string,
    propIndex: number,
    patch: Partial<{ name: string; cypherType: string; required: boolean }>
  ) => void;
  onDeleteSupertypeProp: (superLabel: string, propIndex: number) => void;
  onUpdateRel: (
    relKey: string,
    patch: Partial<{
      type: string;
      sourceLabel: string;
      targetLabel: string;
      cardinality: RelCardinality | undefined;
      isSelfLoop: boolean;
    }>
  ) => void;
  onAddRelProp: (relKey: string) => void;
  onUpdateRelProp: (
    relKey: string,
    propIndex: number,
    patch: Partial<{ name: string; cypherType: string }>
  ) => void;
  onDeleteRelProp: (relKey: string, propIndex: number) => void;
  collapsedSupertypes?: ReadonlySet<string>;
  onToggleCollapseSupertype?: (superLabel: string) => void;
}

export const OntologyInspectorPanel: React.FC<OntologyInspectorPanelProps> = ({
  schema,
  title,
  selection,
  labelColorMap,
  accentColor,
  onSelect,
  onChangeTitle,
  onAddNode,
  onAddSupertype,
  onAddRel,
  onRenameNode,
  onRenameSupertype,
  onRenameRel,
  onRequestDelete,
  onToggleNodeSupertype,
  onToggleSupertypeParent,
  onAddNodeProp,
  onUpdateNodeProp,
  onDeleteNodeProp,
  onUpdateSupertypeDescription,
  onAddSupertypeProp,
  onUpdateSupertypeProp,
  onDeleteSupertypeProp,
  onUpdateRel,
  onAddRelProp,
  onUpdateRelProp,
  onDeleteRelProp,
  collapsedSupertypes,
  onToggleCollapseSupertype,
}) => {
  const selectedNode: DerivedNodeType | null =
    selection?.kind === "node"
      ? schema.nodeTypes.find((n) => n.label === selection.label) || null
      : null;

  const selectedRel: DerivedRelType | null =
    selection?.kind === "rel"
      ? schema.relTypes.find((r) => makeEditorRelKey(r) === selection.key) || null
      : null;

  const selectedSuper: LabelSupertype | null =
    selection?.kind === "supertype"
      ? schema.supertypes.find((s) => s.label === selection.label) || null
      : null;

  const [renameDraft, setRenameDraft] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [newSuperDraft, setNewSuperDraft] = useState("");
  const [relTargetDraft, setRelTargetDraft] = useState("");

  useEffect(() => {
    setRenameError(null);
    setNewSuperDraft("");
    setRelTargetDraft("");
    if (selectedNode) {
      setRenameDraft(
        selectedNode.parentLabels.length > 0
          ? `${selectedNode.label}&${selectedNode.parentLabels.join("&")}`
          : selectedNode.label
      );
    } else if (selectedSuper) {
      setRenameDraft(selectedSuper.label);
    } else if (selectedRel) {
      setRenameDraft(selectedRel.type);
    } else {
      setRenameDraft("");
    }
  }, [
    selectedNode?.label,
    selectedNode?.parentLabels.join("&"),
    selectedSuper?.label,
    selectedRel?.type,
    selection?.kind,
  ]);

  const superHierarchy = computeSupertypeHierarchy(schema);
  const redundantInheritance = detectRedundantInheritance(schema);
  const selectedNodeRedundant = selectedNode
    ? redundantInheritance.filter((e) => e.nodeLabel === selectedNode.label)
    : [];
  const selectedNodeRedundantMap = new Map(
    selectedNodeRedundant.map((e) => [e.redundantParent, e.viaParents])
  );
  const superLabelSet = new Set(schema.supertypes.map((s) => s.label));
  const allEndpoints = [
    ...schema.nodeTypes
      .filter((n) => !superLabelSet.has(n.label))
      .map((n) => ({ label: n.label, isSuper: false })),
    ...schema.supertypes.map((s) => ({ label: s.label, isSuper: true })),
  ];

  const resolveRelTarget = (sourceLabel: string): string => {
    if (relTargetDraft && allEndpoints.some((ep) => ep.label === relTargetDraft)) {
      return relTargetDraft;
    }
    return (
      allEndpoints.find((ep) => ep.label !== sourceLabel)?.label || sourceLabel
    );
  };

  const commitRename = () => {
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    if (selectedNode) {
      const res = onRenameNode(selectedNode.label, trimmed);
      setRenameError(res.ok ? null : res.error || "Invalid label");
    } else if (selectedSuper) {
      const res = onRenameSupertype(selectedSuper.label, trimmed);
      setRenameError(res.ok ? null : res.error || "Invalid supertype");
    } else if (selectedRel) {
      const res = onRenameRel(makeEditorRelKey(selectedRel), trimmed);
      setRenameError(res.ok ? null : res.error || "Invalid relationship type");
    }
  };

  return (
    <aside className="hud-panel ontology-inspector-pane" aria-label="Schema inspector">
      {selectedNode && (
        <div className="ontology-inspector-section">
          <div className="ontology-inspector-header">
            <span
              className="ontology-inspector-title"
              style={{ color: labelColorMap.get(selectedNode.label) || accentColor }}
            >
              Node Type (:{selectedNode.label})
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                className="icon-btn danger"
                style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={() => onRequestDelete({ kind: "node", label: selectedNode.label })}
                title="Delete node type"
              >
                Delete
              </button>
              <button
                className="icon-btn"
                style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={() => onSelect(null)}
              >
                ×
              </button>
            </div>
          </div>

          <label className="ontology-field-label">
            <span>Label (supports multi-label &amp; or :)</span>
            <div style={{ display: "flex", gap: 5 }}>
              <input
                className="ontology-input"
                aria-label="Node type label"
                value={renameDraft}
                onChange={(e) => {
                  setRenameDraft(e.target.value);
                  if (renameError) setRenameError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                }}
                onBlur={commitRename}
                placeholder="Label or Label&Supertype"
              />
            </div>
            {renameError && <span className="ontology-field-error">{renameError}</span>}
          </label>

          {/* Supertypes / IS_A */}
          <div className="ontology-subblock">
            <div className="ontology-subblock-title">Supertypes (IS_A)</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {schema.supertypes.length === 0 ? (
                <span style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                  No supertypes yet. Add one below or drag this node onto another node.
                </span>
              ) : (
                schema.supertypes.map((st) => {
                  const active = selectedNode.parentLabels.includes(st.label);
                  const viaParents = selectedNodeRedundantMap.get(st.label);
                  const isTransitive = Boolean(active && viaParents && viaParents.length > 0);
                  return (
                    <button
                      key={st.label}
                      type="button"
                      title={
                        isTransitive
                          ? `Inherited transitively via ${viaParents!.map((v) => `:${v}`).join(", ")} (omitted from JSON subClassOf on export)`
                          : undefined
                      }
                      onClick={() =>
                        onToggleNodeSupertype(selectedNode.label, st.label, !active)
                      }
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 10.5,
                        fontWeight: 600,
                        padding: "2px 8px",
                        borderRadius: 999,
                        border: isTransitive
                          ? `1px dashed ${st.color}`
                          : `1px solid ${active ? st.color : "var(--panel-border)"}`,
                        background: active
                          ? isTransitive
                            ? `${st.color}14`
                            : `${st.color}24`
                          : "transparent",
                        color: active ? st.color : "var(--text-secondary)",
                        cursor: "pointer",
                      }}
                    >
                      {isTransitive ? "↑ " : active ? "✓ " : "+ "}:{st.label}
                    </button>
                  );
                })
              )}
            </div>
            {selectedNodeRedundant.length > 0 && (
              <div
                role="status"
                style={{
                  marginTop: 6,
                  padding: "5px 8px",
                  borderRadius: 7,
                  background: "rgba(255, 211, 107, 0.1)",
                  border: "1px solid rgba(255, 211, 107, 0.34)",
                  fontSize: 10.5,
                  color: "var(--accent-gold)",
                  lineHeight: 1.4,
                }}
              >
                {selectedNodeRedundant.map((entry) => (
                  <div key={entry.redundantParent}>
                    ⚠ Transitive inheritance: <code>:{entry.redundantParent}</code> is already
                    inherited via{" "}
                    {entry.viaParents.map((v) => `:${v}`).join(", ")} (omitted from exported JSON{" "}
                    <code>subClassOf</code>; kept in Cypher DDL).
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: "flex", gap: 5, marginTop: 6 }}>
              <input
                className="ontology-input"
                aria-label="New supertype name"
                value={newSuperDraft}
                onChange={(e) => setNewSuperDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newSuperDraft.trim()) {
                    onToggleNodeSupertype(selectedNode.label, newSuperDraft.trim(), true);
                    setNewSuperDraft("");
                  }
                }}
                placeholder="New supertype name..."
              />
              <button
                className="icon-btn"
                style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
                disabled={!newSuperDraft.trim()}
                onClick={() => {
                  if (!newSuperDraft.trim()) return;
                  onToggleNodeSupertype(selectedNode.label, newSuperDraft.trim(), true);
                  setNewSuperDraft("");
                }}
              >
                + IS_A
              </button>
            </div>
          </div>

          {/* Optional Labels (OGS 2.0.0 labels.optional — non-IS_A mixin/facet labels) */}
          {selectedNode.optionalLabels && selectedNode.optionalLabels.length > 0 && (
            <div className="ontology-subblock">
              <div className="ontology-subblock-title">
                Optional Labels ({selectedNode.optionalLabels.length})
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {selectedNode.optionalLabels.map((optLbl) => (
                  <span
                    key={optLbl}
                    title="Optional label (OGS 2.0 labels.optional — not an IS_A supertype)"
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: 10.5,
                      fontWeight: 600,
                      padding: "2px 8px",
                      borderRadius: 999,
                      border: "1px dashed var(--panel-border)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    :{optLbl}?
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Own Properties & Keys */}
          <div className="ontology-subblock">
            <div className="ontology-subblock-header">
              <span className="ontology-subblock-title">
                Properties &amp; Keys ({selectedNode.properties.length})
              </span>
              <button
                className="icon-btn"
                style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={() => onAddNodeProp(selectedNode.label)}
              >
                + Property
              </button>
            </div>

            {selectedNode.properties.length === 0 ? (
              <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>No properties declared.</div>
            ) : (
              <div className="ontology-prop-list">
                {selectedNode.properties.map((p, idx) => (
                  <div key={idx} className="ontology-prop-row">
                    <div className="ontology-prop-top">
                      <input
                        className="ontology-input ontology-input-sm"
                        aria-label={`Property ${idx + 1} name`}
                        value={p.name}
                        onChange={(e) =>
                          onUpdateNodeProp(selectedNode.label, idx, { name: e.target.value })
                        }
                        placeholder="name"
                      />
                      <select
                        className="ontology-input ontology-input-sm"
                        aria-label={`Property ${idx + 1} type`}
                        value={p.cypherType || "STRING"}
                        onChange={(e) =>
                          onUpdateNodeProp(selectedNode.label, idx, {
                            cypherType: e.target.value,
                          })
                        }
                      >
                        {!CYPHER_PROPERTY_TYPES.includes(
                          p.cypherType as (typeof CYPHER_PROPERTY_TYPES)[number]
                        ) && (
                          <option
                            value={p.cypherType}
                            style={{ background: "#081024", color: "#eef4ff" }}
                          >
                            {p.cypherType}
                          </option>
                        )}
                        {CYPHER_PROPERTY_TYPES.map((t) => (
                          <option key={t} value={t} style={{ background: "#081024", color: "#eef4ff" }}>
                            {t}
                          </option>
                        ))}
                      </select>
                      <button
                        className="icon-btn danger"
                        style={{ padding: "2px 6px", fontSize: 10, boxShadow: "none" }}
                        onClick={() => onDeleteNodeProp(selectedNode.label, idx)}
                        title="Remove property"
                      >
                        ×
                      </button>
                    </div>
                    <div className="ontology-prop-flags">
                      <label className="ontology-check">
                        <input
                          type="checkbox"
                          checked={p.required}
                          disabled={Boolean(p.isKey)}
                          onChange={(e) =>
                            onUpdateNodeProp(selectedNode.label, idx, {
                              required: e.target.checked,
                            })
                          }
                        />
                        <span>NOT NULL</span>
                      </label>
                      <label className="ontology-check">
                        <input
                          type="checkbox"
                          checked={Boolean(p.isKey)}
                          onChange={(e) =>
                            onUpdateNodeProp(selectedNode.label, idx, {
                              isKey: e.target.checked,
                            })
                          }
                        />
                        <span>IS KEY</span>
                      </label>
                    </div>
                    {(p.dimension !== undefined ||
                      (p.oneOf && p.oneOf.length > 0) ||
                      p.description) && (
                      <div
                        style={{
                          fontSize: 10,
                          color: "var(--text-muted)",
                          marginTop: 2,
                          lineHeight: 1.35,
                        }}
                      >
                        {p.dimension !== undefined && (
                          <span style={{ fontFamily: "var(--font-mono)", marginRight: 6 }}>
                            dim={p.dimension}
                          </span>
                        )}
                        {p.oneOf && p.oneOf.length > 0 && (
                          <span style={{ fontFamily: "var(--font-mono)" }}>
                            one_of: {p.oneOf.join(" | ")}
                          </span>
                        )}
                        {p.description && (
                          <div style={{ color: "var(--text-secondary)", marginTop: 1 }}>
                            {p.description}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Inherited Properties */}
          {selectedNode.inheritedProperties.length > 0 && (
            <div className="ontology-subblock">
              <div className="ontology-subblock-title">
                Inherited Properties ({selectedNode.inheritedProperties.length})
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 10.5 }}>
                {selectedNode.inheritedProperties.map((ip) => (
                  <div
                    key={`${ip.fromLabel}-${ip.name}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontFamily: "var(--font-mono)",
                    }}
                  >
                    <span>
                      {ip.name}{" "}
                      <button
                        type="button"
                        onClick={() => onSelect({ kind: "supertype", label: ip.fromLabel })}
                        style={{
                          background: "none",
                          border: "none",
                          color: "var(--accent-cyan)",
                          cursor: "pointer",
                          fontFamily: "inherit",
                          fontSize: 10,
                          padding: 0,
                        }}
                      >
                        ← :{ip.fromLabel}
                      </button>
                    </span>
                    <span style={{ color: "var(--text-muted)" }}>
                      {ip.cypherType}
                      {ip.required ? " !" : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Quick Relationship Creation */}
          <div className="ontology-subblock">
            <div className="ontology-subblock-title">
              Add Relationship from :{selectedNode.label}
            </div>
            <div style={{ display: "flex", gap: 5 }}>
              <select
                className="ontology-input"
                aria-label={`Target type for new relationship from ${selectedNode.label}`}
                value={resolveRelTarget(selectedNode.label)}
                onChange={(e) => setRelTargetDraft(e.target.value)}
              >
                {allEndpoints.map((ep) => (
                  <option
                    key={ep.label}
                    value={ep.label}
                    style={{ background: "#081024", color: "#eef4ff" }}
                  >
                    :{ep.label}
                    {ep.isSuper ? " (super)" : ""}
                    {ep.label === selectedNode.label ? " (self-loop)" : ""}
                  </option>
                ))}
              </select>
              <button
                className="icon-btn"
                style={{ padding: "4px 9px", fontSize: 10.5, boxShadow: "none", whiteSpace: "nowrap" }}
                onClick={() =>
                  onAddRel(selectedNode.label, resolveRelTarget(selectedNode.label))
                }
              >
                + Rel
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedRel && (
        <div className="ontology-inspector-section">
          <div className="ontology-inspector-header">
            <span className="ontology-inspector-title" style={{ color: "var(--accent-gold)" }}>
              Relationship [:{selectedRel.type}]
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                className="icon-btn danger"
                style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={() =>
                  onRequestDelete({ kind: "rel", key: makeEditorRelKey(selectedRel) })
                }
              >
                Delete
              </button>
              <button
                className="icon-btn"
                style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={() => onSelect(null)}
              >
                ×
              </button>
            </div>
          </div>

          <label className="ontology-field-label">
            <span>Relationship Type</span>
            <input
              className="ontology-input"
              aria-label="Relationship type name"
              value={renameDraft}
              onChange={(e) => {
                setRenameDraft(e.target.value);
                if (renameError) setRenameError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
              }}
              onBlur={commitRename}
              placeholder="RELATES_TO"
            />
            {renameError && <span className="ontology-field-error">{renameError}</span>}
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <label className="ontology-field-label">
              <span>Source</span>
              <select
                className="ontology-input"
                aria-label="Relationship source"
                value={selectedRel.sourceLabel}
                onChange={(e) =>
                  onUpdateRel(makeEditorRelKey(selectedRel), { sourceLabel: e.target.value })
                }
              >
                {allEndpoints.map((ep) => (
                  <option
                    key={ep.label}
                    value={ep.label}
                    style={{ background: "#081024", color: "#eef4ff" }}
                  >
                    :{ep.label}
                    {ep.isSuper ? " (super)" : ""}
                  </option>
                ))}
              </select>
            </label>

            <label className="ontology-field-label">
              <span>Target</span>
              <select
                className="ontology-input"
                aria-label="Relationship target"
                value={selectedRel.targetLabel}
                onChange={(e) =>
                  onUpdateRel(makeEditorRelKey(selectedRel), { targetLabel: e.target.value })
                }
              >
                {allEndpoints.map((ep) => (
                  <option
                    key={ep.label}
                    value={ep.label}
                    style={{ background: "#081024", color: "#eef4ff" }}
                  >
                    :{ep.label}
                    {ep.isSuper ? " (super)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <label className="ontology-field-label" style={{ flex: 1 }}>
              <span>Cardinality</span>
              <select
                className="ontology-input"
                aria-label="Relationship cardinality"
                value={selectedRel.cardinality || ""}
                onChange={(e) =>
                  onUpdateRel(makeEditorRelKey(selectedRel), {
                    cardinality: (e.target.value || undefined) as RelCardinality | undefined,
                  })
                }
              >
                <option value="" style={{ background: "#081024", color: "#eef4ff" }}>
                  Unspecified
                </option>
                {REL_CARDINALITIES.map((c) => (
                  <option key={c} value={c} style={{ background: "#081024", color: "#eef4ff" }}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="ontology-check" style={{ marginTop: 14 }}>
              <input
                type="checkbox"
                checked={selectedRel.sourceLabel === selectedRel.targetLabel}
                onChange={(e) =>
                  onUpdateRel(makeEditorRelKey(selectedRel), { isSelfLoop: e.target.checked })
                }
              />
              <span>Self-loop</span>
            </label>
          </div>

          {selectedRel.declaredOnSupertype ? (
            <div
              style={{
                padding: "6px 8px",
                borderRadius: 7,
                background: "rgba(255, 211, 107, 0.1)",
                border: "1px solid rgba(255, 211, 107, 0.28)",
                fontSize: 10.5,
                lineHeight: 1.4,
              }}
            >
              Declared on{" "}
              <strong>
                {selectedRel.declaredOn === "source"
                  ? `source supertype :${selectedRel.sourceLabel}`
                  : selectedRel.declaredOn === "target"
                    ? `target supertype :${selectedRel.targetLabel}`
                    : selectedRel.sourceLabel === selectedRel.targetLabel
                      ? `supertype :${selectedRel.sourceLabel} (both ends)`
                      : `supertypes :${selectedRel.sourceLabel} → :${selectedRel.targetLabel}`}
              </strong>
              {selectedRel.declaredOn === "source" && (
                <>
                  {" "}
                  — source subtypes:{" "}
                  {(selectedRel.appliesToSourceSubtypes || []).map((s) => `:${s}`).join(", ") ||
                    "none"}
                  .
                </>
              )}
              {selectedRel.declaredOn === "target" && (
                <>
                  {" "}
                  — target subtypes:{" "}
                  {(selectedRel.appliesToTargetSubtypes || []).map((s) => `:${s}`).join(", ") ||
                    "none"}
                  .
                </>
              )}
              {selectedRel.declaredOn === "both" && (
                <>
                  {" "}
                  — source subtypes:{" "}
                  {(selectedRel.appliesToSourceSubtypes || []).map((s) => `:${s}`).join(", ") ||
                    "none"}
                  ; target subtypes:{" "}
                  {(selectedRel.appliesToTargetSubtypes || []).map((s) => `:${s}`).join(", ") ||
                    "none"}
                  .
                </>
              )}
            </div>
          ) : null}

          <div className="ontology-subblock">
            <div className="ontology-subblock-header">
              <span className="ontology-subblock-title">
                Relationship Properties ({selectedRel.properties.length})
              </span>
              <button
                className="icon-btn"
                style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={() => onAddRelProp(makeEditorRelKey(selectedRel))}
              >
                + Property
              </button>
            </div>

            {selectedRel.properties.length === 0 ? (
              <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>No properties declared.</div>
            ) : (
              <div className="ontology-prop-list">
                {selectedRel.properties.map((p, idx) => (
                  <div key={idx} className="ontology-prop-top">
                    <input
                      className="ontology-input ontology-input-sm"
                      aria-label={`Rel property ${idx + 1} name`}
                      value={p.name}
                      onChange={(e) =>
                        onUpdateRelProp(makeEditorRelKey(selectedRel), idx, {
                          name: e.target.value,
                        })
                      }
                      placeholder="name"
                    />
                    <select
                      className="ontology-input ontology-input-sm"
                      aria-label={`Rel property ${idx + 1} type`}
                      value={
                        CYPHER_PROPERTY_TYPES.includes(
                          p.cypherType as (typeof CYPHER_PROPERTY_TYPES)[number]
                        )
                          ? p.cypherType
                          : "STRING"
                      }
                      onChange={(e) =>
                        onUpdateRelProp(makeEditorRelKey(selectedRel), idx, {
                          cypherType: e.target.value,
                        })
                      }
                    >
                      {CYPHER_PROPERTY_TYPES.map((t) => (
                        <option key={t} value={t} style={{ background: "#081024", color: "#eef4ff" }}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <button
                      className="icon-btn danger"
                      style={{ padding: "2px 6px", fontSize: 10, boxShadow: "none" }}
                      onClick={() => onDeleteRelProp(makeEditorRelKey(selectedRel), idx)}
                      title="Remove property"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {selectedSuper && (
        <div className="ontology-inspector-section">
          <div className="ontology-inspector-header">
            <span className="ontology-inspector-title" style={{ color: selectedSuper.color }}>
              Supertype :{selectedSuper.label}{" "}
              <span style={{ fontSize: 10, opacity: 0.78 }}>
                ({selectedSuper.abstract ? "abstract" : "concrete"})
              </span>
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              {onToggleCollapseSupertype && (
                <button
                  className="icon-btn"
                  style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                  onClick={() => onToggleCollapseSupertype(selectedSuper.label)}
                  title={
                    collapsedSupertypes?.has(selectedSuper.label)
                      ? `Expand :${selectedSuper.label} circle on canvas`
                      : `Collapse :${selectedSuper.label} into a compact badge`
                  }
                >
                  {collapsedSupertypes?.has(selectedSuper.label) ? "Expand" : "Collapse"}
                </button>
              )}
              <button
                className="icon-btn danger"
                style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={() =>
                  onRequestDelete({ kind: "supertype", label: selectedSuper.label })
                }
              >
                Delete
              </button>
              <button
                className="icon-btn"
                style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={() => onSelect(null)}
              >
                ×
              </button>
            </div>
          </div>

          <label className="ontology-field-label">
            <span>Supertype Label</span>
            <input
              className="ontology-input"
              aria-label="Supertype label"
              value={renameDraft}
              onChange={(e) => {
                setRenameDraft(e.target.value);
                if (renameError) setRenameError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
              }}
              onBlur={commitRename}
            />
            {renameError && <span className="ontology-field-error">{renameError}</span>}
          </label>

          <label className="ontology-field-label">
            <span>Description</span>
            <input
              className="ontology-input"
              aria-label="Supertype description"
              value={selectedSuper.description}
              onChange={(e) =>
                onUpdateSupertypeDescription(selectedSuper.label, e.target.value)
              }
            />
          </label>

          {/* Parent Supertypes (IS_A) */}
          {(() => {
            const directParents = new Set(
              superHierarchy.directParents.get(selectedSuper.label) || []
            );
            const allAncestors =
              superHierarchy.ancestors.get(selectedSuper.label) || new Set<string>();
            const ownDescendants =
              superHierarchy.descendants.get(selectedSuper.label) || new Set<string>();
            const candidates = schema.supertypes.filter(
              (st) => st.label !== selectedSuper.label && !ownDescendants.has(st.label)
            );
            return (
              <div className="ontology-subblock">
                <div className="ontology-subblock-title">Parent Supertypes (IS_A)</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {candidates.length === 0 ? (
                    <span style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                      No other eligible supertypes. Add a parent below or drag this supertype onto another.
                    </span>
                  ) : (
                    candidates.map((st) => {
                      const isDirect = directParents.has(st.label);
                      const isTransitive = !isDirect && allAncestors.has(st.label);
                      return (
                        <button
                          key={st.label}
                          type="button"
                          disabled={isTransitive}
                          title={
                            isTransitive
                              ? `Inherited transitively via parent supertype`
                              : isDirect
                                ? `Unnest :${selectedSuper.label} from :${st.label}`
                                : `Nest :${selectedSuper.label} inside :${st.label}`
                          }
                          onClick={() =>
                            onToggleSupertypeParent(selectedSuper.label, st.label, !isDirect)
                          }
                          style={{
                            fontFamily: "var(--font-mono)",
                            fontSize: 10.5,
                            fontWeight: 600,
                            padding: "2px 8px",
                            borderRadius: 999,
                            border: isTransitive
                              ? `1px dashed ${st.color}`
                              : `1px solid ${isDirect ? st.color : "var(--panel-border)"}`,
                            background: isDirect
                              ? `${st.color}24`
                              : isTransitive
                                ? `${st.color}12`
                                : "transparent",
                            color: isDirect || isTransitive ? st.color : "var(--text-secondary)",
                            opacity: isTransitive ? 0.78 : 1,
                            cursor: isTransitive ? "default" : "pointer",
                          }}
                        >
                          {isDirect ? "✓ " : isTransitive ? "↑ " : "+ "}:{st.label}
                        </button>
                      );
                    })
                  )}
                </div>
                <div style={{ display: "flex", gap: 5, marginTop: 6 }}>
                  <input
                    className="ontology-input"
                    aria-label="New parent supertype name"
                    value={newSuperDraft}
                    onChange={(e) => setNewSuperDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newSuperDraft.trim()) {
                        onToggleSupertypeParent(
                          selectedSuper.label,
                          newSuperDraft.trim(),
                          true
                        );
                        setNewSuperDraft("");
                      }
                    }}
                    placeholder="New parent supertype..."
                  />
                  <button
                    className="icon-btn"
                    style={{ padding: "3px 8px", fontSize: 10.5, boxShadow: "none" }}
                    disabled={!newSuperDraft.trim()}
                    onClick={() => {
                      if (!newSuperDraft.trim()) return;
                      onToggleSupertypeParent(
                        selectedSuper.label,
                        newSuperDraft.trim(),
                        true
                      );
                      setNewSuperDraft("");
                    }}
                  >
                    + IS_A
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="ontology-subblock">
            <div className="ontology-subblock-title">
              Member Subtypes ({selectedSuper.childLabels.length})
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {schema.nodeTypes
                .filter((nt) => nt.label !== selectedSuper.label)
                .map((nt) => {
                  const isMember = selectedSuper.childLabels.includes(nt.label);
                return (
                  <button
                    key={nt.label}
                    type="button"
                    onClick={() =>
                      onToggleNodeSupertype(nt.label, selectedSuper.label, !isMember)
                    }
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: 10.5,
                      fontWeight: 600,
                      padding: "2px 8px",
                      borderRadius: 999,
                      border: `1px solid ${isMember ? selectedSuper.color : "var(--panel-border)"}`,
                      background: isMember ? `${selectedSuper.color}24` : "transparent",
                      color: isMember ? selectedSuper.color : "var(--text-secondary)",
                      cursor: "pointer",
                    }}
                  >
                    {isMember ? "✓ " : "+ "}:{nt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ontology-subblock">
            <div className="ontology-subblock-header">
              <span className="ontology-subblock-title">
                Shared Properties ({selectedSuper.sharedProperties.length})
              </span>
              <button
                className="icon-btn"
                style={{ padding: "2px 7px", fontSize: 10, boxShadow: "none" }}
                onClick={() => onAddSupertypeProp(selectedSuper.label)}
              >
                + Shared Prop
              </button>
            </div>
            {selectedSuper.sharedProperties.length === 0 ? (
              <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                No shared properties declared.
              </div>
            ) : (
              <div className="ontology-prop-list">
                {selectedSuper.sharedProperties.map((p, idx) => (
                  <div key={idx} className="ontology-prop-row">
                    <div className="ontology-prop-top">
                      <input
                        className="ontology-input ontology-input-sm"
                        aria-label={`Shared property ${idx + 1} name`}
                        value={p.name}
                        onChange={(e) =>
                          onUpdateSupertypeProp(selectedSuper.label, idx, {
                            name: e.target.value,
                          })
                        }
                      />
                      <select
                        className="ontology-input ontology-input-sm"
                        aria-label={`Shared property ${idx + 1} type`}
                        value={
                          CYPHER_PROPERTY_TYPES.includes(
                            p.cypherType as (typeof CYPHER_PROPERTY_TYPES)[number]
                          )
                            ? p.cypherType
                            : "STRING"
                        }
                        onChange={(e) =>
                          onUpdateSupertypeProp(selectedSuper.label, idx, {
                            cypherType: e.target.value,
                          })
                        }
                      >
                        {CYPHER_PROPERTY_TYPES.map((t) => (
                          <option key={t} value={t} style={{ background: "#081024", color: "#eef4ff" }}>
                            {t}
                          </option>
                        ))}
                      </select>
                      <button
                        className="icon-btn danger"
                        style={{ padding: "2px 6px", fontSize: 10, boxShadow: "none" }}
                        onClick={() => onDeleteSupertypeProp(selectedSuper.label, idx)}
                      >
                        ×
                      </button>
                    </div>
                    <div className="ontology-prop-flags">
                      <label className="ontology-check">
                        <input
                          type="checkbox"
                          checked={p.required}
                          onChange={(e) =>
                            onUpdateSupertypeProp(selectedSuper.label, idx, {
                              required: e.target.checked,
                            })
                          }
                        />
                        <span>NOT NULL</span>
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Quick Relationship Creation from Supertype */}
          <div className="ontology-subblock">
            <div className="ontology-subblock-title">
              Add Relationship from :{selectedSuper.label}
            </div>
            <div style={{ display: "flex", gap: 5 }}>
              <select
                className="ontology-input"
                aria-label={`Target type for new relationship from ${selectedSuper.label}`}
                value={resolveRelTarget(selectedSuper.label)}
                onChange={(e) => setRelTargetDraft(e.target.value)}
              >
                {allEndpoints.map((ep) => (
                  <option
                    key={ep.label}
                    value={ep.label}
                    style={{ background: "#081024", color: "#eef4ff" }}
                  >
                    :{ep.label}
                    {ep.isSuper ? " (super)" : ""}
                    {ep.label === selectedSuper.label ? " (self-loop)" : ""}
                  </option>
                ))}
              </select>
              <button
                className="icon-btn"
                style={{ padding: "4px 9px", fontSize: 10.5, boxShadow: "none", whiteSpace: "nowrap" }}
                onClick={() =>
                  onAddRel(selectedSuper.label, resolveRelTarget(selectedSuper.label))
                }
              >
                + Rel
              </button>
            </div>
          </div>
        </div>
      )}

      {!selectedNode && !selectedRel && !selectedSuper && (
        <div className="ontology-inspector-section">
          <div className="ontology-inspector-header">
            <span className="ontology-inspector-title">Schema Inspector</span>
          </div>

          <label className="ontology-field-label">
            <span>Ontology Title</span>
            <input
              className="ontology-input"
              aria-label="Ontology title"
              value={title}
              onChange={(e) => onChangeTitle(e.target.value)}
            />
          </label>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              className="icon-btn"
              style={{ flex: 1, padding: "4px 8px", fontSize: 11, boxShadow: "none" }}
              onClick={onAddNode}
            >
              + Node Type
            </button>
            <button
              className="icon-btn"
              style={{ flex: 1, padding: "4px 8px", fontSize: 11, boxShadow: "none" }}
              onClick={onAddSupertype}
            >
              + Supertype
            </button>
          </div>

          <div className="ontology-subblock">
            <div className="ontology-subblock-title">
              Supertypes ({schema.supertypes.length})
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {schema.supertypes.length === 0 ? (
                <span style={{ fontSize: 10.5, color: "var(--text-muted)" }}>None</span>
              ) : (
                schema.supertypes.map((st) => {
                  const isCollapsed = Boolean(collapsedSupertypes?.has(st.label));
                  return (
                    <button
                      key={st.label}
                      className="ontology-chip"
                      style={{ borderColor: st.color, color: st.color }}
                      onClick={() => onSelect({ kind: "supertype", label: st.label })}
                    >
                      {isCollapsed ? "▸ " : ""}:{st.label} ({st.childLabels.length})
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="ontology-subblock">
            <div className="ontology-subblock-title">
              Node Types ({schema.nodeTypes.length})
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {schema.nodeTypes.map((nt) => {
                const c = labelColorMap.get(nt.label) || accentColor;
                return (
                  <button
                    key={nt.label}
                    className="ontology-chip"
                    style={{ borderColor: `${c}88`, color: c }}
                    onClick={() => onSelect({ kind: "node", label: nt.label })}
                  >
                    :{nt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ontology-subblock">
            <div className="ontology-subblock-title">
              Relationships ({schema.relTypes.length})
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {schema.relTypes.length === 0 ? (
                <span style={{ fontSize: 10.5, color: "var(--text-muted)" }}>None</span>
              ) : (
                schema.relTypes.map((rt) => {
                  const key = makeEditorRelKey(rt);
                  return (
                    <button
                      key={key}
                      className="ontology-rel-item"
                      onClick={() => onSelect({ kind: "rel", key })}
                    >
                      <span>
                        (:{rt.sourceLabel})-[:{rt.type}]-&gt;(:{rt.targetLabel})
                      </span>
                      {rt.cardinality && (
                        <span style={{ color: "var(--accent-gold)" }}>[{rt.cardinality}]</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="ontology-hints">
            <div><strong>Canvas shortcuts:</strong></div>
            <div>• Double-click empty canvas: add node type</div>
            <div>• Double-click node / rel / super: rename inline</div>
            <div>• Connect mode (or Shift+Drag): draw relationship</div>
            <div>• Drag node / supertype onto supertype: set IS_A</div>
          </div>
        </div>
      )}
    </aside>
  );
};
