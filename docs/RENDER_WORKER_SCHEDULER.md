# Optional protected worker scheduler

The integrated release uses the canonical notification outbox and the existing bounded hold-expiration RPC. Both endpoints are POST-only and require separate server-only bearer credentials. The older reservation-email queue and its worker are superseded; never regrant or schedule them.

- POST /api/notification-worker: uses HOTEL_NOTIFICATION_WORKER_TOKEN and requires HOTEL_NOTIFICATIONS_ENABLED=true and a verified Resend sender. Returns a bounded canonical state (accepted, queued, queued_or_already_sent, review). Provider acceptance is not inbox delivery.
- POST /api/hold-expiration-worker: uses HOTEL_HOLD_EXPIRY_WORKER_SECRET and requires HOTEL_HOLD_EXPIRY_ENABLED=true. Calls the configured property only, up to 100 holds per request. Verify payment-provider expiry/recovery behavior on the target environment before activation.

The aliases use the existing admin API dispatcher, so there are no additional Vercel function entry points. The optional npm run worker-cron runner validates the HTTPS origin, requires both distinct strong tokens, refuses redirects, limits request duration, and emits only state/counter summaries. Configure credentials in the deployment provider's secure environment, never Git or logs.

The Render blueprint targets main and is not provisioned. Obtain explicit budget approval before creating a paid cron service. Verify the exact deployment and property, both authenticated worker routes, actual delivery and retry behavior, and alert ownership before scheduling. Source reconciliation does not enable either feature flag or provision any service.

## Native Supabase Cron alternative

Use the database's existing hold-expiration cron rather than duplicate it. The notification endpoint returns an authenticated waiting_for_configuration state before any claim when the sender is absent. A native scheduler may poll once per minute while work is due, with a bounded 15-minute idle heartbeat. The production-specific scheduler SQL is in scripts/supabase-notification-cron.sql. Store the dedicated token in Vault and Vercel's sensitive production environment; never commit it. The tested synchronous HTTP extension is installed in a private, operator-only schema. Do not use pg_net for reusable worker secrets: the managed project exposed its request queue despite attempted grants revocation. The unused test extension was removed from the isolated acceptance project. Validate the destination and exact property, check HTTP result separately from cron success, and retain the conditional readiness gate. Do not provision Render or run a second worker scheduler concurrently. Sender verification and actual inbox acceptance remain separate.
