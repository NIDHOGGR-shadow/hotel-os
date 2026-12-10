#!/usr/bin/env bash
# Socket-only, real PostgreSQL supplemental acceptance on a disposable hosted VM.
# Existing Supabase compatibility bootstrap does not implement Auth/Storage HTTP.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == NIDHOGGR-shadow/hotel-os && "${HOTEL_TEST_PG_NATIVE:-}" == 1 && "${RUNNER_TEMP:-}" == /* ]]
bin=/usr/lib/postgresql/16/bin
data="$RUNNER_TEMP/hotel-os-pg-data"
socket="$RUNNER_TEMP/hotel-os-pg-socket"
port=55432
db=hotel_os_ci
# Never use a connection supplied by an environment or repository secret.
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS
export LC_ALL=C
p(){ "$bin/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d "$1" "${@:2}"; }
pg(){ "$bin/$1" -h "$socket" -p "$port" -U postgres "${@:2}"; }
case "${1:-}" in
 start)
  test -x "$bin/initdb"
  test ! -e "$data"; test ! -e "$socket"
  mkdir -m 700 "$socket"
  "$bin/initdb" -D "$data" -U postgres --auth-local=trust --auth-host=reject --no-locale >/dev/null
  "$bin/pg_ctl" -D "$data" -l "$RUNNER_TEMP/hotel-os-pg.log" -o "-k '$socket' -p $port -c listen_addresses='' -c max_connections=120" -w start
  pg createdb "$db"
  p "$db" -qAtc "select current_database(),current_setting('server_version'),inet_server_addr() is null"
  p "$db" -f scripts/ci-postgres-bootstrap.sql >/dev/null
 ;;
 migrate)
  shopt -s nullglob
  files=(supabase/migrations/*.sql)
  test "${#files[@]}" -eq 79
  for file in "${files[@]}"; do
   printf 'APPLY %s\n' "$file"
   p "$db" -f "$file" >/dev/null
  done
  echo "FRESH_NATIVE_MIGRATIONS_PASS ${#files[@]}"
  # All role grants now come from the canonical migration chain.
 ;;
 legacy-upgrade)
  # Reconstruct the historical production schema only on the existing disposable
  # socket-only CI cluster. No production connection, data, or credentials.
  upgrade=hotel_os_legacy_ci
  restored=hotel_os_legacy_restore_ci
  pg createdb "$upgrade"
  # Roles are cluster-wide and were already created by the fresh bootstrap.
  sed '/^create role /d' scripts/ci-postgres-bootstrap.sql | p "$upgrade" >/dev/null
  shopt -s nullglob
  historical=(supabase/migrations/202611*.sql)
  forward=(supabase/migrations/202612*.sql)
  test "${#historical[@]}" -eq 16
  test "${#forward[@]}" -eq 63
  for file in "${historical[@]}"; do
   p "$upgrade" -f "$file" >/dev/null
   if [[ "$file" == supabase/migrations/20261112214500_catalog_media_reservation_actions.sql ]]; then
    p "$upgrade" -f tests/fixtures/production-history/20261113002039_catalog_gallery_legacy.sql >/dev/null
   fi
  done
  p "$upgrade" -f tests/fixtures/production-history/legacy-gallery-seed.sql >/dev/null
  for file in "${forward[@]}"; do
   printf 'UPGRADE %s\n' "$file"
   p "$upgrade" -f "$file" >/dev/null
  done
  p "$upgrade" -f tests/fixtures/production-history/legacy-gallery-assert.sql
  echo "LEGACY_PRODUCTION_SHAPE_UPGRADE_PASS historical=16 legacy=1 forward=63"
  dump="$RUNNER_TEMP/hotel-os-legacy-upgrade.dump"
  pg pg_dump -Fc -f "$dump" "$upgrade"
  test -s "$dump"
  pg createdb "$restored"
  pg pg_restore --exit-on-error -d "$restored" "$dump"
  p "$restored" -f tests/fixtures/production-history/legacy-gallery-assert.sql
  echo "LEGACY_SEEDED_RESTORE_PASS bytes=$(wc -c < "$dump")"
 ;;
 fixtures)
  failed=0; passed=0
  for file in tests/sql/*.sql; do
   if p "$db" -c BEGIN -f "$file" -c ROLLBACK >/dev/null; then
    echo "FIXTURE_PASS $file"; passed=$((passed+1))
   else
    echo "FIXTURE_FAIL $file"; failed=$((failed+1))
   fi
  done
  test "$(p "$db" -qAtc "select (select count(*) from public.properties)+(select count(*) from auth.users)+(select count(*) from public.reservations)+(select count(*) from public.stripe_webhook_events)")" = 0
  echo "FIXTURES passed=$passed failed=$failed"
  test "$failed" -eq 0
 ;;
 restore)
  dump="$RUNNER_TEMP/hotel-os-acceptance.dump"
  restore=hotel_os_restore_ci
  pg pg_dump -Fc -f "$dump" "$db"
  test -s "$dump"
  pg createdb "$restore"
  pg pg_restore --exit-on-error -d "$restore" "$dump"
  # Compare every actual table's complete row multiset, with no secret values
  # or fixture contents printed. Only the synthetic CI database is dumped.
  digest(){
   p "$1" -qAt <<'SQL'
SELECT format('select %L || ''|'' || count(*)::text || ''|'' || md5(coalesce(string_agg(to_jsonb(t)::text, E''\\n'' order by to_jsonb(t)::text),'''')) from %I.%I t;',schemaname||'.'||tablename,schemaname,tablename)
FROM pg_tables WHERE schemaname IN ('public','hotel_private','auth','storage') ORDER BY schemaname,tablename
\gexec
SQL
  }
  digest "$db" > "$RUNNER_TEMP/hotel-os-before.digest"
  digest "$restore" > "$RUNNER_TEMP/hotel-os-after.digest"
  test -s "$RUNNER_TEMP/hotel-os-before.digest"
  cmp "$RUNNER_TEMP/hotel-os-before.digest" "$RUNNER_TEMP/hotel-os-after.digest"
  # Compare schema objects, RLS policies, function definitions, grants and
  # constraints using a normalized schema-only dump (random restrict keys
  # are not schema differences).
  schema(){ pg pg_dump --schema-only --no-comments "$1" | sed -E '/^\\(un)?restrict /d'; }
  schema "$db" > "$RUNNER_TEMP/hotel-os-before.schema"
  schema "$restore" > "$RUNNER_TEMP/hotel-os-after.schema"
  cmp "$RUNNER_TEMP/hotel-os-before.schema" "$RUNNER_TEMP/hotel-os-after.schema"
  rows=$(wc -l < "$RUNNER_TEMP/hotel-os-before.digest")
  echo "BACKUP_RESTORE_NATIVE_PASS tables=$rows bytes=$(wc -c < "$dump")"
 ;;
 stop)
  if test -f "$data/postmaster.pid"; then "$bin/pg_ctl" -D "$data" -m fast -w stop; fi
 ;;
 *) exit 2 ;;
esac
