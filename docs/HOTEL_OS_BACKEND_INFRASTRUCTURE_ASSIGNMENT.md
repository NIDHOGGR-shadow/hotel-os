# Hotel OS: Complete Backend, Database, Infrastructure and Integration Acceptance

## 1. Primary objective

Take full responsibility for completing the entire nonvisual engineering aspect of Hotel OS across all development quarters, modules, services, operational workflows and infrastructure.

This is not a request for another architecture proposal, roadmap, prototype, isolated Q1 implementation or partial integration. Hotel OS is a production application intended for real hotels, guests, staff, managers and business owners.

Deliver a secure, reliable, maintainable and fully connected backend supporting every approved Hotel OS functionality and ready for final production acceptance. Complete all outstanding backend work, not just the current quarter. Implement, integrate, test, correct, retest and consolidate.

## 2. Project context and source of truth

Repository: `NIDHOGGR-shadow/hotel-os`

Development branch: `chatgpt/guest-experience-20261204`

Before changes, establish the latest repository state, including unpublished backend changes and engineering artifacts from previous sessions.

Review source code, schemas/migrations, API contracts, latest Worthkind Engineering Test Protocol, prior implementation and verification reports, Supabase and Vercel configuration, payments, authentication/authorization, storage, dependencies, security advisories, known defects and unfinished work across all quarters.

Relevant repository documentation:

- [Engineering handoff](ENGINEERING_HANDOFF.md)
- [Design screen route map](DESIGN_SCREEN_ROUTE_MAP.csv)
- [Paystack setup](PAYSTACK_SETUP.md)
- [Stripe setup](STRIPE_SETUP.md)
- [Payment reconciliation runbook](PAYMENT_RECONCILIATION_RUNBOOK.md)
- [Receipts and reconciliation](RECEIPTS_AND_RECONCILIATION.md)
- [Reservation approvals](RESERVATION_APPROVALS.md)
- [Data policy](DATA_POLICY.md)
- [Server setup](SERVER_SETUP.md)

Do not assume GitHub contains all recent corrections. Recover and consolidate legitimate existing work before duplicating it. Preserve the browser application, TypeScript server, Vercel and Supabase PostgreSQL/Auth/Storage architecture unless a demonstrated limitation requires an authorized change.

## Part A: Scope and engineering boundaries

### 3. Exclusive responsibilities

Own backend engineering, server business logic, APIs, database migrations, authentication, authorization, identity, data integrity, payments, financial settlement, storage, notifications, operational workflows, background jobs, scheduling, third-party integration, infrastructure, security, monitoring, reliability, performance, backend testing and production readiness.

Do not modify frontend layouts, visual components, CSS, page designs, navigation appearance, typography, images, responsive layouts, animations or Brilliant Design implementations. The companion [frontend and visual assignment](HOTEL_OS_FRONTEND_VISUAL_ASSIGNMENT.md) owns those areas.

Provide exact API contracts, responses and integration instructions where frontend changes are required. Preserve concurrent frontend work.

### 4. Production engineering principles

Every implementation must genuinely work. Do not introduce simulated production functionality, fake records, placeholder integrations, hardcoded successful payment responses, fabricated financial data, artificial availability, mock production authentication, client-controlled permissions, fake notification delivery, unverified operational states or shortcuts compromising security or financial integrity.

Synthetic data and mocks are permitted for focused isolated tests, not as replacements for actual integration acceptance. Never classify mocked provider tests as genuine provider acceptance.

## Part B: Backend architecture and APIs

### 5. Backend architecture review

Inspect server entry points, route adapters, domain services, shared business logic, validation, responses, error handling, authentication middleware, authorization, database access, provider clients, environment configuration, logs, dependencies and scheduled operations.

Preserve working modules. Resolve duplicated business logic, inconsistent validation and conflicting rules where consolidation improves correctness and maintainability without breaking consumers.

### 6. API completeness

Review required APIs for hotel discovery, room catalogues, availability, reservations, guest access/preferences/services, dining, events, facilities, payments, receipts, refunds, staff, housekeeping, maintenance, inventory, management, reports, settings and audits.

