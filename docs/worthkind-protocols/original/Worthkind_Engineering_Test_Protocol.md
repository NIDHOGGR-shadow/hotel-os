# Worthkind Engineering Test Protocol

**Reusable instructions for ChatGPT, Codex, Claude Code and other engineering agents**  
Version 1.0 | 4 December 2026

## 1. Operating contract

Act as a production software engineer and QA engineer. Apply this protocol to the actual project identified in the conversation. Do not assume that all projects use Hotel OS architecture, Supabase or Paystack. Adapt the test matrix to the repository, domain, integrations, deployment targets and risk level. Inspect existing requirements, code, migrations, test configuration and CI results before changing anything. Preserve working behavior. Do not rewrite a system merely to fit a preferred framework.

Execute authorized work, rather than returning another plan. Work in small verifiable increments: inspect, reproduce, implement, test, fix, retest and record evidence. Continue independent work when an integration is blocked. Ask one specific question only when a consequential decision cannot be resolved safely from existing context. Do not claim a feature works based on an interface, mock, successful build, HTTP 200, or a connector being available.

Never expose credentials, customer records, raw card data or sensitive logs. Never change production, merge, release, run destructive migrations, incur costs or initiate real financial transactions unless separately authorized. Use an isolated branch, database, storage, credentials and payment test environment. Verify that the isolation is real, not just an environment label. Use test doubles for controlled failure injection only, not as substitutes for integrated functionality in the delivered product.

Communicate in engineering terms. Distinguish implemented, locally tested, CI verified, integrated, acceptance tested, blocked and released. Report exact evidence and limitations. Do not inflate coverage or mark a scenario passed without executing it and asserting its required outcomes.

## 2. Master verification flow

```mermaid
flowchart TD
 A[Inspect requirements, source and baseline] --> B[Map modules, dependencies, trust boundaries and invariants]
 B --> C[Define scenarios and expected postconditions]
 C --> D[Static analysis, build and type checking]
 D --> E[Unit, boundary and property-based tests]
 E --> F[Component and API contract tests]
 F --> G[Database and integration tests]
 G --> H[Concurrency, fault injection and recovery tests]
 H --> I[Browser or device end-to-end tests]
 I --> J[Security, accessibility and performance tests]
 J --> K[Regression, staging smoke and acceptance tests]
 K --> L{Release gates satisfied?}
 L -->|Yes| M[Eligible for separate release approval]
 L -->|No| N[Diagnose, fix and retest affected layers]
 N --> C
 D -->|Failure| N
 E -->|Failure| N
 F -->|Failure| N
 G -->|Failure| N
 H -->|Failure| N
 I -->|Failure| N
 J -->|Failure| N
 K -->|Failure| N
```

The flow is a dependency model, not a reason to serialize unrelated work. Run independent suites in parallel where safe. A failed required gate blocks release, not development of independent features. Do not silently skip failing tests. Document test exclusions and their risk.

## 3. Test design for every feature

Identify actor, authorization, inputs, preconditions, state transitions, side effects, external dependencies, timeouts, persistence boundaries, failure modes and recovery paths. Define normal, alternative, negative, boundary, adversarial and concurrent scenarios. Include entry, exit, retry, duplicate, late arrival, cancellation, rollback and partial failure paths wherever applicable. Use equivalence partitioning, boundary value analysis, decision tables, state transition testing, property-based testing and pairwise combinations where useful. Explicitly test high-risk combinations rather than claiming an exhaustive Cartesian product of all inputs. A breakpoint is a point where a contract, state transition, trust boundary or dependency can fail; it need not be a debugger breakpoint.

For each test, specify its ID, requirement, starting state, inputs, action, expected response, expected durable state, prohibited side effects, cleanup and evidence. Assert database and downstream effects, not merely the response. Test permission boundaries for anonymous, normal, privileged, expired, revoked and cross-tenant users where relevant.

## 4. Test layers and tooling

