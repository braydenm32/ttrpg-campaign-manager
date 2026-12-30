-- Tests 20261230100001_plain_box_passages.sql on a scratch database: secret passages typed into a world's
-- or a campaign's description, a page's summary or a detail reach nobody, everything else players receive
-- stays as it was, and a player editing their character never costs the GM a passage.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas14 -f supabase/tests/plain_box_passages.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

-- The planted secrets, each with a word of its own beginning "CANARY": in one line, over several lines,
-- never closed, with odd spaces and capitals, with "\r\n" line ends, for one player, and inside another.
create function t.put(kind text, id text, patch jsonb) returns void language sql as $$
  update public.records r set data = r.data || patch where r.world_id = '10000000-0000-4000-8000-000000000001' and r.table_name = kind and r.id = put.id
$$;
select t.put('worlds', '10000000-0000-4000-8000-000000000001', $${"description": "Home of [[Duke Orlov|the masked duke]].\n:::gm\nCANARYworld the gods are dead\n:::\nAfter the war."}$$) as x \gset
select t.put('campaigns', 'camp1', $${"description": "The duke story, with [[Sister Vey|the nun]].\r\n  ::: GM CANARYcamp he did it :::\r\nStarts in spring."}$$) as x \gset
insert into public.records (world_id, table_name, id, data) values ('10000000-0000-4000-8000-000000000001', 'campaigns', 'camp3',
  $${"id": "camp3", "worldId": "10000000-0000-4000-8000-000000000001", "name": "Second Table", "description": ":::gm CANARYbare the twist :::\nA [[Sister Vey|nun]] calls.", "createdAt": 1700000000000}$$);
select t.put('entities', 'ent-inn', $${"summary": "A warm inn.\n:::gm\nCANARYsummary cult below",
  "fields": [{"key": "Owner", "value": "[[Duke Orlov|someone]]"}, {"key": "Rooms", "value": "6"}, {"key": "Empty", "value": ""}, {"key": "Colons", "value": "a ::: b"}, {"key": "Count", "value": 7},
    {"key": "CANARYkey true owner", "value": ":::gm CANARYfield the lich :::"},
    {"key": "Cellar", "value": "Locked.\n:::gm\nouter\n:::for Wren\nCANARYnested\n:::\nCANARYouter\n:::\nDamp."},
    {"key": "For one", "value": "Plain part\n:::for Wren::: CANARYforwren :::"}]}$$) as x \gset
select t.put('entities', 'ent-tom', $${"summary": ":::gm CANARYwhole he is the lich :::"}$$) as x \gset
select t.put('entities', 'ent-wren', $${"summary": "A ranger\n:::gm\nCANARYwren cursed\n:::", "gmNotes": "Old notes",
  "fields": [{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "20"}, {"key": "Luck", "value": "3\n:::gm CANARYluck runs out :::"}, {"key": "True name", "value": ":::gm CANARYname Vess :::"}]}$$) as x \gset

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261230100001_plain_box_passages.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261230100001_plain_box_passages.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create function t.wren() returns jsonb language sql stable as $$
  select data from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and id = 'ent-wren'
$$;
create function t.shown(who text, id text) returns jsonb language sql stable as $$
  select t.ent(public.player_view('10000000-0000-4000-8000-000000000001', t.who(who)), id)
$$;
create view t.w1 as select phase, label, view from t.snap where view is not null and label not in ('functions', 'table rights') and label like 'W1%';

-- ============ 1. The secrets ============
select t.check('before: the planted words did go out, a stranger''s link included', (select view::text from t.w1 where phase = 'before' and label = 'W1 anon') like '%CANARYworld%CANARY%'
  and (select count(*) from t.w1 where phase = 'before' and view::text like '%CANARY%') >= 6);
select t.check('no planted word reaches anyone, by name or by value (' || label || ')', view::text !~ 'CANARY', left(substring(view::text from '.{80}CANARY.{80}'), 200))
from t.w1 where phase in ('after', 'again');
select t.check('no passage marker is left in a plain box (' || label || ')', not exists (
    select 1 from (select view->'world'->>'description' as s union all select c->>'description' from jsonb_array_elements(view->'campaigns') c
      union all select e->>'summary' from jsonb_array_elements(view->'entities') e
      union all select f->>'value' from jsonb_array_elements(view->'entities') e, jsonb_array_elements(e->'fields') f) x
    where s ~* '(^|\n)[ \t]*:::[ \t]*(gm|for)'))
