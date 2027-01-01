-- Tests 20261231201000_cloud_limits.sql on a scratch database: one thing of at most 2 MB, one world of at
-- most 50,000 things, one account of at most 50 cloud worlds, each refused in words; and everything
-- honest goes in, the whole Vael Ardith example as one import included.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas32 -v example=/tmp/example-world.sql -f supabase/tests/cloud_limits.sql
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
\ir ../migrations/20261231201000_cloud_limits.sql
-- Safe to run twice.
\ir ../migrations/20261231201000_cloud_limits.sql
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
-- A page of so many letters, sent as the app sends one (an upsert).
create function t.page(id text, letters integer, wid text default '10000000-0000-4000-8000-000000000001') returns text language sql as $$
  select format($q$insert into public.records (world_id, table_name, id, data) values (%L, 'entities', %L, jsonb_build_object('id', %L, 'worldId', %L, 'body', repeat('x', %s)))
    on conflict (table_name, id) do update set world_id = excluded.world_id, data = excluded.data, deleted = excluded.deleted$q$, wid, id, id, wid, letters)
$$;

-- ============ one thing ============
select t.check('a page of 1.9 MB goes in', t.run(t.page('big', 1900000), t.who('gm')) is null);
select t.is('one of 2.1 MB does not, in words', to_jsonb(t.run(t.page('bigger', 2200000), t.who('gm'))),
  '"P0001: It is too big for the cloud, which keeps up to 2 MB of writing for each page, map or session. Split it in two, or make it shorter."');
select t.check('nor may one that is there grow past it', t.run(t.page('big', 2200000), t.who('gm')) like 'P0001: It is too big%');
select t.check('a co-GM is held to the same', t.run(t.page('bigger', 2200000), t.who('cogm')) like 'P0001: It is too big%');
-- Bytes, not letters: Japanese takes three each.
select t.check('counted in bytes', t.run(replace(t.page('kana', 800000), '''x''', '''あ'''), t.who('gm')) like 'P0001: It is too big%');
-- One that was too big before the limit: put there without the trigger.
alter table public.records disable trigger record_not_too_big;
insert into public.records (world_id, table_name, id, data) values (:W1, 'entities', 'old', jsonb_build_object('id', 'old', 'worldId', :W1, 'body', repeat('x', 3000000)));
alter table public.records enable trigger record_not_too_big;
select t.check('one that was too big already may be saved as it is', t.run(t.page('old', 3000000), t.who('gm')) is null);
select t.check('and made shorter', t.run(t.page('old', 2900000), t.who('gm')) is null);
select t.check('but not longer', t.run(t.page('old', 2950000), t.who('gm')) like 'P0001: It is too big%');
select t.check('and deleted', t.run($q$update public.records set data = null, deleted = true where id = 'old'$q$, t.who('gm')) is null);
-- The whole Vael Ardith example goes in as one import, by its GM (measured: 645 rows, the biggest 57 KB).
\if :{?example}
select set_config('request.jwt.claim.sub', t.who('gm')::text, false);
set role authenticated;
\i :example
reset role;
select set_config('request.jwt.claim.sub', '', false);
select t.check('Vael Ardith goes in whole', (select count(*) > 600 from public.records where world_id = '20000000-0000-4000-8000-000000000002'));
select t.check('and its biggest thing is a thirtieth of the most', (select max(octet_length(data::text)) < 2 * 1024 * 1024 / 30 from public.records where world_id = '20000000-0000-4000-8000-000000000002'),
  (select max(octet_length(data::text)) || ' bytes' from public.records where world_id = '20000000-0000-4000-8000-000000000002'));
\endif

-- ============ one world ============
-- An honest giant: the whole example, forty times over, in one world, in batches as the app sends them.
create function t.fill(wid uuid, from_n integer, to_n integer, gone boolean default false) returns text language sql as $$
  select format($q$insert into public.records (world_id, table_name, id, data, deleted)
    select %L, 'pins', 'fill-' || n, case when %L then null else jsonb_build_object('id', 'fill-' || n, 'worldId', %L, 'label', 'Pin ' || n) end, %L from generate_series(%s, %s) n
    on conflict (table_name, id) do update set data = excluded.data, deleted = excluded.deleted$q$, wid, gone, wid, gone, from_n, to_n)
