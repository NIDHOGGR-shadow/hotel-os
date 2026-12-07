# Hotel OS — Q1 Release Readiness

**Release decision: NO GO — Q1 not certified.**

Evidence review: 7 December 2026. Scope: Hotel OS Q1 public website, guest booking and stay flows, owner/staff management, backend/database/media, shared Worthkind identity, security, accessibility, cloud verification and deployment. No Q2 authorization. This is a release control record, not an implementation or deployment.

## 1. Evidence standard

**Implemented** = code visible in a supplied patch or recovered source. **Tested** = an actual execution is documented with environment and scope. **PASS** = that exact check succeeded on its identified revision; not a feature-wide or production certification. **Deployed** = the identified commit/tree is demonstrably served in a named environment. **Reported** = previous conversation result without sufficient raw artifacts or source identity to independently bind it. **Blocked / NOT RUN / unverified** = an explicit unmet dependency, no execution, or insufficient proof. No status is promoted merely because an adjacent layer passed. Approval requires a single immutable candidate, complete protocol evidence, and explicit sign-off.

## 2. Source provenance and patch reconciliation

| Source | Verified or reported identity | Consequence |
|---|---|---|
| Hotel-OS-Q1-closure-cumulative.patch and Hotel-OS-Q1-closure-cumulative(1).patch | Independently compared bytes: identical; both 1,118,442 bytes; SHA-256 `787e7606be10bd279e47f6b9bd75ddea6a16735e97e2bfb277aa040bfd477110`; 83 files, 2,665 additions, 284 removals | Keep one canonical copy; never apply both. |
| Hotel-OS-Q1-increment-09.patch | 33,473 bytes; SHA-256 `e35c443ba1e5c048235a6af22f83048317e84b3b0e85f1c36c8f9facafd3c062`; 10 files, 88 additions, 29 removals | Earlier delta for authoritative local dates/currency and UI/backend error guards. All 10 paths overlap the cumulative patch; do not stack it on the closure candidate. |
| Catalog media correction [S3, S4] | Previous `6802b59eb12da4e5683bb509376f09ae0bd1e3c6` / tree `2a04f34347c33f509198498e901695daeb7bc36f`; corrected `bf08b387e214ea4a717dc54d5fb0fe4b29fd5dfc` / tree `7bdfd902d61bf141e67ecaa59255ad2536e93f0f` | Earlier tested tree, not final closure tree. |
| Consolidated closure [S1] | Base `97972ac419d212b8ca2e60fa275456eaa7d214d4`; recovered frontend tree `1ebf639b9cfbde42c289f66947209f974f8c0aa5`; candidate `018c5a0dc2b0399c7d45ff5fa5c57fd007cb724d` / tree `c3b952acba7eb49bb8c2c87cded3fb893826c904` | Proposed baseline, not certified. Reconciles newer frontend with reviews, durable leads, media correction and increment 09. |
| Later Q1 discussion [S6] | 807 tests/60 migrations reported; subsequently backend-only 61 migrations reported without full source identity | Possible successor candidates; cannot assign them to closure tree or add counts. |

**Critical source blocker.** GitHub repository `NIDHOGGR-shadow/hotel-os` exists, but direct commit lookups for both the consolidated SHA and documented v4.10 base returned HTTP 422 (no commit found). The source report says the full closure bundle and a separate frontend-based incremental closure patch reproduce the final tree; neither artifact was supplied here. The two uploaded cumulative filenames are duplicates, not the separate incremental closure patch described in S1. The catalog correction's incremental patch/bundle hashes are documented in S4 but those files were not supplied. This review independently checked patch bytes, paths, and statistics; it did not reconstruct the full tree, apply the patch, or execute the application.

**Resolve migration conflict safely.** Increment 09 modifies `20261207092000_property_booking_dates.sql`. The closure evidence says the earlier date migration was already installed and lacked the availability currency guard; the consolidated patch preserves that historical migration and adds `20261207102000_availability_currency_guard.sql` forward-only. Do not replace an installed migration, reapply increment 09 blindly, or revert the forward guard. Check migration history and exact hashes against the database before migration. Confirm closure code matches the desired currency/date behavior, not identical intermediate file contents.

## 3. Reconciled implementation and acceptance matrix