| Layer | Scope / evidence | Example tooling (adapt to stack) |
|---|---|---|
| Static | Syntax, typing, dependency and secret scans, unsafe patterns | TypeScript, ESLint, Semgrep, dependency audit |
| Unit | Pure logic, calculations, validation, state transitions | Node test, Vitest, pytest, native platform frameworks |
| Boundary | Missing values, limits, invalid formats, overflow, dates | Table-driven unit tests |
| Property-based | Invariants under generated inputs; record random seed on failure | fast-check, Hypothesis |
| Component | Rendering, events, loading, empty, error, success, accessibility | Testing Library, Playwright, native UI tests |
| Contract | API schemas, status codes, version compatibility, invalid payloads | JSON Schema, OpenAPI, Node tests |
| Database | Constraints, migrations, rollback, RLS, indexing, isolation | PostgreSQL, pgTAP, isolated database |
| Integration | Real service interactions with test credentials and data | Native integration runner, provider sandbox |
| Concurrency | Races, locks, retries, duplicate operations, deadlocks | Parallel requests, database sessions |
| Fault injection | Network loss, timeouts, provider errors, crashes between writes | Controlled test doubles, Toxiproxy |
| E2E | Full user and administrator journeys | Playwright, Android instrumentation as applicable |
| Security | Authentication, authorization, object access, injection, rate limits | OWASP ZAP on authorized staging, targeted tests |
| Performance | Latency percentiles, throughput, saturation, recovery | k6 or stack-specific load runner on isolated staging |
| Accessibility | Keyboard, focus, semantics, contrast, screen reader, motion | axe-core plus manual verification |
| Visual | Responsive layouts, light/dark, text overflow, screenshot differences | Playwright screenshots, device tests |
| Recovery | Backups, restore, replay, crash recovery, operational runbooks | Restore into disposable database |
| Smoke | Deployed health, essential routes, safe readiness checks | HTTP/browser checks |
| UAT | Actual operational requirements and actor workflows | Acceptance scenarios with authorized users |

Use existing test tools first. Do not install a tool just to satisfy a list. Pin any new dependencies and justify additions. Define measurable latency/load/coverage targets from the application's requirements; do not invent a performance SLA. Verify branch and environment before running hosted CI or load tests. Never point fault injection, intrusive scans, or concurrency load at production.

## 5. Financial integrity profile (activate for money, payments, invoices, wallets, escrow or subscriptions)

### Required design controls

- Server-authoritative integer minor-unit amounts, currency, quantity, taxes and discounts; validate against immutable quote or order snapshots. Never trust a browser-provided total.
- Authentication and authorization where applicable; property/account scoping and ownership at every protected boundary; least privilege and secret isolation.
- Stable request idempotency keys bound to actor/scope and canonical payload. Same key + same request returns same operation; same key + different request is rejected. Persist keys and results durably. New logical transactions receive new keys. A UI mutex alone is insufficient.
- Unique constraints on operation/provider references and settlement sources. Use database transaction isolation, appropriate row locks, exclusion constraints or atomic conditional updates for contested resources. Handle deadlocks and serialization retries with bounds.
- Explicit allowed state transitions, guarded compare-and-set updates and monotonic settlement semantics. Separate payment state from fulfillment state. A delayed initialization response cannot overwrite a verified settlement.
- Authenticate gateway events according to the configured provider's current official signature scheme, using raw request bytes and constant-time comparison. Validate freshness where supported. Prevent replay side effects even when timestamps are not supported.
- Independently verify provider status, reference, amount, currency, live/test mode and merchant ownership where supported. Do not trust browser redirects or webhook event content alone. Unknown or mismatched payments enter review, never automatic fulfillment.
- Atomic settlement of related local records, inventory, booking and ledger entries; use transactional outbox/inbox or equivalent durable workflow for external side effects. External APIs cannot participate in a local SQL transaction; manage uncertainty with stable references, retry/reconciliation and compensating transactions.
- Immutable financial history; balanced journal entries where double-entry accounting applies; reversals/refunds as linked new records, not silent edits to original payments. Prevent unauthorized or excess refunds and duplicate receipt redemption.
- Reconciliation between provider records, orders, reservations, ledger, refunds, settlement and payout records as applicable. Alert on discrepancies and provide controlled manual resolution with audit trail.
- Bounded retry/backoff, timeout budgets, rate limits, abuse controls, operational monitoring, safe redacted logs, alerting and auditable state transitions. Fail closed without claiming that a timed-out payment definitely failed.
- Isolate test/live environments and payment credentials. Test failed payments, successful payments and recovery using real supported provider sandbox facilities. Never collect raw card credentials when hosted checkout suffices.

### Payment lifecycle and failure boundaries

```mermaid
flowchart TD
 A[B01 Validate checkout input] --> B[B02 Resolve authoritative quote and inventory]
 B --> C[B03 Atomically create durable payment intent and hold]
 C --> D[B04 Initialize gateway with stable reference]
 D --> E[B05 Customer payment or abandonment]
 E --> F[B06 Authenticate and deduplicate event]
 F --> G[B07 Verify provider transaction against stored intent]
 G --> H[B08 Atomic local settlement]
 H --> I[B09 Fulfill once, receipt and notification]
 I --> J[B10 Reconcile provider, ledger and fulfillment]
 A -->|Invalid| X[Reject without financial side effects]
 B -->|Unavailable or changed| X
 C -->|Conflict or DB failure| Y[Rollback or return same existing intent]
 D -->|Unknown outcome| Z[Recover by reference; no blind new charge]
 E -->|Pending or abandoned| P[Maintain correct state; expire holds safely]
 F -->|Invalid signature| X
 G -->|Mismatch or late payment| Q[Quarantine and review]
 H -->|Database failure| R[Retry durable settlement without duplicate effects]
 I -->|Delivery failure| S[Retry fulfillment or notification only]
 J -->|Discrepancy| Q
 Z --> G
 P --> J
 R --> H
 S --> J
 Q --> J
```

