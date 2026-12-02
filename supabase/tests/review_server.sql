-- Tests 20261203000000_review_server_fixes.sql on a scratch database: what players receive before and
-- after (only the spread and builder battle maps' squares may change), and each server fix from the
-- 2 December 2026 review, called the way the app calls it. run.sh runs it; by hand, on an empty
-- database owned by "postgres" with stubs.sql loaded by a superuser, as "postgres":
--   psql -U postgres -d atlas4 -f supabase/tests/review_server.sql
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

\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

-- What this migration is about, added to Test Realm: a spread holding a handout shown to Alice alone,
-- one everyone gets and one that's gone; a battle map drawn in the map builder (its squares only in the
-- drawing) and an uploaded one with squares of its own; a summary on Wren with a link to a GM-only page.
update public.records set data = data
  || jsonb_build_object('handouts', data->'handouts' || jsonb_build_array(jsonb_build_object('id', 'hA', 'kind', 'text', 'title', 'For Alice', 'text', 'Only you', 'at', 9, 'to', jsonb_build_array(t.who('alice')))))
  || $${"spread": {"id": "sp1", "at": 1, "title": "SPREAD-TITLE", "items": [{"handoutId": "hA", "at": [0, 0]}, {"handoutId": "h3", "at": [1, 1]}, {"handoutId": "h-gone", "at": [2, 2]}]}}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';
insert into public.records (world_id, table_name, id, data) values
('10000000-0000-4000-8000-000000000001', 'maps', 'map-battle', $${"id": "map-battle", "worldId": "10000000-0000-4000-8000-000000000001", "name": "Crypt", "imageId": "a1000000-0000-4000-8000-000000000001",
  "width": 700, "height": 700, "visibility": "players", "drawing": {"scene": "battle", "gridSize": 70, "shapes": []}, "createdAt": 1700000000000}$$::jsonb),
('10000000-0000-4000-8000-000000000001', 'maps', 'map-squares', $${"id": "map-squares", "worldId": "10000000-0000-4000-8000-000000000001", "name": "Bridge", "imageId": "a1000000-0000-4000-8000-000000000001",
  "width": 500, "height": 500, "visibility": "players", "grid": {"size": 50, "x": 3, "y": 4, "lines": false}, "drawing": {"scene": "battle", "gridSize": 70, "shapes": []}, "createdAt": 1700000000000}$$::jsonb);
update public.records set data = data || $${"summary": "Hunted by [[Sister Vey|a nun]]", "fields": [{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "13/20"}, {"key": "HP", "value": "GM's own HP", "gm": true}, {"key": "Patron", "value": "[[Sister Vey|a friend]]"}]}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren';

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261203000000_review_server_fixes.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261203000000_review_server_fixes.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create function t.none(name text, actual jsonb) returns void language sql as $$
  select t.check(name, actual is null or actual = 'null'::jsonb, 'got ' || coalesce(actual::text, 'null'))
$$;
create function t.wren() returns jsonb language sql stable as $$
  select data from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren'
$$;
/* Wren's sheet as Alice's copy shows it. */
create function t.alice_sheet() returns jsonb language sql stable as $$
  select jsonb_build_object('summary', e->>'summary', 'fields', e->'fields', 'playerBody', e->>'playerBody')
  from jsonb_array_elements(public.player_view('10000000-0000-4000-8000-000000000001', t.who('alice'))->'entities') e where e->>'id' = 'ent-wren'
$$;

-- ============ 0. What players receive: only the two fixes change it ============
create table t.diffs as
select s.label, d.path, d.before, d.after,
  case when d.path like '$.world.spread%' then 'SRV-5 spread'
       when d.path = '$.maps[map-battle].grid' then 'P0-4 squares' end as why
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing changes but the fixes (' || l.label || ')',
  not exists (select 1 from t.diffs d where d.label = l.label and d.why is null),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 200) || ' -> ' || left(coalesce(d.after::text, 'none'), 200), E'\n')
    from t.diffs d where d.label = l.label and d.why is null), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running the migration again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label))
