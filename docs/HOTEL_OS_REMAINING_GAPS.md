# Hotel OS remaining frontend, backend and infrastructure gaps

**Checked:** 7 December 2026
**Frontend branch reviewed:** `codex/hotel-os-frontend` through `31d7aa9`
**Latest department operations handoff reviewed:** `codex/workstream-3-department-operations` at `5dc5ac7`
**Backend/infrastructure proposal reviewed:** `codex/backend-infrastructure` at `e23c029`
**Release status:** not release-ready; sales remain paused.

This is a source and handoff review, not a new visual or production acceptance. The frontend branch is published separately from the newer department operations branch. The latter has substantial changes and removes or restructures many files from this frontend branch, so it needs a deliberate integration review before either branch can be treated as the combined release candidate.

## Frontend change in this continuation

The standalone homepage now has a keyboard-visible “Skip to main content” link, its main landmark can receive focus as the skip target, the hero section is named by its heading, and the mobile navigation button exposes its controlled menu and updates its accessible name and expanded state as it opens and closes. These changes improve keyboard and screen reader use without depending on backend work. They do not replace route-wide or assistive-technology acceptance.

## Frontend work still open

| Area | What remains | Evidence / dependency |
|---|---|---|
| Visual parity | Compare the implemented public, guest and staff routes with the 260 mapped frames; close layout, type, spacing, image crop and interaction-state differences. | `docs/DESIGN_ALIGNMENT_TASK5.md` records 219 identifiable visual frames and 41 missing Reservation Approvals and Payment Control frames. The uploaded handoff sheets are text-export previews, not individual rendered frames. Staff/department-specific visual designs were not verified. |
| Responsive and theme acceptance | Review the supported 390, 834 and 1440 px layouts and light/dark variants, including intermediate widths, mobile landscape, zoom and reduced motion. | Frontend completion matrix F6.03; latest engineering handoff says full browser/device checks remain open. Existing previous-run evidence does not verify current branch `64df14b`. |
| Accessibility acceptance | Keyboard and focus order, screen reader names and status, contrast, validation errors, loading/empty/error states and recovery need route-by-route review. | Frontend completion matrix F6.04/F6.05. Source includes accessibility semantics, but this is not a full assistive-technology review. |
| Authenticated hotel acceptance | Run the main guest, front desk, department, manager and owner journeys against the current candidate and property-scoped data. | Engineering handoff explicitly leaves authenticated hotel-user acceptance open. No current authenticated acceptance is recorded for the frontend branch. |
| Public reviews | Published, moderated reviews and ratings are not exposed as a public feature. | Frontend matrix F1.08/F5.06; requires consent, publication and moderation contracts. Private feedback must stay private. |
| Property-specific experience | Property hero/branding, contact data and listed services depend on a valid property profile and real published media. | Frontend matrix F1.02/F1.06/F5.03/F5.04. The UI can display configured data, but property settings and real photography still need operator setup and acceptance. Do not use the supplied illustrative asset pack as genuine property photography. |
| Currency and checkout capabilities | The browser cannot safely present currencies or payment choices beyond the backend's authoritative property/currency/provider contracts. | Frontend matrix F2.04/F2.05/F5.07. Existing server contract supports configured paths; multi-currency management and provider eligibility remain backend/operator work. |
| Staff role screens | Security/duty workflows and specialist spa/recreation operations have no approved role or domain contract. | Frontend matrix F4.07/F4.08. Generic configured facility appointments exist; dedicated specialist and security interfaces need backend authorization and state contracts first. |
| End-to-end verification | Current route/state coverage needs a fresh browser pass on the exact integration candidate, with evidence for viewport, theme, role and state. | The handoff says no new full browser matrix or visual parity pass is recorded. Do not reuse screenshots from another commit as proof. |

## Backend and infrastructure gaps

