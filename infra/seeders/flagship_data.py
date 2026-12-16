"""Deterministic high-craft domain graph builders for all 8 Milestone-1 Flagships + 29 Milestone-2 previews.

Every dataset is pure Python data with zero randomness at runtime (deterministic IDs,
hop distances, GDS scores, RBAC redaction rules, what-if diffs, and explainability paths).
Used BOTH to seed live Neo4j Aura Business Critical databases AND to generate zero-dependency
offline JSON snapshots.
"""

from __future__ import annotations

import math
from typing import Any

from common import apply_radial_layout
from domain_ontology import enrich_nodes_with_supertypes
from m2_finserv_insurance import FINSERV_INSURANCE_BUILDERS
from m2_lifesci import LIFESCI_BUILDERS
from m2_mfg_cyber_agnostic import MFG_CYBER_AGNOSTIC_BUILDERS


def _node(
    nid: str,
    label: str,
    title: str,
    props: dict[str, Any],
    *,
    role: str = "entity",
    risk: float = 0.2,
    community: int = 0,
    centrality: float = 0.35,
    on_critical_path: bool = False,
    highlight_color: str | None = None,
    extra_labels: list[str] | None = None,
) -> dict[str, Any]:
    node: dict[str, Any] = {
        "id": nid,
        "label": label,
        "title": title,
        "role": role,
        "risk": round(risk, 3),
        "community": community,
        "centrality": round(centrality, 3),
        "onCriticalPath": on_critical_path,
        "highlightColor": highlight_color,
        "properties": props,
    }
    if extra_labels:
        node["extraLabels"] = extra_labels
    return node


def _edge(
    eid: str,
    source: str,
    target: str,
    rel_type: str,
    props: dict[str, Any] | None = None,
    *,
    on_critical_path: bool = False,
    weight: float = 1.0,
) -> dict[str, Any]:
    return {
        "id": eid,
        "source": source,
        "target": target,
        "type": rel_type,
        "properties": props or {},
        "onCriticalPath": on_critical_path,
        "weight": weight,
    }


def build_ubo_company_ownership() -> dict[str, Any]:
    nodes = [
        _node("co_meridian", "Company", "Meridian Trade Bank", {"jurisdiction": "CH", "lei": "549300MERID01", "tier": "Target Entity"}, role="root", risk=0.45, community=0, centrality=0.92, on_critical_path=True),
        _node("co_nordic", "Company", "Nordic Logistics AB", {"jurisdiction": "SE", "lei": "549300NORDI02", "status": "Active"}, role="entity", risk=0.35, community=0, centrality=0.56, on_critical_path=True),
        _node("co_helvetia", "Company", "Helvetia Capital AG", {"jurisdiction": "CH", "lei": "549300HELVE03", "status": "Active"}, role="entity", risk=0.62, community=1, centrality=0.71, on_critical_path=True),
        _node("co_solaris", "Company", "Solaris Equity LP", {"jurisdiction": "LU", "lei": "549300SOLAR04", "status": "Active"}, role="entity", risk=0.58, community=1, centrality=0.64, on_critical_path=True),
        _node("co_apex_shell", "Company", "Apex Holdings Ltd", {"jurisdiction": "KY", "shellRisk": "High", "incorporated": "2023-04"}, role="alert", risk=0.94, community=2, centrality=0.88, on_critical_path=True),
        _node("co_baltic_spv", "Company", "Baltic Maritime SPV", {"jurisdiction": "CY", "shellRisk": "Elevated", "incorporated": "2022-11"}, role="alert", risk=0.86, community=2, centrality=0.74, on_critical_path=True),
        _node("co_veridian", "Company", "Veridian Trust Corp", {"jurisdiction": "SG", "status": "Nominee"}, role="entity", risk=0.51, community=1, centrality=0.49),
        _node("co_kestrel", "Company", "Kestrel Fund II", {"jurisdiction": "IE", "status": "Regulated"}, role="entity", risk=0.18, community=0, centrality=0.38),
        _node("co_orion", "Company", "Orion Industrial GmbH", {"jurisdiction": "DE", "status": "Subsidiary"}, role="entity", risk=0.22, community=0, centrality=0.31),
        _node("co_caspian", "Company", "Caspian Energy Trading", {"jurisdiction": "AE", "shellRisk": "High"}, role="alert", risk=0.91, community=2, centrality=0.69, on_critical_path=True),
        _node("p_viktor", "Person", "Viktor Sokolov", {"nationality": "RU/CY", "pepStatus": "PEP-Tier1", "effectiveStake": "31.4%", "taxId": "CY-88412-901", "pepNotes": "OFAC Watchlist Annex IV"}, role="alert", risk=0.98, community=2, centrality=0.96, on_critical_path=True),
        _node("p_elena", "Person", "Elena Vance", {"nationality": "CH", "pepStatus": "Clear", "effectiveStake": "18.2%", "taxId": "CH-33109-442", "pepNotes": "Independent Director"}, role="entity", risk=0.21, community=0, centrality=0.45),
        _node("p_marcus", "Person", "Marcus Lindholm", {"nationality": "SE", "pepStatus": "Clear", "effectiveStake": "12.0%", "taxId": "SE-77201-118", "pepNotes": "Co-founder"}, role="entity", risk=0.16, community=0, centrality=0.39),
        _node("p_tariq", "Person", "Tariq Al-Mansoor", {"nationality": "AE", "pepStatus": "PEP-Tier2", "effectiveStake": "14.8%", "taxId": "AE-50922-881", "pepNotes": "Sovereign fund advisor"}, role="entity", risk=0.68, community=2, centrality=0.58),
        _node("p_claire", "Person", "Claire Moreau", {"nationality": "LU", "pepStatus": "Nominee Director", "effectiveStake": "0.0%", "taxId": "LU-19403-220", "pepNotes": "Signs for 47 offshore entities"}, role="alert", risk=0.81, community=1, centrality=0.63),
        _node("addr_cayman", "Address", "Ugland House Suite 4B, KY", {"country": "KY", "registeredEntities": 142}, role="entity", risk=0.85, community=2, centrality=0.52),
        _node("sanc_ofac", "SanctionList", "OFAC SDN Consolidated", {"authority": "US Treasury", "matchConfidence": 0.99, "listedDate": "2024-09-12"}, role="alert", risk=1.0, community=2, centrality=0.77, on_critical_path=True),
    ]
    edges = [
        _edge("e1", "co_helvetia", "co_meridian", "OWNS", {"sharePct": 42.0}, on_critical_path=True, weight=0.42),
        _edge("e2", "co_nordic", "co_meridian", "OWNS", {"sharePct": 28.0}, on_critical_path=True, weight=0.28),
        _edge("e3", "co_kestrel", "co_meridian", "OWNS", {"sharePct": 30.0}, weight=0.30),
        _edge("e4", "co_solaris", "co_helvetia", "OWNS", {"sharePct": 55.0}, on_critical_path=True, weight=0.55),
        _edge("e5", "co_baltic_spv", "co_helvetia", "OWNS", {"sharePct": 45.0}, on_critical_path=True, weight=0.45),
        _edge("e6", "co_apex_shell", "co_solaris", "OWNS", {"sharePct": 68.0}, on_critical_path=True, weight=0.68),
        _edge("e7", "co_apex_shell", "co_baltic_spv", "OWNS", {"sharePct": 60.0}, on_critical_path=True, weight=0.60),
        _edge("e8", "co_caspian", "co_nordic", "OWNS", {"sharePct": 40.0}, on_critical_path=True, weight=0.40),
        _edge("e9", "co_apex_shell", "co_caspian", "OWNS", {"sharePct": 50.0}, on_critical_path=True, weight=0.50),
        _edge("e10", "p_viktor", "co_apex_shell", "CONTROLS", {"sharePct": 78.0, "votingPower": "100%"}, on_critical_path=True, weight=0.78),
        _edge("e11", "p_viktor", "co_baltic_spv", "OWNS", {"sharePct": 22.0}, on_critical_path=True, weight=0.22),
        _edge("e12", "p_elena", "co_kestrel", "OWNS", {"sharePct": 61.0}, weight=0.61),
        _edge("e13", "p_marcus", "co_nordic", "OWNS", {"sharePct": 43.0}, weight=0.43),
        _edge("e14", "p_tariq", "co_veridian", "OWNS", {"sharePct": 85.0}, weight=0.85),
        _edge("e15", "co_veridian", "co_solaris", "OWNS", {"sharePct": 32.0}, weight=0.32),
        _edge("e16", "p_claire", "co_apex_shell", "DIRECTOR_OF", {"appointed": "2023-04"}, weight=0.4),
        _edge("e17", "p_claire", "co_solaris", "DIRECTOR_OF", {"appointed": "2022-08"}, weight=0.4),
        _edge("e18", "co_apex_shell", "addr_cayman", "REGISTERED_AT", {}, weight=0.5),
        _edge("e19", "co_caspian", "addr_cayman", "REGISTERED_AT", {}, weight=0.5),
        _edge("e20", "co_meridian", "co_orion", "OWNS", {"sharePct": 100.0}, weight=1.0),
        _edge("e21", "p_viktor", "sanc_ofac", "SANCTION_MATCH", {"score": 0.99}, on_critical_path=True, weight=1.0),
    ]
    apply_radial_layout(nodes, edges, "co_meridian")
    return {
        "rootId": "co_meridian",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["co_meridian", "co_helvetia", "co_solaris", "co_apex_shell", "p_viktor", "sanc_ofac"],
        "explainabilitySummary": "Viktor Sokolov holds 31.4% effective ownership of Meridian Trade Bank across 3 split shell chains (Helvetia -> Solaris -> Apex: 15.7%, Helvetia -> Baltic SPV -> Apex: 11.3%, Nordic -> Caspian -> Apex: 4.4%), breaching the 25% EU AMLD6 UBO threshold.",
        "telemetry": {"dbHits": 184, "rows": 14, "elapsedMs": 11.4, "sqlJoins": 7, "sqlMs": 4820, "sqlDbHits": 1940000},
        "personas": {
            "compliance_officer": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full UBO compliance view: tax IDs, PEP annotations, and OFAC match visible."},
            "risk_analyst": {
                "redactedProperties": {
                    "p_viktor": ["taxId", "pepNotes"],
                    "p_elena": ["taxId", "pepNotes"],
                    "p_marcus": ["taxId", "pepNotes"],
                    "p_tariq": ["taxId", "pepNotes"],
                    "p_claire": ["taxId", "pepNotes"],
                },
                "prunedNodeIds": [],
                "summary": "Neo4j RBAC DENY READ {taxId, pepNotes} ON NODES Person — 5 person nodes partially redacted in-engine.",
            },
        },
        "whatIf": {
            "title": "Sanction Apex Holdings Ltd (KY)",
            "description": "Simulate immediate OFAC designation of Apex Holdings Ltd and trace downstream contagion across Meridian Trade Bank and Nordic Logistics AB.",
            "affectedNodeIds": ["co_apex_shell", "co_solaris", "co_baltic_spv", "co_caspian", "co_helvetia", "co_nordic", "co_meridian"],
            "metricDelta": "7 entities flagged · €412M credit exposure frozen in 8ms",
        },
        "gds": {
            "algorithm": "PageRank + Weakly Connected Components (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Viktor Sokolov (PageRank 0.96) controls 3 convergent shell tiers",
                "Apex Holdings Ltd (PageRank 0.88) acts as primary opacity chokepoint",
                "Claire Moreau bridges 2 separate holding structures via nominee directorship",
            ],
        },
    }