from t.snap a where a.phase = 'after';

-- ============ 1. P0-4: squares of a builder battle map ============
select t.is('P0-4 a builder battle map sends its squares as its grid', t.ent(t.v('after', 'W1 p2'), 'map-battle', 'maps')->'grid', '{"size": 70, "x": 0, "y": 0, "lines": true}');
select t.is('P0-4 a map with squares of its own keeps them', t.ent(t.v('after', 'W1 p2'), 'map-squares', 'maps')->'grid', '{"size": 50, "x": 3, "y": 4, "lines": false}');
select t.check('P0-4 the drawing itself still never goes out', not (t.ent(t.v('after', 'W1 p2'), 'map-battle', 'maps') ? 'drawing'));

-- ============ 2. SRV-5: the spread ============
select t.check('SRV-5 a public link gets no spread (' || label || ')', not coalesce(t.v('after', label)->'world' ? 'spread', false))
from (values ('W1 anon'), ('W1 shared_world')) v(label);
select t.check('SRV-5 before: the title went to a public link', t.v('before', 'W1 shared_world')->'world'->'spread'->>'title' = 'SPREAD-TITLE');
select t.is('SRV-5 Alice gets her handout and the inn', (select jsonb_agg(i->>'handoutId') from jsonb_array_elements(t.v('after', 'W1 p1')->'world'->'spread'->'items') i), '["hA", "h3"]');
select t.is('SRV-5 Bob gets only the inn', (select jsonb_agg(i->>'handoutId') from jsonb_array_elements(t.v('after', 'W1 member_world p2')->'world'->'spread'->'items') i), '["h3"]');
select t.check('SRV-5 the title still goes to joined players', t.v('after', 'W1 p2')->'world'->'spread'->>'title' = 'SPREAD-TITLE');

-- ============ 3. SRV-3: names in :::for passages ============
select t.is('SRV-3 a name with a no-break space after it', to_jsonb(public.for_names('Wren' || chr(160))), '["wren"]');
select t.is('SRV-3 names split around tabs', to_jsonb(public.for_names('Wren' || chr(9) || ',' || chr(160) || 'Silas')), '["wren", "silas"]');
select t.check('SRV-3 the passage reaches Wren''s player', public.player_text(E':::for Wren\t\nfor wren\n:::', public.viewer_names('10000000-0000-4000-8000-000000000001', t.who('alice'))) like '%for wren%');
select t.check('SRV-3 and nobody else', public.player_text(E':::for Wren\t\nfor wren\n:::', public.viewer_names('10000000-0000-4000-8000-000000000001', t.who('bob'))) not like '%for wren%');

-- ============ 4. PLAYER-2 and SRV-2: notes ============
select t.none('PLAYER-2 a first private note',
  t.ask($q$public.save_player_note('10000000-0000-4000-8000-000000000001', '', false, 'the key is under the mat', null, '')$q$, t.who('alice')));
select t.none('PLAYER-2 the same device carries on from it',
  t.ask($q$public.save_player_note('10000000-0000-4000-8000-000000000001', '', false, 'the key is under the mat, and the duke lies', null, 'the key is under the mat')$q$, t.who('alice')));
select t.check('PLAYER-2 her other device, still on the first note, gets the newer one back',
  t.ask($q$public.save_player_note('10000000-0000-4000-8000-000000000001', '', false, 'buy rope', null, 'the key is under the mat')$q$, t.who('alice'))->>'body' = 'the key is under the mat, and the duke lies');
select t.check('PLAYER-2 ...and nothing was written', (select body from public.player_notes where scope = t.who('alice')::text and entity_id = '') = 'the key is under the mat, and the duke lies');
select t.none('PLAYER-2 saving over it on purpose (based on the newer note) works',
  t.ask($q$public.save_player_note('10000000-0000-4000-8000-000000000001', '', false, 'buy rope', null, 'the key is under the mat, and the duke lies')$q$, t.who('alice')));