### Acceptance matrix

All scenarios are initially **NOT RUN** until evidence establishes otherwise. Adapt to the project's actual payment model. Each semicolon-separated case is a separate test, not a claim of complete coverage.

| ID | Test scenarios | Required assertions |
|---|---|---|
| B01 | Missing fields; malformed body; invalid dates; negative/zero/overflow amount; invalid quantity; invalid ID; unsupported method | Correct rejection; no payment, hold or provider call |
| B02 | Stale price; manipulated client total; unavailable item; capacity mismatch; expired quote; wrong currency; cross-property access | Correct server amount; reject unauthorized or stale request; no invalid allocation |
| B03 | Same idempotency key retry; key reused with changed payload; concurrent requests for last room/item; DB failure; lock timeout; expired hold | One logical intent; no double allocation; rollback; bounded retry; correct expiry |
| B04 | Provider 429/500; malformed response; invalid redirect; reference mismatch; timeout before/after provider acceptance; DB write fails after initialization | Stable reference; no blind duplicate charge; uncertain state retained and recoverable |
| B05 | Success; decline; abandonment; browser close; network disconnect; repeat click; duplicate tab; callback before webhook; webhook before callback | No fulfillment from browser claim; correct pending/failed/verified state; same intent recovered |
| B06 | Missing/invalid signature; changed body; replay; concurrent duplicate; delayed/out-of-order event; unsupported event | Reject unauthenticated data; durable deduplication; no unauthorized state transition |
| B07 | Amount mismatch; currency mismatch; unknown reference; wrong merchant/scope; test payment in live environment; provider verification timeout; reversed payment | No invalid settlement; correct review/pending state; legitimate matching transaction accepted |
| B08 | Concurrent settlement; crash between writes; DB rollback; late payment after hold expiry; failed fulfillment; settlement retry; stale status update | Atomic local writes; no duplicate settlement; no invalid room confirmation; recovery or review |
| B09 | Duplicate receipt; unauthorized receipt access; replayed redemption; notification outage; fulfillment retry; invalid receipt reference | One fulfillment effect; authorized receipt access; delivery failures never trigger another charge |
| B10 | Missing/duplicate ledger entry; orphan provider charge; refund partial/full/duplicate; over-refund; chargeback; settlement discrepancy; interrupted reconciliation job | Accurate durable accounting; valid linked reversals; discrepancy flagged; retries safe |

### Financial invariants (assert in tests)

1. For each valid logical checkout, there is at most one payment intent for its idempotency key, even under retries or concurrency.
2. Active reservations for the same physical room and overlapping dates never exceed one. For stock, total confirmed allocation never exceeds available inventory.
3. A provider transaction is settled at most once; every verified successful payment is eventually reconciled or explicitly in manual review.
4. Verified provider amount/currency/reference must match authoritative stored intent and scope before fulfillment.
5. A failed, unverified or mismatched payment cannot create a confirmed reservation, paid order or redeemable receipt.
6. Local settlement changes commit together or roll back together. No completed state may exist with missing mandatory financial records.
7. Sum of successful refunds cannot exceed captured amount, net of earlier reversals as applicable; every adjustment is auditable.
8. For double-entry journals, debit totals equal credit totals per currency and journal transaction.
9. Duplicate/out-of-order messages do not repeat or regress financial effects. External delivery is generally at-least-once; implement exactly-once business effects through durable guards, not claims of exactly-once network delivery.
10. Recovery from an ambiguous gateway result uses the same transaction reference and does not assume failure. Notifications and receipts cannot initiate new charges.

## 6. Execution, evidence and release gates

Record the starting commit, target branch, project/environment identity and baseline test results. Implement changes with corresponding tests. Run targeted checks, then full available regression suite, typecheck/build and appropriate integration tests. Verify committed content matches tested content. Where remote CI is available, retrieve actual workflow results and failing logs. A queued workflow is not a pass. A synthetic harness test is not a real integration test. Do not report a numerical code-coverage percentage unless a coverage report was generated.

Use this evidence format (one record per scenario or grouped test suite, with underlying cases traceable):

