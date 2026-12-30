-- Tests 20261230100000_block_players.sql on a scratch database: a player the world's owner removes and
-- blocks can't get back in with the old invite link, a new one or a co-GM link, and is told nothing but
-- what a dead link says; Unblock lets them in again; only the owner blocks, sees the list and unblocks;
-- everyone else joins as before; and nothing players receive changes.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas15 -f supabase/tests/block_players.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

-- Everything that was live before this migration.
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
\ir ../migrations/20261230000000_reports.sql

\ir lib.sql
\ir seed.sql

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261230100000_block_players.sql
-- Safe to run twice.
\ir ../migrations/20261230100000_block_players.sql
\set phase after
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create function t.is(name text, actual text, expected text) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual, 'null') || ', wanted ' || coalesce(expected, 'null'))
$$;

-- ============ What players receive: nothing changes ============
create table t.diffs as
select s.label, d.path, d.before, d.after
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing players receive changes', not exists (select 1 from t.diffs), coalesce((select string_agg(distinct label, ', ') from t.diffs), ''));
select t.check('the functions players are served by keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('the only new table is the list of who is blocked', (select array_agg(k order by k) from jsonb_object_keys(t.v('after', 'table rights')) k
  where not t.v('before', 'table rights') ? k) = array['world_blocks']);

\set w1 '10000000-0000-4000-8000-000000000001'
\set va '20000000-0000-4000-8000-000000000002'
create function t.join(token text, name text, who text) returns jsonb language sql as $$
  select t.ask(format('public.join_world(%L, %L)', token, name), t.who(who))
$$;
create function t.block(wid text, uid uuid, who text) returns text language sql as $$
  select t.run(format('select public.block_player(%L, %L)', wid, uid), t.who(who))
$$;
create function t.inside(wid text, who text) returns boolean language sql as $$
  select exists (select 1 from public.world_members m where m.world_id = wid::uuid and m.user_id = t.who(who))
$$;

