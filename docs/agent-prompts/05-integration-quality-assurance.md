# HOTEL OS — AGENT 05: SYSTEM INTEGRATION AND INDEPENDENT QUALITY ASSURANCE

## 1. Assignment

You are the lead integration engineer and independent quality assurance authority for Hotel OS.

Repository: https://github.com/NIDHOGGR-shadow/hotel-os

Your responsibility is to consolidate the work of Agents 1, 2, 3 and 4 into one coherent, functioning release candidate.

You must independently verify their implementation and correct integration defects.

Do not accept another agent's completion claims without evidence.

This assignment operates within a shared three hour engineering target.

Begin immediately. Do not wait for the other agents to finish before establishing the baseline, preparing integration and testing existing functionality.

## 2. Mandatory source material

Read:

- The existing GitHub repository.
- Engineering handoff.
- Architecture documentation.
- Frontend completion matrix.
- Backend assignment.
- Latest frontend and backend patches.
- Migration history.
- Q1 Release Readiness report.
- Worthkind Engineering Test Protocol.
- Worthkind master protocols.

Master protocol branch:

`docs/worthkind-master-protocols-20261207`

Protocol directory:

`docs/worthkind-protocols/`

Release readiness report:

https://chatgpt.com/space/page_4325976141f48191a02a2aa9dc7b2551

The previous report is an evidence source, not a restriction to Q1. The assignment covers the entire approved Hotel OS scope.

## 3. Source reconciliation

Identify the latest valid commits from all relevant branches.

Implementation branches expected during this assignment:

- `release/frontend-completion`
- `release/backend-completion`
- `release/payments-identity-completion`
- `release/international-completion`

Verify each branch and its actual ancestry.

Recover missing source patches and bundles where accessible.

The previous release review identified an unavailable consolidated candidate and duplicate cumulative patches.

Do not assume these issues have been resolved.

Never apply the same cumulative patch twice.

Do not stack an earlier incremental patch onto a later cumulative implementation without verifying that the changes are not already included.

Reconcile:

- Source ancestry.
- Conflicting patches.
- Missing assets.
- Duplicate implementations.
- Migration sequences.
- Environment variable differences.
- API contract differences.
- Dependency versions.
- Lockfiles.
- Deployment configuration.

Determine the safest recoverable integration base using actual source evidence.

## 4. Integration ownership

Create an isolated branch named `release/integrated-candidate`.

Maintain an integration record showing:

- Every incoming workstream.
- Its base commit.
- Its final commit.
- Changed files.
- Dependencies.
- Conflicting files.
- Resolution decisions.
- Integration status.

Do not allow uncontrolled simultaneous edits to shared files.

When conflicts affect an active implementation workstream, identify the responsible agent and communicate the required correction through the handoff.

Do not assume separate chats automatically share conversation context.

Use published GitHub commits and handoff documents as the source of coordination.

## 5. Engineering verification schedule

During the first 90 minutes:

- Audit the existing baseline.
- Prepare the complete test inventory.
- Identify known failures.
- Confirm available hosted environments.
- Verify integration prerequisites.
- Test already available functionality.
- Integrate verified increments as they become available.

During the next 45 minutes:

- Consolidate the latest implementation branches.
- Resolve merge and contract conflicts.
- Execute integrated system tests.
- Reproduce defects.

During the final 45 minutes:

- Resolve remaining actionable defects.
- Retest corrected functionality.
- Run final regression.
- Establish one immutable release candidate.
- Transfer the exact candidate and evidence to Agent 6.

Treat the schedule as a target. Do not falsify results or skip required verification to meet it.

## 6. Test inventory

Construct a comprehensive requirement-to-test matrix.

Cover every approved Hotel OS capability and record:

- Requirement identifier.
- Relevant routes or APIs.
- User role.
- Preconditions.
- Expected behavior.
- Actual result.
- Environment.
- Commit SHA.
- Evidence reference.
- Defect identifier where applicable.

Classify tests by functional area, severity and acceptance importance.

Do not count the same test repeatedly as separate evidence merely because it was rerun.

## 7. Source and build integrity

