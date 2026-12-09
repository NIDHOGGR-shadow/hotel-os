# Hotel OS integrated source and payment database acceptance — 8 December 2026

**Release decision: NO GO.** Publish this source checkpoint for Agent 06, not production promotion. Base 1aa35bc89e8e9e5e9d83baf574d69848e0d2f02a, tree 44c592e43eeb8b67598f302900bc627414ae08cd. Pinned frontend c2be7f2cfaa567d7bed7e96448c44eac9c7969ba, backend 0ade9f6e3f874b8c270dd039bfc16f61d86b9cbf, payments c985a730442638ce509ed9086912eac738410075. International branch not present in observed refs. Workstreams continue to change; no claim that this freezes future changes.

## Independent actual hosted database execution

Existing isolated project hotel-os-clean-acceptance-20261207 (slexgiqzikirwkhnidoy). Preflight: 45 recorded migrations, zero properties, Auth users, storage objects and legacy notification jobs; canonical outbox and new folio tables absent. In one explicit PostgreSQL transaction with lock_timeout=5s and statement_timeout=45s, applied four exact integrated migration bodies and two pending migration bodies (only stripped outer transaction wrappers), then executed three exact fixture files in the following order. All assertions completed, followed by ROLLBACK. Returned QA-PAYMENT-COMBINED PASS.

| Exact source file | Git blob |
|---|---|
| 20261206143000_notification_outbox.sql | 822712b82074b4103e04ee731ae2ec9bb0482153 |
| 20261206144000_stripe_folio_integrity.sql | 8639a398c6365b51beb940f4be2f1b1379a1c738 |
| 20261207103000_room_payment_settlement_integrity.sql | 229e8aceb9070822d01173e5c6554b5a81f329db |
| 20261207142047_verified_room_receipt_outbox.sql | c6d3b4bfa7223fb8ff7b6451a8b2132c0cfb7665 |
| pending/legacy_notification_outbox_cutover.sql | 9f2e107d135c95b56c3142d1a13386596d1070f7 |
| pending/stripe_folio_service_payments.sql | 048354dd2859baac6be079ae7b1f58002186af37 |
| tests/sql/room-payment-settlement-integrity.sql | c7d94e070546c1fce9c844158afaf0a1a82617bc |
| tests/sql/verified-room-receipt-outbox.sql | 94c1760a5c4243f7cf72c463917e567d5ba82e33 |
| tests/sql/stripe-folio-service-payments.sql | 8450f4e2d7fc957adbe3a34e823da38741158e82 |

Verified room settlement financial integrity, canonical room receipt queue behavior after legacy cutover, folio authorization, immutable approved-service price, correct remaining due, property isolation, quote amount consent, active-attempt uniqueness, provider session binding, mismatched amount rejection, replay and late capture/manual review. These are SQL fixtures using synthetic provider evidence, not actual provider or concurrency acceptance. Post-rollback counts: properties=0, users=0, objects=0, legacy jobs=0, migration history=45; canonical outbox and folio candidate schema absent again. No actual provider charge, mail or production writes. The full 40-source combined retrieval attempt hit the connector per-call limit before execution; do not count it as a test pass.

## Source integration

All 12 changed payment paths against their previously integrated snapshot 143f6d002d083962024135fbcce225d039363308 were reviewed by three-way blob identity; zero collisions. Imported exact incoming application, env example, Node regression and handoff blobs. The latest webhook changes preserve previously initiated payment reconciliation when new admission is paused; runtime tests of that JavaScript are NOT RUN here. Folio SQL stays in supabase/pending, not the automatic chain; the exact folio SQL fixture is archived in docs/qa/sql rather than tests/sql until its prerequisite migration is registered. The new feature flags remain false in the example configuration; actual environment flags/credentials were not changed or verified. Do not enable this feature before approved migration registration, actual UI wiring and acceptance.

Imported the backend pending SQL bodies and related fixtures as staged source/handoff, not as active migrations. Existing canonical 63-migration sequence unchanged. Do not apply the legacy notification queue migration on fresh installation or duplicate the older cumulative food migration; use approved CLI-generated forward migration versions after all prerequisites and resolve legacy queue outstanding sends first. Provisioning and public rate-limit source/API hooks are still not integrated. Backend final handoff documents exactly which groups and migration ordering are required. No destructive migration or permission change performed.

Frontend evidence documents 841 tests executed on 27e94e3fb4dfdca654da08e5ea8f9f12e8235901, 839 passed, 2 skipped, build and typecheck passed. These are upstream frontend results only, not the combined source. Backend report documents 14 distinct fixture files in its combined rollback upgrade simulation and 2 in separate legacy runs; do not add these counts to ours as though all were independently executed on this tree. The browser matrix remains incomplete. No exact integrated Node regression or build was executed. Existing QA runner sessions were stopped; no new paid resource, CI dispatch, deployment or protection change initiated.

## Agent 06 release gates

- Register and test the stock, legacy notification cutover (upgrade path only) and folio SQL through approved migration workflow; reconcile provisioning and rate-limit dependencies without restoring old contracts. Full fresh and upgrade installation and concurrency not yet accepted.
- Exact integrated SHA Node test/build/typecheck; authorized hosted browser matrix and actual authenticated role workflows; real Storage byte acceptance; QR physical device.
- Actual merchant/payment/identity and notification credentials, valid sender/scheduler, payment scope, international currencies and corresponding UI; Paystack actual use deferred by Samuel.
- Backup and isolated restore/rollback evidence, final security audit. No production deployment or main merge. Source-only work is not full acceptance.

Manifest: docs/qa/INTEGRATED-RELEASE-MANIFEST-20261208.json. Latest observed workstream refs at publication preparation: release/backend-completion @ 0ade9f6e3f874b8c270dd039bfc16f61d86b9cbf; release/frontend-completion @ c2be7f2cfaa567d7bed7e96448c44eac9c7969ba; release/integrated-candidate @ 1aa35bc89e8e9e5e9d83baf574d69848e0d2f02a; release/payments-identity-completion @ c985a730442638ce509ed9086912eac738410075.
