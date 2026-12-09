-- Tests 20261211000000_pin_dates.sql on a scratch database: what players receive of a pin's dates
-- before and after (only pins may change), nothing dated after today in the world, and nothing the GM
-- marked Private.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas7 -f supabase/tests/pin_dates.sql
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

\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

-- What this migration is about, added to Test Realm: a calendar of three months of 30 days whose today
-- is 15 Thaw 1400 (months count from 0, days from 1, as the app keeps them), and pins on the drawn map
-- with dates of every kind around that day.
update public.records set data = data || $${"calendar": {"months": [{"name": "Frost", "days": 30}, {"name": "Thaw", "days": 30}, {"name": "Sun", "days": 30}], "weekdays": ["One", "Two"], "era": "AR",
    "today": {"year": 1400, "month": 1, "day": 15}}}$$::jsonb
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';
insert into public.records (world_id, table_name, id, data) values
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-past', $${"id": "pin-past", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Old Mill", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": 1200}, "until": {"year": 1300}, "stages": [{"at": {"year": 1250}, "position": [51, 51]}]}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-future', $${"id": "pin-future", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Fort to come", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": 1400, "month": 1, "day": 16}, "note": "Raised by the Usurper"}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-nextyear', $${"id": "pin-nextyear", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Next year''s fair", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": 1401}}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-today', $${"id": "pin-today", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Camp", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": 1400, "month": 1, "day": 15}}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-thisyear', $${"id": "pin-thisyear", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Shrine", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": 1400}, "until": {"year": 1400}}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-thismonth', $${"id": "pin-thismonth", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Market", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": 1400, "month": 1}, "until": {"year": 1400, "month": 1}}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-lastmonth', $${"id": "pin-lastmonth", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Tents", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "until": {"year": 1400, "month": 0}}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-yesterday', $${"id": "pin-yesterday", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Bridge", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "until": {"year": 1400, "month": 1, "day": 14}}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-endstoday', $${"id": "pin-endstoday", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Ferry", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "until": {"year": 1400, "month": 1, "day": 15}}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-moves', $${"id": "pin-moves", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Caravan", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "stages": [{"at": {"year": 1399}, "position": [1, 1]}, {"at": {"year": 1400, "month": 1, "day": 15}, "position": [2, 2]}, {"at": {"year": 1400, "month": 1, "day": 16}, "position": [3, 3]}, {"at": {"year": 1401}, "position": [4, 4]}]}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-private', $${"id": "pin-private", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Village", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": 1300}, "sinceGm": true, "until": {"year": 1350}, "untilGm": true, "stages": [{"at": {"year": 1320}, "position": [7, 7], "gm": true}, {"at": {"year": 1330}, "position": [8, 8]}]}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-privatefuture', $${"id": "pin-privatefuture", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Hidden keep", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": 1500}, "sinceGm": true}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-oddmonth', $${"id": "pin-oddmonth", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Standing stone", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": 1400, "month": 7, "day": 3}, "until": {"year": 1399, "month": 9}}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-garbage', $${"id": "pin-garbage", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "Odd one", "kind": "point", "position": [50, 50], "visibility": "players", "note": "", "since": {"year": "soon"}, "until": "never", "stages": [{"at": null, "position": [9, 9]}, "words", {"at": {"year": 1100.4, "month": 0.9, "day": 2.9}, "points": [[1, 2]], "whisper": "kept on a stage"}]}$$),
('10000000-0000-4000-8000-000000000001', 'pins', 'pin-gmdated', $${"id": "pin-gmdated", "worldId": "10000000-0000-4000-8000-000000000001", "mapId": "map-secret", "label": "GM camp", "kind": "point", "position": [50, 50], "visibility": "gm", "note": "", "since": {"year": 1100}, "until": {"year": 1150}}$$);

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261211000000_pin_dates.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261211000000_pin_dates.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create function t.has(view jsonb, words text) returns boolean language sql immutable as $$
  select exists (select 1 from t.strings(view) s where strpos(lower(s), lower(words)) > 0)
$$;
/* A pin in a view, down to what this is about: its dates, its later spots and the Private marks. */
create function t.dates(view jsonb, id text) returns jsonb language sql immutable as $$
  select (select jsonb_object_agg(k, v) from jsonb_each(p) e(k, v) where k in ('since', 'until', 'stages', 'sinceGm', 'untilGm'))
  from (select t.ent(view, id, 'pins') as p) x where p is not null
