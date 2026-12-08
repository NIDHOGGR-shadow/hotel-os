# Hotel OS frontend hosted regression — 2026-12-08

Tested source: `27e94e3fb4dfdca654da08e5ea8f9f12e8235901` on `release/frontend-completion`. No application code changes in this evidence-only commit.

## Executed checks

- Hosted Vercel isolated QA session `sbx_vUUguv1aAJXHmJJbH51hGZJZUM33`, 1 vCPU, 2 GB, 300-second timeout, nonpersistent. Cloned the exact frontend commit; no Docker or GitHub Actions dispatch.
- `npm test` (command `cmd_6df40e4cb3194fcab1ce7721a7aa`): 841 tests, 839 passed, 0 failed, 2 skipped, 0 cancelled, 0 todo. Duration 11534.279579 ms. Skipped tests are deployed production live availability and safe checkout readiness without exposed payment credentials. These are not passes.
- `npm run build` and TypeScript 5.8.3 `tsc --noEmit` (command `cmd_25dfabebfa8340cd9c2b2c9ba248`): PASS; command exit 0, explicit BUILD_PASS and TYPECHECK_PASS.
- Preview deployment `hotel-c1ov92ark-eniolasanya37-1362.vercel.app` previously reported READY for the tested SHA. Attempted hosted HTTP access reached Vercel SSO (302); CLI authentication and Vercel OIDC token were unavailable in the QA runner. Did not disable or change deployment protection.
- Playwright Chromium 1.57.0 initially failed due to unsupported Ubuntu version and missing shared libraries. Bundled Chromium 143.0.0 successfully launched. Static cloud browser route/theme matrix did not complete (browser context error, subsequent retry produced no result before the session deadline). Do not count browser, visual, or integrated acceptance as passed.
- Runner stopped and confirmed stopped. No production data or payment actions, no deployment protection changes, no GitHub Actions runs initiated. Existing cloud resource usage was bounded; actual billing was not established.

## Release handoff

The frontend code at the tested SHA passes the full executed regression suite and build/typecheck. The evidence commit changes documentation only. Agent 05 must integrate the frontend with backend, payments/identity and international contracts; the observed integrated candidate `1aa35bc89e8e9e5e9d83baf574d69848e0d2f02a` was diverged from this frontend head (merge base `624518f4a3f36e57d461d25952ca99fe97c0ea1e`), not verified to contain the entire tested tree.

Outstanding acceptance: authorized access to the exact protected integrated preview; complete visual and responsive/appearance/browser/accessibility checks; authenticated guest, staff and owner journeys; missing original design frames; actual provider and hardware QR acceptance as applicable. No new full-assignment percentage or release approval is claimed. Do not promote the preview on this evidence alone.
