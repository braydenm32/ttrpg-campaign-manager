-- Tests 20261231206000_newest_claudes.sql on a scratch database: the players' Archivist takes the three
-- newest Claudes, a world set to an earlier one keeps it, nothing else is taken, and the app can ask
-- which ones there are.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas36 -f supabase/tests/newest_claudes.sql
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
select t.check('set to Opus 5.5 before', t.run($q$insert into public.archivist_settings (world_id, open, model) values ('10000000-0000-4000-8000-000000000001', true, 'claude-opus-5-5')$q$, t.who('gm')) is null);
select t.check('Opus 5.6 is not taken before', t.fails($q$update public.archivist_settings set model = 'claude-opus-5-6'$q$, t.who('gm')) like '23514%');
\ir ../migrations/20261231206000_newest_claudes.sql
-- Safe to run twice.
\ir ../migrations/20261231206000_newest_claudes.sql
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

select t.is('the world keeps the one it had', (select to_jsonb(model) from public.archivist_settings), '"claude-opus-5-5"');
create function t.picked(m text) returns text language plpgsql as $$
begin
  return coalesce(t.run(format('update public.archivist_settings set model = %L', m), t.who('gm')),
    public.archivist_reserve('10000000-0000-4000-8000-000000000001', t.who('alice'), 0.01)->>'model');
end $$;
select t.is('its GM can pick ' || m || ', and a question is booked for it', to_jsonb(t.picked(m)), to_jsonb(m))
from unnest(public.archivist_models() || array['claude-sonnet-5-5', 'claude-opus-5-5']) m;
select t.check('nothing else is taken', t.fails($q$update public.archivist_settings set model = 'claude-mythos-5-2'$q$, t.who('gm')) like '23514%');
select t.check('a player can not set it', t.run($q$update public.archivist_settings set model = 'claude-haiku-5-5'$q$, t.who('alice')) is null);
select t.check('and it stays', (select model <> 'claude-haiku-5-5' from public.archivist_settings));
select t.check('a new world starts with Sonnet 5.6', t.run($q$insert into public.archivist_settings (world_id) values ('30000000-0000-4000-8000-000000000003')$q$, t.who('gm2')) is null);
select t.check('it really does', (select model = 'claude-sonnet-5-6' from public.archivist_settings where world_id = '30000000-0000-4000-8000-000000000003'));
select t.is('the app reads the list', t.ask('public.archivist_models()', t.who('gm')), '["claude-sonnet-5-6", "claude-haiku-5-5", "claude-opus-5-6"]');
select t.check('signed in only', t.ask('public.archivist_models()', null)->>'error' like '42501%');

\ir finish.sql
