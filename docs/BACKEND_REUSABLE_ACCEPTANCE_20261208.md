# Reusable hosted SQL acceptance components

This is an engineering test composition layer, not an application rewrite. It centralizes dependency selection, source integrity, SQL transaction boundaries, isolation, rollback, cleanup and result verification. No React/UI changes, production deployment, CI trigger or new infrastructure.

## Components

- scripts/lib/hosted-sql-acceptance.mjs: sqlStatements, transactionalBody, requireIsolation, isolationSql, buildHostedSql and runHostedSuite. A caller supplies an approved adapter with identify(), load(entry) returning exact Git blob SHA and SQL content, and execute(sql) returning the final result rows. runHostedSuite fails closed if identity, source, compilation or result is invalid. Trusted, reviewed, pinned repository SQL only; not an arbitrary SQL sandbox.
- scripts/hosted-sql-acceptance.json: nine reusable named suites sharing exact migration and fixture components; 18 distinct regression fixtures. The project is pinned to hotel-os-clean-acceptance-20261207 and the existing 45-entry historical state. It is intentionally not a fresh-install runner and refuses an already-upgraded or nonempty database.
- scripts/hosted-sql-acceptance.mjs: dependency-free Git-backed compiler. On the authorized hosted runner with both pinned histories available, use node scripts/hosted-sql-acceptance.mjs list or node scripts/hosted-sql-acceptance.mjs compile core-stability. The compiler checks Git blob SHA against the manifest and emits one rollback-only SQL script for the approved database executor. The CLI does not make database connections or use secrets. The exported runHostedSuite function is the actual execution orchestration; the connector adapter was exercised below. Never run generated SQL on production.

## First execution

The exact library functions were exercised in the connector JavaScript runtime, and nine compiler contract assertions passed. The actual core-stability suite executed on managed Supabase/PostgreSQL and returned {"suite":"core-stability","result":"PASS","fixtures":3}. It composes guest privacy replay, unpaid holds and provisioning/rate limits in one transaction. Both database isolation guards passed, including post-rollback cleanup. The SQL results are real; the Node CLI has not run on an approved Node runner. The other eight registered groups have prior individual/combined SQL evidence but have not all been rerun through this new compiler yet. This is grouped rollback acceptance, not fresh chain, concurrency, real Auth/Storage, hosted application, provider or deployment acceptance.

## Extension

To add a fix, add its reviewed forward migration and regression fixture to a named suite using exact source ref and blob SHA, preserving dependencies. Use a separate group when migration prerequisites or legacy architecture conflict. Re-run the affected group, then all compatible groups; a failed group never produces a PASS marker. Do not rewrite historical migrations or interpret grouped results as one integrated deployment. The existing Agent 05 candidate and production gates remain unchanged. No automatic migration registration is performed.