$$;
/* The views that hold a world's pins: every kind of reader of Test Realm. */
create view t.readers as select label, view from t.snap where phase = 'after' and label like '%W1%' and view ? 'pins';
/* The calendar of the test world, and the same with another today. */
create function t.cal(today jsonb default '{"year": 1400, "month": 1, "day": 15}') returns jsonb language sql immutable as $$
  select jsonb_build_object('months', '[{"name": "Frost", "days": 30}, {"name": "Thaw", "days": 30}, {"name": "Sun", "days": 30}]'::jsonb, 'today', today)
$$;

-- ============ 0. What players receive: only pins change ============
create table t.diffs as
select s.label, d.path, d.before, d.after,
  case when d.path like '%.pins[%' then 'a pin''s dates' end as why
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing changes but pins (' || l.label || ')',
  not exists (select 1 from t.diffs d where d.label = l.label and d.why is null),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 200) || ' -> ' || left(coalesce(d.after::text, 'none'), 200), E'\n')
    from t.diffs d where d.label = l.label and d.why is null), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running the migration again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label))
from t.snap a where a.phase = 'after';
select t.check('the functions keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('there are readers to check', (select count(*) from t.readers) >= 5, (select count(*)::text from t.readers));
select t.check('a pin with nothing dated on it goes out as before (the seed''s own pins), and the other world is untouched',
  not exists (select 1 from t.diffs d where d.path like '%.pins[pin-1]%' or d.path like '%.pins[pin-3]%' or d.label like '%VA%'));
select t.check('the new helpers can''t be called from outside (' || p.proname || ')',
  not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute'))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('pin_when', 'pin_when_key', 'pin_mark', 'player_pin');

-- ============ 1. Before: everything on a revealed pin went out ============
select t.check('before: a pin not on the map yet went out, note and all (W1 p2)', t.has(t.v('before', 'W1 p2'), 'Raised by the Usurper'));
select t.check('before: a later spot still to come went out (W1 p2)', jsonb_array_length(t.ent(t.v('before', 'W1 p2'), 'pin-moves', 'pins')->'stages') = 4);

-- ============ 2. Nothing dated after today ============
select t.check('a pin that isn''t on the map yet reaches nobody, nor its name or note (' || label || ')',
  t.ent(view, 'pin-future', 'pins') is null and t.ent(view, 'pin-nextyear', 'pins') is null and t.ent(view, 'pin-privatefuture', 'pins') is null
  and not t.has(view, 'Fort to come') and not t.has(view, 'Raised by the Usurper') and not t.has(view, 'Hidden keep'))
from t.readers;
select t.is('the past goes out whole: first day, last day, a spot between (' || label || ')', t.dates(view, 'pin-past'),
  '{"since": {"year": 1200}, "until": {"year": 1300}, "stages": [{"at": {"year": 1250}, "position": [51, 51]}]}') from t.readers;
select t.is('a pin that appears today is there, with its day (' || label || ')', t.dates(view, 'pin-today'), '{"since": {"year": 1400, "month": 1, "day": 15}}') from t.readers;
select t.is('"until this year" is not over while the year runs: the last day stays back (' || label || ')', t.dates(view, 'pin-thisyear'), '{"since": {"year": 1400}}') from t.readers;
select t.is('nor "until this month" while the month runs (' || label || ')', t.dates(view, 'pin-thismonth'), '{"since": {"year": 1400, "month": 1}}') from t.readers;
select t.is('a month that is over is the past (' || label || ')', t.dates(view, 'pin-lastmonth'), '{"until": {"year": 1400, "month": 0}}') from t.readers;
select t.is('gone yesterday: players get the day (' || label || ')', t.dates(view, 'pin-yesterday'), '{"until": {"year": 1400, "month": 1, "day": 14}}') from t.readers;
select t.check('its last day is today: still on the map, and that it goes tomorrow stays back (' || label || ')',
  t.ent(view, 'pin-endstoday', 'pins') is not null and t.dates(view, 'pin-endstoday') is null) from t.readers;
select t.is('later spots up to today, none after (' || label || ')', t.dates(view, 'pin-moves'),
  '{"stages": [{"at": {"year": 1399}, "position": [1, 1]}, {"at": {"year": 1400, "month": 1, "day": 15}, "position": [2, 2]}]}') from t.readers;
select t.is('a month the calendar doesn''t have counts as its year, as in the app (' || label || ')', t.dates(view, 'pin-oddmonth'),
  '{"since": {"year": 1400, "month": 7, "day": 3}, "until": {"year": 1399, "month": 9}}') from t.readers;

-- ============ 3. What the GM marked Private ============
select t.is('Private first day, last day and later spot stay back; the pin and its other spot go out, with no marks (' || label || ')', t.dates(view, 'pin-private'),
  '{"stages": [{"at": {"year": 1330}, "position": [8, 8]}]}') from t.readers;
select t.check('no Private mark goes out on any pin (' || label || ')',
  not exists (select 1 from jsonb_array_elements(view->'pins') p where p ? 'sinceGm' or p ? 'untilGm'
    or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p->'stages') = 'array' then p->'stages' else '[]'::jsonb end) s where s ? 'gm')))
