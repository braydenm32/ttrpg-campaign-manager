-- Tests 20261212000000_pin_reveals.sql on a scratch database: a GM-only pin shown to some players goes
-- to them alone (by the usual rules for pins), never to a public wiki link, and never says who it was
-- shown to; nothing else that players receive changes.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas8 -f supabase/tests/pin_reveals.sql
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

\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

-- What this migration is about, added to Test Realm (today 15 Thaw 1400): pins the GM keeps GM only but
-- showed to Alice (b1), to Alice and Bob (b2), to Cara (b3, a player whose character isn't approved yet)
-- and to Dana (a2, a co-GM, who reads the world as the GM does); the same under the fog, on a GM-only map
-- and not on the map until 1500; lists that aren't lists; a flag the GM's app could never write; a
-- revealed pin that still has a list; and the party marker.
update public.records set data = data || $${"calendar": {"months": [{"name": "Frost", "days": 30}, {"name": "Thaw", "days": 30}, {"name": "Sun", "days": 30}], "weekdays": ["One"], "era": "AR",
    "today": {"year": 1400, "month": 1, "day": 15}}}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';
insert into public.records (world_id, table_name, id, data) values
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-alice', $${"id": "pin-alice", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Alice clue", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b1"], "note": "Footprints by the well ![](asset:a1000000-0000-4000-8000-00000000000d)\n:::gm\nalice gm aside\n:::", "entityId": "ent-inn", "since": {"year": 1300}, "stages": [{"at": {"year": 1350}, "position": [51, 51]}, {"at": {"year": 1450}, "position": [52, 52]}]}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-pair', $${"id": "pin-pair", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Pair clue", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b1", "00000000-0000-4000-8000-0000000000b2"], "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-cara', $${"id": "pin-cara", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Cara clue", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b3"], "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-cogm', $${"id": "pin-cogm", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Dana clue", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000a2"], "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-fogged', $${"id": "pin-fogged", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-fog", "label": "Fogged clue", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b1"], "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-gmmap', $${"id": "pin-gmmap", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-gm", "label": "Hidden map clue", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b1"], "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-later', $${"id": "pin-later", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Later clue", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b1"], "note": "", "since": {"year": 1500}}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-text', $${"id": "pin-text", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Text list clue", "visibility": "gm", "revealedTo": "00000000-0000-4000-8000-0000000000b1", "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-object', $${"id": "pin-object", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Object list clue", "visibility": "gm", "revealedTo": {"00000000-0000-4000-8000-0000000000b1": true}, "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-nested', $${"id": "pin-nested", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Nested list clue", "visibility": "gm", "revealedTo": [["00000000-0000-4000-8000-0000000000b1"]], "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-planted', $${"id": "pin-planted", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Planted flag", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b2"], "secretForYou": false, "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-open', $${"id": "pin-open", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "Open with a list", "visibility": "players", "revealedTo": ["00000000-0000-4000-8000-0000000000b1"], "secretForYou": true, "note": ""}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-party', $${"id": "pin-party", "worldId": "10000000-0000-4000-8000-000000000001", "kind": "point", "position": [50, 50], "mapId": "map-secret", "label": "The party", "visibility": "players", "party": true, "note": ""}$$);

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261212000000_pin_reveals.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261212000000_pin_reveals.sql
\set phase again
\ir snapshot.sql

create function t.has(view jsonb, words text) returns boolean language sql immutable as $$
  select exists (select 1 from t.strings(view) s where strpos(lower(s), lower(words)) > 0)
$$;
create function t.pin(phase text, label text, id text) returns jsonb language sql stable as $$ select t.ent(t.v(phase, label), id, 'pins') $$;
/* Which of this test's own pins a view holds. */
create function t.mine(view jsonb) returns text[] language sql immutable as $$
  select coalesce(array_agg(p->>'id' order by p->>'id'), '{}') from jsonb_array_elements(coalesce(view->'pins', '[]')) p
  where p->>'id' in ('pin-alice', 'pin-pair', 'pin-cara', 'pin-cogm', 'pin-fogged', 'pin-gmmap', 'pin-later', 'pin-text', 'pin-object', 'pin-nested', 'pin-planted', 'pin-open', 'pin-party')
$$;
create view t.readers as select label, view from t.snap where phase = 'after' and label like '%W1%' and view ? 'pins';

-- ============ 0. What changes, and only that ============
create table t.diffs as
select s.label, d.path, d.before, d.after,
  case
    when d.path ~ '\.pins\[pin-(alice|pair|cara|cogm|planted)\]' then 'a pin shown to this viewer'
    when d.path ~ '\.pins\[pin-open\]\.(revealedTo|secretForYou)$' then 'a revealed pin loses its list and a planted flag'
    when d.path like '%.assets[a1000000-0000-4000-8000-00000000000d]%' and s.label like '%p1%' then 'a picture in a pin shown to Alice'
  end as why
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing changes but what this is about (' || l.label || ')',
  not exists (select 1 from t.diffs d where d.label = l.label and d.why is null),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 200) || ' -> ' || left(coalesce(d.after::text, 'none'), 200), E'\n')
    from t.diffs d where d.label = l.label and d.why is null), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running the migration again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label))