def build_account_takeover_fraud() -> dict[str, Any]:
    nodes = [
        _node("acct_9941", "Account", "Acct #9941 (Victim)", {"balance": "$184,200", "tier": "Private Banking", "status": "ATO Alert"}, role="root", risk=0.92, community=0, centrality=0.90, on_critical_path=True),
        _node("cust_sarah", "Customer", "Sarah Jenkins", {"email": "s.jenkins@veridian.io", "phone": "+1-415-555-0192", "ssn": "XXX-XX-4821", "segment": "HNW"}, role="entity", risk=0.35, community=0, centrality=0.52),
        _node("dev_d774", "Device", "Device D-774 (Android Emulator)", {"fingerprint": "fp_99f1c02a", "os": "Android 14 / Rooted", "accountsSeen": 6}, role="alert", risk=0.97, community=1, centrality=0.95, on_critical_path=True),
        _node("ip_185", "IP", "IP 185.220.101.44", {"ipAddress": "185.220.101.44", "asn": "TOR Exit / Frankfurt", "velocity1h": 19}, role="alert", risk=0.94, community=1, centrality=0.86, on_critical_path=True),
        _node("tx_wire1", "Transaction", "Wire $48,500 -> Mule A", {"amount": 48500, "channel": "Instant SEPA", "timestamp": "02:14:09 UTC"}, role="alert", risk=0.96, community=1, centrality=0.78, on_critical_path=True),
        _node("tx_wire2", "Transaction", "Wire $46,900 -> Mule B", {"amount": 46900, "channel": "Instant SEPA", "timestamp": "02:15:41 UTC"}, role="alert", risk=0.93, community=1, centrality=0.74, on_critical_path=True),
        _node("tx_legit", "Transaction", "Payroll Direct Deposit", {"amount": 12400, "channel": "ACH", "timestamp": "Yesterday"}, role="entity", risk=0.05, community=0, centrality=0.22),
        _node("acct_mule1", "Account", "Mule Acct #4402", {"balance": "$48,500", "openedDaysAgo": 4, "kycRisk": "High"}, role="alert", risk=0.95, community=1, centrality=0.84, on_critical_path=True),
        _node("acct_mule2", "Account", "Mule Acct #4409", {"balance": "$46,900", "openedDaysAgo": 6, "kycRisk": "High"}, role="alert", risk=0.91, community=1, centrality=0.79, on_critical_path=True),
        _node("acct_v2", "Account", "Acct #7712 (Victim 2)", {"balance": "$92,000", "tier": "Retail Plus", "status": "ATO Alert"}, role="alert", risk=0.88, community=1, centrality=0.71),
        _node("cust_david", "Customer", "David Chen", {"email": "d.chen@pacific.co", "phone": "+1-206-555-0144", "ssn": "XXX-XX-7710", "segment": "Retail"}, role="entity", risk=0.31, community=0, centrality=0.39),
        _node("cust_mule1", "Customer", "Alexei Petrov (Synthetic)", {"email": "a.petrov99@proton.me", "phone": "+371-555-8821", "ssn": "XXX-XX-0019", "segment": "Synthetic ID"}, role="alert", risk=0.96, community=1, centrality=0.76),
        _node("cust_mule2", "Customer", "Nadia Koval (Synthetic)", {"email": "n.koval88@proton.me", "phone": "+371-555-8822", "ssn": "XXX-XX-0024", "segment": "Synthetic ID"}, role="alert", risk=0.92, community=1, centrality=0.68),
        _node("crypto_exit", "Wallet", "0x7F9c...44aB (Mixer Exit)", {"chain": "Ethereum", "totalInflow": "$312,000", "label": "High-Risk Exchange"}, role="alert", risk=0.99, community=2, centrality=0.91, on_critical_path=True),
        _node("dev_clean", "Device", "Sarah's iPhone 16 Pro", {"fingerprint": "fp_clean_001", "os": "iOS 18.4", "accountsSeen": 1}, role="entity", risk=0.04, community=0, centrality=0.25),
        _node("loc_sf", "Location", "San Francisco, US", {"usual": True}, role="entity", risk=0.08, community=0, centrality=0.20),
        _node("evt_auth1", "Authentication", "Login #AUTH-991 (02:13:51)", {"createdAt": "2026-02-14T02:13:51Z", "mfaBypass": True}, role="alert", risk=0.95, community=1, centrality=0.82),
        _node("evt_email1", "ChangeEmail", "ChangeEmail (02:14:02)", {"createdAt": "2026-02-14T02:14:02Z", "deltaSec": 11}, role="alert", risk=0.96, community=1, centrality=0.80),
        _node("evt_ext1", "AddExternalAccount", "AddExternalAccount (02:14:08)", {"createdAt": "2026-02-14T02:14:08Z", "deltaSec": 6}, role="alert", risk=0.97, community=1, centrality=0.83),
    ]
    edges = [
        _edge("e1", "cust_sarah", "acct_9941", "OWNS", {}, weight=1.0),
        _edge("e1b", "cust_sarah", "evt_auth1", "CONNECTS", {}, weight=1.0),
        _edge("e1c", "evt_auth1", "evt_email1", "NEXT", {"deltaSec": 11}, weight=1.0),
        _edge("e1d", "evt_email1", "evt_ext1", "NEXT", {"deltaSec": 6}, weight=1.0),
        _edge("e2", "acct_9941", "dev_clean", "LOGGED_IN_WITH", {"trusted": True}, weight=0.4),
        _edge("e3", "dev_clean", "loc_sf", "LOCATED_IN", {}, weight=0.3),
        _edge("e4", "acct_9941", "dev_d774", "LOGGED_IN_WITH", {"anomaly": "New Rooted Device"}, on_critical_path=True, weight=1.0),
        _edge("e5", "dev_d774", "ip_185", "CONNECTED_FROM", {"geoJumpKm": 9140}, on_critical_path=True, weight=1.0),
        _edge("e6", "acct_9941", "tx_wire1", "INITIATED", {"secAfterLogin": 18}, on_critical_path=True, weight=1.0),
        _edge("e7", "acct_9941", "tx_wire2", "INITIATED", {"secAfterLogin": 110}, on_critical_path=True, weight=1.0),
        _edge("e8", "tx_wire1", "acct_mule1", "CREDITED_TO", {}, on_critical_path=True, weight=1.0),
        _edge("e9", "tx_wire2", "acct_mule2", "CREDITED_TO", {}, on_critical_path=True, weight=1.0),
        _edge("e10", "acct_mule1", "dev_d774", "LOGGED_IN_WITH", {"sharedDevice": True}, on_critical_path=True, weight=1.0),
        _edge("e11", "acct_mule2", "ip_185", "CONNECTED_FROM", {"sharedIp": True}, on_critical_path=True, weight=0.9),
        _edge("e12", "acct_v2", "dev_d774", "LOGGED_IN_WITH", {"sharedDevice": True}, weight=0.9),
        _edge("e13", "cust_david", "acct_v2", "OWNS", {}, weight=0.5),
        _edge("e14", "cust_mule1", "acct_mule1", "OWNS", {}, weight=0.8),
        _edge("e15", "cust_mule2", "acct_mule2", "OWNS", {}, weight=0.8),
        _edge("e16", "acct_mule1", "crypto_exit", "CASHED_OUT_TO", {"minutesAfterCredit": 6}, on_critical_path=True, weight=1.0),
        _edge("e17", "acct_mule2", "crypto_exit", "CASHED_OUT_TO", {"minutesAfterCredit": 9}, on_critical_path=True, weight=1.0),
        _edge("e18", "tx_legit", "acct_9941", "CREDITED_TO", {}, weight=0.2),
    ]
    apply_radial_layout(nodes, edges, "acct_9941")
    return {
        "rootId": "acct_9941",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["acct_9941", "dev_d774", "ip_185", "acct_mule2", "crypto_exit"],
        "explainabilitySummary": "18 seconds after an anomalous login from rooted emulator Device D-774 (Frankfurt TOR exit), $95,400 was split across 2 synthetic mule accounts sharing the exact same emulator and cashed out to crypto mixer 0x7F9c...44aB.",
        "telemetry": {"dbHits": 142, "rows": 18, "elapsedMs": 7.8, "sqlJoins": 6, "sqlMs": 3150, "sqlDbHits": 1120000},
        "personas": {
            "aml_investigator": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full AML investigator view: customer PII, phone numbers, and raw TOR IP addresses exposed for SAR filing."},
            "fraud_tier1": {
                "redactedProperties": {
                    "cust_sarah": ["email", "phone", "ssn"],
                    "cust_david": ["email", "phone", "ssn"],
                    "cust_mule1": ["email", "phone", "ssn"],
                    "cust_mule2": ["email", "phone", "ssn"],
                    "ip_185": ["ipAddress"],
                },
                "prunedNodeIds": [],
                "summary": "Neo4j RBAC DENY READ {email, phone, ssn, ipAddress} — graph topology intact while PII is masked at the Bolt layer.",
            },
        },
        "whatIf": {
            "title": "Quarantine Device D-774 & Freeze Connected Mules",
            "description": "Block Device D-774 at the login gateway and measure how many compromised accounts and pending cash-outs are intercepted.",
            "affectedNodeIds": ["dev_d774", "acct_9941", "acct_v2", "acct_mule1", "acct_mule2", "tx_wire1", "tx_wire2"],
            "metricDelta": "$95,400 outflow halted · 2 victim accounts + 2 mule accounts isolated",
        },
        "gds": {
            "algorithm": "Louvain Community Detection + FastRP Embeddings (AGA .stream())",
            "highlightMetric": "community",
            "topFindings": [
                "Louvain Cluster #1 isolates a 9-node ATO ring with modularity 0.87",
                "Device D-774 carries the highest betweenness centrality (0.95) across victims and mules",
                "FastRP cosine similarity links Mule Acct #4402 & #4409 at 0.94 before cash-out",
            ],
        },
    }