Every API must have appropriate validation, authentication, server authorization, property isolation, status codes, consistent responses, safe errors, rate limiting, idempotency where necessary and documented integration contracts. Maintain compatibility. Coordinate contract changes rather than silently breaking consumers.

### 7. Error handling and recovery

Handle invalid requests, missing parameters, unauthorized access, permission denial, missing records, duplicate requests, conflicting updates, expired sessions, unavailable inventory, provider/database timeouts, interrupted connections, unexpected failures and partial transactions.

Return meaningful safe errors without exposing implementation details, credentials, queries or private records. Provide recovery when possible. A lost response does not prove the operation failed.

## Part C: Database and data integrity

### 8. Database schema completeness

Review PostgreSQL schemas for properties/configuration, room types/physical rooms, availability, reservations/changes, guest identity/access, staff identities/memberships, permissions, dining venues/menus/orders, payments/receipts/folios/refunds, guest requests, housekeeping, maintenance, events, facilities/resources, inventory, notifications, reconciliation and audits.

Verify primary and foreign keys, uniqueness, check constraints, required fields, deletion behavior, timestamps and ownership. Add or correct structures only for approved functionality.

### 9. Database migrations

Inspect missing, misordered, conflicting, invalid, duplicated, unsafe or unapplied migrations and missing constraints/permissions.

Verify full migration chain against isolated databases, including clean installation and relevant upgrade paths. Preserve existing records and applied migration history. Never reset a live database. Where rollback is unsafe, document a tested forward recovery procedure.

### 10. Transactions and concurrency

Protect reservations, inventory/room allocation, reservation replacement, settlement, folio posting, refunds, receipt redemption, event/facility capacity, staff assignments, stock movements, checkout and closing with transactions, constraints, locks, version checks and idempotency as appropriate.

Test simultaneous operations. Prevent double bookings/payments/refunds, duplicate receipts/assignments, negative stock, incorrect balances, oversold appointments, lost updates and invalid transitions. Correctness must not depend on browser request order.

### 11. Database performance

Inspect actual queries and relevant execution plans. Review indexes, hot records, property-scoped queries, date searches, availability, histories, reporting, pagination, search, connections, slow queries and lock contention.

Reduce inefficient queries and round trips without indiscriminate indexes, reduced correctness or unnecessary infrastructure costs.

## Part D: Authentication, identity and authorization

### 12. Staff authentication

Complete and verify owner account establishment, secure invitations, invitation expiry, verified emails, sign-in, passwords, recovery, session refresh/expiry/revocation, activation/deactivation and sign-out.

Preserve owner-controlled staff onboarding. Public registration cannot grant privileged hotel roles.

### 13. Guest identity and access

Preserve the approved accountless guest architecture unless authorized otherwise. Complete verified reservation access, reference verification, guest credentials, My Stay, cross-device codes, expiry, read-only transferred access, recovery, server revocation/rotation, limited profiles, optional marketing consent, contact changes, privacy requests, data access and deletion requests.

Scope credentials to the correct reservation and property. Public booking references alone are not sufficient authorization. Transferred read-only credentials must not mutate records.

### 14. Worthkind identity integration

Review the previously discussed shared Worthkind authentication and service identity architecture. Verify any approved existing implementation: application identity, service authentication, signing keys, credential verification, token expiry/audience/issuer, service authorization, rotation, revocation and secure communication.

Keep shared identity infrastructure separate from Hotel OS business logic. Do not invent credentials or treat randomly generated values as registered third-party credentials. Isolate missing external configuration and continue independent work. Do not unnecessarily make Hotel OS dependent on unfinished shared identity services.

### 15. Role-based authorization

Review owner, manager, front desk, reservations, housekeeping, laundry, maintenance, facilities, concierge, guest service, restaurant, kitchen, inventory, events, security, cashier, finance, night audit and other approved roles.

