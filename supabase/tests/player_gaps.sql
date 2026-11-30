-- Tests 20261130000000_player_gaps.sql on a scratch database: what players receive before and after
-- (only the three gaps it closes may change), and set_my_detail (the Common Room's HP tile).
-- How to run it: supabase/tests/README.md (run.sh does it all, after security_audit.sql). It needs an
-- empty database owned by "postgres" with stubs.sql already loaded by a superuser, run as "postgres":
--   psql -U postgres -d atlas2 -v example=/tmp/example-world.sql -f supabase/tests/player_gaps.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

-- Everything that is live before this migration.
\ir ../migrations/20261022000000_cloud_sync_and_sharing.sql
\ir ../migrations/20261022010000_share_sessions_allowlist.sql
\ir ../migrations/20261022020000_player_invites.sql
\ir ../migrations/20261022030000_player_secrets_and_notes.sql
\ir ../migrations/20261022040000_for_passage_names.sql
\ir ../migrations/20261022050000_cogm_schedule_loot.sql
\ir ../migrations/20261022060000_boards_sounds_status_questions.sql
\ir ../migrations/20261023000000_fog_showing_relations_clocks.sql
\ir ../migrations/20261025000000_audit_fixes.sql
\ir ../migrations/20261025010000_features.sql
\ir ../migrations/20261026000000_round_two.sql
\ir ../migrations/20261026100000_delete_my_account.sql
\ir ../migrations/20261028000000_cover_without_reveal.sql
\ir ../migrations/20261028010000_map_secrets.sql
\ir ../migrations/20261029000000_gm_replies_and_new_characters.sql
\ir ../migrations/20261029010000_review_fixes.sql
\ir ../migrations/20261029020000_ai_keys.sql
\ir ../migrations/20261030000000_new_features.sql
\ir ../migrations/20261102000000_review_round5.sql
\ir ../migrations/20261103000001_between_sessions.sql
\ir ../migrations/20261103000003_reputation.sql
\ir ../migrations/20261105000000_map_packs.sql
\ir ../migrations/20261106000000_rename_players.sql
\ir ../migrations/20261107000000_security_audit.sql
\ir ../migrations/20261120000000_one_shot_reset.sql

\ir lib.sql
\ir seed.sql
\if :{?example}
\i :example
insert into public.character_claims (world_id, entity_id, user_id, approved)
select world_id, id, case data->>'name' when 'Varra Nine-Knuckles' then t.who('vera') else t.who('quinn') end, true
from public.records
where world_id = '20000000-0000-4000-8000-000000000002' and table_name = 'entities' and data->>'name' in ('Varra Nine-Knuckles', 'Quorl Many-Words');
\else
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');
\endif

-- What this migration is about, added to Test Realm: the party table's columns, two page types of the
-- GM's own (one only on a GM-only page), a GM-only table that a revealed table rolls on, a highlight
-- whose "who" links to a hidden page, and hit points on Wren's sheet (Alice plays Wren).
update public.records set data = data || $${"partyFields": ["AC", "True identity"],
  "customTypes": [{"id": "ships", "one": "Ship", "many": "Ships", "icon": "boat"}, {"id": "dopp", "one": "Doppelganger", "many": "Doppelgangers", "icon": "mask"}]}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';
insert into public.records (world_id, table_name, id, data)
select '10000000-0000-4000-8000-000000000001', 'entities', d->>'id', d from (values
($${"id": "ent-ship", "worldId": "10000000-0000-4000-8000-000000000001", "type": "custom", "customType": "ships", "name": "The Gull", "visibility": "players", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [], "createdAt": 1700000000020, "updatedAt": 1700000000020}$$::jsonb),
($${"id": "ent-dopp", "worldId": "10000000-0000-4000-8000-000000000001", "type": "custom", "customType": "dopp", "name": "The Fake Mayor", "visibility": "gm", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [], "createdAt": 1700000000021, "updatedAt": 1700000000021}$$::jsonb),
($${"id": "ent-cult", "worldId": "10000000-0000-4000-8000-000000000001", "type": "table", "name": "The Cult's Plans", "visibility": "gm", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [], "entries": ["Raise the dead"], "createdAt": 1700000000022, "updatedAt": 1700000000022}$$::jsonb),
($${"id": "ent-events", "worldId": "10000000-0000-4000-8000-000000000001", "type": "table", "name": "Street events", "visibility": "players", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [],
  "entries": ["You overhear {the cult's plans }", "{2d6} rats and {Rumours}", "{Nobody's table}"], "createdAt": 1700000000023, "updatedAt": 1700000000023}$$::jsonb)
) v(d);
update public.records set data = jsonb_set(data, '{highlights}', data->'highlights' || $$[{"id": "hl2", "kind": "award", "who": "[[Duke Orlov|the masked man]]", "text": "Best villain"}, {"id": "hl3", "kind": "moment", "text": "A quiet one"}]$$::jsonb)
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'sessions' and id = 's1';
update public.records set data = jsonb_set(data, '{fields}', $$[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "13/20"}, {"key": "HP", "value": "GM's own HP", "gm": true}, {"key": "Patron", "value": "[[Sister Vey|a friend]]"}]$$::jsonb)
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren';

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261130000000_player_gaps.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261130000000_player_gaps.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual text, expected text) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(to_jsonb(actual)::text, 'null') || ', wanted ' || coalesce(to_jsonb(expected)::text, 'null'))
$$;
create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create function t.has(view jsonb, words text) returns boolean language sql immutable as $$
  select exists (select 1 from t.strings(view) s where strpos(lower(s), lower(words)) > 0)
