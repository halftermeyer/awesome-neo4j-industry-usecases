// Neo4j Aura Business Critical — System Database RBAC / PBAC / ABAC Provisioning
// Execute against the `system` database (via infra/security/apply_rbac.py).
// Every demo role is strictly READ-ONLY (zero WRITE/CREATE/DELETE), except `sandbox_tx`
// which is scoped strictly to explicit rollback transactions in the FastAPI backend.

// 1. Atlas Read-Only Role
CREATE ROLE atlas_reader IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_catalog TO atlas_reader;
GRANT MATCH {*} ON GRAPH $db_catalog ELEMENTS * TO atlas_reader;

// 2. Financial Services — AML Lead vs Tier-1 PII-Redacted Analyst
CREATE ROLE aml_investigator IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_finserv_tx TO aml_investigator;
GRANT MATCH {*} ON GRAPH $db_finserv_tx ELEMENTS * TO aml_investigator;

CREATE ROLE fraud_tier1 IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_finserv_tx TO fraud_tier1;
GRANT MATCH {*} ON GRAPH $db_finserv_tx ELEMENTS * TO fraud_tier1;
DENY READ {email, phone, ssn, ipAddress} ON GRAPH $db_finserv_tx NODES Customer, IP TO fraud_tier1;

CREATE ROLE compliance_officer IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_finserv_corp TO compliance_officer;
GRANT MATCH {*} ON GRAPH $db_finserv_corp ELEMENTS * TO compliance_officer;

CREATE ROLE risk_analyst IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_finserv_corp TO risk_analyst;
GRANT MATCH {*} ON GRAPH $db_finserv_corp ELEMENTS * TO risk_analyst;
DENY READ {taxId, pepNotes} ON GRAPH $db_finserv_corp NODES Person TO risk_analyst;

// 3. Insurance — SIU Lead vs Claims Adjuster
CREATE ROLE siu_investigator IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_insurance TO siu_investigator;
GRANT MATCH {*} ON GRAPH $db_insurance ELEMENTS * TO siu_investigator;

CREATE ROLE claims_adjuster IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_insurance TO claims_adjuster;
GRANT MATCH {*} ON GRAPH $db_insurance ELEMENTS * TO claims_adjuster;
DENY READ {siuFlag, ringRiskScore, ssn} ON GRAPH $db_insurance NODES Claimant, Claim, MedicalProfessional TO claims_adjuster;

// 4. Life Sciences — Clinical PHI vs HIPAA De-Identified Researcher & Supplier PBAC
CREATE ROLE clinician_phi IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_lifesci_cq TO clinician_phi;
GRANT MATCH {*} ON GRAPH $db_lifesci_cq ELEMENTS * TO clinician_phi;

CREATE ROLE researcher_deid IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_lifesci_cq TO researcher_deid;
GRANT MATCH {*} ON GRAPH $db_lifesci_cq ELEMENTS * TO researcher_deid;
DENY READ {fullName, mrn, dob, address} ON GRAPH $db_lifesci_cq NODES Patient TO researcher_deid;

CREATE ROLE qa_auditor IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_lifesci_cq TO qa_auditor;
GRANT MATCH {*} ON GRAPH $db_lifesci_cq ELEMENTS * TO qa_auditor;

CREATE ROLE supplier_portal IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_lifesci_cq TO supplier_portal;
GRANT MATCH {*} ON GRAPH $db_lifesci_cq NODES Supplier, Material, Batch TO supplier_portal;
DENY MATCH {*} ON GRAPH $db_lifesci_cq NODES Complaint, CAPA, Deviation TO supplier_portal;

// 5. Cybersecurity — CISO vs ABAC Native User-Tag Owner (Neo4j 2026.06+/2026.10+)
CREATE ROLE ciso_full IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_cybersecurity TO ciso_full;
GRANT MATCH {*} ON GRAPH $db_cybersecurity ELEMENTS * TO ciso_full;

CREATE ROLE app_owner_abac IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_cybersecurity TO app_owner_abac;
GRANT TRAVERSE ON GRAPH $db_cybersecurity ELEMENTS * TO app_owner_abac;
GRANT MATCH {*} ON GRAPH $db_cybersecurity NODES Endpoint, CVE, Identity, IAMPolicy, CloudService TO app_owner_abac;
GRANT READ {*} ON GRAPH $db_cybersecurity FOR (n:ComputeInstance) WHERE n.ownerTeam IN abac.native.user_tags() TO app_owner_abac;

// 6. IAM / Enterprise — Full Auditor vs Confidential-Pruned External Auditor (PBAC)
CREATE ROLE iam_auditor IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_agnostic_ent TO iam_auditor;
GRANT MATCH {*} ON GRAPH $db_agnostic_ent ELEMENTS * TO iam_auditor;

CREATE ROLE contractor_restricted IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_agnostic_ent TO contractor_restricted;
GRANT MATCH {*} ON GRAPH $db_agnostic_ent NODES Identity, Group, Role, Entitlement TO contractor_restricted;
GRANT MATCH {*} ON GRAPH $db_agnostic_ent FOR (r:Resource) WHERE r.classification = 'public' TO contractor_restricted;
DENY READ {clearanceLevel, employeeEmail} ON GRAPH $db_agnostic_ent NODES Identity TO contractor_restricted;

// 7. Scoped Rollback-Transaction Role (used ONLY inside FastAPI tx.rollback() for Quote Fraud / CBOM)
CREATE ROLE sandbox_tx IF NOT EXISTS;
GRANT ACCESS ON DATABASE $db_insurance TO sandbox_tx;
GRANT ACCESS ON DATABASE $db_manufacturing TO sandbox_tx;
GRANT MATCH {*} ON GRAPH $db_insurance ELEMENTS * TO sandbox_tx;
GRANT WRITE ON GRAPH $db_insurance TO sandbox_tx;
GRANT MATCH {*} ON GRAPH $db_manufacturing ELEMENTS * TO sandbox_tx;
GRANT WRITE ON GRAPH $db_manufacturing TO sandbox_tx;
