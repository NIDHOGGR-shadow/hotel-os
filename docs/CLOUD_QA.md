# Reusable Hotel OS cloud QA

QA infrastructure only, based on the published development commit 879b290ac4df5d05c77dbd30a7ea0e0297b5c49e. The unpublished v4.10 patch is not included. Automatic Vercel deployment is disabled for this branch.

The workflow runs on pushes to `qa/reusable-cloud-20261206` and supports workflow_call when reviewed and adopted. Standard GitHub-hosted Linux runners on this public repository are free. No hosted Supabase project is linked or modified. No production secrets or payment credentials are supplied.

The three jobs are independent: application regression/build/typecheck/QR where supported; fresh PostgreSQL migrations and existing concurrency tests (compatibility bootstrap, not Auth); and actual Supabase PostgreSQL, Auth, PostgREST, Storage and gateway plus Chromium on a fresh cloud VM. Four temporary Auth accounts are created through the official Admin endpoint; two synthetic hotel properties exercise tenant isolation. The private loopback TLS proxy keeps production hostname validation intact. Actual application handlers and static files are served by a test-only HTTP adapter. This is not a deployed Vercel runtime. External media, provider requests and fonts are blocked. Only executed named cases are acceptance evidence.

The temporary stack is stopped and discarded at exit. No secrets, sessions, screenshots or traces are uploaded. Build and QR scripts absent on a baseline are reported NOT CONFIGURED, not passes. The published baseline has no lockfile. Pin transitive dependencies when adopting the workflow.

Remaining independent gates: hosted Vercel preview runtime against dedicated hosted Supabase, complete guest reservation and receipt journeys, original design frames, actual camera scanning, separately authorized provider acceptance. Never supply production keys or publish an unpublished candidate to this public repository merely to test it. To verify v4.10, adopt the QA files on the authorized exact candidate and record the candidate checksum and source tree. Do not merge to main or promote a deployment during QA.
