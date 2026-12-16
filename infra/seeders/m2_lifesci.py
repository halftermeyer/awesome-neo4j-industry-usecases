"""Hand-crafted Milestone-2 Flagship graph builders for Life Sciences & Healthcare (9 use cases).

Covers:
  lifesci_rd (5): pipeline-intelligence, publication-intelligence, patent-intelligence,
                  single-omics, multi-omics
  lifesci_cq (4): drug-safety, chemicals-of-concern, deviation-root-cause, recall-traceability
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
# 1. Pipeline Intelligence (lifesci_rd)
# ---------------------------------------------------------------------------
def build_pipeline_intelligence() -> dict[str, Any]:
    nodes = [
        _n("pi_co1", "Company", "Helios BioPharma (Sponsor)", {"hq": "Basel", "marketCapBn": 148, "dealBudgetUsdM": 950}, role="root", risk=0.62, community=0, centrality=0.91, cp=True),
        _n("pi_co2", "Company", "Apex Oncology Inc.", {"hq": "Boston", "marketCapBn": 42, "dealBudgetUsdM": 420}, role="alert", risk=0.88, community=1, centrality=0.86, cp=True),
        _n("pi_co3", "Company", "Veridian Therapeutics", {"hq": "Zurich", "marketCapBn": 19, "dealBudgetUsdM": 180}, role="alert", risk=0.84, community=1, centrality=0.79),
        _n("pi_d1", "Drug", "HLX-402 (Bispecific mAb)", {"modality": "Bispecific Antibody", "route": "IV"}, role="entity", risk=0.74, community=0, centrality=0.85, cp=True),
        _n("pi_d2", "Drug", "APX-910 (Small Molecule)", {"modality": "Kinase Inhibitor", "route": "Oral"}, role="alert", risk=0.91, community=1, centrality=0.89, cp=True),
        _n("pi_d3", "Drug", "VRD-118 (ADC)", {"modality": "Antibody-Drug Conjugate", "route": "IV"}, role="alert", risk=0.86, community=1, centrality=0.82),
        _n("pi_ct1", "ClinicalTrial", "NCT06142810 (KEY-NSCLC)", {"enrollment": 640, "completion": "2027-Q2"}, role="entity", risk=0.71, community=0, centrality=0.78),
        _n("pi_ct2", "ClinicalTrial", "NCT06299104 (APEX-LUNG)", {"enrollment": 520, "completion": "2026-Q4"}, role="alert", risk=0.92, community=1, centrality=0.87),
        _n("pi_ct3", "ClinicalTrial", "NCT06311088 (VRD-SOLID)", {"enrollment": 310, "completion": "2027-Q1"}, role="entity", risk=0.78, community=1, centrality=0.73),
        _n("pi_ph3", "Phase", "Phase III Pivotal", {"successProbPct": 58}, role="alert", risk=0.85, community=1, centrality=0.81),
        _n("pi_ph2", "Phase", "Phase II Expansion", {"successProbPct": 31}, role="entity", risk=0.52, community=0, centrality=0.62),
        _n("pi_pr1", "Protein", "EGFR (L858R / T790M)", {"uniprot": "P00533", "druggability": 0.96}, role="alert", risk=0.96, community=0, centrality=0.98, cp=True),
        _n("pi_gn1", "Gene", "EGFR (Chr 7p11.2)", {"hgnc": "HGNC:3236", "mutationFreqPct": 32.4}, role="entity", risk=0.82, community=0, centrality=0.84, cp=True),
        _n("pi_dis1", "Disease", "Non-Small Cell Lung Cancer", {"icd10": "C34.9", "marketSizeUsdBn": 34.2}, role="alert", risk=0.90, community=0, centrality=0.92, cp=True),
    ]
    edges = [
        _e("pi1", "pi_co1", "pi_d1", "IN_PIPELINE", {}, cp=True),
        _e("pi2", "pi_d1", "pi_pr1", "TARGETS", {"ic50Nm": 1.4}, cp=True),
        _e("pi3", "pi_d2", "pi_pr1", "TARGETS", {"ic50Nm": 0.9}, cp=True),
        _e("pi4", "pi_co2", "pi_d2", "IN_PIPELINE", {}, cp=True),
        _e("pi5", "pi_gn1", "pi_pr1", "CODES_FOR", {}, cp=True),
        _e("pi6", "pi_gn1", "pi_dis1", "ASSOCIATED_WITH", {"gwasScore": 0.94}, cp=True),
        _e("pi6b", "pi_d1", "pi_dis1", "TREATS", {}, cp=True),
        _e("pi6c", "pi_d2", "pi_dis1", "TREATS", {}),
        _e("pi6d", "pi_d3", "pi_dis1", "TREATS", {}),
        _e("pi7", "pi_co3", "pi_d3", "IN_PIPELINE", {}),
        _e("pi8", "pi_d3", "pi_pr1", "TARGETS", {"ic50Nm": 2.1}),
        _e("pi9", "pi_d1", "pi_ct1", "INVESTIGATED_IN", {}),
        _e("pi10", "pi_d2", "pi_ct2", "INVESTIGATED_IN", {}),
        _e("pi11", "pi_d3", "pi_ct3", "INVESTIGATED_IN", {}),
        _e("pi12", "pi_ct1", "pi_ph2", "HAS_PHASE", {}),
        _e("pi13", "pi_ct2", "pi_ph3", "HAS_PHASE", {}),
        _e("pi14", "pi_ct3", "pi_ph3", "HAS_PHASE", {}),
        _e("pi15", "pi_ct2", "pi_dis1", "ASSOCIATED_WITH", {}),
    ]
    apply_radial_layout(nodes, edges, "pi_co1", seed_angle=-math.pi / 2)
    return {
        "rootId": "pi_co1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["pi_co1", "pi_d1", "pi_pr1", "pi_d2", "pi_co2"],
        "explainabilitySummary": "4-hop target-overlap traversal reveals 2 rival Phase III assets (APX-910 & VRD-118) converging on EGFR 6 months ahead of Helios BioPharma's HLX-402 readout.",
        "telemetry": {"dbHits": 124, "rows": 14, "elapsedMs": 3.4, "sqlJoins": 7, "sqlMs": 3180, "sqlDbHits": 870000},
        "personas": {
            "bd_strategy_vp": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full M&A deal budgets and rival Phase III target overlap visible."},
            "external_partner": {"redactedProperties": {"Company": ["dealBudgetUsdM"]}, "prunedNodeIds": ["pi_d3", "pi_ct3"], "summary": "Internal M&A budgets redacted and confidential ADC watch-list pruned via PBAC."},
        },
        "whatIf": {
            "title": "Pivot HLX-402 to Co-Target EGFR + MET Resistance Cohort",
            "description": "Evaluate differentiating HLX-402 away from crowded Phase III EGFR monotherapy (0 DB writes).",
            "affectedNodeIds": ["pi_d1", "pi_ct1", "pi_pr1", "pi_dis1"],
            "metricDelta": "4 crowded rival trials bypassed; 18-month first-in-class window opened",
        },
        "gds": {
            "algorithm": "Node Similarity + PageRank (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Protein EGFR (P00533) carries highest target contention across 3 competing Phase II/III trials",
                "Apex Oncology's NCT06299104 leads enrollment velocity by 2 quarters",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 2. Publication Intelligence (lifesci_rd)
# ---------------------------------------------------------------------------
def build_publication_intelligence() -> dict[str, Any]:
    nodes = [
        _n("pub_1", "Publication", "Nature Med 2025: TREM2 Microglia", {"pmid": "39841022", "citations": 284, "year": 2025, "internalRating": "Tier-1 KOL"}, role="root", risk=0.84, community=0, centrality=0.95, cp=True),
        _n("pub_2", "Publication", "Cell 2025: R47H Lipid Signaling", {"pmid": "39910482", "citations": 192, "year": 2025, "internalRating": "Breakthrough"}, role="alert", risk=0.91, community=0, centrality=0.91, cp=True),
        _n("pub_3", "Publication", "Science 2024: ApoE4-TREM2 Axis", {"pmid": "38721904", "citations": 418, "year": 2024, "internalRating": "Foundational"}, role="entity", risk=0.76, community=0, centrality=0.87),
        _n("pub_4", "Publication", "Lancet Neuro 2026: Biomarker Panel", {"pmid": "40112944", "citations": 64, "year": 2026, "internalRating": "Emerging"}, role="alert", risk=0.88, community=1, centrality=0.82),
        _n("au_1", "Author", "Dr. Mei-Ling Zhou", {"hIndex": 68, "kolScore": 0.96, "email": "mzhou@broad.org"}, role="alert", risk=0.92, community=0, centrality=0.94, cp=True),
        _n("au_2", "Author", "Prof. Henrik Lindqvist", {"hIndex": 54, "kolScore": 0.89, "email": "hlind@ki.se"}, role="entity", risk=0.78, community=1, centrality=0.81),
        _n("au_3", "Author", "Dr. Amara Okafor", {"hIndex": 41, "kolScore": 0.83, "email": "aokafor@stanford.edu"}, role="entity", risk=0.72, community=1, centrality=0.74),
        _n("inst_1", "Institution", "Broad Institute of MIT & Harvard", {"country": "US", "grantFundingM": 420}, role="entity", risk=0.68, community=0, centrality=0.85, cp=True),
        _n("inst_2", "Institution", "Karolinska Institutet", {"country": "SE", "grantFundingM": 210}, role="entity", risk=0.62, community=1, centrality=0.72),
        _n("gn_trem2", "Gene", "TREM2", {"hgnc": "HGNC:17761", "mentions24m": 612}, role="alert", risk=0.96, community=0, centrality=0.98, cp=True),
        _n("gn_apoe", "Gene", "APOE", {"hgnc": "HGNC:613", "mentions24m": 1840}, role="entity", risk=0.81, community=0, centrality=0.86),
        _n("snp_r47h", "SNP", "rs75932628 (R47H)", {"oddsRatio": 3.4, "maf": 0.003}, role="alert", risk=0.95, community=0, centrality=0.93, cp=True),
        _n("dis_ad", "Disease", "Alzheimer's Disease", {"mesh": "D000544", "unmetNeed": "Critical"}, role="alert", risk=0.90, community=0, centrality=0.92, cp=True),
    ]
    edges = [
        _e("pu1", "pub_1", "au_1", "HAS_AUTHOR", {"position": "senior"}, cp=True),
        _e("pu2", "au_1", "inst_1", "AFFILIATED_WITH", {}),
        _e("pu3", "pub_1", "gn_trem2", "MENTIONS", {"sentiment": "activating"}, cp=True),
        _e("pu4", "pub_1", "snp_r47h", "MENTIONS_VARIANT", {"effectSize": 3.4}, cp=True),
        _e("pu5", "pub_2", "snp_r47h", "MENTIONS_VARIANT", {"effectSize": 3.1}, cp=True),
        _e("pu6", "pub_2", "dis_ad", "MENTIONS", {"clinicalRelevance": "high"}, cp=True),
        _e("pu7", "pub_1", "pub_3", "CITES", {}),
        _e("pu8", "pub_2", "pub_1", "CITES", {}, cp=True),
        _e("pu9", "pub_4", "pub_2", "CITES", {}),
        _e("pu10", "pub_4", "au_2", "HAS_AUTHOR", {"position": "first"}),
        _e("pu11", "au_2", "inst_2", "AFFILIATED_WITH", {}),
        _e("pu12", "pub_2", "au_3", "HAS_AUTHOR", {"position": "corresponding"}),
        _e("pu13", "pub_3", "gn_apoe", "MENTIONS", {}),
        _e("pu14", "pub_3", "gn_trem2", "MENTIONS", {}),
        _e("pu15", "pub_4", "dis_ad", "MENTIONS", {}),
    ]
    apply_radial_layout(nodes, edges, "pub_1", seed_angle=-math.pi / 2)
    return {
        "rootId": "pub_1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["pub_1", "snp_r47h", "pub_2", "dis_ad"],
        "explainabilitySummary": "Citation PageRank over PubMed + variant co-mentions surfaces the TREM2 R47H (rs75932628) microglial activation signal 18 months ahead of Phase II trial registries.",
        "telemetry": {"dbHits": 119, "rows": 13, "elapsedMs": 3.1, "sqlJoins": 6, "sqlMs": 2640, "sqlDbHits": 750000},
        "personas": {
            "medical_affairs": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full KOL contact details and internal scientific ratings visible."},
            "external_agency": {"redactedProperties": {"Author": ["email"], "Publication": ["internalRating"]}, "prunedNodeIds": [], "summary": "KOL emails and internal advisory ratings masked via RBAC."},
        },
        "whatIf": {
            "title": "Engage Top 2 Citation-Hub KOLs for Advisory Board",
            "description": "Simulate prioritizing Dr. Zhou (Broad) & Prof. Lindqvist (Karolinska) for TREM2 biomarker trial design.",
            "affectedNodeIds": ["au_1", "au_2", "pub_1", "pub_4", "gn_trem2"],
            "metricDelta": "18-month translational signal lead captured across 2 citation hubs",
        },
        "gds": {
            "algorithm": "Citation PageRank (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Dr. Mei-Ling Zhou ranks #1 in citation-weighted KOL influence (0.96)",
                "Variant rs75932628 bridges 3 high-impact journals directly to Alzheimer's Disease",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 3. Patent Intelligence (lifesci_rd)
# ---------------------------------------------------------------------------
def build_patent_intelligence() -> dict[str, Any]:
    nodes = [
        _n("pat_1", "Patent", "US-11,842,910-B2 (Core Composition)", {"filingYear": 2021, "expiry": "2041-06", "ftoRisk": "Blocking", "legalCounselNote": "Requires license or design-around"}, role="root", risk=0.95, community=0, centrality=0.96, cp=True),
        _n("pat_2", "Patent", "EP-4,119,022-A1 (Formulation)", {"filingYear": 2022, "expiry": "2042-09", "ftoRisk": "High", "legalCounselNote": "Dependent on US-11,842,910"}, role="alert", risk=0.89, community=0, centrality=0.88, cp=True),
        _n("pat_3", "Patent", "WO-2024/198402 (Combination)", {"filingYear": 2024, "expiry": "2044-03", "ftoRisk": "Medium", "legalCounselNote": "Pending PCT examination"}, role="entity", risk=0.66, community=1, centrality=0.72),
        _n("fam_1", "Family", "INPADOC Family #882104", {"jurisdictions": 14, "activeCount": 11}, role="entity", risk=0.82, community=0, centrality=0.84),
        _n("own_1", "Owner", "NovaGen Therapeutics AG", {"country": "CH", "litigationScore": 0.91}, role="alert", risk=0.91, community=0, centrality=0.89, cp=True),
        _n("own_2", "Owner", "Kestrel BioLabs Ltd", {"country": "UK", "litigationScore": 0.42}, role="entity", risk=0.45, community=1, centrality=0.52),
        _n("cl_1", "Claim", "Claim 1 (Independent Markush)", {"claimNo": 1, "scope": "Broad", "breadthScore": 0.97}, role="alert", risk=0.97, community=0, centrality=0.95, cp=True),
        _n("cl_2", "Claim", "Claim 4 (Linker Subclaim)", {"claimNo": 4, "scope": "Dependent", "breadthScore": 0.84}, role="alert", risk=0.91, community=0, centrality=0.87, cp=True),
        _n("cl_3", "Claim", "Claim 12 (Cleavable Payload)", {"claimNo": 12, "scope": "Dependent", "breadthScore": 0.78}, role="alert", risk=0.88, community=0, centrality=0.83, cp=True),
        _n("cl_4", "Claim", "Claim 19 (Dosing Regimen)", {"claimNo": 19, "scope": "Method", "breadthScore": 0.62}, role="entity", risk=0.59, community=1, centrality=0.61),
        _n("tgt_1", "Target", "HER2 / ERBB2 Receptor", {"uniprot": "P04626", "patentDensity": "Very High"}, role="alert", risk=0.94, community=0, centrality=0.93, cp=True),
        _n("mech_1", "Mechanism", "Topoisomerase-I Inhibitor ADC", {"class": "ADC Payload"}, role="entity", risk=0.79, community=0, centrality=0.76),
        _n("dis_bc", "Disease", "HER2-Low Breast Cancer", {"icd10": "C50.9"}, role="entity", risk=0.74, community=0, centrality=0.71),
    ]
    edges = [
        _e("pa1", "pat_1", "fam_1", "BELONGS_TO", {}),
        _e("pa2", "pat_2", "fam_1", "BELONGS_TO", {}),
        _e("pa3", "pat_1", "own_1", "HAS_OWNER", {}, cp=True),
        _e("pa4", "pat_2", "own_1", "HAS_OWNER", {}),
        _e("pa5", "pat_3", "own_2", "HAS_OWNER", {}),
        _e("pa6", "pat_1", "cl_1", "HAS_CLAIM", {}, cp=True),
        _e("pa7", "cl_1", "cl_2", "HAS_SUBCLAIM", {"tier": 2}, cp=True),
        _e("pa8", "cl_2", "cl_3", "HAS_SUBCLAIM", {"tier": 3}, cp=True),
        _e("pa9", "cl_3", "tgt_1", "MENTIONS_TARGET", {}, cp=True),
        _e("pa10", "pat_2", "pat_1", "CITES", {"citationType": "backward"}),
        _e("pa11", "pat_3", "pat_2", "CITES", {"citationType": "backward"}),
        _e("pa12", "pat_2", "cl_4", "HAS_CLAIM", {}),
        _e("pa13", "cl_3", "mech_1", "MENTIONS_TARGET", {}),
        _e("pa14", "cl_4", "dis_bc", "MENTIONS_TARGET", {}),
        _e("pa15", "pat_1", "dis_bc", "TREATS", {}),
        _e("pa16", "pat_2", "dis_bc", "TREATS", {}),
    ]
    apply_radial_layout(nodes, edges, "pat_1", seed_angle=-math.pi / 2)
    return {
        "rootId": "pat_1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["pat_1", "cl_1", "cl_2", "cl_3", "tgt_1"],
        "explainabilitySummary": "Multi-tier HAS_SUBCLAIM traversal resolves 5 claim dependency levels in US-11,842,910-B2, pinpointing the exact cleavable linker subclaim blocking HER2-low ADC freedom-to-operate.",
        "telemetry": {"dbHits": 114, "rows": 13, "elapsedMs": 2.9, "sqlJoins": 7, "sqlMs": 3040, "sqlDbHits": 820000},
        "personas": {
            "ip_counsel": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full attorney-client FTO notes and claim trees visible."},
            "rd_scientist": {"redactedProperties": {"Patent": ["legalCounselNote"]}, "prunedNodeIds": [], "summary": "Privileged legal counsel FTO notes masked by Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Design Around Claim 4 Cleavable Linker Chemistry",
            "description": "Assess clearing FTO blocker by substituting non-cleavable linker outside Claim 4 -> Claim 12 subtree.",
            "affectedNodeIds": ["cl_2", "cl_3", "pat_1", "tgt_1"],
            "metricDelta": "Blocking Claim 4/12 subtree cleared; $22M royalty exposure avoided",
        },
        "gds": {
            "algorithm": "Citation PageRank + Dependency Depth (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "Claim 1 -> Claim 4 -> Claim 12 forms the highest-risk FTO bottleneck on HER2 ADCs",
                "NovaGen Therapeutics controls 11 active INPADOC family members across 14 jurisdictions",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 4. Single-omics Data Integration (lifesci_rd)
# ---------------------------------------------------------------------------
def build_single_omics() -> dict[str, Any]:
    nodes = [
        _n("so_proj", "Project", "ONCO-RNA-2026 (Pan-Solid)", {"sponsor": "Translational Genomics", "budgetUsdK": 840}, role="root", risk=0.61, community=0, centrality=0.88, cp=True),
        _n("so_exp1", "Experiment", "EXP-401 Bulk RNA-Seq", {"platform": "Illumina NovaSeq X", "readsM": 120}, role="entity", risk=0.64, community=0, centrality=0.82, cp=True),
        _n("so_samp1", "Sample", "Biopsy #S-904 (Tumor)", {"donorCode": "DONOR-4418", "rinScore": 8.9}, role="entity", risk=0.72, community=0, centrality=0.77, cp=True),
        _n("so_tis1", "Tissue", "Lung Adenocarcinoma", {"uberon": "UBERON:0002048"}, role="entity", risk=0.66, community=0, centrality=0.71),
        _n("so_cmp1", "Comparison", "Tumor vs Adjacent Normal", {"fdrCutoff": 0.01, "degCount": 400}, role="alert", risk=0.84, community=0, centrality=0.86, cp=True),
        _n("so_g1", "Gene", "KRAS (log2FC +4.2)", {"ensembl": "ENSG00000133703", "log2FC": 4.2, "pAdj": 1e-14}, role="alert", risk=0.96, community=1, centrality=0.96, cp=True),
        _n("so_g2", "Gene", "STK11 (log2FC -3.1)", {"ensembl": "ENSG00000118046", "log2FC": -3.1, "pAdj": 3e-9}, role="alert", risk=0.88, community=1, centrality=0.84),
        _n("so_g3", "Gene", "MYC (log2FC +3.6)", {"ensembl": "ENSG00000136997", "log2FC": 3.6, "pAdj": 2e-11}, role="entity", risk=0.82, community=1, centrality=0.81),
        _n("so_p1", "Protein", "GTPase KRas (P01116)", {"uniprot": "P01116", "ppiDegree": 47}, role="alert", risk=0.97, community=1, centrality=0.98, cp=True),
        _n("so_p2", "Protein", "RAF1 Kinase (P04049)", {"uniprot": "P04049", "ppiDegree": 39}, role="alert", risk=0.93, community=1, centrality=0.91, cp=True),
        _n("so_p3", "Protein", "MEK1 / MAP2K1 (Q02750)", {"uniprot": "Q02750", "ppiDegree": 34}, role="entity", risk=0.85, community=1, centrality=0.83),
        _n("so_dis1", "Disease", "KRAS-Mutant NSCLC", {"mondo": "MONDO:0005233"}, role="alert", risk=0.91, community=1, centrality=0.89),
        _n("so_go1", "GO", "GO:0000165 MAPK Cascade", {"aspect": "Biological Process", "enrichmentP": 1e-12}, role="entity", risk=0.79, community=1, centrality=0.78),
    ]
    edges = [
        _e("so1", "so_proj", "so_exp1", "HAS_EXPERIMENT", {}, cp=True),
        _e("so2", "so_exp1", "so_samp1", "HAS_SAMPLE", {}, cp=True),
        _e("so3", "so_samp1", "so_cmp1", "HAS_SAMPLE", {}, cp=True),
        _e("so4", "so_cmp1", "so_g1", "FOUND_DIFFERENTIAL", {"log2FC": 4.2}, cp=True),
        _e("so5", "so_g1", "so_p1", "CODES", {}, cp=True),
        _e("so6", "so_p1", "so_p2", "INTERACTS_WITH", {"stringScore": 0.99}, cp=True, weight=0.99),
        _e("so7", "so_p2", "so_p3", "INTERACTS_WITH", {"stringScore": 0.97}, weight=0.97),
        _e("so8", "so_cmp1", "so_g2", "FOUND_DIFFERENTIAL", {"log2FC": -3.1}),
        _e("so9", "so_cmp1", "so_g3", "FOUND_DIFFERENTIAL", {"log2FC": 3.6}),
        _e("so10", "so_proj", "so_dis1", "STUDIES_DISEASE", {}),
        _e("so11", "so_samp1", "so_tis1", "HAS_SAMPLE", {}),
        _e("so12", "so_p1", "so_go1", "INTERACTS_WITH", {"annotation": "MAPK"}),
        _e("so13", "so_p2", "so_go1", "INTERACTS_WITH", {"annotation": "MAPK"}),
    ]
    apply_radial_layout(nodes, edges, "so_proj", seed_angle=-math.pi / 2)
    return {
        "rootId": "so_proj",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["so_proj", "so_exp1", "so_samp1", "so_cmp1", "so_g1", "so_p1", "so_p2"],
        "explainabilitySummary": "6-hop RNA-Seq to STRING PPI traversal narrows 400 differentially expressed genes down to 6 druggable MAPK cascade hubs anchored by KRas -> RAF1 (STRING score 0.99).",
        "telemetry": {"dbHits": 131, "rows": 13, "elapsedMs": 3.6, "sqlJoins": 8, "sqlMs": 3940, "sqlDbHits": 1090000},
        "personas": {
            "bioinformatics_lead": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full donor biopsy codes and project budgets visible."},
            "academic_collaborator": {"redactedProperties": {"Sample": ["donorCode"], "Project": ["budgetUsdK"]}, "prunedNodeIds": [], "summary": "Donor identifiers and internal budgets redacted via RBAC."},
        },
        "whatIf": {
            "title": "Inhibit KRas-RAF1 Interaction Hub (Sotorasib + Pan-RAF)",
            "description": "Evaluate downstream MAPK cascade silencing from dual KRas/RAF1 hub inhibition (0 DB writes).",
            "affectedNodeIds": ["so_p1", "so_p2", "so_p3", "so_go1"],
            "metricDelta": "400 DEGs distilled to 6 druggable PPI hubs in 3.6ms",
        },
        "gds": {
            "algorithm": "Degree Centrality + Louvain PPI Modules (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "KRas (P01116) and RAF1 (P04049) form the highest-centrality druggable PPI bridge",
                "GO:0000165 MAPK Cascade is enriched at p = 1e-12 across the differential module",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 5. Multi-omics Data Integration (lifesci_rd)
# ---------------------------------------------------------------------------
def build_multi_omics() -> dict[str, Any]:
    nodes = [
        _n("mo_g1", "Gene", "PCSK9 (GWAS Hit)", {"hgnc": "HGNC:20001", "gwasP": 1e-28}, role="root", risk=0.88, community=0, centrality=0.94, cp=True),
        _n("mo_g2", "Gene", "LDLR (Receptor)", {"hgnc": "HGNC:6547", "gwasP": 1e-22}, role="alert", risk=0.85, community=0, centrality=0.89, cp=True),
        _n("mo_g3", "Gene", "HMGCR (Statin Target)", {"hgnc": "HGNC:5006", "gwasP": 1e-15}, role="entity", risk=0.72, community=1, centrality=0.76),
        _n("mo_p1", "Protein", "PCSK9 Convertase", {"uniprot": "Q8NBP7", "plasmaLevelNgMl": 412}, role="alert", risk=0.94, community=0, centrality=0.96, cp=True),
        _n("mo_p2", "Protein", "LDL Receptor Protein", {"uniprot": "P01130", "degradationRate": "High"}, role="alert", risk=0.91, community=0, centrality=0.92, cp=True),
        _n("mo_p3", "Protein", "HMG-CoA Reductase", {"uniprot": "P04035"}, role="entity", risk=0.69, community=1, centrality=0.74),
        _n("mo_pw1", "Pathway", "R-HSA-8964038 LDL Clearance", {"reactomeId": "R-HSA-8964038", "layer": "Metabolomics"}, role="alert", risk=0.92, community=0, centrality=0.91, cp=True),
        _n("mo_pw2", "Pathway", "R-HSA-191273 Cholesterol Biosyn.", {"reactomeId": "R-HSA-191273", "layer": "Metabolomics"}, role="entity", risk=0.71, community=1, centrality=0.73),
        _n("mo_dis1", "Disease", "Familial Hypercholesterolemia", {"mondo": "MONDO:0007750", "patientCohort": "UKB-FH-4820"}, role="alert", risk=0.93, community=0, centrality=0.90, cp=True),
        _n("mo_d1", "Drug", "Evolocumab (Repatha)", {"drugbank": "DB09303", "approval": "FDA Approved"}, role="alert", risk=0.89, community=0, centrality=0.87, cp=True),
        _n("mo_d2", "Drug", "Atorvastatin", {"drugbank": "DB01076", "approval": "FDA Approved"}, role="entity", risk=0.58, community=1, centrality=0.65),
        _n("mo_t1", "Tissue", "Hepatocyte (Liver)", {"uberon": "UBERON:0002107", "expressionTpm": 184.2}, role="entity", risk=0.74, community=0, centrality=0.77),
        _n("mo_go1", "GO", "GO:0042632 Cholesterol Homeostasis", {"namespace": "biological_process"}, role="alert", risk=0.86, community=0, centrality=0.88),
    ]
    edges = [
        _e("mo1", "mo_g1", "mo_p1", "CODES", {"layer": "Genomics->Proteomics"}, cp=True),
        _e("mo2", "mo_p1", "mo_p2", "INTERACTS_WITH", {"mechanism": "lysosomal_degradation"}, cp=True),
        _e("mo3", "mo_p2", "mo_pw1", "INVOLVES_PATHWAY", {"layer": "Proteomics->Metabolomics"}, cp=True),
        _e("mo4", "mo_pw1", "mo_dis1", "ASSOCIATED_WITH", {"causalEvidence": "Mendelian Randomization"}, cp=True),
        _e("mo5", "mo_d1", "mo_p1", "TARGETS", {"action": "monoclonal_inhibition"}, cp=True),
        _e("mo6", "mo_g2", "mo_p2", "CODES", {}),
        _e("mo7", "mo_g3", "mo_p3", "CODES", {}),
        _e("mo8", "mo_p3", "mo_pw2", "INVOLVES_PATHWAY", {}),
        _e("mo9", "mo_pw2", "mo_dis1", "ASSOCIATED_WITH", {}),
        _e("mo10", "mo_d2", "mo_p3", "TARGETS", {"action": "competitive_inhibitor"}),
        _e("mo11", "mo_p1", "mo_t1", "ASSOCIATED_WITH", {"expressionTpm": 184.2}),
        _e("mo12", "mo_p2", "mo_t1", "ASSOCIATED_WITH", {"expressionTpm": 142.8}),
        _e("mo13", "mo_p1", "mo_go1", "ASSOCIATED_WITH", {}),
        _e("mo14", "mo_p2", "mo_go1", "ASSOCIATED_WITH", {}),
        _e("mo15", "mo_g1", "mo_dis1", "RELATED_TO", {"evidence": "GWAS"}),
    ]
    apply_radial_layout(nodes, edges, "mo_g1", seed_angle=-math.pi / 2)
    return {
        "rootId": "mo_g1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["mo_g1", "mo_p1", "mo_p2", "mo_pw1", "mo_dis1"],
        "explainabilitySummary": "4-layer mechanistic chain connects Genomics (PCSK9) -> Proteomics (PCSK9-LDLR degradation) -> Metabolomics (LDL Clearance) -> Phenotype (Hypercholesterolemia), validated by Evolocumab.",
        "telemetry": {"dbHits": 108, "rows": 12, "elapsedMs": 2.9, "sqlJoins": 7, "sqlMs": 3320, "sqlDbHits": 910000},
        "personas": {
            "translational_vp": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full UK Biobank cohort IDs and plasma proteomics values visible."},
            "external_consortium": {"redactedProperties": {"Disease": ["patientCohort"]}, "prunedNodeIds": [], "summary": "Cohort identifiers masked via Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Simulate PCSK9 Inhibition (Evolocumab + Statin Synergy)",
            "description": "Trace hepatocyte LDL receptor recovery across Reactome LDL Clearance pathway (0 DB writes).",
            "affectedNodeIds": ["mo_p1", "mo_p2", "mo_pw1", "mo_dis1"],
            "metricDelta": "4-layer mechanistic proof confirmed (-60% LDL-C predicted)",
        },
        "gds": {
            "algorithm": "Personalized PageRank + Pathway Shortest Path (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "PCSK9 -> LDLR -> R-HSA-8964038 scores highest multi-omic causal support (p = 1e-28)",
                "Dual PCSK9 + HMGCR targeting covers both clearance and biosynthesis branches",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 6. Drug Safety — FAERS (lifesci_cq)
# ---------------------------------------------------------------------------
def build_drug_safety() -> dict[str, Any]:
    nodes = [
        _n("ds_case1", "Case", "FAERS #24910882", {"patientAge": 68, "sex": "F", "reporterId": "MD-US-9914", "reportDate": "2026-01-19"}, role="root", risk=0.94, community=0, centrality=0.92, cp=True),
        _n("ds_case2", "Case", "FAERS #24914210", {"patientAge": 71, "sex": "M", "reporterId": "MD-DE-4412", "reportDate": "2026-01-24"}, role="alert", risk=0.95, community=0, centrality=0.91, cp=True),
        _n("ds_case3", "Case", "FAERS #24918805", {"patientAge": 64, "sex": "F", "reporterId": "RN-UK-2091", "reportDate": "2026-02-01"}, role="alert", risk=0.92, community=0, centrality=0.87),
        _n("ds_case4", "Case", "FAERS #24900112 (Solo)", {"patientAge": 52, "sex": "M", "reporterId": "PH-US-1180", "reportDate": "2026-01-05"}, role="entity", risk=0.28, community=1, centrality=0.36),
        _n("ds_d1", "Drug", "Simvastatin 40mg", {"rxnorm": "36567", "role": "Primary Suspect"}, role="alert", risk=0.91, community=0, centrality=0.95, cp=True),
        _n("ds_d2", "Drug", "Clarithromycin 500mg", {"rxnorm": "21212", "role": "Concomitant CYP3A4 Inhibitor"}, role="alert", risk=0.97, community=0, centrality=0.96, cp=True),
        _n("ds_d3", "Drug", "Metformin 500mg", {"rxnorm": "6809", "role": "Concomitant"}, role="entity", risk=0.18, community=1, centrality=0.34),
        _n("ds_med1", "MedDraTerm", "Rhabdomyolysis (PT 10039020)", {"prrSignal": 3.4, "soc": "Musculoskeletal"}, role="alert", risk=0.98, community=0, centrality=0.97, cp=True),
        _n("ds_med2", "MedDraTerm", "Acute Kidney Injury (PT 10069339)", {"prrSignal": 2.9, "soc": "Renal"}, role="alert", risk=0.92, community=0, centrality=0.86),
        _n("ds_med3", "MedDraTerm", "Mild Myalgia (PT 10028411)", {"prrSignal": 1.1, "soc": "Musculoskeletal"}, role="entity", risk=0.24, community=1, centrality=0.32),
        _n("ds_out1", "Outcome", "Hospitalization (HO)", {"seriousness": "Serious"}, role="alert", risk=0.95, community=0, centrality=0.88, cp=True),
        _n("ds_mfg1", "Manufacturer", "CardioGen Pharma", {"fdaFei": "3004129981"}, role="entity", risk=0.64, community=0, centrality=0.62),
        _n("ds_dc1", "DrugCase", "DrugCase #DC-2491-1", {"roleCode": "PS"}, role="alert", risk=0.93, community=0, centrality=0.84),
        _n("ds_dc2", "DrugCase", "DrugCase #DC-2491-2", {"roleCode": "SS"}, role="alert", risk=0.90, community=0, centrality=0.81),
    ]
    edges = [
        _e("ds1", "ds_case1", "ds_d1", "PRIMARY_SUSPECT_DRUG", {}, cp=True),
        _e("ds1b", "ds_case1", "ds_dc1", "PRIMARY_SUSPECT_DRUG", {}),
        _e("ds1c", "ds_dc1", "ds_d1", "HAS_DRUG", {}),
        _e("ds1d", "ds_case2", "ds_dc2", "SECONDARY_SUSPECT_DRUG", {}),
        _e("ds1e", "ds_dc2", "ds_d2", "HAS_DRUG", {}),
        _e("ds2", "ds_case1", "ds_d2", "CONCOMITANT_DRUG", {"cypInteraction": "CYP3A4"}, cp=True),
        _e("ds3", "ds_case2", "ds_d1", "PRIMARY_SUSPECT_DRUG", {}, cp=True),
        _e("ds4", "ds_case2", "ds_d2", "CONCOMITANT_DRUG", {"cypInteraction": "CYP3A4"}, cp=True),
        _e("ds5", "ds_case2", "ds_med1", "HAS_REACTION", {"prr": 3.4}, cp=True),
        _e("ds6", "ds_case2", "ds_out1", "HAS_OUTCOME", {}, cp=True),
        _e("ds7", "ds_case1", "ds_med1", "HAS_REACTION", {"prr": 3.4}),
        _e("ds8", "ds_case1", "ds_out1", "HAS_OUTCOME", {}),
        _e("ds9", "ds_case3", "ds_d1", "PRIMARY_SUSPECT_DRUG", {}),
        _e("ds10", "ds_case3", "ds_d2", "CONCOMITANT_DRUG", {"cypInteraction": "CYP3A4"}),
        _e("ds11", "ds_case3", "ds_med2", "HAS_REACTION", {"prr": 2.9}),
        _e("ds12", "ds_case1", "ds_mfg1", "REPORTED_BY", {}),
        _e("ds13", "ds_case4", "ds_d1", "PRIMARY_SUSPECT_DRUG", {}),
        _e("ds14", "ds_case4", "ds_d3", "CONCOMITANT_DRUG", {}),
        _e("ds15", "ds_case4", "ds_med3", "HAS_REACTION", {"prr": 1.1}),
    ]
    apply_radial_layout(nodes, edges, "ds_case1", seed_angle=-math.pi / 2)
    return {
        "rootId": "ds_case1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["ds_d1", "ds_case1", "ds_d2", "ds_case2", "ds_med1"],
        "explainabilitySummary": "Co-prescription graph traversal detects a 3.4x Proportional Reporting Ratio (PRR) spike for Rhabdomyolysis hospitalization when Simvastatin is co-administered with CYP3A4 inhibitor Clarithromycin.",
        "telemetry": {"dbHits": 115, "rows": 12, "elapsedMs": 3.0, "sqlJoins": 6, "sqlMs": 2760, "sqlDbHits": 780000},
        "personas": {
            "pharmacovigilance_md": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full FAERS reporter identifiers and patient demographics visible."},
            "regulatory_viewer": {"redactedProperties": {"Case": ["reporterId", "patientAge"]}, "prunedNodeIds": [], "summary": "HIPAA/E2B reporter IDs and patient ages redacted via RBAC."},
        },
        "whatIf": {
            "title": "Issue Contraindication Label Update for Simvastatin + Clarithromycin",
            "description": "Quantify serious hospitalization cases preventable by automated e-prescribing DDI block (0 DB writes).",
            "affectedNodeIds": ["ds_d1", "ds_d2", "ds_med1", "ds_med2", "ds_out1"],
            "metricDelta": "3.4x DDI signal isolated; 100% of co-drug Rhabdomyolysis cases flagged",
        },
        "gds": {
            "algorithm": "Bipartite Co-Occurrence + Node Similarity (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "Simvastatin + Clarithromycin co-occurs in 3 serious hospitalization cases (PRR 3.4x)",
                "Simvastatin + Metformin baseline shows only mild myalgia (PRR 1.1x)",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 7. Finding Chemicals of Concern (lifesci_cq)
# ---------------------------------------------------------------------------
def build_chemicals_of_concern() -> dict[str, Any]:
    nodes = [
        _n("cc_ch1", "Chemical", "PFOS (CAS 1763-23-1)", {"casNo": "1763-23-1", "reachStatus": "Restricted Annex XVII", "thresholdPpm": 25}, role="root", risk=0.99, community=0, centrality=0.98, cp=True),
        _n("cc_syn1", "Synonym", "Perfluorooctanesulfonic Acid", {"registry": "ECHA-SVHC"}, role="alert", risk=0.95, community=0, centrality=0.88, cp=True),
        _n("cc_syn2", "Synonym", "Heptadecafluorooctane-1-sulfonic", {"registry": "IUPAC"}, role="entity", risk=0.90, community=0, centrality=0.79),
        _n("cc_m1", "Material", "Fluoropolymer Gasket Compound", {"supplierCode": "SUP-8841", "ppmMeasured": 140}, role="alert", risk=0.94, community=0, centrality=0.92, cp=True),
        _n("cc_m2", "Material", "PTFE Valve Seal Liner", {"supplierCode": "SUP-9022", "ppmMeasured": 82}, role="alert", risk=0.91, community=0, centrality=0.85),
        _n("cc_m3", "Material", "Sterile Silicone Tubing", {"supplierCode": "SUP-1040", "ppmMeasured": 0}, role="entity", risk=0.10, community=1, centrality=0.28),
        _n("cc_m4", "Material", "Sub-Assembly Pump Manifold", {"supplierCode": "INT-440", "tier": "Tier-2"}, role="alert", risk=0.92, community=0, centrality=0.89, cp=True),
        _n("cc_p1", "Product", "Infusion Pump Series-9", {"sku": "MED-INF-900", "euRevenueUsdM": 64.5}, role="alert", risk=0.96, community=0, centrality=0.93, cp=True),
        _n("cc_p2", "Product", "Dialysis Cartridge Pro", {"sku": "MED-DIA-410", "euRevenueUsdM": 41.2}, role="alert", risk=0.89, community=0, centrality=0.84),
        _n("cc_p3", "Product", "Saline Delivery Set", {"sku": "MED-SAL-100", "euRevenueUsdM": 18.0}, role="entity", risk=0.11, community=1, centrality=0.29),
        _n("cc_s1", "Site", "Cork GMP Manufacturing Site", {"country": "IE", "euCert": "EMA-IE-441"}, role="alert", risk=0.86, community=0, centrality=0.82, cp=True),
        _n("cc_s2", "Site", "Basel Sterile Packaging", {"country": "CH", "euCert": "SWISS-882"}, role="entity", risk=0.22, community=1, centrality=0.35),
    ]
    edges = [
        _e("cc1", "cc_syn1", "cc_ch1", "ALIAS_OF", {}, cp=True),
        _e("cc2", "cc_syn2", "cc_ch1", "ALIAS_OF", {}),
        _e("cc3", "cc_ch1", "cc_m1", "CONTAINED_IN", {"ppm": 140}, cp=True),
        _e("cc4", "cc_ch1", "cc_m2", "CONTAINED_IN", {"ppm": 82}),
        _e("cc5", "cc_m1", "cc_m4", "COMPONENT_OF", {"qtyPerUnit": 2}, cp=True),
        _e("cc6", "cc_m2", "cc_m4", "COMPONENT_OF", {"qtyPerUnit": 1}),
        _e("cc7", "cc_m4", "cc_p1", "USED_IN", {}, cp=True),
        _e("cc8", "cc_m2", "cc_p2", "USED_IN", {}),
        _e("cc9", "cc_p1", "cc_s1", "MADE_AT", {}, cp=True),
        _e("cc10", "cc_p2", "cc_s1", "MADE_AT", {}),
        _e("cc11", "cc_m3", "cc_p3", "USED_IN", {}),
        _e("cc12", "cc_p3", "cc_s2", "MADE_AT", {}),
    ]
    apply_radial_layout(nodes, edges, "cc_ch1", seed_angle=-math.pi / 2)
    return {
        "rootId": "cc_ch1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["cc_ch1", "cc_m1", "cc_m4", "cc_p1", "cc_s1"],
        "explainabilitySummary": "4-tier chemical-to-product explosion resolves PFOS aliases through sub-tier gasket compounds into $105.7M of EU-regulated medical devices made at Cork in 2.1ms.",
        "telemetry": {"dbHits": 94, "rows": 12, "elapsedMs": 2.1, "sqlJoins": 7, "sqlMs": 3650, "sqlDbHits": 980000},
        "personas": {
            "ehs_compliance_vp": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full supplier codes and EU revenue exposure visible."},
            "supplier_auditor": {"redactedProperties": {"Product": ["euRevenueUsdM"], "Material": ["supplierCode"]}, "prunedNodeIds": [], "summary": "Commercial revenue and rival supplier codes masked via RBAC."},
        },
        "whatIf": {
            "title": "Substitute PFAS-Free Elastomer in Gasket Compound #SUP-8841",
            "description": "Verify REACH Annex XVII compliance across Infusion Pump Series-9 & Dialysis Cartridge Pro (0 DB writes).",
            "affectedNodeIds": ["cc_m1", "cc_m4", "cc_p1", "cc_s1"],
            "metricDelta": "$64.5M EU Infusion Pump SKU cleared for REACH 2026",
        },
        "gds": {
            "algorithm": "Multi-Tier Reachability + Dependency Impact (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "PFOS alias resolution catches 140ppm concentration hidden 2 BOM tiers below Infusion Pump Series-9",
                "Basel Sterile Packaging (Saline Delivery Set) has 0ppm exposure and remains unaffected",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 8. Deviation Root Cause & CAPA (lifesci_cq)
# ---------------------------------------------------------------------------
def build_deviation_root_cause() -> dict[str, Any]:
    nodes = [
        _n("dv_1", "Deviation", "DEV-2026-0412 (Particulate)", {"severity": "Critical", "plant": "Cork", "qaLead": "E. Gallagher"}, role="root", risk=0.96, community=0, centrality=0.94, cp=True),
        _n("dv_2", "Deviation", "DEV-2026-0419 (Seal Torque)", {"severity": "Major", "plant": "Basel", "qaLead": "M. Keller"}, role="alert", risk=0.91, community=0, centrality=0.89, cp=True),
        _n("dv_3", "Deviation", "DEV-2026-0428 (Fill Weight)", {"severity": "Critical", "plant": "Singapore", "qaLead": "W. Tan"}, role="alert", risk=0.93, community=0, centrality=0.87),
        _n("dv_4", "Deviation", "DEV-2026-0301 (Label Print)", {"severity": "Minor", "plant": "Cork", "qaLead": "S. Byrne"}, role="entity", risk=0.22, community=1, centrality=0.31),
        _n("dv_b1", "Batch", "Batch #B-99410 (mAb Vial)", {"units": 48000, "status": "Quarantined"}, role="alert", risk=0.92, community=0, centrality=0.85, cp=True),
        _n("dv_b2", "Batch", "Batch #B-99422 (mAb Vial)", {"units": 52000, "status": "Quarantined"}, role="alert", risk=0.89, community=0, centrality=0.82),
        _n("dv_b3", "Batch", "Batch #B-99435 (mAb Vial)", {"units": 41000, "status": "On Hold"}, role="alert", risk=0.87, community=0, centrality=0.79),
        _n("dv_eq1", "Equipment", "Aseptic Filler Line-4 (Bosch)", {"model": "FXS-5100", "calibrationDue": "Overdue 9d"}, role="alert", risk=0.95, community=0, centrality=0.91, cp=True),
        _n("dv_eq2", "Equipment", "Aseptic Filler Line-2 (Basel)", {"model": "FXS-5100", "calibrationDue": "Overdue 6d"}, role="alert", risk=0.90, community=0, centrality=0.84),
        _n("dv_rc1", "RootCause", "FXS-5100 Firmware v4.2 Valve Drift", {"category": "Equipment Software", "plantsAffected": 3}, role="alert", risk=0.99, community=0, centrality=0.98, cp=True),
        _n("dv_rc2", "RootCause", "Thermal Ribbon Misalignment", {"category": "Packaging", "plantsAffected": 1}, role="entity", risk=0.19, community=1, centrality=0.27),
        _n("dv_capa1", "CAPA", "CAPA-2026-088 (Global Firmware Rollback)", {"owner": "Global GMP Eng", "dueDate": "2026-03-01", "costSavingsUsdK": 1420}, role="alert", risk=0.86, community=0, centrality=0.93, cp=True),
    ]
    edges = [
        _e("dv1", "dv_1", "dv_b1", "AFFECTS", {}, cp=True),
        _e("dv2", "dv_1", "dv_eq1", "ON", {}, cp=True),
        _e("dv3", "dv_1", "dv_rc1", "CAUSED_BY", {"confidence": 0.97}, cp=True),
        _e("dv4", "dv_rc1", "dv_capa1", "RESOLVED_BY", {}, cp=True),
        _e("dv5", "dv_2", "dv_b2", "AFFECTS", {}),
        _e("dv6", "dv_2", "dv_eq2", "ON", {}),
        _e("dv7", "dv_2", "dv_rc1", "CAUSED_BY", {"confidence": 0.95}, cp=True),
        _e("dv8", "dv_3", "dv_b3", "AFFECTS", {}),
        _e("dv9", "dv_3", "dv_rc1", "CAUSED_BY", {"confidence": 0.94}),
        _e("dv10", "dv_4", "dv_rc2", "CAUSED_BY", {"confidence": 0.99}),
        _e("dv11", "dv_eq1", "dv_rc1", "CAUSED_BY", {"firmware": "v4.2"}),
        _e("dv12", "dv_eq2", "dv_rc1", "CAUSED_BY", {"firmware": "v4.2"}),
    ]
    apply_radial_layout(nodes, edges, "dv_1", seed_angle=-math.pi / 2)
    return {
        "rootId": "dv_1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["dv_1", "dv_eq1", "dv_rc1", "dv_capa1"],
        "explainabilitySummary": "Cross-site deviation graph links 3 seemingly unrelated sterile-fill deviations across Cork, Basel, and Singapore to 1 shared Bosch FXS-5100 v4.2 valve-drift root cause, unified under CAPA-2026-088.",
        "telemetry": {"dbHits": 103, "rows": 12, "elapsedMs": 2.6, "sqlJoins": 5, "sqlMs": 2240, "sqlDbHits": 620000},
        "personas": {
            "global_qa_vp": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full cross-plant QA leads and CAPA savings visible."},
            "fda_inspector": {"redactedProperties": {"Deviation": ["qaLead"], "CAPA": ["costSavingsUsdK"]}, "prunedNodeIds": [], "summary": "Internal cost metrics and individual QA names redacted via RBAC."},
        },
        "whatIf": {
            "title": "Deploy CAPA-2026-088 Firmware Rollback Across All 3 Plants",
            "description": "Simulate closing all 3 cross-site deviations and releasing 141,000 quarantined vials (0 DB writes).",
            "affectedNodeIds": ["dv_rc1", "dv_1", "dv_2", "dv_3", "dv_b1", "dv_b2", "dv_b3"],
            "metricDelta": "3 global plants remediated via 1 unified CAPA ($1.42M saved)",
        },
        "gds": {
            "algorithm": "Weakly Connected Components + Degree Centrality (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "FXS-5100 Firmware v4.2 Valve Drift is the #1 shared root-cause hub across 3 continents",
                "Cork packaging deviation DEV-2026-0301 is cleanly isolated (separate root cause)",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 9. Recall Scoping & Traceability (lifesci_cq)
# ---------------------------------------------------------------------------
def build_recall_traceability() -> dict[str, Any]:
    nodes = [
        _n("rc_sup1", "Supplier", "ChemPure API Ltd (Tainted Lot)", {"country": "IN", "auditScore": 0.41, "contractValueUsdM": 14.5}, role="root", risk=0.98, community=0, centrality=0.95, cp=True),
        _n("rc_sup2", "Supplier", "Helvetia Excipients (Clean)", {"country": "CH", "auditScore": 0.98, "contractValueUsdM": 22.0}, role="entity", risk=0.08, community=1, centrality=0.31),
        _n("rc_mat1", "Material", "API Lot #API-8812 (Nitrosamine)", {"impurityPpm": 48.2, "specMaxPpm": 10.0}, role="alert", risk=0.99, community=0, centrality=0.96, cp=True),
        _n("rc_mat2", "Material", "Excipient Lot #EX-2019 (Clean)", {"impurityPpm": 0.0, "specMaxPpm": 10.0}, role="entity", risk=0.07, community=1, centrality=0.29),
        _n("rc_b1", "Batch", "Finished Batch #LOT-401 (Affected)", {"vials": 18000, "recallStatus": "Surgical Recall"}, role="alert", risk=0.97, community=0, centrality=0.92, cp=True),
        _n("rc_b2", "Batch", "Finished Batch #LOT-402 (Clean)", {"vials": 145000, "recallStatus": "Cleared"}, role="entity", risk=0.09, community=1, centrality=0.35),
        _n("rc_b3", "Batch", "Finished Batch #LOT-403 (Clean)", {"vials": 137000, "recallStatus": "Cleared"}, role="entity", risk=0.08, community=1, centrality=0.32),
        _n("rc_p1", "Product", "CardioStat 20mg Tablets", {"ndc": "50242-091", "totalShippedVials": 300000}, role="alert", risk=0.91, community=0, centrality=0.88, cp=True),
        _n("rc_s1", "Site", "Dublin Solid Dose Plant", {"gmpId": "IE-DUB-04"}, role="entity", risk=0.62, community=0, centrality=0.72),
        _n("rc_d1", "Distributor", "McKesson Northeast Hub", {"deaLicense": "MK-NE-991", "shippedUnits": 18000}, role="alert", risk=0.94, community=0, centrality=0.86, cp=True),
        _n("rc_d2", "Distributor", "Cardinal Health Midwest", {"deaLicense": "CH-MW-442", "shippedUnits": 145000}, role="entity", risk=0.11, community=1, centrality=0.33),
        _n("rc_d3", "Distributor", "AmerisourceBergen West", {"deaLicense": "AB-W-710", "shippedUnits": 137000}, role="entity", risk=0.10, community=1, centrality=0.30),
    ]
    edges = [
        _e("rc1", "rc_sup1", "rc_mat1", "SUPPLIES", {"lotDate": "2026-01-11"}, cp=True),
        _e("rc2", "rc_mat1", "rc_b1", "USED_IN", {"kgUsed": 14.2}, cp=True),
        _e("rc3", "rc_b1", "rc_p1", "PRODUCES", {"vials": 18000}, cp=True),
        _e("rc4", "rc_b1", "rc_d1", "SHIPPED_TO", {"manifest": "BOL-99104"}, cp=True),
        _e("rc5", "rc_p1", "rc_s1", "MADE_AT", {}),
        _e("rc6", "rc_sup2", "rc_mat2", "SUPPLIES", {"lotDate": "2026-01-10"}),
        _e("rc7", "rc_mat2", "rc_b2", "USED_IN", {"kgUsed": 95.0}),
        _e("rc8", "rc_mat2", "rc_b3", "USED_IN", {"kgUsed": 91.0}),
        _e("rc9", "rc_b2", "rc_p1", "PRODUCES", {"vials": 145000}),
        _e("rc10", "rc_b3", "rc_p1", "PRODUCES", {"vials": 137000}),
        _e("rc11", "rc_b2", "rc_d2", "SHIPPED_TO", {"manifest": "BOL-99108"}),
        _e("rc12", "rc_b3", "rc_d3", "SHIPPED_TO", {"manifest": "BOL-99112"}),
        _e("rc13", "rc_mat1", "rc_p1", "COMPONENT_OF", {}),
    ]
    apply_radial_layout(nodes, edges, "rc_sup1", seed_angle=-math.pi / 2)
    return {
        "rootId": "rc_sup1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["rc_sup1", "rc_mat1", "rc_b1", "rc_d1"],
        "explainabilitySummary": "Forward lot-genealogy traversal isolates tainted API Lot #API-8812 to exactly 1 finished batch (#LOT-401, 18,000 vials at McKesson NE), sparing 94% of clean inventory (282,000 vials).",
        "telemetry": {"dbHits": 98, "rows": 12, "elapsedMs": 2.4, "sqlJoins": 6, "sqlMs": 2880, "sqlDbHits": 790000},
        "personas": {
            "recall_director": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full supplier contract values and DEA distributor licenses visible."},
            "distributor_portal": {"redactedProperties": {"Supplier": ["contractValueUsdM"], "Distributor": ["deaLicense"]}, "prunedNodeIds": ["rc_d2", "rc_d3"], "summary": "Rival distributors pruned and contract financials redacted via PBAC."},
        },
        "whatIf": {
            "title": "Execute Surgical Recall on #LOT-401 Only (vs Blanket Recall)",
            "description": "Compare targeted lot-level recall at McKesson NE against blanket CardioStat 20mg recall (0 DB writes).",
            "affectedNodeIds": ["rc_mat1", "rc_b1", "rc_d1"],
            "metricDelta": "94% of inventory spared (282,000 clean vials kept on shelves)",
        },
        "gds": {
            "algorithm": "Forward Reachability + Shortest Path Genealogy (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "Exactly 1 of 3 finished batches (#LOT-401) consumed tainted API Lot #API-8812",
                "Cardinal Health & AmerisourceBergen shipments are 100% mathematically proven clean",
            ],
        },
    }


LIFESCI_BUILDERS = {
    "pipeline-intelligence": build_pipeline_intelligence,
    "publication-intelligence": build_publication_intelligence,
    "patent-intelligence": build_patent_intelligence,
    "single-omics": build_single_omics,
    "multi-omics": build_multi_omics,
    "drug-safety": build_drug_safety,
    "chemicals-of-concern": build_chemicals_of_concern,
    "deviation-root-cause": build_deviation_root_cause,
    "recall-traceability": build_recall_traceability,
}
