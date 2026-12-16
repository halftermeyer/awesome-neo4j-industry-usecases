import React from "react";
import type { UseCaseGraphPayload } from "../types/demo";

interface PersonaSwitcherProps {
  graph: UseCaseGraphPayload;
  onSwitchPersona: (persona: string) => void;
}

const PERSONA_LABELS: Record<string, string> = {
  compliance_officer: "Compliance Officer (Full)",
  risk_analyst: "Risk Analyst (PII Redacted)",
  aml_investigator: "AML Lead (Full)",
  fraud_tier1: "Tier-1 Analyst (PII Redacted)",
  siu_investigator: "SIU Lead (Full)",
  claims_adjuster: "Claims Adjuster (SIU Redacted)",
  qa_auditor: "FDA QA Auditor (Full)",
  supplier_portal: "Supplier Portal (PBAC Pruned)",
  clinician_phi: "Clinician (Full PHI)",
  researcher_deid: "Researcher (HIPAA De-ID)",
  plant_director: "Plant Director (Full)",
  line_supervisor: "Line Supervisor (SLA Redacted)",
  ciso_full: "CISO (Full Estate)",
  app_owner_abac: "Team-Alpha Owner (ABAC Tags)",
  iam_auditor: "IAM Auditor (Full)",
  contractor_restricted: "External Auditor (PBAC Pruned)",
  default_reader: "Read-Only Demo Role",
};

export const PersonaSwitcher: React.FC<PersonaSwitcherProps> = ({ graph, onSwitchPersona }) => {
  const personaKeys = Object.keys(graph.personas || {});
  if (personaKeys.length <= 1) return null;

  const active = graph.activePersona || personaKeys[0];
  const diff = graph.rbacDiff;
  const hasRestriction = Boolean(
    diff && (diff.redactedFieldCount > 0 || diff.prunedNodeCount > 0)
  );

  const personaLabelMap = new Map<string, string>();
  for (const rp of graph.useCase.rbacPersonas || []) {
    personaLabelMap.set(rp.neo4jRole, rp.label);
    personaLabelMap.set(rp.id, rp.label);
  }

  return (
    <div className="persona-bar">
      <div className="segmented" role="group" aria-label="Switch live Neo4j RBAC Persona">
        {personaKeys.map((key) => (
          <button
            key={key}
            className={active === key ? "active" : ""}
            onClick={() => onSwitchPersona(key)}
          >
            {personaLabelMap.get(key) || PERSONA_LABELS[key] || key}
          </button>
        ))}
      </div>

      {hasRestriction && diff && (
        <div className="rbac-banner">
          <strong>Neo4j Engine Enforced:</strong>{" "}
          {diff.prunedNodeCount > 0 && `${diff.prunedNodeCount} nodes pruned`}
          {diff.prunedNodeCount > 0 && diff.redactedFieldCount > 0 && " · "}
          {diff.redactedFieldCount > 0 && `${diff.redactedFieldCount} fields redacted`}
          {" — "}
          {diff.summary}
        </div>
      )}
    </div>
  );
};
