-- Tests 20261215000000_storage_limits.sql on a scratch database: each account may keep 300 MB of files
-- (its worlds' files and its own map-piece packs), a full account's GMs and co-GMs can't add files to its
-- worlds nor it pack pictures, someone else's account and players' portraits aren't held back, a row in
-- storage_limits changes the limit (none: no limit), the numbers reach only their own account and the
-- world's GMs, and nothing players receive changes.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas11 -f supabase/tests/storage_limits.sql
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
\ir ../migrations/20261213000000_scene_art.sql
\ir ../migrations/20261214000000_players_archivist.sql
\ir ../migrations/20261214100000_transcripts.sql

\ir lib.sql
\ir seed.sql

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261215000000_storage_limits.sql
-- Safe to run twice.
\ir ../migrations/20261215000000_storage_limits.sql
\set phase after
\ir snapshot.sql

create function t.is(name text, actual text, expected text) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual, 'null') || ', wanted ' || coalesce(expected, 'null'))
$$;
create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create function t.is(name text, actual boolean, expected boolean) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;

-- ============ What players receive: nothing changes ============
create table t.diffs as
select s.label, d.path, d.before, d.after
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing players receive changes', not exists (select 1 from t.diffs), coalesce((select string_agg(distinct label, ', ') from t.diffs), ''));
select t.check('the functions players are served by are untouched', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('the only new table is the limits table', (select array_agg(k order by k) from jsonb_object_keys(t.v('after', 'table rights')) k
  where not t.v('before', 'table rights') ? k) = array['storage_limits']);

-- A file at a path, and inserting one as someone.
create function t.file(bucket text, path text, mb numeric) returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata) values (bucket, path, jsonb_build_object('size', (mb * 1024 * 1024)::bigint))
$$;
create function t.upload(bucket text, path text, who text) returns text language sql as $$
  select t.fails(format($q$insert into storage.objects (bucket_id, name, metadata) values (%L, %L, '{"size": 1024}')$q$, bucket, path), t.who(who))
$$;
create function t.mb(v jsonb, key text) returns numeric language sql immutable as $$
  select round((v->>key)::numeric / 1024 / 1024, 1)
$$;

-- Test Realm and Vael Ardith are the GM's (a1), Other World is gm2's (a3); Dana (a2) is a co-GM of Test Realm.
\set w1 '10000000-0000-4000-8000-000000000001'
\set va '20000000-0000-4000-8000-000000000002'
\set w3 '30000000-0000-4000-8000-000000000003'

-- ============ room to spare ============
select t.file('assets', :'w1' || '/a-map', 120);
select t.file('assets', :'va' || '/a-song', 100);
select t.is('my_storage: the GM uses both their worlds'' files', t.mb(t.ask('public.my_storage()', t.who('gm')), 'used')::text, '220.0');
select t.is('my_storage: and may keep 300 MB', t.mb(t.ask('public.my_storage()', t.who('gm')), 'limit')::text, '300.0');
select t.check('the GM adds a file while there''s room', t.upload('assets', :'w1' || '/new-1', 'gm') is null);
select t.check('so does the co-GM', t.upload('assets', :'w1' || '/new-2', 'cogm') is null);
select t.check('a stranger still can''t', t.upload('assets', :'w1' || '/new-3', 'stranger') like '%row-level security%');
select t.check('nor a player', t.upload('assets', :'w1' || '/new-4', 'alice') like '%row-level security%');

-- ============ a world's folder spelt another way ============
select t.check('a world''s folder without its hyphens is refused', t.upload('assets', replace(:'w1', '-', '') || '/new-odd-1', 'gm') like '%row-level security%');
-- (The made-up worlds' ids are all digits, so capitals are checked on the rule's own test.)
select t.check('in capitals too', not public.world_folder_ok('ABCDEF00-0000-4000-8000-000000000001/x') and public.world_folder_ok('abcdef00-0000-4000-8000-000000000001/x')
  and not public.world_folder_ok('abcdef00-0000-4000-8000-000000000001') and not public.world_folder_ok('{abcdef00-0000-4000-8000-000000000001}/x'));