| Capability | Implementation | Execution evidence | Release status |
|---|---|---|---|
| Public website and catalog (home, rooms, dining, gallery, services, events, experiences, contact, offers) | Cumulative patch changes public HTML, site shell, public catalog/photo/menu/profile UI; removes stock imagery on changed routes; retains true empty states and booking CTA | Static syntax, whitespace, selected ID/script checks in S1; earlier browser reports S6 | Final browser/content/route validation open |
| Owner property branding and publication | Profile UI/API, validated public projection, versioned publish/unpublish, feature-scoped listed services | S1 targeted role simulation, stale edits, cross-property and role denial; protected HTTP catalog GET published synthetic profile then null after unpublish; cleanup | Actual authenticated owner browser flow open; not live customer publication |
| Catalog media | Room/menu path scoping and qualified storage name, guarded UUID casts, corrected filename regex, active owner/manager membership lock, restricted authenticated RPC | S4 reproduced 22P02 and 22023; exact targeted managed PostgreSQL RLS/attachment fixture PASS; S1 retested metadata policies after installation | Actual byte upload, retrieve/render, and publication unverified; not proof of Storage service |
| Booking and availability | Property timezone and currency validated server-side; property-local today; NGN-only quote/hold/availability, 30-night cap and invalid dates; stale quote/provider readiness guard | S1 property-local date, hold, currency SQL PASS; protected HTTP availability on existing preview; later booking checks reported S6 | Exact final browser booking, race/hold expiry and provider payment recovery open |
| Payments, receipts, settlement | Existing Paystack/Stripe initiation, settlement protections, legacy receipt guard, receipt/guest checkout changes | S1 receipt guard targeted SQL PASS; readiness for both providers false. Later backend report: auth/storage/settlement and concurrency checks passed on separate unbound candidate | Actual Paystack/Stripe sandbox transaction, webhook, duplicate/refund/callback receipt evidence missing; non-NGN unsupported |
| My Stay, staff workflows and management | Guest stay, reservation directory, manage UI, scoped roles and previously implemented requests/arrival/departure/folios | Static source checks, historical frontend matrix and prior reports only for full interactive flow | Exact hosted authenticated guest/staff role and state-transition acceptance open |
| Verified-stay reviews | Review listing, guest consent/submission/withdrawal and staff moderation retained in merged code; verified completed stay only | S1 targeted real DB fixture PASS for eligibility, consent, moderation and withdrawal | Actual signed-in guest submission, publish/moderate/withdraw and public read browser acceptance open |
| Owner enquiries | B2B page, lead API, durable idempotency/recovery and duplicate/conflict guard | S1 DB fixture PASS; preview owner enquiry readiness false, Turnstile site key null | Configured Turnstile and actual submission, retries/recovery, invalid token and duplicate tests blocked |
| Worthkind identity | Existing auth is not evidence of shared identity integration; closure file list contains no dedicated new signing integration proof | S3 explicitly defers Worthkind signing credentials; later backend conversation reports auth success but not signed shared identity E2E | Blocked pending authorized signing/service credentials, contract and end-to-end acceptance |
| Accessibility and responsive UI | Shared shell, booking and page CSS/JS changed; historical frontend matrix covers keyboard, focus, contrast, reduced motion, zoom, widths | Earlier frontend report 72/72 responsive and 18/18 accessibility; no exact final protected browser evidence | Recheck final tree, including user-requested spacing, responsiveness, fading and removal of developer-facing copy |
| Deployment | Existing isolated preview reported READY; protected HTTP catalog/availability checks passed | S1 says complete merged source not transferred into new deployment; no direct protected browser. S6 later reports READY for an integrated candidate but lacks SHA-bound deploy receipt in these files | Exact candidate deployment and production release unverified |

## 4. Test results and scope boundaries

