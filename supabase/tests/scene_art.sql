-- Tests 20261213000000_scene_art.sql on a scratch database: what players receive before and after
-- (only the scene art may change), its picture only to joined players while it is up, never to a public
-- wiki link, never a map picture players must not see, and nothing else kept with it.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas9 -f supabase/tests/scene_art.sql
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
\ir ../migrations/20261209000000_link_details.sql
\ir ../migrations/20261210000000_players_shop.sql
\ir ../migrations/20261211000000_pin_dates.sql
\ir ../migrations/20261212000000_pin_reveals.sql

\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

-- What this migration is about: Test Realm has scene art up, a GM-only picture nobody gets otherwise,
-- with something extra kept on it that must never go out.
update public.records set data = data || $${"sceneArt": {"assetId": "a1000000-0000-4000-8000-00000000000d", "at": 1700000009999, "whisper": "kept with the art"}}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261213000000_scene_art.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261213000000_scene_art.sql
\set phase again
\ir snapshot.sql

create function t.has(view jsonb, words text) returns boolean language sql immutable as $$
  select exists (select 1 from t.strings(view) s where strpos(lower(s), lower(words)) > 0)
$$;
create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
/* Joined players of Test Realm (player_view with a viewer, and member_world as the app calls it). */
create view t.joined as select label, view from t.snap where phase = 'after' and label in ('W1 p1', 'W1 p2', 'W1 p3', 'W1 member_world p1', 'W1 member_world p2');
/* Readers of a public wiki link of Test Realm. */
create view t.strangers as select label, view from t.snap where phase = 'after' and label in ('W1 anon', 'W1 shared_world');
/* A world's scene art and whether its picture is in the view, after a change to the world (undone again). */
create function t.art_after(change text, who uuid) returns jsonb language sql as $$
  select t.after_change(change, format($q$(select jsonb_build_object('art', v->'world'->'sceneArt', 'files', t.ids(v, 'assets')) from (select public.player_view('10000000-0000-4000-8000-000000000001', %L) as v) x)$q$, who))
$$;

-- ============ 0. What players receive: only the scene art changes ============
create table t.diffs as
select s.label, d.path, d.before, d.after,
  case when d.path like '$.world.sceneArt%' then 'the scene art' when d.path like '$.assets%' then 'its picture' end as why
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing changes but the scene art and its picture (' || l.label || ')',
  not exists (select 1 from t.diffs d where d.label = l.label and d.why is null),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 200) || ' -> ' || left(coalesce(d.after::text, 'none'), 200), E'\n')
    from t.diffs d where d.label = l.label and d.why is null), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running the migration again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label))