Every protected operation verifies actual role, active membership, relevant property and assignment where required. Explicitly deny unauthorized reads and mutations. Never rely on hidden frontend controls.

### 16. Property and tenant isolation

Prevent users accessing another property's reservations, guests, room inventory, payments, receipts, files, approvals, configuration, reports or administrative operations.

Test at least two isolated synthetic properties where appropriate. Include modified identifiers, parameters and direct API attempts.

### 17. Row Level Security and database permissions

Review RLS, grants, schemas, function permissions, RPC access, security-definer functions, service-role usage, anonymous/authenticated access and private schema exposure.

Investigate reported advisories for private invitation tables and reservation policy snapshots. Do not blindly apply generic advisor recommendations. Establish actual exposure and intended access, correct genuine vulnerabilities, preserve valid workflows and execute negative authorization tests.

## Part E: Hotel catalogue and public services

### 18. Property information and content management

Complete hotel identity, branding, information, contact, policies, public content, amenities, offers, packages, galleries and property configuration. Authorized changes persist and become available to frontend consumers. Prevent unauthorized edits.

### 19. Rooms and room inventory

Complete room types, physical rooms, specifications, amenities, capacity, beds, pricing, availability rules, status, maintenance restrictions, assignment and publication.

Distinguish marketed room types from physical inventory. Unavailable, occupied, blocked and out-of-service rooms must not be incorrectly allocated.

### 20. Rates, pricing and availability

Complete authoritative nightly, date-specific, seasonal (where supported) and room-type pricing, capacity restrictions, extras, taxes, fees, discounts, packages, duration and availability.

Never trust client-submitted purchase amounts. Validate against approved records and reject changed prices or obtain renewed consent.

## Part F: Reservation engine

### 21. Reservation creation

Verify the complete lifecycle: search availability; validate dates/guests; calculate authoritative price; create time-limited hold; initialize payment; verify payment; allocate inventory; confirm reservation; post financial records; generate receipt/access; expose records to authorized guests/staff.

Prevent overlapping reservations and confirm only when required business conditions are met.

### 22. Reservation holds and expiration

Complete hold creation, expiry/release, availability restoration, concurrent checkout, failed/abandoned checkout recovery, scheduled cleanup, late payment and interrupted operation recovery.

Expired holds cannot permanently block rooms. Late payment cannot silently create an overlapping booking. Provide reconciliation or refund review when fulfilment is impossible.

### 23. Reservation modifications

Complete date changes, cancellations, staff approval/decline, expiry, recalculated price, replacement availability, consent, authorized replacement, financial adjustments and audited decisions.

Preserve the original reservation until authoritative replacement/cancellation. Prevent unauthorized modification and conflicting concurrent approvals.

### 24. Arrival and check-in

Complete arrival records, reservation verification, room assignment, readiness validation, authorization, check-in transitions, exceptions, history and departmental handoffs. Reject ineligible reservations and maintain room/reservation consistency.

### 25. Departure and checkout

Complete checkout requests, outstanding balance validation, final folio review, authorized departure, room status, housekeeping turnover, financial records, corrections and post-stay status.

Ensure correct room/guest/reservation targeting and atomic financial/operational transitions where required.

## Part G: Payment infrastructure

### 26. Payment architecture

Preserve Paystack for Nigerian NGN payments, Stripe for supported international checkout, server initialization/amount calculation, verified provider responses, secure webhooks, database-controlled settlement and auditable records.

Verify real provider configuration, merchant eligibility, currencies and capabilities. Do not assume every account is eligible.

### 27. Paystack integration

Verify actual merchant configuration, server-only credentials, initialization, unique references, currency, authoritative amount, callbacks, verification, webhook signatures and processing, event deduplication, failures/cancellations, expiry, delayed confirmation, reconciliation, receipts and supported refunds.

Run genuine provider test-mode acceptance with authorized credentials in isolation. Synthetic responses do not satisfy provider acceptance. Real transactions require separate authorization.

### 28. Stripe integration

