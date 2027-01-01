-- Tests 20261230000000_reports.sql on a scratch database: someone signed in can send a report about a
-- world, a page, a player, an Archivist answer or a fault; nobody can read, change or empty them
-- through the app (not the sender, not the GM, not a stranger), the owner of the project can; at most
-- 10 in 24 hours for each account; a wiki link is never kept; and nothing players receive changes.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas21 -f supabase/tests/reports.sql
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

\ir lib.sql
\ir seed.sql

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261230000000_reports.sql
-- Safe to run twice.
\ir ../migrations/20261230000000_reports.sql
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
select t.check('the only new table is the reports table', (select array_agg(k order by k) from jsonb_object_keys(t.v('after', 'table rights')) k
  where not t.v('before', 'table rights') ? k) = array['reports']);
select t.check('no other table''s rights change', not exists (select 1 from jsonb_each(t.v('before', 'table rights')) b
  where t.v('after', 'table rights')->b.key is distinct from b.value));

\set w1 '10000000-0000-4000-8000-000000000001'
create function t.send(report jsonb, who text) returns jsonb language sql as $$
  select t.ask(format('public.send_report(%L::jsonb)', report), t.who(who))
$$;
create function t.last() returns public.reports language sql as $$
  select r from public.reports r order by r.created_at desc, r.id limit 1
$$;

-- ============ a player's report about another player ============
select t.is('a player reports a player', t.send(jsonb_build_object('kind', 'player', 'reason', 'Hurtful or hateful', 'words', '  He wrote things in the group notes.  ',
  'world', :'w1', 'worldName', 'Not its name', 'about', t.who('bob'), 'aboutName', 'Someone', 'version', '0.1.0 (4ee1cdf)', 'device', 'iPhone, Safari', 'screen', 'Journal'), 'alice'), '{"ok": true}');
select t.is('kept: the words, trimmed', (t.last()).words, 'He wrote things in the group notes.');
select t.is('the world''s name as the server knows it', (t.last()).world_name, 'Test Realm');
select t.is('the person''s name as the server knows it', (t.last()).about_name, 'Bob');
select t.check('who sent it, who it is about, and that they were there', (t.last()).user_id = t.who('alice') and (t.last()).about_user = t.who('bob') and (t.last()).was_there and (t.last()).world_id = :'w1');
select t.is('the rest', concat_ws(' | ', (t.last()).kind, (t.last()).reason, (t.last()).app_version, (t.last()).device, (t.last()).screen), 'player | Hurtful or hateful | 0.1.0 (4ee1cdf) | iPhone, Safari | Journal');
select t.check('and it waits for the owner', (t.last()).done_at is null);

-- ============ a reader's report, by the wiki link ============
select pg_sleep(0.01);
select t.is('a reader reports a page of a public wiki', t.send(jsonb_build_object('kind', 'page', 'reason', 'Copied work', 'words', 'This is my picture.',
  'token', 'w1-share-token-0123456789abcdef', 'page', 'ent-inn', 'pageName', 'Brindle Inn'), 'stranger'), '{"ok": true}');
select t.check('the link finds its world', (t.last()).world_id = :'w1' and (t.last()).was_there and (t.last()).page_id = 'ent-inn');
select t.check('and is never kept', not exists (select 1 from public.reports r where row_to_json(r)::text like '%share-token%'));

-- ============ someone who isn't there (removed since, or making it up) ============
select pg_sleep(0.01);
select t.is('someone outside the world gets the very same answer', t.send(jsonb_build_object('kind', 'world', 'words', 'I was thrown out.', 'world', :'w1'), 'stranger'), '{"ok": true}');
select t.check('and it says they weren''t in it', not (t.last()).was_there and (t.last()).world_id = :'w1');
select pg_sleep(0.01);
select t.is('a world that doesn''t exist: the same answer', t.send('{"kind": "world", "words": "Hm.", "world": "99999999-0000-4000-8000-000000000009", "worldName": "Nowhere"}', 'stranger'), '{"ok": true}');
select t.check('with the name they gave', (t.last()).world_id is null and (t.last()).world_name = 'Nowhere');
select pg_sleep(0.01);
select t.is('someone who isn''t in the world can''t be pointed at by account', t.send(jsonb_build_object('kind', 'player', 'words', 'x', 'world', :'w1', 'about', t.who('quinn'), 'aboutName', 'Quinn'), 'alice'), '{"ok": true}');
select t.check('only the name typed is kept', (t.last()).about_user is null and (t.last()).about_name = 'Quinn');
select pg_sleep(0.01);
select t.is('the world''s owner can be reported', t.send(jsonb_build_object('kind', 'player', 'words', 'The GM.', 'world', :'w1', 'about', t.who('gm'), 'aboutName', 'the GM'), 'alice'), '{"ok": true}');
select t.check('by account', (t.last()).about_user = t.who('gm') and (t.last()).about_name = 'the GM');

