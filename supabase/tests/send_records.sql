-- Tests 20270102000000_send_records.sql on a scratch database: a row that moved since a device last saw it is
-- given back and not written over, one that did not is written, what goes together goes whole or not at all, and
-- everything an ordinary save is refused is refused here in the same words. Two devices sending the same row in
-- the same moment are two real connections.
-- It goes in on the server as it was live on 30 December 2026, by itself, then once more after every change
-- written since has gone in on top, so the limits that are not live yet are tried too.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas38 -f supabase/tests/send_records.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20270102000000_send_records.sql
-- Safe to run twice.
\ir ../migrations/20270102000000_send_records.sql
\set phase after
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;

-- ============ What players receive: nothing changes ============
create table t.diffs as
select s.label, d.path, d.before, d.after
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing players receive changes', not exists (select 1 from t.diffs), coalesce((select string_agg(distinct label, ', ') from t.diffs), ''));
select t.check('the functions players are served by are untouched', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('no table that was there changes its rights', t.v('before', 'table rights') is not distinct from t.v('after', 'table rights'));
select t.check('it runs as whoever calls it, and only the signed in may', (select not p.prosecdef from pg_proc p where p.oid = 'public.send_records(uuid, jsonb)'::regprocedure)
  and has_function_privilege('authenticated', 'public.send_records(uuid, jsonb)', 'execute') and not has_function_privilege('anon', 'public.send_records(uuid, jsonb)', 'execute'));

-- ============ helpers ============
\set W1 '''10000000-0000-4000-8000-000000000001'''
-- One row as the app sends it: a page with these words, and what the device knows of it.
create function t.row(id text, words text, knows jsonb default '{}', kind text default 'entities', wid text default '10000000-0000-4000-8000-000000000001') returns jsonb language sql as $$
  select jsonb_build_object('table_name', kind, 'id', id, 'deleted', false, 'data', jsonb_build_object('id', id, 'worldId', wid, 'body', words)) || knows
$$;
create function t.gone(id text, knows jsonb default '{}', kind text default 'entities') returns jsonb language sql as $$
  select jsonb_build_object('table_name', kind, 'id', id, 'deleted', true, 'data', null) || knows
$$;
-- Sends rows as someone: the answer, or {"error": ...}.
create function t.send(who text, sent jsonb, wid text default '10000000-0000-4000-8000-000000000001') returns jsonb language sql as $$
  select t.ask(format('public.send_records(%L, %L)', wid, sent), t.who(who))
$$;
-- The same rows as an ordinary save, which is what the app does today: its error, or null. (Undone either way.)
create function t.plain(who text, sent jsonb, wid text default '10000000-0000-4000-8000-000000000001') returns text language sql as $$
  select t.fails(format($q$insert into public.records (world_id, table_name, id, data, deleted)
    select %L, s.table_name, s.id, nullif(s.data, 'null'), s.deleted from jsonb_to_recordset(%L) as s(table_name text, id text, data jsonb, deleted boolean)
    on conflict (table_name, id) do update set world_id = excluded.world_id, data = excluded.data, deleted = excluded.deleted$q$, wid, sent), t.who(who))
$$;
-- Another device saves a row (a moment after everything before it).
create function t.other(sent jsonb, kind text default 'entities') returns void language plpgsql as $$
begin
  insert into public.records (world_id, table_name, id, data, deleted)
    select '10000000-0000-4000-8000-000000000001', s.table_name, s.id, nullif(s.data, 'null'), s.deleted from jsonb_to_recordset(sent) as s(table_name text, id text, data jsonb, deleted boolean)
    on conflict (table_name, id) do update set data = excluded.data, deleted = excluded.deleted;
end $$;
create function t.seen(id text, kind text default 'entities') returns jsonb language sql as $$
  select jsonb_build_object('seen', r.updated_at) from public.records r where r.table_name = kind and r.id = seen.id
$$;
create function t.words(id text, kind text default 'entities') returns jsonb language sql as $$
  select case when r.deleted then '"(deleted)"' else r.data->'body' end from public.records r where r.table_name = kind and r.id = words.id
$$;
create function t.names(answer jsonb, part text) returns jsonb language sql as $$
  select coalesce(jsonb_agg(x->>'id' order by x->>'id'), '[]') from jsonb_array_elements(answer->part) x
$$;
\set ALLIN '''{"moved": [], "held": []}'''

-- ============ one row ============
select t.is('a row nobody has goes in', t.send('gm', jsonb_build_array(t.row('p1', 'one'))), :ALLIN);
select t.is('as it was sent', t.words('p1'), '"one"');
select t.check('by whom is kept, as an ordinary save keeps it', (select updated_by = t.who('gm') from public.records where id = 'p1'));
create table t.at as select t.seen('p1') as p1;
select t.is('sent again with the time it was seen at, it goes in', t.send('gm', jsonb_build_array(t.row('p1', 'two', (select p1 from t.at)))), :ALLIN);
select t.is('and is there', t.words('p1'), '"two"');
create table t.answer as select t.send('cogm', jsonb_build_array(t.row('p1', 'three', (select p1 from t.at)))) as a;
select t.is('with the time from before that, it is given back whole, as it is now', (select a from t.answer),
  jsonb_build_object('held', '[]'::jsonb, 'moved', jsonb_build_array(t.row('p1', 'two') || jsonb_build_object('updated_at', (select updated_at from public.records where id = 'p1')))));
select t.is('and not written', t.words('p1'), '"two"');
select t.is('sent with the time it was given back with, it goes in', t.send('cogm', jsonb_build_array(t.row('p1', 'three', jsonb_build_object('seen', (select a->'moved'->0->'updated_at' from t.answer))))), :ALLIN);
select t.is('and is there now', t.words('p1'), '"three"');

select t.is('a row known only to be older than a time: older, so written', t.send('gm', jsonb_build_array(t.row('p1', 'four', jsonb_build_object('before', now() + interval '1 second')))), :ALLIN);
select t.is('changed at that time or after it: given back', t.names(t.send('gm', jsonb_build_array(t.row('p1', 'five', jsonb_build_object('before', (select updated_at from public.records where id = 'p1'))))), 'moved'), '["p1"]');
select t.is('and stands', t.words('p1'), '"four"');

-- ============ made and deleted meanwhile ============
select t.other(jsonb_build_array(t.row('p2', 'made elsewhere')));
select t.is('a row made meanwhile is given back to one who knew of none', t.send('gm', jsonb_build_array(t.row('p2', 'made here')))->'moved'->0->'data'->'body', '"made elsewhere"');
select t.is('and stands (made)', t.words('p2'), '"made elsewhere"');
create table t.at2 as select t.seen('p2') as p2;
select t.other(jsonb_build_array(t.gone('p2')));
create table t.answer2 as select t.send('gm', jsonb_build_array(t.row('p2', 'changed here', (select p2 from t.at2)))) as a;
select t.is('a row deleted meanwhile is given back as deleted', (select (a->'moved'->0) - 'updated_at' from t.answer2), t.gone('p2'));
select t.is('and stays so', t.words('p2'), '"(deleted)"');
select t.is('the app then puts its own back, knowing that', t.send('gm', jsonb_build_array(t.row('p2', 'changed here', jsonb_build_object('seen', (select a->'moved'->0->'updated_at' from t.answer2))))), :ALLIN);
select t.is('which is there', t.words('p2'), '"changed here"');
select t.other(jsonb_build_array(t.gone('p2')));
select t.is('the mark a deleted row left is no row: a new one goes in over it', t.send('gm', jsonb_build_array(t.row('p2', 'back from the bin'))), :ALLIN);
select t.is('and is there (back)', t.words('p2'), '"back from the bin"');

select t.is('a delete goes in like any row', t.send('gm', jsonb_build_array(t.gone('p2', t.seen('p2')))), :ALLIN);
select t.check('with nothing left inside', (select deleted and data is null from public.records where id = 'p2'));
select t.is('a delete of what moved is given back', t.names(t.send('gm', jsonb_build_array(t.gone('p1', '{"seen": "2026-01-01T00:00:00Z"}'))), 'moved'), '["p1"]');
select t.is('and not done', t.words('p1'), '"four"');
select t.is('unless it goes whatever is there', t.send('gm', jsonb_build_array(t.gone('p1', '{"over": true}'))), :ALLIN);
select t.is('then it is done', t.words('p1'), '"(deleted)"');

-- Every kind of row the app sends.
select t.is('every kind of row goes in, and back out when it moved (' || k || ')', t.send('gm', jsonb_build_array(t.row(i, 'x', knows, k)))->'moved'->0->'table_name', wanted)
from unnest(array['worlds', 'campaigns', 'entities', 'maps', 'pins', 'sessions', 'assets', 'boards', 'sounds', 'reputation', 'transcripts']) with ordinality u(k, n)
  cross join lateral (values (1, '{}'::jsonb, null::jsonb), (2, '{"seen": "2026-01-01T00:00:00Z"}', to_jsonb(k))) v(turn, knows, wanted)
  cross join lateral (select case k when 'worlds' then '10000000-0000-4000-8000-000000000001' when 'reputation' then 'rep-p2' else 'kind-' || k end) w(i)
where not (k = 'worlds' and turn = 1)
order by n, turn;

-- ============ part of a batch ============
select t.other(jsonb_build_array(t.row('b1', 'b1'), t.row('b2', 'b2'), t.row('b3', 'b3')));
create table t.at3 as select t.seen('b1') as seen;
select t.other(jsonb_build_array(t.row('b2', 'b2 elsewhere')));
select t.is('one of three has moved: it alone is given back', t.send('gm', (select jsonb_agg(t.row(i, i || ' here', (select seen from t.at3))) from unnest(array['b1', 'b2', 'b3']) i)) #- '{moved,0,data}' #- '{moved,0,updated_at}',
  '{"held": [], "moved": [{"table_name": "entities", "id": "b2", "deleted": false}]}');
select t.is('and the other two are in', jsonb_build_array(t.words('b1'), t.words('b2'), t.words('b3')), '["b1 here", "b2 elsewhere", "b3 here"]');

-- A fight and its characters' pages: all or none. What is beside them still goes.
select t.other(jsonb_build_array(t.row('pc1', 'hp 20'), t.row('pc2', 'hp 30'), t.row('fight', '20 30', '{}', 'sessions'), t.row('note', 'n')));
create table t.at4 as select t.seen('fight', 'sessions') as seen;
select t.other(jsonb_build_array(t.row('fight', '15 30', '{}', 'sessions')));
create function t.night(say text, knows jsonb) returns jsonb language sql as $$
  select jsonb_build_array(t.row('pc1', say, knows || '{"together": true}'), t.row('note', say, knows), t.row('fight', say, knows || '{"together": true}', 'sessions'), t.row('pc2', say, knows || '{"together": true}'), t.row('pc3', say, '{"together": true}'))
$$;
create table t.answer3 as select t.send('gm', t.night('one', (select seen from t.at4))) as a;
select t.is('the fight has moved: it comes back', (select t.names(a, 'moved') from t.answer3), '["fight"]');
select t.is('its pages wait for it, a new one too', (select t.names(a, 'held') from t.answer3), '["pc1", "pc2", "pc3"]');
select t.is('none of them is written, and the note beside them is', jsonb_build_array(t.words('pc1'), t.words('pc2'), t.words('pc3'), t.words('fight', 'sessions'), t.words('note')), '["hp 20", "hp 30", null, "15 30", "one"]');
select t.is('sent again knowing that, all go in together', t.send('gm', jsonb_build_array(t.row('pc1', 'two', t.seen('pc1') || '{"together": true}'), t.row('fight', 'two', t.seen('fight', 'sessions') || '{"together": true}', 'sessions'), t.row('pc3', 'two', '{"together": true}'))), :ALLIN);
select t.is('and are there', jsonb_build_array(t.words('pc1'), t.words('fight', 'sessions'), t.words('pc3')), '["two", "two", "two"]');

-- ============ who may, and what is refused ============
-- Each as an ordinary save of the same rows says it, for a new row and for one that is there.
create function t.alike(name text, who text, sent jsonb, like_ text, wid text default '10000000-0000-4000-8000-000000000001') returns void language sql as $$
  select t.check(name, t.plain(who, sent, wid) is not null and t.send(who, sent, wid)->>'error' is not distinct from t.plain(who, sent, wid) and t.plain(who, sent, wid) like like_,
    'here ' || coalesce(t.send(who, sent, wid)->>'error', 'taken') || ', an ordinary save ' || coalesce(t.plain(who, sent, wid), 'taken'))
$$;
select t.alike(who || ' is refused as an ordinary save is, ' || what, who, sent, '42501:%')
from unnest(array['alice', 'cara', 'stranger', 'gm2']) who
  cross join (values ('a new row', jsonb_build_array(t.row('x1', 'x'))), ('a row that is there', jsonb_build_array(t.row('b1', 'x', t.seen('b1')))),
    ('one that moved', jsonb_build_array(t.row('b1', 'x', '{"seen": "2026-01-01T00:00:00Z"}'))), ('whatever is there', jsonb_build_array(t.row('b1', 'x', '{"over": true}'))), ('a delete', jsonb_build_array(t.gone('b1', t.seen('b1'))))) w(what, sent);
select t.is('and nobody was told what is in it', t.words('b1'), '"b1 here"');
select t.check('the signed out may not even ask', t.run(format('select public.send_records(%L, ''[]'')', :W1), null) like '42501: permission denied for function%');
-- A co-GM who is taken off the world is a stranger to it.
select t.is('a co-GM sends', t.send('cogm', jsonb_build_array(t.row('co', 'by the co-GM'))), :ALLIN);
delete from public.world_members where world_id = :W1 and user_id = t.who('cogm');
select t.alike('a co-GM who was taken off is refused like a stranger', 'cogm', jsonb_build_array(t.row('co', 'again', t.seen('co'))), '42501:%');
insert into public.world_members (world_id, user_id, role, display_name) values (:W1, t.who('cogm'), 'gm', 'Dana');
-- Another world's row under the same id: the table's rule decides.
select t.alike('another world''s row can''t be taken by sending one with its id', 'gm2', jsonb_build_array(t.row('b1', 'mine now', '{}', 'entities', '30000000-0000-4000-8000-000000000003')), '42501:%', '30000000-0000-4000-8000-000000000003');
select t.alike('a world nobody has', 'gm', jsonb_build_array(t.row('x1', 'x', '{}', 'entities', '90000000-0000-4000-8000-000000000009')), '42501:%', '90000000-0000-4000-8000-000000000009');
select t.alike('a kind of row the table doesn''t know', 'gm', jsonb_build_array(t.row('x1', 'x', '{}', 'scribbles')), '23514:%records_table_name_check%');
select t.alike('a row whose id inside is another', 'gm', jsonb_build_array(t.row('x1', 'x') || '{"data": {"id": "x2"}}'), '23514: This doesn''t match%');
select t.alike('another world''s reputation row', 'gm', jsonb_build_array(t.row('rep-party-30000000-0000-4000-8000-000000000003', 'x', '{}', 'reputation')), '23514: That reputation%');
select t.alike('the same row twice in one batch', 'gm', jsonb_build_array(t.row('x1', 'x'), t.row('x1', 'y')), '21000:%');
select t.is('one row refused, nothing of the batch is in', jsonb_build_array(t.send('gm', jsonb_build_array(t.row('x1', 'x'), t.row('b1', 'x', t.seen('b1')), t.row('x3', 'x', '{}', 'scribbles'))) ? 'error', t.words('x1'), t.words('b1')), '[true, null, "b1 here"]');
select t.check('a list that isn''t one says so', t.send('gm', '{}')->>'error' like '22023:%');
select t.is('an empty one is an empty answer', t.send('gm', '[]'), :ALLIN);

-- ============ a large batch ============
select t.is('2,000 rows at once', t.send('gm', (select jsonb_agg(t.row('many' || n, 'x')) from generate_series(1, 2000) n)), :ALLIN);
create table t.at5 as select t.seen('many1') as seen;
select t.other((select jsonb_agg(t.row('many' || n, 'elsewhere')) from generate_series(1, 2000, 10) n));
create table t.took as select clock_timestamp() as began, '{}'::jsonb as a, clock_timestamp() as ended;
update t.took set a = t.send('gm', (select jsonb_agg(t.row('many' || n, repeat('y', 4000), (select seen from t.at5) || case when n <= 300 then '{"together": true}' else '{}' end::jsonb)) from generate_series(1, 2000) n)) ;
update t.took set ended = clock_timestamp();
select t.is('200 of them moved, and the 270 that go with 30 of those wait', (select jsonb_build_array(jsonb_array_length(a->'moved'), jsonb_array_length(a->'held')) from t.took), '[200, 270]');
select t.is('the other 1,530 are in', (select to_jsonb(count(*)) from public.records where id like 'many%' and data->>'body' like 'yyy%'), '1530');
select t.check('in under three seconds', (select ended - began < interval '3 seconds' from t.took), (select (ended - began)::text from t.took));

-- ============ two devices in the same moment ============
-- This connection sends and has not finished (its transaction is open); the other one sends the same row and is
-- seen waiting for it; then this one finishes. The one that was second must be given the row back.
\setenv PGHOST :HOST
\setenv PGPORT :PORT
\setenv PGUSER :USER
\setenv PGDATABASE :DBNAME
create table t.second (turn text primary key, a jsonb);
-- Waits for the other connection: until it is held up by this one's row, or until its answer is in.
create function t.until_waiting() returns void language plpgsql as $$
begin
  for n in 1 .. 600 loop
    perform pg_stat_clear_snapshot();
    if exists (select 1 from pg_stat_activity where datname = current_database() and application_name = 'second' and wait_event_type = 'Lock') then return; end if;
    perform pg_sleep(0.05);
  end loop;
  raise exception 'the second device never waited';
end $$;
create procedure t.until_answered(turn text) language plpgsql as $$
begin
  for n in 1 .. 600 loop
    if exists (select 1 from t.second s where s.turn = until_answered.turn) then return; end if;
    commit;
    perform pg_sleep(0.05);
  end loop;
  raise exception 'the second device never answered';
end $$;
create table t.held_at as select t.seen('b1') as b1, t.seen('b3') as b3, t.seen('fight', 'sessions') as fight, t.seen('pc1') as pc1;
grant select on t.held_at to public;

-- The laptop first, the phone second, and the other way round: a row that is there.
begin;
select t.is('the first device''s goes in', t.send('gm', jsonb_build_array(t.row('b1', 'laptop', (select b1 from t.held_at)))), :ALLIN);
\! psql -X -q -c "set application_name = second" -c "insert into t.second select 'laptop first', t.send('cogm', jsonb_build_array(t.row('b1', 'phone', (select b1 from t.held_at))))" >/dev/null 2>&1 &
select t.until_waiting();
commit;
call t.until_answered('laptop first');
select t.is('the second device''s comes back with what the first wrote', (select a->'moved'->0->'data'->'body' from t.second where turn = 'laptop first'), '"laptop"');
select t.is('and the first''s stands', t.words('b1'), '"laptop"');
begin;
select t.is('the other way round: the phone''s goes in', t.send('cogm', jsonb_build_array(t.row('b3', 'phone', (select b3 from t.held_at)))), :ALLIN);
\! psql -X -q -c "set application_name = second" -c "insert into t.second select 'phone first', t.send('gm', jsonb_build_array(t.row('b3', 'laptop', (select b3 from t.held_at))))" >/dev/null 2>&1 &
select t.until_waiting();
commit;
call t.until_answered('phone first');
select t.is('the laptop''s comes back', (select a->'moved'->0->'data'->'body' from t.second where turn = 'phone first'), '"phone"');
select t.is('and the phone''s stands', t.words('b3'), '"phone"');

-- A row that neither had: both make it.
begin;
select t.is('both make one row: the first goes in', t.send('gm', jsonb_build_array(t.row('new1', 'laptop'))), :ALLIN);
\! psql -X -q -c "set application_name = second" -c "insert into t.second select 'made twice', t.send('cogm', jsonb_build_array(t.row('new1', 'phone'), t.row('new2', 'phone')))" >/dev/null 2>&1 &
select t.until_waiting();
commit;
call t.until_answered('made twice');
select t.is('the second''s comes back, and what was beside it is in', (select jsonb_build_array(t.names(a, 'moved'), a->'moved'->0->'data'->'body', t.words('new1'), t.words('new2')) from t.second where turn = 'made twice'), '[["new1"], "laptop", "laptop", "phone"]');

-- A device whose app doesn't know the function saves the ordinary way: seen all the same.
begin;
select t.other(jsonb_build_array(t.row('b1', 'an older app')));
\! psql -X -q -c "set application_name = second" -c "insert into t.second select 'older app', t.send('gm', jsonb_build_array(t.row('b1', 'here', t.seen('b1'))))" >/dev/null 2>&1 &
select t.until_waiting();
commit;
call t.until_answered('older app');
select t.is('an ordinary save in the same moment is not written over', (select jsonb_build_array(a->'moved'->0->'data'->'body', t.words('b1')) from t.second where turn = 'older app'), '["an older app", "an older app"]');

-- Two fights: the second's page is not in without its fight.
begin;
select t.is('the first device''s fight goes in', t.send('gm', jsonb_build_array(t.row('fight', 'laptop', (select fight from t.held_at) || '{"together": true}', 'sessions'))), :ALLIN);
\! psql -X -q -c "set application_name = second" -c "insert into t.second select 'fight', t.send('cogm', jsonb_build_array(t.row('pc1', 'phone', (select pc1 from t.held_at) || '{\"together\": true}'), t.row('fight', 'phone', (select fight from t.held_at) || '{\"together\": true}', 'sessions')))" >/dev/null 2>&1 &
select t.until_waiting();
commit;
call t.until_answered('fight');
select t.is('the second''s fight comes back and its page waits', (select jsonb_build_array(t.names(a, 'moved'), t.names(a, 'held'), t.words('fight', 'sessions'), t.words('pc1')) from t.second where turn = 'fight'), '[["fight"], ["pc1"], "laptop", "two"]');

-- ============ with every change written since on top ============
\o
\ir ../migrations/20261230100000_block_players.sql
\ir ../migrations/20261231201000_cloud_limits.sql
\ir ../migrations/20261231202000_world_places.sql
\ir ../migrations/20261231203000_cogm_links_run_out.sql
\o /dev/null
-- A co-GM link that has run out makes nobody a co-GM, so its holder is a stranger here too.
insert into public.gm_invites (world_id, token) values (:W1, 'w1-cogm-late-0123456789abcdef') on conflict (world_id) do update set token = excluded.token;
alter table public.gm_invites disable trigger gm_invite_seven_days;
update public.gm_invites set expires_at = now() - interval '1 minute' where world_id = :W1;
alter table public.gm_invites enable trigger gm_invite_seven_days;
select t.check('a co-GM link that has run out is refused', t.run($q$select public.join_world('w1-cogm-late-0123456789abcdef', 'Dave')$q$, t.who('dave')) like '%has run out%');
select t.alike('and whoever holds it saves nothing', 'dave', jsonb_build_array(t.row('b2', 'x', t.seen('b2'))), '42501:%');
-- A blocked player.
select t.check('a player is blocked', t.run(format('select public.block_player(%L, %L)', :W1, t.who('alice')), t.who('gm')) is null, t.run(format('select public.block_player(%L, %L)', :W1, t.who('alice')), t.who('gm')));
select t.alike('and saves nothing either', 'alice', jsonb_build_array(t.row('b2', 'x', t.seen('b2'))), '42501:%');

-- The limits, with the hint the app reads.
create function t.hint(who text, sent jsonb) returns text language plpgsql as $$
declare
  h text;
begin
  perform set_config('request.jwt.claim.sub', t.who(who)::text, true);
  set local role authenticated;
  begin
    perform public.send_records('10000000-0000-4000-8000-000000000001', sent);
  exception when others then
    get stacked diagnostics h = pg_exception_hint;
  end;
  reset role;
  return h;
end $$;
select t.alike('a page over 2 MB', 'gm', jsonb_build_array(t.row('big', repeat('x', 2200000))), 'P0001: It is too big for the cloud%');
select t.check('with its hint', t.hint('gm', jsonb_build_array(t.row('big', repeat('x', 2200000)))) = 'row-too-big');
select t.is('one of 1.9 MB goes in', t.send('gm', jsonb_build_array(t.row('big', repeat('x', 1900000)))), :ALLIN);
insert into public.records (world_id, table_name, id, data) select :W1, 'pins', 'fill-' || n, jsonb_build_object('id', 'fill-' || n, 'worldId', :W1)
  from generate_series(1, 50000 - (select count(*) from public.records where world_id = :W1 and not deleted)) n;
select t.alike('a full world', 'gm', jsonb_build_array(t.row('one-more', 'x')), 'P0001: This world has reached%');
select t.check('with its hint (full)', t.hint('gm', jsonb_build_array(t.row('one-more', 'x'))) = 'world-full');
select t.is('which still saves a change', t.send('gm', jsonb_build_array(t.row('b2', 'in a full world', t.seen('b2')))), :ALLIN);
select t.is('and a delete', t.send('gm', jsonb_build_array(t.gone('fill-1', t.seen('fill-1', 'pins'), 'pins'))), :ALLIN);
select t.is('which makes room', t.send('gm', jsonb_build_array(t.row('one-more', 'x'))), :ALLIN);

\ir finish.sql