def build_claims_fraud() -> dict[str, Any]:
    nodes = [
        _node("clm_8821", "Claim", "Claim #CLM-8821 ($42,800)", {"lossType": "Staged Rear-End", "claimAmount": 42800, "siuFlag": "CONFIRMED-RING", "ringRiskScore": 0.96}, role="root", risk=0.96, community=0, centrality=0.91, on_critical_path=True),
        _node("clm_8904", "Claim", "Claim #CLM-8904 ($38,200)", {"lossType": "Intersection T-Bone", "claimAmount": 38200, "siuFlag": "SUSPECT-RING", "ringRiskScore": 0.92}, role="alert", risk=0.92, community=0, centrality=0.84, on_critical_path=True),
        _node("clm_9012", "Claim", "Claim #CLM-9012 ($31,500)", {"lossType": "Parking Lot Whiplash", "claimAmount": 31500, "siuFlag": "SUSPECT-RING", "ringRiskScore": 0.89}, role="alert", risk=0.89, community=0, centrality=0.77),
        _node("clm_clean", "Claim", "Claim #CLM-9105 ($3,400)", {"lossType": "Hail Glass Damage", "claimAmount": 3400, "siuFlag": "CLEAR", "ringRiskScore": 0.08}, role="entity", risk=0.08, community=2, centrality=0.19),
        _node("per_marco", "Claimant", "Marco Bellini", {"role": "Driver (Claim 8821) / Passenger (Claim 8904)", "ssn": "XXX-XX-9104", "siuFlag": "REPEAT-ACTOR", "ringRiskScore": 0.94}, role="alert", risk=0.94, community=0, centrality=0.89, on_critical_path=True),
        _node("per_diana", "Claimant", "Diana Cross", {"role": "Passenger (Claim 8821) / Driver (Claim 9012)", "ssn": "XXX-XX-3381", "siuFlag": "REPEAT-ACTOR", "ringRiskScore": 0.91}, role="alert", risk=0.91, community=0, centrality=0.83, on_critical_path=True),
        _node("per_kevin", "Claimant", "Kevin Okafor", {"role": "Witness (Claim 8821 & 8904)", "ssn": "XXX-XX-6620", "siuFlag": "COACHED-WITNESS", "ringRiskScore": 0.86}, role="alert", risk=0.86, community=0, centrality=0.74),
        _node("per_clean", "Claimant", "Hannah Lind", {"role": "Policyholder", "ssn": "XXX-XX-1122", "siuFlag": "CLEAR", "ringRiskScore": 0.05}, role="entity", risk=0.05, community=2, centrality=0.16),
        _node("med_vance", "MedicalProfessional", "Dr. Julian Vance (Apex Rehab)", {"specialty": "Chiropractic", "avgBilling": "$14,200/claim", "siuFlag": "BILLING-MILL", "ringRiskScore": 0.97}, role="alert", risk=0.97, community=1, centrality=0.95, on_critical_path=True),
        _node("law_sterling", "Attorney", "Sterling & Cole LLP", {"casesWithClinic": 29, "winSettlementRate": "91%"}, role="alert", risk=0.93, community=1, centrality=0.90, on_critical_path=True),
        _node("shop_metro", "RepairShop", "Metro Collision Center", {"inflatedPartsRatio": "2.6x", "city": "Newark, NJ"}, role="alert", risk=0.85, community=1, centrality=0.72),
        _node("veh_1", "Vehicle", "2019 Honda Accord (VIN ...881A)", {"titleStatus": "Salvage Rebuilt", "priorAccidents": 3}, role="alert", risk=0.82, community=0, centrality=0.61),
        _node("veh_2", "Vehicle", "2020 Toyota Camry (VIN ...442C)", {"titleStatus": "Clean", "priorAccidents": 2}, role="entity", risk=0.58, community=0, centrality=0.48),
        _node("phone_shared", "Phone", "+1-973-555-0188 (Burner)", {"linkedClaimants": 3}, role="alert", risk=0.90, community=0, centrality=0.71),
        _node("addr_shared", "Address", "412 Broad St Apt 3C, Newark", {"linkedParties": 3}, role="entity", risk=0.76, community=0, centrality=0.59),
    ]
    edges = [
        _edge("e1", "per_marco", "clm_8821", "DRIVER_IN", {}, on_critical_path=True),
        _edge("e2", "per_diana", "clm_8821", "PASSENGER_IN", {}, on_critical_path=True),
        _edge("e3", "per_kevin", "clm_8821", "WITNESS_IN", {}),
        _edge("e4", "per_marco", "clm_8904", "PASSENGER_IN", {"roleFlip": True}, on_critical_path=True),
        _edge("e5", "per_kevin", "clm_8904", "WITNESS_IN", {}),
        _edge("e6", "per_diana", "clm_9012", "DRIVER_IN", {"roleFlip": True}),
        _edge("e7", "clm_8821", "med_vance", "TREATED_BY", {"billed": 14800}, on_critical_path=True),
        _edge("e8", "clm_8904", "med_vance", "TREATED_BY", {"billed": 13900}, on_critical_path=True),
        _edge("e9", "clm_9012", "med_vance", "TREATED_BY", {"billed": 13100}),
        _edge("e10", "clm_8821", "law_sterling", "REPRESENTED_BY", {}, on_critical_path=True),
        _edge("e11", "clm_8904", "law_sterling", "REPRESENTED_BY", {}, on_critical_path=True),
        _edge("e12", "clm_9012", "law_sterling", "REPRESENTED_BY", {}),
        _edge("e13", "clm_8821", "shop_metro", "REPAIRED_AT", {"estimate": 16200}),
        _edge("e14", "clm_8904", "shop_metro", "REPAIRED_AT", {"estimate": 14900}),
        _edge("e15", "clm_8821", "veh_1", "INVOLVED_VEHICLE", {}),
        _edge("e16", "clm_8904", "veh_1", "INVOLVED_VEHICLE", {"repeatSalvage": True}),
        _edge("e17", "clm_9012", "veh_2", "INVOLVED_VEHICLE", {}),
        _edge("e18", "per_marco", "phone_shared", "USES_PHONE", {}),
        _edge("e19", "per_diana", "phone_shared", "USES_PHONE", {}),
        _edge("e20", "per_marco", "addr_shared", "LIVES_AT", {}),
        _edge("e21", "per_kevin", "addr_shared", "LIVES_AT", {}),
        _edge("e22", "per_clean", "clm_clean", "DRIVER_IN", {}),
    ]
    apply_radial_layout(nodes, edges, "clm_8821")
    return {
        "rootId": "clm_8821",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["med_vance", "clm_8821", "per_marco", "clm_8904", "law_sterling"],
        "explainabilitySummary": "Three staged-collision claims totaling $112,500 flip driver/passenger roles between Marco Bellini & Diana Cross, reuse salvage vehicle VIN ...881A, and funnel every bodily-injury claim to Dr. Julian Vance and Sterling & Cole LLP.",
        "telemetry": {"dbHits": 168, "rows": 15, "elapsedMs": 9.2, "sqlJoins": 7, "sqlMs": 3890, "sqlDbHits": 1460000},
        "personas": {
            "siu_investigator": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "SIU Lead view: ringRiskScore, siuFlag, and SSN markers exposed for fraud referral."},
            "claims_adjuster": {
                "redactedProperties": {
                    "clm_8821": ["siuFlag", "ringRiskScore"],
                    "clm_8904": ["siuFlag", "ringRiskScore"],
                    "clm_9012": ["siuFlag", "ringRiskScore"],
                    "per_marco": ["siuFlag", "ringRiskScore", "ssn"],
                    "per_diana": ["siuFlag", "ringRiskScore", "ssn"],
                    "per_kevin": ["siuFlag", "ringRiskScore", "ssn"],
                    "med_vance": ["siuFlag", "ringRiskScore"],
                },
                "prunedNodeIds": [],
                "summary": "Adjuster RBAC view: confidential SIU flags & SSNs redacted in-engine to prevent tipping off suspects.",
            },
        },
        "whatIf": {
            "title": "Flag Dr. Julian Vance & Hold Associated Payouts",
            "description": "Place a Special Investigations hold on Apex Rehab Clinic and calculate total payout leakage prevented across linked claims.",
            "affectedNodeIds": ["med_vance", "clm_8821", "clm_8904", "clm_9012", "law_sterling", "shop_metro"],
            "metricDelta": "$112,500 payout leakage halted across 3 linked claims",
        },
        "gds": {
            "algorithm": "Louvain + Node Similarity (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Dr. Julian Vance (Centrality 0.95) + Sterling & Cole LLP (0.90) form the ring backbone",
                "Node Similarity scores Marco Bellini <-> Diana Cross at 0.89 via shared phone/vehicle/clinic",
                "Claim #CLM-9105 sits in isolated Louvain community #2 (verified clean)",
            ],
        },
    }


