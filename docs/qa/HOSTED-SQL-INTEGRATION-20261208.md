# Independent hosted QA and integration increment — 2026-12-08

Candidate inspected and tested: ab9541093370a5a1a07ae688500543030ed99dc1, tree f0e24f1255c47fb89e441d29c09802e482020549. Hosted SQL testing used the existing separately named `hotel-os-clean-acceptance-20261207` (project ref slexgiqzikirwkhnidoy), ACTIVE_HEALTHY, managed PostgreSQL 17.12. Production Hotel is a separate project and was not accessed for SQL. The disposable 20261205 project is INACTIVE. Read-only preflight returned 45 migration records and zero properties, auth users and storage objects. This environment has four backend-only migrations and lacks portions of the candidate chain. It is suitable for the following targeted rollback upgrade simulations, **not** final fresh/upgrade acceptance.

## Independently executed fixtures

Each execution loaded the exact GitHub SQL sources listed below, used one explicit BEGIN with lock_timeout=5s and statement_timeout=45s, removed only each migration's outer BEGIN/COMMIT wrappers, ran the unmodified fixture SQL and ROLLBACK, then selected post-run counts. No persistent migrations or fixture data were created. No real Auth session, storage object bytes, payment provider transaction, notification or actual browser flow was used. The SQL assertions use synthetic role/JWT fixtures.

| QA ID | Source paths | Result | Assertions |
| --- | --- | --- | --- |
| QA-CAT-01 | 20261207101000_catalog_media_authorization.sql + tests/sql/catalog-media-authorization.sql, both at ab9541093370a5a1a07ae688500543030ed99dc1 | PASS: exact candidate catalog authorization fixture passed; transaction rolled back | Function grants; owner/manager upload metadata and attachment; invalid paths, missing object, foreign reference, null kind, front desk, inactive staff and anon denial; audit and persisted metadata checks; cleanup |
| QA-OPS-01 | 20261206140000_daily_close.sql; 20261206142000_staff_shift_handoffs.sql; 20261206145000_guest_folio_statements.sql; 20261206150000_reconciliation_reviews.sql, all at ab9541093370a5a1a07ae688500543030ed99dc1; tests/sql/backend-operations-reconciliation.sql from 4bb7828946761cd719c647e002448f58c49d2385 | PASS: exact candidate operations fixture passed; transaction rolled back | Scoped grants; shift creation, replay, cross-team/property denial, distinct acknowledgement; stale/current day/foreign daily close denial and immutable close; minimal service folio projection; finance review role and reference scope; exactly-once audit and cleanup |
| QA-REV-01 | 20261207093000_verified_guest_reviews.sql + tests/sql/verified-guest-reviews.sql at ab9541093370a5a1a07ae688500543030ed99dc1 | PASS: combined QA-REV-01 and QA-STAFF-01 returned success; transaction rolled back | Completed stay and consent, invalid/cross-property submission, idempotency, moderation, publication projection, withdrawal and audit minimization |
| QA-STAFF-01 | 20261207130619_staff_invitation_integrity_and_private_rls.sql + tests/sql/staff-invitation-integrity.sql at ab9541093370a5a1a07ae688500543030ed99dc1 | PASS: same combined execution, distinct fixture | Private RLS, denied legacy grants, initial owner claim, invitation creation/withdrawal/replay, role and property isolation, optimistic update denial and cleanup |

Three execution batches, four distinct fixture files; do not double count the combined execution or individual assertions. After **each** batch: properties=0, auth_users=0, storage_objects=0, migration history=45. Full chain, concurrency, API wiring, real storage byte handling, identity and provider acceptance remain NOT RUN.

## Integration decisions and verified workstream import

The four operations migrations were already present byte-for-byte in the selected candidate and backend checkpoint. Candidate/backend Git blob identities:

- daily_close: 52dc201ab7fcbcf00cf3270f4019d1741e3ae2cf
- staff_shift_handoffs: b25fe3a3243e952d7e5e9c757820606c5d9c05de
- guest_folio_statements: 7364e8eef4b138492d22bee212a6d935abb83e55
- reconciliation_reviews: dabe42962f979be9a247ce785b409f2284e5b2aa

Import only the independently executed, previously absent operations SQL regression fixture, exact blob d59b92342a196e16f60d83a184b568a2a77bdac2 from backend commit 4bb7828946761cd719c647e002448f58c49d2385. No duplicate migration, no source schema change. Results are attributable to the unchanged migration blobs and imported fixture; not a claim of full regression on the new commit. The finance HTTP fix in the previous commit is still NOT RUN at runtime.

## Workstream reconciliation

| Workstream snapshot | Ancestry compared with 624518f4a3f36e57d461d25952ca99fe97c0ea1e | Decision |
| --- | --- | --- |
| Frontend 601117d347e1bf7c2b989e04d47cf2c6d4b013f2 | 2 ahead, 0 behind, 20 changed paths; same 63 migration blobs | Handoff explicitly partially implemented, runtime/browser NOT RUN. Preserve published source; do not approve or merge unverified UI changes. |
| Backend 4bb7828946761cd719c647e002448f58c49d2385 | 33 ahead, 13 behind; common base 879b290ac4df5d05c77dbd30a7ea0e0297b5c49e | Verified SQL fixture imported. Other work requires dependency/contract reconciliation. |
| Payments/identity e4923260c055f7b5386e7cafc319e88d82739e5a | 4 ahead, 7 behind; common base 93fedcfa9df881fde34b768a1330c715daccaf73; same 63 migration blobs | Payment status, receipt, identity, tests and env changes need independent runtime acceptance and shared adapter review. Do not reimport duplicated protocol documentation. |
| International | Not present during above tree comparison | No final implementation to accept. |

Latest release refs at publication (not necessarily tested): release/backend-completion @ 4bb7828946761cd719c647e002448f58c49d2385; release/frontend-completion @ 601117d347e1bf7c2b989e04d47cf2c6d4b013f2; release/integrated-candidate @ ab9541093370a5a1a07ae688500543030ed99dc1; release/payments-identity-completion @ 7785d42fd19d4df3575092b81a38b22f9e5f010d.

Exact backend migration comparison: 52 incoming, 63 candidate; 48 identical shared paths, zero same-name divergent blobs, 4 backend-only and 15 candidate-only. Raw union=67; **not an approved migration sequence**. Frontend and payment snapshots have 63 identical migration blobs each.

Backend-only migration paths requiring coordinated integration:
- 20261207153000_online_food_inventory_settlement.sql
- 20261207175740_restrict_self_service_owner_creation.sql
- 20261207180000_reservation_email_outbox.sql
- 20261207183748_public_room_rate_limits.sql

The notification outbox variants, provider settlement/receipt verification, property provisioning, rate limits, API dispatcher, payment tests, env and Vercel configuration must be reconciled as dependencies with Agents 02/03/04. Do not blindly union SQL or overwrite prior closure functionality.

**Release gate: NO GO.** Targeted hosted SQL evidence is now available. Full exact integrated migration chain, build, Node regression (including finance fix), hosted browser and actual providers/identity, international currency, accessibility and physical QR remain unresolved. Existing preview is tied to earlier baseline. No GitHub Actions, production deployment or live payment was initiated.
