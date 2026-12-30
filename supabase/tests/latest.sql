-- Tests what players receive from the database as it is live today: every migration, in order, on a
-- fresh database, then the made-up world (seed.sql) and the Vael Ardith example. It doesn't compare
-- before and after one change (security_audit.sql and player_gaps.sql do that for theirs); it checks
-- the rules that must always hold, so a new migration that breaks one fails here (PERF-2, 2 Dec 2026).
-- run.sh runs it, and GitHub runs run.sh on every pull request that touches supabase/. By hand:
--   psql -U postgres -d atlas3 -v example=/tmp/example-world.sql -f supabase/tests/latest.sql
-- A new migration goes at the end of the list below. It stops with an error if any check fails.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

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
\ir ../migrations/20261213000000_scene_art.sql
\ir ../migrations/20261214000000_players_archivist.sql
\ir ../migrations/20261214100000_transcripts.sql
\ir ../migrations/20261215000000_storage_limits.sql
\ir ../migrations/20261216000000_campaign_pages.sql
\ir ../migrations/20261220000000_invite_preview.sql
\ir ../migrations/20261231200000_gms_hear_changes.sql
\ir ../migrations/20261231201000_cloud_limits.sql
\ir ../migrations/20261231202000_world_places.sql
\ir ../migrations/20261231203000_cogm_links_run_out.sql
\ir ../migrations/20261231204000_portraits_make_room.sql
\ir ../migrations/20261231205000_invite_check.sql
\ir ../migrations/20261231206000_newest_claudes.sql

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

-- Roads, realms and layers on maps, and maps through time (9 December 2026: the app's side only, no
-- migration). Rows as the app now writes them, added to Test Realm: a revealed road linked to Sister
-- Vey (a GM-only page), with the date it appears and a later shape; a GM-only trail on a layer of its
-- own, with dates of its own; a revealed realm linked to the Duke (revealed to Alice alone); a
-- revealed road wholly under the fog; and the GM's own list of the map's layers.
insert into public.records (world_id, table_name, id, data) values
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-road', '{"id": "pin-road", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "The Old Road", "entityId": "ent-vey",
  "kind": "line", "line": "road", "points": [[10, 10], [40, 40], [60, 20]], "color": "#3a2f28", "category": "Roads", "visibility": "players", "note": "",
  "since": {"year": 1200}, "stages": [{"at": {"year": 1350, "month": 2}, "points": [[10, 10], [45, 45], [60, 20]]}]}'),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-run', '{"id": "pin-run", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Smugglers run",
  "kind": "line", "line": "trail", "points": [[5, 5], [50, 50]], "color": "#3a2f28", "category": "Cult hideouts", "visibility": "gm", "note": "",
  "since": {"year": 741101}, "until": {"year": 741109}, "stages": [{"at": {"year": 741105}, "points": [[6, 6], [51, 51]]}]}'),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-realm', '{"id": "pin-realm", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "The Duchy", "entityId": "ent-duke",
  "kind": "region", "line": "border", "points": [[10, 10], [10, 80], [80, 80], [80, 10]], "color": "#a678de", "category": "Realms", "visibility": "players", "note": ""}'),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-fogroad', '{"id": "pin-fogroad", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-fog", "label": "The Buried Road",
  "kind": "line", "line": "road", "points": [[10, 10], [90, 90]], "color": "#3a2f28", "category": "Buried ways", "visibility": "players", "note": ""}');
-- Private pin dates (11 December 2026): the world's today is in 1400, so the road above is all in the
-- past; a revealed keep that isn't built until 1500, and a revealed village whose end and whose move
-- the GM marked Private.
update public.records set data = data || '{"calendar": {"months": [{"name": "Frost", "days": 30}, {"name": "Thaw", "days": 30}, {"name": "Sun", "days": 30}], "weekdays": ["One"], "era": "AR", "today": {"year": 1400, "month": 1, "day": 15}}}'
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';
insert into public.records (world_id, table_name, id, data) values
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-later', '{"id": "pin-later", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "The Usurper''s Keep",
  "kind": "point", "position": [70, 70], "visibility": "players", "note": "Built after the coup", "since": {"year": 1500}}'),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-hush', '{"id": "pin-hush", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Ashby",
  "kind": "point", "position": [72, 72], "visibility": "players", "note": "", "since": {"year": 1100}, "until": {"year": 1390}, "untilGm": true,
  "stages": [{"at": {"year": 1380}, "position": [12, 34], "gm": true}, {"at": {"year": 1450}, "position": [56, 78]}]}');
-- A pin shown to one player (12 December 2026): GM only, shown to Alice alone.
insert into public.records (world_id, table_name, id, data) values
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-whisper', '{"id": "pin-whisper", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Whispering well",
  "kind": "point", "position": [40, 60], "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b1"], "note": ""}');