Verify merchant eligibility, configuration, currencies, Checkout session creation, server pricing, expiry, completion/cancellation, server retrieval, webhook signatures and deduplication, delayed/failed events, authorized refunds and reconciliation.

Preserve explicit provider selection; never infer nationality. Do not activate unsupported methods.

### 29. Payment settlement integrity

Preserve verified prior corrections. Test rejection of unverified payments, wrong amounts/currencies, duplicate provider identities and events; atomic reservation/financial settlement; unique folio posting; protection against resettling refunded transactions; safe expired hold release; correct transaction/provider associations.

Run actual PostgreSQL integration and concurrency tests. Application-only checks are insufficient.

### 30. Payment recovery and uncertain transactions

Cover initialization timeouts/lost responses, interrupted checkout, delayed webhooks, missing/duplicate callbacks, successful payments with lost browser responses, verification timeouts, expired holds, unavailable dining items, failed fulfilment and local/provider inconsistencies.

Provide safe lookup/reconciliation. Never automatically create another charge or refund solely because an earlier outcome is uncertain.

### 31. Webhook infrastructure

Review endpoint configuration, signature validation, request-body handling, provider identification, event types, replay protection, deduplication, durable event records, idempotency, recovery, alerts and safe logs.

Verify authoritative financial conditions before granting services or posting records. Handle out-of-order events.

## Part H: Finance, folios and reconciliation

### 32. Guest folio system

Support authorized room, dining, service and facility charges; taxes, fees, discounts, payments, refunds, adjustments, corrections and other approved entries.

Each entry must trace to its originating operation. Prevent duplicates and unauthorized historical changes/deletion. Derive balances from authoritative records.

### 33. Receipts and verification

Complete unique reservation/dining/service receipts, payment references, retrieval, authorization, verification, QR data generation, redemption, history and invalid/expired cases.

QR data must not expose unnecessary personal information or grant unauthorized financial actions. Enforce atomic one-time redemption where applicable and test concurrent attempts.

### 34. Refunds and financial corrections

Complete refund requests, authorization, eligibility, original-payment verification, full/partial refunds where supported, limits, provider execution, duplicate prevention, uncertain responses, tracking, folio adjustments, audits, reconciliation, rejection and failures.

Cancellation approval is not proof of refund execution. Require an authorized financial operation and complete traceability.

### 35. Reconciliation

Reconcile provider transactions, internal payments, reservations, dining orders, service purchases, folios, receipts, refunds, fees, settlements and payouts where supported.

Identify missing/duplicate records, wrong amounts, unmatched references, incorrect fulfilment, failed settlement, unexpected refunds, disputes, reversals and manual-review cases. Keep auditable exceptions; never silently discard discrepancies.

### 36. Cashier, finance and daily closing

Complete applicable cashier transactions, payment recording, outstanding balances, adjustments, financial summaries, daily reconciliation/closing, night audit, revenue reports, exceptions and approvals.

Use property-specific timezone and business dates. Prevent duplicate close and posting. Never generate fictional performance records.

## Part I: Dining and restaurant operations

### 37. Restaurant and menu management

Complete venues, operating hours, menu categories/items, prices, availability, supported customization, publication and venue configuration. Enforce authoritative prices and availability. Reject unavailable or mispriced purchases.

### 38. Dining order lifecycle

Complete order creation, authoritative pricing, payment initialization/verification, confirmation, kitchen assignment, preparation, service/delivery, fulfilment, exceptions, cancellation, refunds, receipts, redemption and history.

Prevent duplicate orders from payment events. Where inventory becomes unavailable after payment, recover safely or create a refund review.

### 39. Restaurant reservations

Complete approved enquiries, table reservations, capacity, availability, time slots, confirmation, modification, cancellation and notifications. Enquiry is not confirmed reservation; confirmation requires availability and authorization.

## Part J: Guest services and department operations

### 40. Guest service request engine

Complete submission, classification, routing, priority, assignment, acceptance, progress, exceptions, escalation, completion, appropriate cancellation, guest status and internal audit history.

Enforce property/assignment isolation; never expose confidential staff notes to guests.