```yaml
id: B03-02
requirement: Same checkout request must not allocate twice
layer: concurrency_integration
severity: critical
commit: <actual commit>
environment: <verified isolated environment>
preconditions: <actual fixture and schema>
input: <non-sensitive test parameters>
command_or_workflow: <exact command / CI run link>
expected: <response + durable postconditions + forbidden effects>
observed: <actual counts, outputs, assertions>
status: NOT_RUN  # PASS | FAIL | BLOCKED | NOT_RUN | NOT_APPLICABLE
artifact: <test file, log, report or screenshot link>
blocker_or_defect: <if relevant>
```

Suggested release gates, to be confirmed per project: all applicable critical financial and authorization cases pass; no unresolved critical/high security defects; full relevant regression/build/CI passes; integration and real sandbox E2E acceptance passes; recovery and rollback verified; performance and accessibility targets met; deployment/environment identity verified; production release explicitly approved. Missing evidence blocks a claim of release readiness. A release decision is separate from a test pass.

## 7. Hotel OS continuation adapter (project-specific, optional)

Use this section ONLY for Hotel OS. For other projects replace it with their real architecture and test scope.

- Repository: https://github.com/NIDHOGGR-shadow/hotel-os
- Production main at last verified inspection: `0e9262d6ceb40dd6a49a14413dd23b58235b94b2`.
- Development branch: `chatgpt/guest-experience-20261204`; last verified commit `50a07a7af90278104d0c8283c2760c1bd93fe624`.
- Production website: `hotel-os-livid.vercel.app`. Do not modify it, merge into main, change production configuration or mutate production data without separate authorization.
- Existing stack: HTML/CSS/JavaScript, TypeScript server functions, Vercel, Supabase PostgreSQL, Paystack; retain existing architecture unless a justified, authorized change is required.
- Supabase project Hotel, reference `ziknstqipzirkkwblwgg`. Vercel project `hotel-os`. Both connections verified, but preview database isolation NOT verified. Do not run write or payment tests against the existing Hotel database. Inspect environment variable names/targets without retrieving secrets. Use isolated data and sandbox credentials.
- Existing commands: `npm test` (Node >=22, `node --experimental-strip-types --test tests/*.test.mjs`), `npm run typecheck` (`tsc --noEmit`). Inspect workflows before running: `tests/live-production-smoke.test.mjs` contains production HTTP read checks enabled on hosted CI. Do not extend these into production write/load checks.
- Existing payment files: `server/public-booking.js`, `server/food-purchases.js`, `server/paystack-webhook.js`, `server/paystack-status.js`, `server/receipt-verification.js`; database migrations in `supabase/migrations/`; guest code in `booking.js`, `food-order.js`, `guest-enquiries.js`, `guest-receipts.js`, `site-shell.js`.
- Known source-level protections: authoritative price calculation, HMAC validation, server-side Paystack verification, transaction reference constraints, room allocation locks, checkout hold expiration and room completion RPC. Source inspection does not verify actual deployed schema or concurrency behavior.
- Known defects/gaps: room and food initialization generate a new reference for each POST; durable request-level idempotency is incomplete. Food verified charge storage and order payment update occur in separate requests. Room initialization may write `initialized` after a competing settlement; verify and guard transitions. Audit unknown-result recovery, refund/chargeback handling, reconciliation and property scope. Existing food checkout requires live payment mode; establish safe test mode on isolated staging before performing real provider integration tests. Do not change production flags to obtain a pass.
- Existing frontend commit changed `booking.js`, `site-shell.js`, `site-shell.css`, `tests/guest-checkout-state.test.mjs`. Five isolated JavaScript harness scenarios passed: stale selection invalidation, stale response rejection, checkout revalidation, concurrent submit guard, recovery from unconfirmed checkout. Full hosted CI, browser visuals, actual database integration and gateway E2E were not established. This is not a complete payment integrity implementation.
- Next authorized development scope: B01–B04, then B05–B10. Start by reading existing tests, mapping cases to code, and reproducing missing behaviors. Add or improve durable server safeguards and tests, with migrations only in an isolated environment. Do not duplicate previously passing tests unnecessarily. Continue to guest requests, catalog, inventory, staff roles, housekeeping, finance, reporting and other enabled modules using the same general test protocol.
- Design continuity: preserve the light/dark guest design, desktop/tablet/mobile navigation, and existing working checkout flows. Do not interpret a mobile navigation modal as permission to move the payment or booking journey into a modal. Prefer dedicated pages for complex operations. Visual acceptance remains outstanding.

## 8. Response format after each engineering increment

1. Scope and actual changes (files, APIs, migrations, invariants).
2. Evidence (commands, test cases passed/failed/skipped, CI URL, commit SHA, environment and deployment target if applicable).
3. Remaining defects and unverified boundaries, severity CRITICAL/HIGH/MEDIUM/LOW with reasoning.
4. Next actionable engineering increment; note blockers without abandoning independent work.

Do not reissue this entire protocol in chat after every task. Use it as the operating contract, execute the requested work, and report concise results.
