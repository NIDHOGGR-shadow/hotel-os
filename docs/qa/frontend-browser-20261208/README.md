# Hotel OS frontend hosted static browser acceptance — 2026-12-08

Tested source: `c2be7f2cfaa567d7bed7e96448c44eac9c7969ba` (documentation-only successor to tested implementation `27e94e3fb4dfdca654da08e5ea8f9f12e8235901`). Previous regression evidence: ../../handoff/FRONTEND_HOSTED_REGRESSION_20261208.md.

## Execution and scope

- Vercel isolated QA project, session `sbx_JDUy1CntAYQl7phtVO8VcejoodcN`, command `cmd_628c9dae8b594e9cb6ce8e15ea01`. Standard Playwright Chromium 143.0.7499.4; playwright-core 1.57.0, Ubuntu 26.04.1 LTS with necessary native dependencies installed inside the ephemeral runner.
- Exact Git checkout and static build were used. The browser exercised the built application in the hosted QA VM, with external requests blocked and API reads returning explicit HTTP 503 to exercise unavailable-service layouts; no fabricated successful API responses, real guest records, provider transactions, or production mutations.
- 18 routes × 4 viewport widths (320, 390, 834, 1440) × 2 browser color preferences (light/dark), reduced motion enabled. Each case checks HTTP 200 for the page, one visible main landmark, at least one visible h1, no document-level horizontal overflow, the expected theme where the application sets a theme attribute, and the keyboard skip link as first focus and activation to main wherever present.
- 144/144 cases passed; zero uncaught page errors. This is a limited static browser matrix, not a real authenticated integration or accessibility certification. No complete contrast, assistive technology, all dialog or touch interaction, populated catalog, or visual reference parity acceptance is claimed.
- Six genuine 390px browser screenshots captured and visually inspected: home, booking, staff sign-in unavailable state, both color preferences. Screenshots were taken after keyboard bypass activation, so a staff main focus outline is expected.
- Runner was explicitly stopped and confirmed stopped (253173 ms wall duration, 32211 ms active CPU, 1 vCPU, 2 GB, nonpersistent). Existing Vercel resource usage was incurred; actual cost not established. No GitHub Actions dispatch, plan upgrade, production promotion, deployment protection changes, or backend changes.

## Matrix

| Browser preference | 320 | 390 | 834 | 1440 |
| --- | ---: | ---: | ---: | ---: |
| Light | 18/18 | 18/18 | 18/18 | 18/18 |
| Dark | 18/18 | 18/18 | 18/18 | 18/18 |

Routes: /, /about.html, /rooms.html, /room-details.html, /book.html, /dining.html, /events.html, /experiences.html, /services.html, /offers.html, /gallery.html, /contact.html, /stay.html, /receipts.html, /support.html, /food-receipt.html, /payment-callback.html, /admin.

## Evidence files

- [Per-case result JSON (gzip)](report.json.gz) SHA-256 dfc410bc5ebaff912dbbf0051744abfdd3ce28881e0f70e229b0436b64dc49ba.
- [Executed browser script (gzip)](qa.mjs.gz) SHA-256 63acfe7b59e3c0cf4f191d77e4c96a27ad5882b76c45a25fc4ee194f370141a6. Decompress before inspecting or rerunning.
- [Home light](light-390-home.jpg) — b32208c05f75fb769c9f882621a2a9b3fe57116f17bee187227c8bc1b8cc4c28.
- [Home dark](dark-390-home.jpg) — e150f884efdb33da044ef7174b8dfb8b37c3e6870f9ad251fb99c5ff85243ff3.
- [Booking light](light-390-book.jpg) — 6439dc577b07908840b602ba7591689eba10c2961d9a4048d7cda9a5152e45c9.
- [Booking dark](dark-390-book.jpg) — 2a0dd87517b887ad7d0d9bfa7965e48d317ea578e3ed239b8355b6b0a53ef3a6.
- [Staff light](light-390-staff.jpg) — 40ebc5af7c170266f47e1c947006cbe30491310f4b71cee0421c018828e3bee6.
- [Staff dark](dark-390-staff.jpg) — 19c40d5214f23eaf165fb8d6f0be51e44f6f920b9102dc5272c539c23bfb6d41.

## Release boundary

Earlier hosted regression: 839 pass, 0 fail, 2 skipped; build and typecheck pass for the same implementation. Latest integrated candidate at evidence preparation `5228569c8ceeda989f502cdc86e7162d0bc00743`; the prior integration snapshot `1aa35bc89e8e9e5e9d83baf574d69848e0d2f02a` contained all 31 frontend source/test files exactly. Do not infer acceptance of subsequent combined commits from this isolated frontend check. Remaining full release gates are real authenticated guest/staff/owner journeys on the exact integrated candidate, deployment protection access via approved credentials, visual comparison against unavailable original references, full accessibility review, and physical QR device/provider checks where applicable. Source branch is not a production release.