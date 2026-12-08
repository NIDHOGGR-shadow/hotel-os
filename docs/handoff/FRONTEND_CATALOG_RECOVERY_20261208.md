# Frontend catalog recovery increment — 2026-12-08
Status: implemented and source-reviewed; hosted tests NOT RUN; not release accepted.

Starting SHA: 601117d347e1bf7c2b989e04d47cf2c6d4b013f2 (release/frontend-completion). Original Agent 01 prompt: docs/agent-prompts/01-frontend-visual-engineering.md at f7a769f568a44198b5cce1ad970d072acb11084a. Preserve prior commits 88c7d724 and 601117d. Scope: frontend only, F1.04/F1.07/F1.08/F2.02. Protocol controls P012, P014, P028, P029, P030, P034, P042, P062, P070, P071 and P075, plus mandatory P001–P003/P007/P008/P011/P050. Full project conformance remains unverified.

Defect: public-property-ui.js emits hotel:property-updated and hotel:property-unavailable on its authoritative catalog reload. public-reviews.js calls HotelGuest.loadCatalog on retry. live-room-catalog.js previously observed only its initial promise and its own retry, so a successful review-triggered refresh could leave rooms and hero photos in the original failed state. A new property result must supersede pending old results; failure must remove stale room actions.

Changes:
- live-room-catalog.js observes the existing property events with its existing version guard and validation. It retains existing home catalog events for downstream photo components, existing retry and price/availability/media validation. Room detail refresh clears stale content during loading.
- tests/public-photos-ui.test.mjs updates obsolete fixed review-copy assertion to verify the current loading/live-status markup, review list, completed-stay link and actual review script; stock-image and other assertions remain.
- tests/public-room-refresh.test.mjs adds three component regressions for cross-component recovery, stale result rejection and failure after previous success. Synthetic fixtures only; no live data.
- No API, backend, database, payment, identity, currency or configuration changes.

Evidence: PASS source review only: property event publishers inspected, exact source replacements checked, legacy event emission and version guard preserved; homepage markup directly inspected against new assertions. Automated component tests, build, typecheck, 25/50/75/100 acceptance checkpoints, responsive/theme and accessibility screenshots, integrated user journeys and physical QR scans: NOT RUN. Direct clone was unavailable (DNS); no local acceptance or GitHub Actions dispatch. Existing workflows target main or chatgpt/guest-experience-20261204; source commit uses [skip ci]. No deliberate deployment; automatic preview behavior not established.

Design evidence: existing design alignment identifies 219 recovered frames of 260; 41 reservation approvals/payment-control originals and separate staff design remain unverified. Library search recovered metadata for Hotel-OS-frontend-combined-v3.patch only; no cumulative patch reapplied. Existing assignment document not present in inspected branch.

Agent 05: integrate this commit after running the new regression suite plus public-photos-ui, frontend-recovery, full regression, real hosted visual/role/contract acceptance on the final combined SHA. On integration, verify that review retry also recovers room cards and actual published hero media; no new provider transaction or application mutation is needed for this check. Do not infer acceptance from source checks.