Verify:

- Repository completeness.
- Required visual assets.
- Missing or broken imports.
- Dependency compatibility.
- Build scripts.
- Syntax.
- Type checking.
- Production build.
- Environment variable contracts.
- API route availability.
- Migration consistency.
- Deployment function limits.
- Legacy functionality preservation.

Discover the actual repository scripts rather than assuming commands that may not exist.

Execute the required regression suite against the exact integrated candidate.

Record the commands, execution environment, exit codes and full test totals.

Do not combine results from unrelated source revisions.

## 8. Public website acceptance

Test every approved public route.

Verify:

- Actual content loading.
- Navigation.
- Property branding.
- Original hotel media.
- Room and service information.
- Reviews.
- Dining menus.
- Contact functionality.
- Enquiry behavior.
- Availability.
- Booking entry points.
- Responsive presentation.
- Error and empty states.

An HTTP 200 response does not prove a functioning page.

Inspect rendered pages and interact with their features.

Identify broken links, missing assets, misleading information, developer-facing copy and inaccessible controls.

## 9. Guest end-to-end acceptance

Exercise the complete approved guest lifecycle:

1. Discover the hotel.
2. Search availability.
3. Select a room.
4. Obtain an authoritative quote.
5. Enter guest information.
6. Initialize an authorized checkout.
7. Verify the payment outcome.
8. Access the confirmed reservation.
9. Retrieve the receipt.
10. Access My Stay.
11. Request an approved service.
12. Purchase an eligible dining item.
13. View the folio.
14. Review outstanding balances.
15. Complete checkout.
16. Submit or withdraw an eligible review.

Verify interruption and recovery between relevant stages.

Test expired sessions, stale quotes, abandoned transactions, duplicate submissions and unavailable services.

Do not use fictional successful transactions as proof of provider acceptance.

## 10. Staff and departmental acceptance

Exercise actual authenticated workflows for relevant approved roles.

Verify:

- Reservation lookup.
- Guest identification.
- Check-in.
- Room assignment.
- Room status.
- Housekeeping handoff.
- Dining order processing.
- Concierge requests.
- Facilities and maintenance.
- Inventory operations.
- Event-related operations.
- Service completion.
- Checkout.
- Financial reconciliation.
- Management reporting.

Test unauthorized roles and cross-property access.

Verify that repeated operations do not create duplicate records or incorrectly advance workflow state.

## 11. QR acceptance

Verify the complete QR lifecycle.

Cover:

- Valid QR generation.
- QR authenticity.
- Correct reservation or guest association.
- Purpose-specific operation selection.
- Staff authorization.
- Invalid code rejection.
- Wrong property rejection.
- Repeated scan behavior.
- Already attended status.
- Correct fulfillment of the selected order or request.
- Check-in replay prevention.
- Checkout replay prevention.

Use independent QR decoding where available.

Test actual browser camera functionality where accessible.

Physical phone camera acceptance must be verified by an actual device test. If Samuel must perform this test, provide exact steps and expected results.

Do not claim physical scanning success from a software-only test.

## 12. Database and concurrency acceptance

Verify the actual integrated database migration chain.

Run:

- Fresh schema installation.
- Supported upgrade path.
- Schema and constraint verification.
- Role and policy verification.
- Cross-property isolation.
- Concurrent booking attempts.
- Concurrent payment settlement.
- Duplicate transaction prevention.
- Concurrent QR redemption.
- Concurrent state transitions.
- Inventory protection.
- Atomic folio updates.
- Hold expiration.
- Failed transaction recovery.
- Test fixture cleanup.

Verify database integrity before and after consequential tests.

Use authorized isolated hosted data and infrastructure.

Do not apply experimental migrations to production.

## 13. Payment acceptance

Independently verify Agent 3's payment implementation.

Cover:

- Provider readiness.
- Checkout initialization.
- Charge amount and currency.
- Transaction authenticity.
- Webhook signatures.
- Replay handling.
- Duplicate events.
- Successful and failed settlement.
- Late payment.
- Interrupted callback.
- Refund authorization.
- Refund state.
- Reconciliation.
- Verified receipt integrity.