| Evidence/revision | Regression/build | Database | Browser/deploy |
|---|---|---|---|
| Earlier frontend discussion (S6; exact SHA not established) | 789/789 regression; typecheck/build PASS | Separate backend scope | 72/72 responsive, 4/4 booking, 12/12 hosted, 12/12 original photos, 18/18 accessibility; isolated READY reported; direct protected interaction unverified |
| Catalog precursor `6802b59…` (S4) | 797 tests reported on precursor | 58/58 migrations; 5 SQL suites | Not transferable to corrected revision |
| Corrected `bf08b38…` (S3, S4) | 797 PASS, 0 FAIL, 2 production-only skipped (799 total); typecheck/build exit 0 | Native PostgreSQL 16.16: 59/59 migrations; 6/6 SQL suites. Managed RLS fixture PASS; CI shim is not actual managed Auth/Storage | Auth HTTPS 401 proves reachability only; security blocked authenticated execution; zero uploaded objects; runner stopped (410), no browser results |
| Closure `018c5a0…` (S1) | Static source checks and reported patch reproduction PASS; full application execution NOT RUN in this evidence | Seven installed migrations and targeted SQL fixtures PASS; full fresh-chain and concurrency acceptance not established by S1 | Existing preview READY/HTTP catalog and availability PASS, not proof of exact merged deployment |
| Later integrated Q1 report (S6, 10:32–10:54 UTC) | 807/807 reported, typecheck/build PASS; 121/121 source integrity and 10/10 hosted HTTP checks later reported | 60/60 migrations, 6/6 SQL suites; invalid booking, safety, publication/review/enquiry cleanup reported | Initially not deployed, later isolated READY; interactive acceptance remained pending; no raw SHA-bound logs supplied |
| Later backend-only report (S6, 12:35 UTC and 14:22 UTC) | 75/75 source integrity reported; final cloud regression still requires evidence | 61/61 migrations, 7/7 SQL suites, 64/64 concurrency reported; auth/storage/settlement/receipt/security verification reported; historical synthetic discrepancy and four advisories remain | Paystack/Stripe and later Resend provider acceptance not proven; no frontend or production changes reported |

**Seven targeted migration results (S1):** PASS `20261207090000_legacy_receipt_guards`, `20261207091000_public_property_profile`, `20261207092000_property_booking_dates`, `20261207093000_verified_guest_reviews`, `20261207100000_owner_lead_recovery`, `20261207101000_catalog_media_authorization`, `20261207102000_availability_currency_guard`. These are installed isolated QA fixture results, not a fresh full chain on a later 61-migration tree. S3 supersedes S4's earlier statement that the 59-migration replay was not run, for `bf08b38` only. S3 also reports cleanup of synthetic identities, records, temporary policies and objects. Do not sum the different test totals.

## 5. Final approval checklist — keep unchecked until exact-candidate evidence exists

### P0 — release candidate identity and integration

- [ ] Recover the full integrated closure bundle and any later backend/frontend successors; retain originals and record SHA-256. Verify source ancestry and reproduce `c3b952acba7eb49bb8c2c87cded3fb893826c904` from its exact base or bundle; if a later candidate is chosen, record why and its new tree/commit. Run `git bundle verify`, `git apply --check` against the correct base (if using patch), `git diff --check`, `git rev-parse HEAD` and `git rev-parse HEAD^{tree}`. Do not apply duplicate/increment 09 over the consolidated patch.

- [ ] Reconcile all subsequent frontend changes and backend settlement fixes, 60 versus 61 migration versions, conflicting historical reports and outstanding advisories. Review actual diffs, preserve working features, confirm no missing binary/photo assets, lockfile or environment contract. Record a single chosen release candidate with change list and exact build manifest.

- [ ] Use the existing isolated QA environment with authorized access; deploy the exact candidate, record source SHA/tree, deployment ID, alias/URL, build timestamp and environment. Check protected preview access, not just READY. No production promotion, real payments, additional paid resources or manual workflow dispatch without authorization.

### P0 — backend, security and cloud regression

- [ ] Run `npm ci` (or documented lockfile-compatible install), `npm test`, `npm run typecheck`, `npm run build` and the full repository engineering protocol in cloud against the pinned release candidate; record commands, logs, exit codes, test totals, skips and reasons. Run actual fresh PostgreSQL migration replay, upgrade from prior schema, all SQL fixtures and concurrency/duplicate/race tests; reconcile 59/60/61 totals with migration manifest rather than assuming one is final.

- [ ] Verify real managed Supabase Auth, RLS, Storage and role/property isolation; deny anonymous/cross-property/inactive users, protect receipts and sensitive guest data, audit state changes, review advisory severity, fixture cleanup, and dependency/security scans. Confirm schema contracts and grants after all migrations, including forward-only currency guard.

