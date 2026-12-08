# Final frontend browser increment — 2026-12-08

Base: `f6fb41e880cc335021494bf7071806407f6fb5a1`. Changed application file: site-shell.css, verified hosted Git blob `2bb8a9a097ec26d2016c1cb8a8abc58f7833f506`. Scoped linen-theme contrast correction: automated axe WCAG checks detected two small accent labels on a #ede8df surface at 4.27:1, below 4.5:1; darker #6F512B accent resolves the reported failures without changing graphite/pearl or unrelated layouts.

## Executed evidence

Hosted isolated Vercel runner `sbx_EvIwYupZHoaSlV5G56FKfqQ4Yndy`, Chromium 143 / Playwright Core 1.57.0 / axe-core 4.11.1. Clean locked install, static build and typecheck before the browser audit. Rebuilt after the CSS correction; git diff whitespace PASS. The final exact CSS tree passed 36 browser axe checks across 18 public/staff-entry routes and light/dark browser preferences at 390px; zero reported WCAG 2 A/AA and 2.1 AA violations and zero uncaught page errors. Earlier 144 layout matrix is separately recorded in docs/qa/frontend-browser-20261208; it is not a fresh execution on the revised CSS.

Camera: Chromium's controlled 640x480 video input contains the actual production QR encoder's synthetic food receipt. The built staff page loads the actual same-origin locked software decoder; browser getUserMedia, video playback, frame capture and decoding recovered the expected exact receipt reference. Camera tracks are stopped afterward. This is a real browser decoding pipeline with controlled camera input, NOT a physical phone test or authenticated redemption acceptance. No API success was fabricated. Network blocked outside the isolated static server; API reads explicitly returned HTTP 503. No writes, real guests, provider operations or production promotion.

Final Node regression: 849 total, 847 passed, 0 failed, 2 skipped (the explicit read-only production smoke gate remains opt-in; these same two checks passed on the actual main deployment in FRONTEND_LIVE_SMOKE_20261208.md). No CI dispatch. Full authenticated role workflows, full individual design-frame parity, actual iOS/Android camera acceptance and complete integrated-release acceptance remain open. Do not equate automated axe results with complete WCAG or assistive-technology certification. No production or backend changes. Bounded existing hosted runner resource usage incurred; actual cost unconfirmed.

## Artifacts

- [Executed browser harness (gzip)](final-qa.mjs.gz), compressed SHA-256 8bc79b50add7d14f6b1109b65962f3ceebb8e9c58b12f8f9628ed654981605a5; original SHA-256 80563b500cbb874ec496b0874009ad48eac1db9382941efbe4c4609927f633c2.
- [Final per-route results (gzip)](final-results.json.gz), compressed SHA-256 a88e6dd061b2bdad31f0c9103b7577b0be1785f5c012d966212a40a4655a34c6; original SHA-256 550a4dfdca225451ba204d654f4b99cf905204a280458c463deb6d4a36213d67.

Exact script uses hosted runner's /vercel/hotel-os and /tmp/hotel-browser paths; the QA runner has Chromium, dependencies, playwright-core and axe-core installed separately. The fixture generates a Y4M video entirely from the existing encoder. It does not add mock functionality to the application. The final extended run command was cmd_5ebfb1ea8061418dbfc1e1235cab.