def build_unified_quality_graph() -> dict[str, Any]:
    nodes = [
        _node("comp_772", "Complaint", "Complaint #CMP-2026-772", {"severity": "Critical (FDA Class I)", "symptom": "Particulate Haze", "region": "EU-DE", "reported": "2026-11-04"}, role="root", risk=0.97, community=0, centrality=0.90, on_critical_path=True),
        _node("comp_779", "Complaint", "Complaint #CMP-2026-779", {"severity": "Critical", "symptom": "Sub-visible Particulates", "region": "US-MA", "reported": "2026-11-06"}, role="alert", risk=0.94, community=0, centrality=0.82, on_critical_path=True),
        _node("lot_041", "Batch", "Finished Lot LOT-2026-041", {"product": "CardioMab 50mg Vial", "unitsReleased": 42000, "status": "Recall Candidate"}, role="alert", risk=0.96, community=0, centrality=0.94, on_critical_path=True),
        _node("lot_042", "Batch", "Finished Lot LOT-2026-042", {"product": "CardioMab 50mg Vial", "unitsReleased": 38500, "status": "Quarantined"}, role="alert", risk=0.89, community=0, centrality=0.84, on_critical_path=True),
        _node("lot_039", "Batch", "Finished Lot LOT-2026-039", {"product": "CardioMab 50mg Vial", "unitsReleased": 40000, "status": "Released (Clean)"}, role="entity", risk=0.12, community=2, centrality=0.28),
        _node("mat_api", "Material", "API Bulk Lot API-8812", {"compound": "mAb-CM50", "assay": "99.4%"}, role="entity", risk=0.25, community=0, centrality=0.52),
        _node("mat_stopper", "Material", "Elastomer Stopper Lot EL-904", {"spec": "20mm Chlorobutyl", "leachablesPpm": 18.4, "specLimit": 5.0}, role="alert", risk=0.98, community=1, centrality=0.96, on_critical_path=True),
        _node("sup_helio", "Supplier", "HelioMed Polymers GmbH", {"site": "Basel, CH", "auditRating": "Conditional", "openCapas": 3}, role="alert", risk=0.91, community=1, centrality=0.86, on_critical_path=True),
        _node("sup_nord", "Supplier", "NordBio APIs AB", {"site": "Uppsala, SE", "auditRating": "Approved", "openCapas": 0}, role="entity", risk=0.14, community=2, centrality=0.31),
        _node("dev_409", "Deviation", "Deviation #DEV-409", {"description": "Silicone curing oven excursion (+14C)", "date": "2026-09-18"}, role="alert", risk=0.93, community=1, centrality=0.81, on_critical_path=True),
        _node("rc_oven", "RootCause", "Oven Controller Drift (+14C)", {"category": "Equipment", "verified": True}, role="alert", risk=0.95, community=1, centrality=0.85, on_critical_path=True),
        _node("capa_118", "CAPA", "CAPA #CAPA-2026-118", {"owner": "QA Engineering", "status": "Open - Overdue", "effectiveness": "Pending"}, role="alert", risk=0.88, community=1, centrality=0.76, on_critical_path=True),
        _node("line_f3", "Equipment", "Fill-Finish Line F3", {"facility": "Dublin Sterile Plant", "lastCalibration": "2026-10-01"}, role="entity", risk=0.42, community=0, centrality=0.58),
        _node("dist_eu", "Distributor", "EuroPharma ColdChain", {"pallets": 18, "countries": "DE, FR, NL"}, role="entity", risk=0.68, community=0, centrality=0.49),
        _node("dist_us", "Distributor", "McKesson Biologics US", {"pallets": 14, "countries": "US"}, role="entity", risk=0.64, community=0, centrality=0.45),
        _node("sop_204", "Document", "SOP-QA-204 Incoming Inspection", {"version": "v4.2", "gap": "Missing leachables FTIR gate"}, role="entity", risk=0.55, community=1, centrality=0.41),
    ]
    edges = [
        _edge("e1", "comp_772", "lot_041", "ABOUT", {}, on_critical_path=True),
        _edge("e2", "comp_779", "lot_042", "ABOUT", {}, on_critical_path=True),
        _edge("e3", "mat_stopper", "lot_041", "USED_IN", {"qty": 42500}, on_critical_path=True),
        _edge("e4", "mat_stopper", "lot_042", "USED_IN", {"qty": 39000}, on_critical_path=True),
        _edge("e5", "mat_api", "lot_041", "USED_IN", {}),
        _edge("e6", "mat_api", "lot_039", "USED_IN", {}),
        _edge("e7", "sup_helio", "mat_stopper", "SUPPLIES", {"po": "PO-99214"}, on_critical_path=True),
        _edge("e8", "sup_nord", "mat_api", "SUPPLIES", {}),
        _edge("e8b", "mat_stopper", "mat_api", "COMPONENT_OF", {"assembly": "Vial Kit"}),
        _edge("e9", "comp_772", "dev_409", "LINKED_TO", {}, on_critical_path=True),
        _edge("e9b", "dev_409", "rc_oven", "CAUSED_BY", {}, on_critical_path=True),
        _edge("e10", "dev_409", "capa_118", "RESOLVED_BY", {}, on_critical_path=True),
        _edge("e11", "capa_118", "sop_204", "REVISES_DOC", {}),
        _edge("e12", "lot_041", "line_f3", "PRODUCED_ON", {}),
        _edge("e13", "lot_042", "line_f3", "PRODUCED_ON", {}),
        _edge("e14", "lot_041", "dist_eu", "SHIPPED_TO", {}),
        _edge("e15", "lot_042", "dist_us", "SHIPPED_TO", {}),
    ]
    apply_radial_layout(nodes, edges, "comp_772")
    return {
        "rootId": "comp_772",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["comp_772", "dev_409", "rc_oven"],
        "explainabilitySummary": "Two transatlantic FDA Class I particulate complaints converge in 4 hops on Elastomer Stopper Lot EL-904 from HelioMed Polymers, linked directly to an unclosed curing-oven deviation (DEV-409) and overdue CAPA-2026-118.",
        "telemetry": {"dbHits": 154, "rows": 15, "elapsedMs": 8.6, "sqlJoins": 8, "sqlMs": 5410, "sqlDbHits": 2180000},
        "personas": {
            "qa_auditor": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full FDA QA Auditor view: complaints, deviations, CAPAs, and full batch genealogy visible."},
            "supplier_portal": {
                "redactedProperties": {},
                "prunedNodeIds": ["comp_772", "comp_779", "dev_409", "capa_118"],
                "summary": "Supplier Portal PBAC view: DENY MATCH on Complaint, Deviation, and CAPA nodes prunes 4 confidential QA records completely.",
            },
        },
        "whatIf": {
            "title": "Isolate Stopper Lot EL-904 & Scope Recall",
            "description": "Compute exact forward blast radius of Elastomer Stopper Lot EL-904 so only affected lots (041 & 042) are recalled while clean Lot 039 stays on market.",
            "affectedNodeIds": ["mat_stopper", "lot_041", "lot_042", "dist_eu", "dist_us", "comp_772", "comp_779"],
            "metricDelta": "80,500 vials scoped surgically · 40,000 clean vials in Lot 039 spared",
        },
        "gds": {
            "algorithm": "Betweenness Centrality + Impact Blast Radius (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Elastomer Stopper Lot EL-904 holds peak betweenness centrality (0.96) across complaints & lots",
                "Lot 039 shares API-8812 but sits outside EL-904's blast radius (zero particulate exposure)",
                "CAPA-2026-118 connects directly to SOP-QA-204 incoming inspection gap",
            ],
        },
    }