- [ ] Verify the existing backend settlement fixes on the chosen integrated tree: provider charge authenticity, amounts/currency, duplicate events, competing settlement, webhook replay, expired holds, refund/chargeback boundaries, atomic folio/ledger/reservation updates and no duplicate receipts. Record positive and negative results. Review notification delivery/retry including Resend if retained in Q1.

### P0 — real catalog media and publication

- [ ] In an authenticated browser as authorized owner/manager, upload genuine synthetic QA image bytes for a room and menu item to correctly scoped paths; record Storage upload response, byte size/hash or equivalent byte verification, MIME/extension, object retrieval, rendered image, attachment metadata and audit event. Confirm foreign/malformed path, wrong kind, anonymous/inactive/front desk write denial and missing object rejection.

- [ ] Create/edit a draft property profile and real property media, publish, verify actual public identity, logo/hero, room/menu/gallery content and service flags; stale edits and unauthorized publishing fail; unpublish and verify no draft/private data leaks, stale caches or public references remain. Validate missing images, retry/error and duplicate handling. Clean up fixtures safely; do not claim SQL-only metadata acceptance as byte transfer.

- [ ] Complete verified-stay review journey with actual guest authentication, completed-stay eligibility, consent, one-review policy, staff moderation/publication, public display, withdrawal and privacy/role denial. No fabricated ratings or real customer submissions.

### P0 — booking, shared identity and external integrations

- [ ] Test public availability, room detail, date/capacity/price/quote selection, stale responses, property-local midnight and invalid/missing timezone, unsupported currency (fail closed), concurrency and expired holds, booking recovery, provider readiness, no/one/two payment options and receipt status. Verify persisted reservation/folio/ledger and staff visibility. NGN only; non-NGN must be explicitly unavailable, not relabeled or presented as supported.

- [ ] Samuel supplies/authorizes isolated Paystack and Stripe sandbox configuration via approved secret store. Verify successful and declined transactions, real signed webhooks, server-side provider verification, amount/currency mismatch, duplicate/replay, cancellation, refunds where supported, timeout/recovery and correct final receipt. No live charge. Keep provider disabled until passing. If a provider is explicitly removed from launch scope, record scope decision and verify it is disabled and absent from UI; no silent waiver.

- [ ] Samuel authorizes Worthkind identity service ID/API and signing credentials in approved secret storage. Confirm the actual Hotel OS integration contract, token signing/verification, issuer/audience, expiry, key rotation/revocation, invalid/tampered/expired tokens, tenant/property and role mapping, least privilege, session/recovery/logout, and actual authenticated cross-service request. Demonstrate end-to-end isolation and no credential disclosure. Do not confuse standard Supabase authentication with shared identity acceptance.

- [ ] Configure authorized Turnstile test/site keys for the isolated owner enquiry flow; exercise valid/expired/invalid challenge, persisted submission, retry after network failure, idempotent duplicate, payload conflict, spam/rate limit, recovery and owner access; verify actual readiness and persistence. Do not mark DB constraints as full submission acceptance.

### P0 — interactive frontend and accessibility

- [ ] Execute actual protected browser journeys on mobile, tablet and desktop (including 390/834/1440 widths and intermediate sizes): home/discovery, rooms, gallery, dining, booking, payment states, My Stay/guest access, guest requests, arrival/departure, staff management, owner publication, reviews and enquiry; cover authorized roles, denied roles, loading/empty/error/success/recovery, navigation/back and stale data. Verify property-scoped details, real image renders and no broken links or console errors.

- [ ] Retest keyboard-only navigation, focus visibility and order/trap/return, screen-reader labels and announcements, semantic headings/forms/errors, contrast, zoom/reflow, touch targets, reduced-motion support and light/dark modes. Capture automated accessibility results and manual checks on exact candidate; reconcile earlier 18/18 with final findings. Review screenshots and responsive layout for spacing/hierarchy, sensible fades that honor reduced motion, no overflow, and no development instructions, debug labels, placeholder images or internal copy exposed to guests.

