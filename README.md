# Hotel OS

Hotel OS is an in-progress multi-property hospitality platform: guest web journeys and staff operations backed by server-side JavaScript/TypeScript APIs and Supabase PostgreSQL. It is **not release-ready**. Public routes, staff operations, and payment endpoints have different evidence levels; a passing local suite does not establish production integration or operational acceptance. Sales remain paused.

## Current engineering handoff

- Repository: https://github.com/NIDHOGGR-shadow/hotel-os
- Development branch: `codex/backend-infrastructure`; review PR [#40](https://github.com/NIDHOGGR-shadow/hotel-os/pull/40) against `chatgpt/guest-experience-20261204`. The branch is draft and deployment-disabled.
- Current base commit: `3ed16738c1242258f54a6744c92c7f203fa0176c`.
- The backend branch includes restaurant inventory settlement, reservation email outbox and protected worker routes, plus trusted property provisioning that removes public self-service owner grants. Latest commit: `9f39826329cc4aed0ce6acf0c0cacd6742f924f2`. GitHub runs [47885886616](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47885886616) and [47886348037](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/47886348037) apply the full migration chain to disposable PostgreSQL and pass regression/typecheck checks; the latter run is checking the latest documentation commit. Active Supabase migration reconciliation and production verification remain blocked on isolated target readiness and separate authorization. Paystack and Stripe payment flags remain off; no active database migration or production deployment was performed.
- Feature branch must not be merged to `main` or deployed as part of ordinary development. Do not use the production host `hotel-os-livid.vercel.app`, production database or live payment credentials for tests.
- Full engineering status, evidence, architecture decisions and acceptance gaps: [docs/ENGINEERING_HANDOFF.md](docs/ENGINEERING_HANDOFF.md).
- Vercel Hobby function-limit investigation and route consolidation: [docs/VERCEL_RELEASE.md](docs/VERCEL_RELEASE.md).
- Complete 260-screen inventory and screen-to-route implementation/verification map: [docs/DESIGN_SCREEN_ROUTE_MAP.csv](docs/DESIGN_SCREEN_ROUTE_MAP.csv). The source designs and portable HTML boards are in the separate local archive `Hotel-OS-Design-Handoff-260-Screens.zip`, not this repository. Archive manifest includes source links and per-asset checksums.

## Development

Requires Node.js 22 or later and npm. The repository currently provides:

```sh
npm install
npm test
npm run typecheck
```

`npm test` runs Node's built-in test runner; two production HTTP smoke checks are intentionally skipped by the current local configuration. Do not enable them against production or add mutating production checks. `npm run typecheck` runs `tsc --noEmit`.

There is no configured ESLint/linter or application build script in `package.json`. Vercel configuration serves the repository's static HTML and serverless API files directly; this is not a bundled build. Use `node --check` for JavaScript syntax checks. Before changing toolchain/build setup, record the reason and keep checks isolated.

## Architecture and environment

- Guest pages: root HTML files and browser JavaScript. Main staff workspace: `manage.html`/`manage.js`; finance/reconciliation: `admin-reconciliation.html` and related scripts.
- API adapters: `api/`; domain handlers: `server/`; TypeScript core: `server/api-core.ts`.
- Database schema and permission boundaries: `supabase/migrations/`. Apply migrations only to a confirmed disposable or explicitly authorized staging database.
- Static routes/rewrites: `vercel.json`.
- Environment variable names and setup: `.env.example`, `docs/SERVER_SETUP.md`, `docs/PAYSTACK_SETUP.md`. Never commit `.env*` files or disclose secret values. Keep `SUPABASE_SERVICE_ROLE_KEY`, Paystack secrets and webhook secret server-side. Use distinct isolated preview/staging database and provider test credentials. A configured preview label alone does not establish database isolation. See [Stripe setup](docs/STRIPE_SETUP.md); Stripe remains disabled by default and is not activated by these code changes.
- Do not enter real guest data or payment details into local/demo fixtures.

## Product and safety invariants

- Every read and mutation must be authenticated as appropriate, property scoped, least-privilege and auditable.
- Reservations, folios, stock and money use database-enforced constraints/transactions and stable idempotency; browser state alone is not authoritative.
- A hotel-authorized staff approval is mandatory before reservation cancellation, rescheduling or refund. Retain the original reservation until its replacement has been confirmed. A cancellation estimate is not proof of a captured payment, and cancellation does not automatically issue a refund.
- Never fulfill from a browser redirect or uncertain gateway result. Reconcile verified provider evidence before fulfillment; retry using the same reference/key after an ambiguous result.
- Keep sales paused. Do not publish, deploy, merge, buy resources, initiate live payments, alter production or touch `hotel-os-livid.vercel.app` without separate explicit authorization.
