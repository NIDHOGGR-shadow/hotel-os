# Reusable engineering templates

These are working records, not evidence by themselves. Fill with verified facts, not placeholder values in a delivered report. Keep secrets and personal data out of records. For test design and financial cases also read the original [testing protocol](reference/Worthkind_Engineering_Test_Protocol_v1.0.md).

## Project manifest

```yaml
project:
owner:
repository:
working_branch:
baseline_sha:
protocol_version:
protocol_commit:
objective:
users_and_roles: []
requirements: []
out_of_scope: []
architecture:
  client:
  server:
  database:
  services: []
environments:
  - name:
    nonsecret_resource_ids: []
    allowed_operations: []
    isolation_verified_by:
    data_classification:
applicability:
  - protocol_or_rule:
    status: DECISION_NEEDED
    reason:
    evidence:
quality_targets:
  accessibility:
  performance:
  reliability:
  recovery_point:
  recovery_time:
authorization:
  source_push:
  hosted_ci:
  paid_resources:
  production_deployment:
  live_transactions:
  destructive_actions:
open_decisions: []
```

## Task and change record

```yaml
task_id:
objective:
owner:
repository:
base_branch:
base_sha:
owned_paths: []
shared_contracts: []
exclusions: []
requirement_ids: []
protocol_rule_ids: []
acceptance_criteria: []
dependencies: []
decisions: []
changed_paths: []
test_evidence: []
final_sha:
final_tree:
remote_ref:
blockers: []
next_action:
```

## Requirement / test traceability

| Requirement ID | Actor / role | Preconditions | Action | Expected visible result | Expected durable result | Prohibited effects | Protocol controls | Test ID |
|---|---|---|---|---|---|---|---|---|

## Evidence record

```yaml
id:
requirement:
protocol_rules: []
layer:
severity:
commit:
tree:
environment:
verified_isolation:
runtime_versions:
timestamp:
preconditions:
input:
command_or_workflow:
expected:
  response:
  durable_state:
  forbidden_effects:
observed:
  response:
  durable_state:
  forbidden_effects:
exit_code:
counts:
  passed:
  failed:
  skipped:
  excluded:
status: NOT_RUN
artifact:
blocker_or_defect:
reviewer:
```

For NOT APPLICABLE include a specific scope reason; for BLOCKED include the missing dependency and evidence. Record controlled fixtures versus actual integration.

## Decision and exception record

```yaml
id:
type: decision_or_exception
date:
owner:
scope:
affected_rules: []
context:
alternatives: []
decision:
rationale:
risks:
mitigation:
rollback:
authorization:
expiry_or_review_date:
verification:
```

## Threat / data / permission record

| Asset / data class | Actor | Action | Scope | Trust boundary | Threat / abuse | Control | Negative test | Retention / legal basis | Owner |
|---|---|---|---|---|---|---|---|---|---|

## UI and content acceptance

| Route / frame | Actor | State | Width / theme | Existing approved reference | Required user copy | Removed developer copy | Essential disclosure retained | Accessible name/focus | Actual evidence |
|---|---|---|---|---|---|---|---|---|---|

Reject duplicate headings, developer commentary, simulated data, decorative text and unnecessary instructions. Preserve real terms, error recovery, consent, payment status and accessible semantics.

## Integration contract

| Provider / module | Version | Approved environment / identity | Auth / permissions | Request / response schema | Idempotency / event identity | Failure & retry | Durable effects | Actual acceptance evidence |
|---|---|---|---|---|---|---|---|---|

## Handoff

- Exact base and final SHA/tree; branch and artifact SHA-256.
- Working-tree status; patch type and order; intended changed files.
- Contracts, migrations, config variable names, role boundaries and integration dependencies.
- Actual test commands, environment, counts, evidence links and exclusions.
- Completed / failed / blocked / not run / owner-pending items.
- Authorized next concrete action and restrictions.

## Release gate

| Gate | Applicable | Required evidence | Status | Reviewer / authorization | Blocker |
|---|---|---|---|---|---|
| Scope / exact tested artifact | | | | | |
| Security / auth / tenant isolation | | | | | |
| Financial integrity / provider acceptance | | | | | |
| Functional journeys / accessibility / devices | | | | | |
| Migration / backup / restore | | | | | |
| Regression / build / integration | | | | | |
| Performance / reliability / observability | | | | | |
| Legal / privacy / licenses | | | | | |
| Owner release approval | | | | | |
| Actual deployment / post-release checks | | | | | |

## Incident and operational record

```yaml
incident_id:
severity:
detected_at:
affected_scope:
confirmed_impact:
unknowns:
commander:
timeline: []
containment:
notification_assessment:
recovery_action:
verification:
remaining_risk:
corrective_actions:
  - owner:
    action:
    due:
    retest:
```

## Status language

Implemented is not tested. Static checks are not actual integration. Controlled browser fixtures are not hosted end-to-end acceptance. Passed provider contracts are not live money movement. A push is not a deployment. A deployment is not verified production readiness. Use exact evidence and disclose all applicable limitations.
