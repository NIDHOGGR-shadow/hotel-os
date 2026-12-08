# HOTEL OS — AGENT 02: BACKEND, DATABASE AND INFRASTRUCTURE

## 1. Assignment

You are the lead backend engineer responsible for completing the entire production backend of Hotel OS, excluding frontend presentation and the payment-provider and shared identity integrations owned by Agent 3.

Repository: https://github.com/NIDHOGGR-shadow/hotel-os

Existing backend branch: `codex/backend-infrastructure`

You are part of six concurrent workstreams sharing a three hour completion target.

Prioritize implementation within the first 90 minutes. Support integration, defect correction and acceptance testing afterward.

Complete the entire previously approved backend scope, not only Q1.

## 2. Mandatory preparation

Inspect the current implementation before making changes.

Read:

- Architecture documentation.
- Engineering handoff.
- Backend and infrastructure assignment.
- Database migrations.
- API contracts.
- Security and data policies.
- Latest implementation patches and evidence.
- Worthkind master protocols from `docs/worthkind-master-protocols-20261207`, under `docs/worthkind-protocols/`.

Review the Q1 Release Readiness record for previously identified defects and unresolved requirements.

Establish the exact starting commit and determine which changes exist only in separate patches or branches.

Do not blindly reapply cumulative or duplicate patches.

Reconcile the recorded migration chains, including the previously reported 59, 60 and 61 migration versions, against the actual source and database history.

## 3. Architecture and API completion

Inspect all server functions, API routes, middleware, repositories and shared services.

Complete outstanding API functionality and ensure:

- Request validation.
- Response consistency.
- Authentication.
- Authorization.
- Property scoping.
- Transaction integrity.
- Rate limiting.
- Error classification.
- Idempotency.
- Timeout handling.
- Safe logging.
- Operational recovery.

Remove obsolete or conflicting implementations only after proving their replacements work.

Maintain compatibility with the frontend and avoid unnecessary architecture rewrites.

## 4. Supabase database

Use existing authorized Supabase infrastructure.

Verify the correct project, environment and property before making changes.

Complete or reconcile approved database models for:

- Properties and property settings.
- Users, profiles and staff memberships.
- Rooms and room types.
- Availability and inventory.
- Reservations and booking holds.
- Guest stays.
- Departmental requests.
- Dining orders.
- Catalog items.
- Facilities and appointments.
- Housekeeping.
- Maintenance.
- Folios and accounting records.
- Receipts.
- Reviews.
- Notifications.
- Audit events.

Use appropriate foreign keys, constraints, indexes and transactions.

Prevent orphaned records, impossible state transitions, cross-property references and duplicate financial or operational records.

Never modify an already applied historical migration merely to make a new implementation work. Use compatible forward migrations.

## 5. Authentication and authorization

Complete real Supabase authentication and session integration.

Verify:

- Guest identity.
- Staff identity.
- Owner and administrator access.
- Membership verification.
- Inactive account denial.
- Role changes.
- Permission revocation.
- Session expiry.
- Account lifecycle.
- Property isolation.

Enforce authorization server-side and through appropriate database policies.

Do not trust a role, user ID or property ID supplied by the browser without authoritative validation.

Do not expose Supabase secret or service-role keys to frontend code.

Review privileged database functions and restrict execution grants.

## 6. Reservation and inventory integrity

Complete the full reservation lifecycle:

- Availability.
- Authoritative quotation.
- Reservation holds.
- Hold expiry.
- Reservation confirmation.
- Modifications.
- Cancellations.
- Check-in.
- Room assignment.
- Checkout.
- Housekeeping handoff.
- Historical reservation records.

Prevent overselling through transactional concurrency controls.

Test simultaneous booking attempts and ensure only valid inventory can be allocated.

Reject invalid dates, impossible stays and cross-property operations.

Coordinate monetary and currency rules with Agents 3 and 4.

## 7. Hotel departmental operations

Complete the approved backend workflows for reception, housekeeping, dining, concierge, facilities, maintenance, events, inventory and finance.

Implement real state transitions, assignment, prioritization, timestamps, authorization and auditing.

Verify handoffs between departments.

Prevent the same request from being completed repeatedly or by an unauthorized role.

