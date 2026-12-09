# Hotel OS backend and server setup

## Current architecture

Hotel OS is an in-progress multi-property application. Static HTML/CSS/JavaScript pages use Vercel serverless route adapters in `api/`; shared domain handlers live in `server/`; Supabase Auth and PostgreSQL provide identity and persistence. SQL migrations enforce property scoping, role checks, transactions, audit records, and critical booking and payment invariants. See [the current engineering handoff](ENGINEERING_HANDOFF.md) for implemented areas and open acceptance gaps. `ARCHITECTURE.md` and `ROADMAP.md` retain the initial proposal and are not a description of current source.

The `/api/operations` route uses the signed-in user's bearer token and the public Supabase key; Postgres RLS and role-checked RPCs authorize each operation. Other server-only handlers use `SUPABASE_SECRET_KEY` or the legacy `SUPABASE_SERVICE_ROLE_KEY` for narrowly scoped server work. Never put either privileged key in browser code, public responses, or logs.

## Environment configuration

Use a dedicated Hotel OS Supabase project per isolated environment. Do not connect previews or tests to the active Hotel database unless isolation is verified and the operation is authorized. Configure values in the hosting provider's secure environment store; `.env.example` contains placeholders only.

- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or the legacy `SUPABASE_ANON_KEY`) identify the project and public Data API key.
- `SUPABASE_SECRET_KEY` or the legacy `SUPABASE_SERVICE_ROLE_KEY` is server-only. Prefer a current Supabase secret key where supported.
- `HOTEL_PROPERTY_ID` scopes property operations. Do not use synthetic property or guest data in an active hotel environment.
- The protected notification worker needs `HOTEL_NOTIFICATION_WORKER_SECRET` (at least 32 random characters), `RESEND_API_KEY`, and a verified `HOTEL_BOOKING_EMAIL_FROM` sender. The protected hold-expiration worker needs a different `HOTEL_HOLD_EXPIRY_WORKER_SECRET` (at least 32 characters), and remains disabled unless `HOTEL_HOLD_EXPIRY_ENABLED=true`. Both also require the isolated Supabase server credentials and the exact property ID. Keep these values in the hosting provider's server-only environment store.
- Public room availability is limited to 120 requests per source IP per UTC hour, and room and dining checkout initialization shares a limit of 10 per source IP per UTC hour (room: Paystack or Stripe; dining: Paystack). The service stores only property- and scope-bound HMAC hashes of IP addresses in a private table; the request is denied with HTTP 429 and `Retry-After` when the quota is exhausted. These initial code-level limits must be reviewed before deployments behind shared hotel or corporate NATs. The migration must be applied before deploying the updated public room or dining checkout routes; if the rate-limit RPC is unavailable, reads and checkout fail closed.
- `HOTEL_PROPERTY_PROVISIONING_ENABLED` defaults to `false`. The `/api/property-provisioning` operator endpoint also requires `HOTEL_PROPERTY_PROVISIONING_SECRET` (at least 32 random characters) and the server-only Supabase secret/service-role key. Do not enable it on a preview until that preview's database identity and complete migration chain have been verified. Submit only from an authorized operator service over HTTPS, with a new UUIDv4 `requestKey` per provisioning request; reuse that key only to safely retry the identical property name, timezone, and owner email. The request creates an unclaimed owner invitation, but does not send email. Deliver the invitation through an approved channel so the owner can register and claim it using the matching confirmed email. Never expose the secret in browser code, logs, query parameters, or responses.
- The Render cron runner is `npm run worker-cron`; it calls the two protected worker endpoints and needs `HOTEL_WORKER_API_ORIGIN` plus matching worker bearer secrets in Render. See [Render worker scheduler setup](RENDER_WORKER_SCHEDULER.md) for the exact configuration and external gates. No Render service is currently provisioned because the API target is not isolated and Render Cron has a minimum monthly charge.
- Paystack and Stripe secrets, webhook signing secrets, callback origin, and feature flags are listed in `.env.example` and the provider setup guides. Payment enablement stays `false` until the hotel, database, provider accounts, and operating procedures pass acceptance.

## Routing and function budget

Vercel maps public aliases through `vercel.json`. `/api/health` is served by the existing `api/public-availability.js` dispatcher with `service=health`; this keeps the health contract while avoiding a separate serverless function. The Hobby deployment limit is 12 serverless functions. See [Vercel release notes](VERCEL_RELEASE.md) for the observed limit and current route count.

## Local verification

Use Node.js 22 or later. Run the repository scripts from the root:

```sh
npm install --no-audit --no-fund --no-package-lock
npm test
npm run typecheck
```

The isolated PostgreSQL concurrency suite runs only in its disposable GitHub Actions service. Do not point database or provider tests at the active Hotel project or live payment credentials. Production HTTP smoke checks are read-only and do not prove authenticated business acceptance. Record provider tests, database integration, hosted checks, and production verification as separate evidence classes.

## Release boundary

No live booking/payment, active-hotel migration, production deployment, or sales launch is authorized by this setup guide. Before any release, verify the exact database and Vercel environment, apply reviewed migrations to an approved isolated target, test Auth/RLS/Storage and payment recovery, confirm backups and monitoring, complete hotel acceptance, and obtain separate release approval.
