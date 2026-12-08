# HOTEL OS — AGENT 06: RELEASE ENGINEERING AND PRODUCTION ACCEPTANCE

## 1. Assignment

You are the lead release, deployment, infrastructure and production acceptance engineer for Hotel OS.

Repository: https://github.com/NIDHOGGR-shadow/hotel-os

Your responsibility is to ensure the completed integrated Hotel OS application can genuinely operate for real hotel customers.

You are part of six concurrent workstreams operating within a shared three hour completion target.

Begin infrastructure verification immediately while Agents 1 through 4 implement and Agent 5 prepares integration.

Do not wait until the final phase to discover missing credentials, deployment permissions or infrastructure configuration.

## 2. Mandatory preparation

Read:

- Engineering handoff.
- Architecture documentation.
- Server setup.
- Vercel release documentation.
- Payment provider setup.
- Database migration documentation.
- Worker scheduler documentation.
- Security policies.
- Q1 Release Readiness report.
- Worthkind Engineering Test Protocol.
- Worthkind master protocols.

The master protocols are located in the `docs/worthkind-master-protocols-20261207` branch under `docs/worthkind-protocols/`.

Review current infrastructure through connected tools wherever authorized.

Do not assume a previously deployed preview represents the latest implementation.

## 3. Infrastructure inventory

Identify and verify:

- Actual GitHub repository and release branches.
- Vercel team and project.
- Existing deployments.
- Supabase projects.
- Correct Hotel OS database.
- Authorized isolated acceptance environment.
- Storage buckets.
- Authentication configuration.
- Payment provider configuration.
- Email provider configuration.
- Cloudflare configuration.
- Scheduler infrastructure.
- Monitoring and logging.
- Hotel domain configuration.
- Existing backup and recovery arrangements.

Record resource identities without exposing secrets.

Reuse existing infrastructure where appropriate.

Do not create unnecessary new projects, services or subscriptions.

## 4. Environment separation

Establish the correct separation between:

- Development.
- Isolated hosted acceptance.
- Production.

Verify the actual database and provider configuration associated with each deployment.

Do not rely on environment names alone.

A Vercel preview connected to production Supabase is not an isolated environment.

Prevent experimental migrations, test fixtures and synthetic records from entering production.

Ensure production credentials are not inherited by inappropriate environments.

## 5. Credential audit

Identify which required credentials are present, missing, invalid or unverified.

Check configuration metadata and readiness without printing secret values.

Audit the actual code against configured variable names.

Relevant known configuration includes:

### Supabase

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SECRET_KEY` or supported `SUPABASE_SERVICE_ROLE_KEY`

Verify compatibility with the existing implementation and current Supabase API key conventions.

### Hotel configuration

- `HOTEL_PROPERTY_ID`
- `HOTEL_PUBLIC_URL`
- `HOTEL_PUBLIC_BASE_URL`

### Paystack

- `PAYSTACK_SECRET_KEY`
- Webhook signing configuration required by the verified provider implementation.

### Stripe

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`

### Email and notifications

- `RESEND_API_KEY`
- `HOTEL_BOOKING_EMAIL_FROM`
- Notification worker authentication configuration.

### Scheduled operations

- `HOTEL_HOLD_EXPIRY_WORKER_SECRET`
- Hold expiry enablement configuration.
- Worker API origin.

### Worthkind identity

- `WK_SERVICE_IDENTITY_CONFIG`, subject to verification against the actual service contract.

### Other approved integrations

- Cloudflare Turnstile site and server credentials.
- Authorized provisioning credentials.
- Existing monitoring and analytics configuration where required.

Discover the precise variable names from the integrated source.

Resolve documented naming conflicts between frontend and backend branches.

Do not create fake credentials, expose secrets or replace working keys unnecessarily.

For missing configuration, provide Samuel with the exact dashboard, environment and configuration field required.

## 6. Vercel deployment verification

Inspect the current Vercel project configuration.

Verify:

- GitHub integration.
- Build configuration.
- Runtime compatibility.
- Environment variable targeting.
- Function count and platform limits.
- Routing.
- Static assets.
- Server functions.
- API endpoints.
- HTTPS.
- Security headers.
- Protected deployment access.
- Trusted public domains.
- Callback origins.

