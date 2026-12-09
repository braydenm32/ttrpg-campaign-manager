-- Tests 20261209000000_link_details.sql on a scratch database: what players receive before and after
-- (only details that link to a page may change), and that a player's own edits keep such details.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas5 -f supabase/tests/link_details.sql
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
\ir ../migrations/20261130000000_player_gaps.sql
\ir ../migrations/20261201000000_players_round5.sql
\ir ../migrations/20261202000000_page_suggestions.sql
\ir ../migrations/20261203000000_review_server_fixes.sql

\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

-- What this migration is about, added to Test Realm. On the inn (a page everyone gets): a link to the
-- Duke (GM only, revealed to Alice alone), a link to Old Tom (everyone gets him), a link to a page
-- that is gone, a date with its calendar day, and a GM-only link. On Wren (Alice plays her): a link to
-- Sister Vey (GM only), a link to Old Tom, a date and her hit points.
update public.records set data = data || $${"fields": [{"key": "Owner", "value": "[[Duke Orlov|someone]]"}, {"key": "Rooms", "value": "6"}, {"key": "Secret", "value": "[[Duke Orlov]]", "gm": true},
    {"key": "Patron", "value": "Duke Orlov", "to": "ent-duke"}, {"key": "Keeper", "value": "Old Tom", "to": "ent-tom"}, {"key": "Ghost", "value": "Brother Nobody", "to": "ent-gone"},
    {"key": "Founded", "value": "3 Ashfall 12", "when": {"year": 12, "month": 8, "day": 3}}, {"key": "Spy", "value": "Old Tom", "to": "ent-tom", "gm": true}]}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-inn';
update public.records set data = data || $${"fields": [{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "13/20"}, {"key": "Mentor", "value": "Sister Vey", "to": "ent-vey"},
    {"key": "Friend", "value": "Old Tom", "to": "ent-tom"}, {"key": "Born", "value": "1 Thawmere 990", "when": {"year": 990, "month": 1, "day": 1}}, {"key": "Doom", "value": "Dies in act 3", "gm": true}]}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren';

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261209000000_link_details.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261209000000_link_details.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create function t.has(view jsonb, words text) returns boolean language sql immutable as $$
  select exists (select 1 from t.strings(view) s where strpos(lower(s), lower(words)) > 0)
$$;
create function t.wren() returns jsonb language sql stable as $$
  select data->'fields' from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren'
$$;
/* The names of a page's details in a view, in order. */
create function t.keys_of(view jsonb, id text) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(f->'key'), '[]') from jsonb_array_elements(t.ent(view, id)->'fields') f
$$;
/* Wren's sheet as Alice's copy shows it. */
create function t.alice_sheet() returns jsonb language sql stable as $$
  select jsonb_build_object('summary', e->>'summary', 'fields', e->'fields', 'playerBody', e->>'playerBody')
  from jsonb_array_elements(public.player_view('10000000-0000-4000-8000-000000000001', t.who('alice'))->'entities') e where e->>'id' = 'ent-wren'
$$;
create table t.views (label text primary key, duke_hidden boolean not null);
insert into t.views values ('W1 anon', true), ('W1 p1', false), ('W1 p2', true), ('W1 p3', true), ('W1 cogm', true),
  ('W1 shared_world', true), ('W1 member_world p1', false), ('W1 member_world p2', true);

-- ============ 0. What players receive: only details that link to a page change ============
create table t.diffs as
select s.label, d.path, d.before, d.after,
  case when d.path in ('$.entities[ent-inn].fields', '$.entities[ent-wren].fields') then 'details that link to a page' end as why
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing changes but details that link to a page (' || l.label || ')',
  not exists (select 1 from t.diffs d where d.label = l.label and d.why is null),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 200) || ' -> ' || left(coalesce(d.after::text, 'none'), 200), E'\n')
    from t.diffs d where d.label = l.label and d.why is null), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running the migration again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label))