from t.snap a where a.phase = 'after';
select t.check('the functions keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('there are readers to check', (select count(*) from t.readers) >= 8, (select count(*)::text from t.readers));
select t.check('the other world is untouched', not exists (select 1 from t.diffs d where d.label like '%VA%'));

-- ============ 1. Before: a GM-only pin reached nobody ============
select t.check('before: nobody got a pin shown to them (' || label || ')', t.mine(view) = array['pin-open', 'pin-party'], t.mine(view)::text)
from t.snap where phase = 'before' and label like '%W1%' and view ? 'pins';

-- ============ 2. Who gets which ============
select t.check('Alice gets the pins shown to her, and the open ones (' || label || ')', t.mine(view) = array['pin-alice', 'pin-open', 'pin-pair', 'pin-party'], t.mine(view)::text)
from t.readers where label in ('W1 p1', 'W1 member_world p1');
select t.check('Bob gets his (' || label || ')', t.mine(view) = array['pin-open', 'pin-pair', 'pin-party', 'pin-planted'], t.mine(view)::text)
from t.readers where label in ('W1 p2', 'W1 member_world p2');
select t.check('Cara gets hers by her account, whether or not her character is approved', t.mine(t.v('after', 'W1 p3')) = array['pin-cara', 'pin-open', 'pin-party'], t.mine(t.v('after', 'W1 p3'))::text);
select t.check('a co-GM previewing as a player gets the one shown to them', 'pin-cogm' = any(t.mine(t.v('after', 'W1 cogm'))), t.mine(t.v('after', 'W1 cogm'))::text);
select t.check('a public wiki link and a stranger get none of them (' || label || ')', t.mine(view) = array['pin-open', 'pin-party'], t.mine(view)::text)
from t.readers where label in ('W1 anon', 'W1 shared_world', 'W1 member_world stranger');
select t.check('nor their names (' || label || ')',
  not t.has(view, 'Alice clue') and not t.has(view, 'Pair clue') and not t.has(view, 'Cara clue') and not t.has(view, 'Dana clue') and not t.has(view, 'Footprints'))
from t.readers where label in ('W1 anon', 'W1 shared_world', 'W1 member_world stranger');
select t.check('under the fog, on a GM-only map, or not on the map yet: nobody gets it (' || label || ')',
  not t.has(view, 'Fogged clue') and not t.has(view, 'Hidden map clue') and not t.has(view, 'Later clue'))
from t.readers;
select t.check('a list that isn''t a list of ids shows it to nobody (' || label || ')',
  not t.has(view, 'Text list clue') and not t.has(view, 'Object list clue') and not t.has(view, 'Nested list clue'))
from t.readers;

-- ============ 3. What a pin shown to one viewer looks like ============
select t.check('no list of who goes out, on any pin (' || label || ')',
  not exists (select 1 from jsonb_array_elements(view->'pins') p where p ? 'revealedTo')
  -- (member_world also says who is signed in, and lists the members, so their ids are looked for in the pins only)
  and not t.has(view->'pins', '00000000-0000-4000-8000-0000000000b1') and not t.has(view->'pins', '00000000-0000-4000-8000-0000000000b2') and not t.has(view->'pins', '00000000-0000-4000-8000-0000000000b3'))
from t.readers;
select t.check('it arrives as a pin players see, flagged as theirs alone (' || label || ')',
  t.pin('after', label, 'pin-pair')->>'visibility' = 'players' and t.pin('after', label, 'pin-pair')->'secretForYou' = 'true'::jsonb)
from t.readers where label in ('W1 p1', 'W1 p2', 'W1 member_world p1', 'W1 member_world p2');
select t.check('a flag the GM''s app planted is the server''s to set (' || label || ')',
  t.pin('after', label, 'pin-planted')->'secretForYou' = 'true'::jsonb and t.pin('after', label, 'pin-open')->'secretForYou' is null)
from t.readers where label in ('W1 p2', 'W1 member_world p2');
select t.check('every other pin goes out without the flag (' || label || ')',
  not exists (select 1 from jsonb_array_elements(view->'pins') p where p ? 'secretForYou' and p->>'id' not in ('pin-alice', 'pin-pair', 'pin-cara', 'pin-cogm', 'pin-planted')))
from t.readers;
select t.check('its note loses its GM-only passage, and its link and dates follow the usual rules',
  t.pin('after', 'W1 p1', 'pin-alice')->>'note' like 'Footprints by the well%' and not t.has(t.v('after', 'W1 p1'), 'alice gm aside')
  and t.pin('after', 'W1 p1', 'pin-alice')->'stages' = '[{"at": {"year": 1350}, "position": [51, 51]}]'::jsonb
  and t.pin('after', 'W1 p1', 'pin-alice')->>'entityId' = 'ent-inn',
  t.pin('after', 'W1 p1', 'pin-alice')::text);
select t.check('a picture in its note goes to Alice, and to nobody else (' || label || ')',
  (exists (select 1 from jsonb_array_elements(view->'assets') a where a->>'id' = 'a1000000-0000-4000-8000-00000000000d')) = (label in ('W1 p1', 'W1 member_world p1')))
from t.readers;
select t.check('the party marker goes out as a pin like any other, flag and all (' || label || ')',
  t.pin('after', label, 'pin-party')->'party' = 'true'::jsonb and t.pin('after', label, 'pin-party')->>'label' = 'The party')
from t.readers;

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