-- ============ odd things sent ============
select pg_sleep(0.01);
select t.is('a fault, with nothing else', t.send('{"kind": "problem", "words": "It broke"}', 'alice'), '{"ok": true}');
select t.is('no words: not kept', t.send('{"kind": "problem", "words": " \n\t "}', 'alice'), '{"ok": false, "why": "empty"}');
select t.is('nothing at all: not kept', t.send('{}', 'alice'), '{"ok": false, "why": "empty"}');
select t.is('null: not kept', t.ask('public.send_report(null)', t.who('alice')), '{"ok": false, "why": "empty"}');
select pg_sleep(0.01);
select t.is('far too much of everything is cut, not refused', t.send(jsonb_build_object('kind', 'nonsense', 'words', repeat('w', 9000), 'quote', repeat('q', 9000), 'reason', repeat('r', 900),
  'worldName', repeat('n', 900), 'pageName', repeat('p', 900), 'aboutName', repeat('a', 900), 'screen', repeat('s', 900), 'version', repeat('v', 900), 'device', repeat('d', 900), 'page', repeat('i', 900), 'world', 'not-an-id', 'about', 'nor-this', 'token', 'short'), 'alice'), '{"ok": true}');
select t.check('to what the table holds', length((t.last()).words) = 4000 and length((t.last()).quote) = 1500 and (t.last()).kind = 'problem' and (t.last()).world_id is null);
select t.check('signed out: not allowed at all', t.ask($q$public.send_report('{"words": "x"}')$q$, null)->>'error' like '42501%');

-- ============ nobody reads them, whoever they are ============
select t.check(who || ' can''t read the reports', t.ask('(select count(*) from public.reports)', t.who(who))->>'error' like '42501%'),
  t.check(who || ' can''t write one straight into the table', t.fails($q$insert into public.reports (kind, words) values ('problem', 'x')$q$, t.who(who)) like '42501%'),
  t.check(who || ' can''t change one', t.fails($q$update public.reports set words = 'x'$q$, t.who(who)) like '42501%'),
  t.check(who || ' can''t delete one', t.fails('delete from public.reports', t.who(who)) like '42501%')
from (values ('alice'), ('bob'), ('gm'), ('cogm'), ('stranger')) x(who);
select t.check('nor anyone signed out', t.ask('(select count(*) from public.reports)', null)->>'error' like '42501%');
select t.check('row security is on, with no rule that lets anyone in', (select c.relrowsecurity from pg_class c where c.oid = 'public.reports'::regclass)
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'reports'));
select t.check('the owner of the project reads them', (select count(*) from public.reports) = 8, (select count(*)::text from public.reports));
select t.check('and marks one as dealt with', t.err($q$update public.reports set done_at = now(), done_note = 'Removed the page'$q$) is null);

-- ============ at most 10 in 24 hours, each ============
select t.send('{"kind": "problem", "words": "again"}', 'dave') from generate_series(1, 10);
select t.is('ten went in', (select count(*)::text from public.reports where user_id = t.who('dave')), '10');
select t.is('the eleventh doesn''t', t.send('{"kind": "problem", "words": "again"}', 'dave'), '{"ok": false, "why": "limit"}');
select t.is('and nothing is kept', (select count(*)::text from public.reports where user_id = t.who('dave')), '10');
select t.is('someone else still can', t.send('{"kind": "problem", "words": "mine"}', 'erin'), '{"ok": true}');
update public.reports set created_at = now() - interval '25 hours' where user_id = t.who('dave');
select t.is('a day later they can again', t.send('{"kind": "problem", "words": "again"}', 'dave'), '{"ok": true}');

-- ============ an account deleted ============
delete from auth.users where id = t.who('dave');
select t.check('its reports stay, with nobody''s account on them', (select count(*) from public.reports where user_id is null) = 11);

-- ============ the function itself ============
select t.check('it runs as its owner with a fixed search_path', (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = 'public.send_report(jsonb)'::regprocedure));
select t.check('signed-in people may call it, the signed out may not', has_function_privilege('authenticated', 'public.send_report(jsonb)', 'execute') and not has_function_privilege('anon', 'public.send_report(jsonb)', 'execute'));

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