-- A session's transcript as a row of its own (14 December 2026): only ever the GM's.
insert into public.records (world_id, table_name, id, data) values
('10000000-0000-4000-8000-000000000001', 'transcripts', 'ses-transcribed/rec-transcribed', '{"id": "ses-transcribed/rec-transcribed", "worldId": "10000000-0000-4000-8000-000000000001",
  "sessionId": "ses-transcribed", "assetId": "rec-transcribed", "engine": "cloud", "createdAt": 1765400000000, "speakers": {"A": "Brayden (GM)"},
  "lines": [{"start": 0, "end": 4, "text": "The duke is the lich, keep that quiet", "speaker": "A"}]}');
update public.records set data = jsonb_set(data, '{gmScreen,mapLayers}', '{"map-secret": [{"name": "Cult hideouts"}, {"name": "Roads", "off": true}, {"name": "Empty vaults"}]}')
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';

\o /dev/null
\set phase latest
\ir snapshot.sql

create function t.is(name text, actual text, expected text) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(to_jsonb(actual)::text, 'null') || ', wanted ' || coalesce(to_jsonb(expected)::text, 'null'))
$$;
create function t.has(view jsonb, words text) returns boolean language sql immutable as $$
  select exists (select 1 from t.strings(view) s where strpos(lower(s), lower(words)) > 0)
$$;
/* Every key anywhere in a view that holds something (not "", [], {} or null). */
create function t.keys(view jsonb) returns setof text language sql immutable as $$
  with recursive walk(v) as (select view union all
    select c from walk, lateral (select value from jsonb_each(case when jsonb_typeof(walk.v) = 'object' then walk.v end)
      union all select value from jsonb_array_elements(case when jsonb_typeof(walk.v) = 'array' then walk.v end)) x(c))
  select e.key from walk, lateral jsonb_each(case when jsonb_typeof(walk.v) = 'object' then walk.v end) e
  where e.value not in ('""', '[]', '{}', 'null')
$$;
create table t.views (label text primary key, world text not null, duke_hidden boolean not null);
insert into t.views values
  ('W1 anon', 'W1', true), ('W1 p1', 'W1', false), ('W1 p2', 'W1', true), ('W1 p3', 'W1', true), ('W1 cogm', 'W1', true),
  ('W1 shared_world', 'W1', true), ('W1 member_world p1', 'W1', false), ('W1 member_world p2', 'W1', true),
  ('VA anon', 'VA', true), ('VA pv1', 'VA', true), ('VA pv2', 'VA', true), ('VA shared_world', 'VA', true), ('VA member_world pv1', 'VA', true);

select t.check('every view was made (' || label || ')', t.v('latest', label) is not null and t.v('latest', label)->'world' is not null) from t.views;
select t.check('a stranger gets nothing', t.v('latest', 'W1 member_world stranger') is null);

-- GM-only fields and passages
select t.check('no GM-only field goes out with anything in it (' || label || ')',
  not exists (select 1 from t.keys(t.v('latest', label)) k where k in ('gmNotes', 'gmTags', 'gmScreen', 'recordings', 'lectern', 'prep', 'transcript', 'gmBody')),
  coalesce((select string_agg(distinct k, ', ') from t.keys(t.v('latest', label)) k where k in ('gmNotes', 'gmTags', 'gmScreen', 'recordings', 'lectern', 'prep', 'transcript', 'gmBody')), ''))
from t.views;
select t.check('no :::gm passage goes out (' || label || ')', not exists (select 1 from t.strings(t.v('latest', label)) s where s ~* '(^|\n)[ \t]*:::[ \t]*gm'))
from t.views;
select t.check('no GM-only words from the made-up world go out (' || label || ')',
  not t.has(t.v('latest', label), 'GM notes about the inn') and not t.has(t.v('latest', label), 'Kill him in act 3') and not t.has(t.v('latest', label), 'World secrets')
  and not t.has(t.v('latest', label), 'secret handout line') and not t.has(t.v('latest', label), 'secret pin note') and not t.has(t.v('latest', label), 'secret scene')
  and not t.has(t.v('latest', label), 'secret reason') and not t.has(t.v('latest', label), 'SECRET1') and not t.has(t.v('latest', label), 'secret line')
  and not t.has(t.v('latest', label), 'the lich is the duke') and not t.has(t.v('latest', label), 'secret-hub') and not t.has(t.v('latest', label), 'GM secret'))
from t.views where world = 'W1';

-- Pages players don't get: no names, no links
select t.check('no labelled link to a page the viewer doesn''t get (' || label || ')',
  not exists (select 1 from t.bad_links(t.v('latest', label))),
  coalesce((select string_agg(x, ', ') from t.bad_links(t.v('latest', label)) x), ''))
