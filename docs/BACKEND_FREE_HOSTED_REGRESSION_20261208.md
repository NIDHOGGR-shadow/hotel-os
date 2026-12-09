# Free hosted release regression — 8 December 2026

GitHub Actions run [48102153301](https://github.com/NIDHOGGR-shadow/hotel-os/actions/runs/48102153301): completed successfully. The repository is public; standard GitHub-hosted ubuntu-24.04 runners are free under GitHub's published billing policy. No larger runner, paid service, Vercel QA session, Docker service, production credentials, deployment, or main-branch merge was requested by this workflow.

| Exact tested source | Result |
| --- | --- |
| Backend 9c0e23d3e6ea137f1bd08193cc6194f262cb5e25 | 678 passed, 0 failed, 0 skipped; typecheck passed; all nine hosted SQL suite scripts compiled using actual Node and Git |
| Integrated 5228569c8ceeda989f502cdc86e7162d0bc00743 | 873 passed, 0 failed, 0 skipped; typecheck and static build passed; 130/130 generated QR images independently decoded by OpenCV 4.13.0 |

Jobs: backend 147604068407; integrated 147604067924. Conclusions: success for both. Exact counts were retrieved from job logs. These are overlapping source-regression suites; do not add the two counts as distinct feature tests. The live-production-smoke.test.mjs file was deliberately excluded; zero skips refers only to executed suites.

Earlier actual managed Supabase acceptance: nine grouped rollback suites, 18 distinct fixtures, 19 executions (one fixture shared), all passed; see BACKEND_REUSABLE_ACCEPTANCE_RESULTS_20261208.json. The new GitHub workflow independently verifies the Node CLI compilation of all nine groups; it does not rerun the SQL against a database.

The integrated candidate predates the latest backend, frontend and payments branches. Its successful source tests do not establish acceptance of subsequent changes. No fresh installation, registered forward migrations, actual authenticated HTTP workflows, independent database connection concurrency, real storage byte operations, actual payment or notification delivery, physical QR camera scan, or backup restoration was verified by this run. Node action runtime emitted a deprecation warning (the pinned actions target Node 20 and the host executed them under Node 24); the application test runtime remains pinned to Node 22.16.0. No package lockfile was introduced.

Reusable workflow: .github/workflows/release-hosted-regression.yml on release/backend-completion. Runs only on the named public release branch and specified workflow/compiler file changes (or eligible manual dispatch); uses read-only contents permission, standard hosted Linux, a ten-minute job limit, pinned checkout/setup-node actions, no secret injection and no artifact uploads. Its integrated SHA is deliberately pinned; Agent 05 must update the target after canonical source reconciliation. Production release decision remains NO GO until real integration and operational acceptance gates close.
