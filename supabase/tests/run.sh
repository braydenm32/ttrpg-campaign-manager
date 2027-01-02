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
# The changes written on 30 December 2026, each on a fresh database with everything that was live before it.
# Each may go live by itself, whichever others are in (its own comment says so).
fresh() {
  db -U supabase_admin -d postgres -c "create database $1 owner postgres"
  db -U supabase_admin -d "$1" -f "$here/stubs.sql"
}
# Secret passages typed into a description, a summary or a detail; a token's facts; the link without the purse.
fresh atlas14; db -U postgres -d atlas14 -f "$here/plain_box_passages.sql"
fresh atlas15; db -U postgres -d atlas15 -f "$here/token_facts.sql"
fresh atlas16; db -U postgres -d atlas16 -f "$here/link_without_purse.sql"
# The pages under a session: those that came up in play.
fresh atlas17; db -U postgres -d atlas17 -f "$here/pages_in_play.sql"
# Shop prices, and one pile for two of the same (before and after the prices).
fresh atlas18; db -U postgres -d atlas18 -v prices="$here/prices.json" -f "$here/shop_prices.sql"
fresh atlas19; db -U postgres -d atlas19 -f "$here/shop_piles.sql"
fresh atlas19b; db -U postgres -d atlas19b -v prices=1 -f "$here/shop_piles.sql"
# Portraits named without the account number (before and after S11, when that is here).
fresh atlas20; db -U postgres -d atlas20 -f "$here/portrait_names.sql"
if [ -f "$here/../migrations/20261231204000_portraits_make_room.sql" ]; then
  fresh atlas20b; db -U postgres -d atlas20b -v room=1 -f "$here/portrait_names.sql"
fi
# All of them in one order and in the other: the same server either way.
PGPORT=$port PGHOST=$tmp sh "$here/any_order.sh"
# A world's GMs, and nobody else, hear at once that something in it changed (31 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas31 owner postgres'
db -U supabase_admin -d atlas31 -f "$here/stubs.sql"
db -U postgres -d atlas31 -f "$here/gms_hear_changes.sql"
# Limits on what one account can put in the cloud database (31 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas32 owner postgres'
db -U supabase_admin -d atlas32 -f "$here/stubs.sql"
db -U postgres -d atlas32 -v example="$tmp/example-world.sql" -f "$here/cloud_limits.sql"
# A deleted cloud world's place stays its owner's (31 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas33 owner postgres'
db -U supabase_admin -d atlas33 -f "$here/stubs.sql"
db -U postgres -d atlas33 -f "$here/world_places.sql"
# A co-GM link runs out after 7 days (31 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas34 owner postgres'
db -U supabase_admin -d atlas34 -f "$here/stubs.sql"
db -U postgres -d atlas34 -f "$here/cogm_links_run_out.sql"
# Players' portraits make room, and never go while shown somewhere (31 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas37 owner postgres'
db -U supabase_admin -d atlas37 -f "$here/stubs.sql"
db -U postgres -d atlas37 -f "$here/portraits_make_room.sql"
# An invite link says whether it works before anyone signs in (31 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas35 owner postgres'
db -U supabase_admin -d atlas35 -f "$here/stubs.sql"
db -U postgres -d atlas35 -f "$here/invite_check.sql"
# The players' Archivist offers the newest Claude models (31 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas36 owner postgres'
db -U supabase_admin -d atlas36 -f "$here/stubs.sql"
db -U postgres -d atlas36 -f "$here/newest_claudes.sql"
# Reports: anyone signed in sends one, nobody but the owner of the project reads them (30 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas21 owner postgres'
db -U supabase_admin -d atlas21 -f "$here/stubs.sql"
db -U postgres -d atlas21 -f "$here/reports.sql"
# Remove and block: a blocked player's invite links let them in no more (30 December 2026).
db -U supabase_admin -d postgres -c 'create database atlas22 owner postgres'
db -U supabase_admin -d atlas22 -f "$here/stubs.sql"
db -U postgres -d atlas22 -f "$here/block_players.sql"
# What an invite link says once blocking, links that run out and the signed-out answer are all in.
fresh atlas23; db -U postgres -d atlas23 -f "$here/invites_together.sql"
# A device's changes never go over another's unseen: the send that looks first, in one step (2 January 2027).
fresh atlas38; db -U postgres -d atlas38 -f "$here/send_records.sql"
# The database as it is live: every migration, and the rules that must always hold.
db -U supabase_admin -d postgres -c 'create database atlas3 owner postgres'
db -U supabase_admin -d atlas3 -f "$here/stubs.sql"
db -U postgres -d atlas3 -v example="$tmp/example-world.sql" -f "$here/latest.sql"
# Layers of a map players can lift: first the server as it is live (lift_pictures.sql, which needs no change), then
# the guard of 2 January 2027 on that same database.
fresh atlas39; db -U postgres -d atlas39 -f "$here/lift_guard.sql"
node --disable-warning=ExperimentalWarning "$here/shared-asset.test.mjs"
node --disable-warning=ExperimentalWarning "$here/ask-archivist.test.mjs"