$$;
create temp table was as select count(*) filter (where not deleted) as living, count(*) as every from public.records where world_id = :W1;
grant select on was to authenticated;
select t.check('a world filled to 50,000 things', t.run(t.fill(:W1, 1, 50000 - (select living from was)::integer), t.who('gm')) is null);
select t.is('really 50,000', (select to_jsonb(count(*)) from public.records where world_id = :W1 and not deleted), '50000');
select t.is('one more is refused, in words', to_jsonb(t.run(t.page('one-more', 5), t.who('gm'))),
  '"P0001: This world has reached the most the cloud keeps for one world: 50,000 things (pages, pins, files and so on). Delete some you no longer need, then sync again."');
select t.check('nothing of a refused batch stays', not exists (select 1 from public.records where id = 'one-more'));
select t.check('a full world still saves a change', t.run(t.page('big', 10), t.who('gm')) is null);
select t.check('and a delete', t.run(t.fill(:W1, 1, 10, true), t.who('gm')) is null);
select t.check('which makes room', t.run(t.page('one-more', 5), t.who('gm')) is null);
select t.check('another world is not held back', t.run(t.page('elsewhere', 5, '30000000-0000-4000-8000-000000000003'), t.who('gm2')) is null);
-- Making and deleting for ever: the marks left behind count, up to 100,000 in all.
select t.check('deleted ones stay as marks', t.run(t.fill(:W1, 1, 40000, true), t.who('gm')) is null);
select t.check('new things go in again', t.run(t.fill(:W1, 60001, 99000), t.who('gm')) is null);
select t.check('until 100,000 rows in all', t.run(t.fill(:W1, 100001, 130000, true), t.who('gm')) like 'P0001: This world has reached%');
-- What counting costs a batch of 200 in a world that is nearly full.
create temp table took (ms numeric);
do $$
declare
  began timestamptz := clock_timestamp();
begin
  for n in 1 .. 10 loop
    perform t.run(t.fill('10000000-0000-4000-8000-000000000001', 200000 + n * 200, 200199 + n * 200), t.who('gm'), false);
  end loop;
  insert into took values (extract(epoch from clock_timestamp() - began) * 100);
end $$;
select t.check('a batch of 200 in a nearly full world takes under half a second', (select ms < 500 from took), (select round(ms) || ' ms' from took));

-- ============ one account ============
select t.is('the GM has two worlds', (select to_jsonb(count(*)) from public.cloud_worlds where owner = t.who('gm')), '2');
select t.check('up to 50 go in (' || n || ')', t.run(format('insert into public.cloud_worlds (id, name) values (%L, %L)', ('40000000-0000-4000-8000-' || lpad(n::text, 12, '0')), 'World ' || n), t.who('gm')) is null)
from generate_series(3, 50) n;
select t.is('the 51st is refused, in words', to_jsonb(t.run($q$insert into public.cloud_worlds (id, name) values ('40000000-0000-4000-8000-000000000099', 'One more')$q$, t.who('gm'))),
  '"P0001: Your account already keeps 50 worlds in the cloud, which is the most. Delete the cloud copy of one you no longer use, then try again."');
select t.check('another account is not held back', t.run($q$insert into public.cloud_worlds (id, name) values ('40000000-0000-4000-8000-000000000098', 'Theirs')$q$, t.who('gm2')) is null);
select t.check('a world in someone else''s name is still refused by the old rule', t.run(format($q$insert into public.cloud_worlds (id, name, owner) values ('40000000-0000-4000-8000-000000000097', 'Forged', %L)$q$, t.who('gm')), t.who('gm2')) like '42501%');
select t.check('renaming one is no new world', t.run($q$update public.cloud_worlds set name = 'Renamed' where id = '40000000-0000-4000-8000-000000000050'$q$, t.who('gm')) is null);
select t.check('deleting one makes room', t.run($q$delete from public.cloud_worlds where id = '40000000-0000-4000-8000-000000000050'$q$, t.who('gm')) is null);
select t.check('for one', t.run($q$insert into public.cloud_worlds (id, name) values ('40000000-0000-4000-8000-000000000099', 'One more')$q$, t.who('gm')) is null);
select t.check('nobody calls the checks by hand', not has_function_privilege('authenticated', 'public.' || f || '()', 'execute') and not has_function_privilege('anon', 'public.' || f || '()', 'execute'))
from unnest(array['record_not_too_big', 'world_not_too_full', 'account_not_too_many_worlds']) f;

\ir finish.sql