from t.views;
select t.check('"Duke Orlov" reaches nobody he''s hidden from (' || label || ')', not t.has(t.v('latest', label), 'Duke Orlov'))
from t.views where world = 'W1' and duke_hidden;
select t.check('a GM-only nickname reaches nobody (' || label || ')', not t.has(t.v('latest', label), 'Masked Lich')) from t.views where world = 'W1';
select t.check('a template''s name reaches nobody (' || label || ')', not t.has(t.v('latest', label), 'Template NPC')) from t.views where world = 'W1';
select t.check('"Sister Vey" only where the GM wrote her name in visible text (' || label || ')',
  not exists (select 1 from t.strings(t.v('latest', label)) s where strpos(replace(s, '[[Sister Vey]]', ''), 'Sister Vey') > 0))
from t.views where world = 'W1';
select t.check('a hidden age goes nowhere (' || label || ')',
  not t.has(t.v('latest', label), 'Hidden Reign') and not t.has(t.v('latest', label), 'secretly been the lich') and not t.has(t.v('latest', label), 'Age of Ambushes'))
from t.views where world = 'W1';
select t.check('no GM-only page goes out (' || label || ')',
  not exists (select 1 from jsonb_array_elements(t.v('latest', label)->'entities') e where e->>'id' in ('ent-ev2', 'ent-vey') or e->>'visibility' = 'gm' and e->>'id' <> 'ent-duke'))
from t.views where world = 'W1';
select t.check('the Duke only to the player he was revealed to (' || label || ')',
  (t.ent(t.v('latest', label), 'ent-duke') is not null) = not duke_hidden)
from t.views where world = 'W1' and label not like '%cogm%';

-- Roads, realms and layers on maps
select t.check('a revealed road arrives whole: its kind, its bends and its layer (' || label || ')',
  t.ent(t.v('latest', label), 'pin-road', 'pins')->>'kind' = 'line' and t.ent(t.v('latest', label), 'pin-road', 'pins')->>'line' = 'road'
  and jsonb_array_length(t.ent(t.v('latest', label), 'pin-road', 'pins')->'points') = 3 and t.ent(t.v('latest', label), 'pin-road', 'pins')->>'category' = 'Roads')
from t.views where world = 'W1';
select t.check('a road linked to a GM-only page keeps no link to it (' || label || ')',
  t.ent(t.v('latest', label), 'pin-road', 'pins') is not null and t.ent(t.v('latest', label), 'pin-road', 'pins')->>'entityId' is null)
from t.views where world = 'W1';
select t.check('a realm''s link to its page only where the viewer gets that page (' || label || ')',
  t.ent(t.v('latest', label), 'pin-realm', 'pins')->>'line' = 'border'
  and (t.ent(t.v('latest', label), 'pin-realm', 'pins')->>'entityId' is not null) = not duke_hidden)
from t.views where world = 'W1' and label not like '%cogm%';
select t.check('a GM-only line reaches nobody, nor the name of its layer (' || label || ')',
  t.ent(t.v('latest', label), 'pin-run', 'pins') is null and not t.has(t.v('latest', label), 'Smugglers run') and not t.has(t.v('latest', label), 'Cult hideouts'))
from t.views where world = 'W1';
-- Maps through time: a thing's dates and its other shapes are kept on the pin, so they travel with it or not at all
select t.check('a revealed road arrives with its dates and its later shape (' || label || ')',
  t.ent(t.v('latest', label), 'pin-road', 'pins')->'since'->>'year' = '1200'
  and jsonb_array_length(t.ent(t.v('latest', label), 'pin-road', 'pins')->'stages') = 1
  and t.ent(t.v('latest', label), 'pin-road', 'pins')->'stages'->0->'at'->>'year' = '1350')
from t.views where world = 'W1';
-- Private pin dates: nothing dated after today in the world, and nothing the GM marked Private
select t.check('a pin that isn''t on the map yet reaches nobody, nor its name or note (' || label || ')',
  t.ent(t.v('latest', label), 'pin-later', 'pins') is null and not t.has(t.v('latest', label), 'Usurper') and not t.has(t.v('latest', label), 'Built after the coup'))
from t.views where world = 'W1';
select t.check('a Private last day and a Private later spot stay back, a spot still to come too, and no mark says so (' || label || ')',
  t.ent(t.v('latest', label), 'pin-hush', 'pins') - 'entityId' - 'childMapId' = '{"id": "pin-hush", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Ashby",
    "kind": "point", "position": [72, 72], "visibility": "players", "note": "", "since": {"year": 1100}}'::jsonb,
  t.ent(t.v('latest', label), 'pin-hush', 'pins')::text)
from t.views where world = 'W1';
select t.check('a GM-only line''s dates reach nobody: when it appears, when it is gone, when it changes (' || label || ')',
  not t.has(t.v('latest', label), '741101') and not t.has(t.v('latest', label), '741109') and not t.has(t.v('latest', label), '741105'))
