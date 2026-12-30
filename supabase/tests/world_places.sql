-- Tests 20261231202000_world_places.sql on a scratch database: once its owner has deleted a world's cloud
-- copy, only that account can upload it again; deleting the account frees its places; and nobody can
-- read or change the list.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas33 -f supabase/tests/world_places.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261231202000_world_places.sql
-- Safe to run twice.
\ir ../migrations/20261231202000_world_places.sql
\set phase after
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;

-- ============ What players receive: nothing changes ============
create table t.diffs as
select s.label, d.path, d.before, d.after
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing players receive changes', not exists (select 1 from t.diffs), coalesce((select string_agg(distinct label, ', ') from t.diffs), ''));
select t.check('the functions players are served by are untouched', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('no table that was there changes its rights', not exists (
  select 1 from jsonb_each(t.v('before', 'table rights')) b where b.value is distinct from t.v('after', 'table rights')->b.key));

\set W1 '''10000000-0000-4000-8000-000000000001'''
-- Runs a statement as someone and, if it went through, says whether something then holds.
create function t.did(sql text, who uuid, holds text) returns boolean language plpgsql as $$
declare
  yes boolean;
begin
  if t.run(sql, who) is not null then return false; end if;
  execute 'select ' || holds into yes;
  return coalesce(yes, false);
end $$;
create function t.upload(who text, wid text default '10000000-0000-4000-8000-000000000001') returns text language sql as $$
  select t.run(format('insert into public.cloud_worlds (id, name) values (%L, ''Test Realm'')', wid), t.who(who))
$$;
select t.is('no places before anything is deleted', (select to_jsonb(count(*)) from public.world_places), '0');
select t.check('a co-GM can not delete the world', t.did('delete from public.cloud_worlds where id = ' || quote_literal(:W1), t.who('cogm'),
  'exists (select 1 from public.cloud_worlds where id = ' || quote_literal(:W1) || ')'));
select t.check('its owner deletes the cloud copy', t.did('delete from public.cloud_worlds where id = ' || quote_literal(:W1), t.who('gm'),
  'not exists (select 1 from public.cloud_worlds where id = ' || quote_literal(:W1) || ')'));
select t.is('the co-GM can not take the place, and is told why', to_jsonb(t.upload('cogm')),
  '"P0001: This world’s place in the cloud belongs to the account that first put it there, so only that account can upload it again. Ask them to, or keep working on this device."');
select t.check('nor a player', t.upload('alice') like 'P0001: This world’s place%');
select t.check('nor a stranger', t.upload('stranger') like 'P0001: This world’s place%');
select t.check('nor in the owner''s name', t.run(format('insert into public.cloud_worlds (id, name, owner) values (%L, ''x'', %L)', :W1, t.who('gm')), t.who('cogm')) like '42501%');
select t.check('nor by moving a world of their own there', t.run(format('update public.cloud_worlds set id = %L where id = ''30000000-0000-4000-8000-000000000003''', :W1), t.who('gm2')) like 'P0001: This world’s place%');
select t.check('the owner uploads it again', t.upload('gm') is null);
select t.check('and owns it', (select owner = t.who('gm') from public.cloud_worlds where id = :W1));
select t.check('and may delete and upload once more', t.run('delete from public.cloud_worlds where id = ' || quote_literal(:W1), t.who('gm')) is null
  and t.upload('cogm') like 'P0001%' and t.upload('gm') is null);
select t.check('a world nobody had is anyone''s', t.upload('cogm', '50000000-0000-4000-8000-000000000001') is null);

-- The list itself.
select t.check('nobody signed in reads the list', t.ask('(select count(*) from public.world_places)', t.who('gm'))->>'error' like '42501%');
select t.check('nor signed out', t.ask('(select count(*) from public.world_places)', null)->>'error' like '42501%');
select t.check('nor changes it', t.run('delete from public.world_places', t.who('cogm')) like '42501%');

-- An account that goes takes its places with it (and can go at all).
select t.check('the GM deletes a second world', t.run($q$delete from public.cloud_worlds where id = '20000000-0000-4000-8000-000000000002'$q$, t.who('gm')) is null);
select t.check('whose place is kept', t.upload('cogm', '20000000-0000-4000-8000-000000000002') like 'P0001%');
select t.check('the GM''s account can be deleted, a world still in the cloud', t.did('select public.delete_my_account()', t.who('gm'),
  'not exists (select 1 from auth.users where id = t.who(''gm'')) and not exists (select 1 from public.cloud_worlds where id = ' || quote_literal(:W1) || ')'));
select t.is('nothing is kept about it', (select to_jsonb(count(*)) from public.world_places where owner = t.who('gm')), '0');
select t.check('then the table can carry on with it', t.upload('cogm') is null);
select t.check('nobody calls the checks by hand', not has_function_privilege('authenticated', 'public.' || f || '()', 'execute'))
from unnest(array['keep_world_place', 'world_place_is_mine']) f;

\ir finish.sql
