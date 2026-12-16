"""Hand-crafted Milestone-2 Flagship graph builders for Manufacturing, Cybersecurity & Agnostic (8 use cases).

Covers:
  manufacturing (3): ev-route-planning, configurable-bom, engineering-traceability
  cybersecurity (2): vulnerability-prioritization, software-supply-chain-security
  agnostic_ent  (3): entity-resolution-retail, entity-resolution-agnostic, it-service-graph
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
# 1. Electric Vehicle (EV) Route Planning (manufacturing)
# ---------------------------------------------------------------------------
def build_ev_route_planning() -> dict[str, Any]:
    nodes = [
        _n("ev_car1", "Car", "Porsche Taycan 4S (93 kWh)", {"id": "Car1", "battery_capacity_kwh": 93, "efficiency_kwh_per_km": 0.19, "current_soc_percent": 75, "vin": "WP0ZZZ99ZTS00142"}, role="root", risk=0.45, community=0, centrality=0.90, cp=True),
        _n("ev_c1", "City", "Munich (Origin)", {"name": "Munich", "lat": 48.135, "lon": 11.582, "geo": "point({latitude:48.135,longitude:11.582})"}, role="entity", risk=0.38, community=0, centrality=0.84, cp=True),
        _n("ev_c2", "City", "Nuremberg (Corridor)", {"name": "Nuremberg", "lat": 49.452, "lon": 11.077, "geo": "point({latitude:49.452,longitude:11.077})"}, role="entity", risk=0.44, community=0, centrality=0.81),
        _n("ev_c3", "City", "Frankfurt (Midpoint)", {"name": "Frankfurt", "lat": 50.111, "lon": 8.682, "geo": "point({latitude:50.111,longitude:8.682})"}, role="alert", risk=0.78, community=0, centrality=0.92, cp=True),
        _n("ev_c4", "City", "Cologne (Hub)", {"name": "Cologne", "lat": 50.938, "lon": 6.960, "geo": "point({latitude:50.938,longitude:6.960})"}, role="entity", risk=0.62, community=1, centrality=0.82),
        _n("ev_c5", "City", "Amsterdam (Destination)", {"name": "Amsterdam", "lat": 52.368, "lon": 4.904, "geo": "point({latitude:52.368,longitude:4.904})"}, role="alert", risk=0.86, community=1, centrality=0.93, cp=True),
        _n("ev_cs1", "ChargingStation", "IONITY Hilpoltstein 350kW", {"id": "CS1", "name": "CS1", "power_kw": 350, "lat": 49.19, "lon": 11.19, "geo": "point({latitude:49.19,longitude:11.19})"}, role="alert", risk=0.89, community=0, centrality=0.95, cp=True),
        _n("ev_cs2", "ChargingStation", "Fastned Siegburg 300kW", {"id": "CS2", "name": "CS2", "power_kw": 300, "lat": 50.80, "lon": 7.21, "geo": "point({latitude:50.80,longitude:7.21})"}, role="alert", risk=0.91, community=1, centrality=0.94, cp=True),
        _n("ev_cs3", "ChargingStation", "Slow AC Depot 50kW (Congested)", {"id": "CS3", "name": "CS3", "power_kw": 50, "lat": 49.90, "lon": 10.80, "geo": "point({latitude:49.90,longitude:10.80})"}, role="entity", risk=0.94, community=0, centrality=0.48),
        _n("ev_g1", "Geo", "A9 Autobahn Corridor", {"name": "A9 Corridor", "lat": 48.80, "lon": 11.30, "geo": "point({latitude:48.80,longitude:11.30})"}, role="entity", risk=0.35, community=0, centrality=0.64),
        _n("ev_g2", "Geo", "A3 Rhine-Main Corridor", {"name": "A3 Corridor", "lat": 50.40, "lon": 8.00, "geo": "point({latitude:50.40,longitude:8.00})"}, role="entity", risk=0.38, community=1, centrality=0.66),
        _n("ev_g3", "Geo", "A2 Randstad Approach", {"name": "A2 Approach", "lat": 52.00, "lon": 5.50, "geo": "point({latitude:52.00,longitude:5.50})"}, role="entity", risk=0.32, community=1, centrality=0.58),
    ]
    edges = [
        _e("ev1", "ev_car1", "ev_c1", "ROAD", {"distance_km": 0, "speed_limit_kph": 50, "hourly_expected_speed_kph": [50]*24}, cp=True),
        _e("ev2", "ev_c1", "ev_cs1", "ROAD", {"distance_km": 142, "speed_limit_kph": 110, "hourly_expected_speed_kph": [110]*24}, cp=True, weight=142),
        _e("ev3", "ev_cs1", "ev_c3", "CHARGE", {"station_id": "CS1", "power_kw": 350, "time_in_minutes": 16}, cp=True, weight=16),
        _e("ev4", "ev_c3", "ev_cs2", "ROAD", {"distance_km": 168, "speed_limit_kph": 110, "hourly_expected_speed_kph": [110]*24}, cp=True, weight=168),
        _e("ev5", "ev_cs2", "ev_c5", "CHARGE", {"station_id": "CS2", "power_kw": 300, "time_in_minutes": 18}, cp=True, weight=18),
        _e("ev6", "ev_c1", "ev_c2", "ROAD", {"distance_km": 170, "speed_limit_kph": 110, "hourly_expected_speed_kph": [110]*24}, weight=170),
        _e("ev7", "ev_c2", "ev_cs3", "ROAD", {"distance_km": 95, "speed_limit_kph": 60, "hourly_expected_speed_kph": [60]*24}, weight=95),
        _e("ev8", "ev_cs3", "ev_c3", "CHARGE", {"station_id": "CS3", "power_kw": 50, "time_in_minutes": 72}, weight=72),
        _e("ev9", "ev_c3", "ev_c4", "ROAD", {"distance_km": 190, "speed_limit_kph": 110, "hourly_expected_speed_kph": [110]*24}, weight=190),
        _e("ev10", "ev_c4", "ev_c5", "ROAD", {"distance_km": 263, "speed_limit_kph": 110, "hourly_expected_speed_kph": [110]*24}, weight=263),
        _e("ev11", "ev_c1", "ev_g1", "ROAD", {"distance_km": 85, "speed_limit_kph": 100, "hourly_expected_speed_kph": [100]*24}),
        _e("ev12", "ev_c3", "ev_g2", "ROAD", {"distance_km": 60, "speed_limit_kph": 100, "hourly_expected_speed_kph": [100]*24}),
        _e("ev13", "ev_c5", "ev_g3", "ROAD", {"distance_km": 40, "speed_limit_kph": 100, "hourly_expected_speed_kph": [100]*24}),
    ]
    apply_radial_layout(nodes, edges, "ev_car1", seed_angle=-math.pi / 2)
    return {
        "rootId": "ev_car1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["ev_car1", "ev_c1", "ev_cs1", "ev_c3", "ev_cs2", "ev_c5"],
        "explainabilitySummary": "Battery-constrained shortest-path traversal over Autobahn segments + 350kW fast-chargers routes Munich -> Amsterdam (830 km) in exactly 2 ultra-fast stops (34 min total charge).",
        "telemetry": {"dbHits": 92, "rows": 12, "elapsedMs": 2.4, "sqlJoins": 6, "sqlMs": 2480, "sqlDbHits": 690000},
        "personas": {
            "fleet_dispatcher": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full vehicle VIN, live SoC, and charging stall telemetry visible."},
            "driver_app": {"redactedProperties": {"Car": ["vin"]}, "prunedNodeIds": [], "summary": "Vehicle VIN redacted for consumer navigation view via RBAC."},
        },
        "whatIf": {
            "title": "Simulate IONITY Hilpoltstein Outage -> Reroute via Nuremberg",
            "description": "Compute live fallback fast-charge itinerary when Stop #1 goes offline (0 DB writes).",
            "affectedNodeIds": ["ev_cs1", "ev_c2", "ev_cs3", "ev_c3"],
            "metricDelta": "+56 min delay avoided by dynamic 300kW reroute",
        },
        "gds": {
            "algorithm": "Dijkstra Shortest Path + Battery Constraint (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "2-stop 350kW/300kW route saves 56 minutes vs 50kW Nuremberg corridor",
                "Minimum arrival SoC stays safely above 18% safety floor on every leg",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 2. Configurable Bill of Materials — 150% BOM (manufacturing)
# ---------------------------------------------------------------------------
def build_configurable_bom() -> dict[str, Any]:
    nodes = [
        _n("bm_prod", "Product", "EV SUV Platform X9 (150% BOM)", {"modelYear": 2026, "variants": 14400, "unitMarginUsd": 9200}, role="root", risk=0.64, community=0, centrality=0.95, cp=True),
        _n("bm_cg1", "ConfigGroup", "Powertrain: Dual-Motor AWD", {"optionCode": "OPT-AWD-95", "region": "EU/NA"}, role="alert", risk=0.84, community=0, centrality=0.91, cp=True),
        _n("bm_cg2", "ConfigGroup", "Battery: 108 kWh Long-Range", {"optionCode": "OPT-BAT-108", "region": "EU/NA"}, role="alert", risk=0.88, community=0, centrality=0.89, cp=True),
        _n("bm_cg3", "ConfigGroup", "Powertrain: Single-Motor RWD", {"optionCode": "OPT-RWD-72", "region": "EU"}, role="entity", risk=0.31, community=1, centrality=0.45),
        _n("bm_asm1", "Assembly", "800V SiC Inverter Assembly", {"bomTier": 2, "leadTimeDays": 28, "unitCostUsd": 1840}, role="alert", risk=0.92, community=0, centrality=0.93, cp=True),
        _n("bm_asm2", "Assembly", "Thermal Heat-Pump Pack", {"bomTier": 2, "leadTimeDays": 19, "unitCostUsd": 960}, role="entity", risk=0.72, community=0, centrality=0.76),
        _n("bm_asm3", "Assembly", "400V Standard Drive Unit", {"bomTier": 2, "leadTimeDays": 14, "unitCostUsd": 1120}, role="entity", risk=0.25, community=1, centrality=0.41),
        _n("bm_p1", "Part", "SiC MOSFET Module 1200V", {"partNo": "PN-SIC-8841", "stockDays": 6, "unitCostUsd": 410}, role="alert", risk=0.96, community=0, centrality=0.97, cp=True),
        _n("bm_p2", "Part", "Liquid Cold-Plate Manifold", {"partNo": "PN-CLD-4410", "stockDays": 22, "unitCostUsd": 220}, role="entity", risk=0.61, community=0, centrality=0.68),
        _n("bm_p3", "Part", "HV Busbar Copper Harness", {"partNo": "PN-BUS-9021", "stockDays": 18, "unitCostUsd": 185}, role="alert", risk=0.86, community=0, centrality=0.82, cp=True),
        _n("bm_p4", "Part", "IGBT Standard Switch", {"partNo": "PN-IGB-1120", "stockDays": 45, "unitCostUsd": 130}, role="entity", risk=0.14, community=1, centrality=0.31),
        _n("bm_p5", "Part", "NMC-811 Cell Module (12s)", {"partNo": "PN-NMC-7730", "stockDays": 14, "unitCostUsd": 1240}, role="entity", risk=0.78, community=0, centrality=0.79),
    ]
    edges = [
        _e("bm1", "bm_prod", "bm_cg1", "REQUIRES", {"rule": "XOR(AWD,RWD)"}, cp=True),
        _e("bm2", "bm_prod", "bm_cg2", "REQUIRES", {"rule": "AWD=>BAT108"}, cp=True),
        _e("bm3", "bm_prod", "bm_cg3", "REQUIRES", {"rule": "XOR(AWD,RWD)"}),
        _e("bm4", "bm_cg1", "bm_asm1", "HAS_OPTION", {"note": "Select Powertrain"}, cp=True),
        _e("bm5", "bm_cg2", "bm_asm1", "HAS_OPTION", {"note": "Select Battery"}, cp=True),
        _e("bm6", "bm_asm1", "bm_p1", "HAS_PART", {"qty": 6}, cp=True),
        _e("bm7", "bm_asm1", "bm_p3", "HAS_PART", {"qty": 2}, cp=True),
        _e("bm8", "bm_cg2", "bm_asm2", "HAS_OPTION", {"note": "Select Thermal"}),
        _e("bm9", "bm_asm2", "bm_p2", "HAS_PART", {"qty": 1}),
        _e("bm10", "bm_cg2", "bm_p5", "RESOLVED_LINK", {"qty": 12, "id_variant": "ev_suv_awd"}),
        _e("bm11", "bm_cg3", "bm_asm3", "HAS_OPTION", {"note": "Select RWD"}),
        _e("bm12", "bm_asm3", "bm_p4", "HAS_PART", {"qty": 4}),
        _e("bm13", "bm_asm1", "bm_asm2", "REQUIRES", {"note": "Sub-assembly: inverter requires thermal management"}),
        _e("bm14", "bm_prod", "bm_asm1", "REQUIRES", {"qty": 1}),
        _e("bm15", "bm_asm1", "bm_cg2", "REQUIRES", {"note": "Assembly config selection"}),
        _e("bm16", "bm_cg1", "bm_p3", "HAS_OPTION", {"note": "Direct part alternative"}),
        _e("bm17", "bm_prod", "bm_p5", "HAS_PART", {"qty": 12}),
    ]
    apply_radial_layout(nodes, edges, "bm_prod", seed_angle=-math.pi / 2)
    return {
        "rootId": "bm_prod",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["bm_prod", "bm_cg1", "bm_asm1", "bm_p1"],
        "explainabilitySummary": "Live 150% -> 100% CBOM variant resolution validates AWD + 108 kWh rules in 2.5ms, flagging a 6-day stock bottleneck on 1200V SiC MOSFET Module #PN-SIC-8841.",
        "telemetry": {"dbHits": 96, "rows": 12, "elapsedMs": 2.5, "sqlJoins": 7, "sqlMs": 3290, "sqlDbHits": 860000},
        "personas": {
            "plm_architect": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full unit costs, supplier margins, and 150% variant rules visible."},
            "tier2_supplier": {"redactedProperties": {"Product": ["unitMarginUsd"], "Assembly": ["unitCostUsd"], "Part": ["unitCostUsd"]}, "prunedNodeIds": ["bm_cg3", "bm_asm3"], "summary": "OEM margins & unit costs redacted; unrelated RWD variants pruned via PBAC."},
        },
        "whatIf": {
            "title": "Substitute Alternate SiC Wafer Lot for PN-SIC-8841",
            "description": "Check all 100% AWD/800V vehicle builds unblocked by qualifying secondary SiC module (0 DB writes).",
            "affectedNodeIds": ["bm_p1", "bm_asm1", "bm_cg1", "bm_prod"],
            "metricDelta": "1,420 Q1 AWD builds unblocked; 150%->100% BOM validated in 2.5ms",
        },
        "gds": {
            "algorithm": "BOM Explosion + Dependency Centrality (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "800V SiC Inverter Assembly is shared by both AWD and 108 kWh Long-Range options",
                "PN-SIC-8841 (6 days stock) is the #1 single-part bottleneck across all high-margin builds",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 3. Engineering Traceability (manufacturing)
# ---------------------------------------------------------------------------
def build_engineering_traceability() -> dict[str, Any]:
    nodes = [
        _n("et_cr1", "CustomerRequest", "CR-402: ISO-26262 ASIL-D Braking", {"oem": "EuroAuto OEM", "contractPenaltyUsdK": 750}, role="root", risk=0.88, community=0, centrality=0.93, cp=True),
        _n("et_cr2", "CustomerRequest", "CR-409: Cold-Weather Regen -30C", {"oem": "Nordic Fleet", "contractPenaltyUsdK": 320}, role="entity", risk=0.64, community=1, centrality=0.71),
        _n("et_req1", "Requirement", "REQ-SYS-101: <12ms Fail-Safe Cutout", {"asil": "ASIL-D", "status": "Verified"}, role="alert", risk=0.92, community=0, centrality=0.95, cp=True),
        _n("et_req2", "Requirement", "REQ-SW-204: Redundant CAN-FD Watchdog", {"asil": "ASIL-D", "status": "At Risk"}, role="alert", risk=0.96, community=0, centrality=0.96, cp=True),
        _n("et_req3", "Requirement", "REQ-HW-308: Dual-Channel Gate Driver", {"asil": "ASIL-D", "status": "Verified"}, role="entity", risk=0.79, community=0, centrality=0.82),
        _n("et_req4", "Requirement", "REQ-TH-112: Thermal Derate Curve", {"asil": "ASIL-B", "status": "Verified"}, role="entity", risk=0.41, community=1, centrality=0.52),
        _n("et_des1", "Design", "DES-ECU-88: Lockstep MCU Firmware v3.1", {"owner": "Safety Firmware", "rev": "3.1-RC2"}, role="alert", risk=0.94, community=0, centrality=0.91, cp=True),
        _n("et_des2", "Design", "DES-PCB-14: Isolated Gate Board Rev-C", {"owner": "HW Power Team", "rev": "Rev-C"}, role="entity", risk=0.72, community=0, centrality=0.76),
        _n("et_des3", "Design", "DES-CAL-09: Low-Temp Regen Map", {"owner": "Controls Team", "rev": "2.4"}, role="entity", risk=0.35, community=1, centrality=0.46),
        _n("et_tc1", "TestCase", "TC-HIL-901: Watchdog Fault Injection", {"result": "FAILED (14.8ms > 12ms)", "coveragePct": 98}, role="alert", risk=0.99, community=0, centrality=0.97, cp=True),
        _n("et_tc2", "TestCase", "TC-HIL-902: Dual Gate Short-Circuit", {"result": "PASSED (8.1ms)", "coveragePct": 100}, role="entity", risk=0.18, community=0, centrality=0.54),
        _n("et_tc3", "TestCase", "TC-CLIM-404: -30C Chamber Dyno", {"result": "PASSED", "coveragePct": 100}, role="entity", risk=0.12, community=1, centrality=0.38),
    ]
    edges = [
        _e("et1", "et_req1", "et_cr1", "SATISFIES", {}, cp=True),
        _e("et2", "et_req2", "et_req1", "DEPENDS_ON", {"criticality": "ASIL-D"}, cp=True),
        _e("et3", "et_req3", "et_req1", "DEPENDS_ON", {"criticality": "ASIL-D"}),
        _e("et4", "et_req2", "et_des1", "IMPLEMENTED_BY", {}, cp=True),
        _e("et5", "et_req3", "et_des2", "IMPLEMENTED_BY", {}),
        _e("et6", "et_des1", "et_tc1", "TESTED_BY", {"runId": "HIL-2026-0214"}, cp=True),
        _e("et7", "et_des2", "et_tc2", "TESTED_BY", {"runId": "HIL-2026-0214"}),
        _e("et8", "et_req4", "et_cr2", "SATISFIES", {}),
        _e("et9", "et_req4", "et_des3", "IMPLEMENTED_BY", {}),
        _e("et10", "et_des3", "et_tc3", "TESTED_BY", {"runId": "CLIM-2026-0210"}),
        _e("et11", "et_des1", "et_des2", "DEPENDS_ON", {"interface": "SPI-Safe"}),
        _e("et12", "et_req2", "et_tc1", "TESTED_BY", {"directAudit": True}),
    ]
    apply_radial_layout(nodes, edges, "et_cr1", seed_angle=-math.pi / 2)
    return {
        "rootId": "et_cr1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["et_cr1", "et_req1", "et_req2", "et_des1", "et_tc1"],
        "explainabilitySummary": "End-to-end V-model traceability links failed HIL fault-injection test TC-HIL-901 (14.8ms > 12ms) backward through Firmware v3.1 and REQ-SW-204 straight to ISO-26262 ASIL-D sign-off CR-402.",
        "telemetry": {"dbHits": 91, "rows": 12, "elapsedMs": 2.2, "sqlJoins": 6, "sqlMs": 2190, "sqlDbHits": 590000},
        "personas": {
            "chief_safety_eng": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full OEM contract penalties and ASIL-D HIL audit trail visible."},
            "tuv_auditor": {"redactedProperties": {"CustomerRequest": ["contractPenaltyUsdK"]}, "prunedNodeIds": [], "summary": "Commercial contract penalties redacted while preserving 100% ISO-26262 traceability."},
        },
        "whatIf": {
            "title": "Patch Firmware v3.1-RC3 Watchdog ISR (-4.1ms Latency)",
            "description": "Verify ASIL-D sign-off chain turns green once TC-HIL-901 drops to 10.7ms (<12ms spec).",
            "affectedNodeIds": ["et_des1", "et_tc1", "et_req2", "et_req1", "et_cr1"],
            "metricDelta": "100% ISO-26262 audit coverage verified; $750K OEM delay penalty avoided",
        },
        "gds": {
            "algorithm": "Upstream/Downstream Impact Analysis (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "Single HIL failure TC-HIL-901 blocks ASIL-D customer milestone CR-402",
                "100% of requirements have verified links to both Design artifacts and TestCases (0 orphans)",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 4. Vulnerability Prioritization & Exposure Management — VPEM (cybersecurity)
# ---------------------------------------------------------------------------
def build_vulnerability_prioritization() -> dict[str, Any]:
    nodes = [
        _n("vp_cve1", "CVE", "CVE-2025-24813 (RCE · CVSS 9.8)", {"cvss": 9.8, "epss": 0.94, "remediationSla": "24h"}, role="root", risk=0.99, community=0, centrality=0.98, cp=True),
        _n("vp_cve2", "CVE", "CVE-2025-11904 (DoS · CVSS 7.5)", {"cvss": 7.5, "epss": 0.04, "remediationSla": "30d"}, role="entity", risk=0.31, community=1, centrality=0.36),
        _n("vp_kev1", "CISA_KEV", "CISA KEV Actively Exploited", {"addedDate": "2026-01-28", "ransomwareUse": True}, role="alert", risk=1.0, community=0, centrality=0.96, cp=True),
        _n("vp_lib1", "Library", "apache-tomcat-embed 10.1.33", {"ecosystem": "Maven", "internetFacing": True}, role="alert", risk=0.95, community=0, centrality=0.93, cp=True),
        _n("vp_lib2", "Library", "internal-pdf-util 2.1.0", {"ecosystem": "Maven", "internetFacing": False}, role="entity", risk=0.22, community=1, centrality=0.31),
        _n("vp_app1", "Application", "Public Checkout API (Ingress)", {"exposure": "Internet-Facing", "ownerTeam": "Payments"}, role="alert", risk=0.96, community=0, centrality=0.95, cp=True),
        _n("vp_app2", "Application", "Internal HR Archive (Air-Gapped)", {"exposure": "Private VPC", "ownerTeam": "HR-IT"}, role="entity", risk=0.18, community=1, centrality=0.28),
        _n("vp_id1", "Identity", "svc-checkout-prod (Workload ID)", {"mfa": False, "arn": "arn:aws:iam::9921:role/checkout"}, role="alert", risk=0.94, community=0, centrality=0.91, cp=True),
        _n("vp_pol1", "IAMPolicy", "Wildcard S3 + KMS Decrypt Policy", {"effect": "Allow", "actions": "s3:*,kms:Decrypt"}, role="alert", risk=0.97, community=0, centrality=0.92, cp=True),
        _n("vp_cs1", "CloudService", "Prod PCI Token Vault (S3/KMS)", {"classification": "Crown Jewel", "recordsM": 18.4}, role="alert", risk=1.0, community=0, centrality=0.97, cp=True),
        _n("vp_cs2", "CloudService", "Dev Sandbox Bucket", {"classification": "Non-Prod", "recordsM": 0.01}, role="entity", risk=0.14, community=1, centrality=0.24),
        _n("vp_id2", "Identity", "svc-hr-archive (ReadOnly)", {"mfa": True, "arn": "arn:aws:iam::9921:role/hr-ro"}, role="entity", risk=0.16, community=1, centrality=0.26),
    ]
    edges = [
        _e("vp1", "vp_cve1", "vp_kev1", "LISTED_IN", {}, cp=True),
        _e("vp2", "vp_cve1", "vp_lib1", "AFFECTS", {"fixedIn": "10.1.35"}, cp=True),
        _e("vp3", "vp_lib1", "vp_app1", "AFFECTS", {"runtimeLoaded": True}, cp=True),
        _e("vp4", "vp_app1", "vp_id1", "AUTHENTICATES_VIA", {}, cp=True),
        _e("vp5", "vp_id1", "vp_pol1", "ASSUMES", {}, cp=True),
        _e("vp6", "vp_pol1", "vp_cs1", "HAS_ACCESS_TO", {"privilege": "Admin"}, cp=True),
        _e("vp7", "vp_cve2", "vp_lib2", "AFFECTS", {"fixedIn": "2.1.4"}),
        _e("vp8", "vp_lib2", "vp_app2", "AFFECTS", {"runtimeLoaded": False}),
        _e("vp9", "vp_app2", "vp_id2", "AUTHENTICATES_VIA", {}),
        _e("vp10", "vp_id2", "vp_cs2", "HAS_ACCESS_TO", {"privilege": "ReadOnly"}),
        _e("vp11", "vp_app1", "vp_cs2", "HAS_ACCESS_TO", {"privilege": "Write"}),
        _e("vp12", "vp_cve1", "vp_app1", "AFFECTS", {"exploitVerified": True}),
    ]
    apply_radial_layout(nodes, edges, "vp_cve1", seed_angle=-math.pi / 2)
    return {
        "rootId": "vp_cve1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["vp_cve1", "vp_lib1", "vp_app1", "vp_id1", "vp_pol1", "vp_cs1"],
        "explainabilitySummary": "5-hop exposure path collapses 1,240 scanner alerts into 3 actionable P0 CVEs by proving CVE-2025-24813 (CISA KEV) reaches the Prod PCI Token Vault via an internet-facing Tomcat API and wildcard KMS IAM policy.",
        "telemetry": {"dbHits": 107, "rows": 12, "elapsedMs": 2.7, "sqlJoins": 7, "sqlMs": 3620, "sqlDbHits": 940000},
        "personas": {
            "ciso_secops": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full AWS IAM ARNs and crown-jewel record counts visible."},
            "app_dev_team": {"redactedProperties": {"Identity": ["arn"], "CloudService": ["recordsM"]}, "prunedNodeIds": ["vp_app2", "vp_id2"], "summary": "IAM ARNs & PCI volume masked; unrelated HR services pruned via ABAC."},
        },
        "whatIf": {
            "title": "Upgrade Tomcat -> 10.1.35 & Remove Wildcard kms:Decrypt",
            "description": "Simulate severing the P0 blast radius from CVE-2025-24813 to Prod PCI Token Vault (0 DB writes).",
            "affectedNodeIds": ["vp_lib1", "vp_app1", "vp_pol1", "vp_cs1"],
            "metricDelta": "1,240 scanner alerts prioritized -> P0 crown-jewel path eliminated",
        },
        "gds": {
            "algorithm": "Shortest Path + Betweenness Choke-Point Analysis (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "Wildcard IAM policy on svc-checkout-prod is the #1 privilege choke-point to 18.4M PCI records",
                "Air-gapped CVE-2025-11904 has zero internet ingress or crown-jewel reachability (deprioritized)",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 5. Software Supply Chain Security — SBOM Graphs (cybersecurity)
# ---------------------------------------------------------------------------
def build_software_supply_chain_security() -> dict[str, Any]:
    nodes = [
        _n("sb_cve1", "CVE", "CVE-2025-55182 (Critical RCE)", {"cvss": 9.9, "disclosed": "2026-02-08"}, role="root", risk=1.0, community=0, centrality=0.98, cp=True),
        _n("sb_lib1", "Library", "log-codec-core 2.14.1 (Transitive)", {"purl": "pkg:maven/org.codec/log-codec-core@2.14.1", "depth": 3}, role="alert", risk=0.98, community=0, centrality=0.97, cp=True),
        _n("sb_lib2", "Library", "http-telemetry-sdk 4.2.0", {"purl": "pkg:maven/io.tel/http-telemetry-sdk@4.2.0", "depth": 2}, role="alert", risk=0.93, community=0, centrality=0.91, cp=True),
        _n("sb_lib3", "Library", "enterprise-auth-kit 1.9.3", {"purl": "pkg:maven/com.corp/enterprise-auth-kit@1.9.3", "depth": 1}, role="alert", risk=0.91, community=0, centrality=0.89, cp=True),
        _n("sb_lib4", "Library", "clean-json-parser 3.0.2", {"purl": "pkg:maven/io.json/clean-json-parser@3.0.2", "depth": 1}, role="entity", risk=0.10, community=1, centrality=0.28),
        _n("sb_art1", "Artifact", "payments-gateway:v4.12.0 (OCI)", {"sha256": "sha256:9f2a...8c1", "sbomFormat": "CycloneDX 1.6"}, role="alert", risk=0.95, community=0, centrality=0.90, cp=True),
        _n("sb_art2", "Artifact", "billing-worker:v2.8.1 (OCI)", {"sha256": "sha256:4b1c...2d9", "sbomFormat": "CycloneDX 1.6"}, role="alert", risk=0.90, community=0, centrality=0.84),
        _n("sb_art3", "Artifact", "static-docs:v1.3.0 (OCI)", {"sha256": "sha256:1a7e...0f4", "sbomFormat": "SPDX 2.3"}, role="entity", risk=0.09, community=1, centrality=0.24),
        _n("sb_repo1", "Repository", "github.com/corp/payments-gateway", {"branch": "main", "maintainers": "payments-core"}, role="alert", risk=0.88, community=0, centrality=0.83),
        _n("sb_repo2", "Repository", "github.com/corp/billing-worker", {"branch": "main", "maintainers": "finops-eng"}, role="entity", risk=0.82, community=0, centrality=0.77),
        _n("sb_ci1", "ComputeInstance", "eks-prod-us-east-1 (48 Pods)", {"cluster": "prod-us-east-1", "internalIp": "10.24.88.14"}, role="alert", risk=0.97, community=0, centrality=0.94, cp=True),
        _n("sb_ci2", "ComputeInstance", "eks-prod-eu-west-1 (16 Pods)", {"cluster": "prod-eu-west-1", "internalIp": "10.28.14.90"}, role="alert", risk=0.92, community=0, centrality=0.86),
    ]
    edges = [
        _e("sb1", "sb_cve1", "sb_lib1", "AFFECTS", {"fixedVersion": "2.14.2"}, cp=True),
        _e("sb2", "sb_lib1", "sb_lib2", "DEPENDENCY_OF", {"scope": "compile"}, cp=True),
        _e("sb3", "sb_lib2", "sb_lib3", "DEPENDENCY_OF", {"scope": "compile"}, cp=True),
        _e("sb4", "sb_lib3", "sb_art1", "DEPENDENCY_OF", {"scope": "runtime"}, cp=True),
        _e("sb5", "sb_art1", "sb_ci1", "RUNNING_AS", {"replicas": 48}, cp=True),
        _e("sb6", "sb_lib3", "sb_art2", "DEPENDENCY_OF", {"scope": "runtime"}),
        _e("sb7", "sb_art2", "sb_ci2", "RUNNING_AS", {"replicas": 16}),
        _e("sb8", "sb_art1", "sb_repo1", "BUILT_FROM", {"ciPipeline": "gh-actions"}),
        _e("sb9", "sb_art2", "sb_repo2", "BUILT_FROM", {"ciPipeline": "gh-actions"}),
        _e("sb10", "sb_lib4", "sb_art3", "DEPENDENCY_OF", {"scope": "runtime"}),
        _e("sb11", "sb_art3", "sb_ci2", "RUNNING_AS", {"replicas": 2}),
        _e("sb12", "sb_lib2", "sb_art2", "DEPENDENCY_OF", {"scope": "compile"}),
    ]
    apply_radial_layout(nodes, edges, "sb_cve1", seed_angle=-math.pi / 2)
    return {
        "rootId": "sb_cve1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["sb_cve1", "sb_lib1", "sb_lib2", "sb_lib3", "sb_art1", "sb_ci1"],
        "explainabilitySummary": "5-hop CycloneDX SBOM traversal traces a 3-level transitive Maven CVE (log-codec-core 2.14.1) through enterprise-auth-kit into 48 live production Kubernetes pods — patched via 1 upstream PR.",
        "telemetry": {"dbHits": 101, "rows": 12, "elapsedMs": 2.5, "sqlJoins": 7, "sqlMs": 3410, "sqlDbHits": 910000},
        "personas": {
            "appsec_lead": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full cluster internal IPs, OCI digests, and maintainer groups visible."},
            "external_vendor": {"redactedProperties": {"ComputeInstance": ["internalIp"], "Artifact": ["sha256"]}, "prunedNodeIds": ["sb_repo2"], "summary": "Production cluster IPs & digests masked via Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Bump log-codec-core 2.14.1 -> 2.14.2 in enterprise-auth-kit",
            "description": "Simulate single upstream dependency patch remediating all 64 production pods (0 DB writes).",
            "affectedNodeIds": ["sb_lib1", "sb_lib2", "sb_lib3", "sb_art1", "sb_art2", "sb_ci1", "sb_ci2"],
            "metricDelta": "1 upstream library patch remediates 48+16 live production pods simultaneously",
        },
        "gds": {
            "algorithm": "Transitive Reachability + PageRank (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "enterprise-auth-kit is the #1 transitive fan-out choke point across 2 production EKS clusters",
                "static-docs:v1.3.0 has zero path to CVE-2025-55182 (no unnecessary rebuild)",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 6. Entity Resolution — Retail Banking (agnostic_ent)
# ---------------------------------------------------------------------------
def build_entity_resolution_retail() -> dict[str, Any]:
    nodes = [
        _n("er_c1", "Customer", "J. Anderson (Core Banking)", {"sourceSystem": "CoreBank", "ssn": "XXX-XX-6201", "ltvUsd": 42000}, role="root", risk=0.82, community=0, centrality=0.94, cp=True),
        _n("er_c2", "Customer", "Jonathan Anderson (Mortgage)", {"sourceSystem": "MortgageCRM", "ssn": "XXX-XX-6201", "ltvUsd": 385000}, role="alert", risk=0.88, community=0, centrality=0.92, cp=True),
        _n("er_c3", "Customer", "Jon Anderson (Wealth App)", {"sourceSystem": "WealthPortal", "ssn": "XXX-XX-6201", "ltvUsd": 210000}, role="alert", risk=0.86, community=0, centrality=0.89, cp=True),
        _n("er_c4", "Customer", "J. R. Anderson (Credit Card)", {"sourceSystem": "CardCore", "ssn": "XXX-XX-6201", "ltvUsd": 18500}, role="alert", risk=0.84, community=0, centrality=0.85),
        _n("er_c5", "Customer", "Maya Patel (Resolved Golden)", {"sourceSystem": "CoreBank", "ssn": "XXX-XX-1104", "ltvUsd": 94000}, role="entity", risk=0.12, community=1, centrality=0.33),
        _n("er_em1", "Email", "jon.anderson84@gmail.com", {"verified": True}, role="alert", risk=0.85, community=0, centrality=0.91, cp=True),
        _n("er_em2", "Email", "maya.patel@work.io", {"verified": True}, role="entity", risk=0.10, community=1, centrality=0.25),
        _n("er_ph1", "Phone", "+1-312-555-0192", {"carrier": "Verizon"}, role="alert", risk=0.87, community=0, centrality=0.93, cp=True),
        _n("er_ph2", "Phone", "+1-312-555-0144", {"carrier": "T-Mobile"}, role="entity", risk=0.11, community=1, centrality=0.24),
        _n("er_ad1", "Address", "742 N Michigan Ave #14B, Chicago", {"postal": "60611"}, role="alert", risk=0.81, community=0, centrality=0.86),
        _n("er_pp1", "Passport", "US-612098441", {"expiry": "2031-08"}, role="alert", risk=0.90, community=0, centrality=0.88, cp=True),
        _n("er_ad2", "Address", "190 W Madison St, Chicago", {"postal": "60602"}, role="entity", risk=0.09, community=1, centrality=0.22),
    ]
    edges = [
        _e("er1", "er_c1", "er_em1", "HAS_EMAIL", {}, cp=True),
        _e("er2", "er_c2", "er_em1", "HAS_EMAIL", {}, cp=True),
        _e("er3", "er_c2", "er_ph1", "HAS_PHONE", {}, cp=True),
        _e("er4", "er_c3", "er_ph1", "HAS_PHONE", {}, cp=True),
        _e("er5", "er_c3", "er_pp1", "HAS_ADDRESS", {"docMatch": "Passport"}, cp=True),
        _e("er6", "er_c1", "er_ad1", "HAS_ADDRESS", {}),
        _e("er7", "er_c4", "er_ad1", "HAS_ADDRESS", {}),
        _e("er8", "er_c4", "er_ph1", "HAS_PHONE", {}),
        _e("er9", "er_c1", "er_c2", "SAME_ENTITY", {"confidence": 0.99, "wccCluster": 0}),
        _e("er10", "er_c2", "er_c3", "SAME_ENTITY", {"confidence": 0.98, "wccCluster": 0}),
        _e("er11", "er_c3", "er_c4", "SAME_ENTITY", {"confidence": 0.97, "wccCluster": 0}),
        _e("er12", "er_c5", "er_em2", "HAS_EMAIL", {}),
        _e("er13", "er_c5", "er_ph2", "HAS_PHONE", {}),
        _e("er14", "er_c5", "er_ad2", "HAS_ADDRESS", {}),
    ]
    apply_radial_layout(nodes, edges, "er_c1", seed_angle=-math.pi / 2)
    return {
        "rootId": "er_c1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["er_c1", "er_em1", "er_c2", "er_ph1", "er_c3", "er_pp1"],
        "explainabilitySummary": "Weakly Connected Components merges 4 siloed retail banking records (Core, Mortgage, Wealth, Card) via shared email, phone, and passport into 1 Golden Customer ($655.5K combined LTV).",
        "telemetry": {"dbHits": 98, "rows": 12, "elapsedMs": 2.4, "sqlJoins": 6, "sqlMs": 2710, "sqlDbHits": 740000},
        "personas": {
            "mdm_steward": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full SSNs and combined $655.5K golden LTV visible."},
            "call_center_agent": {"redactedProperties": {"Customer": ["ssn", "ltvUsd"]}, "prunedNodeIds": [], "summary": "Customer SSN and wealth LTV masked via Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Promote WCC Cluster #0 to Golden Record (MDM Merge)",
            "description": "Preview collapsing 4 fragmented CRM profiles into 1 Private-Wealth tier customer (0 DB writes).",
            "affectedNodeIds": ["er_c1", "er_c2", "er_c3", "er_c4"],
            "metricDelta": "4 -> 1 silos unified; customer automatically upgraded to Private Wealth ($655.5K LTV)",
        },
        "gds": {
            "algorithm": "Weakly Connected Components (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "WCC resolves 4 siloed source records with 0.98+ transitive confidence",
                "Zero false merges with independent Chicago customer Maya Patel",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 7. Entity Resolution — Spatial & Fuzzy Matching (agnostic_ent)
# ---------------------------------------------------------------------------
def build_entity_resolution_agnostic() -> dict[str, Any]:
    nodes = [
        _n("era_e1", "Entity", "Apex Logistics LLC (ERP)", {"taxId": "EIN-84-22910", "source": "SAP-ERP"}, role="root", risk=0.84, community=0, centrality=0.93, cp=True),
        _n("era_e2", "Entity", "Apex Logistix Inc. (Vendor Portal)", {"taxId": "EIN-84-22910", "source": "Coupa"}, role="alert", risk=0.91, community=0, centrality=0.91, cp=True),
        _n("era_e3", "Entity", "APEX LOGISTICS GROUP (Customs)", {"taxId": "EIN-84-22910", "source": "CBP-Manifest"}, role="alert", risk=0.89, community=0, centrality=0.88, cp=True),
        _n("era_e4", "Entity", "BlueLine Freight Co. (Distinct)", {"taxId": "EIN-31-99402", "source": "SAP-ERP"}, role="entity", risk=0.14, community=1, centrality=0.32),
        _n("era_e5", "Entity", "BlueLine Freight Corp (Alias)", {"taxId": "EIN-31-99402", "source": "Salesforce"}, role="entity", risk=0.48, community=1, centrality=0.56),
        _n("era_a1", "Address", "4500 Harbor Blvd Ste 200, LA", {"lat": 33.7421, "lon": -118.2712, "normalized": "4500 HARBOR BLVD"}, role="alert", risk=0.88, community=0, centrality=0.95, cp=True),
        _n("era_a2", "Address", "4500 S. Harbor Boulevard #200", {"lat": 33.7422, "lon": -118.2711, "normalized": "4500 HARBOR BLVD"}, role="alert", risk=0.92, community=0, centrality=0.94, cp=True),
        _n("era_a3", "Address", "4500 Harbor Blv, San Pedro CA", {"lat": 33.7420, "lon": -118.2713, "normalized": "4500 HARBOR BLVD"}, role="alert", risk=0.89, community=0, centrality=0.90, cp=True),
        _n("era_a4", "Address", "1200 Port Way, Oakland CA", {"lat": 37.7955, "lon": -122.2791, "normalized": "1200 PORT WAY"}, role="entity", risk=0.15, community=1, centrality=0.35),
        _n("era_a5", "Address", "1200 Port Wy, Oakland CA 94607", {"lat": 37.7956, "lon": -122.2790, "normalized": "1200 PORT WAY"}, role="entity", risk=0.36, community=1, centrality=0.48),
        _n("era_e6", "Entity", "Pacific Container Terminal", {"taxId": "EIN-77-10284", "source": "EDI-Feed"}, role="entity", risk=0.18, community=2, centrality=0.29),
        _n("era_a6", "Address", "880 Pier A Plaza, Long Beach", {"lat": 33.7669, "lon": -118.2194, "normalized": "880 PIER A PLAZA"}, role="entity", risk=0.12, community=2, centrality=0.24),
    ]
    edges = [
        _e("ea1", "era_e1", "era_a1", "LOCATED_AT", {}, cp=True),
        _e("ea2", "era_a1", "era_a2", "SIMILAR_ADDRESS", {"jaroWinkler": 0.94, "distanceM": 14}, cp=True, weight=0.94),
        _e("ea3", "era_e2", "era_a2", "LOCATED_AT", {}, cp=True),
        _e("ea4", "era_a2", "era_a3", "SIMILAR_ADDRESS", {"jaroWinkler": 0.91, "distanceM": 22}, cp=True, weight=0.91),
        _e("ea5", "era_e3", "era_a3", "LOCATED_AT", {}, cp=True),
        _e("ea6", "era_a1", "era_a3", "SIMILAR_ADDRESS", {"jaroWinkler": 0.89, "distanceM": 18}, weight=0.89),
        _e("ea7", "era_e4", "era_a4", "LOCATED_AT", {}),
        _e("ea8", "era_a4", "era_a5", "SIMILAR_ADDRESS", {"jaroWinkler": 0.95, "distanceM": 11}, weight=0.95),
        _e("ea9", "era_e5", "era_a5", "LOCATED_AT", {}),
        _e("ea10", "era_e6", "era_a6", "LOCATED_AT", {}),
        _e("ea11", "era_a1", "era_a6", "SIMILAR_ADDRESS", {"jaroWinkler": 0.21, "distanceM": 5420}, weight=0.21),
    ]
    apply_radial_layout(nodes, edges, "era_e1", seed_angle=-math.pi / 2)
    return {
        "rootId": "era_e1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["era_e1", "era_a1", "era_a2", "era_a3", "era_e3"],
        "explainabilitySummary": "Spatial point.distance (<25m) + Jaro-Winkler fuzzy matching + WCC unifies 3 noisy vendor records ('Apex Logistics LLC', 'Apex Logistix Inc.', 'APEX LOGISTICS GROUP') with 98.6% precision.",
        "telemetry": {"dbHits": 89, "rows": 12, "elapsedMs": 2.3, "sqlJoins": 5, "sqlMs": 2380, "sqlDbHits": 660000},
        "personas": {
            "data_governance_lead": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full vendor EIN tax IDs and spatial coordinates visible."},
            "procurement_viewer": {"redactedProperties": {"Entity": ["taxId"]}, "prunedNodeIds": [], "summary": "Vendor EIN tax IDs masked by Neo4j RBAC."},
        },
        "whatIf": {
            "title": "Consolidate Duplicate Vendor Records for Spend Rebate",
            "description": "Preview merging 3 Apex Logistics vendor IDs into 1 master supplier record (0 DB writes).",
            "affectedNodeIds": ["era_e1", "era_e2", "era_e3", "era_a1", "era_a2", "era_a3"],
            "metricDelta": "98.6% resolution precision; 3 duplicate vendor silos collapsed to 1",
        },
        "gds": {
            "algorithm": "Weakly Connected Components + Spatial Proximity (AGA .stream())",
            "highlightMetric": "centrality",
            "topFindings": [
                "Combined Jaro-Winkler >= 0.89 AND spatial distance < 25m eliminates cross-port false positives",
                "WCC cleanly separates Los Angeles, Oakland, and Long Beach supplier clusters",
            ],
        },
    }


# ---------------------------------------------------------------------------
# 8. IT Service Graph (agnostic_ent)
# ---------------------------------------------------------------------------
def build_it_service_graph() -> dict[str, Any]:
    nodes = [
        _n("it_dc1", "Datacenter", "EU-Central-1 (Frankfurt)", {"tier": "Tier-IV", "powerFeed": "PDU-A (Degraded)"}, role="root", risk=0.86, community=0, centrality=0.92, cp=True),
        _n("it_sec1", "Section", "Data Hall B — High-Density", {"coolingZone": "CRAC-04"}, role="entity", risk=0.82, community=0, centrality=0.86, cp=True),
        _n("it_rk1", "Rack", "Rack #B-14 (Top-of-Rack Fault)", {"pduLoadPct": 98, "tempC": 44.2}, role="alert", risk=0.96, community=0, centrality=0.94, cp=True),
        _n("it_rk2", "Rack", "Rack #B-15 (Healthy)", {"pduLoadPct": 54, "tempC": 23.1}, role="entity", risk=0.14, community=1, centrality=0.35),
        _n("it_srv1", "Server", "k8s-worker-fr-014 (Bare Metal)", {"ip": "10.90.14.21", "cores": 128}, role="alert", risk=0.95, community=0, centrality=0.93, cp=True),
        _n("it_srv2", "Server", "k8s-worker-fr-015 (Standby)", {"ip": "10.90.15.22", "cores": 128}, role="entity", risk=0.18, community=1, centrality=0.38),
        _n("it_sw1", "Software", "PostgreSQL Primary Ledger 16.4", {"version": "16.4", "haMode": "Single-AZ"}, role="alert", risk=0.97, community=0, centrality=0.95, cp=True),
        _n("it_sw2", "Software", "Kafka Event Broker 3.8", {"version": "3.8", "haMode": "Multi-AZ"}, role="entity", risk=0.45, community=1, centrality=0.58),
        _n("it_svc1", "Service", "Real-Time SEPA Clearing API", {"sla": "99.99%", "penaltyPerMinUsd": 14500}, role="alert", risk=0.99, community=0, centrality=0.98, cp=True),
        _n("it_svc2", "Service", "Batch Analytics Reporting", {"sla": "99.0%", "penaltyPerMinUsd": 400}, role="entity", risk=0.22, community=1, centrality=0.34),
        _n("it_cu1", "Customer", "GlobalPay Europe (Tier-1 Enterprise)", {"arrUsdM": 18.5, "slaPenaltyTier": "Platinum"}, role="alert", risk=0.98, community=0, centrality=0.96, cp=True),
        _n("it_cu2", "Customer", "Nordic Retail Bank (Tier-1)", {"arrUsdM": 11.2, "slaPenaltyTier": "Platinum"}, role="alert", risk=0.92, community=0, centrality=0.87),
    ]
    edges = [
        _e("it1", "it_sec1", "it_dc1", "LOCATED_IN", {}, cp=True),
        _e("it2", "it_rk1", "it_sec1", "IN_SECTION", {}, cp=True),
        _e("it3", "it_srv1", "it_rk1", "IN_RACK", {}, cp=True),
        _e("it4", "it_sw1", "it_srv1", "INSTALLED_ON", {}, cp=True),
        _e("it5", "it_sw1", "it_svc1", "DELIVERS", {"dependency": "hard"}, cp=True),
        _e("it6", "it_svc1", "it_cu1", "USED_BY", {"rps": 4200}, cp=True),
        _e("it7", "it_svc1", "it_cu2", "USED_BY", {"rps": 1950}),
        _e("it8", "it_rk2", "it_sec1", "IN_SECTION", {}),
        _e("it9", "it_srv2", "it_rk2", "IN_RACK", {}),
        _e("it10", "it_sw2", "it_srv2", "INSTALLED_ON", {}),
        _e("it11", "it_sw2", "it_svc2", "DELIVERS", {"dependency": "soft"}),
        _e("it12", "it_svc2", "it_cu2", "USED_BY", {"rps": 120}),
    ]
    apply_radial_layout(nodes, edges, "it_dc1", seed_angle=-math.pi / 2)
    return {
        "rootId": "it_dc1",
        "nodes": nodes,
        "edges": edges,
        "explainabilityPath": ["it_dc1", "it_sec1", "it_rk1", "it_srv1", "it_sw1", "it_svc1", "it_cu1"],
        "explainabilitySummary": "6-layer physical-to-customer blast-radius trace connects a PDU thermal fault in Rack #B-14 through Bare-Metal Node & Single-AZ Postgres straight to $29.7M ARR Tier-1 customers in 2.1ms.",
        "telemetry": {"dbHits": 94, "rows": 12, "elapsedMs": 2.1, "sqlJoins": 7, "sqlMs": 3380, "sqlDbHits": 920000},
        "personas": {
            "sre_incident_cmd": {"redactedProperties": {}, "prunedNodeIds": [], "summary": "Full server IPs, SLA penalty rates, and customer ARR visible."},
            "dc_technician": {"redactedProperties": {"Customer": ["arrUsdM"], "Service": ["penaltyPerMinUsd"]}, "prunedNodeIds": [], "summary": "Customer ARR and financial SLA penalties masked via RBAC."},
        },
        "whatIf": {
            "title": "Failover PostgreSQL Primary Ledger to Healthy Rack #B-15",
            "description": "Simulate live DR promotion onto standby worker k8s-worker-fr-015 before Rack #B-14 trips (0 DB writes).",
            "affectedNodeIds": ["it_rk1", "it_srv1", "it_sw1", "it_svc1", "it_cu1", "it_cu2"],
            "metricDelta": "$14,500/min SLA breach prevented across 2 Platinum banking customers",
        },
        "gds": {
            "algorithm": "6-Layer Dependency Reachability + Criticality Scoring (AGA .stream())",
            "highlightMetric": "risk",
            "topFindings": [
                "Rack #B-14 -> PostgreSQL Primary Ledger is a Single-AZ SPOF protecting $29.7M ARR",
                "Rack #B-15 (Kafka + Batch Analytics) remains 100% isolated from the PDU-A thermal event",
            ],
        },
    }


MFG_CYBER_AGNOSTIC_BUILDERS = {
    "ev-route-planning": build_ev_route_planning,
    "configurable-bom": build_configurable_bom,
    "engineering-traceability": build_engineering_traceability,
    "vulnerability-prioritization": build_vulnerability_prioritization,
    "software-supply-chain-security": build_software_supply_chain_security,
    "entity-resolution-retail": build_entity_resolution_retail,
    "entity-resolution-agnostic": build_entity_resolution_agnostic,
    "it-service-graph": build_it_service_graph,
}
