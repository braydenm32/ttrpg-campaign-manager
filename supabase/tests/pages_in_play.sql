-- Tests 20261230130001_pages_in_play.sql on a scratch database: a player who reads a
-- session gets the pages that came up in play, never the rest of the plan, and still never a page kept from them.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas17 -f supabase/tests/pages_in_play.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

-- Six pages players may see, all in the plan, and sessions in every state. The planned page that never
-- came up is "planned-unused"; "sneak" came up but is GM only.
insert into public.records (world_id, table_name, id, data)
select '10000000-0000-4000-8000-000000000001', 'entities', id, jsonb_build_object('id', id, 'worldId', '10000000-0000-4000-8000-000000000001', 'type', 'npc', 'name', id, 'visibility', vis, 'summary', '', 'body', '', 'gmNotes', '', 'tags', '[]'::jsonb, 'fields', '[]'::jsonb, 'createdAt', 1)
from (values ('planned-unused', 'players'), ('scene', 'players'), ('present', 'players'), ('foe', 'players'), ('added', 'players'), ('sneak', 'gm')) v(id, vis);
create table t.cases (id text primary key, extra jsonb, want jsonb);
insert into t.cases values
  ('started', '{"startedAt": 5, "playStart": {"entityIds": ["planned-unused", "scene", "present", "foe", "sneak"]}, "lectern": {"sceneId": "scene", "presentIds": ["present", "sneak"], "combat": {"combatants": [{"entityId": "foe"}, {"name": "Rat"}]}}}', '["scene", "present", "foe", "added"]'),
  ('started-played', '{"startedAt": 5, "playedAt": 9, "recap": "We won.", "playStart": {"entityIds": ["planned-unused", "scene", "present", "foe", "sneak"]}}', '["added"]'),
  ('started-empty-plan', '{"startedAt": 5, "playStart": {"entityIds": []}}', '["planned-unused", "scene", "present", "foe", "added"]'),
  ('started-old', '{"startedAt": 5, "lectern": {"presentIds": ["present"]}}', '["present"]'),
  ('started-old-bare', '{"startedAt": 5}', '["planned-unused", "scene", "present", "foe", "added"]'),
  ('never-started-played', '{"playedAt": 9}', '["planned-unused", "scene", "present", "foe", "added"]'),
  ('never-started-recap', '{"recap": "We talked."}', '["planned-unused", "scene", "present", "foe", "added"]'),
  ('never-started-past', '{"date": "2020-01-01"}', '["planned-unused", "scene", "present", "foe", "added"]'),
  ('never-started-overdue', '{"date": "2026-11-30", "createdAt": 1795800000000}', '[]'),
  ('to-come', '{}', '[]'),
  ('odd', '{"startedAt": 5, "playStart": {"entityIds": "x"}, "lectern": {"presentIds": 3, "combat": []}}', '["planned-unused", "scene", "present", "foe", "added"]');
insert into public.records (world_id, table_name, id, data)
select '10000000-0000-4000-8000-000000000001', 'sessions', id, '{"worldId": "10000000-0000-4000-8000-000000000001", "campaignId": "camp1", "number": 9, "title": "T", "date": "2999-01-01", "visibility": "players", "recap": "", "notes": "", "createdAt": 1,
  "entityIds": ["planned-unused", "scene", "present", "foe", "added", "sneak"]}'::jsonb || jsonb_build_object('id', id) || extra from t.cases;

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261230130001_pages_in_play.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261230130001_pages_in_play.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create table t.diffs as
select s.label, d.path, d.before, d.after from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');

select t.is('before: every page of the plan went to players', t.ent(t.v('before', 'W1 p1'), 'started', 'sessions')->'entityIds', '["planned-unused", "scene", "present", "foe", "added"]');
select t.is(c.id || ' (' || s.label || ')', t.ent(s.view, c.id, 'sessions')->'entityIds', c.want)
from t.cases c, t.snap s where s.phase = 'after' and s.label in ('W1 anon', 'W1 p1', 'W1 p2', 'W1 cogm');
select t.check('a page players don''t get is never named, in play or not (' || label || ')', view::text not like '%"sneak"%') from t.snap where phase = 'after' and view is not null and label like 'W1%';
select t.is('the made-up world''s own session keeps the pages it had (' || label || ')', t.ent(view, 's1', 'sessions')->'entityIds', t.ent(t.v('before', label), 's1', 'sessions')->'entityIds')
from t.snap where phase = 'after' and label in ('W1 anon', 'W1 p1', 'W1 p2');
select t.check('the pages themselves still go out (' || label || ')', t.ent(view, 'planned-unused') is not null) from t.snap where phase = 'after' and label in ('W1 anon', 'W1 p1');
select t.check('nothing the Lectern or the start keeps goes along (' || label || ')', view::text !~ '"(lectern|playStart|startedAt|playedAt|presentIds)"') from t.snap where phase = 'after' and view is not null and label like 'W1%';
select t.check('nothing changes but the pages under those sessions (' || l.label || ')', not exists (select 1 from t.diffs d where d.label = l.label and not (d.path ~ '\.sessions\[[a-z-]+\]\.entityIds')),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 150) || ' -> ' || left(coalesce(d.after::text, 'none'), 150), E'\n') from t.diffs d where d.label = l.label and not (d.path ~ '\.sessions\[[a-z-]+\]\.entityIds')), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running it again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label)) from t.snap a where a.phase = 'after';
select t.check('the functions that were there keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('a session whose list can''t be read gives none, and no error', public.pages_in_play('{"playedAt": 9, "entityIds": null}') = '{}' and public.pages_in_play('{"playedAt": 9}') = '{}' and public.pages_in_play('{"startedAt": 1, "entityIds": "x"}') = '{}');
select t.check('nobody signed in can use the helper', t.fails($q$select public.pages_in_play('{}')$q$, t.who('alice')) like '%permission denied%');
\ir finish.sql