from t.snap a where a.phase = 'after';
select t.check('the functions keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));

-- ============ 1. A page everyone gets ============
select t.check('before: the Duke''s name went out in the detail (' || label || ')', t.has(t.v('before', label), 'Duke Orlov')) from t.views where duke_hidden;
select t.check('the Duke''s name reaches nobody he''s hidden from (' || label || ')', not t.has(t.v('after', label), 'Duke Orlov')) from t.views where duke_hidden;
select t.is('whoever can''t see the Duke gets the inn without that detail (' || label || ')', t.keys_of(t.v('after', label), 'ent-inn'), '["Owner", "Rooms", "Keeper", "Founded"]')
from t.views where duke_hidden;
select t.is('Alice, who can see the Duke, gets the link to him (' || label || ')', t.keys_of(t.v('after', label), 'ent-inn'), '["Owner", "Rooms", "Patron", "Keeper", "Founded"]')
from t.views where not duke_hidden;
select t.is('...whole: the name and the page', (select f from jsonb_array_elements(t.ent(t.v('after', 'W1 p1'), 'ent-inn')->'fields') f where f->>'key' = 'Patron'),
  '{"key": "Patron", "value": "Duke Orlov", "to": "ent-duke"}');
select t.is('a link to a page everyone gets arrives whole', (select f from jsonb_array_elements(t.ent(t.v('after', 'W1 anon'), 'ent-inn')->'fields') f where f->>'key' = 'Keeper'),
  '{"key": "Keeper", "value": "Old Tom", "to": "ent-tom"}');
select t.is('a date keeps its calendar day', (select f from jsonb_array_elements(t.ent(t.v('after', 'W1 p2'), 'ent-inn')->'fields') f where f->>'key' = 'Founded'),
  '{"key": "Founded", "value": "3 Ashfall 12", "when": {"year": 12, "month": 8, "day": 3}}');
select t.check('a link to a page that is gone reaches nobody (' || label || ')', not t.has(t.v('after', label), 'Brother Nobody')) from t.views;
select t.check('a GM-only link reaches nobody, even to a page they get (' || label || ')',
  not exists (select 1 from jsonb_array_elements(t.ent(t.v('after', label), 'ent-inn')->'fields') f where f->>'key' = 'Spy')) from t.views;

-- ============ 2. A character's own player ============
select t.is('Alice gets Wren without the link to Sister Vey', t.alice_sheet()->'fields',
  $$[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "13/20"}, {"key": "Friend", "value": "Old Tom", "to": "ent-tom"}, {"key": "Born", "value": "1 Thawmere 990", "when": {"year": 990, "month": 1, "day": 1}}]$$);
select t.check('Sister Vey''s name reaches nobody (' || label || ')', not exists (select 1 from jsonb_array_elements(t.ent(t.v('after', label), 'ent-wren')->'fields') f where f->>'value' like '%Vey%'))
from t.views;
create table t.seen as select t.alice_sheet() as s;
grant select on t.seen to authenticated;
select t.is('Edit my character: Alice changes only her hit points',
  t.ask($q$public.edit_my_character('10000000-0000-4000-8000-000000000001', 'ent-wren', (select s->>'summary' from t.seen),
    '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "9/20"}, {"key": "Friend", "value": "Old Tom"}, {"key": "Born", "value": "1 Thawmere 990"}]', (select s->>'playerBody' from t.seen), (select s from t.seen))$q$, t.who('alice')), '{"ok": true}');
select t.is('...the link keeps its page, the date its day, and the details she never got are still there', t.wren(),
  $$[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "9/20"}, {"key": "Friend", "value": "Old Tom", "to": "ent-tom"}, {"key": "Born", "value": "1 Thawmere 990", "when": {"year": 990, "month": 1, "day": 1}},
     {"key": "Mentor", "value": "Sister Vey", "to": "ent-vey"}, {"key": "Doom", "value": "Dies in act 3", "gm": true}]$$);
update t.seen set s = t.alice_sheet();
select t.is('Edit my character: retyping a link as other words makes it plain words',
  t.ask($q$public.edit_my_character('10000000-0000-4000-8000-000000000001', 'ent-wren', (select s->>'summary' from t.seen),
    '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "9/20"}, {"key": "Friend", "value": "Nobody now"}, {"key": "Born", "value": "1 Thawmere 990"}]', (select s->>'playerBody' from t.seen), (select s from t.seen))$q$, t.who('alice')), '{"ok": true}');
