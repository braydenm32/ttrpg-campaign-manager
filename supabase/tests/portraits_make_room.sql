-- Tests 20261231204000_portraits_make_room.sql on a scratch database: a full world takes no portrait, a
-- player keeps at most 10 and 12 MB in a world, takes their own off a character, and can delete the
-- portraits they sent that are shown nowhere, never one that is still in use somewhere.
-- What this can't show: a scratch database has no Storage service. Deleting a file is tried as Storage
-- does it (a delete on storage.objects as the player, with the row they may see), so the RULES are
-- proved here; the file itself goes when the app asks Storage.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas37 -f supabase/tests/portraits_make_room.sql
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
\ir ../migrations/20261231204000_portraits_make_room.sql
-- Safe to run twice.
\ir ../migrations/20261231204000_portraits_make_room.sql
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
select t.check('no table that was there changes its rights', not exists (
  select 1 from jsonb_each(t.v('before', 'table rights')) b where b.value is distinct from t.v('after', 'table rights')->b.key));

\set W1 '''10000000-0000-4000-8000-000000000001'''
create function t.p(who text, n integer) returns text language sql immutable as $$
  select 'portrait-' || t.who(who)::text || '-90000000-0000-4000-8000-' || lpad(n::text, 12, '0')
$$;
-- A player sends a portrait as Storage saves one (their name on it); `ago` is when.
create function t.send(who text, n integer, mb numeric default 0.1, ago interval default '2 hours') returns text language sql as $$
  select t.run(format('insert into storage.objects (bucket_id, name, owner, owner_id, metadata, created_at) values (''assets'', %L, %L, %L, %L, now() - %L::interval)',
    '10000000-0000-4000-8000-000000000001/' || t.p(who, n), t.who(who), t.who(who)::text, jsonb_build_object('mimetype', 'image/jpeg', 'size', (mb * 1024 * 1024)::bigint), ago), t.who(who))
$$;
create function t.wear(who text, n integer, page text) returns text language sql as $$
  select t.run(format('select public.set_my_portrait(%L, %L, %L)', '10000000-0000-4000-8000-000000000001', page, t.p(who, n)), t.who(who))
$$;
create function t.there(who text, n integer) returns boolean language sql as $$
  select exists (select 1 from storage.objects where name = '10000000-0000-4000-8000-000000000001/' || t.p(who, n))
$$;
-- Tidies as the app does: what the server names, then the files through the delete rule. Gives what went.
create function t.tidy(who text) returns jsonb language plpgsql as $$
declare
  names jsonb := t.ask('coalesce((select jsonb_agg(x order by x) from public.tidy_my_portraits(''10000000-0000-4000-8000-000000000001'') x), ''[]'')', t.who(who));
begin
  perform t.run(format('delete from storage.objects where bucket_id = ''assets'' and name in (select ''10000000-0000-4000-8000-000000000001/'' || x from jsonb_array_elements_text(%L::jsonb) x)', names), t.who(who));
  return names;
end $$;
create function t.del(who text, file text) returns void language plpgsql as $$
begin
  perform t.run(format('delete from storage.objects where name = %L', file), t.who(who));
end $$;
create function t.room(who text) returns jsonb language sql as $$ select t.ask('public.portrait_room(''10000000-0000-4000-8000-000000000001'')', t.who(who)) $$;

-- ============ only the one in use is kept ============
select t.is('there is room', t.room('alice'), '"ok"');
select t.check('Alice sends a portrait', t.send('alice', 1) is null);
select t.check('and wears it', t.wear('alice', 1, 'ent-wren') is null);
select t.is('nothing to tidy: it is in use', t.tidy('alice'), '[]');
select t.check('she sends another', t.send('alice', 2, 0.1, '1 second') is null);
select t.is('not used yet, so it is left alone for its first hour', t.tidy('alice'), '[]');
select t.check('and wears that', t.wear('alice', 2, 'ent-wren') is null);
select t.is('the first is named', t.tidy('alice'), jsonb_build_array(t.p('alice', 1)));
select t.check('and gone', not t.there('alice', 1));
select t.check('the one in use stays', t.there('alice', 2));
select t.check('the old one is marked deleted among the world''s files, so the GMs'' apps let go of it',
  (select deleted and data is null from public.records where id = t.p('alice', 1)) and (select not deleted from public.records where id = t.p('alice', 2)));
select t.check('one sent hours ago and never used goes', t.send('alice', 3) is null);
select t.is('(named)', t.tidy('alice'), jsonb_build_array(t.p('alice', 3)));