def build_patient_journey() -> dict[str, Any]:
    nodes = [
        _node("pat_01", "Patient", "Patient #P-4082", {"fullName": "Eleanor Rostova", "mrn": "MRN-8849201", "dob": "1964-03-19", "address": "142 Beacon St, Boston", "ageBand": "60-64", "cohort": "T2D High-Risk"}, role="root", risk=0.84, community=0, centrality=0.92, on_critical_path=True),
        _node("enc_1", "Encounter", "PCP Visit (Day 0)", {"setting": "Outpatient", "hba1c": 8.9, "date": "2025-02-10"}, role="entity", risk=0.45, community=0, centrality=0.68, on_critical_path=True),
        _node("dx_t2d", "Condition", "Type 2 Diabetes (ICD-10 E11.9)", {"code": "E11.9", "description": "Type 2 Diabetes", "snomed": "44054006", "severity": "Uncontrolled"}, role="entity", risk=0.62, community=0, centrality=0.76, on_critical_path=True),
        _node("rx_met", "Medication", "Metformin 1000mg BID", {"adherence": "64%", "line": "1st Line"}, role="entity", risk=0.35, community=0, centrality=0.55, on_critical_path=True),
        _node("enc_2", "Encounter", "Endocrinology Consult (Day 94)", {"setting": "Specialty", "hba1c": 9.4, "date": "2025-05-15"}, role="alert", risk=0.78, community=1, centrality=0.81, on_critical_path=True),
        _node("dx_ckd", "Condition", "CKD Stage 3a (ICD-10 N18.31)", {"code": "N18.31", "description": "CKD Stage 3a", "egfr": 52, "biomarker": "uACR 142 mg/g"}, role="alert", risk=0.89, community=1, centrality=0.88, on_critical_path=True),
        _node("rx_sglt2", "Medication", "Empagliflozin 10mg (SGLT2i)", {"adherence": "92%", "line": "Cardiorenal Escalation"}, role="entity", risk=0.22, community=1, centrality=0.73, on_critical_path=True),
        _node("enc_3", "Encounter", "ED Readmission Risk Event (Day 148)", {"setting": "Emergency", "cause": "Hyperkalemia / Volume Depletion", "preventable": True}, role="alert", risk=0.95, community=1, centrality=0.90, on_critical_path=True),
        _node("enc_4", "Encounter", "Cohort Consult (Patient #P-4119)", {"setting": "Specialty", "date": "2025-04-12"}, role="entity", risk=0.71, community=1, centrality=0.62),
        _node("lab_egfr", "LabResult", "eGFR Panel (52 -> 61 mL/min)", {"trend": "Stabilized", "postIntervention": True}, role="entity", risk=0.28, community=1, centrality=0.48),
        _node("pat_02", "Patient", "Patient #P-4119", {"fullName": "Arthur Pendelton", "mrn": "MRN-8850114", "dob": "1961-11-04", "address": "88 Newbury St, Boston", "ageBand": "60-64", "cohort": "T2D High-Risk"}, role="entity", risk=0.81, community=1, centrality=0.64),
        _node("pat_03", "Patient", "Patient #P-4205", {"fullName": "Mei-Ling Zhou", "mrn": "MRN-8851409", "dob": "1966-07-22", "address": "19 Charles St, Cambridge", "ageBand": "55-59", "cohort": "T2D Controlled"}, role="entity", risk=0.24, community=2, centrality=0.41),
        _node("trial_cardio", "ClinicalTrial", "NCT-06192241 Cardiorenal Phase III", {"status": "Recruiting", "matchScore": 0.94}, role="entity", risk=0.15, community=1, centrality=0.69),
        _node("prov_endo", "Provider", "Dr. Priya Nair (Mass General)", {"department": "Endocrinology"}, role="entity", risk=0.12, community=1, centrality=0.52),
        _node("sdoh_trans", "SDOH", "Medication Cost & Transit Barrier", {"impact": "Low Metformin Adherence"}, role="alert", risk=0.76, community=0, centrality=0.58),
    ]
    edges = [
        _edge("e1", "pat_01", "enc_1", "HAS_ENCOUNTER", {"day": 0}, on_critical_path=True),
        _edge("e2", "enc_1", "dx_t2d", "DIAGNOSED", {}, on_critical_path=True),
        _edge("e3", "enc_1", "rx_met", "PRESCRIBED", {}, on_critical_path=True),
        _edge("e4", "enc_1", "enc_2", "NEXT_ENCOUNTER", {"gapDays": 94}, on_critical_path=True),
        _edge("e5", "enc_2", "dx_ckd", "DIAGNOSED", {}, on_critical_path=True),
        _edge("e6", "enc_2", "rx_sglt2", "PRESCRIBED", {}, on_critical_path=True),
        _edge("e7", "enc_2", "enc_3", "NEXT_ENCOUNTER", {"gapDays": 54}, on_critical_path=True),
        _edge("e8", "enc_3", "lab_egfr", "PRODUCED_LAB", {}),
        _edge("e9", "enc_2", "prov_endo", "ATTENDED_BY", {}),
        _edge("e10", "pat_01", "sdoh_trans", "HAS_BARRIER", {}),
        _edge("e11", "pat_02", "enc_4", "HAS_ENCOUNTER", {}, on_critical_path=True),
        _edge("e11b", "enc_4", "dx_t2d", "DIAGNOSED", {}, on_critical_path=True),
        _edge("e12", "enc_4", "dx_ckd", "DIAGNOSED", {}, on_critical_path=True),
        _edge("e13", "pat_02", "rx_sglt2", "PRESCRIBED", {}),
        _edge("e14", "pat_01", "pat_02", "SIMILAR_TRAJECTORY", {"cosine": 0.93}, on_critical_path=True),
        _edge("e15", "pat_03", "dx_t2d", "DIAGNOSED", {}),
        _edge("e16", "pat_03", "rx_met", "PRESCRIBED", {}),
        _edge("e17", "pat_01", "trial_cardio", "ELIGIBLE_FOR", {"score": 0.94}),
        _edge("e18", "pat_02", "trial_cardio", "ELIGIBLE_FOR", {"score": 0.91}),
    ]
    apply_radial_layout(nodes, edges, "pat_01")
    return {
        "rootId": "pat_01",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["pat_01", "enc_1", "dx_t2d", "enc_4", "dx_ckd"],
        "explainabilitySummary": "Comorbidity cohort traversal connects Patient #P-4082's Type 2 Diabetes encounter through shared-condition cohort encounters (Patient #P-4119) directly to CKD Stage 3a — surfacing high-risk progression for early SGLT2i intervention.",
        "telemetry": {"dbHits": 129, "rows": 14, "elapsedMs": 7.1, "sqlJoins": 6, "sqlMs": 2940, "sqlDbHits": 980000},
        "personas": {
            "clinician_phi": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Attending Clinician view: full PHI (name, MRN, DOB, address) available for point-of-care decisions."},
            "researcher_deid": {
                "redactedProperties": {
                    "pat_01": ["fullName", "mrn", "dob", "address"],
                    "pat_02": ["fullName", "mrn", "dob", "address"],
                    "pat_03": ["fullName", "mrn", "dob", "address"],
                },
                "prunedNodeIds": [],
                "summary": "HIPAA De-Identified Researcher view: DENY READ {fullName, mrn, dob, address} strips all 4 PHI identifiers while preserving full clinical trajectory.",
            },
        },
        "whatIf": {
            "title": "Trigger Early SGLT2i Escalation at Day 30",
            "description": "Simulate moving Empagliflozin initiation from Day 94 to Day 30 across the high-risk T2D cohort.",
            "affectedNodeIds": ["pat_01", "pat_02", "rx_sglt2", "dx_ckd", "enc_3", "trial_cardio"],
            "metricDelta": "38% projected drop in 180-day ED readmission · 2 trial candidates matched",
        },
        "gds": {
            "algorithm": "FastRP + k-NN Patient Trajectory Similarity (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Patient #P-4082 and #P-4119 cluster at 0.93 cosine similarity on encounter sequences",
                "CKD Stage 3a (centrality 0.88) is the primary inflection node driving ED readmissions",
                "2 patients auto-qualify for Phase III Cardiorenal Trial NCT-06192241",
            ],
        },
    }