- [ ] Verify guest/staff role lifecycle and dependencies: reservation consent/change/cancellation, check-in and departure, room assignment and housekeeping handoff, dining/order/receipt scanning, service/transport requests, folio checkout, finance reconciliation and reporting. Preserve existing contract limits. Dedicated security/duty management and specialist spa/recreation workflows were blocked in the historical frontend matrix; confirm whether actually in approved Q1 scope. If required, implement actual contracts and test; otherwise record explicit deferral. Do not infer feature completeness from old UI matrix.

### P0 — release operations and final approval

- [ ] Produce a consolidated evidence index: immutable SHA/tree; patch and artifact hashes; QA deployment link; test commands/log IDs; migration inventory and SQL/concurrency results; browser screenshots/traces; provider sandbox receipts/webhook logs with secrets redacted; accessibility report; security/advisory disposition; fixture cleanup; known limitations. Confirm no required tests failed, skipped or unrun and no unresolved blocker. Production-only checks remain outstanding until an authorized production release verification plan is executed.

- [ ] Prepare approved rollout/rollback, migration backup and restore rehearsal, environment configuration check, monitoring/alerts and post-release smoke tests. Obtain explicit engineering, QA/security, product and Samuel release approval; record date and scope. Do not promote production or start Q2 until required gates pass. Production approval is separate from isolated preview acceptance.

## 6. Release decision criteria

**NO GO (current):** any required acceptance missing; source mismatch; unresolved critical/high severity defect, unauthorized or cross-property access, lost/duplicated money or reservation, missing actual provider/identity/media/Turnstile evidence, inaccessible required flow, or deployment not matched to chosen tree. A reported PASS without a candidate binding is not a pass for final release.

**GO for isolated Q1 acceptance:** one reconciled, recoverable commit/tree; every required engineering protocol check executed and passed on that candidate; real authenticated media/publication/reviews and booking/enquiry/identity/provider sandbox acceptance; responsive and accessibility checks passed; exact isolated preview deployment and browser evidence; zero unresolved release-blocking defects and documented disposition of all findings. Unsupported or explicitly excluded scope must be disabled and approved, not represented as complete.

**GO for production:** isolated GO plus authorized production configuration and deployment, approved backup/rollback and monitoring, production-specific smoke checks, and Samuel's explicit release approval. No actual production approval is given here. Keep Q2 closed until applicable Q1 approval is recorded.

## 7. Evidence register and review limits

**S1:** `Hotel-OS-Q1-closure-evidence.md` (7 Dec 2026), SHA-256 `38c13f4dd5f39157e0e49817a3d58b2138709cb8ae310cf75089ea1c334b76e8` — exact closure identity, seven migrations, QA boundaries, open gates.

**S2:** `Hotel-OS-Q1-closure-cumulative.patch` and `Hotel-OS-Q1-closure-cumulative(1).patch` — identical hashes in §2; source inspection, not execution; embedded `docs/FRONTEND_COMPLETION_MATRIX.md` is an older checkpoint, not a final certificate.

**S3:** `Hotel-OS-Q1-catalog-final-verification.md`, SHA-256 `6feeee3e152d9da20aa8f9bf71a83531b1c65b3bcb499051c82a53511f9dfac5` — exact corrected candidate regression and blocked managed Auth/Storage/browser acceptance.

**S4:** `Hotel-OS-Q1-catalog-media-evidence.md`, SHA-256 `d2d85606cd02fa6c0e7cff298701cde78443e95fb94df6a17f2ae1bb160b733f` — defect reproduction, authorization correction and managed PostgreSQL tests; later S3 updated regression state.

**S5:** `Hotel-OS-Q1-increment-09.patch`, hash in §2 — earlier booking/date/currency delta, superseded in overlapping closure paths.

**S6:** Recent Q1 Integration Verification discussion, 7 Dec 2026, including earlier frontend reports and subsequent integrated/backend-only reports; conversation summaries only. Counts are reported, not independently rerun here. User requires full quarterly test protocol and no falsely marked completion; requested more responsive spacing, fading and removal of development-facing copy.

**Independent review performed:** materialized all six supplied files; computed hashes, compared duplicate bytes, inspected changed paths, relevant diffs and evidence documents; checked repository and two named commit SHAs. No code changes, patch application, fresh application or database test execution, deployment, production mutation or credential handling performed by this review. GitHub report should be documentation-only on an isolated branch; private QA resource identifiers and internal Library links omitted from repository copy.