select t.none('PLAYER-2 group notes: a first save',
  t.ask($q$public.save_player_note('10000000-0000-4000-8000-000000000001', '', true, 'group one', null, '')$q$, t.who('alice')));
select t.check('PLAYER-2 group notes: Bob, still on the empty note, gets Alice''s back',
  t.ask($q$public.save_player_note('10000000-0000-4000-8000-000000000001', '', true, 'bob was here', null, '')$q$, t.who('bob'))->>'body' = 'group one');
select t.none('PLAYER-2 an older copy of the app (no based_on) saving after itself works as before',
  t.ask($q$public.save_player_note('10000000-0000-4000-8000-000000000001', '', true, 'group two', null)$q$, t.who('alice')));
select t.check('PLAYER-2 an older copy of the app still gets a clash from another player',
  t.ask($q$public.save_player_note('10000000-0000-4000-8000-000000000001', '', true, 'bob again', null)$q$, t.who('bob'))->>'body' = 'group two');
select t.none('SRV-2 a "- **GM:**" line after a no-break space is saved',
  t.ask(format($q$public.save_player_note('10000000-0000-4000-8000-000000000001', '', true, %L, null, 'group two')$q$, 'group two' || chr(10) || '-' || chr(160) || '**GM:** cancelled tonight'), t.who('alice')));
select t.check('SRV-2 ...renamed, so it doesn''t look like the GM''s reply', (select body from public.player_notes where scope = 'group' and entity_id = '') = 'group two' || chr(10) || '-' || chr(160) || '**' || chr(8220) || 'GM' || chr(8221) || ':** cancelled tonight');

-- ============ 5. PLAYER-3: Edit my character ============
select t.check('PLAYER-3 Alice''s copy shows the nun as words', t.alice_sheet()->>'summary' = 'Hunted by a nun');
create table t.seen as select t.alice_sheet() as s;
grant select on t.seen to authenticated;
select t.is('PLAYER-3 changing only HP',
  t.ask($q$public.edit_my_character('10000000-0000-4000-8000-000000000001', 'ent-wren', (select s->>'summary' from t.seen),
    '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "9/20"}, {"key": "Patron", "value": "a friend"}]', (select s->>'playerBody' from t.seen), (select s from t.seen))$q$, t.who('alice')), '{"ok": true}');
select t.is('PLAYER-3 ...writes HP; the summary and Patron keep the GM''s links; the GM-only HP stays', jsonb_build_object('summary', t.wren()->'summary', 'fields', t.wren()->'fields'),
  $${"summary": "Hunted by [[Sister Vey|a nun]]", "fields": [{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "9/20"}, {"key": "Patron", "value": "[[Sister Vey|a friend]]"}, {"key": "HP", "value": "GM's own HP", "gm": true}]}$$);
select t.check('PLAYER-3 ...and the write-up untouched', t.wren()->>'playerBody' like ':::foryouForged secret for everyone:::%');
update t.seen set s = t.alice_sheet();
-- The GM's fight tracker sets HP meanwhile.
update public.records set data = jsonb_set(data, '{fields,1,value}', '"4/20"') where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren';
select t.is('PLAYER-3 changing HP over the GM''s change is refused, with the sheet as it is now',
  t.ask($q$select public.edit_my_character('10000000-0000-4000-8000-000000000001', 'ent-wren', (select s->>'summary' from t.seen),
    '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "20/20"}, {"key": "Patron", "value": "a friend"}]', (select s->>'playerBody' from t.seen), (select s from t.seen)) - 'now'$q$, t.who('alice')),
  '{"ok": false, "changed": ["fields"]}');