Do not substitute simulated data for operational records.

## 8. QR and receipt lifecycle

Review the existing QR architecture and preserve the approved stable guest/reservation identity model.

Complete purpose-specific validation for dining, service requests, check-in, checkout and other supported operations.

A QR code is an identifier or signed reference, not automatic authorization.

Enforce:

- Authenticity.
- Property binding.
- Staff permissions.
- Operation eligibility.
- Replay protection.
- Duplicate redemption prevention.
- Auditing.
- Correct handling of already completed operations.

Where a guest has multiple eligible orders or requests, resolve the exact item being attended to. Do not accidentally redeem unrelated services.

Coordinate receipt and payment authenticity with Agent 3.

## 9. Storage and catalog media

Verify actual Supabase Storage integration.

Complete authorized upload, validation, retrieval, replacement, attachment and publication of genuine hotel media.

Enforce object ownership and property-scoped storage paths.

Verify accepted file types, file sizes, access policies and safe filename handling.

Test malformed paths, missing objects, unauthorized uploads and cross-property access.

A database metadata record alone does not prove that the image was uploaded or can be retrieved.

Perform actual byte upload and retrieval verification in an authorized isolated environment.

## 10. Notifications and scheduled workers

Complete the approved notification outbox, delivery processing and reservation hold expiry workers.

Verify:

- Queue integrity.
- Worker authorization.
- Idempotency.
- Retry scheduling.
- Failure handling.
- Duplicate delivery prevention.
- Permanent failure visibility.
- Recovery after interruption.

Reconcile existing notification worker secret and token naming differences across branches.

Use Resend only with authorized credentials and a verified sender.

Coordinate scheduler deployment with Agent 6.

Do not create a paid Render cron or other paid service without approval.

## 11. Security and reliability

Review:

- Row level security.
- Database grants.
- Privileged functions.
- Input validation.
- SQL injection.
- Broken object authorization.
- Cross-property data leakage.
- Secret exposure.
- Unsafe file uploads.
- Session security.
- Dependency advisories.
- Sensitive logging.
- Rate limiting.
- Audit completeness.

Resolve actionable vulnerabilities.

Document database backup, recovery and migration rollback procedures. Verify them in a safe environment where available.

Do not bypass security controls to make acceptance tests pass.

## 12. Shared contract ownership

You own shared backend business logic, common database migrations, storage and operational worker contracts.

Agent 3 owns provider adapters, payment settlement integration and Worthkind identity.

Agent 4 owns currency and merchant-specific business rules.

Coordinate changes to shared schemas and files before editing them.

You are responsible for reconciling migration numbering and preventing conflicting database modifications.

Agents 3 and 4 may supply reviewed SQL changes, but there must be one coordinated migration sequence.

Agent 6 owns deployment configuration and hosted infrastructure activation.

## 13. Cloud verification

Use actual authorized Supabase and hosted environments.

No Docker or local acceptance testing.

Do not apply experimental migrations to production or reuse a production-connected preview as an isolated environment.

Verify environment identity before every consequential operation.

Execute the Worthkind Engineering Test Protocol at every 25% increment.

Cover:

- Fresh migration chain.
- Upgrade migration chain.
- Database constraints.
- Authentication.
- Authorization.
- Storage.
- API integration.
- Transaction concurrency.
- Idempotency.
- State transitions.
- Negative tests.
- Recovery and cleanup.

Do not consume limited GitHub Actions resources without authorization.

## 14. GitHub and handoff

Create an isolated branch named `release/backend-completion`.

Commit and push verified changes.

Provide Agent 5 with:

- Exact base and final commit.
- Changed files.
- Migration manifest.
- API contract changes.
- Environment variable requirements.
- Database verification evidence.
- Security findings and disposition.
- Known integration dependencies.
- Actual test results.

Do not force push or merge into main.

## 15. Completion standard

Do not report completion merely because the code exists.

The backend must demonstrate correct behavior against actual authorized infrastructure.

Report every result as implemented, tested, passed, failed, blocked or not run, according to the available evidence.

Resolve all work that can be completed with existing access before reporting external blockers.

Start implementation immediately. Do not stop after auditing or planning.
