# Integrated source regression and finance recovery

Base b3961f5e682bbf2c6e064c213975d13dea59ab03; frontend handoff 4daeacd4309f2b270d14edc14ca2fa40ab99f0e5; payments recovery 898b2e77fb294a7217bb31d28caf56cf7d48c169. Imported exact changed payment modules and maintained property-provisioning and existing reconciliation services. Added independent regression covering finance authorization, role revocation, cross-property refusal, captured evidence, compare-and-set race, ledger conflict, and retry. Controlled provider/REST fixtures only, not actual live payment acceptance. No change to checkout or provider flags. The new workflow is adapted from the existing authorized free standard Linux regression: public-repository-only, read-only contents, exact checkout SHA, locked npm ci, no production smoke, no Docker, no deploy, no secrets, ten-minute ceiling, triggers only on this integrated workflow file change. Actual results pending run completion; no release approval inferred. Fresh managed Supabase, authentic HTTP sessions and concurrency, physical scanning, provider credentials, operational recovery and international workstream remain separate gates.

# Final automated integrated regression — 9 December 2026

Tested application source: 85a8f8db9b6ee341710bf5faa26e8acf730efbab
Tree: 38ba6ff5865fbd82bb68bf04d453ea2bf57776d5
Hosted run: https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/48211706468
Job: 147989301738. Actual completed result: success.

- Exact locked npm ci: PASS.
- Node 22.16.0 regression (tests/*.test.mjs except explicitly excluded tests/live-production-smoke.test.mjs): 901/901 passed, 0 failures, 0 skips, 0 cancelled.
- npm run typecheck and npm run build: PASS.
- Independent QR image verification: 130/130 passed.
- All 15 pinned hosted SQL suite compilations: PASS. Compilation is not database execution.
- Finance recovery, latest folio quota and existing authorization/settlement regression passed with controlled dependencies. No actual provider charge, refund, identity issuance or authenticated user journey implied.
- Standard ubuntu-24.04 runner, confirmed repository public, no larger runner, no Docker, no storage artifacts, no production smoke, no deployment. GitHub reports pinned checkout/setup actions' Node 20 runtime is deprecated and being forced to Node 24; non-failing warning, track supported action upgrades separately.

## Managed database quota check

Existing isolated managed PostgreSQL 17.12, historical 45-entry baseline. Earlier exact integrated function body and provisioning/quota fixture passed guarded rollback. Additional boundary probe seeded nine requests for one synthetic property, attempted two calls via independent connector requests, observed backend PIDs 161356 and 161358. Session A 02:18:57.042739–02:19:00.050670 UTC allowed; B 02:19:03.615247–02:19:03.619823 UTC limited. Final hits exactly ten. No interval overlap; connector serialized requests. This is PASS for sequential boundary and cleanup, NOT proof of concurrent contention. First attempt was abandoned before competing calls because result parser matched the explanatory marker; scoped cleanup verified zero rows, then corrected parser and retried once. Final synthetic property and quota rows removed; properties/users zero; migration records unchanged at 45. No production changes or real guest data.

## Release decision

The final automated source gate is closed on this exact SHA. The attached acceptance inventory distinguishes actual execution from compiled SQL, prior managed rollback and upstream static browser evidence. Fresh managed database installation, true independent concurrent booking/payment/QR sessions, exact installed-schema authenticated guest/staff/owner HTTP and Storage journeys, full backup restoration, and physical-device scanning remain open. The user has deferred live payment and physical camera; optional international Stripe, signed identity and folio features must remain disabled until configuration, UI wiring and acceptance. Resend sender/live delivery not certified. The international implementation branch remains absent. No main merge or deployment. Commercial outreach may proceed under frontend handoff's property-specific qualification; this is NOT approval to accept unverified property bookings or activate unsupported features.

This evidence-only commit does not change tested application code, lockfile, workflow or migration source. Agent 06 should use the immutable tested SHA and accompanying evidence rather than treat the documentation commit as a separate runtime test result.

## Superseding final checkpoint

The latest exact application source is e743f7fe644b582caeb8d6b6fdd59e4cf2185167, with 910/910 tests, 130 QR cases, 16 compiled SQL suites, passing build/typecheck, 73 fresh native migrations, 21 native SQL fixtures, 65 real native database session tests and native restore. All 21 installed managed SQL fixtures passed after the guarded final repair. See [final release gate checkpoint](FINAL-RELEASE-GATES-20261209.md) for evidence and remaining production acceptance requirements.