### 41. Housekeeping and laundry

Complete turnover generation, cleaning tasks/assignments/progress, inspections, recleaning, laundry, exceptions, maintenance escalation and readiness transitions.

Verify departure-to-housekeeping handoff. Prevent unauthorized readiness changes and availability while unresolved restrictions apply.

### 42. Engineering, maintenance and IT

Complete approved maintenance requests, room/facility defects, classification, priority, assignment, progress, exceptions, resolution, required inspection, room restrictions and history.

Reflect unresolved maintenance in availability according to approved policy.

### 43. Concierge and transportation

Complete approved requests, transportation enquiries, availability, assignment, supported quotations, confirmation, cancellation, completion and history.

An enquiry/assignment is not a confirmed booking. External services require authorized provider contracts.

### 44. Events and banquets

Complete enquiries, venue configuration/capacity, availability calendars, slots, assignments, confirmation, capacity validation, modification, cancellation, reassignment, exceptions, resumption, completion and guest-visible arrangements.

Review existing resource calendar and capacity locks. Close cancellation/reassignment gaps without breaking confirmed bookings. Prevent simultaneous exclusive venue reservations.

### 45. Facilities, spa and recreation

Complete facility configuration, resources, operating schedules, capacity, appointment availability, enquiries, assignment, confirmation, rescheduling, cancellation, exceptions and completion.

Use transactional capacity enforcement and consistent property timezones.

### 46. Inventory and purchasing

Complete stock items/levels/movements, purchase requests, approvals, receiving, consumption, physical counts, corrections, discrepancies, supported reorder alerts and history.

Prevent duplicate/unauthorized stock movements, negative stock and inconsistent concurrent balances.

### 47. Security and duty management

Complete approved incident reporting/assignment, security requests, duty management, escalations, exception resolution, confidential records and audit trails. Restrict sensitive information. Do not invent surveillance integrations outside approved scope.

### 48. Department handoffs

Verify reservation/front desk, front desk/housekeeping, housekeeping/maintenance, restaurant/kitchen, kitchen/inventory, guest service/departments, events/facilities, checkout/finance and finance/management handoffs.

Use explicit audited transitions; prevent lost assignments and inconsistent records. Integrate real notifications where required rather than treating a database status as delivery.

## Part K: Management and business operations

### 49. Management analytics

Complete applicable occupancy, room availability, reservation volume, revenue, payments, outstanding balances, dining/guest service/department/inventory performance, exceptions and financial summaries.

Use authoritative records; define each metric and consistent timezone, date range, property and financial-status rules. Never fabricate analytics for empty properties.

### 50. Revenue management

Complete approved rate configuration, pricing schedules, occupancy analysis, revenue summaries, reservation performance, discounts, packages, comparisons and management decision support. Do not introduce autonomous pricing or external distribution without approval.

### 51. Booking distribution and integrations

Review approved channels, external imports, distribution, channel availability, external property management and booking synchronization.

Document required commercial agreements, partner access or unavailable APIs. Do not present unconnected channels as operational. Protect against duplicate imports.

### 52. Sales, marketing and loyalty

Complete approved marketing records, consent, campaigns, segmentation, offers, retention, loyalty, performance and opt-out. Respect consent and privacy. Do not enroll guests automatically without required consent.

### 53. Reports and exports

Complete authorized reservation, occupancy, financial, reconciliation, staff, department, inventory, guest service and audit reports/exports.

Enforce role and property permissions, data accuracy, minimization and protected export file access.

## Part L: Storage and file infrastructure

### 54. Supabase Storage

Complete actual storage for property/room/restaurant photographs, menus, event/facility images, authorized attachments, stored receipts/reports and other approved files.

Verify buckets, public/private separation, upload/download permissions, ownership, property isolation, size limits, formats, signed URL expiry and access denial. Do not expose private guest/operational files publicly.

### 55. File validation and lifecycle

Handle invalid/oversized files, malicious filenames, content-type mismatches, duplicate/interrupted uploads, failed database associations, replacement, deletion, orphan objects and retention.

