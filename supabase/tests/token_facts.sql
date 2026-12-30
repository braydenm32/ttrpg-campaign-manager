-- Tests 20261230110001_token_facts.sql on a scratch database: a token reaches players
-- with its side, its combatant and its size, and nothing else kept on it does.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas15 -f supabase/tests/token_facts.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

-- Tokens as the app writes them, one from an early test build with who may move it, and ones with things
-- on them that have no business there ("CANARY"). One is GM only, one is shown to Alice alone.
insert into public.records (world_id, table_name, id, data)
select '10000000-0000-4000-8000-000000000001', 'pins', d->>'id', d || '{"worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "kind": "point", "position": [5, 5], "note": ""}' from (values
($${"id": "tok-wren", "label": "Wren", "color": "#4fc3f7", "entityId": "ent-wren", "visibility": "players", "token": {"side": "pc"}}$$::jsonb),
($${"id": "tok-ogre", "label": "Enemy 2", "color": "#e57373", "visibility": "players", "token": {"side": "foe", "fighter": "7c0e8a52-59f8-4a50-9d8f-0b7f1f0a1111", "size": "large"}}$$::jsonb),
($${"id": "tok-ally", "label": "Ally 1", "color": "#cfd8dc", "visibility": "players", "token": {"side": "ally", "fighter": "c1", "size": "gargantuan"}}$$::jsonb),
($${"id": "tok-old", "label": "Silas", "color": "#ffb74d", "visibility": "players", "token": {"side": "pc", "movers": ["00000000-0000-4000-8000-0000000000b2"], "hp": 3, "name": "CANARYname", "secret": {"note": "CANARYdeep"}}}$$::jsonb),
($${"id": "tok-odd", "label": "Odd", "color": "#ffffff", "visibility": "players", "token": {"side": "CANARYside", "fighter": "CANARY not an id", "size": "CANARYsize"}}$$::jsonb),
($${"id": "tok-list", "label": "List", "color": "#ffffff", "visibility": "players", "token": ["CANARYlist"]}$$::jsonb),
($${"id": "tok-none", "label": "Plain pin", "color": "#ffffff", "visibility": "players", "token": null}$$::jsonb),
($${"id": "tok-hid", "label": "CANARYhidden", "color": "#e57373", "visibility": "gm", "token": {"side": "foe"}}$$::jsonb),
($${"id": "tok-one", "label": "Whisper", "color": "#e57373", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b1"], "token": {"side": "foe", "size": "huge", "movers": ["CANARYmover"]}}$$::jsonb)
) x(d);

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261230110001_token_facts.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261230110001_token_facts.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create table t.diffs as
select s.label, d.path, d.before, d.after from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');

create function t.tok(view jsonb, id text) returns jsonb language sql immutable as $$ select t.ent(view, id, 'pins')->'token' $$;
create view t.w1 as select phase, label, view from t.snap where view is not null and label like 'W1%';

select t.check('before: a stranger was sent who may move a token and whatever else was on it', t.v('before', 'W1 anon')::text like '%CANARYdeep%'
  and t.tok(t.v('before', 'W1 anon'), 'tok-old')->'movers' is not null);
select t.check('nothing planted on a token reaches anyone (' || label || ')', view::text !~ 'CANARY') from t.w1 where phase in ('after', 'again');
select t.check('nobody''s account number is on a token (' || label || ')', not exists (select 1 from jsonb_array_elements(view->'pins') p where p->'token' ? 'movers')
  and not exists (select 1 from jsonb_array_elements(view->'pins') p where (p->'token')::text like '%00000000-0000-4000-8000%')) from t.w1 where phase = 'after';
select t.check('a token holds only its side, its combatant and its size (' || label || ')',
  not exists (select 1 from jsonb_array_elements(view->'pins') p, jsonb_object_keys(case when jsonb_typeof(p->'token') = 'object' then p->'token' else '{}' end) k where k not in ('side', 'fighter', 'size'))) from t.w1 where phase = 'after';
select t.is('a character''s token arrives as it was (' || label || ')', t.tok(view, 'tok-wren'), '{"side": "pc"}') from t.w1 where phase = 'after';
select t.is('a large foe keeps its side, its combatant and its size (' || label || ')', t.tok(view, 'tok-ogre'), '{"side": "foe", "fighter": "7c0e8a52-59f8-4a50-9d8f-0b7f1f0a1111", "size": "large"}') from t.w1 where phase = 'after';
select t.is('so does a gargantuan ally (' || label || ')', t.tok(view, 'tok-ally'), '{"side": "ally", "fighter": "c1", "size": "gargantuan"}') from t.w1 where phase = 'after';
select t.is('a side, a combatant and a size the app doesn''t know read as the app reads them', t.tok(t.v('after', 'W1 p1'), 'tok-odd'), '{"side": "foe"}');
select t.is('something that isn''t a token''s shape is a plain foe token, as in the app', t.tok(t.v('after', 'W1 p1'), 'tok-list'), '{"side": "foe"}');
select t.check('a pin that is no token stays a pin (' || label || ')', t.ent(view, 'tok-none', 'pins') is not null and coalesce(t.ent(view, 'tok-none', 'pins')->'token', 'null') = 'null' and not t.ent(view, 'pin-1', 'pins') ? 'token') from t.w1 where phase = 'after';
select t.is('a token shown to Alice alone is hers, with its size', t.tok(t.v('after', 'W1 p1'), 'tok-one'), '{"side": "foe", "size": "huge"}');
select t.check('...and nobody else''s', t.ent(t.v('after', 'W1 p2'), 'tok-one', 'pins') is null and t.ent(t.v('after', 'W1 anon'), 'tok-one', 'pins') is null);
select t.check('the rest of a token''s pin is as it was: its name, ring, spot and page', t.ent(t.v('after', 'W1 p1'), 'tok-old', 'pins') - 'token' = t.ent(t.v('before', 'W1 p1'), 'tok-old', 'pins') - 'token');
select t.check('nothing changes but what was on those tokens (' || l.label || ')', not exists (select 1 from t.diffs d where d.label = l.label and not (d.path ~ '\.pins\[tok-[a-z]+\]\.token')),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 150) || ' -> ' || left(coalesce(d.after::text, 'none'), 150), E'\n') from t.diffs d where d.label = l.label and not (d.path ~ '\.pins\[tok-[a-z]+\]\.token')), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running it again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label)) from t.snap a where a.phase = 'after';
select t.check('the functions that were there keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('nobody signed in can use the helper', t.fails($q$select public.player_token('{}')$q$, t.who('alice')) like '%permission denied%');
\ir finish.sql