select t.check('PLAYER-3 ...nothing written', t.wren()->'fields'->1->>'value' = '4/20');
select t.is('PLAYER-3 changing only the summary on the same old copy is fine',
  t.ask($q$public.edit_my_character('10000000-0000-4000-8000-000000000001', 'ent-wren', 'A ranger with a bow',
    (select s->'fields' from t.seen), (select s->>'playerBody' from t.seen), (select s from t.seen))$q$, t.who('alice')), '{"ok": true}');
select t.check('PLAYER-3 ...the summary changes and the GM''s HP stays', t.wren()->>'summary' = 'A ranger with a bow' and t.wren()->'fields'->1->>'value' = '4/20');
select t.check('PLAYER-3 Bob can''t edit Wren', t.fails($q$select public.edit_my_character('10000000-0000-4000-8000-000000000001', 'ent-wren', 'x', '[]', '', '{}')$q$, t.who('bob')) like '%character you play%');

-- ============ 6. SRV-4: availability ============
select t.check('SRV-4 a made-up date is refused', t.fails($q$select public.set_availability('10000000-0000-4000-8000-000000000001', 'not-a-real-option', 'yes')$q$, t.who('alice')) like '%on offer%');
update public.records set data = data || '{"schedule": [{"id": "opt-fri", "date": "2026-12-04"}]}' where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'campaigns' and id = 'camp1';
select t.check('SRV-4 a date the GM offers is fine', t.fails($q$select public.set_availability('10000000-0000-4000-8000-000000000001', 'opt-fri', 'yes')$q$, t.who('alice')) is null);
insert into public.availability (world_id, option_id, user_id, answer) values ('10000000-0000-4000-8000-000000000001', 'old-junk', t.who('alice'), 'yes');
select t.check('SRV-4 players get only answers for offered dates', not exists (
  select 1 from jsonb_array_elements(t.ask($q$public.member_world('10000000-0000-4000-8000-000000000001')$q$, t.who('bob'))->'availability') a where a->>'optionId' = 'old-junk'));

-- ============ 7. P0-5: a long suggested summary ============
select t.check('P0-5 a suggested summary of 1000 characters is taken', t.fails(format($q$select public.suggest_page('10000000-0000-4000-8000-000000000001', 'ent-inn', %L::jsonb)$q$,
  jsonb_build_object('name', 'Brindle Inn', 'summary', repeat('x', 1000), 'body', '', 'base', jsonb_build_object('name', 'Brindle Inn', 'summary', '', 'body', ''))), t.who('alice')) is null);
select t.check('P0-5 ...and one of 1001 is not', t.fails(format($q$select public.suggest_page('10000000-0000-4000-8000-000000000001', 'ent-inn', %L::jsonb)$q$,
  jsonb_build_object('name', 'Brindle Inn', 'summary', repeat('x', 1001), 'body', '', 'base', jsonb_build_object('name', 'Brindle Inn', 'summary', '', 'body', ''))), t.who('alice')) like '%too long%');

-- ============ 8. SRV-6: at most 20 portraits each ============
insert into storage.objects (bucket_id, name, owner)
select 'assets', '10000000-0000-4000-8000-000000000001/portrait-' || t.who('alice') || '-' || gen_random_uuid(), t.who('alice') from generate_series(1, 19);
select t.check('SRV-6 a 20th portrait goes in', t.run(format($q$insert into storage.objects (bucket_id, name) values ('assets', %L)$q$,
  '10000000-0000-4000-8000-000000000001/portrait-' || t.who('alice') || '-' || gen_random_uuid()), t.who('alice')) is null);
select t.check('SRV-6 a 21st doesn''t', t.fails(format($q$insert into storage.objects (bucket_id, name) values ('assets', %L)$q$,
  '10000000-0000-4000-8000-000000000001/portrait-' || t.who('alice') || '-' || gen_random_uuid()), t.who('alice')) like '%row-level security%');