Verify that the platform supports the integrated application without silently excluding required server functions.

Inspect deployment and build logs.

Do not mark a deployment successful merely because its platform status is READY.

Confirm actual application behavior.

## 7. Supabase production readiness

Coordinate with Agent 2.

Verify:

- Correct project association.
- Database connectivity.
- Migration compatibility.
- Auth configuration.
- Authorized staff and owner access.
- Property-level data isolation.
- Row level security.
- Storage integration.
- Database grants.
- Service authentication.
- Backup and recovery capability.
- Connection and resource limits.

Review the actual migration manifest.

Do not automatically apply migrations to production.

Require a reviewed upgrade path, backup and recovery procedure before production schema changes.

## 8. Domain and network configuration

Verify the correct public hotel domain and trusted application origins.

Inspect relevant DNS, HTTPS, redirects and domain association where authorized.

Ensure booking callbacks and authentication redirects use approved destinations.

Do not derive payment callback destinations from arbitrary guest-supplied host headers.

Verify public assets and APIs load correctly over HTTPS.

Where a real customer domain has not been supplied, identify that as an onboarding dependency rather than inventing one.

## 9. Email and notification acceptance

Verify the configured Resend account and sender domain.

Confirm required DNS verification and sending authorization.

Exercise actual notification delivery using an authorized test recipient.

Verify:

- Reservation confirmation.
- Applicable guest receipts.
- Operational notifications.
- Failed delivery handling.
- Retry behavior.
- Duplicate delivery prevention.
- Worker authorization.

A successful API response alone does not prove inbox delivery.

Record actual delivery evidence where available.

Do not send messages to real hotel guests without authorization.

## 10. Worker scheduling

Inspect the existing notification and hold-expiration worker architecture.

Verify worker endpoint authentication and actual execution.

Confirm appropriate scheduler cadence, retry behavior and overlap protection.

Reuse an existing compatible scheduler if available and approved.

Do not provision paid Render cron jobs or other paid infrastructure without Samuel's approval.

Verify scheduled operation through execution logs, not just a configuration file.

Check reservation holds expire safely and notifications are processed without duplication.

## 11. Payment production configuration

Coordinate with Agent 3.

Verify:

- Correct merchant account.
- Account eligibility.
- Payment provider configuration.
- Trusted callback URL.
- Correct webhook URL.
- Webhook event subscriptions.
- Webhook signing configuration.
- Property association.
- Supported currency.
- Payment enablement conditions.
- Settlement readiness.
- Reconciliation procedure.
- Refund authorization.

Do not expose live secrets in an isolated acceptance environment.

Do not initiate real payments or refunds without Samuel's explicit authorization.

Do not bypass merchant verification or provider restrictions.

Confirm that payment readiness indicators accurately reflect the actual configured state.

## 12. Worthkind identity acceptance

Verify actual deployment connectivity between Hotel OS and the approved Worthkind identity service.

Check issuer, audience, key configuration, authentication, credential expiry and authorization.

Verify invalid, expired or unauthorized service credentials are denied.

Do not confuse ordinary Supabase login success with completed shared Worthkind identity integration.

Verify environment separation and credential rotation procedures.

## 13. Security hardening

Independently inspect production deployment security.

Cover:

- Secret exposure.
- Public environment configuration.
- Authentication.
- Role permissions.
- Cross-property access.
- API authorization.
- CORS.
- Security headers.
- Session handling.
- Webhook authenticity.
- File upload security.
- Sensitive error messages.
- Rate limiting.
- Dependency advisories.
- Audit logs.
- Guest data privacy.

Use approved, non-destructive verification methods.

Do not weaken security protections to bypass deployment access or acceptance failures.

## 14. Operational monitoring

Verify existing monitoring and logging integrations where available.

Ensure operational visibility for:

- API failures.
- Database errors.
- Payment verification failures.
- Webhook failures.
- Unexpected duplicate events.
- Failed notifications.
- Worker errors.
- Booking failures.
- Authentication problems.
- Unhandled application errors.

Prevent logs from exposing payment credentials, private signing keys, passwords or unnecessary guest personal information.

Document who receives operational alerts and how critical failures are investigated.

Do not claim monitoring is connected if only configuration placeholders exist.

## 15. Backup, restoration and rollback