-- ============ how it was: removed only, the old link lets them back in ============
select t.check('the owner removes Bob', t.run(format('delete from public.world_members where world_id = %L and user_id = %L', :'w1', t.who('bob')), t.who('gm')) is null and not t.inside(:'w1', 'bob'));
select t.is('and the old link lets him straight back in', t.join('w1-invite-token-0123456789abcdef', 'Bob', 'bob')#>>'{}', :'w1');
insert into public.character_claims (world_id, entity_id, user_id, approved) values (:'w1', 'ent-kael', t.who('bob'), true) on conflict do nothing;

-- ============ removed and blocked ============
select t.check('a player can''t block anyone', t.block(:'w1', t.who('bob'), 'alice') like '%Only the world%owner%');
select t.check('nor a co-GM', t.block(:'w1', t.who('bob'), 'cogm') like '%Only the world%owner%');
select t.check('nor another world''s GM', t.block(:'w1', t.who('bob'), 'gm2') like '%Only the world%owner%');
select t.check('nor anyone signed out', t.ask(format('public.block_player(%L, %L)', :'w1', t.who('bob')), null)->>'error' like '42501%');
select t.check('Bob is still in', t.inside(:'w1', 'bob'));
select t.check('the owner can''t block themselves', t.block(:'w1', t.who('gm'), 'gm') like '%block yourself%');
select t.check('nor someone who isn''t in the world', t.block(:'w1', t.who('stranger'), 'gm') like '%in this world any more%');
select t.is('the owner removes and blocks Bob', t.block(:'w1', t.who('bob'), 'gm'), null);
select t.check('he is out', not t.inside(:'w1', 'bob'));
select t.check('his characters are free', not exists (select 1 from public.character_claims where world_id = :'w1' and user_id = t.who('bob')));
select t.is('he gets nothing of the world', t.ask(format('public.member_world(%L)', :'w1'), t.who('bob')), null);
select t.is('his old invite link doesn''t let him back in', t.join('w1-invite-token-0123456789abcdef', 'Bob', 'bob'), null);
select t.is('nor under another name', t.join('w1-invite-token-0123456789abcdef', 'Robert', 'bob'), null);
select t.is('and the join screen names no world for him', t.ask($q$public.invite_preview('w1-invite-token-0123456789abcdef')$q$, t.who('bob')), null);
select t.is('a co-GM link doesn''t either', t.join('w1-cogm-token-0123456789abcdef', 'Bob', 'bob'), null);
select t.check('and isn''t used up by the try', exists (select 1 from public.gm_invites where token = 'w1-cogm-token-0123456789abcdef'));
update public.cloud_worlds set invite_token = 'w1-new-invite-token-0123456789ab' where id = :'w1';
select t.is('nor a new invite link', t.join('w1-new-invite-token-0123456789ab', 'Bob', 'bob'), null);
select t.check('still out', not t.inside(:'w1', 'bob'));
select t.check('nor straight into the table', t.fails(format($q$insert into public.world_members (world_id, user_id, role) values (%L, %L, 'player')$q$, :'w1', t.who('bob')), t.who('bob')) like '%row-level security%');
select t.is('pressing it twice is no error', t.block(:'w1', t.who('bob'), 'gm'), null);
select t.is('and he is on the list once', (select count(*)::text from public.world_blocks where user_id = t.who('bob')), '1');

-- ============ everyone else, and other worlds, as before ============
select t.is('someone else joins with the link', t.join('w1-new-invite-token-0123456789ab', 'Erin', 'erin')#>>'{}', :'w1');
select t.is('someone already in opens it again', t.join('w1-new-invite-token-0123456789ab', 'Alice', 'alice')#>>'{}', :'w1');
select t.is('the owner opens their own link', t.join('w1-new-invite-token-0123456789ab', 'GM', 'gm')#>>'{}', :'w1');
select t.is('Bob joins another world of the same GM', t.join('va-invite-token-0123456789abcdef', 'Bob', 'bob')#>>'{}', :'va');
select t.check('a co-GM can be blocked too', t.block(:'w1', t.who('cogm'), 'gm') is null and not t.inside(:'w1', 'cogm'));
select t.is('and the co-GM link is shut to her', t.join('w1-cogm-token-0123456789abcdef', 'Dana', 'cogm'), null);
select t.is('but works for someone else', t.join('w1-cogm-token-0123456789abcdef', 'Finn', 'finn')#>>'{}', :'w1');

-- ============ the list ============
create function t.sees(who text) returns text language sql as $$
  select t.ask('(select string_agg(b.display_name, '','' order by b.display_name) from public.world_blocks b)', t.who(who))#>>'{}'
$$;
select t.is('the owner sees who is blocked, by the name they had', t.sees('gm'), 'Bob,Dana');
select t.is('Bob doesn''t see that he is', t.sees('bob'), null);
select t.is('nor does another player', t.sees('alice'), null);
select t.is('nor a co-GM', t.sees('finn'), null);
select t.is('nor another GM', t.sees('gm2'), null);
select t.check('nor anyone signed out', t.ask('(select count(*) from public.world_blocks)', null)->>'error' like '42501%');
select t.check('nobody adds to it but by blocking', t.fails(format('insert into public.world_blocks (world_id, user_id) values (%L, %L)', :'w1', t.who('alice')), t.who('gm')) like '42501%');
select t.check('nor changes it', t.fails('update public.world_blocks set display_name = ''x''', t.who('gm')) like '42501%');
select t.check('no word of it reaches a player', not (t.ask(format('public.member_world(%L)', :'w1'), t.who('alice'))::text ~* 'block' ));

-- ============ Unblock ============
select t.run(format('delete from public.world_blocks where user_id = %L', t.who('bob')), t.who('bob'));
select t.is('Bob can''t unblock himself', (select count(*)::text from public.world_blocks where user_id = t.who('bob')), '1');
select t.check('the owner unblocks him', t.run(format('delete from public.world_blocks where world_id = %L and user_id = %L', :'w1', t.who('bob')), t.who('gm')) is null);
select t.is('he is off the list', (select count(*)::text from public.world_blocks where user_id = t.who('bob')), '0');
select t.is('and the link works for him again', t.join('w1-new-invite-token-0123456789ab', 'Bob', 'bob')#>>'{}', :'w1');

-- ============ the function itself, and what goes with a world or an account ============
select t.check('it runs as its owner with a fixed search_path', (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = 'public.block_player(uuid, uuid)'::regprocedure));
select t.check('not for the signed out', not has_function_privilege('anon', 'public.block_player(uuid, uuid)', 'execute'));
delete from auth.users where id = t.who('cogm');
select t.check('an account deleted takes its line along', not exists (select 1 from public.world_blocks));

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
