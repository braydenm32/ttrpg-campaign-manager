#!/bin/sh
# Runs the tests in supabase/tests on a throwaway Postgres that's deleted afterwards, so nothing here
# touches the real database. Needs Postgres 16 or newer (initdb, pg_ctl and psql; set PGBIN to their
# folder if pg_config can't find them) and Node 22.18 or newer, after npm install. From the repo folder:
#   sh supabase/tests/run.sh
# Postgres won't run as root, so run it as an ordinary user. On a Mac, add PGLOCALE=en_US.UTF-8.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pgbin=${PGBIN:-$(pg_config --bindir 2>/dev/null || true)}
if [ -n "$pgbin" ]; then PATH="$pgbin:$PATH"; fi
tmp=$(mktemp -d)
port=${PGTESTPORT:-54329}
finish() {
  pg_ctl -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap finish EXIT INT TERM

# A Unicode locale, as on Supabase, so names in other alphabets compare without capitals too.
initdb -D "$tmp/data" -U supabase_admin -A trust -E UTF8 --locale="${PGLOCALE:-C.UTF-8}" >/dev/null
pg_ctl -D "$tmp/data" -o "-k $tmp -p $port -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null
db() { psql -X -q -v ON_ERROR_STOP=1 -h "$tmp" -p "$port" "$@"; }
# As on Supabase: "postgres" owns the app's tables but isn't a superuser.
db -U supabase_admin -d postgres -c 'create role postgres login createrole bypassrls' -c 'create database atlas owner postgres'
db -U supabase_admin -d atlas -f "$here/stubs.sql"

node --disable-warning=ExperimentalWarning "$here/example-world.mjs" > "$tmp/example-world.sql"
db -U postgres -d atlas -v example="$tmp/example-world.sql" -f "$here/security_audit.sql"
# The 30 November 2026 gaps, on a fresh database with every migration before them.
db -U supabase_admin -d postgres -c 'create database atlas2 owner postgres'
db -U supabase_admin -d atlas2 -f "$here/stubs.sql"
db -U postgres -d atlas2 -v example="$tmp/example-world.sql" -f "$here/player_gaps.sql"
# The 2 December 2026 review's server fixes, on a fresh database with every migration before them.
db -U supabase_admin -d postgres -c 'create database atlas4 owner postgres'
db -U supabase_admin -d atlas4 -f "$here/stubs.sql"
db -U postgres -d atlas4 -f "$here/review_server.sql"
# Details that link to a page (9 December 2026), on a fresh database with every migration before them.
db -U supabase_admin -d postgres -c 'create database atlas5 owner postgres'
db -U supabase_admin -d atlas5 -f "$here/stubs.sql"
db -U postgres -d atlas5 -f "$here/link_details.sql"
# The shop's Buy button, portraits on new characters and players' own wants (10 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas6 owner postgres'
db -U supabase_admin -d atlas6 -f "$here/stubs.sql"
db -U postgres -d atlas6 -f "$here/players_shop.sql"
# A pin's dates as players get them: nothing after today in the world, nothing marked Private (11 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas7 owner postgres'
db -U supabase_admin -d atlas7 -f "$here/stubs.sql"
db -U postgres -d atlas7 -f "$here/pin_dates.sql"
# A map pin shown to one player (12 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas8 owner postgres'
db -U supabase_admin -d atlas8 -f "$here/stubs.sql"
db -U postgres -d atlas8 -f "$here/pin_reveals.sql"
# Scene art: its picture to joined players only, while it's up (12 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas9 owner postgres'
db -U supabase_admin -d atlas9 -f "$here/stubs.sql"
db -U postgres -d atlas9 -f "$here/scene_art.sql"
# Players ask the Archivist on the GM's Claude key, up to a monthly cap (14 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas10 owner postgres'
db -U supabase_admin -d atlas10 -f "$here/stubs.sql"
db -U postgres -d atlas10 -f "$here/players_archivist.sql"
# Cloud space per account: 300 MB of files each unless the owner of the project says otherwise (15 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas11 owner postgres'
db -U supabase_admin -d atlas11 -f "$here/stubs.sql"
db -U postgres -d atlas11 -f "$here/storage_limits.sql"
# Pages that belong to a campaign: players get only their own campaign's (16 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas12 owner postgres'
db -U supabase_admin -d atlas12 -f "$here/stubs.sql"
db -U postgres -d atlas12 -f "$here/campaign_pages.sql"
# An invite link names its world and who sent it, to the signed-in holder of a link that works (20 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas13 owner postgres'
db -U supabase_admin -d atlas13 -f "$here/stubs.sql"
db -U postgres -d atlas13 -f "$here/invite_preview.sql"
# Reports: anyone signed in sends one, nobody but the owner of the project reads them (30 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas14 owner postgres'
db -U supabase_admin -d atlas14 -f "$here/stubs.sql"
db -U postgres -d atlas14 -f "$here/reports.sql"
# Remove and block: a blocked player's invite links let them in no more (30 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas15 owner postgres'
db -U supabase_admin -d atlas15 -f "$here/stubs.sql"
db -U postgres -d atlas15 -f "$here/block_players.sql"
# The database as it is live: every migration, and the rules that must always hold.
db -U supabase_admin -d postgres -c 'create database atlas3 owner postgres'
db -U supabase_admin -d atlas3 -f "$here/stubs.sql"
db -U postgres -d atlas3 -v example="$tmp/example-world.sql" -f "$here/latest.sql"
node --disable-warning=ExperimentalWarning "$here/shared-asset.test.mjs"
node --disable-warning=ExperimentalWarning "$here/ask-archivist.test.mjs"