select t.check('a folder that isn''t a world id at all is just refused', t.upload('assets', 'not-a-world/new-odd-3', 'gm') like '%row-level security%');
select t.check('a file can''t be moved to an odd spelling', t.fails(format($q$update storage.objects set name = %L where bucket_id = 'assets' and name = %L$q$,
  replace(:'w1', '-', '') || '/a-map', :'w1' || '/a-map'), t.who('gm')) like '%row-level security%');
select t.check('but can be moved within its world', t.fails(format($q$update storage.objects set name = %L where bucket_id = 'assets' and name = %L$q$,
  :'w1' || '/a-map-renamed', :'w1' || '/a-map'), t.who('gm')) is null);
select t.check('nor a portrait put under an odd spelling', t.upload('assets', replace(:'w1', '-', '') || '/portrait-' || t.who('alice') || '-' || gen_random_uuid(), 'alice') like '%row-level security%');

-- ============ portraits: 3 MB each at most ============
create function t.portrait(mb numeric) returns text language sql as $$
  select t.fails(format($q$insert into storage.objects (bucket_id, name, metadata) values ('assets', %L, %L::jsonb)$q$,
    '10000000-0000-4000-8000-000000000001/portrait-' || t.who('alice') || '-' || gen_random_uuid(), jsonb_build_object('size', (mb * 1024 * 1024)::bigint)), t.who('alice'))
$$;
select t.check('a portrait of 3 MB goes in', t.portrait(3) is null);
select t.check('one of 50 MB doesn''t', t.portrait(50) like '%row-level security%');
select t.check('one whose size isn''t known yet passes (Storage''s first check)', t.fails(format($q$insert into storage.objects (bucket_id, name) values ('assets', %L)$q$,
  :'w1' || '/portrait-' || t.who('alice') || '-' || gen_random_uuid()), t.who('alice')) is null);

-- ============ full ============
select t.file('assets', :'w1' || '/a-big-map', 80.5);
select t.is('my_storage: past 300 MB', t.mb(t.ask('public.my_storage()', t.who('gm')), 'used')::text, '300.5');
select t.check('the GM can''t add a file to a world', t.upload('assets', :'w1' || '/new-5', 'gm') like '%row-level security%');
select t.check('nor to their other world', t.upload('assets', :'va' || '/new-6', 'gm') like '%row-level security%');
select t.check('nor the co-GM, whose files count as the owner''s', t.upload('assets', :'w1' || '/new-7', 'cogm') like '%row-level security%');
select t.check('nor a pack picture of the GM''s own', t.upload('map-packs', t.who('gm') || '/a2000000-0000-4000-8000-000000000001/1-1-full.webp', 'gm') like '%row-level security%');
select t.check('gm2, whose world it isn''t, still can', t.upload('assets', :'w3' || '/new-8', 'gm2') is null);
select t.check('a player''s portrait still goes in', t.upload('assets', :'w1' || '/portrait-' || t.who('alice') || '-' || gen_random_uuid(), 'alice') is null);
select t.check('a file already there can still be replaced', t.fails(format($q$update storage.objects set metadata = '{"size": 2048}' where bucket_id = 'assets' and name = %L$q$, :'w1' || '/a-map'), t.who('gm')) is null
  and t.ask(format($q$(select count(*) from storage.objects where bucket_id = 'assets' and name = %L)$q$, :'w1' || '/a-map'), t.who('gm'))::text = '1');
select t.check('...and deleted', t.fails(format($q$delete from storage.objects where bucket_id = 'assets' and name = %L$q$, :'w1' || '/a-map'), t.who('gm')) is null);

-- An upload that replaces a file that is there (the app uploads with upsert): Postgres checks the
-- insert rule on it too, so a full account can't replace a file that way either. Written down here so
-- a change in that is noticed.
select t.is('an upsert over a file that is there is held back too when full',
  t.fails(format($q$insert into storage.objects (bucket_id, name, metadata) values ('assets', %L, '{"size": 1}') on conflict (bucket_id, name) do update set metadata = excluded.metadata$q$, :'w1' || '/a-big-map'), t.who('gm')) like '%row-level security%', true);

-- ============ room again ============
delete from storage.objects where bucket_id = 'assets' and name = :'w1' || '/a-big-map';
select t.check('deleting a file makes room again', t.upload('assets', :'w1' || '/new-9', 'gm') is null);