def build_process_monitoring_cpa() -> dict[str, Any]:
    nodes = [
        _node("st_start", "Operation", "OP-010 Battery Cell Receiving", {"durationHrs": 4.0, "slackHrs": 0.0, "station": "Bay A1"}, role="root", risk=0.30, community=0, centrality=0.74, on_critical_path=True, extra_labels=["WorkflowStep"]),
        _node("st_celltest", "Operation", "OP-020 Cell Impedance Grading", {"durationHrs": 6.5, "slackHrs": 0.0, "station": "Lab B2"}, role="entity", risk=0.45, community=0, centrality=0.81, on_critical_path=True, extra_labels=["WorkflowStep"]),
        _node("st_module", "Operation", "OP-030 Module Laser Welding", {"durationHrs": 9.0, "slackHrs": 0.0, "station": "Robot Cell W4", "oee": "78%"}, role="alert", risk=0.92, community=1, centrality=0.97, on_critical_path=True, extra_labels=["WorkflowStep"]),
        _node("st_bms", "Operation", "OP-040 BMS Firmware Flash & Thermal", {"durationHrs": 5.5, "slackHrs": 0.0, "station": "Bench T1"}, role="entity", risk=0.68, community=1, centrality=0.84, on_critical_path=True, extra_labels=["WorkflowStep"]),
        _node("st_pack", "Operation", "OP-050 Pack Enclosure & Leak Test", {"durationHrs": 7.0, "slackHrs": 0.0, "station": "Line P2"}, role="entity", risk=0.61, community=1, centrality=0.86, on_critical_path=True, extra_labels=["WorkflowStep"]),
        _node("st_eol", "Operation", "OP-060 End-of-Line HV Certification", {"durationHrs": 4.0, "slackHrs": 0.0, "station": "Bay Z9", "totalCritHrs": 36.0}, role="entity", risk=0.52, community=1, centrality=0.88, on_critical_path=True, extra_labels=["WorkflowStep"]),
        _node("st_tray", "Operation", "OP-022 Aluminum Tray CNC Milling", {"durationHrs": 5.0, "slackHrs": 4.5, "station": "CNC-07"}, role="entity", risk=0.20, community=2, centrality=0.44, extra_labels=["WorkflowStep"]),
        _node("st_cool", "Operation", "OP-032 Cooling Plate Brazing", {"durationHrs": 6.0, "slackHrs": 4.5, "station": "Furnace F2"}, role="entity", risk=0.26, community=2, centrality=0.49, extra_labels=["WorkflowStep"]),
        _node("st_harness", "Operation", "OP-035 HV Wiring Harness Prep", {"durationHrs": 3.5, "slackHrs": 6.0, "station": "Sub-Asm H1"}, role="entity", risk=0.14, community=2, centrality=0.35, extra_labels=["WorkflowStep"]),
        _node("sup_cathode", "Supplier", "KoreaCell Dynamics (Tier-1)", {"leadTimeDays": 12, "onTimePct": "84%", "delayRisk": "High"}, role="alert", risk=0.89, community=0, centrality=0.72),
        _node("sup_laser", "Supplier", "OptiWeld Optics GmbH", {"part": "Collimator Lens", "sparesOnHand": 1}, role="alert", risk=0.85, community=1, centrality=0.67),
        _node("ord_oem", "Order", "OEM Delivery #ORD-8820 (240 Packs)", {"slaDeadline": "2026-12-20", "penaltyPerDay": "$85,000"}, role="alert", risk=0.82, community=1, centrality=0.79, on_critical_path=True),
        _node("sensor_w4", "IoTSensor", "Thermal Cam W4-IR02", {"tempC": 81.4, "thresholdC": 75.0, "status": "Warning"}, role="alert", risk=0.91, community=1, centrality=0.63),
        _node("proc_prod3", "Process", "Process Prod3 (EV Pack Line)", {"process_id": "Prod3", "status": "Active"}, role="entity", risk=0.58, community=0, centrality=0.76, extra_labels=["WorkflowStep"]),
        _node("job_weld", "Job", "Job #J-301 Laser Weld Queue", {"status": "InProgress", "duration": 9.0, "completion_progress": 0.25}, role="alert", risk=0.90, community=1, centrality=0.82, extra_labels=["WorkflowStep"]),
        _node("job_pack", "Job", "Job #J-302 Pack Seal Queue", {"status": "Queued", "duration": 7.0, "completion_progress": 0.0}, role="entity", risk=0.72, community=1, centrality=0.75, extra_labels=["WorkflowStep"]),
    ]
    edges = [
        _edge("e1", "st_start", "st_celltest", "PRECEDES", {"hours": 4.0}, on_critical_path=True, weight=4.0),
        _edge("e2", "st_celltest", "st_module", "PRECEDES", {"hours": 6.5}, on_critical_path=True, weight=6.5),
        _edge("e3", "st_module", "st_bms", "PRECEDES", {"hours": 9.0}, on_critical_path=True, weight=9.0),
        _edge("e4", "st_bms", "st_pack", "PRECEDES", {"hours": 5.5}, on_critical_path=True, weight=5.5),
        _edge("e5", "st_pack", "st_eol", "PRECEDES", {"hours": 7.0}, on_critical_path=True, weight=7.0),
        _edge("e6", "st_eol", "ord_oem", "FULFILLS", {"hours": 4.0}, on_critical_path=True, weight=4.0),
        _edge("e7", "st_start", "st_tray", "PRECEDES", {"hours": 4.0}, weight=4.0),
        _edge("e8", "st_tray", "st_cool", "PRECEDES", {"hours": 5.0}, weight=5.0),
        _edge("e9", "st_cool", "st_pack", "PRECEDES", {"hours": 6.0}, weight=6.0),
        _edge("e10", "st_celltest", "st_harness", "PRECEDES", {"hours": 3.5}, weight=3.5),
        _edge("e11", "st_harness", "st_bms", "PRECEDES", {"hours": 3.5}, weight=3.5),
        _edge("e12", "sup_cathode", "st_start", "SUPPLIES", {"bufferHrs": 8}, weight=1.0),
        _edge("e13", "sup_laser", "st_module", "MAINTAINS", {"spares": 1}, weight=1.0),
        _edge("e14", "sensor_w4", "st_module", "MONITORS", {"alert": "Overtemp"}, weight=1.0),
        _edge("e15", "job_weld", "proc_prod3", "IS_INSTANCE_OF", {}, weight=1.0),
        _edge("e16", "job_weld", "job_pack", "DEPENDS_ON", {"duration": 9.0}, weight=9.0),
        _edge("e17", "job_pack", "st_eol", "WAITS", {"duration": 7.0}, weight=7.0),
    ]
    apply_radial_layout(nodes, edges, "st_start")
    return {
        "rootId": "st_start",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["st_start", "st_celltest", "st_module", "st_bms", "st_pack", "st_eol", "ord_oem"],
        "explainabilitySummary": "DAG Longest Path identifies a zero-slack 36.0h Critical Path running straight through OP-030 Module Laser Welding (currently flagging an 81.4C thermal warning), while Aluminum Tray Milling has 4.5h of spare float.",
        "telemetry": {"dbHits": 112, "rows": 13, "elapsedMs": 6.4, "sqlJoins": 6, "sqlMs": 2610, "sqlDbHits": 890000},
        "personas": {
            "plant_director": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Plant Director view: full SLA penalty ($85k/day), OEE, and live IoT telemetry."},
            "line_supervisor": {
                "redactedProperties": {"ord_oem": ["penaltyPerDay"]},
                "prunedNodeIds": [],
                "summary": "Line Supervisor view: commercial SLA penalties redacted while critical-path slack and IoT warnings stay live.",
            },
        },
        "whatIf": {
            "title": "Simulate +6h Delay on OP-030 Laser Welding (Rollback-Safe)",
            "description": "Compute real-time Critical Path slip via parameterized Cypher (zero DB writes) when Robot Cell W4 requires an emergency lens swap.",
            "affectedNodeIds": ["st_module", "st_bms", "st_pack", "st_eol", "ord_oem", "sensor_w4"],
            "metricDelta": "Critical path slips 36.0h -> 42.0h · $85,000 OEM SLA penalty triggered",
        },
        "gds": {
            "algorithm": "DAG Longest Path (Critical Path Analysis — AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Critical Path spans 6 zero-slack operations totaling 36.0 hours",
                "OP-030 Module Laser Welding has the highest bottleneck score (0.97) with only 1 spare optic",
                "Parallel branch OP-022 -> OP-032 holds 4.5h float and can absorb minor delays",
            ],
        },
    }