from t.w1 where phase = 'after';
select t.check('the campaign''s nun keeps her name to herself (' || label || ')', not exists (select 1 from jsonb_array_elements(view->'campaigns') c where c->>'description' like '%Sister Vey%'))
from t.w1 where phase = 'after';

-- ============ 2. What players should get still arrives, and nothing else moved ============
select t.is('the world''s description around the passage', t.v('after', 'W1 anon')->'world'->'description', '"Home of the masked duke.\nAfter the war."');
select t.is('...and Alice, who knows the duke, keeps his link', t.v('after', 'W1 p1')->'world'->'description', '"Home of [[Duke Orlov|the masked duke]].\nAfter the war."');
select t.is('the campaign''s description', (select c->'description' from jsonb_array_elements(t.v('after', 'W1 p1')->'campaigns') c where c->>'id' = 'camp1'), '"The duke story, with the nun.\nStarts in spring."');
select t.is('a campaign a new player could join, bare', (select c->'description' from jsonb_array_elements(t.v('after', 'W1 p3')->'campaigns') c where c->>'id' = 'camp3'), '"A nun calls."');
select t.is('the inn''s summary', t.ent(t.v('after', 'W1 anon'), 'ent-inn')->'summary', '"A warm inn."');
select t.is('the inn''s details: the all-secret one gone with its name, the rest as they were', t.ent(t.v('after', 'W1 p2'), 'ent-inn')->'fields',
  '[{"key": "Owner", "value": "someone"}, {"key": "Rooms", "value": "6"}, {"key": "Empty", "value": ""}, {"key": "Colons", "value": "a ::: b"}, {"key": "Count", "value": 7}, {"key": "Cellar", "value": "Locked.\nDamp."}, {"key": "For one", "value": "Plain part"}]');
select t.is('a summary that was all secret is empty', t.ent(t.v('after', 'W1 p1'), 'ent-tom')->'summary', '""');
create table t.diffs as
select s.label, d.path, d.before, d.after from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing changes but the planted boxes (' || l.label || ')',
  not exists (select 1 from t.diffs d where d.label = l.label and not (
    d.path ~ '^\$\.world\.description$' or d.path ~ '^\$\.campaigns.*description$' or d.path ~ '(ent-inn|ent-wren)\]\.(summary|fields)' or d.path ~ 'ent-tom\]\.summary')),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 150) || ' -> ' || left(coalesce(d.after::text, 'none'), 150), E'\n') from t.diffs d where d.label = l.label), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running it again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label)) from t.snap a where a.phase = 'after';
select t.check('the functions that were there keep their arguments, rights and settings', not exists (
  select 1 from t.jdiff(t.v('before', 'functions'), t.v('after', 'functions')) d where d.before is not null and jsonb_typeof(d.before) <> 'array'));
select t.check('nobody signed in can use the helpers', t.fails($q$select public.gm_passages('x')$q$, t.who('alice')) like '%permission denied%'
  and t.fails($q$select public.player_plain('x')$q$, t.who('alice')) like '%permission denied%' and t.fails($q$select public.detail_open('{}')$q$, null) like '%permission denied%'
  and t.fails($q$select public.passages_kept('[]', '[]')$q$, t.who('gm')) like '%permission denied%');

-- What is taken out and what is left, side by side.
select t.is('left and taken: ' || to_jsonb(x)::text, jsonb_build_array(public.player_plain(x), public.gm_passages(x)), want::jsonb)
from (values
  ('a', '["a", ""]'),
  (E'a ::: b\n:::\nc', '["a ::: b\n:::\nc", ""]'),
  (E'a\n:::gm\nb\n:::\nc', '["a\nc", ":::gm\nb\n:::"]'),
  (E'a\n:::gm b :::\nc', '["a\nc", ":::gm b :::"]'),
  (E'a\n:::gm b', '["a", ":::gm b\n:::"]'),
  (E'a\r\n:::for Wren\r\nb\r\n:::\r\nc', '["a\nc", ":::for Wren\nb\n:::"]'),
  (E'x\n:::gm\n:::gm\ny\n:::\nz\n:::\nw', '["x\nw", ":::gm\n:::gm\ny\n:::\nz\n:::"]')) v(x, want);

-- ============ 3. A player edits their own character ============
select t.is('Alice sees her sheet without the passages', (select jsonb_agg(f) from jsonb_array_elements(t.shown('alice', 'ent-wren')->'fields') f),
  '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "20"}, {"key": "Luck", "value": "3"}]');
