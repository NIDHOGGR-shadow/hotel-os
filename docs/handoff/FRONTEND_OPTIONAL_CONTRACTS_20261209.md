# Frontend optional folio and service identity contract completion

Base frontend 4daeacd4309f2b270d14edc14ca2fa40ab99f0e5. Exact reviewed combined backend 17463c81f34b5b2a25b406752f7fb5f584fd1741: api/public-availability.js, api/admin-reconciliation.js, server/folio-payments.js, server/stay-identity.js, server/receipt-verification.js, server/worthkind-identity.js and the registered folio SQL. No backend modifications, environment flag activation, production migration, provider calls or live charges.

- Original authorized My Stay only: server-authoritative collectible folio quote; explicit confirmed checkout; exact attempt UUID persisted in session storage; recovery retains unknown attempts; Stripe return URL scoped to the existing booking credential; validated Stripe URL; current server status before payment claims. Transfer-code guests never receive these controls.
- Signed stay identity: only active stays, request with the original booking credential, validate expected response shape, no signed token in URL/storage, clear displayed data and abort on access loss/refresh. No claim that the browser validates a signature or that the identifier authorizes fulfillment. Existing legacy receipts remain available.
- Staff receipt scanner: strict signed-token shape and legacy reference validation, signed verification POST with action verify (read-only verification), separate explicitly confirmed redeem POST with action redeem, exact lookup and resolved reference matching, food workflow version. Never sends signed token as a query string or automatically redeems a scan.
- Food receipt: prefer valid optional signed food identity QR returned by the real API, retain original receipt reference and fallback QR.
- Finance: scoped owner/manager/accountant folio list and exact-reference current provider audit. Recorded and current states remain distinct from historical room/food totals. Service charge approval and refunds remain existing server/operational workflows; no arbitrary amounts or irreversible controls introduced.

Source wiring handles older standalone frontend preview backends by reporting unavailable rather than inventing records. Release requires importing this exact frontend source group into the combined candidate and re-running combined acceptance; disabled optional services remain disabled until real property and provider verification. No new design work; remaining missing source frames and physical phone tests deferred by owner. Controlled regression tests do not certify real authentication, provider settlement or physical cameras.

## Hosted execution and handoff evidence

Exact source tested: 48626ee40b522fd767dd1454e5847c7bcca36a19, tree 5374d01f3fc1114d508bf856dfcde7cfe7d12f52. GitHub hosted run [48213713766](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/48213713766), job 147996101339, completed success. Public repository verified; standard ubuntu-24.04 runner, no larger runner, no secrets, no Docker, no production smoke or deployment step. Actual locked npm ci, focused regression 9/9, full isolated Node suite 856/856 (includes the nine focused cases; excludes two production smoke tests), typecheck and static build all passed. The two production read-only smoke cases were separately passed previously on main, not on this changed source. No additional paid runner created. GitHub emitted non-failing Node 20 action runtime deprecation and punycode warnings.

At integration snapshot 98f515b4a0d4e313b8c42639262254fd5658a910, each of the ten application/test changes relative to 4daeacd4309f2b270d14edc14ca2fa40ab99f0e5 was a clean exact import (no overlapping edits). Import these ten exact blobs together, not the frontend-only workflow configuration:

| Path | Exact Git blob |
|---|---|
| admin-reconciliation.html | f5b7df7d3f79e414b83bf98bdeef7d1b4aa93af4 |
| food-receipt.js | fef8d099cb0976e091136bf166a80fe84e721e7a |
| guest-stay-extras.js | a31832cce2ad60e3682a7c66dc78d5db81bbbd69 |
| guest-stay.js | 10d47da0e70189a9d8a08731fdf44b0eab87634f |
| manage-finance.js | 8858d7faffbe4e680fdb9686beaa816ede6c15d7 |
| manage.html | 963e50bc434658c9f20afbfc380c1f76a0904d8f |
| staff-folio-finance.js | 3df94afeb307502f316835b47f12339c71265823 |
| staff-receipt.js | e711b1051cf46cfe5d46acdf6ba9e60f7f6d3b51 |
| stay.html | 334a84e931d63b4d3f1ee1e66a690ef854381fed |
| tests/frontend-optional-contracts.test.mjs | 25e90a4b5debd057ae5099daa6b9cde2ee198711 |

Existing integrated backend and newer inventory queue changes must be preserved. Agent 05/06 should repeat exact candidate regression and authenticated browser acceptance. This frontend test proves request/response handling in controlled JS harnesses and existing regression, not that service identity credentials, folio payments, physical QR cameras, or actual authenticated hosted journeys work in the combined production system. No production flag or main branch was changed by this workstream. Normal branch push can trigger the repository's configured Vercel preview build. No claim of an approved production release.