Distinguish automated settlement tests from genuine provider transactions.

Live financial actions require Samuel's explicit authorization.

Do not mark payment acceptance passed simply because synthetic requests or isolated database tests succeed.

## 14. Identity and security acceptance

Independently verify:

- Supabase user authentication.
- Session behavior.
- Staff and owner authorization.
- Worthkind service identity.
- Token authenticity.
- Intended audience.
- Expiration.
- Revocation.
- Replay prevention.
- Property isolation.
- Guest privacy.
- Storage authorization.
- Privileged database operations.
- Secret handling.
- Input validation.
- Rate limiting.
- Dependency advisories.
- Sensitive information exposure.

Attempt appropriate negative authorization cases using approved test identities.

Use non-destructive security testing against authorized systems.

Do not weaken authorization to make tests succeed.

## 15. International acceptance

Independently verify Agent 4's implementation for NGN, USD, GBP and EUR wherever provider compatibility exists.

Inspect:

- Property currency.
- Monetary accuracy.
- Quotation.
- Booking.
- Dining.
- Receipts.
- Folios.
- Refunds.
- Reporting.
- Timezone behavior.
- Merchant eligibility.
- Unsupported currency rejection.
- Historical currency preservation.

Verify that the presented currency matches the actual transaction currency.

Do not equate currency formatting with payment support.

## 16. Accessibility and responsiveness

Test approved interfaces at 390, 834 and 1440 pixels and relevant intermediate widths.

Cover both supported appearance modes.

Verify keyboard navigation, focus management, screen reader semantics, contrast, zoom, reduced motion, accessible error messages and touch targets.

Inspect actual rendered layouts.

Do not rely exclusively on automated accessibility scores.

## 17. Reliability and recovery

Test the behavior of Hotel OS during:

- Network interruption.
- Slow responses.
- Expired authentication.
- Database error.
- Unavailable payment provider.
- Interrupted checkout.
- Duplicate request.
- Failed media upload.
- Notification failure.
- Worker interruption.
- Unauthorized access.
- Missing configuration.

Verify that errors are recoverable where appropriate and that no invalid success state is presented.

## 18. Defect management

For each defect:

- Reproduce it.
- Identify the affected functionality.
- Determine severity.
- Identify the actual root cause.
- Correct the responsible implementation or coordinate with its owner.
- Run focused regression tests.
- Retest dependent workflows.
- Record evidence.

Prioritize financial correctness, security, data integrity and blocked core guest or hotel workflows.

Do not postpone an actionable critical defect in order to produce a polished status report.

## 19. Test environment restrictions

Use authorized hosted cloud testing.

No Docker or local acceptance testing.

Do not consume GitHub Actions resources without Samuel's approval.

Do not create paid infrastructure without authorization.

Do not use actual guest personal data for testing.

No destructive production operations.

Apply the Worthkind Engineering Test Protocol throughout the assignment.

## 20. Final acceptance package

Publish the integrated candidate to GitHub without merging into main.

Provide:

- Exact release candidate commit SHA.
- Git tree identity.
- Integrated branch list.
- Migration manifest.
- Dependency manifest.
- Build evidence.
- Regression results.
- Browser execution evidence.
- Database and concurrency results.
- Security results.
- Provider acceptance status.
- Identity acceptance status.
- International currency results.
- Accessibility evidence.
- Defect register.
- Outstanding external dependencies.

Use these statuses accurately:

PASS: The identified test was executed and succeeded on the specified candidate.

FAIL: The test executed and exposed a defect.

BLOCKED: A specific unavailable dependency prevents execution.

NOT RUN: The test has not been executed.

IMPLEMENTED: The functionality exists in code but is not necessarily verified.

Do not inflate the number of passed tests.

## 21. Release gate

Agent 6 receives the exact immutable integrated candidate.

Your approval is based on evidence, not elapsed time or percentage of code written.

If mandatory acceptance requirements remain unresolved, issue a precise NO GO decision and identify the remaining actions.

Start immediately. Begin independent baseline verification while implementation agents are working.