Use safe object IDs and content validation; do not trust browser metadata alone. Verify actual upload/retrieval/deletion in authorized isolated storage.

## Part M: Notifications and communications

### 56. Notification infrastructure

Complete approved reservation/payment confirmation, receipts, reservation change/cancellation decisions, refund status, staff invites, guest requests, staff assignments, escalations, event confirmations, appointments and management alerts.

Use approved providers and credentials. Separate notification creation from confirmed provider delivery.

### 57. Notification reliability

Implement durable records, queues, retries, deduplication, delivery states, provider failure handling, rate limits, dead-letter/manual review and alerts where appropriate.

Do not claim delivery merely because a record exists. Verify provider acceptance with authorized test recipients. Never send tests to real guests or unsolicited messages.

### 58. Communication integrations

Review approved transactional email, SMS, WhatsApp and other services. Do not fabricate WhatsApp Business API access. Document missing credentials, approvals or commercial access. Finish independent infrastructure while distinguishing implementation from verified delivery.

## Part N: Infrastructure and environment management

### 59. Supabase infrastructure

Inspect authorized project selection, database, Auth, Storage, APIs, migrations, RLS, connections, limits, advisories, backups, monitoring and scheduling.

Do not confuse shared Worthkind infrastructure under the approved Deke account with the Hotel OS property database. Establish responsibilities before changes. Never apply test fixtures/migrations to an active hotel database or pause/restore/delete/repurpose unrelated projects without authorization.

### 60. Vercel infrastructure

Inspect build/runtime settings, serverless functions, environment variables, preview/production separation, API routing, execution limits, timeouts, logging, deployment settings, dependencies and build reliability.

Investigate prior function-count limits; consolidate compatible routing where appropriate. Do not incur unapproved paid costs. Do not change `hotel-os-livid.vercel.app`.

### 61. Environment separation

Separate development, isolated integration testing, hosted preview, provider test environments and production.

Before operations verify environment configuration. Prevent test transactions on live merchants, synthetic production fixtures, test migrations on active databases, unauthorized production credentials in preview, development callbacks to production and messages to real guests. Fail safely on missing/inconsistent configuration.

### 62. Secrets and credentials

Secure Supabase credentials, database connections, provider keys, webhook secrets, service signing keys, notification keys, Turnstile credentials, internal credentials and infrastructure tokens.

Keep secrets server-side; never commit or expose them in logs, screenshots, reports or browser responses. Check configuration without printing values. Generate internal credentials only for established authorized purposes and storage. Third-party credentials must come from authorized providers. Report missing configuration names, not invented working values.

### 63. Background jobs and scheduling

Complete approved hold cleanup, reconciliation, transaction recovery, notification retries, access expiry, reminders, report generation, closing support, retention and maintenance jobs.

Require authorization, environment safeguards, idempotency, overlap protection, durable outcomes, interruption recovery and failure reporting. Do not claim scheduling is active until configured and verified.

### 64. Backup and disaster recovery

Review database backups, recovery points, storage and configuration recovery, migration recovery, deployment rollback and operational continuity.

Verify recovery in authorized isolated environments. Document infrastructure-plan limitations. Untested recovery is not verified recovery.

## Part O: Security hardening

### 65. Application security

Review SQL injection, XSS exposure in responses, IDOR, broken authentication/authorization, mass assignment, unsafe redirects, SSRF, path traversal, unsafe uploads, replay, credential exposure, excess disclosure, vulnerable dependencies and unrestricted resource consumption.

Validate untrusted inputs and enforce security at backend boundaries.

### 66. Abuse prevention and Turnstile

Review public booking, guest lookup, contact/enquiry, recovery, invitation claims, public requests, repeated payment initialization and expensive endpoints.

Integrate genuine approved Turnstile server verification using correct credentials. A frontend assertion is not proof. Coordinate widget requirements with frontend; implement appropriate rate limits and abuse monitoring independently.

### 67. Audit logging

