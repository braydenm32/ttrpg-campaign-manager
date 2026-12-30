-- Tests 20261230120001_link_without_purse.sql on a scratch database: a stranger with the
-- public link gets no purse, players who joined still do, and nothing else changes.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas16 -f supabase/tests/link_without_purse.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

update public.records set data = data || '{"partyCoin": [{"name": "CANARYcoin", "amount": 741}, {"name": "gp", "amount": 12}]}'
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261230120001_link_without_purse.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261230120001_link_without_purse.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create table t.diffs as
select s.label, d.path, d.before, d.after from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');

select t.check('before: the link carried the purse', t.v('before', 'W1 anon')::text like '%CANARYcoin%' and t.v('before', 'W1 shared_world')::text like '%CANARYcoin%');
select t.check('after: it doesn''t, nor a mark that there is one (' || label || ')', view::text not like '%CANARYcoin%' and not view->'world' ? 'partyCoin')
from t.snap where phase in ('after', 'again') and label in ('W1 anon', 'W1 shared_world');
select t.is('joined players still get it whole (' || label || ')', view->'world'->'partyCoin', '[{"name": "CANARYcoin", "amount": 741}, {"name": "gp", "amount": 12}]')
from t.snap where phase = 'after' and label in ('W1 p1', 'W1 p2', 'W1 p3', 'W1 cogm');
select t.check('...through the app''s own call too', t.v('after', 'W1 member_world p1')::text like '%CANARYcoin%');
select t.check('nothing changes but the purse, for the link (' || l.label || ')', not exists (select 1 from t.diffs d where d.label = l.label and not (d.path like '%.partyCoin' and d.label in ('W1 anon', 'W1 shared_world'))),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 150) || ' -> ' || left(coalesce(d.after::text, 'none'), 150), E'\n') from t.diffs d where d.label = l.label and not (d.path like '%.partyCoin' and d.label in ('W1 anon', 'W1 shared_world'))), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running it again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label)) from t.snap a where a.phase = 'after';
select t.check('the functions that were there keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
\ir finish.sql
