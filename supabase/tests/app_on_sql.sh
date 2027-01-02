#!/bin/sh
# Runs tests/send-together.spec.ts with the app talking to the real send_records, in a throwaway Postgres in a new
# temporary folder, instead of to the tests' stand-in (tests/lib/realRecords.ts). Nothing here touches the real
# database, and GitHub doesn't run it: do so after a change to the function or to src/cloud/sendTogether.ts.
# Needs what run.sh needs (PGBIN, PGLOCALE and PGTESTPORT mean the same), and the tests' browser:
#   sh supabase/tests/app_on_sql.sh
# As root, Postgres itself is run as the user "postgres". The folder is left where the last line says, stopped.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pgbin=${PGBIN:-$(pg_config --bindir 2>/dev/null || true)}
if [ -n "$pgbin" ]; then PATH="$pgbin:$PATH"; export PATH; fi
tmp=$(mktemp -d)
port=${PGTESTPORT:-54329}
server() { (cd "$tmp" && "$@"); }
if [ "$(id -u)" = 0 ]; then
  chown postgres "$tmp"
  server() { (cd "$tmp" && runuser -u postgres -- env PATH="$PATH" "$@"); }
fi
finish() {
  server pg_ctl -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true
  echo "The throwaway database is stopped; its folder is $tmp"
}
trap finish EXIT
trap 'exit 1' INT TERM
server initdb -D "$tmp/data" -U supabase_admin -A trust -E UTF8 --locale="${PGLOCALE:-C.UTF-8}" >/dev/null
server pg_ctl -D "$tmp/data" -o "-k $tmp -p $port -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null
db() { psql -X -q -v ON_ERROR_STOP=1 -h "$tmp" -p "$port" "$@"; }
db -U supabase_admin -d postgres -c 'create role postgres login createrole bypassrls' -c 'create database app owner postgres'
db -U supabase_admin -d app -f "$here/stubs.sql"
db -U postgres -d app -f "$here/app.sql"
cd "$here/../.."
SEND_RECORDS_SQL="$tmp:$port" npx playwright test tests/send-together.spec.ts --project=laptop "$@"
