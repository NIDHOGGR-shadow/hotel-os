# Frontend regression: remaining production smoke checks — 2026-12-08

User explicitly requested execution of the two previously skipped read-only production smoke tests. The earlier frontend candidate regression for `42a6f3c5b40c1625f44d55c3a432c0f1dd1edd00` ran 849 tests: 847 passed, 0 failed, 2 deliberately skipped (see FRONTEND_SCANNER_20261208.md). This increment changes the test opt-in gate, not application code.

## Verified execution

Isolated hosted Vercel QA project, ephemeral session `sbx_88cz6NrEbThvy7GKtEy46utnCxl1`, command `cmd_dea785c7e3634598a0df484cf754`. Exact frontend parent checkout; smoke test file modified and verified before commit. Tested file Git blob `ce8757f63dc3a4a383ba829b8e815930aaf17593`.

- Default `node --test tests/live-production-smoke.test.mjs`: both tests correctly skipped, preserving normal non-production regression behavior.
- Explicit `HOTEL_OS_RUN_LIVE_SMOKE=1 node --test tests/live-production-smoke.test.mjs`: 2 tests, 2 passed, 0 failed, 0 skipped, 0 cancelled, 0 todo; 3059.229468 ms total duration; command exit 0.
- Live availability: HTTP 200; four configured room types returned for a future one-night stay; all existing identifier, uniqueness, name, inventory, price and capacity assertions passed.
- Safe checkout readiness: real readiness and test readiness GETs both passed; existing test product amount and mode contract passed; unauthenticated finance returned HTTP 403 without records or accessToken; credential-pattern absence assertion passed. No payment was initiated, no hold was created, no staff records retrieved and no data mutation intentionally requested.
- `git diff --check`: PASS.
- The opt-in preserves the original automatic main-push CI gate; no GitHub Actions environment was impersonated, no CI was dispatched, and no deployment protection was changed. The assertion message for credential leakage no longer echoes the full response.

## Target and evidence boundary

The read-only tests target https://hotel-os-livid.vercel.app, whose production deployment was verified as READY, `dpl_14uLkY77TTACcqL9pq2gm3MEj3zj`, main commit `0e9262d6ceb40dd6a49a14413dd23b58235b94b2`. This is NOT the frontend candidate preview. Candidate `42a6f3c5b40c1625f44d55c3a432c0f1dd1edd00` separately had READY preview `dpl_2S4H3PWsPsWPrcS9NoWi8gnREA8h`, https://hotel-fru8sgpsh-eniolasanya37-1362.vercel.app.

Across the prior full regression and this separately executed smoke run, all 849 original test cases now have passing results (847 prior, 2 new). Not a single fresh 849-test run on the integrated candidate and not production approval. No assertion changes weaken the tested contracts. Real authenticated guest, staff and owner journeys, original design parity, and physical device camera scanning are not certified by these two checks. Existing hosted resource usage incurred; actual cost not established. No production promotion, plan upgrade, provider charge or backend change.