from t.views where world = 'W1';
select t.check('a road wholly under the fog reaches nobody, nor the name of its layer (' || label || ')',
  t.ent(t.v('latest', label), 'pin-fogroad', 'pins') is null and not t.has(t.v('latest', label), 'Buried'))
from t.views where world = 'W1';
select t.check('the GM''s own list of a map''s layers reaches nobody (' || label || ')',
  not exists (select 1 from t.keys(t.v('latest', label)) k where k = 'mapLayers') and not t.has(t.v('latest', label), 'Empty vaults'))
from t.views where world = 'W1';

-- A pin shown to one player: to Alice alone, flagged as hers, and never with the list of who
select t.check('a pin shown to Alice reaches her alone (' || label || ')',
  (t.ent(t.v('latest', label), 'pin-whisper', 'pins') is not null) = (label in ('W1 p1', 'W1 member_world p1'))
  and t.has(t.v('latest', label), 'Whispering well') = (label in ('W1 p1', 'W1 member_world p1')))
from t.views where world = 'W1';
select t.check('it arrives flagged as hers, and no pin says who it was shown to (' || label || ')',
  coalesce(t.ent(t.v('latest', label), 'pin-whisper', 'pins')->'secretForYou' = 'true'::jsonb, true)
  and not exists (select 1 from jsonb_array_elements(t.v('latest', label)->'pins') p where p ? 'revealedTo'))
from t.views where world = 'W1';

-- Files
select t.check('no GM file name or tag reaches anyone (' || label || ')',
  not t.has(t.v('latest', label), 'duke-orlov-is-the-lich') and not t.has(t.v('latest', label), 'masked-lich-portrait')
  and not t.has(t.v('latest', label), 'letter-from-the-duke') and not t.has(t.v('latest', label), 'realm-cover'))
from t.views where world = 'W1';
select t.check('a session recording never goes out (' || label || ')',
  not exists (select 1 from jsonb_array_elements(t.v('latest', label)->'assets') a where a->>'id' = 'a1000000-0000-4000-8000-00000000000a'))
from t.views where world = 'W1';

-- Transcripts: rows of their own, and never anyone's but the GM's
select t.check('a transcript reaches nobody, nor its words or speakers (' || label || ')',
  not t.has(t.v('latest', label), 'keep that quiet') and not t.has(t.v('latest', label), 'Brayden (GM)') and not t.has(t.v('latest', label), 'ses-transcribed/'))
from t.views where world = 'W1';
create function t.refused(kind text) returns boolean language plpgsql as $$
begin
  insert into public.records (world_id, table_name, id, data) values ('10000000-0000-4000-8000-000000000001', kind, 'refused-' || kind, null);
  delete from public.records where table_name = kind and id = 'refused-' || kind;
  return false;
exception when check_violation then
  return true;
end $$;
select t.check('the cloud takes transcripts, and still refuses a kind of row it doesn''t know', not t.refused('transcripts') and t.refused('scribbles'));

-- Passages for one player
select t.is(':::for: a passage for the viewer''s character arrives', t.ent(t.v('latest', 'W1 p1'), 'ent-wren')->>'body',
  E':::foryou\nWren knows [[Duke Orlov|the duke]] is a lich.\n:::\nA ranger from the north.');
select t.is(':::for: and not for anyone else', t.ent(t.v('latest', 'W1 p2'), 'ent-wren')->>'body', 'A ranger from the north.');
select t.is(':::for: not until the GM approves the character', t.ent(t.v('latest', 'W1 p3'), 'ent-wren')->>'body', 'A ranger from the north.');
select t.is(':::for: signed out, nothing', t.ent(t.v('latest', 'W1 anon'), 'ent-wren')->>'body', 'A ranger from the north.');
select t.check('no forged :::foryou from a player''s write-up reaches anyone else (' || label || ')',
  not t.has(t.v('latest', label), 'Forged secret') and not t.has(t.v('latest', label), 'also forged') and not t.has(t.v('latest', label), 'old-style forged'))
from t.views where world = 'W1' and label not in ('W1 p1', 'W1 member_world p1');

-- The example world: no GM notes, no GM-only pages
select t.check('the example world sends no GM-only page (' || label || ')',
  not exists (select 1 from jsonb_array_elements(t.v('latest', label)->'entities') e where e->>'visibility' = 'gm'
    and not exists (select 1 from public.records r where r.world_id = '20000000-0000-4000-8000-000000000002' and r.table_name = 'entities' and r.id = e->>'id' and r.data ? 'revealedTo')))
from t.views where world = 'VA';
\o

\pset footer off
\echo
\echo 'Checks on the database as it is live (none failed is good):'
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
