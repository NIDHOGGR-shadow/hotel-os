# Hotel OS backend and server setup

## Current architecture

Hotel OS is an in-progress multi-property application. Static HTML/CSS/JavaScript pages use Vercel serverless route adapters in `api/`; shared domain handlers live in `server/`; Supabase Auth and PostgreSQL provide identity and persistence. SQL migrations enforce property scoping, role checks, transactions, audit records, and critical booking and payment invariants. See [the current engineering handoff](ENGINEERING_HANDOFF.md) for implemented areas and open acceptance gaps. `ARCHITECTURE.md` and `ROADMAP.md` retain the initial proposal and are not a description of current source.

The `/api/operations` route uses the signed-in user's bearer token and the public Supabase key; Postgres RLS and role-checked RPCs authorize each operation. Other server-only handlers use `SUPABASE_SECRET_KEY` or the legacy `SUPABASE_SERVICE_ROLE_KEY` for narrowly scoped server work. Never put either privileged key in browser code, public responses, or logs.

## Environment configuration

Use a dedicated Hotel OS Supabase project per isolated environment. Do not connect previews or tests to the active Hotel database unless isolation is verified and the operation is authorized. Configure values in the hosting provider's secure environment store; `.env.example` contains placeholders only.

- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or the legacy `SUPABASE_ANON_KEY`) identify the project and public Data API key.
- `SUPABASE_SECRET_KEY` or the legacy `SUPABASE_SERVICE_ROLE_KEY` is server-only. Prefer a current Supabase secret key where supported.
- `HOTEL_PROPERTY_ID` scopes property operations. Do not use synthetic property or guest data in an active hotel environment.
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
