#!/usr/bin/env bash
set -euo pipefail
umask 077
test "$GITHUB_ACTIONS" = true
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$GITHUB_REPOSITORY" = NIDHOGGR-shadow/hotel-os
work="$RUNNER_TEMP/hotel-os-v410-private"
cd "$work/candidate"
export HOTEL_QA_EXPECTED_TREE
HOTEL_QA_EXPECTED_TREE="$(cat "$work/test-tree")"
test "$(git write-tree)" = "$HOTEL_QA_EXPECTED_TREE"
git diff --quiet --
rc=0
gate() {
  local name=$1
  shift
  if "$@" >"$work/logs/$name.log" 2>&1; then
    printf '%s=PASS\n' "$name"
  else
    printf '%s=FAIL\n' "$name"
    rc=1
  fi
  grep -E '^# (tests|pass|fail|skipped|cancelled) [0-9]+$|^MIGRATIONS_APPLIED=[0-9]+$|^MIGRATION_FAILED=|^PASS |^FAIL |^\{"suite":"real-cloud-auth-api-browser"|^Disposable stack stopped$|^not ok [0-9]+ - |^  "(tested|passed)": [0-9]+,?$' "$work/logs/$name.log" | sed -E 's/(FAIL [^(]*).*/\1/;s/[A-Za-z0-9_-]{100,}/[redacted]/g' | cut -c1-260 | tail -65 || true
}
npm_install() {
  if test -f package-lock.json; then npm ci --ignore-scripts --no-audit --no-fund; else npm install --ignore-scripts --no-audit --no-fund --no-package-lock; fi
}
core() {
  find tests -maxdepth 1 -name '*.test.mjs' ! -name live-production-smoke.test.mjs -print0 | sort -z | xargs -0 -r node --experimental-strip-types --test --test-concurrency=4
}
migrate() {
  [[ "$HOTEL_TEST_PG_CONTAINER" =~ ^[a-f0-9]{12,64}$ ]] || return 1
  local count=0
  psql_ci() { docker exec -i "$HOTEL_TEST_PG_CONTAINER" psql -X -U postgres -d hotel_os_ci -v ON_ERROR_STOP=1 -f -; }
  psql_ci < scripts/ci-postgres-bootstrap.sql || return 1
  for f in supabase/migrations/*.sql; do
    if ! psql_ci < "$f"; then echo "MIGRATION_FAILED=$(basename "$f")"; return 1; fi
    count=$((count+1))
  done
  echo "MIGRATIONS_APPLIED=$count"
  docker exec "$HOTEL_TEST_PG_CONTAINER" psql -X -U postgres -d hotel_os_ci -v ON_ERROR_STOP=1 -c "grant select on public.paystack_verified_charges to service_role; grant select,insert on public.audit_events to service_role"
}
pg_tests() { node --test tests/*.pg.mjs; }
qr() {
  test -f scripts/verify-receipt-qr.py || return 1
  python3 -m venv "$work/qr-venv" || return 1
  "$work/qr-venv/bin/pip" install -r scripts/requirements-qr-verification.txt || return 1
  "$work/qr-venv/bin/python" scripts/verify-receipt-qr.py
}
browser_deps() {
  npm install --no-save --no-package-lock --ignore-scripts --no-audit --no-fund playwright@1.65.2 || return 1
  ./node_modules/.bin/playwright install --with-deps chromium || return 1
  sudo apt-get install -y --no-install-recommends libnss3-tools postgresql-client
}
gate install npm_install
gate regression core
gate typecheck npm run typecheck
gate build npm run build
gate qr qr
gate migrations migrate
if grep -Eq '^MIGRATIONS_APPLIED=[0-9]+$' "$work/logs/migrations.log"; then
  gate postgres pg_tests
else
  echo 'postgres=BLOCKED'
  rc=1
fi
gate browser-dependencies browser_deps
gate authenticated-acceptance bash scripts/qa/cloud-stack.sh
printf 'Exact source tree under test: %s\n' "$HOTEL_QA_EXPECTED_TREE"
exit "$rc"