$$;
create table t.views (label text primary key, world text not null);
insert into t.views values
  ('W1 anon', 'W1'), ('W1 p1', 'W1'), ('W1 p2', 'W1'), ('W1 p3', 'W1'), ('W1 cogm', 'W1'),
  ('W1 shared_world', 'W1'), ('W1 member_world p1', 'W1'), ('W1 member_world p2', 'W1'),
  ('VA anon', 'VA'), ('VA pv1', 'VA'), ('VA pv2', 'VA'), ('VA shared_world', 'VA'), ('VA member_world pv1', 'VA');

-- ============ 0. The test sees the gaps the old player_view had ============
select t.check('0 before: the party table''s columns reach players', t.v('before', 'W1 p2')->'world' ? 'partyFields');
select t.check('0 before: a page type only GM-only pages use reaches players', t.has(t.v('before', 'W1 anon'), 'Doppelganger'));
select t.check('0 before: a GM-only table''s name reaches players in a line', t.has(t.v('before', 'W1 p2'), 'cult''s plans'));
select t.check('0 before: a highlight''s who links to a hidden page by name', t.has(t.v('before', 'W1 p2'), 'Duke Orlov|the masked man'));

-- ============ 1. GAP-4: the world record ============
select t.check('GAP-4 no partyFields (' || label || ')', not coalesce(t.v('after', label)->'world' ? 'partyFields', false)) from t.views where world = 'W1';
select t.is('GAP-4 only the page types of pages players get (' || label || ')', t.v('after', label)->'world'->'customTypes',
  '[{"id": "ships", "one": "Ship", "many": "Ships", "icon": "boat"}]'::jsonb) from t.views where world = 'W1';
select t.check('GAP-4 no Doppelganger anywhere (' || label || ')', not t.has(t.v('after', label), 'Doppelganger')) from t.views where world = 'W1';
select t.check('GAP-4 a world without page types gets none (' || label || ')', not coalesce(t.v('after', label)->'world' ? 'customTypes', false)
  or jsonb_typeof(t.v('after', label)->'world'->'customTypes') = 'array') from t.views where world = 'VA';

-- ============ 2. GAP-3: table lines ============
select t.is('GAP-3 a hidden table reads "something"; dice, tables players get and unknown names stay (' || label || ')',
  t.ent(t.v('after', label), 'ent-events')->'entries',
  '["You overhear something", "{2d6} rats and {Rumours}", "{Nobody''s table}"]'::jsonb) from t.views where world = 'W1';
select t.check('GAP-3 no cult''s plans anywhere (' || label || ')', not t.has(t.v('after', label), 'cult''s plans')) from t.views where world = 'W1';
select t.is('GAP-3 player_table_refs with nothing hidden changes nothing', public.player_table_refs('a {x} b', '{}'), 'a {x} b');
select t.is('GAP-3 player_table_refs: several, odd spaces and capitals', public.player_table_refs('{ Foo }{bar}{FOO} end', array['foo']), 'something{bar}something end');

-- ============ 3. GAP-6: highlights ============
select t.is('GAP-6 who goes through player_links (W1 p2)', (select h->'who' from jsonb_array_elements(t.ent(t.v('after', 'W1 p2'), 's1', 'sessions')->'highlights') h where h->>'id' = 'hl2'), '"the masked man"'::jsonb);
select t.is('GAP-6 a plain who is unchanged (W1 p2)', (select h->'who' from jsonb_array_elements(t.ent(t.v('after', 'W1 p2'), 's1', 'sessions')->'highlights') h where h->>'id' = 'hl1'), '"Wren"'::jsonb);
select t.is('GAP-6 no who stays no who (W1 p2)', (select h->'who' from jsonb_array_elements(t.ent(t.v('after', 'W1 p2'), 's1', 'sessions')->'highlights') h where h->>'id' = 'hl3'), 'null'::jsonb);
select t.is('GAP-6 Alice (who may see the duke) gets the link (W1 p1)', (select h->'who' from jsonb_array_elements(t.ent(t.v('after', 'W1 p1'), 's1', 'sessions')->'highlights') h where h->>'id' = 'hl2'), '"[[Duke Orlov|the masked man]]"'::jsonb);