| Area | What remains | Current evidence / constraint |
|---|---|---|
| Branch integration | Combine the current frontend branch with newer guest identity and department operations work, resolve changes against the latest source, then verify the combined tree. | A trial cherry-pick of frontend commit `64df14b` onto backend/infrastructure `e23c029` conflicted in 13 UI/test files, including modify/delete conflicts for `public-catalog-ui.js`, `public-photos.js` and its test. The trial was aborted; both published source branches remain intact. Apply the user-facing improvements against the new tree with code review and exact candidate acceptance. |
| Hotel privacy policy and access revocation | Approve retention/export/deletion operating policy and complete server-side revocation/rotation for same-tab guest access. | Latest engineering handoff lists these as open. Local browser expiration or clearing a code is not server revocation. |
| Folio and finance | Integrate room, food and service charges and payments into a complete folio; define tax/adjustment rules, statements, corrections, posting, daily close, refunds and reconciliation. | Latest handoff identifies integrated folio, finance posting/daily close and reconciliation as partial/open. |
| Notifications and handoffs | Add reliable guest/staff notifications and complete independent handoff delivery and exception workflows. | Department operations records confirmations, but does not send email/message notifications. Several department handoffs and front desk exceptions remain partial. |
| Provider acceptance | Confirm provider account/currency eligibility, callbacks/signing, merchant configuration, ambiguous initialization recovery and operator reconciliation. | No sandbox or live transaction acceptance is recorded; payment flags remain off. Do not activate live checkout or perform financial actions as development work. |
| Private-schema RLS finding | Review intended access to `hotel_private.owner_invites`, `hotel_private.staff_invites` and `hotel_private.reservation_policy_snapshots`, then choose a policy-safe remediation. | Latest handoff reports a critical Supabase Advisor `rls_disabled` finding. Generic enable-RLS SQL was intentionally not applied without reviewing function access. |
| Preview deployment capacity | Confirm that the new 12-entry routing layout deploys and works on an isolated preview. | Backend/infrastructure branch `e23c029` consolidates `/api/health` into the availability dispatcher to meet the 12-function Hobby limit and disables automatic deployment for that proposal. Its recorded preview build had failed before the consolidation; no post-change preview was deployed. |
| Private schema review | Complete policy-safe review of private invitation/policy tables and recorded RLS advisor findings. | The backend/infrastructure handoff says the tables are not directly granted to `anon` or `authenticated`; no exposure or safe policy change was established. Further verification remains open, so the old generic RLS finding is not described as a confirmed exploit. |
| Isolated acceptance | Continue hosted disposable-PostgreSQL/CI coverage and record authenticated hotel acceptance and browser evidence for the exact combined commit. | The latest cited department CI passed 646 regression checks and 47 PostgreSQL checks, but that does not close live configuration, hotel acceptance, accessibility or visual parity. |

## Already implemented in newer published work

Do not reopen these as missing features without new contrary evidence: guest rescheduling requests with price quotes and exact-price consent; staff approval while retaining the original booking until replacement confirmation; property-local event/facility availability with explicit confirmation, capacity controls and exception/resume/completion; and the broader guest identity/privacy lifecycle. Their implementation and hosted checks are recorded in the latest engineering handoff on the department operations branch. The remaining gaps are integration, operator policy/acceptance, visual/accessibility review and the infrastructure findings above.

## Next frontend sequence

1. Integrate current guest-facing improvements with the latest published branch on an isolated candidate, resolving each route against the newer server and role contracts.
2. Run the visual pass against the mapped design frames at mobile, tablet and desktop sizes and both available themes; record route, state, viewport and exact commit for each result.
3. Finish the public and staff error/empty/permission/recovery states, then complete keyboard and screen-reader review.
4. Keep property-specific features and department controls hidden or clearly unavailable until the actual property/backend contract supports them.
5. Revisit backend and infrastructure rows after the owner/operator or platform changes land; update this register from source and hosted evidence rather than assumption.

No production environment, live payment, real guest data, deployment or database was accessed for this review.