select t.check('SRV-6 Bob still can', t.fails(format($q$insert into storage.objects (bucket_id, name) values ('assets', %L)$q$,
  '10000000-0000-4000-8000-000000000001/portrait-' || t.who('bob') || '-' || gen_random_uuid()), t.who('bob')) is null);

-- ============ 9. SRV-7: names ============
select t.check('SRV-7 a Cyrillic А reads as A', public.member_name_key(chr(1040) || 'lice') = 'alice');
select t.check('SRV-7 so Bob can''t take a look-alike of Alice', t.fails(format($q$select public.rename_member('10000000-0000-4000-8000-000000000001', %L, %L)$q$, t.who('bob'), chr(1040) || 'lice'), t.who('bob')) like '%already goes by%');
select t.check('SRV-7 nor call himself GM', t.fails(format($q$select public.rename_member('10000000-0000-4000-8000-000000000001', %L, 'G.M.')$q$, t.who('bob')), t.who('bob')) like '%kept for the GM%');
select t.check('SRV-7 nor Dungeon Master', t.fails(format($q$select public.rename_member('10000000-0000-4000-8000-000000000001', %L, 'Dungeon master')$q$, t.who('bob')), t.who('bob')) like '%kept for the GM%');
select t.check('SRV-7 an ordinary name is fine', t.fails(format($q$select public.rename_member('10000000-0000-4000-8000-000000000001', %L, 'Bobby')$q$, t.who('bob')), t.who('bob')) is null);
select t.check('SRV-7 a co-GM may be called GM', t.fails(format($q$select public.rename_member('10000000-0000-4000-8000-000000000001', %L, 'GM')$q$, t.who('cogm')), t.who('cogm')) is null);

-- ============ 10. SRV-1: reputation ids ============
select t.check('SRV-1 another GM can''t take the party row of a world not theirs', t.fails(
  $q$insert into public.records (world_id, table_name, id, data) values ('30000000-0000-4000-8000-000000000003', 'reputation', 'rep-party-10000000-0000-4000-8000-000000000001', '{"id": "rep-party-10000000-0000-4000-8000-000000000001", "worldId": "30000000-0000-4000-8000-000000000003"}')$q$, t.who('gm2')) like '%another world%');
select t.check('SRV-1 nor a character''s', t.fails(
  $q$insert into public.records (world_id, table_name, id, data) values ('30000000-0000-4000-8000-000000000003', 'reputation', 'rep-ent-kael', '{"id": "rep-ent-kael", "worldId": "30000000-0000-4000-8000-000000000003"}')$q$, t.who('gm2')) like '%another world%');
select t.check('SRV-1 the GM saves their party''s row', t.fails(
  $q$insert into public.records (world_id, table_name, id, data) values ('10000000-0000-4000-8000-000000000001', 'reputation', 'rep-party-10000000-0000-4000-8000-000000000001', '{"id": "rep-party-10000000-0000-4000-8000-000000000001", "worldId": "10000000-0000-4000-8000-000000000001"}') on conflict (table_name, id) do update set data = excluded.data$q$, t.who('gm')) is null);
select t.check('SRV-1 and a character''s', t.fails(
  $q$insert into public.records (world_id, table_name, id, data) values ('10000000-0000-4000-8000-000000000001', 'reputation', 'rep-ent-kael', '{"id": "rep-ent-kael", "worldId": "10000000-0000-4000-8000-000000000001"}') on conflict (table_name, id) do update set data = excluded.data$q$, t.who('gm')) is null);
select t.check('SRV-1 other GMs'' own rows are fine', t.fails(
  $q$insert into public.records (world_id, table_name, id, data) values ('30000000-0000-4000-8000-000000000003', 'reputation', 'rep-party-30000000-0000-4000-8000-000000000003', '{"id": "rep-party-30000000-0000-4000-8000-000000000003", "worldId": "30000000-0000-4000-8000-000000000003"}')$q$, t.who('gm2')) is null);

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
