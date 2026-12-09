# Vercel routing and release evidence

## Current serverless function budget

Vercel returned `exceeded_serverless_functions_per_deployment` for the Hotel OS project on 2026-12-07. The response identified the Hobby plan limit: no more than 12 serverless functions per deployment. The failed deployment was sourced from `docs/q1-release-readiness-20261207` at `43ba3bd334ad640c206325f9bdf4c5dc19bd5bf5`.

The development tree had 13 API entry files. The standalone `api/health.ts` route duplicated a lightweight response and was the lowest-risk route to consolidate. `/api/health` now rewrites to `api/public-availability.js?service=health`, which preserves the GET response `{ "service": "hotel-os", "status": "online" }` and returns 405 for other methods. The tree therefore contains 12 serverless API entry files, at the observed plan limit.

This is a source-level correction to the function count. It does not establish that a Vercel deployment has succeeded, that the deployment target is production, or that the project plan/configuration is unchanged. No Vercel deployment, project setting, paid plan, production domain, or environment variable was modified as part of this change.

## Route inventory

The current `api/` directory contains 12 deployable entry points:

- `admin-reconciliation.js`
- `hotel-os-leads.js`
- `marketing-config.js`
- `marketing-report.js`
- `operations.ts`
- `payment-status.js`
- `paystack-checkout.js`
- `paystack-webhook.js`
- `public-availability.js` (also dispatches health, catalog, guest stay, enquiries, dining checkout, and dining progress)
- `staff-login.js`
- `stripe.js` (checkout, status, and webhook actions)
- `test-purchase-checkout.js`

Keep aliases in `vercel.json` pointed at these shared dispatchers. Before adding an API entry file, check the hosting plan's current function limit and add a regression assertion for the total. If another independent route becomes necessary, consolidate a compatible read-only or same-domain service first, or obtain approval for an appropriate plan change.

## Environment and deployment boundaries

- The development branch `chatgpt/guest-experience-20261204` and this proposal branch `codex/backend-infrastructure` are explicitly disabled for automatic Vercel deployment in the repository configuration.
- The production domain `hotel-os-livid.vercel.app`, active Hotel Supabase project, provider credentials, and live payment state are protected. Do not use them for tests or deploy without separate owner approval.
- Preview deployments must be verified against their actual Supabase project identity and provider mode. A preview label is not evidence of database isolation.
- The local workflow uses Node.js 22; the Vercel project configuration reported Node.js 26.x during the read-only investigation. The package allows Node.js `>=22`, but Node.js 26 runtime acceptance has not been established by this local change.
- The local API-route and typecheck tests verify source contracts only. Hosted CI, disposable PostgreSQL, deployment health, provider acceptance, backups, and hotel-user acceptance are separate gates.

## Pre-release checks

1. Confirm the intended branch, commit, Vercel project, deployment target, plan, Node.js runtime, and environment-variable names without retrieving secret values.
2. Confirm the built deployment includes no more than 12 serverless functions and that all aliased routes resolve to the expected handler.
3. Verify `/api/health`, public availability, authenticated operations, and payment readiness against an authorized isolated preview. Do not send live payment requests.
4. Inspect deployment build output and logs for function-limit or runtime errors. A local pass is not deployment evidence.
5. Keep the payment flags disabled until the separate database, provider, security, recovery, and owner-acceptance gates in the handoff pass.
6. Obtain separate authorization before deploying, changing plan/settings, merging, or touching production.