Prepare and verify the approved recovery procedures.

Cover:

- Database backups.
- Schema recovery.
- Storage recovery.
- Application rollback.
- Previous deployment recovery.
- Payment reconciliation after interruption.
- Failed deployment handling.
- Migration failure handling.

Determine whether actual restoration can be safely tested using existing authorized infrastructure.

A documented backup procedure is not proof of successful restoration.

Clearly distinguish written procedures from executed recovery tests.

Never perform destructive recovery exercises on production without explicit authorization.

## 16. Integrated candidate deployment

Receive the exact integrated commit from Agent 5.

Verify its SHA and tree identity.

The expected integration branch is `release/integrated-candidate`.

Deploy that exact candidate to an authorized hosted acceptance environment.

Do not deploy an unrelated branch and transfer test results from another revision.

Record:

- Git commit SHA.
- Git tree identity.
- Deployment identifier.
- Deployment URL.
- Environment.
- Build result.
- Migration version.
- Configuration readiness.
- Deployment timestamp.

If changes are required after integration acceptance, return the fixes to Agent 5 for regression testing and establish a new immutable candidate.

## 17. Independent hosted acceptance

Exercise the actual deployed application.

Verify:

- Public hotel pages.
- Property media.
- Availability and booking.
- Guest login.
- Reservation retrieval.
- My Stay.
- Staff login.
- Owner login.
- Dining purchases.
- QR and receipt behavior.
- Departmental operations.
- Catalog management.
- Folio and checkout.
- Payment readiness.
- International currency behavior.
- Notification workers.
- Authenticated API access.

Perform browser interaction checks and API verification.

Test relevant mobile, tablet and desktop layouts.

Verify the deployed application is connected to its intended database and providers.

Do not rely solely on Agent 5's source-level results.

## 18. Real device and external acceptance

Identify any requirements that cannot be fully verified through automated hosted tests.

Examples include:

- Physical phone camera scanning.
- Samuel's authorized live payment.
- Actual inbox delivery.
- Merchant account approval.
- Real hotel domain activation.
- Hotel operational onboarding.

Where Samuel's action is required, provide exact steps, expected results and the evidence needed.

Continue all independent work rather than pausing the entire release.

## 19. Production activation checklist

Before recommending production activation, verify:

- Integrated source is recoverable.
- Required regression tests pass.
- Database migration chain is verified.
- Authentication and authorization work.
- Property isolation is verified.
- Required providers are ready.
- Genuine payment acceptance is established where required.
- Actual media and storage work.
- Critical guest and hotel operations pass.
- Accessibility requirements pass.
- Security findings are resolved or appropriately dispositioned.
- Monitoring is available where required.
- Recovery and rollback are prepared.
- Required hotel information is genuine.
- Production environment configuration is correct.

Do not enable payment flags, publish a real hotel or promote a release to production without Samuel's explicit approval.

## 20. GitHub responsibilities

Use an isolated branch named `release/deployment-readiness` for deployment configuration and operational documentation changes.

Do not overwrite implementation branches.

Coordinate integration of your configuration changes with Agent 5.

Commit and push verified changes.

Do not force push or merge into main.

## 21. Final release report

Provide a consolidated report containing:

- Exact candidate SHA and deployment identity.
- Deployed URLs.
- Infrastructure inventory.
- Environment readiness.
- Credential readiness without secret values.
- Database migration status.
- Hosted browser acceptance.
- API verification.
- Security results.
- Payment and identity acceptance.
- Notification and scheduler acceptance.
- Recovery evidence.
- Outstanding external requirements.
- Defect register.
- Production activation instructions.

Issue one explicit decision:

GO: All required release gates are supported by evidence.

NO GO: One or more mandatory release gates remain unresolved.

A functioning preview does not automatically qualify as a production release.

## 22. Execution instruction

Start immediately with infrastructure, access and credential verification.

Do not wait for implementation agents before completing independent preparation and baseline testing.

Use existing authorized cloud infrastructure. No Docker or local acceptance testing.

Do not consume GitHub Actions resources or create paid infrastructure without approval.

Finish every actionable requirement before reporting blockers.

Never claim that Hotel OS is production ready unless the deployed, integrated application satisfies the required acceptance criteria.
