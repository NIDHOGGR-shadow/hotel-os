# Hotel OS — Agent 05 integration QA checkpoint, 8 December 2026

**Decision: NO GO.** Initial integration checkpoint, not the final release candidate. Baseline evidence applies to 624518f4a3f36e57d461d25952ca99fe97c0ea1e, tree e47caed401755067e0fe8b87f363d81bb99509d6. New regression cases and correction require hosted execution on the published candidate. Do not carry baseline passes forward to the changed tree.

## Source reconciliation

- Assignment: `docs/agent-prompts/05-integration-quality-assurance.md` on `docs/hotel-os-six-agent-prompts-20261208`.
- Master protocol snapshot: `docs/worthkind-master-protocols-20261207` at a411ace9adf1dc31a26d077d88b401b3abbc7ef0. Apply P001, P002, P003, P007, P008, P011, P050, P062, P065, P071, P075 and all applicable feature protocols. Original engineering test protocol B01–B10 remains binding.
- Closure baseline: 8d12ce759c26e2e215b81b0288e16b759f060ea2 (tree e32876ced86b1304707c5bfeaecafd274423c8c3). Earlier candidate a8ea7fbe9914afdd4ec018401d31e8752625ad09 is an ancestor, five commits behind closure. Do not reapply cumulative patches.
- Selected provisional base: `codex/hotel-os-frontend` 624518f4a3f36e57d461d25952ca99fe97c0ea1e, four commits ahead of closure. This is the source of an existing READY hosted preview. Selection is provisional, not approval of visual completion.
- Historical backend `codex/backend-infrastructure` 9cca28685dc559598554dc521f89fd01f18d9685 diverged 30 commits ahead and 13 behind this base; common ancestor 879b290ac4df5d05c77dbd30a7ea0e0297b5c49e. Three-way blob audit identified 30 backend-only paths and 21 divergent overlapping paths; no equivalent overlapping changed paths. Do not overwrite shared dispatcher, payment, worker, configuration, workflow or package changes. Integrate coherent dependency groups, not arbitrary isolated files.
- Backend release branch previously observed at 4de71e6b9c12b720cbe90580777a9341a92a4631, 31 ahead and 13 behind this base, 52 changed paths. Payments branch previously observed at a411ace9adf1dc31a26d077d88b401b3abbc7ef0 (master protocol documentation commit; no payment implementation accepted from branch name alone).
- Latest release branch snapshot: `release/backend-completion` 4bb7828946761cd719c647e002448f58c49d2385; `release/frontend-completion` 601117d347e1bf7c2b989e04d47cf2c6d4b013f2; `release/payments-identity-completion` f99bd7cc9fc89ceb17d7ebd65efbaadc47da1cfc.
- All four assigned implementation workstreams require exact SHA verification and coordinated integration. None is signed off as final. Earlier Q1 reports are historical evidence, not independent current passes.
- New branch is isolated. Disable Vercel automatic deployment for this branch because prior documentation pushes created previews even with CI skip markers. No merge to main, no GitHub Actions invocation, no paid infrastructure or production writes authorized.

## Executed baseline evidence

| Check | Result |
| --- | --- |
| QA-SRC-01 Root HTML literal duplicate ID and local href/src existence checks | 22/22 files inspected, no issues detected by these static checks |
| QA-SRC-02 Migration filename uniqueness | 63 distinct timestamp prefixes; SQL execution NOT RUN |
| QA-SRC-03 Vercel configured rewrite destinations | 10/10 resolve to existing source paths; runtime routing not inferred |
| QA-SRC-04 API source inventory | 12 entry files, not proof of deployed function count |
| QA-SRC-05 Reproducible dependencies | No committed dependency lockfile found; Node >=22.2.0, TypeScript 5.8.3 |
| QA-HTTP-01 Existing preview health | HTTP 200, service hotel-os, status online |
| QA-HTTP-02 Existing preview page delivery | 19/19 HTTP 200 with HTML and expected page identities; not browser visual or functional acceptance |
| QA-FIN-01 Anonymous admin reconciliation | FAIL: HTTP 503 rather than expected 403; response did not contain records or tokens |
| QA-PAY-01 Paystack readiness | HTTP 200, checkoutAvailable:false; actual payment acceptance BLOCKED |

Hosted preview: https://hotel-pfir22cvx-eniolasanya37-1362.vercel.app
Deployment ID dpl_8dy3ua1pqe3Q9Fv5sJbp7uuLwTiJ, READY, source 624518f4a3f36e57d461d25952ca99fe97c0ea1e. Read-only checks on 8 December 2026. Health request iad1::iad1::dt42g-1796734999142-0d3438008a2e, finance request iad1::iad1::55jvv-1796735102376-82f0c2504a48 (13:05:02 UTC), Paystack readiness request iad1::iad1::z8k2b-1796735105076-d283e3e6e89b. No secrets requested, no transaction initialized, no guest or production data changed. Preview database isolation is unverified.

