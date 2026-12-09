# Integrated appearance and authorization checkpoint — 9 December 2026

## Exact integration scope
Imported six clean upstream blobs from frontend 713651b12abeca8e2fb415961d877ba99c7d2ba5 relative to 5a72b3263e4e27b0ad495ed255ce10ca7e4c5578 into integrated baseline 525300c5f08f58bd1f150c30f79a737c5a29850d. No concurrent overlapping edits, no backend replacement. Graphite default, explicit stored theme choices, theme-specific interaction colors, and the real browser regression are now in the combined candidate. Source frontend hosted run 48215665396 passed 859 isolated regressions and 21 actual browser checks. Re-run on this combined source required.

## Actual managed database security evidence
Read-only schema inspection of the Hotel project (34 public relations) and isolated managed QA (54 public relations):
- No public ordinary/partitioned table lacks RLS.
- No publicly exposed non-invoker view detected.
- No non-extension public SECURITY DEFINER function executable by anon.
- No public definer function missing an explicit search_path.
- No literal true USING or WITH CHECK policy detected in public/storage.
- Hotel project has 28 authenticated-executable definer functions; managed QA has 72. Counts are not a complete privilege review or proof that Hotel project is current.

Executed the exact new tests/sql/rpc-authorization-boundary.sql blob 3f7d2f62514119b9171789ce1b42e90728e51510 on isolated managed QA slexgiqzikirwkhnidoy after verifying 75 history entries, zero properties, zero auth.users, zero staff memberships and zero Storage objects. Actual PostgreSQL role and JWT claim boundary fixture. The initial broad test denied 195/216; 18 cases used invalid inputs or missing maintenance records, and 3 shift-list calls correctly returned a result set rather than throwing. Reviewed the seven function bodies, supplied valid inputs and populated targeted maintenance, enquiry, service arrangement, food purchase and private shift records. A positive owner control confirmed the private shift record was actually present. All 216 cases then passed: 72 RPCs x three unauthorized contexts (no membership, other-property owner, inactive membership). Explicit insufficient privilege, false membership/invitation claim, or empty authorized-filtered shift list required. Every individual probe and all fixture writes rolled back; cleanup checked inside fixture. Synthetic finance evidence was confined to rollback-only SQL; no provider activity.

## Boundaries
This is broad managed PostgreSQL authorization verification, not a real Auth HTTP/JWT issuance or Storage-byte integration test. Some generic RPC probes use absent resource IDs; the fixture supplies real targeted records for the functions needing them, and prior role-specific positive/negative fixtures remain necessary. Do not interpret advisor warning counts as proven vulnerabilities or claim all role-specific business rules or security risks are exhausted. No production database changes, live payments, signed identity activation, production promotion, or new paid infrastructure. Actual combined authenticated API/browser journeys, managed backup recovery, provider acceptance and production compatibility remain required. Standard public Linux workflow runs combined regression, browser checks and native PostgreSQL fixtures; results must be recorded separately against exact source.
