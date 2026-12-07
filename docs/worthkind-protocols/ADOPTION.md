# Adoption and exceptions

## Activation

1. Pin the protocol library commit/version and identify the actual product/repository, branch, architecture, target market, actor roles, dependencies and environments.
2. All projects activate P001–P011, P017, P033, P039–P041 where code exists, P050, P053, P060–P063, P070–P071, P075–P076, P086 and P089. Activate further controls from the feature profiles below and record applicability at control level. UI, privacy, financial and infrastructure requirements cannot be skipped when those capabilities exist.
3. Every task records objective, exclusions, relevant protocols, rule IDs, exact base, authorized side effects and measurable acceptance before edits. Reuse existing information. Do not turn this into unnecessary ceremony for a small reversible change.
4. Trace each changed requirement to implementation, tests and evidence; record NOT APPLICABLE only with a reason. Never interpret NOT RUN or BLOCKED as PASS. Report unresolved critical/high issues explicitly.
5. Apply separate release gates and approval. An authorization to edit, test, or publish code does not authorize production deploys, real payment, refunds, messages, destructive operations or new spend.

## Profiles (add to mandatory core)

| Capability | Activate |
|---|---|
| Public website, staff UI, mobile UI | P012–P032, P034, P042, P064, P066, P068–P069 |
| Backend/API/data | P035–P038, P042, P050–P052, P059 where shared, P064–P067, P079–P080 |
| Accounts and private data | P051–P055, P059 when shared, P060, P067 |
| Money, bookings, wallets, subscriptions | P056–P058, P062 financial B01–B10, P065–P067, P079–P081, P084, P087 |
| Offline/mobile | P043, P047, P054, P065–P069 |
| Files/media/realtime/messaging/jobs | P029, P038, P044–P046, P049, P052–P055, P065, P083–P084 as relevant |
| AI/ML and agents | P048–P049, P038, P050–P054, P058, P060, P062, P065, P068, P084–P085 |
| Hosted service and release | P072–P085, P087–P088 |
| Customer operations and improvement | P016, P087–P088, P090–P095 as relevant |

Profiles are additive, not a substitute for a full applicability review. Activate protocols triggered by actual data, permissions, integrations, and risk. A text-only change need not run unrelated expensive infrastructure tests.

## Severity and authority

Critical: credible catastrophic financial, privacy, security, safety or durable integrity failure, or core service unusable without recovery. High: material loss, major permission/availability flaw or blocked required journey. Medium: bounded material defect with mitigation. Low: limited quality issue. Determine severity by evidence, not labels alone.

An exception must record control ID, scope, rationale, severity, affected users, mitigation, accountable owner, approving authority, review/expiry, evidence and next step. Never waive legal duties, fabricate functionality or evidence, expose secrets, authorize oneself to spend or release, or knowingly accept critical safety/financial/security failures. If requirements conflict, follow applicable law, safety and explicit scoped authorization; escalate only the dependent action. No permanent silent exceptions.

## Status vocabulary

IMPLEMENTED means source exists. PASS means a stated check actually ran and met its assertions. FAIL means it ran and did not meet them. BLOCKED identifies a specific missing dependency/authority. NOT RUN means no execution. NOT APPLICABLE needs a reason. OWNER PENDING is an acceptance/authorization dependency, not a test pass. RELEASED requires separate authorized deployment and verified target. Evidence is attached to exact source and environment.