select t.is('...and nothing else moves', t.wren(),
  $$[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "9/20"}, {"key": "Friend", "value": "Nobody now"}, {"key": "Born", "value": "1 Thawmere 990", "when": {"year": 990, "month": 1, "day": 1}},
     {"key": "Mentor", "value": "Sister Vey", "to": "ent-vey"}, {"key": "Doom", "value": "Dies in act 3", "gm": true}]$$);
update t.seen set s = t.alice_sheet();
select t.is('Edit my character: typing a hidden detail''s own name and words',
  t.ask($q$public.edit_my_character('10000000-0000-4000-8000-000000000001', 'ent-wren', (select s->>'summary' from t.seen),
    '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "9/20"}, {"key": "Friend", "value": "Nobody now"}, {"key": "Born", "value": "1 Thawmere 990"}, {"key": "Mentor", "value": "Sister Vey"}]',
    (select s->>'playerBody' from t.seen), (select s from t.seen))$q$, t.who('alice')), '{"ok": true}');
select t.check('...adds plain words of her own and doesn''t fetch the link she never got',
  (select count(*) from jsonb_array_elements(t.wren()) f where f->>'key' = 'Mentor' and f ? 'to') = 1
  and (select count(*) from jsonb_array_elements(t.wren()) f where f->>'key' = 'Mentor') = 2
  and not exists (select 1 from jsonb_array_elements(t.alice_sheet()->'fields') f where f ? 'to'), t.wren()::text);
-- An older copy of the app sends the whole sheet with no "seen".
create table t.old_call as select t.ask($q$select to_jsonb(public.edit_my_character('10000000-0000-4000-8000-000000000001', 'ent-wren', 'A ranger', '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "7/20"}]'::jsonb, 'x')::text)$q$, t.who('alice')) as answer;
select t.check('Edit my character, as older copies of the app call it, goes through', (select answer from t.old_call) = '""', (select answer::text from t.old_call));
select t.is('...and keeps the details she never got', t.wren(),
  $$[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "7/20"}, {"key": "Mentor", "value": "Sister Vey", "to": "ent-vey"}, {"key": "Doom", "value": "Dies in act 3", "gm": true}]$$);

-- ============ 3. One detail from a phone tile ============
update public.records set data = data || $${"fields": [{"key": "HP", "value": "7/20"}, {"key": "Mentor", "value": "Sister Vey", "to": "ent-vey"}, {"key": "Friend", "value": "Old Tom", "to": "ent-tom"}]}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren';
select t.is('set_my_detail: a detail she doesn''t get can''t be changed',
  t.ask($q$public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'Mentor', 'x', null)$q$, t.who('alice')), '{"ok": false, "value": null}');
select t.is('set_my_detail: new words on a link she does get', t.ask($q$public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'Friend', 'Tom the barman', 'Old Tom')$q$, t.who('alice')),
  '{"ok": true, "value": "Tom the barman"}');
select t.is('...are plain words from then on, and the rest is as it was', t.wren(),
  $$[{"key": "HP", "value": "7/20"}, {"key": "Mentor", "value": "Sister Vey", "to": "ent-vey"}, {"key": "Friend", "value": "Tom the barman"}]$$);
select t.is('set_my_detail: hit points still change', t.ask($q$public.set_my_detail('10000000-0000-4000-8000-000000000001', 'ent-wren', 'HP', '6/20', '7/20')$q$, t.who('alice')), '{"ok": true, "value": "6/20"}');

-- ============ 4. The helper is the server's own ============
select t.check('nobody signed in can ask which pages a detail links to', t.fails($q$select public.detail_page_visible('10000000-0000-4000-8000-000000000001', '{"to": "ent-duke"}', '00000000-0000-4000-8000-0000000000b2')$q$, t.who('bob')) like '%permission denied%');
select t.check('nor anyone signed out', t.fails($q$select public.detail_page_visible('10000000-0000-4000-8000-000000000001', '{"to": "ent-duke"}', null)$q$, null) like '%permission denied%');

\o
\pset footer off
\echo
\echo 'What changed in what each viewer receives:'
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