-- ============ 4. Nothing else changes ============
create function t.why(label text, path text, b jsonb, a jsonb) returns text language plpgsql stable as $$
begin
  if path = '$.world.partyFields' and a is null then return 'GAP-4 party columns'; end if;
  if (path ~ '^\$\.world\.customTypes' ) and label like 'W1 %' then return 'GAP-4 page types'; end if;
  if label like 'W1 %' and path = '$.entities[ent-events].entries[0]' then return 'GAP-3 table name'; end if;
  if label like 'W1 %' and path = '$.sessions[s1].highlights[hl2].who' then return 'GAP-6 who'; end if;
  return null;
end $$;
create table t.diffs as
select s.label, d.path, d.before, d.after, t.why(s.label, d.path, d.before, d.after) as why
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing changes but the fixes (' || l.label || ')',
  not exists (select 1 from t.diffs d where d.label = l.label and d.why is null),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 300) || ' -> ' || left(coalesce(d.after::text, 'none'), 300), E'\n')
    from t.diffs d where d.label = l.label and d.why is null), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running the migration again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label))
from t.snap a where a.phase = 'after';
select t.check('functions keep their arguments, rights, owner and settings', t.v('before', 'functions') = t.v('after', 'functions'),
  t.v('before', 'functions')::text || E'\n -> ' || t.v('after', 'functions')::text);
select t.check('table rights are unchanged', t.v('before', 'table rights') = t.v('after', 'table rights'));
select t.check('player_table_refs is for player_view only', not has_function_privilege('authenticated', 'public.player_table_refs(text, text[])', 'execute')
  and not has_function_privilege('anon', 'public.player_table_refs(text, text[])', 'execute'));

-- ============ 5. set_my_detail ============
create function t.wren_fields() returns jsonb language sql stable as $$
  select data->'fields' from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren'
$$;
select t.is('set_my_detail: Alice changes Wren''s HP when it still holds what she saw',
  t.ask($q$public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'HP', '8/20', '13/20')$q$, t.who('alice')),
  '{"ok": true, "value": "8/20"}'::jsonb);
select t.is('set_my_detail: only that one detail changed (the GM-only HP and the rest are as they were)', t.wren_fields(),
  $$[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "8/20"}, {"key": "HP", "value": "GM's own HP", "gm": true}, {"key": "Patron", "value": "[[Sister Vey|a friend]]"}]$$::jsonb);
select t.check('set_my_detail: it stamps who and when', (select updated_by = t.who('alice') and (data->>'updatedAt')::bigint > 1700000000006
  from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren'));
select t.is('set_my_detail: a copy older than the GM''s change writes nothing and says what it is now',
  t.ask($q$public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'HP', '5/20', '13/20')$q$, t.who('alice')),
  '{"ok": false, "value": "8/20"}'::jsonb);
select t.is('set_my_detail: ...and it is still 8/20', (select f->>'value' from jsonb_array_elements(t.wren_fields()) f where f->>'key' = 'HP' and f->>'gm' is null), '8/20');
select t.is('set_my_detail: what the player sees of a link counts as what it holds (Alice sees "a friend": she can''t see Sister Vey)',
  t.ask($q$public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'Patron', 'x', 'a friend')$q$, t.who('alice'), false),
  '{"ok": true, "value": "x"}'::jsonb);
select t.is('set_my_detail: and so does what is stored',
  t.ask($q$public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'Patron', 'x', '[[Sister Vey|a friend]]')$q$, t.who('alice'), false),
  '{"ok": true, "value": "x"}'::jsonb);
select t.is('set_my_detail: a detail that isn''t there',
  t.ask($q$public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'Level', '3', '2')$q$, t.who('alice')),
  '{"ok": false, "value": null}'::jsonb);
select t.check('set_my_detail: Bob can''t change Wren', t.fails($q$select public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'HP', '1/20', '8/20')$q$, t.who('bob')) like '%character you play%');
select t.check('set_my_detail: Cara (not approved yet) can''t change Mira', t.fails($q$select public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-mira', 'HP', '1', '')$q$, t.who('cara')) like '%character you play%');
select t.check('set_my_detail: signed out, nothing', t.fails($q$select public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'HP', '1/20', '8/20')$q$, null) is not null);
select t.check('set_my_detail: a stranger, nothing', t.fails($q$select public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'HP', '1/20', '8/20')$q$, t.who('stranger')) like '%character you play%');
select t.check('set_my_detail: GM-only HP still untouched', (select f->>'value' from jsonb_array_elements(t.wren_fields()) f where f->>'gm' = 'true') = 'GM''s own HP');

\o
\pset footer off
\echo
\echo 'What changed in what each viewer receives, by fix:'
select label as "view", coalesce(why, 'NOT EXPLAINED') as "change", count(*) as "places" from t.diffs group by 1, 2 order by 1, 2;
\echo 'Checks that failed (none is good):'
select seq as "#", name as "check", detail from t.results where not ok order by seq;
select count(*) filter (where ok) as "passed", count(*) filter (where not ok) as "failed" from t.results;
do $$
declare
  bad integer := (select count(*) from t.results where not ok);
begin
  if bad > 0 then
    raise exception '% of % checks failed', bad, (select count(*) from t.results);
  end if;
end $$;