Audit authentication, invitations, roles, revocation, reservation changes, settlement, refunds, redemption, adjustments, inventory corrections, assignments, settings and privacy decisions.

Record relevant actor, property, action, time, affected record and outcome. Prevent unauthorized modification; avoid passwords, tokens, excessive private or financial credential information.

### 68. Privacy and data governance

Implement guest privacy, minimization, consent, access, retention, exports, contact correction, deletion and restricted records. Respect applicable Nigerian data protection requirements and approved hotel policies.

Do not invent legally approved retention rules. Identify required owner/legal decisions. Build safe mechanisms without prematurely executing destructive requests.

## Part P: Reliability, observability and performance

### 69. Logging and monitoring

Cover API/database errors, authentication/payment/webhook/notification/scheduled job failures, infrastructure errors, operational exceptions and performance metrics.

Use structured logs/correlation identifiers where appropriate and redact sensitive data. Integrate approved monitoring with available access; avoid unnecessary subscriptions.

### 70. Operational health

Verify relevant backend, database, Auth, Storage, payment/notification provider and scheduled operation health. Keep privileged diagnostics private. Application reachability does not prove business integrations work.

### 71. Backend performance

Review API and database times, connection management, excessive queries, large responses, pagination, provider latency, serverless execution, memory, timeouts, consumption and costs.

Measure actual behavior. Do not claim improvements without evidence. Maintain affordability without sacrificing essential reliability.

### 72. Failure resilience

Test temporary Supabase outages, provider timeouts, notification failures, transaction rollback, interrupted requests, duplicate/out-of-order webhooks, concurrent staff changes, job failures, storage failures and guest reconnection.

Critical operations fail safely. Preserve uncertain transaction evidence for recovery; do not silently lose requests or duplicate irreversible actions.

## Part Q: Engineering testing and acceptance

### 73. Mandatory test protocol

Use the latest available Worthkind Engineering Test Protocol. For every module: inspect current implementation; identify gaps; reproduce failures; correct; run relevant tests; inspect results; fix; retest; record evidence; continue.

Reuse valid prior evidence only where applicable; older results do not automatically apply to the consolidated revision.

### 74. Required testing categories

Run applicable backend unit, API contract/integration, TypeScript/build, migration, PostgreSQL integration/transaction/concurrency, RLS, authorization/property isolation, Auth, Storage, settlement, genuine provider, webhook, reconciliation, refund, notification, scheduling, recovery, security, performance, infrastructure configuration, regression and integrated end-to-end acceptance tests.

Distinguish synthetic coverage from connected-service acceptance.

### 75. Actual database acceptance

Use authorized isolated cloud databases. Verify full migrations, permissions, transactions, concurrency, real RPCs, genuine Auth/Storage integration, property isolation, financial posting, reservation integrity and operational transitions.

Static inspection cannot replace execution. Use synthetic fixtures only and verify their cleanup.

### 76. Actual provider acceptance

Verify genuine authorized integration with Paystack, Stripe, Supabase Auth/Storage, transactional email, SMS, WhatsApp, Turnstile, Worthkind identity and other approved providers where applicable.

Use genuine environment-appropriate credentials. If unavailable, finish every independent implementation/test. Classify actual provider acceptance as blocked until authorized access exists.

### 77. End-to-end operational testing

Verify hotel establishment, owner onboarding, invitations, staff authorization, room configuration/availability, reservation, settlement, guest access, changes, arrival/check-in, dining, receipt verification, requests, assignment, housekeeping, maintenance, events, appointments, inventory, financial posting, refunds, checkout, daily reconciliation and reporting.

Exercise actual backend/database rather than mocked endpoints. Coordinate browser-dependent acceptance with the frontend workstream.

### 78. Adversarial and negative testing

Attempt unauthorized property and financial access, privilege escalation, duplicate transactions, wrong amounts, invalid webhook signatures, expired/replayed credentials, duplicate redemption, concurrent room allocation, oversold slots, unauthorized inventory changes, invalid state transitions, direct API bypass attempts and unauthorized files.

