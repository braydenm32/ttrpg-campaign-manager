#!/bin/sh
# The changes of 30 December 2026, and the lift guard of 2 January 2027, say they can go live in any order. Here they do, first to last on one
# scratch database and last to first on another, and the two servers must end up with the same functions,
# rights and rules. run.sh runs it (PGHOST and PGPORT say where; the databases are made and dropped here).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
files="20261230100001_plain_box_passages 20261230110001_token_facts 20261230120001_link_without_purse 20261230130001_pages_in_play 20261230140001_shop_prices 20261230150001_shop_piles 20261231210001_portrait_names 20270102100000_lift_guard"
back=""
for f in $files; do back="$f $back"; done
q() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }
build() {
  name=$1; shift
  q -U supabase_admin -d postgres -c "drop database if exists $name" -c "create database $name owner postgres" 2>/dev/null
  q -U supabase_admin -d "$name" -f "$here/stubs.sql"
  q -U postgres -d "$name" -f "$here/live_20261220.sql" 2>/dev/null
  for f in "$@"; do q -U postgres -d "$name" -c 'set client_min_messages = warning' -f "$here/../migrations/$f.sql" >/dev/null; done
}
# Every function with its rights, and every rule, as one line each. Blank lines and comments don't count.
said() {
  q -At -U postgres -d "$1" -c "
    select p.oid::regprocedure || ' ' || coalesce(p.proacl::text, '') || ' ' || md5(regexp_replace(regexp_replace(pg_get_functiondef(p.oid), '\s*--[^\n]*', '', 'g'), '\s+', ' ', 'g'))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'
    union all select policyname || ' ' || cmd || ' ' || roles::text || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') from pg_policies
    order by 1"
}
build order_a $files
build order_b $back
a=$(said order_a); b=$(said order_b)
if [ "$a" != "$b" ]; then
  echo 'The order the changes go live in makes a difference. First to last:'
  echo "$a" | grep -vxF "$b" || true
  echo 'Last to first:'
  echo "$b" | grep -vxF "$a" || true
  exit 1
fi
echo "any order: the same $(echo "$a" | wc -l | tr -d ' ') functions and rules, first to last and last to first"