from t.readers;

-- ============ 4. Dates that can't be read, and what else is kept on a later spot ============
select t.is('dates that can''t be read are no dates, a later spot is only its date and place, numbers as the app rounds them (' || label || ')', t.dates(view, 'pin-garbage'),
  '{"stages": [{"at": {"year": 1100, "month": 0, "day": 2}, "points": [[1, 2]]}]}') from t.readers;
select t.check('nothing else kept on a later spot goes out (' || label || ')', not t.has(view, 'kept on a stage')) from t.readers;
select t.check('a GM-only pin reaches nobody, dated or not (' || label || ')', t.ent(view, 'pin-gmdated', 'pins') is null and not t.has(view, 'GM camp')) from t.readers;
select t.check('every other pin is still there (' || label || ')',
  (select array_agg(p->>'id' order by p->>'id') from jsonb_array_elements(view->'pins') p where p->>'id' like 'pin-%' and p->>'id' not in ('pin-1', 'pin-3'))
    = array['pin-endstoday', 'pin-garbage', 'pin-lastmonth', 'pin-moves', 'pin-oddmonth', 'pin-past', 'pin-private', 'pin-thismonth', 'pin-thisyear', 'pin-today', 'pin-yesterday'],
  (select string_agg(p->>'id', ', ' order by p->>'id') from jsonb_array_elements(view->'pins') p))
from t.readers;

-- ============ 5. The rule itself, with other todays ============
create function t.pp(pin jsonb, cal jsonb) returns jsonb language sql stable as $$ select public.player_pin(pin, cal) $$;
select t.is('no calendar: nothing is later, the pin goes whole', t.pp('{"id": "p", "since": {"year": 9999}, "until": {"year": 9999}, "stages": [{"at": {"year": 9999}, "position": [1, 1]}]}', null),
  '{"id": "p", "since": {"year": 9999}, "until": {"year": 9999}, "stages": [{"at": {"year": 9999}, "position": [1, 1]}]}');
