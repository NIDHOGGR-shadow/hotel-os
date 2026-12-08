# QA source reconciliation and paid dining integration — 8 December 2026

Source tested: integration checkpoint 67d79f3f145863b064e72aaea670570fe07818b4, backend snapshot 4bb7828946761cd719c647e002448f58c49d2385. No production changes.

## Supplied file reconciliation

- Uploaded frontend combined v3 patch SHA-256: 6ae8783c0a1957444154664e43033dfec3a70faa363c5ffdbb48fcce6cfa23a7. Git blob identity: 1dcb572ed148027b5c4b7f1cc88d4da422d09668.
- All 37 patch preimage blob prefixes (including absent new files) match a8ea7fbe9914afdd4ec018401d31e8752625ad09, which is 11 commits behind the audited integration head and an ancestor.
- All 37 target paths exist at the candidate; 6 match the patch postimage prefixes, 31 differ. The consolidation commit af5a7899a3a3837975a6afe5ec3619249eb2d73b already has the same 6 exact postimages and 31 differing files, and 29/37 paths remain byte-identical to that consolidation. The other eight changed after consolidation. Therefore this is historical input, not an unapplied current patch. Do not apply the cumulative patch again. Full hunk-by-hunk semantic coverage and rendered design parity remain unverified.
- The supplied 3 December 2026 four-page Hotel OS Screen Review (SHA-256 4d02d0a2a86609765e5778066c37c50464eb9a8c6381888411758da2c4a5c427; 102199 bytes) is an earlier review of snapshot 0e9262d. Read and rendered all four pages. Its 33 frames and 37 test passes are historical, not current acceptance or the later 260-screen handoff. PDF itself is not present at the audited tree; do not claim its binary was archived. Preserve requirements: exact quote total and currency, request/approve date changes without losing original booking, paid-but-unconfirmed recovery, paid food to kitchen to inventory, departmental handoffs and roles, hotel-local dates/time zones, responsive/error/empty/keyboard states. The uploaded mentorship contact sheet is unrelated and excluded.
- All four original SVG design uploads match existing repository records, so no duplicate upload:
  - 7328 × 27916: docs/handoff/design/experiences-and-operations.svg; direct blob c0e1c71d1684285f9ba061da6e85e68562d24342.
  - 1440 × 852: docs/handoff/design/guest-feedback.svg; direct blob 1819078393a3b843a49c2a387e61376f27245e5d.
  - 4180 × 5833: packed design-board-4180.svg; original SHA-256 fd284477fe853897f4e1d721b27d8f594c0854ab14039d693565eb1904f9364b.
  - 7078 × 75172.3: packed design-board-7078.svg; original SHA-256 b61df6f1e154a7541e8c4b95dd6eeffe5a93456196289d8a659b1bc3371e114a.
  Both packed originals match the byte counts, SHA-256 and original Git blob identities in docs/handoff/design/packed/manifest.json. The archived manifest and part records are present; original reconstruction was not rerun in this checkpoint. Asset identity is not visual parity or complete staff-board acceptance.

## Defect QA-FOOD-01 — reproduced on actual hosted PostgreSQL

Current server/api-core.ts calls hotel_update_food_preparation(uuid,text,text,text,integer) with note and optimistic version. Candidate migration 20261206153000_food_service_workflow.sql introduces that contract, assignment, exception handling and handoff guards; revokes legacy three-argument RPC.

Backend-only 20261207153000_online_food_inventory_settlement.sql snapshots recipe at purchase, deducts tracked stock once and adds explicit legacy review, but implements and grants the old three-argument function. In a raw union the later backend migration would regrant legacy access, bypassing assignment/version/exception contract; the five-argument ready transition still omits stock deduction.

Reproduced independently on the already-existing clean acceptance project slexgiqzikirwkhnidoy (PostgreSQL 17.12; 45 recorded migrations including backend inventory migration, zero properties/users/storage objects preflight). In an explicit rollback transaction, loaded exact candidate food workflow migration. Synthetic three-serving paid order used 0.200 kg rice per serving and initial 10 kg stock. Observed: ready, inventory pending, balance 10.000, zero online-food-sale movements. Expected: deducted, balance 9.400, exactly one -0.600 movement. FAIL. All database mutations rolled back and postcounts remained zero; migration history remained 45. No actual provider charge.

## QA-FOOD-02 — correction tested

The proposed forward repair SQL is docs/qa/sql/online-food-inventory-versioned-repair.sql. It keeps the exact versioned transition validation, property/actor/assignment checks, exception/resume and payment/handoff guard, adds existing backend stock snapshot logic at the ready transition, and revokes the old RPC again. Stock movements and state/audit commit together. No silent historical order rewrite or provider change.

Verified with docs/qa/sql/online-food-inventory-versioned-fixture.sql on the same isolated hosted database in one transaction: apply exact closure workflow, reproduce the subsequent backend legacy grant explicitly, apply proposed repair, execute fixture, ROLLBACK. Actual result: QA-FOOD-02 PASS. Assertions: legacy/anonymous grant denial, assignment, invalid transition, exception/resume, original recipe despite later recipe edit, stale/replayed ready rejection, one 0.600 kg deduction and 9.400 kg remaining, exactly one inventory audit, insufficient second ingredient rolls back all partial stock movements and leaves order preparing/pending, cleanup. Postcounts: properties=0, users=0, objects=0, recorded migrations=45.

The test is a targeted hosted upgrade simulation and sequential replay check, not full migration-chain or concurrency acceptance. Database already has original backend inventory migration. It does not execute live payment, browser, actual concurrent calls or full-chain replay.

## Integration disposition

- Repair is independently tested SQL, published as a proposal outside the active migration directory. The migration generator CLI is unavailable in this environment (supabase executable absent; offline npm package not cached). Do not rewrite historical migration IDs, add the old backend migration alone, or register the repair without the approved new forward migration process.
- Agent 02 must register this exact correction as a forward migration after integrating the original backend inventory migration and review the manager legacy-inventory-review API/UI, stock availability errors and all affected tests; coordinate with Agents 01/03/04. Existing already-ready legacy inventory rows require an explicit reconciliation policy rather than retroactive blind deduction. Run exact combined fresh/upgrade chains, role and concurrency checks before accepting.
- The SQL fixture is outside tests/sql because the current integration branch deliberately does not yet contain the required inventory migration. Once both migrations and repair are integrated, wire the fixture into the actual regression runner.
- No change to current 63-migration chain, no production or CI dispatch, no automatic deployment enablement. NO GO remains.

Release branch refs observed before publishing: release/backend-completion @ 10b5d312072bb6bdc9d1a1197b927cbf88dd3862; release/frontend-completion @ 601117d347e1bf7c2b989e04d47cf2c6d4b013f2; release/integrated-candidate @ 67d79f3f145863b064e72aaea670570fe07818b4; release/payments-identity-completion @ b600b87820422fe79b8b58e9b60a2f7300292cd2.