def build_attack_path_analysis() -> dict[str, Any]:
    nodes = [
        _node("ep_internet", "Endpoint", "Public Ingress ALB (443)", {"exposure": "Internet-Facing", "waf": "Bypassed via SSRF", "zone": "DMZ"}, role="root", risk=0.95, community=0, centrality=0.92, on_critical_path=True),
        _node("ci_api", "ComputeInstance", "pod-payments-api-03", {"ownerTeam": "team-alpha", "region": "eu-west", "os": "Alpine 3.20"}, role="alert", risk=0.93, community=0, centrality=0.89, on_critical_path=True),
        _node("cve_44102", "CVE", "CVE-2025-44102 (CVSS 9.8)", {"vector": "Remote SSRF -> IMDSv1", "kevListed": True, "patchAvailable": True}, role="alert", risk=0.99, community=0, centrality=0.95, on_critical_path=True),
        _node("id_svc", "Identity", "role/eks-payments-worker", {"type": "IAM Role", "mfa": False, "lastRotatedDays": 412}, role="alert", risk=0.91, community=1, centrality=0.87, on_critical_path=True),
        _node("pol_wildcard", "IAMPolicy", "Policy: S3-KMS-ReadWildcard", {"effect": "Allow", "action": "sts:AssumeRole + kms:Decrypt", "resource": "*"}, role="alert", risk=0.96, community=1, centrality=0.93, on_critical_path=True),
        _node("ci_bastion", "ComputeInstance", "ec2-prod-bastion-01", {"ownerTeam": "team-alpha", "region": "eu-west", "sshOpen": True}, role="entity", risk=0.72, community=1, centrality=0.66),
        _node("ci_analytics", "ComputeInstance", "ec2-bi-spark-07", {"ownerTeam": "team-beta", "region": "us-east", "os": "Ubuntu 24.04"}, role="entity", risk=0.58, community=2, centrality=0.54),
        _node("ci_hr", "ComputeInstance", "ec2-hr-payroll-02", {"ownerTeam": "team-gamma", "region": "us-east", "os": "RHEL 9"}, role="entity", risk=0.64, community=2, centrality=0.51),
        _node("id_admin", "Identity", "role/prod-data-admin", {"type": "Cross-Account Role", "privileged": True}, role="alert", risk=0.97, community=1, centrality=0.94, on_critical_path=True),
        _node("cs_vault", "CloudService", "Crown Jewel: Production KMS & Card Vault", {"tier": "Tier-0 Crown Jewel", "records": "14.2M PAN Tokens", "encryption": "KMS CMK"}, role="alert", risk=1.0, community=1, centrality=0.98, on_critical_path=True),
        _node("cs_logs", "CloudService", "S3 Audit Lake (Immutable)", {"tier": "Tier-1", "objectLock": True}, role="entity", risk=0.22, community=2, centrality=0.35),
        _node("cve_low", "CVE", "CVE-2024-11902 (CVSS 4.3)", {"vector": "Local DoS", "kevListed": False}, role="entity", risk=0.25, community=2, centrality=0.24),
        _node("ep_vpn", "Endpoint", "Corporate WireGuard VPN", {"exposure": "MFA Enforced", "zone": "Internal"}, role="entity", risk=0.18, community=2, centrality=0.38),
    ]
    edges = [
        _edge("e1", "ep_internet", "ci_api", "ROUTES_TO", {"port": 443}, on_critical_path=True),
        _edge("e2", "ci_api", "cve_44102", "VULNERABLE_TO", {"cvss": 9.8}, on_critical_path=True),
        _edge("e3", "ci_api", "id_svc", "RUNS_AS", {"imds": "v1"}, on_critical_path=True),
        _edge("e4", "id_svc", "pol_wildcard", "HAS_POLICY", {}, on_critical_path=True),
        _edge("e5", "pol_wildcard", "id_admin", "ALLOWS_ASSUME", {"escalation": "Lateral Privilege Jump"}, on_critical_path=True),
        _edge("e6", "id_admin", "cs_vault", "CAN_DECRYPT", {"scope": "All CMKs"}, on_critical_path=True),
        _edge("e7", "ep_vpn", "ci_bastion", "ROUTES_TO", {}),
        _edge("e8", "ci_bastion", "id_svc", "RUNS_AS", {}),
        _edge("e9", "ci_analytics", "cve_low", "VULNERABLE_TO", {"cvss": 4.3}),
        _edge("e10", "ci_analytics", "cs_logs", "READS_FROM", {}),
        _edge("e11", "ci_hr", "id_admin", "TRUSTS_ROLE", {}),
        _edge("e12", "ci_hr", "cs_vault", "WRITES_TO", {}),
    ]
    apply_radial_layout(nodes, edges, "ep_internet")
    return {
        "rootId": "ep_internet",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["ep_internet", "ci_api", "id_svc", "pol_wildcard", "id_admin", "cs_vault"],
        "explainabilitySummary": "A single 6-hop toxic combination chains Public Ingress -> pod-payments-api-03 (CVE-2025-44102) -> IMDSv1 role hijack -> wildcard sts:AssumeRole -> Tier-0 Card Vault KMS decrypt.",
        "telemetry": {"dbHits": 136, "rows": 13, "elapsedMs": 6.9, "sqlJoins": 6, "sqlMs": 3420, "sqlDbHits": 1240000},
        "personas": {
            "ciso_full": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "CISO Full Estate view: all compute instances across team-alpha, team-beta, and team-gamma visible."},
            "app_owner_abac": {
                "redactedProperties": {},
                "prunedNodeIds": ["ci_analytics", "ci_hr"],
                "summary": "Neo4j 2026.06+ Native ABAC User Tags (`n.ownerTeam IN abac.native.user_tags()` = ['team-alpha']): 2 compute instances from team-beta & team-gamma pruned automatically!",
            },
        },
        "whatIf": {
            "title": "Patch CVE-2025-44102 & Enforce IMDSv2",
            "description": "Eliminate the chokepoint vulnerability on pod-payments-api-03 and recompute internet-to-Crown-Jewel reachability.",
            "affectedNodeIds": ["cve_44102", "ci_api", "id_svc", "pol_wildcard", "id_admin", "cs_vault"],
            "metricDelta": "100% of internet-to-Card-Vault attack paths severed (1 -> 0 paths)",
        },
        "gds": {
            "algorithm": "Betweenness Chokepoint + Dijkstra Attack Cost (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "CVE-2025-44102 + Policy S3-KMS-ReadWildcard carry 98% of all Crown Jewel attack flow",
                "Patching 1 CVE severs the entire toxic chain without touching legacy HR workloads",
                "CVE-2024-11902 (CVSS 4.3) has zero reachability to Tier-0 assets — safe to deprioritize",
            ],
        },
    }


