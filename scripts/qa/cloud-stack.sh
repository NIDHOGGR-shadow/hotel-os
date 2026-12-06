#!/usr/bin/env bash
set -euo pipefail
test "$GITHUB_ACTIONS" = true
test "$GITHUB_REPOSITORY" = NIDHOGGR-shadow/hotel-os
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$RUNNER_OS" = Linux
root="$(pwd)"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
work="$(mktemp -d "$RUNNER_TEMP/hotel-os-qa.XXXXXXXX")"
chmod 700 "$work"
cli="$work/supabase"
stack="$work/stack"
host=hotel-os-ci.supabase.co
cleanup() {
  local rc=$?
  trap - EXIT
  set +e
  if test -f "$work/proxy.pid"; then sudo kill "$(cat "$work/proxy.pid")" 2>/dev/null || true; fi
  if test -x "$cli" && test -d "$stack/supabase"; then
    (cd "$stack" && "$cli" stop --no-backup) >"$work/stop.log" 2>&1
    if test "$?" -ne 0; then echo "::error::Disposable stack cleanup failed"; rc=1; else echo "Disposable stack stopped"; fi
  fi
  rm -rf "$work"
  exit "$rc"
}
trap cleanup EXIT
mkdir -p "$stack/supabase/migrations"
cp "$root"/supabase/migrations/*.sql "$stack/supabase/migrations/"
curl -fsSL --retry 2 https://github.com/supabase/cli/releases/download/v2.76.8/supabase_linux_amd64.tar.gz -o "$work/supabase.tar.gz"
echo '931bf9dea3b08fd8504fbdc3e44d24b2b7e19fe59d9fd5cc3323c76f45b26a9a  '"$work/supabase.tar.gz" | sha256sum -c -
tar -xzf "$work/supabase.tar.gz" -C "$work" supabase
"$cli" --version
cd "$stack"
"$cli" init
: > supabase/seed.sql
# Auth, PostgreSQL, PostgREST, gateway and Storage are real services.
if ! "$cli" start -x studio,postgres-meta,logflare,vector,edge-runtime,imgproxy,realtime,supavisor >"$work/start.log" 2>&1; then
  echo "::error::Supabase stack startup or migration replay failed"
  docker ps -a --format '{{.Names}} {{.Status}}'
  grep -E '(^ERROR:|^failed to|^Error:|^Applying migration)' "$work/start.log" | cut -c1-200 | tail -25 || true
  exit 1
fi
umask 077
"$cli" status -o json > "$work/status.json"
printf '127.0.0.1 %s\n' "$host" | sudo tee -a /etc/hosts >/dev/null
test "$(getent ahostsv4 "$host" | awk 'NR==1{print $1}')" = 127.0.0.1
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=Hotel OS disposable QA root' -addext 'basicConstraints=critical,CA:TRUE' -keyout "$work/ca.key" -out "$work/ca.crt" >/dev/null 2>&1
openssl req -newkey rsa:2048 -nodes -subj "/CN=$host" -keyout "$work/server.key" -out "$work/server.csr" >/dev/null 2>&1
printf 'subjectAltName=DNS:%s\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$host" > "$work/tls.ext"
openssl x509 -req -in "$work/server.csr" -CA "$work/ca.crt" -CAkey "$work/ca.key" -CAcreateserial -days 1 -extfile "$work/tls.ext" -out "$work/server.crt" >/dev/null 2>&1
sudo cp "$work/ca.crt" /usr/local/share/ca-certificates/hotel-os-ci.crt
sudo update-ca-certificates >/dev/null
mkdir -p "$HOME/.pki/nssdb"
if ! test -f "$HOME/.pki/nssdb/cert9.db"; then certutil -N -d "sql:$HOME/.pki/nssdb" --empty-password; fi
certutil -A -d "sql:$HOME/.pki/nssdb" -n hotel-os-disposable-ci -t "C,," -i "$work/ca.crt"
sudo bash -c 'echo $$ > "$1/proxy.pid"; exec "$2" "$3" "$1"' proxy "$work" "$(command -v node)" "$root/scripts/qa/tls-proxy.mjs" >"$work/proxy.log" 2>&1 &
for i in $(seq 1 30); do
  if curl -sS --cacert "$work/ca.crt" --max-time 2 "https://$host/auth/v1/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
cd "$root"
if node -e 'process.exit(require("./package.json").scripts.build ? 0 : 1)'; then npm run build; fi
export NODE_EXTRA_CA_CERTS="$work/ca.crt"
export HOTEL_QA_STACK_STATUS="$work/status.json"
node scripts/qa/cloud-acceptance.mjs
