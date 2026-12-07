# Render worker scheduler

## Current state

As checked on 2026-12-07, Render account `eniolasanya37@gmail.com` has an `Eniola's workspace` with no existing services. No cron service was created. Render's [cron job documentation](https://render.com/docs/cronjobs.md) states a minimum charge of $1/month per cron service, plus compute billed by active runtime. The current [pricing page](https://render.com/pricing) lists the smallest cron instance at $0.00016/minute. Provision only after a safe API target and budget approval are in place.

The workers are not ready to schedule against the current deployment: the backend branch is deployment-disabled, its reviewed preview configuration inherited production Supabase settings, and the available Supabase project histories do not establish a clean isolated target. Scheduling against the production domain would run the wrong revision and is prohibited.

## Runner contract

`npm run worker-cron` runs [`scripts/render-workers.mjs`](../scripts/render-workers.mjs). The runner sends parallel HTTPS `POST` requests with bearer authorization to:

- `/api/notification-worker`
- `/api/hold-expiration-worker`

It disables redirects, enforces a 20-second request timeout, validates successful response counters, emits only bounded numeric summaries, and exits nonzero if either worker fails. It does not hold Supabase or Resend credentials. The worker endpoints retain the database/provider work and authorization checks.

One cron service can run `npm run worker-cron` on `* * * * *` (UTC) to honor the email outbox's one-minute retry step. Render permits only one active run per cron service, so a slow run delays the next scheduled tick instead of overlapping. Revisit the cadence and costs against real queue volume before provisioning.

## Declarative Render configuration

The root [`render.yaml`](../render.yaml) defines one `0.5c-512mb` Frankfurt cron service on `* * * * *` UTC. It runs `npm run worker-cron` from the backend branch, with auto-deploy disabled. The API origin and both worker secrets use Render's `sync: false` prompts so values are entered manually and never stored in this repository. The file passed validation against Render's current JSON Schema. The Render CLI is not installed, so platform-aware CLI validation has not been run.

Pushing this file does not create or deploy a Render service. Create/sync its Blueprint only after the isolated API exists and its origin and matching secrets are ready; provisioning a cron incurs at least $1/month plus runtime.

## Configuration after an isolated API exists

Set secrets in the provider's secure environment stores only; do not put them in Git, the build command, URL query parameters, logs, or browser configuration.

In the dedicated Vercel environment, configure:

- `SUPABASE_URL`, a server-only Supabase service key, and the exact isolated `HOTEL_PROPERTY_ID`.
- `HOTEL_NOTIFICATION_WORKER_SECRET` (at least 32 random characters), `RESEND_API_KEY`, and a verified `HOTEL_BOOKING_EMAIL_FROM` sender.
- `HOTEL_HOLD_EXPIRY_WORKER_SECRET` (a different random secret) and `HOTEL_HOLD_EXPIRY_ENABLED=true` only after migration and property identity verification.

In Render, set:

- `HOTEL_WORKER_API_ORIGIN` to the exact HTTPS origin of that isolated Vercel deployment.
- The matching `HOTEL_NOTIFICATION_WORKER_SECRET` and `HOTEL_HOLD_EXPIRY_WORKER_SECRET` values from that deployment.

The example environment file contains placeholder names and values. It does not contain usable credentials. Verify each worker route directly against the isolated deployment before enabling the cron schedule. The notification route additionally requires its email provider configuration; worker HTTP acceptance still does not prove inbox delivery.

## Remaining gates

1. Identify and verify a clean isolated Supabase project and reconcile the full migration chain there; do not apply this branch to the active Hotel project.
2. Establish a Vercel deployment that uses only that project. Keep the current branch's automatic deployment disabled until its database binding is safe.
3. Configure the per-environment secrets and verified email sender, then perform authenticated worker acceptance without real guest data.
4. Approve the Render cron service's minimum $1/month charge plus runtime cost, then create the single UTC cron service using the runner in this repository.
5. Review logs, retry counts, hold expiry, notification acceptance, alert ownership, backup/restore, and an operator runbook before release.

Until those steps pass, workers are implemented and tested but not operationally scheduled. No Render service, Vercel setting, Supabase project, or production deployment was changed by this work.