def build_effective_access_analysis() -> dict[str, Any]:
    nodes = [
        _node("id_alex", "Identity", "Alex Rivera (External Contractor)", {"type": "Contractor", "clearanceLevel": "L1-External", "employeeEmail": "alex.rivera@vendor-ops.io", "expires": "2026-12-31"}, role="root", risk=0.94, community=0, centrality=0.91, on_critical_path=True),
        _node("id_priya", "Identity", "Priya Sharma (Staff SRE)", {"type": "FTE", "clearanceLevel": "L4-Prod", "employeeEmail": "priya@acme-corp.com"}, role="entity", risk=0.22, community=2, centrality=0.61),
        _node("grp_dev", "Group", "Group: G-VENDOR-DEV", {"managedBy": "Okta", "members": 48}, role="entity", risk=0.55, community=0, centrality=0.73, on_critical_path=True),
        _node("grp_platform", "Group", "Group: G-PLATFORM-READ", {"managedBy": "Entra ID", "nestedDepth": 2}, role="alert", risk=0.81, community=0, centrality=0.84, on_critical_path=True),
        _node("grp_legacy", "Group", "Group: G-LEGACY-OPS (Orphaned)", {"managedBy": "Unmanaged AD", "lastReviewed": "2022-03"}, role="alert", risk=0.95, community=1, centrality=0.92, on_critical_path=True),
        _node("role_sre", "Role", "Role: PROD-DB-ADMIN", {"privileged": True, "sodConflict": "Yes (Dev + Prod Write)"}, role="alert", risk=0.97, community=1, centrality=0.95, on_critical_path=True),
        _node("role_viewer", "Role", "Role: DOCS-VIEWER", {"privileged": False, "sodConflict": "None"}, role="entity", risk=0.10, community=2, centrality=0.31),
        _node("ent_write", "Entitlement", "GRANT WRITE + EXPORT_PII", {"scope": "Production Finance", "action": "edit"}, role="alert", risk=0.98, community=1, centrality=0.93, on_critical_path=True),
        _node("ent_read", "Entitlement", "GRANT READ_ONLY", {"scope": "Public Wiki", "action": "read"}, role="entity", risk=0.08, community=2, centrality=0.28),
        _node("res_erp", "Resource", "SAP Finance & Payroll DB", {"classification": "confidential", "soxControlled": True}, role="alert", risk=1.0, community=1, centrality=0.96, on_critical_path=True),
        _node("res_ma", "Resource", "M&A Deal Room SharePoint", {"classification": "confidential", "soxControlled": True}, role="alert", risk=0.92, community=1, centrality=0.78),
        _node("res_wiki", "Resource", "Engineering Onboarding Wiki", {"classification": "public", "soxControlled": False}, role="entity", risk=0.05, community=2, centrality=0.24),
        _node("res_sandbox", "Resource", "Dev Sandbox API", {"classification": "public", "soxControlled": False}, role="entity", risk=0.15, community=0, centrality=0.39),
    ]
    edges = [
        _edge("e1", "id_alex", "grp_dev", "MEMBER_OF", {}, on_critical_path=True),
        _edge("e2", "grp_dev", "grp_platform", "NESTED_IN", {"inherited": True}, on_critical_path=True),
        _edge("e3", "grp_platform", "grp_legacy", "NESTED_IN", {"toxicNesting": True}, on_critical_path=True),
        _edge("e4", "grp_legacy", "role_sre", "GRANTS_ROLE", {}, on_critical_path=True),
        _edge("e5", "role_sre", "ent_write", "INCLUDES", {}, on_critical_path=True),
        _edge("e6", "ent_write", "res_erp", "APPLIES_TO", {"permission": "WRITE"}, on_critical_path=True),
        _edge("e7", "ent_write", "res_ma", "APPLIES_TO", {"permission": "READ+EXPORT"}),
        _edge("e8", "grp_dev", "role_viewer", "GRANTS_ROLE", {}),
        _edge("e9", "role_viewer", "ent_read", "INCLUDES", {}),
        _edge("e10", "ent_read", "res_wiki", "APPLIES_TO", {"permission": "READ"}),
        _edge("e11", "ent_read", "res_sandbox", "APPLIES_TO", {"permission": "READ"}),
        _edge("e12", "id_priya", "role_sre", "HAS_ROLE", {"approved": True}),
    ]
    apply_radial_layout(nodes, edges, "id_alex")
    return {
        "rootId": "id_alex",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["id_alex", "grp_dev", "grp_platform", "grp_legacy", "role_sre", "ent_write", "res_erp"],
        "explainabilitySummary": "External contractor Alex Rivera inherits SOX-violating WRITE access to SAP Finance & Payroll DB through 3 levels of forgotten Entra/AD group nesting (G-VENDOR-DEV -> G-PLATFORM-READ -> orphaned G-LEGACY-OPS).",
        "telemetry": {"dbHits": 118, "rows": 13, "elapsedMs": 5.9, "sqlJoins": 7, "sqlMs": 4120, "sqlDbHits": 1620000},
        "personas": {
            "iam_auditor": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full IAM Auditor view: confidential SOX resources, clearance levels, and emails visible."},
            "contractor_restricted": {
                "redactedProperties": {
                    "id_alex": ["clearanceLevel", "employeeEmail"],
                    "id_priya": ["clearanceLevel", "employeeEmail"],
                },
                "prunedNodeIds": ["res_erp", "res_ma"],
                "summary": "PBAC Sub-Graph view (`FOR (r:Resource) WHERE r.classification = 'public'`): 2 confidential SOX resources completely pruned + identity metadata redacted.",
            },
        },
        "whatIf": {
            "title": "Break Toxic Nesting on G-LEGACY-OPS",
            "description": "Remove the unreviewed NESTED_IN edge between G-PLATFORM-READ and G-LEGACY-OPS while keeping Priya Sharma's direct SRE access intact.",
            "affectedNodeIds": ["grp_legacy", "grp_platform", "id_alex", "role_sre", "ent_write", "res_erp", "res_ma"],
            "metricDelta": "48 external contractors stripped of SOX Prod Write · 0 FTE outages",
        },
        "gds": {
            "algorithm": "PageRank + Shadow Privilege Reachability (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Orphaned group G-LEGACY-OPS (centrality 0.92) grants shadow admin rights to 48 contractors",
                "Segregation-of-Duties (SoD) violation detected on 100% of G-VENDOR-DEV members",
                "Severing 1 nested link resolves all 48 SOX audit findings instantly",
            ],
        },
    }


FLAGSHIP_BUILDERS = {
    # Original 8 Executive Highlights
    "ubo-company-ownership": build_ubo_company_ownership,
    "account-takeover-fraud": build_account_takeover_fraud,
    "claims-fraud": build_claims_fraud,
    "unified-quality-graph": build_unified_quality_graph,
    "patient-journey": build_patient_journey,
    "process-monitoring-cpa": build_process_monitoring_cpa,
    "attack-path-analysis": build_attack_path_analysis,
    "effective-access-analysis": build_effective_access_analysis,
    # Milestone 2: Remaining 29 Domain-Authentic Flagships (Total: 37/37)
    **FINSERV_INSURANCE_BUILDERS,
    **LIFESCI_BUILDERS,
    **MFG_CYBER_AGNOSTIC_BUILDERS,
}


def build_preview_graph(uc: dict[str, Any]) -> dict[str, Any]:
    """Build a crisp, domain-tailored 13-node interactive preview graph using the use case's actual labels & rels."""
    uid = uc["id"]
    industry = uc["industry"]
    labels = uc.get("labels") or ["Entity", "Asset", "Event", "Signal"]
    rels = uc.get("relationships") or ["CONNECTED_TO", "LINKED_TO", "DEPENDS_ON"]
    root_id = f"{uid}_root"
    narrative = uc.get("narrative", {})
    sql_contrast = uc.get("sqlContrast", {})
    pillars = uc.get("pillars", ["V"])
    nodes: list[dict[str, Any]] = [
        _node(
            root_id,
            labels[0],
            f"{uc['title']} Hub",
            {
                "useCase": uc["id"],
                "database": uc["database"],
                "subDomain": uc.get("subDomain", industry),
                "pillars": ", ".join(pillars),
                "kpi": f"{narrative.get('kpiValue', '')} {narrative.get('kpiLabel', '')}".strip(),
            },
            role="root",
            risk=0.65,
            community=0,
            centrality=0.92,
            on_critical_path=True,
        )
    ]
    edges: list[dict[str, Any]] = []
    for i in range(1, 13):
        lbl = labels[i % len(labels)]
        nid = f"{uid}_n{i}"
        is_alert = i in (3, 7, 11)
        on_cp = i in (3, 7, 11)
        nodes.append(
            _node(
                nid,
                lbl,
                f"{lbl} #{i:02d}",
                {
                    "domain": uc.get("subDomain", industry),
                    "score": round(0.25 + (i * 0.06) % 0.72, 2),
                    "status": "Elevated Risk" if is_alert else "Verified",
                },
                role="alert" if is_alert else "entity",
                risk=0.91 if is_alert else round(0.18 + (i * 0.07) % 0.45, 2),
                community=i % 3,
                centrality=0.88 if is_alert else round(0.28 + (i * 0.05) % 0.52, 2),
                on_critical_path=on_cp,
            )
        )
    edge_pairs = [
        (0, 1), (0, 2), (0, 3), (0, 4),
        (1, 5), (2, 6), (3, 7), (4, 8), (2, 9),
        (5, 10), (7, 11), (8, 12), (6, 7), (9, 11),
    ]
    for idx, (s_i, t_i) in enumerate(edge_pairs):
        src = nodes[s_i]["id"]
        tgt = nodes[t_i]["id"]
        on_cp = (s_i, t_i) in ((0, 3), (3, 7), (7, 11))
        edges.append(
            _edge(
                f"{uid}_e{idx}",
                src,
                tgt,
                rels[idx % len(rels)],
                {"hopOrder": idx + 1},
                on_critical_path=on_cp,
            )
        )
    seed_angle = -math.pi / 2 + (sum(ord(c) for c in uid) % 12) * 0.25
    apply_radial_layout(nodes, edges, root_id, seed_angle=seed_angle)
    sql_joins = int(sql_contrast.get("joinCount", 5))
    sql_ms = int(sql_contrast.get("estimatedSqlMs", 2150))
    return {
        "rootId": root_id,
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": [root_id, f"{uid}_n3", f"{uid}_n7", f"{uid}_n11"],
        "explainabilitySummary": narrative.get(
            "ahaMoment",
            f"Multi-hop traversal across `{uc['database']}` surfaces a 3-hop high-risk chain linking {uc['title']} Hub to {labels[11 % len(labels)]} #11.",
        ),
        "telemetry": {
            "dbHits": 94 + (len(uid) * 3),
            "rows": 13,
            "elapsedMs": round(4.8 + (len(uid) % 7) * 0.6, 1),
            "sqlJoins": sql_joins,
            "sqlMs": sql_ms,
            "sqlDbHits": sql_ms * 340,
        },
        "personas": {
            "default_reader": {"redactedProperties": {}, "prunedNodeIds": [], "summary": f"Read-only demo role on `{uc['database']}` (0 DB writes)."}
        },
        "whatIf": {
            "title": f"Isolate High-Risk Signal ({labels[11 % len(labels)]} #11)",
            "description": f"Preview impact propagation across the {uc['title']} graph without mutating AuraDB.",
            "affectedNodeIds": [f"{uid}_n3", f"{uid}_n7", f"{uid}_n11"],
            "metricDelta": "3 downstream entities quarantined in <8ms",
        },
        "gds": {
            "algorithm": ", ".join(uc.get("gdsAlgorithms") or ["Louvain Community", "PageRank"]) + " (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                f"{labels[11 % len(labels)]} #11 carries highest anomaly risk (0.91)",
                f"3 distinct communities partitioned across `{uc['database']}`",
            ],
        },
    }