select t.is('a calendar with no today: the same', t.pp('{"id": "p", "since": {"year": 9999}}', '{"months": []}'), '{"id": "p", "since": {"year": 9999}}');
select t.is('...and with today set to nothing', t.pp('{"id": "p", "since": {"year": 9999}}', '{"months": [], "today": null}'), '{"id": "p", "since": {"year": 9999}}');
select t.is('...but what is Private stays back even then', t.pp('{"id": "p", "since": {"year": 5}, "sinceGm": true, "until": {"year": 6}, "untilGm": true, "stages": [{"at": {"year": 5}, "gm": true}]}', null), '{"id": "p"}');
select t.is('a today that can''t be read: a dated pin stays back', t.pp('{"id": "p", "since": {"year": 1}}', t.cal('{"year": "x"}')), null);
select t.is('...and so does a last day and a later spot', t.pp('{"id": "p", "until": {"year": 1}, "stages": [{"at": {"year": 1}, "position": [1, 1]}]}', t.cal('"tomorrow"')), '{"id": "p"}');
select t.is('an undated pin is never touched', t.pp('{"id": "p", "label": "Inn", "position": [1, 2]}', t.cal()), '{"id": "p", "label": "Inn", "position": [1, 2]}');
select t.is('the first day of a year: "since this year" has come', t.pp('{"id": "p", "since": {"year": 1400}}', t.cal('{"year": 1400, "month": 0, "day": 1}')), '{"id": "p", "since": {"year": 1400}}');
select t.is('the last day of a year: "until this year" is still not over', t.pp('{"id": "p", "until": {"year": 1400}}', t.cal('{"year": 1400, "month": 2, "day": 30}')), '{"id": "p"}');
select t.is('the day after: it is', t.pp('{"id": "p", "until": {"year": 1400}}', t.cal('{"year": 1401, "month": 0, "day": 1}')), '{"id": "p", "until": {"year": 1400}}');
select t.is('years before the calendar''s first count too', t.pp('{"id": "p", "since": {"year": -50}, "until": {"year": -20}}', t.cal('{"year": -30, "month": 0, "day": 1}')), '{"id": "p", "since": {"year": -50}}');
select t.is('a month with no day starts on its first', t.pp('{"id": "p", "since": {"year": 1400, "month": 2}}', t.cal('{"year": 1400, "month": 1, "day": 30}')), null);
select t.is('a Private mark that isn''t a plain yes still keeps the date back', t.pp('{"id": "p", "since": {"year": 1}, "sinceGm": "true"}', t.cal()), '{"id": "p"}');
select t.is('...whatever it is: a number, a word, a list', t.pp('{"id": "p", "since": {"year": 1}, "sinceGm": 1, "until": {"year": 2}, "untilGm": "yes", "stages": [{"at": {"year": 3}, "gm": [true], "position": [1, 1]}, {"at": {"year": 4}, "gm": {}, "position": [2, 2]}]}', null), '{"id": "p"}');
select t.is('...and a plain no, or nothing, keeps nothing back', t.pp('{"id": "p", "since": {"year": 1}, "sinceGm": false, "until": {"year": 2}, "untilGm": null, "stages": [{"at": {"year": 3}, "gm": false, "position": [1, 1]}]}', null),
  '{"id": "p", "since": {"year": 1}, "until": {"year": 2}, "stages": [{"at": {"year": 3}, "position": [1, 1]}]}');
-- Days that the calendar doesn't have are compared as written, the same on the device (playersPin).
select t.is('a day past the end of its month is still after today', t.pp('{"id": "p", "since": {"year": 1400, "month": 1, "day": 31}}', t.cal('{"year": 1400, "month": 1, "day": 30}')), null);
select t.is('...and a later spot dated so waits too', t.pp('{"id": "p", "stages": [{"at": {"year": 1400, "month": 1, "day": 31}, "position": [1, 1]}]}', t.cal('{"year": 1400, "month": 1, "day": 30}')), '{"id": "p"}');
select t.is('a today past the end of its month doesn''t run into the next', t.pp('{"id": "p", "since": {"year": 1400, "month": 2, "day": 5}}', t.cal('{"year": 1400, "month": 1, "day": 40}')), null);
select t.is('a today that is a plain no is a today that can''t be read', t.pp('{"id": "p", "since": {"year": 1}}', t.cal('false')), null);
select t.is('...and so is one with a part missing', t.pp('{"id": "p", "until": {"year": 1}}', t.cal('{"year": 1400, "month": 1}')), '{"id": "p"}');
-- Nothing here may raise: a number too big to be a year is no date at all.
select t.is('a year too big to be one is no date', t.pp(jsonb_build_object('id', 'p', 'since', jsonb_build_object('year', (repeat('9', 131072) || '.5')::numeric), 'until', '{"year": 1e400}'::jsonb,
  'stages', jsonb_build_array(jsonb_build_object('at', jsonb_build_object('year', (repeat('9', 131072) || '.5')::numeric), 'position', '[1, 1]'::jsonb))), t.cal()), '{"id": "p"}');
select t.is('...nor a month or a day', t.pp('{"id": "p", "since": {"year": 1300, "month": 1e300, "day": 1e300}, "until": {"year": 1300, "month": 0, "day": 1e300}}', t.cal()), '{"id": "p", "since": {"year": 1300}, "until": {"year": 1300, "month": 0}}');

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
