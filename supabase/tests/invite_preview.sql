-- Tests 20261220000000_invite_preview.sql on a scratch database: an invite link that works names its
-- world and who sent it, to someone signed in, and nothing else; a wrong, turned off, replaced or
-- used-up link, a short one and a signed-out caller all get the same empty answer; and nothing players
-- receive changes.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas13 -f supabase/tests/invite_preview.sql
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
\ir ../migrations/20261215000000_storage_limits.sql
\ir ../migrations/20261216000000_campaign_pages.sql

\ir lib.sql
\ir seed.sql

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261220000000_invite_preview.sql
-- Safe to run twice.
\ir ../migrations/20261220000000_invite_preview.sql
\set phase after
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
-- What the join screen gets for a token, asked as someone (null: signed out).
create function t.preview(token text, who uuid) returns jsonb language sql as $$
  select t.ask(format('public.invite_preview(%L)', token), who)
$$;

-- ============ What players receive: nothing changes ============
create table t.diffs as
select s.label, d.path, d.before, d.after
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing players receive changes', not exists (select 1 from t.diffs), coalesce((select string_agg(distinct label, ', ') from t.diffs), ''));
select t.check('the functions players are served by are untouched', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('no table changes', t.v('before', 'table rights') is not distinct from t.v('after', 'table rights'));

-- ============ a link that works ============
-- Test Realm is the GM's (a1), who has no name at its table: the world alone, never the account's name.
update auth.users set raw_user_meta_data = '{"full_name": "Brayden Marsh"}' where id = t.who('gm');
select t.is('a player link names its world',
  t.preview('w1-invite-token-0123456789abcdef', t.who('stranger')), '{"world": "Test Realm", "from": null}');
select t.is('so does a co-GM link',
  t.preview('w1-cogm-token-0123456789abcdef', t.who('stranger')), '{"world": "Test Realm", "from": null}');
select t.is('the same for someone already in the world',
  t.preview('w1-invite-token-0123456789abcdef', t.who('alice')), '{"world": "Test Realm", "from": null}');
select t.check('and that is all it says', (select array_agg(k order by k) from jsonb_object_keys(t.preview('va-invite-token-0123456789abcdef', t.who('stranger'))) k) = array['from', 'world']);
select t.check('never the name on the account', not (t.preview('w1-invite-token-0123456789abcdef', t.who('stranger'))::text ilike '%Brayden%'));
-- The name the owner goes by at the table, when they have one there.
insert into public.world_members (world_id, user_id, role, display_name) values ('20000000-0000-4000-8000-000000000002', t.who('gm'), 'gm', 'Bray');
select t.is('the name they go by at that table',
  t.preview('va-invite-token-0123456789abcdef', t.who('stranger')), '{"world": "Vael Ardith", "from": "Bray"}');
select t.is('and only at that table', t.preview('w1-invite-token-0123456789abcdef', t.who('stranger')), '{"world": "Test Realm", "from": null}');
-- A table name no table could use: no name at all.
update public.world_members set display_name = 'https://example.com/join/x' where world_id = '20000000-0000-4000-8000-000000000002' and user_id = t.who('gm');
select t.is('a name that is a link: none', t.preview('va-invite-token-0123456789abcdef', t.who('stranger')), '{"world": "Vael Ardith", "from": null}');
delete from public.world_members where world_id = '20000000-0000-4000-8000-000000000002' and user_id = t.who('gm');
select t.check('never the email', not (t.preview('w1-invite-token-0123456789abcdef', t.who('stranger'))::text ilike '%example.com%'));

-- ============ the same empty answer whatever went wrong ============
select t.is('a token that never was', t.preview('no-such-token-0123456789abcdef', t.who('stranger')), null);
select t.is('a short token', t.preview('w1-invite', t.who('stranger')), null);
select t.is('no token', t.ask('public.invite_preview(null)', t.who('stranger')), null);
select t.is('a share (wiki) link is no invite', t.preview('w1-share-token-0123456789abcdef', t.who('stranger')), null);
select t.check('signed out: not allowed at all', t.preview('w1-invite-token-0123456789abcdef', null)->>'error' like '42501%');
-- Turned off, replaced, used up.
update public.cloud_worlds set invite_token = null where id = '10000000-0000-4000-8000-000000000001';
select t.is('a link turned off', t.preview('w1-invite-token-0123456789abcdef', t.who('stranger')), null);
update public.cloud_worlds set invite_token = 'w1-new-invite-token-0123456789ab' where id = '10000000-0000-4000-8000-000000000001';
select t.is('a link replaced', t.preview('w1-invite-token-0123456789abcdef', t.who('stranger')), null);
select t.check('its new one works', t.preview('w1-new-invite-token-0123456789ab', t.who('stranger'))->>'world' = 'Test Realm');
select t.check('a co-GM link joins', t.run($q$select public.join_world('w1-cogm-token-0123456789abcdef', 'Dave')$q$, t.who('dave')) is null);
select t.is('and is used up', t.preview('w1-cogm-token-0123456789abcdef', t.who('stranger')), null);

-- ============ the function itself ============
select t.check('it runs as its owner with a fixed search_path', (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = 'public.invite_preview(text)'::regprocedure));
select t.check('signed-in people may call it, as join_world', has_function_privilege('authenticated', 'public.invite_preview(text)', 'execute'));
select t.check('not the signed out', not has_function_privilege('anon', 'public.invite_preview(text)', 'execute'));
select t.check('it only reads (stable)', (select p.provolatile = 's' from pg_proc p where p.oid = 'public.invite_preview(text)'::regprocedure));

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
