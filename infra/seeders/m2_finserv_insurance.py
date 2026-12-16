"""Hand-crafted Milestone-2 Flagship graph builders for Financial Services & Insurance (12 use cases).

Covers:
  finserv_corp (3): mutual-fund-dependency, regulatory-dependency-mapping, portfolio-diversification
  finserv_tx   (8): automated-facial-recognition, deposit-analysis, synthetic-identity-fraud,
                    transaction-ring, transaction-monitoring, ieee-cis-fraud-graphs,
                    customer-churn, mule-account-mitigation
  insurance    (1): quote-fraud
"""

from __future__ import annotations

import math
from typing import Any

from common import apply_radial_layout


def _n(
    nid: str,
    label: str,
    title: str,
    props: dict[str, Any],
    *,
    role: str = "entity",
    risk: float = 0.25,
    community: int = 0,
    centrality: float = 0.4,
    cp: bool = False,
) -> dict[str, Any]:
    return {
        "id": nid,
        "label": label,
        "title": title,
        "role": role,
        "risk": round(risk, 3),
        "community": community,
        "centrality": round(centrality, 3),
        "onCriticalPath": cp,
        "highlightColor": None,
        "properties": props,
    }


def _e(
    eid: str,
    source: str,
    target: str,
    rel_type: str,
    props: dict[str, Any] | None = None,
    *,
    cp: bool = False,
    weight: float = 1.0,
) -> dict[str, Any]:
    return {
        "id": eid,
        "source": source,
        "target": target,
        "type": rel_type,
        "properties": props or {},
        "onCriticalPath": cp,
        "weight": weight,
    }