from t.snap a where a.phase = 'after';
select t.check('the functions keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('there are readers to check', (select count(*) from t.joined) = 5 and (select count(*) from t.strangers) = 2);
select t.check('the other world is untouched', not exists (select 1 from t.diffs d where d.label like '%VA%'));

-- ============ 1. Before: the art's id went to everyone, its picture to no one ============
select t.check('before: a public wiki link got the scene art (W1 anon)', t.v('before', 'W1 anon')->'world' ? 'sceneArt');
select t.check('before: a joined player didn''t get its picture (W1 p1)', not ('a1000000-0000-4000-8000-00000000000d' = any(t.ids(t.v('before', 'W1 p1'), 'assets'))));

-- ============ 2. Joined players get the art and its picture, and nothing else of it ============
select t.check('a joined player gets the scene art, only its picture and when it went up (' || label || ')',
  view->'world'->'sceneArt' = '{"assetId": "a1000000-0000-4000-8000-00000000000d", "at": 1700000009999}'::jsonb, coalesce((view->'world'->'sceneArt')::text, 'none'))
from t.joined;
select t.check('...and its picture, as a plain "Picture" (' || label || ')',
  t.ent(view, 'a1000000-0000-4000-8000-00000000000d', 'assets')->>'name' = 'Picture')
from t.joined;
select t.check('...never its file''s name, nor what else is kept with it (' || label || ')',
  not t.has(view, 'secret-sketch') and not t.has(view, 'kept with the art'))
from t.joined;

-- ============ 3. A public wiki link gets none of it ============
select t.check('a public wiki link gets no scene art and not its picture (' || label || ')',
  not (view->'world' ? 'sceneArt') and not ('a1000000-0000-4000-8000-00000000000d' = any(t.ids(view, 'assets'))) and not t.has(view, 'kept with the art'))
from t.strangers;
select t.check('someone who hasn''t joined gets nothing at all (W1 member_world stranger)',
  t.v('after', 'W1 member_world stranger') is null or not t.has(t.v('after', 'W1 member_world stranger'), 'a1000000-0000-4000-8000-00000000000d'));

-- ============ 4. Pictures players must never see ============
select t.is('the clean picture of a fogged map: neither the art nor the picture goes out',
  t.art_after($c$update public.records set data = jsonb_set(data, '{sceneArt,assetId}', '"a1000000-0000-4000-8000-000000000004"') where table_name = 'worlds' and id = '10000000-0000-4000-8000-000000000001'$c$, '00000000-0000-4000-8000-0000000000b1')
    - 'files', '{"art": null}'::jsonb);
select t.check('...nor is its picture among the files',
  not ('a1000000-0000-4000-8000-000000000004' = any(array(select jsonb_array_elements_text(t.art_after($c$update public.records set data = jsonb_set(data, '{sceneArt,assetId}', '"a1000000-0000-4000-8000-000000000004"') where table_name = 'worlds' and id = '10000000-0000-4000-8000-000000000001'$c$, '00000000-0000-4000-8000-0000000000b1')->'files')))));
select t.is('the GM''s copy of a map with secrets on it: the same',
  t.art_after($c$update public.records set data = jsonb_set(data, '{sceneArt,assetId}', '"a1000000-0000-4000-8000-000000000006"') where table_name = 'worlds' and id = '10000000-0000-4000-8000-000000000001'$c$, '00000000-0000-4000-8000-0000000000b1')
    - 'files', '{"art": null}'::jsonb);
select t.is('art taken down (null): nothing goes out, and its old picture with it',
  t.art_after($c$update public.records set data = jsonb_set(data, '{sceneArt}', 'null') where table_name = 'worlds' and id = '10000000-0000-4000-8000-000000000001'$c$, '00000000-0000-4000-8000-0000000000b1')
    - 'files', '{"art": null}'::jsonb);
select t.check('...and the picture isn''t sent once the art is down',
  not ('a1000000-0000-4000-8000-00000000000d' = any(array(select jsonb_array_elements_text(t.art_after($c$update public.records set data = jsonb_set(data, '{sceneArt}', 'null') where table_name = 'worlds' and id = '10000000-0000-4000-8000-000000000001'$c$, '00000000-0000-4000-8000-0000000000b1')->'files')))));
select t.is('art that isn''t a picture id (a word, a list) goes nowhere',
  t.art_after($c$update public.records set data = jsonb_set(data, '{sceneArt}', '"a1000000-0000-4000-8000-00000000000d"') where table_name = 'worlds' and id = '10000000-0000-4000-8000-000000000001'$c$, '00000000-0000-4000-8000-0000000000b1')
    - 'files', '{"art": null}'::jsonb);
select t.is('art naming a picture that isn''t there goes nowhere',
  t.art_after($c$update public.records set data = jsonb_set(data, '{sceneArt,assetId}', '"a1000000-0000-4000-8000-0000000000ee"') where table_name = 'worlds' and id = '10000000-0000-4000-8000-000000000001'$c$, '00000000-0000-4000-8000-0000000000b1')
    - 'files', '{"art": null}'::jsonb);
select t.check('art naming another world''s picture goes nowhere',
  t.art_after($c$update public.records set data = jsonb_set(data, '{sceneArt,assetId}', '"a2000000-0000-4000-8000-000000000001"') where table_name = 'worlds' and id = '10000000-0000-4000-8000-000000000001'$c$, '00000000-0000-4000-8000-0000000000b1')->'art' = 'null'::jsonb);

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