-- ============ never one that is shown somewhere ============
select t.check('sent and worn: ' || n, t.send('alice', n) is null and t.wear('alice', n, 'ent-wren') is null) from generate_series(11, 16) n;
select t.check('the last one worn is the picture', (select data->>'imageId' = t.p('alice', 16) from public.records where id = 'ent-wren'));
-- Each of the others is put to use somewhere else, one way each.
update public.records set data = data || jsonb_build_object('imageId', t.p('alice', 11)) where world_id = :W1 and id = 'ent-tom';
update public.records set data = jsonb_set(data, '{handouts}', (data->'handouts') || jsonb_build_array(jsonb_build_object('id', 'h9', 'kind', 'image', 'title', 'Wanted', 'assetId', t.p('alice', 12), 'at', 9))) where world_id = :W1 and table_name = 'worlds';
insert into public.records (world_id, table_name, id, data) values (:W1, 'pins', 'pin-token', jsonb_build_object('id', 'pin-token', 'worldId', :W1, 'mapId', 'none', 'token', jsonb_build_object('imageId', t.p('alice', 13))));
update public.records set data = data || jsonb_build_object('body', '![](asset:' || t.p('alice', 14) || ')') where world_id = :W1 and id = 'ent-inn';
insert into public.player_notes (world_id, entity_id, scope, body) values (:W1, 'ent-inn', 'group', '![](asset:' || t.p('alice', 15) || ')');
select t.is('none of them is named, only the one before them all', t.tidy('alice'), jsonb_build_array(t.p('alice', 2)));
do $$ begin for n in 11 .. 16 loop perform t.del('alice', '10000000-0000-4000-8000-000000000001/' || t.p('alice', n)); end loop; end $$;
select t.check('and asking to delete the file of ' || n || ' does nothing', t.there('alice', n)) from generate_series(11, 16) n;
-- A hidden page counts as much as one players see.
update public.records set data = data || '{"visibility": "gm"}' where world_id = :W1 and id = 'ent-tom';
select t.is('nor when only the GM sees where', t.tidy('alice'), '[]');
update public.records set data = data - 'imageId' where world_id = :W1 and id = 'ent-tom';
select t.is('once it is off there, it goes', t.tidy('alice'), jsonb_build_array(t.p('alice', 11)));
update public.records set deleted = true, data = null where world_id = :W1 and id = 'pin-token';
select t.is('a deleted token shows nothing', t.tidy('alice'), jsonb_build_array(t.p('alice', 13)));
-- A GM changed its entry among the files: theirs now.
update public.player_notes set body = '' where scope = 'group' and entity_id = 'ent-inn';
update public.records set updated_by = t.who('gm'), data = data || '{"tags": ["portrait", "kept"]}' where id = t.p('alice', 15);
select t.is('one a GM keeps among the files stays', t.tidy('alice'), '[]');