# ---------------------------------------------------------------------------
# 1. Mutual Fund Dependency Analytics (finserv_corp)
# ---------------------------------------------------------------------------
def build_mutual_fund_dependency() -> dict[str, Any]:
    nodes = [
        _n("f_vanguard_500", "Fund", "Vanguard 500 Index (VFIAX)", {"aumUsdBn": 482.5, "expenseBps": 4, "manager": "Vanguard Group", "portfolioCode": "VF-500-US"}, role="root", risk=0.48, community=0, centrality=0.92, cp=True),
        _n("f_fidelity_blue", "Fund", "Fidelity Blue Chip Growth", {"aumUsdBn": 68.4, "expenseBps": 69, "manager": "Fidelity", "portfolioCode": "FB-GRW-US"}, role="alert", risk=0.84, community=0, centrality=0.86, cp=True),
        _n("f_trowe_tech", "Fund", "T. Rowe Price Global Tech", {"aumUsdBn": 14.2, "expenseBps": 76, "manager": "T. Rowe Price", "portfolioCode": "TR-TEC-GL"}, role="alert", risk=0.88, community=1, centrality=0.81, cp=True),
        _n("f_invesco_qqq", "Fund", "Invesco QQQ Trust", {"aumUsdBn": 291.0, "expenseBps": 20, "manager": "Invesco", "portfolioCode": "IV-QQQ-US"}, role="entity", risk=0.72, community=1, centrality=0.78),
        _n("f_pimco_bal", "Fund", "PIMCO Balanced Income", {"aumUsdBn": 19.6, "expenseBps": 55, "manager": "PIMCO", "portfolioCode": "PM-BAL-GL"}, role="entity", risk=0.26, community=2, centrality=0.42),
        _n("h_vf_q4", "Holdings", "VFIAX Q4 Filing (13F)", {"filingDate": "2026-01-15", "positions": 503, "top10WeightPct": 34.2}, role="entity", risk=0.52, community=0, centrality=0.74, cp=True),
        _n("h_fb_q4", "Holdings", "Fidelity Blue Chip 13F", {"filingDate": "2026-01-15", "positions": 142, "top10WeightPct": 58.6}, role="entity", risk=0.79, community=0, centrality=0.71, cp=True),
        _n("h_tr_q4", "Holdings", "T. Rowe Global Tech 13F", {"filingDate": "2026-01-15", "positions": 64, "top10WeightPct": 63.1}, role="entity", risk=0.83, community=1, centrality=0.69, cp=True),
        _n("h_qqq_q4", "Holdings", "QQQ Constituents Q4", {"filingDate": "2026-01-15", "positions": 101, "top10WeightPct": 51.4}, role="entity", risk=0.68, community=1, centrality=0.64),
        _n("h_pm_q4", "Holdings", "PIMCO Income Sleeve Q4", {"filingDate": "2026-01-15", "positions": 218, "top10WeightPct": 19.0}, role="entity", risk=0.22, community=2, centrality=0.35),
        _n("st_nvda", "Stock", "NVIDIA Corp (NVDA)", {"ticker": "NVDA", "sector": "Semiconductors", "sharedOverlapPct": 23.4, "beta": 1.68}, role="alert", risk=0.95, community=0, centrality=0.97, cp=True),
        _n("st_msft", "Stock", "Microsoft Corp (MSFT)", {"ticker": "MSFT", "sector": "Enterprise Software", "sharedOverlapPct": 19.8, "beta": 1.12}, role="alert", risk=0.86, community=0, centrality=0.91, cp=True),
        _n("st_tsmc", "Stock", "TSMC ADR (TSM)", {"ticker": "TSM", "sector": "Semiconductors", "sharedOverlapPct": 14.1, "beta": 1.34}, role="entity", risk=0.76, community=1, centrality=0.73),
        _n("st_aapl", "Stock", "Apple Inc. (AAPL)", {"ticker": "AAPL", "sector": "Consumer Tech", "sharedOverlapPct": 16.5, "beta": 1.19}, role="entity", risk=0.62, community=1, centrality=0.68),
        _n("st_jnj", "Stock", "Johnson & Johnson (JNJ)", {"ticker": "JNJ", "sector": "Healthcare", "sharedOverlapPct": 3.1, "beta": 0.54}, role="entity", risk=0.14, community=2, centrality=0.31),
    ]
    edges = [
        _e("mf1", "f_vanguard_500", "h_vf_q4", "HOLDINGS", {"quarter": "2026Q1"}, cp=True),
        _e("mf2", "f_fidelity_blue", "h_fb_q4", "HOLDINGS", {"quarter": "2026Q1"}, cp=True),
        _e("mf3", "f_trowe_tech", "h_tr_q4", "HOLDINGS", {"quarter": "2026Q1"}, cp=True),
        _e("mf4", "f_invesco_qqq", "h_qqq_q4", "HOLDINGS", {"quarter": "2026Q1"}),
        _e("mf5", "f_pimco_bal", "h_pm_q4", "HOLDINGS", {"quarter": "2026Q1"}),
        _e("mf6", "h_vf_q4", "st_nvda", "INVESTED_IN", {"weightPct": 6.8, "valueUsdBn": 32.8}, cp=True, weight=6.8),
        _e("mf7", "h_fb_q4", "st_nvda", "INVESTED_IN", {"weightPct": 11.4, "valueUsdBn": 7.8}, cp=True, weight=11.4),
        _e("mf8", "h_tr_q4", "st_nvda", "INVESTED_IN", {"weightPct": 10.2, "valueUsdBn": 1.45}, cp=True, weight=10.2),
        _e("mf9", "h_qqq_q4", "st_nvda", "INVESTED_IN", {"weightPct": 8.6, "valueUsdBn": 25.0}, weight=8.6),
        _e("mf10", "h_vf_q4", "st_msft", "INVESTED_IN", {"weightPct": 6.5, "valueUsdBn": 31.3}, weight=6.5),
        _e("mf11", "h_fb_q4", "st_msft", "INVESTED_IN", {"weightPct": 9.1, "valueUsdBn": 6.2}, cp=True, weight=9.1),
        _e("mf12", "h_tr_q4", "st_msft", "INVESTED_IN", {"weightPct": 7.8, "valueUsdBn": 1.11}, cp=True, weight=7.8),
        _e("mf13", "h_qqq_q4", "st_aapl", "INVESTED_IN", {"weightPct": 8.9, "valueUsdBn": 25.9}, weight=8.9),
        _e("mf14", "h_tr_q4", "st_tsmc", "INVESTED_IN", {"weightPct": 6.4, "valueUsdBn": 0.91}, weight=6.4),
        _e("mf15", "h_pm_q4", "st_jnj", "INVESTED_IN", {"weightPct": 4.2, "valueUsdBn": 0.82}, weight=4.2),
        _e("mf16", "h_vf_q4", "st_aapl", "INVESTED_IN", {"weightPct": 6.9, "valueUsdBn": 33.2}, weight=6.9),
    ]
    apply_radial_layout(nodes, edges, "f_vanguard_500", seed_angle=-math.pi / 2)
    return {
        "rootId": "f_vanguard_500",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["f_vanguard_500", "h_vf_q4", "st_nvda", "h_fb_q4", "f_fidelity_blue"],
        "explainabilitySummary": "4-hop holdings overlap exposes 23.4% correlated concentration across Vanguard 500, Fidelity Blue Chip, and T. Rowe Global Tech anchored on NVDA & MSFT.",
        "telemetry": {"dbHits": 118, "rows": 15, "elapsedMs": 3.4, "sqlJoins": 5, "sqlMs": 1840, "sqlDbHits": 580000},
        "personas": {
            "portfolio_risk_vp": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full institutional 13F holdings visibility across all funds."},
            "retail_advisor": {"redactedProperties": {"Fund": ["portfolioCode"], "Holdings": ["positions"]}, "prunedNodeIds": ["f_trowe_tech", "h_tr_q4"], "summary": "Internal institutional sleeve codes redacted and proprietary tech sleeve pruned via PBAC."},
        },
        "whatIf": {
            "title": "Simulate -20% Semiconductor Drawdown (NVDA + TSMC)",
            "description": "Propagate a -20% semiconductor shock across all 13F holdings sleeves without mutating AuraDB.",
            "affectedNodeIds": ["st_nvda", "st_tsmc", "h_fb_q4", "f_fidelity_blue", "h_tr_q4", "f_trowe_tech"],
            "metricDelta": "-3.8% correlated NAV impact across 4 funds (0 DB writes)",
        },
        "gds": {
            "algorithm": "Node Similarity + Louvain Community (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "NVDA & MSFT drive 23.4% Jaccard holdings overlap between VFIAX and Fidelity Blue Chip",
                "PIMCO Balanced Income forms an uncorrelated defensive community (overlap < 4%)",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 2. Regulatory Dependency Mapping (finserv_corp)
# ---------------------------------------------------------------------------
def build_regulatory_dependency_mapping() -> dict[str, Any]:
    nodes = [
        _n("std_basel3", "Standard", "Basel III Capital Framework", {"authority": "BCBS", "effectiveYear": 2025, "jurisdiction": "Global", "internalOwner": "Chief Risk Office"}, role="root", risk=0.72, community=0, centrality=0.95, cp=True),
        _n("std_crr3", "Standard", "EU CRR III / CRD VI", {"authority": "EBA", "effectiveYear": 2025, "jurisdiction": "EU", "internalOwner": "EU Compliance"}, role="entity", risk=0.68, community=0, centrality=0.84, cp=True),
        _n("std_dora", "Standard", "EU DORA Operational Resilience", {"authority": "ESAs", "effectiveYear": 2025, "jurisdiction": "EU", "internalOwner": "CISO / Ops Risk"}, role="entity", risk=0.64, community=1, centrality=0.79),
        _n("std_frtb", "Standard", "FRTB Market Risk Standard", {"authority": "BCBS", "effectiveYear": 2026, "jurisdiction": "Global", "internalOwner": "Market Risk Desk"}, role="alert", risk=0.86, community=1, centrality=0.82, cp=True),
        _n("sec_art92", "Section", "Art. 92 Own Funds & CET1 Floor", {"clauseCode": "CRR-92", "pageRank": 0.96, "status": "Amended 2026", "auditNote": "Core 72.5% output floor"}, role="alert", risk=0.96, community=0, centrality=0.98, cp=True),
        _n("sec_art104", "Section", "Art. 104 Trading vs Banking Book", {"clauseCode": "CRR-104", "pageRank": 0.88, "status": "Active", "auditNote": "Boundary reclassification rule"}, role="alert", risk=0.91, community=1, centrality=0.91, cp=True),
        _n("sec_art325", "Section", "Art. 325ba FRTB Expected Shortfall", {"clauseCode": "CRR-325ba", "pageRank": 0.85, "status": "Pending Revision", "auditNote": "Directly references Art. 104"}, role="alert", risk=0.93, community=1, centrality=0.88, cp=True),
        _n("sec_art36", "Section", "Art. 36 CET1 Deductions", {"clauseCode": "CRR-36", "pageRank": 0.74, "status": "Active", "auditNote": "Deferred tax asset deductions"}, role="entity", risk=0.61, community=0, centrality=0.73),
        _n("sec_art111", "Section", "Art. 111 Exposure Value Calc", {"clauseCode": "CRR-111", "pageRank": 0.71, "status": "Active", "auditNote": "Standardized credit conversion"}, role="entity", risk=0.58, community=0, centrality=0.69),
        _n("sec_dora17", "Section", "DORA Art. 17 ICT Incident Class.", {"clauseCode": "DORA-17", "pageRank": 0.67, "status": "Active", "auditNote": "4-hour regulator reporting"}, role="entity", risk=0.62, community=2, centrality=0.66),
        _n("sec_dora28", "Section", "DORA Art. 28 Third-Party ICT Risk", {"clauseCode": "DORA-28", "pageRank": 0.63, "status": "Active", "auditNote": "Cloud concentration register"}, role="entity", risk=0.55, community=2, centrality=0.61),
        _n("sec_basel_cap", "Section", "BCBS RBC20 Output Floor", {"clauseCode": "RBC20.11", "pageRank": 0.89, "status": "Active", "auditNote": "Global parent anchor"}, role="alert", risk=0.89, community=0, centrality=0.92, cp=True),
        _n("sec_basel_mar", "Section", "BCBS MAR11 Sensitivity Method", {"clauseCode": "MAR11.7", "pageRank": 0.78, "status": "Active", "auditNote": "Delta/Vega/Curvature"}, role="entity", risk=0.74, community=1, centrality=0.77),
        _n("sec_basel_ope", "Section", "BCBS OPE25 Operational Loss", {"clauseCode": "OPE25.4", "pageRank": 0.59, "status": "Active", "auditNote": "Links to DORA ICT events"}, role="entity", risk=0.49, community=2, centrality=0.56),
    ]
    edges = [
        _e("rg1", "std_basel3", "sec_basel_cap", "RELATED", {"relation": "contains"}, cp=True),
        _e("rg2", "sec_basel_cap", "sec_art92", "DEPENDS_ON", {"citationType": "transposes"}, cp=True),
        _e("rg3", "sec_art92", "sec_art104", "DEPENDS_ON", {"citationType": "constrains"}, cp=True),
        _e("rg4", "sec_art104", "sec_art325", "DEPENDS_ON", {"citationType": "triggers_recalc"}, cp=True),
        _e("rg5", "sec_art325", "std_frtb", "RELATED", {"relation": "implements"}, cp=True),
        _e("rg6", "std_crr3", "sec_art92", "RELATED", {"relation": "contains"}),
        _e("rg7", "std_crr3", "sec_art36", "RELATED", {"relation": "contains"}),
        _e("rg8", "sec_art36", "sec_art92", "DEPENDS_ON", {"citationType": "deducts_from"}),
        _e("rg9", "sec_art111", "sec_art92", "DEPENDS_ON", {"citationType": "feeds_rwa"}),
        _e("rg10", "sec_basel_mar", "sec_art325", "DEPENDS_ON", {"citationType": "transposes"}),
        _e("rg11", "std_dora", "sec_dora17", "RELATED", {"relation": "contains"}),
        _e("rg12", "std_dora", "sec_dora28", "RELATED", {"relation": "contains"}),
        _e("rg13", "sec_dora17", "sec_basel_ope", "DEPENDS_ON", {"citationType": "loss_event_feed"}),
        _e("rg14", "sec_dora28", "sec_dora17", "DEPENDS_ON", {"citationType": "escalation"}),
        _e("rg15", "sec_basel_ope", "sec_art92", "DEPENDS_ON", {"citationType": "op_risk_rwa"}),
    ]
    apply_radial_layout(nodes, edges, "std_basel3", seed_angle=-math.pi / 2)
    return {
        "rootId": "std_basel3",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["std_basel3", "sec_basel_cap", "sec_art92", "sec_art104", "sec_art325", "std_frtb"],
        "explainabilitySummary": "5-hop cross-citation chain traces a Basel III Output Floor update through CRR Art. 92 and Art. 104 directly into FRTB Expected Shortfall (Art. 325ba).",
        "telemetry": {"dbHits": 134, "rows": 14, "elapsedMs": 3.8, "sqlJoins": 6, "sqlMs": 2650, "sqlDbHits": 790000},
        "personas": {
            "chief_compliance_officer": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full access to regulatory clauses and internal audit notes."},
            "external_auditor": {"redactedProperties": {"Standard": ["internalOwner"], "Section": ["auditNote"]}, "prunedNodeIds": ["sec_dora28"], "summary": "Internal ownership and draft audit notes redacted via Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Amend CRR Art. 92 Output Floor (72.5% -> 75%)",
            "description": "Measure downstream clause blast radius across CRR III, FRTB, and DORA without writing to AuraDB.",
            "affectedNodeIds": ["sec_art92", "sec_art104", "sec_art325", "sec_art36", "sec_art111", "std_frtb"],
            "metricDelta": "14 downstream clauses impacted across 3 frameworks in 3.8ms",
        },
        "gds": {
            "algorithm": "PageRank + Weakly Connected Components (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Art. 92 Own Funds ranks #1 in PageRank (0.96) — 78% of capital clauses transitively depend on it",
                "WCC confirms DORA Operational Resilience bridges into Capital RWA via BCBS OPE25",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 3. Portfolio Diversification with Link Prediction (finserv_corp)
# ---------------------------------------------------------------------------
def build_portfolio_diversification() -> dict[str, Any]:
    nodes = [
        _n("stk_nvda", "Stock", "NVIDIA (NVDA)", {"ticker": "NVDA", "volatility": 0.44, "deskAllocationUsdM": 85.0}, role="root", risk=0.88, community=0, centrality=0.96, cp=True),
        _n("stk_amd", "Stock", "AMD (AMD)", {"ticker": "AMD", "volatility": 0.46, "deskAllocationUsdM": 32.0}, role="entity", risk=0.79, community=0, centrality=0.81),
        _n("stk_vrt", "Stock", "Vertiv Holdings (VRT)", {"ticker": "VRT", "volatility": 0.39, "deskAllocationUsdM": 44.0}, role="alert", risk=0.91, community=1, centrality=0.89, cp=True),
        _n("stk_ceg", "Stock", "Constellation Energy (CEG)", {"ticker": "CEG", "volatility": 0.35, "deskAllocationUsdM": 51.0}, role="alert", risk=0.92, community=2, centrality=0.87, cp=True),
        _n("stk_etn", "Stock", "Eaton Corp (ETN)", {"ticker": "ETN", "volatility": 0.28, "deskAllocationUsdM": 38.0}, role="alert", risk=0.84, community=1, centrality=0.83, cp=True),
        _n("stk_msft", "Stock", "Microsoft (MSFT)", {"ticker": "MSFT", "volatility": 0.24, "deskAllocationUsdM": 92.0}, role="entity", risk=0.68, community=0, centrality=0.79),
        _n("stk_eqix", "Stock", "Equinix REIT (EQIX)", {"ticker": "EQIX", "volatility": 0.23, "deskAllocationUsdM": 29.0}, role="entity", risk=0.66, community=2, centrality=0.71),
        _n("stk_nee", "Stock", "NextEra Energy (NEE)", {"ticker": "NEE", "volatility": 0.22, "deskAllocationUsdM": 34.0}, role="entity", risk=0.58, community=2, centrality=0.65),
        _n("stk_pg", "Stock", "Procter & Gamble (PG)", {"ticker": "PG", "volatility": 0.14, "deskAllocationUsdM": 41.0}, role="entity", risk=0.16, community=3, centrality=0.31),
        _n("stk_unh", "Stock", "UnitedHealth (UNH)", {"ticker": "UNH", "volatility": 0.19, "deskAllocationUsdM": 36.0}, role="entity", risk=0.21, community=3, centrality=0.35),
        _n("sec_tech", "Sector", "Information Technology", {"gicsCode": "45", "avgCorr": 0.74}, role="entity", risk=0.72, community=0, centrality=0.76),
        _n("sec_ind", "Sector", "Industrials (Data Center Power)", {"gicsCode": "20", "avgCorr": 0.61}, role="entity", risk=0.68, community=1, centrality=0.72),
        _n("sec_util", "Sector", "Utilities & Nuclear Power", {"gicsCode": "55", "avgCorr": 0.59}, role="entity", risk=0.64, community=2, centrality=0.68),
        _n("sec_staples", "Sector", "Consumer Staples", {"gicsCode": "30", "avgCorr": 0.24}, role="entity", risk=0.15, community=3, centrality=0.29),
    ]
    edges = [
        _e("pd1", "stk_nvda", "stk_vrt", "CO_MOVES_WITH", {"pearsonR": 0.84, "windowDays": 90}, cp=True, weight=0.84),
        _e("pd2", "stk_vrt", "stk_etn", "CO_MOVES_WITH", {"pearsonR": 0.81, "windowDays": 90}, cp=True, weight=0.81),
        _e("pd3", "stk_etn", "stk_ceg", "PREDICTED_CO_MOVE", {"linkPredProb": 0.91, "model": "Node2Vec+AdamicAdar"}, cp=True, weight=0.91),
        _e("pd4", "stk_nvda", "stk_ceg", "PREDICTED_CO_MOVE", {"linkPredProb": 0.88, "model": "Node2Vec+AdamicAdar"}, cp=True, weight=0.88),
        _e("pd5", "stk_nvda", "stk_amd", "CO_MOVES_WITH", {"pearsonR": 0.89, "windowDays": 90}, weight=0.89),
        _e("pd6", "stk_nvda", "stk_msft", "CO_MOVES_WITH", {"pearsonR": 0.76, "windowDays": 90}, weight=0.76),
        _e("pd7", "stk_vrt", "stk_eqix", "CO_MOVES_WITH", {"pearsonR": 0.73, "windowDays": 90}, weight=0.73),
        _e("pd8", "stk_ceg", "stk_nee", "CO_MOVES_WITH", {"pearsonR": 0.71, "windowDays": 90}, weight=0.71),
        _e("pd9", "stk_nvda", "sec_tech", "IN_SECTOR", {}),
        _e("pd10", "stk_amd", "sec_tech", "IN_SECTOR", {}),
        _e("pd11", "stk_msft", "sec_tech", "IN_SECTOR", {}),
        _e("pd12", "stk_vrt", "sec_ind", "IN_SECTOR", {}),
        _e("pd13", "stk_etn", "sec_ind", "IN_SECTOR", {}),
        _e("pd14", "stk_ceg", "sec_util", "IN_SECTOR", {}),
        _e("pd15", "stk_nee", "sec_util", "IN_SECTOR", {}),
        _e("pd16", "stk_pg", "sec_staples", "IN_SECTOR", {}),
        _e("pd17", "stk_unh", "sec_staples", "IN_SECTOR", {}),
    ]
    apply_radial_layout(nodes, edges, "stk_nvda", seed_angle=-math.pi / 2)
    return {
        "rootId": "stk_nvda",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["stk_nvda", "stk_vrt", "stk_etn", "stk_ceg"],
        "explainabilitySummary": "Node2Vec link prediction reveals 3 cross-sector AI-power contagion bridges linking Tech (NVDA) through Industrials (VRT, ETN) into Utilities (CEG) with 0.91 predicted co-movement.",
        "telemetry": {"dbHits": 142, "rows": 14, "elapsedMs": 4.2, "sqlJoins": 5, "sqlMs": 2920, "sqlDbHits": 840000},
        "personas": {
            "quant_pm": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full desk allocation and link-prediction scores visible."},
            "compliance_observer": {"redactedProperties": {"Stock": ["deskAllocationUsdM"]}, "prunedNodeIds": [], "summary": "Proprietary desk allocation sizes redacted via Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Rebalance 15% from AI-Power Bridges into Staples (PG/UNH)",
            "description": "Simulate cutting cross-sector bridge exposure (VRT, ETN, CEG) without persisting portfolio changes.",
            "affectedNodeIds": ["stk_vrt", "stk_etn", "stk_ceg", "stk_pg"],
            "metricDelta": "Portfolio 99% VaR reduced by 18.4% (0 DB writes)",
        },
        "gds": {
            "algorithm": "Betweenness Centrality + Node2Vec Link Prediction (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Vertiv (VRT) & Eaton (ETN) act as highest-betweenness cross-sector contagion bridges",
                "Predicted link NVDA <-> CEG (p=0.88) exposes hidden utility beta in Tech-hedged books",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 4. Automated Facial Recognition (finserv_tx)
# ---------------------------------------------------------------------------
def build_automated_facial_recognition() -> dict[str, Any]:
    nodes = [
        _n("c_oliver", "Customer", "Oliver Mercer (Claimed ID #1)", {"kycStatus": "Flagged", "ssn": "XXX-XX-4190", "email": "o.mercer@proton.me", "onboardingDate": "2026-02-02"}, role="root", risk=0.92, community=0, centrality=0.91, cp=True),
        _n("c_daniel", "Customer", "Daniel Novak (Claimed ID #2)", {"kycStatus": "Under Review", "ssn": "XXX-XX-8821", "email": "d.novak99@mail.com", "onboardingDate": "2026-02-04"}, role="alert", risk=0.95, community=0, centrality=0.94, cp=True),
        _n("c_lucas", "Customer", "Lucas Brennan (Claimed ID #3)", {"kycStatus": "Suspended", "ssn": "XXX-XX-3044", "email": "l.brennan@gmx.net", "onboardingDate": "2026-02-05"}, role="alert", risk=0.96, community=0, centrality=0.89, cp=True),
        _n("c_sophia", "Customer", "Sophia Chen (Verified)", {"kycStatus": "Verified", "ssn": "XXX-XX-7712", "email": "s.chen@acme.io", "onboardingDate": "2024-06-11"}, role="entity", risk=0.12, community=1, centrality=0.35),
        _n("c_mateo", "Customer", "Mateo Silva (Verified)", {"kycStatus": "Verified", "ssn": "XXX-XX-5519", "email": "m.silva@corp.com", "onboardingDate": "2023-11-19"}, role="entity", risk=0.15, community=2, centrality=0.32),
        _n("face_01", "Face", "Selfie Embedding #F-8801", {"vectorDim": 512, "livenessScore": 0.99, "captureDevice": "iPhone 15 Pro"}, role="alert", risk=0.94, community=0, centrality=0.93, cp=True),
        _n("face_02", "Face", "Selfie Embedding #F-8809", {"vectorDim": 512, "livenessScore": 0.98, "captureDevice": "iPhone 15 Pro"}, role="alert", risk=0.96, community=0, centrality=0.95, cp=True),
        _n("face_03", "Face", "Selfie Embedding #F-8814", {"vectorDim": 512, "livenessScore": 0.97, "captureDevice": "Pixel 9"}, role="alert", risk=0.95, community=0, centrality=0.90, cp=True),
        _n("face_04", "Face", "Selfie Embedding #F-1022", {"vectorDim": 512, "livenessScore": 0.99, "captureDevice": "iPhone 14"}, role="entity", risk=0.11, community=1, centrality=0.31),
        _n("face_05", "Face", "Selfie Embedding #F-1049", {"vectorDim": 512, "livenessScore": 0.99, "captureDevice": "Galaxy S24"}, role="entity", risk=0.14, community=2, centrality=0.29),
        _n("acc_8801", "Account", "Checking #4001-8801", {"balanceUsd": 48500, "tier": "New Digital", "status": "Frozen"}, role="alert", risk=0.88, community=0, centrality=0.72),
        _n("acc_8809", "Account", "Crypto On-Ramp #4001-8809", {"balanceUsd": 62100, "tier": "New Digital", "status": "Flagged"}, role="alert", risk=0.93, community=0, centrality=0.78, cp=True),
        _n("acc_8814", "Account", "Credit Line #4001-8814", {"balanceUsd": 35000, "tier": "Instant Credit", "status": "Flagged"}, role="alert", risk=0.91, community=0, centrality=0.75),
        _n("acc_1022", "Account", "Savings #2004-1022", {"balanceUsd": 19400, "tier": "Premier", "status": "Active"}, role="entity", risk=0.10, community=1, centrality=0.28),
    ]
    edges = [
        _e("fr1", "c_oliver", "face_01", "HAS_FACE", {"capturedAt": "2026-02-02T14:11Z"}, cp=True),
        _e("fr2", "face_01", "face_02", "SIMILAR_FACE", {"cosineSimilarity": 0.94, "index": "neo4j_vector_512"}, cp=True, weight=0.94),
        _e("fr3", "c_daniel", "face_02", "HAS_FACE", {"capturedAt": "2026-02-04T09:32Z"}, cp=True),
        _e("fr4", "face_02", "face_03", "SIMILAR_FACE", {"cosineSimilarity": 0.93, "index": "neo4j_vector_512"}, cp=True, weight=0.93),
        _e("fr5", "c_lucas", "face_03", "HAS_FACE", {"capturedAt": "2026-02-05T19:04Z"}),
        _e("fr6", "face_01", "face_03", "SIMILAR_FACE", {"cosineSimilarity": 0.91, "index": "neo4j_vector_512"}, weight=0.91),
        _e("fr7", "c_oliver", "acc_8801", "HAS_ACCOUNT", {"openedVia": "Mobile KYC"}),
        _e("fr8", "c_daniel", "acc_8809", "HAS_ACCOUNT", {"openedVia": "Mobile KYC"}, cp=True),
        _e("fr9", "c_lucas", "acc_8814", "HAS_ACCOUNT", {"openedVia": "Mobile KYC"}),
        _e("fr10", "c_sophia", "face_04", "HAS_FACE", {"capturedAt": "2024-06-11T10:00Z"}),
        _e("fr11", "c_sophia", "acc_1022", "HAS_ACCOUNT", {"openedVia": "Branch"}),
        _e("fr12", "c_mateo", "face_05", "HAS_FACE", {"capturedAt": "2023-11-19T11:20Z"}),
        _e("fr13", "face_04", "face_05", "SIMILAR_FACE", {"cosineSimilarity": 0.21, "index": "neo4j_vector_512"}, weight=0.21),
    ]
    apply_radial_layout(nodes, edges, "c_oliver", seed_angle=-math.pi / 2)
    return {
        "rootId": "c_oliver",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["c_oliver", "face_01", "face_02", "c_daniel", "acc_8809"],
        "explainabilitySummary": "Native Neo4j 512-dim vector index matches 3 distinct KYC identities via 0.94 cosine similarity on Face embeddings, exposing $145.6K across 3 linked duplicate accounts.",
        "telemetry": {"dbHits": 96, "rows": 14, "elapsedMs": 2.9, "sqlJoins": 5, "sqlMs": 2180, "sqlDbHits": 610000},
        "personas": {
            "kyc_investigator": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full biometric match metadata and customer PII visible."},
            "tier1_onboarding": {"redactedProperties": {"Customer": ["ssn", "email"]}, "prunedNodeIds": [], "summary": "Customer SSN and email masked by Neo4j property RBAC."},
        },
        "whatIf": {
            "title": "Freeze All Accounts Linked to Biometric Cluster #F-8801",
            "description": "Simulate freezing all accounts reachable via SIMILAR_FACE >= 0.90 without mutating AuraDB.",
            "affectedNodeIds": ["acc_8801", "acc_8809", "acc_8814", "c_daniel", "c_lucas"],
            "metricDelta": "$145,600 duplicate-identity exposure frozen in 2.9ms",
        },
        "gds": {
            "algorithm": "Native Vector Index + Weakly Connected Components (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "3 separate KYC identities collapse into 1 physical individual (cosine >= 0.91)",
                "Zero false-positive links to verified customers Sophia Chen and Mateo Silva (cosine 0.21)",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 5. Deposit Analysis (finserv_tx)
# ---------------------------------------------------------------------------
def build_deposit_analysis() -> dict[str, Any]:
    nodes = [
        _n("c_meridian_treas", "Customer", "Meridian Treasury Corp", {"segment": "Commercial VIP", "depositTier": "$25M+", "rmContact": "r.vance@bank.com"}, role="root", risk=0.81, community=0, centrality=0.93, cp=True),
        _n("c_apex_pay", "Customer", "Apex Payroll Services", {"segment": "Mid-Market", "depositTier": "$10M+", "rmContact": "j.kerr@bank.com"}, role="alert", risk=0.89, community=0, centrality=0.91, cp=True),
        _n("c_harbor_cap", "Customer", "Harbor Capital Partners", {"segment": "Institutional", "depositTier": "$40M+", "rmContact": "m.chen@bank.com"}, role="alert", risk=0.86, community=1, centrality=0.87, cp=True),
        _n("c_sol_retail", "Customer", "Solstice Retail Group", {"segment": "SMB", "depositTier": "$2M", "rmContact": "a.patel@bank.com"}, role="entity", risk=0.32, community=2, centrality=0.45),
        _n("a_mer_op", "Account", "Operating #901-01", {"balanceUsdM": 18.4, "netOutflow30dM": -6.2, "apyPct": 3.1}, role="entity", risk=0.78, community=0, centrality=0.86, cp=True),
        _n("a_apex_hub", "Account", "Payroll Hub #901-44", {"balanceUsdM": 11.2, "netOutflow30dM": -8.9, "apyPct": 2.8}, role="alert", risk=0.94, community=0, centrality=0.95, cp=True),
        _n("a_ext_mmf", "Account", "External High-Yield MMF", {"balanceUsdM": 0.0, "netOutflow30dM": 19.8, "apyPct": 5.25}, role="alert", risk=0.96, community=1, centrality=0.97, cp=True),
        _n("a_harbor_esc", "Account", "Escrow #902-18", {"balanceUsdM": 24.5, "netOutflow30dM": -4.7, "apyPct": 3.0}, role="entity", risk=0.79, community=1, centrality=0.76),
        _n("a_sol_chk", "Account", "Checking #903-09", {"balanceUsdM": 1.9, "netOutflow30dM": 0.4, "apyPct": 2.4}, role="entity", risk=0.22, community=2, centrality=0.38),
        _n("tx_dep1", "Transaction", "ACH Sweep $4.2M", {"amountUsd": 4200000, "channel": "FedWire", "date": "2026-02-10"}, role="alert", risk=0.88, community=0, centrality=0.74, cp=True),
        _n("tx_dep2", "Transaction", "Treasury Sweep $7.8M", {"amountUsd": 7800000, "channel": "FedWire", "date": "2026-02-12"}, role="alert", risk=0.95, community=0, centrality=0.82, cp=True),
        _n("tx_dep3", "Transaction", "Institutional Outflow $4.7M", {"amountUsd": 4700000, "channel": "SWIFT", "date": "2026-02-13"}, role="entity", risk=0.82, community=1, centrality=0.69),
        _n("tx_dep4", "Transaction", "Vendor Settlement $620K", {"amountUsd": 620000, "channel": "ACH", "date": "2026-02-11"}, role="entity", risk=0.24, community=2, centrality=0.34),
    ]
    edges = [
        _e("da1", "c_meridian_treas", "a_mer_op", "HAS_ACCOUNT", {}, cp=True),
        _e("da2", "a_mer_op", "tx_dep1", "PERFORMS", {"direction": "debit"}, cp=True, weight=4.2),
        _e("da3", "tx_dep1", "a_apex_hub", "BENEFITS_TO", {"direction": "credit"}, cp=True, weight=4.2),
        _e("da4", "a_apex_hub", "tx_dep2", "PERFORMS", {"direction": "debit"}, cp=True, weight=7.8),
        _e("da5", "tx_dep2", "a_ext_mmf", "BENEFITS_TO", {"direction": "external_outflow"}, cp=True, weight=7.8),
        _e("da6", "c_apex_pay", "a_apex_hub", "HAS_ACCOUNT", {}),
        _e("da7", "c_harbor_cap", "a_harbor_esc", "HAS_ACCOUNT", {}),
        _e("da8", "a_harbor_esc", "tx_dep3", "PERFORMS", {"direction": "debit"}, weight=4.7),
        _e("da9", "tx_dep3", "a_ext_mmf", "BENEFITS_TO", {"direction": "external_outflow"}, weight=4.7),
        _e("da10", "c_sol_retail", "a_sol_chk", "HAS_ACCOUNT", {}),
        _e("da11", "a_sol_chk", "tx_dep4", "PERFORMS", {"direction": "debit"}, weight=0.62),
        _e("da12", "tx_dep4", "a_mer_op", "BENEFITS_TO", {"direction": "credit"}, weight=0.62),
    ]
    apply_radial_layout(nodes, edges, "c_meridian_treas", seed_angle=-math.pi / 2)
    return {
        "rootId": "c_meridian_treas",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["c_meridian_treas", "a_mer_op", "tx_dep1", "a_apex_hub", "tx_dep2", "a_ext_mmf"],
        "explainabilitySummary": "5-hop liquidity flow traces 61% of 30-day deposit attrition through 3 commercial hubs sweeping balances into an external 5.25% money-market fund.",
        "telemetry": {"dbHits": 128, "rows": 13, "elapsedMs": 3.5, "sqlJoins": 6, "sqlMs": 2740, "sqlDbHits": 760000},
        "personas": {
            "treasury_head": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full VIP commercial deposit balances and RM contacts visible."},
            "branch_analyst": {"redactedProperties": {"Customer": ["rmContact"], "Account": ["balanceUsdM"]}, "prunedNodeIds": [], "summary": "VIP account balances and RM contact info masked via RBAC."},
        },
        "whatIf": {
            "title": "Offer +140bps Promotional APY to Top 3 Outflow Hubs",
            "description": "Model retaining balances at Meridian, Apex Payroll, and Harbor Capital without modifying AuraDB.",
            "affectedNodeIds": ["a_mer_op", "a_apex_hub", "a_harbor_esc"],
            "metricDelta": "$19.8M deposit outflow halted (LCR +1.4%)",
        },
        "gds": {
            "algorithm": "PageRank + Louvain Community (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "3 commercial hub accounts account for 61% of net 30-day liquidity drain",
                "Louvain isolates the rate-sensitive sweep corridor targeting External High-Yield MMF",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 6. Synthetic Identity Fraud (finserv_tx)
# ---------------------------------------------------------------------------
def build_synthetic_identity_fraud() -> dict[str, Any]:
    nodes = [
        _n("syn_c1", "Customer", "Jason Holloway (Synth #1)", {"creditLimitUsd": 28000, "ssn": "XXX-XX-9011", "openedDate": "2025-10-03", "bustOutRisk": "Critical"}, role="root", risk=0.95, community=0, centrality=0.93, cp=True),
        _n("syn_c2", "Customer", "Derek Vance (Synth #2)", {"creditLimitUsd": 34000, "ssn": "XXX-XX-9012", "openedDate": "2025-10-14", "bustOutRisk": "Critical"}, role="alert", risk=0.96, community=0, centrality=0.95, cp=True),
        _n("syn_c3", "Customer", "Kevin Brooks (Synth #3)", {"creditLimitUsd": 22500, "ssn": "XXX-XX-9013", "openedDate": "2025-11-02", "bustOutRisk": "Critical"}, role="alert", risk=0.93, community=0, centrality=0.88, cp=True),
        _n("syn_c4", "Customer", "Nadia Alvarez (Synth #4)", {"creditLimitUsd": 31000, "ssn": "XXX-XX-9014", "openedDate": "2025-11-19", "bustOutRisk": "High"}, role="alert", risk=0.91, community=0, centrality=0.84),
        _n("syn_c5", "Customer", "Rachel Kim (Legitimate)", {"creditLimitUsd": 15000, "ssn": "XXX-XX-4410", "openedDate": "2021-04-12", "bustOutRisk": "Low"}, role="entity", risk=0.11, community=1, centrality=0.28),
        _n("syn_em1", "Email", "j.holloway.fin@fastmail.fm", {"domain": "fastmail.fm", "ageDays": 98}, role="alert", risk=0.89, community=0, centrality=0.86, cp=True),
        _n("syn_em2", "Email", "rachel.kim@university.edu", {"domain": "university.edu", "ageDays": 1820}, role="entity", risk=0.09, community=1, centrality=0.22),
        _n("syn_ph1", "Phone", "+1-702-555-0194 (VoIP)", {"carrier": "Bandwidth VoIP", "sharedCount": 4}, role="alert", risk=0.97, community=0, centrality=0.96, cp=True),
        _n("syn_ph2", "Phone", "+1-305-555-0148 (VoIP)", {"carrier": "Twilio VoIP", "sharedCount": 2}, role="alert", risk=0.88, community=0, centrality=0.79),
        _n("syn_ph3", "Phone", "+1-415-555-0122 (AT&T)", {"carrier": "AT&T Wireless", "sharedCount": 1}, role="entity", risk=0.10, community=1, centrality=0.24),
        _n("syn_pp1", "Passport", "US-992104811 (Altered DOB)", {"issuingCountry": "US", "ocrAnomaly": "Font mismatch"}, role="alert", risk=0.94, community=0, centrality=0.85, cp=True),
        _n("syn_pp2", "Passport", "US-441028371 (Verified)", {"issuingCountry": "US", "ocrAnomaly": "None"}, role="entity", risk=0.08, community=1, centrality=0.21),
    ]
    edges = [
        _e("sy1", "syn_c1", "syn_em1", "HAS_EMAIL", {}, cp=True),
        _e("sy2", "syn_c2", "syn_em1", "HAS_EMAIL", {}, cp=True),
        _e("sy3", "syn_c2", "syn_ph1", "HAS_PHONE", {}, cp=True),
        _e("sy4", "syn_c3", "syn_ph1", "HAS_PHONE", {}, cp=True),
        _e("sy5", "syn_c3", "syn_pp1", "HAS_PASSPORT", {}, cp=True),
        _e("sy6", "syn_c1", "syn_ph1", "HAS_PHONE", {}),
        _e("sy7", "syn_c4", "syn_ph1", "HAS_PHONE", {}),
        _e("sy8", "syn_c4", "syn_ph2", "HAS_PHONE", {}),
        _e("sy9", "syn_c1", "syn_ph2", "HAS_PHONE", {}),
        _e("sy10", "syn_c1", "syn_c2", "LINKED", {"reason": "Same VoIP & Email"}),
        _e("sy11", "syn_c2", "syn_c3", "LINKED", {"reason": "Sequential SSN block"}),
        _e("sy12", "syn_c5", "syn_em2", "HAS_EMAIL", {}),
        _e("sy13", "syn_c5", "syn_ph3", "HAS_PHONE", {}),
        _e("sy14", "syn_c5", "syn_pp2", "HAS_PASSPORT", {}),
    ]
    apply_radial_layout(nodes, edges, "syn_c1", seed_angle=-math.pi / 2)
    return {
        "rootId": "syn_c1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["syn_c1", "syn_em1", "syn_c2", "syn_ph1", "syn_c3", "syn_pp1"],
        "explainabilitySummary": "5-hop shared-PII chain links 4 seemingly clean credit applicants via recycled VoIP phone +1-702-555-0194, shared email, and an altered passport into 1 bust-out ring ($115.5K exposure).",
        "telemetry": {"dbHits": 109, "rows": 12, "elapsedMs": 2.7, "sqlJoins": 6, "sqlMs": 3120, "sqlDbHits": 890000},
        "personas": {
            "fraud_investigator": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full synthetic ring PII and passport anomaly metadata visible."},
            "credit_underwriter": {"redactedProperties": {"Customer": ["ssn"], "Passport": ["ocrAnomaly"]}, "prunedNodeIds": [], "summary": "Raw SSNs masked while preserving graph ring connectivity."},
        },
        "whatIf": {
            "title": "Block Credit Line Increases for WCC Ring #0",
            "description": "Freeze pending bust-out credit draws across all identities sharing VoIP hub +1-702-555-0194.",
            "affectedNodeIds": ["syn_c1", "syn_c2", "syn_c3", "syn_c4"],
            "metricDelta": "$115,500 pre-bust-out credit exposure blocked in 2.7ms",
        },
        "gds": {
            "algorithm": "Weakly Connected Components (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "WCC collapses 4 synthetic profiles into 1 ring bridged by +1-702-555-0194",
                "Verified customer Rachel Kim remains completely isolated in Component #1",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 7. Transaction Fraud Ring (finserv_tx)
# ---------------------------------------------------------------------------
def build_transaction_ring() -> dict[str, Any]:
    nodes = [
        _n("acc_r1", "Account", "Acct #7701 (Originator)", {"iban": "DE89-7701", "owner": "Shell Import UG", "kycTier": "Basic"}, role="root", risk=0.94, community=0, centrality=0.95, cp=True),
        _n("acc_r2", "Account", "Acct #7702 (Layer 1)", {"iban": "NL41-7702", "owner": "Vortex Trade BV", "kycTier": "Basic"}, role="alert", risk=0.92, community=0, centrality=0.89, cp=True),
        _n("acc_r3", "Account", "Acct #7703 (Layer 2)", {"iban": "CY18-7703", "owner": "Cyprus Freight Ltd", "kycTier": "Offshore"}, role="alert", risk=0.96, community=0, centrality=0.91, cp=True),
        _n("acc_r4", "Account", "Acct #7704 (Layer 3)", {"iban": "MT29-7704", "owner": "Valletta Digital", "kycTier": "Offshore"}, role="alert", risk=0.95, community=0, centrality=0.90, cp=True),
        _n("acc_leg1", "Account", "Acct #2201 (Payroll)", {"iban": "DE89-2201", "owner": "Nordic Solar GmbH", "kycTier": "Enterprise"}, role="entity", risk=0.14, community=1, centrality=0.33),
        _n("acc_leg2", "Account", "Acct #2202 (Supplier)", {"iban": "FR76-2202", "owner": "Lyon Optics SAS", "kycTier": "Enterprise"}, role="entity", risk=0.12, community=1, centrality=0.29),
        _n("tx_r1", "Transaction", "SEPA €42,000 (10:02)", {"amount": 42000.0, "date": "2026-02-14T10:02:00Z", "currency": "EUR", "flag": "Ring hop 1 (origin)"}, role="alert", risk=0.94, community=0, centrality=0.84, cp=True),
        _n("tx_r2", "Transaction", "SEPA €45,000 (10:19)", {"amount": 45000.0, "date": "2026-02-14T10:19:00Z", "currency": "EUR", "flag": "Ratio 0.93 · +17 min"}, role="alert", risk=0.95, community=0, centrality=0.85, cp=True),
        _n("tx_r3", "Transaction", "SEPA €47,200 (10:38)", {"amount": 47200.0, "date": "2026-02-14T10:38:00Z", "currency": "EUR", "flag": "Ratio 0.95 · cross-border"}, role="alert", risk=0.96, community=0, centrality=0.86, cp=True),
        _n("tx_r4", "Transaction", "SEPA €49,600 (11:01)", {"amount": 49600.0, "date": "2026-02-14T11:01:00Z", "currency": "EUR", "flag": "Ratio 0.95 · return to #7701"}, role="alert", risk=0.98, community=0, centrality=0.89, cp=True),
        _n("tx_leg1", "Transaction", "Invoice #8841 €14,200", {"amount": 14200.0, "date": "2026-02-14T08:40:00Z", "currency": "EUR", "flag": "Normal"}, role="entity", risk=0.11, community=1, centrality=0.26),
        _n("tx_leg2", "Transaction", "Payroll Batch €82,000", {"amount": 82000.0, "date": "2026-02-14T07:00:00Z", "currency": "EUR", "flag": "Normal"}, role="entity", risk=0.09, community=1, centrality=0.25),
    ]
    edges = [
        _e("tr1", "acc_r1", "tx_r1", "PERFORMS", {}, cp=True, weight=42.0),
        _e("tr2", "tx_r1", "acc_r2", "BENEFITS_TO", {}, cp=True, weight=42.0),
        _e("tr3", "acc_r2", "tx_r2", "PERFORMS", {}, cp=True, weight=45.0),
        _e("tr4", "tx_r2", "acc_r3", "BENEFITS_TO", {}, cp=True, weight=45.0),
        _e("tr5", "acc_r3", "tx_r3", "PERFORMS", {}, cp=True, weight=47.2),
        _e("tr6", "tx_r3", "acc_r4", "BENEFITS_TO", {}, cp=True, weight=47.2),
        _e("tr7", "acc_r4", "tx_r4", "PERFORMS", {}, cp=True, weight=49.6),
        _e("tr8", "tx_r4", "acc_r1", "BENEFITS_TO", {}, cp=True, weight=49.6),
        _e("tr9", "acc_leg1", "tx_leg1", "PERFORMS", {}, weight=14.2),
        _e("tr10", "tx_leg1", "acc_leg2", "BENEFITS_TO", {}, weight=14.2),
        _e("tr11", "acc_leg1", "tx_leg2", "PERFORMS", {}, weight=82.0),
        _e("tr12", "tx_leg2", "acc_r1", "BENEFITS_TO", {}, weight=82.0),
    ]
    apply_radial_layout(nodes, edges, "acc_r1", seed_angle=-math.pi / 2)
    return {
        "rootId": "acc_r1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["acc_r1", "tx_r1", "acc_r2", "tx_r2", "acc_r3", "tx_r3", "acc_r4", "tx_r4"],
        "explainabilitySummary": "Quantified Path Pattern (QPP) closes a chronological 4-account ring (€42,000 -> €45,000 -> €47,200 -> €49,600, all 0.80 <= tx_i.amount/tx_j.amount <= 1.00) back to originator Acct #7701 in 3.1ms.",
        "telemetry": {"dbHits": 112, "rows": 12, "elapsedMs": 3.1, "sqlJoins": 8, "sqlMs": 5420, "sqlDbHits": 1480000},
        "personas": {
            "aml_officer": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full IBAN and beneficial account owner visibility."},
            "ops_reviewer": {"redactedProperties": {"Account": ["iban", "owner"]}, "prunedNodeIds": [], "summary": "Customer IBANs and owner names masked by Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Intercept Cycle at Layer 2 (Acct #7703)",
            "description": "Simulate SAR hold on Acct #7703 to break the circular laundering loop with 0 DB writes.",
            "affectedNodeIds": ["acc_r3", "tx_r3", "acc_r4", "tx_r4"],
            "metricDelta": "€49,600 circular laundering loop severed before return hop",
        },
        "gds": {
            "algorithm": "Strongly Connected Components + Cycle Detection (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "SCC isolates 4-account closed money-laundering cycle with 0.98 velocity risk",
                "Structured transfers stay systematically 0.4%–2.8% below the €50K CTR threshold",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 8. Transaction Monitoring — High-Risk Jurisdictions (finserv_tx)
# ---------------------------------------------------------------------------
def build_transaction_monitoring() -> dict[str, Any]:
    nodes = [
        _n("tm_a1", "Account", "EuroTrade Clearing #104", {"bank": "Frankfurt Commercial", "iban": "DE44-104", "kycRisk": "Medium"}, role="root", risk=0.68, community=0, centrality=0.89, cp=True),
        _n("tm_a2", "Account", "Baltic Transit #209", {"bank": "Riga Trade Bank", "iban": "LV12-209", "kycRisk": "Elevated"}, role="alert", risk=0.84, community=0, centrality=0.86, cp=True),
        _n("tm_a3", "Account", "Levant Shell #882", {"bank": "Offshore Clearing", "iban": "HRJ-882", "kycRisk": "Critical"}, role="alert", risk=0.98, community=0, centrality=0.94, cp=True),
        _n("tm_a4", "Account", "Zurich Logistics #311", {"bank": "Swiss Corp Bank", "iban": "CH91-311", "kycRisk": "Low"}, role="entity", risk=0.19, community=1, centrality=0.41),
        _n("tm_a5", "Account", "Dubai Commodities #504", {"bank": "Emirates Clearing", "iban": "AE44-504", "kycRisk": "Elevated"}, role="alert", risk=0.86, community=0, centrality=0.79),
        _n("tm_tx1", "Transaction", "SWIFT $185,000 (Hop 1)", {"amountUsd": 185000, "swiftRef": "MT103-9910", "purpose": "Machinery Parts"}, role="alert", risk=0.82, community=0, centrality=0.78, cp=True),
        _n("tm_tx2", "Transaction", "SWIFT $182,400 (Hop 2)", {"amountUsd": 182400, "swiftRef": "MT103-9942", "purpose": "Consulting Fee"}, role="alert", risk=0.95, community=0, centrality=0.88, cp=True),
        _n("tm_tx3", "Transaction", "SWIFT $94,000 (Split)", {"amountUsd": 94000, "swiftRef": "MT103-9955", "purpose": "Freight"}, role="alert", risk=0.85, community=0, centrality=0.71),
        _n("tm_tx4", "Transaction", "SEPA $42,000 (Clean)", {"amountUsd": 42000, "swiftRef": "SEPA-3310", "purpose": "Warehouse Lease"}, role="entity", risk=0.15, community=1, centrality=0.31),
        _n("c_de", "Country", "Germany (DE)", {"iso2": "DE", "fatfStatus": "Compliant"}, role="entity", risk=0.12, community=1, centrality=0.42),
        _n("c_ch", "Country", "Switzerland (CH)", {"iso2": "CH", "fatfStatus": "Compliant"}, role="entity", risk=0.14, community=1, centrality=0.34),
        _n("hrj_01", "HighRiskJurisdiction", "FATF Grey/Black Corridor", {"fatfList": "Call for Action", "sanctionTier": "Tier-1"}, role="alert", risk=1.0, community=0, centrality=0.97, cp=True),
    ]
    edges = [
        _e("tm1", "tm_a1", "tm_tx1", "PERFORMS", {}, cp=True, weight=185.0),
        _e("tm2", "tm_tx1", "tm_a2", "BENEFITS_TO", {}, cp=True, weight=185.0),
        _e("tm3", "tm_a2", "tm_tx2", "PERFORMS", {}, cp=True, weight=182.4),
        _e("tm4", "tm_tx2", "tm_a3", "BENEFITS_TO", {}, cp=True, weight=182.4),
        _e("tm5", "tm_a3", "hrj_01", "LOCATED_IN", {"verifiedBy": "BIC Registry"}, cp=True),
        _e("tm6", "tm_a2", "tm_tx3", "PERFORMS", {}, weight=94.0),
        _e("tm7", "tm_tx3", "tm_a5", "BENEFITS_TO", {}, weight=94.0),
        _e("tm8", "tm_a5", "hrj_01", "LOCATED_IN", {"verifiedBy": "Correspondent BIC"}),
        _e("tm9", "tm_a1", "c_de", "LOCATED_IN", {}),
        _e("tm10", "tm_a4", "c_ch", "LOCATED_IN", {}),
        _e("tm11", "tm_a1", "tm_tx4", "PERFORMS", {}, weight=42.0),
        _e("tm12", "tm_tx4", "tm_a4", "BENEFITS_TO", {}, weight=42.0),
    ]
    apply_radial_layout(nodes, edges, "tm_a1", seed_angle=-math.pi / 2)
    return {
        "rootId": "tm_a1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["tm_a1", "tm_tx1", "tm_a2", "tm_tx2", "tm_a3", "hrj_01"],
        "explainabilitySummary": "Multi-hop correspondent wire trace uncovers $182.4K routed from a compliant German account through Riga into a FATF Tier-1 High-Risk Jurisdiction in 2 wire hops.",
        "telemetry": {"dbHits": 104, "rows": 12, "elapsedMs": 2.8, "sqlJoins": 6, "sqlMs": 2410, "sqlDbHits": 710000},
        "personas": {
            "sanctions_director": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full SWIFT MT103 references and IBANs visible."},
            "correspondent_analyst": {"redactedProperties": {"Account": ["iban"], "Transaction": ["swiftRef"]}, "prunedNodeIds": [], "summary": "IBAN and SWIFT references masked by Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Enforce Correspondent Hold on Baltic Transit #209",
            "description": "Block onward clearing from intermediary Acct #209 into high-risk corridors (0 DB writes).",
            "affectedNodeIds": ["tm_a2", "tm_tx2", "tm_tx3", "tm_a3", "tm_a5"],
            "metricDelta": "$276.4K high-risk corridor outflow intercepted pre-settlement",
        },
        "gds": {
            "algorithm": "Shortest Path + PageRank (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "2-hop correspondent transit via Riga bridges compliant DE accounts to FATF Tier-1 jurisdiction",
                "Swiss Logistics corridor remains 100% compliant with zero high-risk reachability",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 9. Transaction Fraud Detection — IEEE-CIS (finserv_tx)
# ---------------------------------------------------------------------------
def build_ieee_cis_fraud_graphs() -> dict[str, Any]:
    nodes = [
        _n("ie_tx1", "Transaction", "Card-Not-Present $2,480", {"amountUsd": 2480, "fraudProb": 0.96, "productCode": "W", "fastRpNorm": 1.84}, role="root", risk=0.96, community=0, centrality=0.95, cp=True),
        _n("ie_tx2", "Transaction", "Card-Not-Present $1,920", {"amountUsd": 1920, "fraudProb": 0.93, "productCode": "W", "fastRpNorm": 1.79}, role="alert", risk=0.93, community=0, centrality=0.88, cp=True),
        _n("ie_tx3", "Transaction", "Digital Goods $890", {"amountUsd": 890, "fraudProb": 0.89, "productCode": "C", "fastRpNorm": 1.62}, role="alert", risk=0.89, community=0, centrality=0.82),
        _n("ie_tx4", "Transaction", "Grocery POS $84", {"amountUsd": 84, "fraudProb": 0.03, "productCode": "H", "fastRpNorm": 0.41}, role="entity", risk=0.08, community=1, centrality=0.25),
        _n("ie_card1", "Card", "Visa **** 9104 (BIN 4147)", {"issuer": "Metro Bank", "cardType": "Credit", "panHash": "sha256:88a1c"}, role="alert", risk=0.91, community=0, centrality=0.87, cp=True),
        _n("ie_card2", "Card", "MC **** 3328 (BIN 5424)", {"issuer": "Pacific Trust", "cardType": "Debit", "panHash": "sha256:44b2e"}, role="alert", risk=0.88, community=0, centrality=0.81),
        _n("ie_card3", "Card", "Visa **** 1102 (BIN 4242)", {"issuer": "First National", "cardType": "Credit", "panHash": "sha256:11f9a"}, role="entity", risk=0.09, community=1, centrality=0.24),
        _n("ie_dev1", "Device", "Android Emulator #E-492", {"os": "Android 14", "screen": "1080x2400", "linkedCards": 5}, role="alert", risk=0.97, community=0, centrality=0.96, cp=True),
        _n("ie_dev2", "Device", "MacBook Pro Safari", {"os": "macOS 15", "screen": "2560x1600", "linkedCards": 1}, role="entity", risk=0.07, community=1, centrality=0.22),
        _n("ie_em1", "Email", "anon-drop99@mail.ru", {"domain": "mail.ru", "disposable": True}, role="alert", risk=0.92, community=0, centrality=0.85, cp=True),
        _n("ie_addr1", "Address", "Billing ZIP 33101-Miami", {"zip": "33101", "velocity24h": 14}, role="alert", risk=0.86, community=0, centrality=0.77),
        _n("ie_id1", "Identity", "Browser Fingerprint #FP-77", {"timezone": "UTC+3", "proxyDetected": True}, role="alert", risk=0.94, community=0, centrality=0.89),
    ]
    edges = [
        _e("ie1", "ie_tx1", "ie_card1", "USED_CARD", {}, cp=True),
        _e("ie2", "ie_tx1", "ie_dev1", "FROM_DEVICE", {}, cp=True),
        _e("ie3", "ie_tx2", "ie_dev1", "FROM_DEVICE", {}, cp=True),
        _e("ie4", "ie_tx2", "ie_em1", "HAS_EMAIL", {}, cp=True),
        _e("ie5", "ie_tx1", "ie_em1", "HAS_EMAIL", {}),
        _e("ie6", "ie_tx2", "ie_card2", "USED_CARD", {}),
        _e("ie7", "ie_tx3", "ie_card2", "USED_CARD", {}),
        _e("ie8", "ie_tx3", "ie_dev1", "FROM_DEVICE", {}),
        _e("ie9", "ie_tx1", "ie_addr1", "HAS_ADDRESS", {}),
        _e("ie10", "ie_tx3", "ie_addr1", "HAS_ADDRESS", {}),
        _e("ie11", "ie_id1", "ie_dev1", "FROM_DEVICE", {}),
        _e("ie12", "ie_tx4", "ie_card3", "USED_CARD", {}),
        _e("ie13", "ie_tx4", "ie_dev2", "FROM_DEVICE", {}),
    ]
    apply_radial_layout(nodes, edges, "ie_tx1", seed_angle=-math.pi / 2)
    return {
        "rootId": "ie_tx1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["ie_tx1", "ie_dev1", "ie_tx2", "ie_em1"],
        "explainabilitySummary": "Graph features (FastRP embeddings + Louvain community density + device degree) boost XGBoost ROC-AUC by +19% by linking 3 card-not-present attacks to Android Emulator #E-492.",
        "telemetry": {"dbHits": 122, "rows": 12, "elapsedMs": 3.3, "sqlJoins": 7, "sqlMs": 3480, "sqlDbHits": 960000},
        "personas": {
            "ml_fraud_lead": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full card BIN/hash metadata and FastRP graph features visible."},
            "model_auditor": {"redactedProperties": {"Card": ["panHash"], "Email": ["domain"]}, "prunedNodeIds": [], "summary": "Card hashes and email domains masked via Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Blacklist Android Emulator #E-492 & Disposable Email",
            "description": "Simulate real-time scoring decline on all cards touching Device #E-492 (0 DB writes).",
            "affectedNodeIds": ["ie_dev1", "ie_tx1", "ie_tx2", "ie_tx3", "ie_card1", "ie_card2"],
            "metricDelta": "$5,290 card-testing burst declined; +19% AUC lift validated",
        },
        "gds": {
            "algorithm": "FastRP + PageRank + Louvain + Degree (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Android Emulator #E-492 exhibits 5x higher card-degree centrality than legitimate devices",
                "FastRP 128-dim embeddings separate fraud cluster #0 from genuine POS cluster #1 cleanly",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 10. Customer Churn Prediction (finserv_tx)
# ---------------------------------------------------------------------------
def build_customer_churn() -> dict[str, Any]:
    nodes = [
        _n("ch_u1", "User", "Hannah Lind (At-Risk VIP)", {"tenureYrs": 6.4, "churnProb": 0.89, "annualSpendUsd": 48200, "phone": "+1-415-555-8821"}, role="root", risk=0.89, community=0, centrality=0.92, cp=True),
        _n("ch_u2", "User", "Devon Brooks (Churned)", {"tenureYrs": 4.1, "churnProb": 0.99, "annualSpendUsd": 31500, "phone": "+1-415-555-7102"}, role="alert", risk=0.97, community=0, centrality=0.88, cp=True),
        _n("ch_u3", "User", "Priya Nair (At-Risk)", {"tenureYrs": 5.2, "churnProb": 0.84, "annualSpendUsd": 39400, "phone": "+1-415-555-6634"}, role="alert", risk=0.85, community=0, centrality=0.81),
        _n("ch_u4", "User", "Tomás Vega (Loyal)", {"tenureYrs": 8.0, "churnProb": 0.09, "annualSpendUsd": 26800, "phone": "+1-415-555-1209"}, role="entity", risk=0.12, community=1, centrality=0.36),
        _n("ch_c1", "Card", "Sapphire Reserve ****4412", {"spendDelta90d": "-64%", "rewardTier": "Platinum"}, role="alert", risk=0.87, community=0, centrality=0.84, cp=True),
        _n("ch_c2", "Card", "Sapphire Reserve ****8891", {"spendDelta90d": "-98%", "rewardTier": "Platinum"}, role="alert", risk=0.96, community=0, centrality=0.82, cp=True),
        _n("ch_c3", "Card", "Freedom Unlimited ****2109", {"spendDelta90d": "+12%", "rewardTier": "Standard"}, role="entity", risk=0.14, community=1, centrality=0.32),
        _n("ch_t1", "Transaction", "Competitor Balance Xfer $8,400", {"amountUsd": 8400, "category": "FinTech Transfer"}, role="alert", risk=0.93, community=0, centrality=0.86, cp=True),
        _n("ch_t2", "Transaction", "Neobank Funding $11,200", {"amountUsd": 11200, "category": "FinTech Transfer"}, role="alert", risk=0.96, community=0, centrality=0.85, cp=True),
        _n("ch_t3", "Transaction", "Airline Lounge Fee $450", {"amountUsd": 450, "category": "Travel"}, role="entity", risk=0.41, community=0, centrality=0.51),
        _n("ch_t4", "Transaction", "Whole Foods $218", {"amountUsd": 218, "category": "Grocery"}, role="entity", risk=0.10, community=1, centrality=0.28),
        _n("ch_m1", "Merchant", "NeoBank Digital Wallet", {"mcc": "6012", "churnSignalWeight": 0.94}, role="alert", risk=0.95, community=0, centrality=0.96, cp=True),
        _n("ch_m2", "Merchant", "Delta SkyClub", {"mcc": "4511", "churnSignalWeight": 0.32}, role="entity", risk=0.35, community=0, centrality=0.48),
        _n("ch_m3", "Merchant", "Whole Foods Market", {"mcc": "5411", "churnSignalWeight": 0.08}, role="entity", risk=0.09, community=1, centrality=0.27),
    ]
    edges = [
        _e("cu1", "ch_u1", "ch_c1", "OWNS", {}, cp=True),
        _e("cu2", "ch_c1", "ch_t1", "PERFORMED", {}, cp=True, weight=8.4),
        _e("cu3", "ch_t1", "ch_m1", "TO", {}, cp=True),
        _e("cu4", "ch_u2", "ch_c2", "OWNS", {}, cp=True),
        _e("cu5", "ch_c2", "ch_t2", "PERFORMED", {}, cp=True, weight=11.2),
        _e("cu6", "ch_t2", "ch_m1", "TO", {}, cp=True),
        _e("cu7", "ch_u1", "ch_m1", "SHOPPED_AT", {"txCount90d": 6}),
        _e("cu8", "ch_u3", "ch_m1", "SHOPPED_AT", {"txCount90d": 4}),
        _e("cu9", "ch_c1", "ch_t3", "PERFORMED", {}, weight=0.45),
        _e("cu10", "ch_t3", "ch_m2", "TO", {}),
        _e("cu11", "ch_u3", "ch_m2", "SHOPPED_AT", {"txCount90d": 3}),
        _e("cu12", "ch_u4", "ch_c3", "OWNS", {}),
        _e("cu13", "ch_c3", "ch_t4", "PERFORMED", {}, weight=0.22),
        _e("cu14", "ch_t4", "ch_m3", "TO", {}),
        _e("cu15", "ch_u4", "ch_m3", "SHOPPED_AT", {"txCount90d": 19}),
    ]
    apply_radial_layout(nodes, edges, "ch_u1", seed_angle=-math.pi / 2)
    return {
        "rootId": "ch_u1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["ch_u1", "ch_c1", "ch_t1", "ch_m1", "ch_t2", "ch_c2", "ch_u2"],
        "explainabilitySummary": "FastRP merchant-co-occurrence embeddings link VIP customer Hannah Lind to recently churned peer Devon Brooks through repeated NeoBank Wallet funding transfers — 2.8x earlier retention precision.",
        "telemetry": {"dbHits": 116, "rows": 14, "elapsedMs": 3.2, "sqlJoins": 6, "sqlMs": 2590, "sqlDbHits": 720000},
        "personas": {
            "retention_vp": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full VIP customer spend and contact info visible for retention outreach."},
            "marketing_analyst": {"redactedProperties": {"User": ["phone", "annualSpendUsd"]}, "prunedNodeIds": [], "summary": "Customer phone numbers and exact spend redacted via RBAC."},
        },
        "whatIf": {
            "title": "Trigger Personalized 50K Points Retention Offer",
            "description": "Simulate targeted retention campaign for Hannah Lind & Priya Nair before balance transfer completes.",
            "affectedNodeIds": ["ch_u1", "ch_u3", "ch_c1"],
            "metricDelta": "$87.6K annual VIP card spend retained (2.8x precision vs tabular)",
        },
        "gds": {
            "algorithm": "FastRP Embeddings + PageRank (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "NeoBank Digital Wallet ranks #1 in churn-bridge PageRank across Platinum cardholders",
                "Hannah Lind's FastRP embedding is 0.91 cosine-similar to churned cohort member Devon Brooks",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 11. Mule Account Mitigation (finserv_tx)
# ---------------------------------------------------------------------------
def build_mule_account_mitigation() -> dict[str, Any]:
    nodes = [
        _n("mu_a1", "Account", "Victim Acct #1001", {"balanceUsd": 4100, "accountAgeDays": 1820, "iban": "GB29-1001"}, role="root", risk=0.52, community=0, centrality=0.61, cp=True),
        _n("mu_a2", "Account", "Victim Acct #1002", {"balanceUsd": 6800, "accountAgeDays": 1410, "iban": "GB29-1002"}, role="entity", risk=0.49, community=0, centrality=0.58),
        _n("mu_a3", "Account", "Victim Acct #1003", {"balanceUsd": 2900, "accountAgeDays": 980, "iban": "GB29-1003"}, role="entity", risk=0.45, community=0, centrality=0.54),
        _n("mu_hub", "Account", "Mule Funnel #9904 (Bridge)", {"balanceUsd": 140, "accountAgeDays": 19, "betweenness": 4.6, "iban": "GB29-9904"}, role="alert", risk=0.99, community=1, centrality=0.99, cp=True),
        _n("mu_a5", "Account", "Layering Mule #9908", {"balanceUsd": 310, "accountAgeDays": 24, "betweenness": 2.9, "iban": "GB29-9908"}, role="alert", risk=0.94, community=1, centrality=0.88, cp=True),
        _n("mu_cash", "Account", "Crypto Cash-Out #9999", {"balanceUsd": 124500, "accountAgeDays": 11, "iban": "EE41-9999"}, role="alert", risk=0.98, community=2, centrality=0.93, cp=True),
        _n("mu_a7", "Account", "Local Grocery #3010", {"balanceUsd": 42000, "accountAgeDays": 2100, "iban": "GB29-3010"}, role="entity", risk=0.08, community=3, centrality=0.22),
        _n("mu_c1", "Customer", "Margaret Ellis (Victim)", {"age": 72, "kycTier": "Retail", "phone": "+44-7700-900112"}, role="entity", risk=0.41, community=0, centrality=0.45, cp=True),
        _n("mu_c2", "Customer", "Liam O'Connor (Recruited Mule)", {"age": 21, "kycTier": "Student", "phone": "+44-7700-900884"}, role="alert", risk=0.96, community=1, centrality=0.91, cp=True),
        _n("mu_c3", "Customer", "Sasha Petrov (Controller)", {"age": 34, "kycTier": "Offshore", "phone": "+372-555-0199"}, role="alert", risk=0.99, community=2, centrality=0.94, cp=True),
        _n("mu_c4", "Customer", "Arthur Bell (Victim)", {"age": 68, "kycTier": "Retail", "phone": "+44-7700-900321"}, role="entity", risk=0.38, community=0, centrality=0.42),
        _n("mu_c5", "Customer", "Chloe Patel (Verified)", {"age": 39, "kycTier": "Retail", "phone": "+44-7700-900419"}, role="entity", risk=0.09, community=3, centrality=0.21),
    ]
    edges = [
        _e("mm1", "mu_c1", "mu_a1", "HAS_ACCOUNT", {}, cp=True),
        _e("mm2", "mu_a1", "mu_hub", "TRANSFERS_TO", {"amountUsd": 18500, "speedMin": 4}, cp=True, weight=18.5),
        _e("mm3", "mu_a2", "mu_hub", "TRANSFERS_TO", {"amountUsd": 24000, "speedMin": 6}, weight=24.0),
        _e("mm4", "mu_a3", "mu_hub", "TRANSFERS_TO", {"amountUsd": 14200, "speedMin": 9}, weight=14.2),
        _e("mm5", "mu_hub", "mu_a5", "TRANSFERS_TO", {"amountUsd": 56100, "speedMin": 11}, cp=True, weight=56.1),
        _e("mm6", "mu_a5", "mu_cash", "TRANSFERS_TO", {"amountUsd": 55800, "speedMin": 7}, cp=True, weight=55.8),
        _e("mm7", "mu_c2", "mu_hub", "HAS_ACCOUNT", {}, cp=True),
        _e("mm8", "mu_c2", "mu_a5", "HAS_ACCOUNT", {}),
        _e("mm9", "mu_c3", "mu_cash", "HAS_ACCOUNT", {}, cp=True),
        _e("mm10", "mu_c4", "mu_a2", "HAS_ACCOUNT", {}),
        _e("mm11", "mu_c5", "mu_a7", "HAS_ACCOUNT", {}),
        _e("mm12", "mu_a1", "mu_a7", "TRANSFERS_TO", {"amountUsd": 120, "speedMin": 0}, weight=0.12),
    ]
    apply_radial_layout(nodes, edges, "mu_a1", seed_angle=-math.pi / 2)
    return {
        "rootId": "mu_a1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["mu_a1", "mu_hub", "mu_a5", "mu_cash", "mu_c3"],
        "explainabilitySummary": "Betweenness centrality flags 19-day-old Mule Funnel #9904 (4.6x normal bridge centrality) aggregating 3 APP-scam victims and forwarding $55.8K to offshore crypto cash-out within 18 minutes.",
        "telemetry": {"dbHits": 102, "rows": 12, "elapsedMs": 2.6, "sqlJoins": 6, "sqlMs": 2890, "sqlDbHits": 810000},
        "personas": {
            "fincrime_lead": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full victim & mule account IBANs and phone numbers visible."},
            "branch_teller": {"redactedProperties": {"Account": ["iban"], "Customer": ["phone"]}, "prunedNodeIds": [], "summary": "Customer phone numbers and IBANs masked by Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Freeze Mule Funnel #9904 & Layering Mule #9908",
            "description": "Simulate cutting the high-betweenness mule bridge before funds exit to Crypto Cash-Out #9999.",
            "affectedNodeIds": ["mu_hub", "mu_a5", "mu_cash"],
            "metricDelta": "$56,100 APP-scam proceeds intercepted before crypto exit",
        },
        "gds": {
            "algorithm": "Betweenness Centrality + PageRank + Shortest Path (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Mule Funnel #9904 scores 4.6x higher betweenness centrality than any retail account",
                "Pass-through ratio is 99.1% ($56.1K out vs $56.7K in within 11 minutes)",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 12. Insurance Quote Fraud (insurance)
# ---------------------------------------------------------------------------
def build_quote_fraud() -> dict[str, Any]:
    nodes = [
        _n("qf_1", "Quote", "Quote #Q-101 ($1,840/yr)", {"quotedPremiumUsd": 1840, "declaredMileage": 18000, "garagingZip": "90210", "applicantIp": "198.51.100.42", "timestamp": "14:02"}, role="root", risk=0.42, community=0, centrality=0.78, cp=True),
        _n("qf_2", "Quote", "Quote #Q-102 ($1,520/yr)", {"quotedPremiumUsd": 1520, "declaredMileage": 12000, "garagingZip": "90210", "applicantIp": "198.51.100.42", "timestamp": "14:06"}, role="alert", risk=0.68, community=0, centrality=0.83, cp=True),
        _n("qf_3", "Quote", "Quote #Q-103 ($1,210/yr)", {"quotedPremiumUsd": 1210, "declaredMileage": 6000, "garagingZip": "90210", "applicantIp": "198.51.100.42", "timestamp": "14:09"}, role="alert", risk=0.82, community=0, centrality=0.87, cp=True),
        _n("qf_4", "Quote", "Quote #Q-104 ($940/yr)", {"quotedPremiumUsd": 940, "declaredMileage": 3000, "garagingZip": "93514", "applicantIp": "198.51.100.42", "timestamp": "14:13"}, role="alert", risk=0.92, community=0, centrality=0.91, cp=True),
        _n("qf_5", "Quote", "Quote #Q-105 ($780/yr · Prior Loss Removed)", {"quotedPremiumUsd": 780, "declaredMileage": 2500, "garagingZip": "93514", "applicantIp": "198.51.100.42", "timestamp": "14:17"}, role="alert", risk=0.97, community=0, centrality=0.95, cp=True),
        _n("qf_6", "Quote", "Quote #Q-106 ($710/yr · Bound)", {"quotedPremiumUsd": 710, "declaredMileage": 2000, "garagingZip": "93514", "applicantIp": "198.51.100.42", "timestamp": "14:20"}, role="alert", risk=0.99, community=0, centrality=0.97, cp=True),
        _n("qf_7", "Quote", "Quote #Q-201 (Alias Session)", {"quotedPremiumUsd": 740, "declaredMileage": 2000, "garagingZip": "93514", "applicantIp": "198.51.100.43", "timestamp": "14:24"}, role="alert", risk=0.91, community=0, centrality=0.82),
        _n("qf_8", "Quote", "Quote #Q-301 (Genuine Shopper)", {"quotedPremiumUsd": 1410, "declaredMileage": 11000, "garagingZip": "60614", "applicantIp": "203.0.113.19", "timestamp": "13:10"}, role="entity", risk=0.11, community=1, centrality=0.31),
        _n("qf_9", "Quote", "Quote #Q-302 (Deductible Tweak)", {"quotedPremiumUsd": 1340, "declaredMileage": 11000, "garagingZip": "60614", "applicantIp": "203.0.113.19", "timestamp": "13:14"}, role="entity", risk=0.14, community=1, centrality=0.29),
        _n("qf_10", "Quote", "Quote #Q-401 (Genuine Renewal)", {"quotedPremiumUsd": 1190, "declaredMileage": 9500, "garagingZip": "02116", "applicantIp": "203.0.113.88", "timestamp": "11:45"}, role="entity", risk=0.08, community=2, centrality=0.24),
        _n("qf_11", "Quote", "Quote #Q-202 (Broker Replay)", {"quotedPremiumUsd": 725, "declaredMileage": 2200, "garagingZip": "93514", "applicantIp": "198.51.100.43", "timestamp": "14:29"}, role="alert", risk=0.89, community=0, centrality=0.77),
        _n("qf_12", "Quote", "Quote #Q-501 (Fleet Quote)", {"quotedPremiumUsd": 4200, "declaredMileage": 24000, "garagingZip": "75201", "applicantIp": "192.0.2.77", "timestamp": "09:15"}, role="entity", risk=0.16, community=2, centrality=0.27),
    ]
    edges = [
        _e("qf_e1", "qf_1", "qf_2", "NEXT_QUOTE", {"deltaMin": 4, "changedField": "declaredMileage"}, cp=True),
        _e("qf_e2", "qf_2", "qf_3", "NEXT_QUOTE", {"deltaMin": 3, "changedField": "declaredMileage"}, cp=True),
        _e("qf_e3", "qf_3", "qf_4", "NEXT_QUOTE", {"deltaMin": 4, "changedField": "garagingZip"}, cp=True),
        _e("qf_e4", "qf_4", "qf_5", "NEXT_QUOTE", {"deltaMin": 4, "changedField": "priorLossRemoved"}, cp=True),
        _e("qf_e5", "qf_5", "qf_6", "NEXT_QUOTE", {"deltaMin": 3, "changedField": "boundPolicy"}, cp=True),
        _e("qf_e6", "qf_6", "qf_7", "SIMILARITY", {"jaccardScore": 0.94, "sharedVin": True}),
        _e("qf_e7", "qf_7", "qf_11", "NEXT_QUOTE", {"deltaMin": 5, "changedField": "driverAge"}),
        _e("qf_e8", "qf_5", "qf_7", "SIMILARITY", {"jaccardScore": 0.91, "sharedVin": True}),
        _e("qf_e9", "qf_1", "qf_6", "SIMILARITY", {"jaccardScore": 0.86, "premiumDropPct": -61.4}),
        _e("qf_e10", "qf_8", "qf_9", "NEXT_QUOTE", {"deltaMin": 4, "changedField": "deductible"}),
        _e("qf_e11", "qf_8", "qf_9", "SIMILARITY", {"jaccardScore": 0.97, "premiumDropPct": -5.0}),
        _e("qf_e12", "qf_10", "qf_12", "SIMILARITY", {"jaccardScore": 0.12, "premiumDropPct": 0.0}),
    ]
    apply_radial_layout(nodes, edges, "qf_1", seed_angle=-math.pi / 2)
    return {
        "rootId": "qf_1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["qf_1", "qf_2", "qf_3", "qf_4", "qf_5", "qf_6"],
        "explainabilitySummary": "5-step sequential NEXT_QUOTE chain catches systematic quote-manipulation ('fronting') dropping annual premium 61% ($1,840 -> $710) in 18 minutes by mutating mileage, ZIP, and prior-loss history.",
        "telemetry": {"dbHits": 88, "rows": 12, "elapsedMs": 2.3, "sqlJoins": 6, "sqlMs": 2350, "sqlDbHits": 640000},
        "personas": {
            "underwriting_siu": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full applicant IP, garaging ZIP, and quote mutation history visible."},
            "sales_agent": {"redactedProperties": {"Quote": ["applicantIp"]}, "prunedNodeIds": ["qf_7", "qf_11"], "summary": "Applicant IP masked and SIU alias replay quotes pruned via PBAC."},
        },
        "whatIf": {
            "title": "Hold Policy Bind & Trigger Automated Underwriting Verification",
            "description": "Block auto-bind on Quote #Q-106 and flag linked alias quotes #Q-201/#Q-202 (0 DB writes).",
            "affectedNodeIds": ["qf_5", "qf_6", "qf_7", "qf_11"],
            "metricDelta": "$1,130/yr premium leakage prevented before policy issuance",
        },
        "gds": {
            "algorithm": "Node Similarity + Sequential Path Analysis (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "6-quote chain drops premium by 61.4% while keeping identical VIN & applicant IP",
                "Genuine shopper #Q-301/#Q-302 changes only deductible (-5% premium) — zero false positive",
            ],
        },
    }


FINSERV_INSURANCE_BUILDERS = {
    "mutual-fund-dependency": build_mutual_fund_dependency,
    "regulatory-dependency-mapping": build_regulatory_dependency_mapping,
    "portfolio-diversification": build_portfolio_diversification,
    "automated-facial-recognition": build_automated_facial_recognition,
    "deposit-analysis": build_deposit_analysis,
    "synthetic-identity-fraud": build_synthetic_identity_fraud,
    "transaction-ring": build_transaction_ring,
    "transaction-monitoring": build_transaction_monitoring,
    "ieee-cis-fraud-graphs": build_ieee_cis_fraud_graphs,
    "customer-churn": build_customer_churn,
    "mule-account-mitigation": build_mule_account_mitigation,
    "quote-fraud": build_quote_fraud,
}
