"""Canonical reusable domain ontologies across all 9 Neo4j Aura domain databases.

This module is the Python source-of-truth for supertype multi-label assignment
(`extraLabels`) on seeded AuraDB nodes and offline JSON snapshots. It mirrors
`DATABASE_ONTOLOGIES` in `frontend/src/lib/schemaArtifacts.ts` so exported
Cypher Graph Types, Ontology Graph Specs, and seeded graph data stay 100% aligned.
"""

from __future__ import annotations

from typing import Any

# Maps database -> list of (supertype_label, set_of_child_labels)
DATABASE_SUPERTYPES: dict[str, list[tuple[str, set[str]]]] = {
    "finserv_corp": [
        (
            "LegalEntity",
            {
                "Company",
                "Person",
                "Fund",
                "Holdings",
                "Stock",
                "Sector",
                "Institution",
            },
        ),
        (
            "GovernanceRule",
            {
                "Standard",
                "Section",
                "SanctionList",
            },
        ),
        (
            "Location",
            {
                "Address",
                "Jurisdiction",
                "Country",
            },
        ),
    ],
    "finserv_tx": [
        (
            "Party",
            {
                "Customer",
                "User",
                "Account",
                "Merchant",
                "Identity",
            },
        ),
        (
            "IdentityCredential",
            {
                "Device",
                "IP",
                "Email",
                "Phone",
                "Address",
                "Passport",
                "Face",
                "Card",
                "Session",
            },
        ),
        (
            "FinancialEvent",
            {
                "Transaction",
                "Transfer",
                "Authentication",
                "ChangeEmail",
                "ChangePhone",
                "AddExternalAccount",
                "Alert",
                "Country",
                "HighRiskJurisdiction",
            },
        ),
    ],
    "insurance": [
        (
            "ClaimParty",
            {
                "Claimant",
                "Person",
                "Policyholder",
                "Driver",
                "Witness",
                "Provider",
                "BodyShop",
                "Attorney",
                "Applicant",
            },
        ),
        (
            "InsuranceArtifact",
            {
                "Claim",
                "Policy",
                "Quote",
                "Vehicle",
                "Accident",
                "Device",
                "Session",
            },
        ),
    ],
    "lifesci_rd": [
        (
            "ResearchActor",
            {
                "Company",
                "Author",
                "Institution",
                "Owner",
                "Project",
            },
        ),
        (
            "BiomedicalEntity",
            {
                "Drug",
                "Protein",
                "Gene",
                "Disease",
                "SNP",
                "Target",
                "Mechanism",
                "Pathway",
                "Tissue",
                "GO",
            },
        ),
        (
            "KnowledgeArtifact",
            {
                "ClinicalTrial",
                "Phase",
                "Publication",
                "Patent",
                "Family",
                "Claim",
                "Experiment",
                "Sample",
                "Comparison",
            },
        ),
    ],
    "lifesci_cq": [
        (
            "Actor",
            {
                "Patient",
                "Provider",
                "Physician",
                "Manufacturer",
                "Supplier",
                "Site",
                "Distributor",
                "Facility",
            },
        ),
        (
            "ClinicalOrQualityEvent",
            {
                "Encounter",
                "Diagnosis",
                "Condition",
                "Procedure",
                "Case",
                "DrugCase",
                "MedDraTerm",
                "Outcome",
                "Deviation",
                "RootCause",
                "CAPA",
                "Complaint",
                "Audit",
                "Recall",
                "LabTest",
                "Observation",
            },
        ),
        (
            "RegulatedMaterial",
            {
                "Drug",
                "Medication",
                "Chemical",
                "Synonym",
                "Material",
                "Product",
                "Batch",
                "Component",
                "Equipment",
            },
        ),
    ],
    "manufacturing": [
        (
            "WorkflowStep",
            {
                "Operation",
                "Process",
                "Job",
                "KickOff",
                "Start",
                "End",
                "City",
                "Geo",
            },
        ),
        (
            "Resource",
            {
                "Operation",
                "Supplier",
                "Machine",
                "IoTSensor",
                "ChargingStation",
                "Car",
                "Plant",
            },
        ),
        (
            "CommercialArtifact",
            {
                "Order",
                "Supplier",
                "Product",
                "ConfigGroup",
                "Assembly",
                "Part",
                "CustomerRequest",
                "Requirement",
                "Design",
                "TestCase",
            },
        ),
    ],
    "cybersecurity": [
        (
            "Principal",
            {
                "Identity",
                "IAMRole",
                "IAMPolicy",
                "User",
                "ServiceAccount",
                "Maintainer",
            },
        ),
        (
            "Infrastructure",
            {
                "CloudAsset",
                "CloudService",
                "Application",
                "Library",
                "Artifact",
                "Repository",
                "ComputeInstance",
                "Database",
                "Host",
                "Subnet",
            },
        ),
        (
            "ExposureSignal",
            {
                "CVE",
                "CISA_KEV",
                "Vulnerability",
                "CrownJewel",
                "Finding",
                "Alert",
            },
        ),
    ],
    "agnostic_ent": [
        (
            "Principal",
            {
                "User",
                "Group",
                "Role",
                "Customer",
                "Entity",
                "Person",
            },
        ),
        (
            "EnterpriseAsset",
            {
                "Resource",
                "Datacenter",
                "Section",
                "Rack",
                "Server",
                "Software",
                "Service",
                "Email",
                "Phone",
                "Address",
                "Passport",
            },
        ),
        (
            "GovernanceSignal",
            {
                "Permission",
                "Policy",
                "Incident",
            },
        ),
    ],
}

# Use-case-specific supertype overrides where a use case has a specialized multi-label intersection
USE_CASE_EXTRA_OVERRIDES: dict[str, dict[str, list[str]]] = {
    "ubo-company-ownership": {
        "Company": ["LegalEntity", "HighRiskEntity"],
        "Person": ["LegalEntity", "HighRiskEntity"],
        "SanctionList": ["HighRiskEntity"],
        "Address": ["Location"],
    },
    "process-monitoring-cpa": {
        "Operation": ["WorkflowStep", "Resource"],
        "Supplier": ["Resource", "CommercialArtifact"],
        "Order": ["CommercialArtifact"],
        "IoTSensor": ["Resource"],
        "Machine": ["Resource"],
        "Process": ["WorkflowStep"],
        "Job": ["WorkflowStep"],
        "KickOff": ["WorkflowStep"],
        "Start": ["WorkflowStep"],
        "End": ["WorkflowStep"],
    },
}


def enrich_nodes_with_supertypes(database: str, use_case_id: str, nodes: list[dict[str, Any]]) -> None:
    """Attach canonical supertype `extraLabels` to every node in place."""
    overrides = USE_CASE_EXTRA_OVERRIDES.get(use_case_id)
    if overrides:
        for n in nodes:
            lbl = n["label"]
            extras = list(overrides.get(lbl, []))
            existing = list(n.get("extraLabels") or [])
            merged = list(dict.fromkeys(existing + extras))
            if merged:
                n["extraLabels"] = merged
        return

    rules = DATABASE_SUPERTYPES.get(database, [])
    for n in nodes:
        lbl = n["label"]
        extras = [st for st, members in rules if lbl in members]
        existing = list(n.get("extraLabels") or [])
        merged = list(dict.fromkeys(existing + extras))
        if merged:
            n["extraLabels"] = merged