-- A new character waiting for the GM, then taken in.
select t.check('Bob sends a picture', t.send('bob', 1) is null);
select t.check('with a new character', t.run(format('select public.request_character(%L, %L)', :W1, jsonb_build_object('name', 'Nym', 'portrait', t.p('bob', 1))), t.who('bob')) is null);
select t.is('it waits with the character', t.tidy('bob'), '[]');
select t.check('the GM says yes', t.run((select format('select public.answer_character_request(%L, true, '''', ''ent-nym'')', id) from public.character_requests where user_id = t.who('bob')), t.who('gm')) is null);
select t.is('the page is not up yet, so it waits still', t.tidy('bob'), '[]');
insert into public.records (world_id, table_name, id, data) values (:W1, 'entities', 'ent-nym', jsonb_build_object('id', 'ent-nym', 'worldId', :W1, 'type', 'pc', 'name', 'Nym', 'visibility', 'players', 'imageId', t.p('bob', 1)));
select t.is('nor once the page has it', t.tidy('bob'), '[]');
select t.check('and it is there', t.there('bob', 1));

-- ============ taking it off ============
select t.is('Bob takes his picture off the character', t.ask(format('public.take_off_my_portrait(%L, ''ent-nym'')', :W1), t.who('bob')), 'true');
select t.check('it is off', (select not data ? 'imageId' and data->>'name' = 'Nym' from public.records where id = 'ent-nym'));
select t.is('and can go', t.tidy('bob'), jsonb_build_array(t.p('bob', 1)));
select t.is('again does nothing', t.ask(format('public.take_off_my_portrait(%L, ''ent-nym'')', :W1), t.who('bob')), 'false');
update public.records set data = data || '{"imageId": "a1000000-0000-4000-8000-000000000003"}' where id = 'ent-nym';
select t.is('a picture the GM chose stays', t.ask(format('public.take_off_my_portrait(%L, ''ent-nym'')', :W1), t.who('bob')), 'false');
select t.check('(it did)', (select data ? 'imageId' from public.records where id = 'ent-nym'));
select t.check('not off a character someone else plays', t.fails(format('select public.take_off_my_portrait(%L, ''ent-wren'')', :W1), t.who('bob')) like 'P0001: You can only%');
select t.check('nor for a stranger', t.fails(format('select public.take_off_my_portrait(%L, ''ent-wren'')', :W1), t.who('stranger')) like 'P0001: You can only%');

-- ============ only their own ============
select t.check('Alice has one she could delete', t.send('alice', 30) is null);
do $$ begin perform t.del('bob', '10000000-0000-4000-8000-000000000001/' || t.p('alice', 30)); perform t.del('stranger', '10000000-0000-4000-8000-000000000001/' || t.p('alice', 30)); end $$;
select t.check('Bob and a stranger can not', t.there('alice', 30));
insert into storage.objects (bucket_id, name, metadata) values ('assets', '10000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-000000000003', '{"size": 10}'),
  ('assets', '10000000-0000-4000-8000-000000000001/portrait-x/' || t.p('alice', 31), '{"size": 10}');
do $$ begin perform t.del('alice', '10000000-0000-4000-8000-000000000001/a1000000-0000-4000-8000-000000000003'); perform t.del('alice', '10000000-0000-4000-8000-000000000001/portrait-x/' || t.p('alice', 31)); end $$;
select t.is('she can not delete the GM''s files or any in a folder', (select to_jsonb(count(*)) from storage.objects where name like '%a1000000-0000-4000-8000-000000000003' or name like '%portrait-x%'), '2');
select t.is('she sees the files she sent and no others', t.ask('(select coalesce(bool_and(name like ''%/portrait-'' || auth.uid()::text || ''-%'' and name not like ''%portrait-x%''), false) from storage.objects)', t.who('alice')), 'true');
select t.is('a stranger sees none', t.ask('(select count(*) from storage.objects)', t.who('stranger')), '0');
select t.check('a stranger tidies nothing', t.tidy('stranger') = '[]' and t.there('alice', 30));
select t.check('nobody can ask whether a file is in use', not has_function_privilege('authenticated', 'public.portrait_shown(uuid, text)', 'execute'));

-- ============ how many, and how much ============
select t.is('the next tidy takes the spare one', t.tidy('alice'), jsonb_build_array(t.p('alice', 30)));
select t.is('Cara starts with room', t.room('cara'), '"ok"');
select t.check('ten go in: ' || n, t.send('cara', n) is null) from generate_series(1, 10) n;
select t.is('then no more', t.room('cara'), '"many"');
select t.check('an eleventh is refused', t.send('cara', 11) like '42501%');
select t.is('a tidy makes room again', to_jsonb(jsonb_array_length(t.tidy('cara'))), '10');
select t.check('so the next goes in', t.send('cara', 11) is null);
-- One file far over 3 MB, as it could get in when Storage tries the rule with no size.
insert into storage.objects (bucket_id, name, owner, owner_id, metadata, created_at) values ('assets', '10000000-0000-4000-8000-000000000001/' || t.p('cara', 12), t.who('cara'), t.who('cara')::text, '{"mimetype": "image/jpeg", "size": 52428800}', now() - interval '2 hours');
select t.is('one huge file, and she can send no more', t.room('cara'), '"many"');
select t.check('(refused)', t.send('cara', 13) like '42501%');
select t.is('until it is tidied away', to_jsonb(jsonb_array_length(t.tidy('cara'))), '2');
select t.check('one over 3 MB is refused where its size is known', t.send('cara', 14, 3.5) like '42501%');

-- A full world.
insert into storage.objects (bucket_id, name, metadata) values ('assets', '10000000-0000-4000-8000-000000000001/filler', jsonb_build_object('size', 300::bigint * 1024 * 1024));
select t.is('when the GM''s space is full, the player can ask why', t.room('cara'), '"full"');
select t.check('and no portrait goes in', t.send('cara', 15) like '42501%');
select t.is('someone not in the world is told nothing', t.room('stranger'), null);
select t.check('she can still tidy', t.tidy('cara') = '[]');
delete from storage.objects where name like '%/filler';
select t.check('with room again it goes in', t.send('cara', 15) is null);
-- The GMs' own rights over the world's files are as they were.
do $$ begin perform t.del('gm', '10000000-0000-4000-8000-000000000001/' || t.p('cara', 15)); end $$;
select t.check('a GM can still delete any of the world''s files', not t.there('cara', 15));

\ir finish.sql