HTTP pages: home, rooms, room-details, book, dining, gallery, experiences, events, services, contact, offers, about, stay, receipts, food-receipt, support, admin, hotel-os-for-hotels, payment-callback.

## Correction

QA-FIN-01: handler checked private finance configuration before rejecting an anonymous or malformed bearer request. Reuse a single bearer-syntax helper before the configuration gate, retaining provider authentication and role enforcement for well-formed tokens. The existing configured-environment authentication tests remain intact. Added regression cases covering anonymous/malformed requests without configuration (403 and zero network calls), and a token-shaped request without configuration (503 and zero network calls). **Code changed, runtime retest NOT RUN.** No claim of passing finance regression or fixing deployed preview until exact candidate execution.

## Acceptance inventory

All checks require candidate SHA, exact environment, fixture/actor, expected and observed result, evidence reference, severity, cleanup and decision. NOT RUN is not PASS. Existing smoke evidence above is limited to its baseline.

| ID | Scope / actor / acceptance condition | Status |
| --- | --- | --- |
| QA-BUILD-01–05 | Exact candidate dependency install, build, typecheck, syntax, full regression and deployment function count | NOT RUN |
| QA-PUBLIC-01–12 | Visitor; all approved routes, original media, catalogs, dates, price, room details, offers, dining, reviews, inquiry and empty/error states | NOT RUN beyond baseline source and HTTP checks |
| QA-GUEST-01–16 | Anonymous and authorized guest; availability, selection, checkout, payment, receipt, booking recovery, My Stay, requests, dining and guest account/privacy | NOT RUN |
| QA-STAFF-01–14 | Authorized roles; arrival/departure, housekeeping, concierge, facilities, events, food, inventory, reconciliation and owner staff directory; deny wrong role/property | NOT RUN |
| QA-QR-01–12 | Guest/staff; genuine reservation association, purpose-specific fulfilment, invalid/foreign/replayed QR, no repeated effects, independent decode and physical camera | NOT RUN; physical device acceptance pending |
| QA-DB-01–12 | Isolated hosted database; fresh and upgrade migrations, constraints, RLS, cross-property access, concurrency, inventory, settlement, rollback, hold expiry, cleanup | BLOCKED until verified isolation; no SQL applied |
| B01 | Invalid/malformed input, limits, dates and identity | NOT RUN |
| B02 | Authoritative quote, amount, currency, room/food availability | NOT RUN |
| B03 | Idempotent booking/intent, concurrent requests, expiry | NOT RUN |
| B04 | Provider initialization, failed/pending responses and timeout | BLOCKED for live/provider acceptance |
| B05 | Callback and payment status, cancel/abandon/recovery | NOT RUN |
| B06 | Webhook signature and replay | NOT RUN |
| B07 | Verify payment reference, amount, currency and state before fulfillment | NOT RUN |
| B08 | Atomic booking/food settlement and unique ledger | NOT RUN |
| B09 | Receipt retrieval/redemption, duplicate and cross-property denial | NOT RUN |
| B10 | Refund, reconciliation, disputes, retries and recovery | NOT RUN |
| QA-SEC-01–12 | Actual auth/storage/service identity, tenant isolation, secrets, rate limits, authorization, privacy and adversarial boundaries | NOT RUN |
| QA-INTL-01–10 | Currency, timezone, per-property merchant configuration, disabled unsupported markets and checkout paths | NOT RUN |
| QA-A11Y-01–12 | 390/834/1440 widths, light/dark themes, keyboard, focus, labels, contrast, errors, readable layout and design comparison | NOT RUN |
| QA-REC-01–08 | Network/provider/database failure, upload, outbox, scheduler, retry, failure messaging and recovery | NOT RUN |
| QA-RELEASE-01–06 | Integrated SHA, reproducible build, cloud evidence, rollback, backup/restore, blocker closure and Agent 06 handoff | NO GO |

## Defect / dependency register

| ID | Severity / issue | Resolution / remaining evidence |
| --- | --- | --- |
| QA-D01 | High: anonymous finance endpoint exposes configuration failure status | Source correction and regression cases added; hosted candidate retest outstanding |
| QA-D02 | Critical release gate: payment readiness unavailable | Verify merchant/provider configuration and explicitly authorized real payment acceptance; do not charge from QA |
| QA-D03 | Critical release gate: no verified isolated hosted database or full execution runner | Confirm actual resource identity, isolation, permission and test cleanup before mutations |
| QA-D04 | High: divergent workstreams, missing final implementation SHAs | Resolve conflicts with responsible agents and test integrated tree; preserve ancestry and shared contracts |
| QA-D05 | Medium: missing committed lockfile | Coordinate deterministic dependency resolution with backend/build owner |
| QA-D06 | High release gate: browser/device, role, accessibility and design acceptance unexecuted | Real hosted browser execution, physical scanner and documented evidence required |

Agent 06 must not promote this checkpoint. No production deployment, live payment, database mutation or CI dispatch occurred during this checkpoint. The manifest records the audited base, not a fully verified final candidate.