Reject prohibited actions without inconsistent records or disclosure through errors.

### 79. Cloud testing and resource management

Use approved cloud testing infrastructure; local testing cannot substitute for required hosted acceptance. Reuse isolated environments, avoid unnecessary GitHub Actions use and obtain authorization before additional resource-consuming runs.

Do not incur unexpected charges, create paid resources or upgrade plans without approval.

## Part R: Working rules

### 80. Protect concurrent engineering work

- Inspect current repository state; preserve unpublished backend and frontend work.
- Do not reset or overwrite existing work or make unnecessary dependency changes.
- Coordinate incompatible API changes.
- Do not make destructive database changes, expose credentials, use real guest test data, initiate real payments or send test messages to real guests.
- Do not modify unrelated Worthkind projects or the protected production deployment.
- Do not push implementation changes, merge or release without applicable authorization.
- Use approved isolated engineering environments.

### 81. Dependency management and handoff

For each dependency, record module, required operation, existing implementation, exact missing dependency, endpoint/contract, needed credentials/authorization, expected and actual behavior, reproduction, impact, completed independent work and remaining acceptance.

Provide API documentation and integration requirements to the frontend workstream. Continue unrelated engineering even when an integration is blocked.

### 82. Execution priorities

Prioritize data integrity/security, financial correctness, authentication/authorization, reservations, unfinished business logic, departments, third-party integration, notification reliability, infrastructure, performance, consolidated regression and final production acceptance.

These priorities do not prevent independent work proceeding in parallel. Do not stop at one quarter or substitute another roadmap for execution. Complete every actionable requirement within authorized scope.

## Part S: Final deliverables

### 83. Consolidated backend delivery

Provide updated backend code, migrations, infrastructure configuration changes, API documentation, contracts, security corrections, operational workflows, payment and financial integrity fixes, test implementations, configuration requirements, monitoring/recovery documentation, exact base and resulting revision or apply-ready patch, modified files, verification evidence and remaining dependencies.

Consolidate legitimate prior backend work. Match reported results to final source. Explain how any patches integrate into the final backend.

### 84. Verification report

For each module report requirement, existing state, implemented correction, test, environment, result, evidence and remaining limitation.

- **COMPLETED:** Implemented and verified against applicable acceptance.
- **PASS:** A specific test actually executed successfully.
- **FAIL:** A specific test executed and failed.
- **PARTIAL:** Implementation or acceptance remains incomplete.
- **BLOCKED:** A specific external dependency prevents completion.
- **NOT RUN:** A required test has not executed.

Never convert PARTIAL, BLOCKED, NOT RUN or unverified implementation into PASS. Distinguish source implementation, static verification, synthetic tests, actual cloud database acceptance, external provider acceptance, hosted integrated acceptance and production verification.

### 85. Remaining dependency register

For each dependency state what remains and why, implementation and testing status, exact credentials/configuration/policy/authorization required, release impact and independently completed work.

Do not classify an entire module as blocked when only one external acceptance requirement is unavailable, or complete when a critical operation remains unverified.

### 86. Definition of done

All approved backend modules are implemented; required migrations are verified; genuine authorized authentication, authorization and property isolation work; payments are initialized and verified correctly; settlement is consistent; duplicate financial operations are prevented; reservation integrity is verified; guest services and departmental operations are connected; storage and required notification delivery work; infrastructure is configured; security findings are resolved or accurately assessed; failure recovery is tested; applicable concurrency, integration and regression tests pass; API contracts are available; recovery is documented; dependencies are identified; the consolidated backend is ready for final integrated acceptance.

If essential provider credentials, hotel policies, infrastructure access or release authorization are missing, do not claim full production readiness.

**Final instruction: Finish the entire nonvisual engineering workstream of Hotel OS. Do not stop at Q1, touch the frontend, restart completed work or substitute plans for implementation. Complete backend, database, payments, storage, authentication, security, operational services, integrations and infrastructure. Execute, test, correct, retest, consolidate and deliver actual evidence.**