create function t.edit(summary text, fields jsonb, seen jsonb) returns jsonb language sql as $$
  select t.ask(format('public.edit_my_character(%L, %L, %L, %L::jsonb, %L, %L::jsonb)', '10000000-0000-4000-8000-000000000001', 'ent-wren', summary, fields, seen->>'playerBody', seen), t.who('alice'))
$$;
create function t.seen() returns jsonb language sql stable as $$
  select jsonb_build_object('summary', e->'summary', 'fields', e->'fields', 'playerBody', coalesce(e->>'playerBody', '')) from (select t.shown('alice', 'ent-wren') as e) x
$$;
select t.is('she changes her hit points alone', t.edit('A ranger', '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "12"}, {"key": "Luck", "value": "3"}]', t.seen()), '{"ok": true}');
select t.is('...and every passage is where the GM typed it', t.wren()->'fields',
  '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "12"}, {"key": "Luck", "value": "3\n:::gm CANARYluck runs out :::"}, {"key": "True name", "value": ":::gm CANARYname Vess :::"}]');
select t.is('...the summary too', t.wren()->'summary', '"A ranger\n:::gm\nCANARYwren cursed\n:::"');
select t.is('she writes a new summary and a new Luck', t.edit('A scout', '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "12"}, {"key": "Luck", "value": "4"}]', t.seen()), '{"ok": true}');
select t.is('...her words are saved, and the passage is a GM-only detail of the same name', t.wren()->'fields',
  '[{"key": "Class", "value": "Ranger"}, {"key": "HP", "value": "12"}, {"key": "Luck", "value": "4"}, {"key": "Luck", "value": ":::gm CANARYluck runs out :::", "gm": true}, {"key": "True name", "value": ":::gm CANARYname Vess :::"}]');
select t.is('...the summary''s went to the GM''s notes', jsonb_build_array(t.wren()->'summary', t.wren()->'gmNotes'), '["A scout", "Old notes\n\n:::gm\nCANARYwren cursed\n:::"]');
select t.check('...and still nothing reaches anyone', public.player_view('10000000-0000-4000-8000-000000000001', t.who('alice'))::text !~ 'CANARY' and public.player_view('10000000-0000-4000-8000-000000000001')::text !~ 'CANARY');
-- One detail from the phone's tile.
select t.put('entities', 'ent-wren', $${"fields": [{"key": "HP", "value": "20\n:::gm\nCANARYhp really 5\n:::"}, {"key": "True name", "value": ":::gm CANARYname Vess :::"}]}$$);
create function t.tap(key text, value text, expected text) returns jsonb language sql as $$
  select t.ask(format('public.set_my_detail(%L, %L, %L, %L, %L)', '10000000-0000-4000-8000-000000000001', 'ent-wren', key, value, expected), t.who('alice'))
$$;
select t.is('a tap from an old number says the one she may see', t.tap('HP', '3', '19'), '{"ok": false, "value": "20"}');
select t.is('a tap from the number she sees is saved', t.tap('HP', '18', '20'), '{"ok": true, "value": "18"}');
select t.is('...with the passage kept for the GM', t.wren()->'fields', '[{"key": "HP", "value": "18"}, {"key": "True name", "value": ":::gm CANARYname Vess :::"}, {"key": "HP", "value": ":::gm\nCANARYhp really 5\n:::", "gm": true}]');
select t.is('a detail that is all passage can''t be written to, nor found out', t.tap('True name', 'Bob', ''), '{"ok": false, "value": null}');
-- The call copies of the app from before 3 December 2026 make.
select t.put('entities', 'ent-wren', $${"summary": "Old\n:::gm CANARYold x :::", "gmNotes": "", "fields": [{"key": "HP", "value": "20\n:::gm CANARYhp two :::"}, {"key": "True name", "value": ":::gm CANARYname Vess :::"}]}$$);
select t.check('the older call saves too', t.run($q$select public.edit_my_character('10000000-0000-4000-8000-000000000001', 'ent-wren', 'New', '[{"key": "HP", "value": "9"}]'::jsonb, 'Me')$q$, t.who('alice')) is null);
select t.is('...and keeps the GM''s passages', jsonb_build_array(t.wren()->'summary', t.wren()->'gmNotes', t.wren()->'fields'),
  '["New", ":::gm CANARYold x :::", [{"key": "HP", "value": "9"}, {"key": "HP", "value": ":::gm CANARYhp two :::", "gm": true}, {"key": "True name", "value": ":::gm CANARYname Vess :::"}]]');
\ir finish.sql