-- ============ packs count ============
select t.file('map-packs', t.who('alice') || '/a2000000-0000-4000-8000-000000000002/1-1-full.webp', 299.9);
select t.check('a player''s own pack pictures go in while there''s room', t.upload('map-packs', t.who('alice') || '/a2000000-0000-4000-8000-000000000003/1-1-full.webp', 'alice') is null);
select t.file('map-packs', t.who('alice') || '/a2000000-0000-4000-8000-000000000004/1-1-full.webp', 1);
select t.is('my_storage: pack pictures count', t.mb(t.ask('public.my_storage()', t.who('alice')), 'used')::text, '300.9');
select t.check('and once full, no more', t.upload('map-packs', t.who('alice') || '/a2000000-0000-4000-8000-000000000005/1-1-full.webp', 'alice') like '%row-level security%');
select t.check('another account is untouched', t.upload('map-packs', t.who('bob') || '/a2000000-0000-4000-8000-000000000006/1-1-full.webp', 'bob') is null);

-- ============ a limit of one's own ============
select t.file('assets', :'w1' || '/a-big-map', 200);
select t.check('(the GM is full again)', t.upload('assets', :'w1' || '/new-10', 'gm') like '%row-level security%');
insert into public.storage_limits (user_id, bytes) values (t.who('gm'), 600::bigint * 1024 * 1024);
select t.is('my_storage: a limit of their own', t.mb(t.ask('public.my_storage()', t.who('gm')), 'limit')::text, '600.0');
select t.check('a bigger limit makes room', t.upload('assets', :'w1' || '/new-11', 'gm') is null);
update public.storage_limits set bytes = null where user_id = t.who('gm');
select t.is('my_storage: no limit', t.ask('public.my_storage()', t.who('gm'))->'limit', 'null'::jsonb);
select t.check('no limit, no holding back', t.upload('assets', :'va' || '/new-12', 'gm') is null);
select t.check('the co-GM too', t.upload('assets', :'w1' || '/new-13', 'cogm') is null);
update public.storage_limits set bytes = 0 where user_id = t.who('gm');
select t.check('a limit of nothing holds back everything', t.upload('assets', :'w1' || '/new-14', 'gm') like '%row-level security%');
delete from public.storage_limits where user_id = t.who('gm');

-- ============ who sees the numbers ============
select t.is('world_storage: a co-GM sees the owner''s numbers, and that they aren''t theirs', t.ask(format('public.world_storage(%L)', :'w1'), t.who('cogm'))->'mine', 'false'::jsonb);
select t.is('world_storage: the owner sees them as theirs', t.ask(format('public.world_storage(%L)', :'w1'), t.who('gm'))->'mine', 'true'::jsonb);
select t.is('world_storage: the same numbers as my_storage', t.ask(format('public.world_storage(%L)', :'w1'), t.who('cogm'))->'used', t.ask('public.my_storage()', t.who('gm'))->'used');
select t.check('world_storage: a player gets nothing', coalesce(t.ask(format('public.world_storage(%L)', :'w1'), t.who('alice')), 'null') = 'null');
select t.check('world_storage: nor a stranger', coalesce(t.ask(format('public.world_storage(%L)', :'w1'), t.who('stranger')), 'null') = 'null');
select t.check('world_storage: nor someone signed out', t.ask(format('public.world_storage(%L)', :'w1'), null) ? 'error');
select t.check('my_storage: nor someone signed out', t.ask('public.my_storage()', null) ? 'error');
select t.is('world_has_room tells someone else nothing', t.ask(format('public.world_has_room(%L)', :'w1'), t.who('stranger')), 'true'::jsonb);
select t.check('nobody reads the limits table', t.ask('(select count(*) from public.storage_limits)', t.who('gm')) ? 'error');
select t.check('nor writes it', t.fails(format($q$insert into public.storage_limits (user_id, bytes) values (%L, null)$q$, t.who('gm')), t.who('gm')) like '%permission denied%');
select t.check('nor asks for someone else''s use', t.ask(format('public.storage_used(%L)', t.who('gm')), t.who('alice')) ? 'error');
select t.check('nor their limit', t.ask(format('public.storage_limit(%L)', t.who('gm')), t.who('alice')) ? 'error');
select t.check('nor whether they have room', t.ask(format('public.storage_has_room(%L)', t.who('gm')), t.who('alice')) ? 'error');

\o
\pset footer off
\echo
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
