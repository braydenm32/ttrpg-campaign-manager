-- Tests 20261216000000_campaign_pages.sql on a scratch database: nothing players receive changes in
-- a world whose characters play in any campaign (as every world's did before), and once pages and
-- characters belong to campaigns, a player gets a campaign's pages, sessions and the campaign itself
-- only when one of their characters plays in it.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas12 -f supabase/tests/campaign_pages.sql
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

\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261216000000_campaign_pages.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261216000000_campaign_pages.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;

-- ============ 0. Nothing changes until pages and characters belong to campaigns ============
create table t.diffs as
select s.label, d.path, d.before, d.after
from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');
select t.check('nothing players receive changes (' || l.label || ')',
  not exists (select 1 from t.diffs d where d.label = l.label),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 200) || ' -> ' || left(coalesce(d.after::text, 'none'), 200), E'\n')
    from t.diffs d where d.label = l.label), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running the migration again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label))
from t.snap a where a.phase = 'after';
select t.check('the functions keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('nobody but the database owner may call withheld_campaigns',
  not has_function_privilege('authenticated', 'public.withheld_campaigns(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.withheld_campaigns(uuid, uuid)', 'execute'));

-- ============ The test: a second table in Test Realm ============
-- Camp1 "Main" (Wren plays in it, Alice's), camp3 "Second Table" (Silas, Bob's); camp2 stays the GM's
-- hidden one. Cara's Mira isn't approved yet, so Cara plays nowhere. The inn and the duke belong to Main,
-- a harbour and a session to the Second Table, a GM-only Second Table page is shown to Alice by name, and
-- a page names a campaign that is gone.
insert into public.records (world_id, table_name, id, data) values
  ('10000000-0000-4000-8000-000000000001', 'campaigns', 'camp3', '{"id": "camp3", "worldId": "10000000-0000-4000-8000-000000000001", "name": "Second Table", "description": "Across the bay", "createdAt": 1700000000000}'),
  ('10000000-0000-4000-8000-000000000001', 'entities', 'ent-harbour', '{"id": "ent-harbour", "worldId": "10000000-0000-4000-8000-000000000001", "type": "location", "name": "Gull Harbour", "visibility": "players", "campaignId": "camp3", "summary": "Second table only", "body": "", "gmNotes": "", "tags": [], "fields": [], "createdAt": 1700000000000, "updatedAt": 1700000000000}'),
  ('10000000-0000-4000-8000-000000000001', 'entities', 'ent-letter', '{"id": "ent-letter", "worldId": "10000000-0000-4000-8000-000000000001", "type": "item", "name": "Sealed Letter", "visibility": "gm", "revealedTo": ["00000000-0000-4000-8000-0000000000b1"], "campaignId": "camp3", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [], "createdAt": 1700000000000, "updatedAt": 1700000000000}'),
  ('10000000-0000-4000-8000-000000000001', 'entities', 'ent-old', '{"id": "ent-old", "worldId": "10000000-0000-4000-8000-000000000001", "type": "lore", "name": "Old Rumour", "visibility": "players", "campaignId": "camp-gone", "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [], "createdAt": 1700000000000, "updatedAt": 1700000000000}'),
  ('10000000-0000-4000-8000-000000000001', 'sessions', 's4', '{"id": "s4", "worldId": "10000000-0000-4000-8000-000000000001", "campaignId": "camp3", "number": 1, "title": "Landfall", "date": "2026-02-01", "visibility": "players", "recap": "harbour recap", "notes": "", "createdAt": 1700000000000}');
update public.records set data = data || '{"campaignId": "camp1"}' where world_id = '10000000-0000-4000-8000-000000000001' and id in ('ent-inn', 'ent-wren');
update public.records set data = data || '{"campaignId": "camp3"}' where world_id = '10000000-0000-4000-8000-000000000001' and id = 'ent-silas';
update public.records set data = data || '{"campaignId": "camp3"}' where world_id = '10000000-0000-4000-8000-000000000001' and id = 'ent-mira';

create function t.got(who uuid) returns jsonb language sql as $$
  select jsonb_build_object(
    'pages', to_jsonb(array(select x from unnest(t.ids(v, 'entities')) x where x in ('ent-inn', 'ent-harbour', 'ent-letter', 'ent-old', 'ent-wren', 'ent-silas', 'ent-mira') order by x)),
    'campaigns', to_jsonb(array(select x from unnest(t.ids(v, 'campaigns')) x order by x)),
    'sessions', to_jsonb(array(select x from unnest(t.ids(v, 'sessions')) x order by x)))
  from (select public.player_view('10000000-0000-4000-8000-000000000001'::uuid, who) as v) q
$$;
create function t.got_after(change text, who uuid) returns jsonb language sql as $$
  select t.after_change(change, format('t.got(%L)', who))
$$;

-- ============ 1. Each player gets their own campaign, and the shared world ============
select t.is('Alice (Wren plays in Main): Main''s pages and session, the letter shown to her, the gone campaign''s page, every character',
  t.got('00000000-0000-4000-8000-0000000000b1'),
  '{"pages": ["ent-inn", "ent-letter", "ent-mira", "ent-old", "ent-silas", "ent-wren"], "campaigns": ["camp1"], "sessions": ["s1"]}');
select t.is('Bob (Silas plays in the Second Table): its pages and session, not Main''s',
  t.got('00000000-0000-4000-8000-0000000000b2'),
  '{"pages": ["ent-harbour", "ent-mira", "ent-old", "ent-silas", "ent-wren"], "campaigns": ["camp3"], "sessions": ["s4"]}');
select t.is('Cara (no character approved yet): no campaign''s pages and no session, but every character to claim and the campaigns she could join',
  t.got('00000000-0000-4000-8000-0000000000b3'),
  '{"pages": ["ent-mira", "ent-old", "ent-silas", "ent-wren"], "campaigns": ["camp1", "camp3"], "sessions": []}');
select t.is('...those campaigns bare: their name and pitch, never their story so far, dates or the hidden one',
  (select jsonb_agg(c order by c->>'id') from jsonb_array_elements(public.player_view('10000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-0000000000b3')->'campaigns') c),
  '[{"id": "camp1", "worldId": "10000000-0000-4000-8000-000000000001", "name": "Main", "description": "The duke story", "system": "D&D 5e", "status": "active", "createdAt": 1700000000000},
    {"id": "camp3", "worldId": "10000000-0000-4000-8000-000000000001", "name": "Second Table", "description": "Across the bay", "system": null, "status": null, "createdAt": 1700000000000}]');
select t.is('a public wiki link (no viewer) gets every campaign, as before',
  t.got(null),
  '{"pages": ["ent-harbour", "ent-inn", "ent-mira", "ent-old", "ent-silas", "ent-wren"], "campaigns": ["camp1", "camp3"], "sessions": ["s1", "s4"]}');
select t.is('a co-GM gets every campaign',
  t.got('00000000-0000-4000-8000-0000000000a2'),
  '{"pages": ["ent-harbour", "ent-inn", "ent-mira", "ent-old", "ent-silas", "ent-wren"], "campaigns": ["camp1", "camp3"], "sessions": ["s1", "s4"]}');
select t.check('nothing of the Second Table reaches Alice by its words (harbour, its recap, its campaign)',
  not exists (select 1 from t.strings(public.player_view('10000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-0000000000b1')) s
    where strpos(s, 'Gull Harbour') > 0 or strpos(s, 'harbour recap') > 0 or strpos(s, 'Second table only') > 0 or strpos(s, 'Across the bay') > 0));
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', false);
set role authenticated;
select t.check('member_world (as the app asks) gives Bob the same',
  (select t.ids(public.member_world('10000000-0000-4000-8000-000000000001'::uuid), 'entities')) @> array['ent-harbour'] and not ((select t.ids(public.member_world('10000000-0000-4000-8000-000000000001'::uuid), 'entities')) @> array['ent-inn']));
reset role;

-- ============ 2. Characters that play in any campaign, and campaigns that come and go ============
select t.is('a character in no campaign plays in all of them',
  t.got_after($c$update public.records set data = data - 'campaignId' where world_id = '10000000-0000-4000-8000-000000000001' and id = 'ent-silas'$c$, '00000000-0000-4000-8000-0000000000b2'),
  '{"pages": ["ent-harbour", "ent-inn", "ent-mira", "ent-old", "ent-silas", "ent-wren"], "campaigns": ["camp1", "camp3"], "sessions": ["s1", "s4"]}');
select t.is('...so does one whose campaign is gone',
  t.got_after($c$update public.records set data = null, deleted = true where world_id = '10000000-0000-4000-8000-000000000001' and id = 'camp3'$c$, '00000000-0000-4000-8000-0000000000b2')->'pages',
  '["ent-harbour", "ent-inn", "ent-mira", "ent-old", "ent-silas", "ent-wren"]');
select t.is('two characters in two campaigns: both campaigns',
  t.got_after($c$insert into public.character_claims (world_id, entity_id, user_id, approved) values ('10000000-0000-4000-8000-000000000001', 'ent-kael', '00000000-0000-4000-8000-0000000000b2', true);
    update public.records set data = data || '{"campaignId": "camp1"}' where world_id = '10000000-0000-4000-8000-000000000001' and id = 'ent-kael'$c$, '00000000-0000-4000-8000-0000000000b2')->'campaigns',
  '["camp1", "camp3"]');
select t.is('Cara once Mira is approved: the Second Table',
  t.got_after($c$update public.character_claims set approved = true where world_id = '10000000-0000-4000-8000-000000000001' and entity_id = 'ent-mira'$c$, '00000000-0000-4000-8000-0000000000b3'),
  '{"pages": ["ent-harbour", "ent-mira", "ent-old", "ent-silas", "ent-wren"], "campaigns": ["camp3"], "sessions": ["s4"]}');
select t.is('a world with one campaign holds nothing back',
  t.got_after($c$update public.records set data = null, deleted = true where world_id = '10000000-0000-4000-8000-000000000001' and id in ('camp2', 'camp3')$c$, '00000000-0000-4000-8000-0000000000b3')->'pages',
  '["ent-harbour", "ent-inn", "ent-mira", "ent-old", "ent-silas", "ent-wren"]');
select t.is('one campaign players can see and one the GM keeps hidden: nothing held back, as before',
  t.got_after($c$update public.records set data = null, deleted = true where world_id = '10000000-0000-4000-8000-000000000001' and id = 'camp3'$c$, '00000000-0000-4000-8000-0000000000b3'),
  '{"pages": ["ent-harbour", "ent-inn", "ent-mira", "ent-old", "ent-silas", "ent-wren"], "campaigns": ["camp1"], "sessions": ["s1"]}');
select t.is('a revealed page of the GM''s hidden campaign reaches only a player with a character in it, even with one campaign players can see',
  t.after_change($c$update public.records set data = null, deleted = true where world_id = '10000000-0000-4000-8000-000000000001' and id = 'camp3';
    update public.records set data = data || '{"campaignId": "camp2"}' where world_id = '10000000-0000-4000-8000-000000000001' and id in ('ent-old', 'ent-silas')$c$,
    $e$jsonb_build_object('alice', t.got('00000000-0000-4000-8000-0000000000b1')->'pages' ? 'ent-old', 'bob', t.got('00000000-0000-4000-8000-0000000000b2')->'pages' ? 'ent-old',
      'cara', t.got('00000000-0000-4000-8000-0000000000b3')->'pages' ? 'ent-old', 'stranger', t.got(null)->'pages' ? 'ent-old')$e$),
  '{"alice": false, "bob": true, "cara": false, "stranger": true}');
select t.is('...and a character that plays in any campaign doesn''t open the hidden one',
  t.after_change($c$update public.records set data = data || '{"campaignId": "camp2"}' where world_id = '10000000-0000-4000-8000-000000000001' and id = 'ent-old';
    update public.records set data = data - 'campaignId' where world_id = '10000000-0000-4000-8000-000000000001' and id = 'ent-silas'$c$,
    $e$to_jsonb(t.got('00000000-0000-4000-8000-0000000000b2')->'pages' ? 'ent-old')$e$),
  'false');
insert into public.player_notes (world_id, entity_id, scope, body, updated_by) values
  ('10000000-0000-4000-8000-000000000001', 'ent-harbour', 'group', 'Second table group note', '00000000-0000-4000-8000-0000000000b2'),
  ('10000000-0000-4000-8000-000000000001', 's4', 'group', 'Landfall group note', '00000000-0000-4000-8000-0000000000b2'),
  ('10000000-0000-4000-8000-000000000001', 'ent-inn', 'group', 'Main group note', '00000000-0000-4000-8000-0000000000b1');
create function t.notes_of(who uuid) returns jsonb language plpgsql as $f$
declare v jsonb;
begin
  perform set_config('request.jwt.claim.sub', who::text, true);
  set local role authenticated;
  v := (select coalesce(jsonb_agg(n->>'body' order by n->>'body'), '[]'::jsonb) from jsonb_array_elements(public.member_world('10000000-0000-4000-8000-000000000001')->'notes') n);
  reset role;
  return v;
end $f$;
select t.is('member_world: Alice gets her own campaign''s group notes, not the second table''s (page or session)',
  t.notes_of('00000000-0000-4000-8000-0000000000b1'), '["Main group note"]');
select t.is('member_world: Bob gets the second table''s, not Main''s',
  t.notes_of('00000000-0000-4000-8000-0000000000b2'), '["Landfall group note", "Second table group note"]');
select t.check('the GM''s hidden campaign still reaches nobody',
  not exists (select 1 from (values ('00000000-0000-4000-8000-0000000000b1'::uuid), ('00000000-0000-4000-8000-0000000000b2'), ('00000000-0000-4000-8000-0000000000b3'), (null)) v(who)
    where t.got(who)->'campaigns' ? 'camp2' or t.got(who)->'sessions' ? 's3'));
select t.check('someone who isn''t a player of this world is held back from nothing here (member_world turns them away first)',
  t.got('00000000-0000-4000-8000-0000000000b4')->'pages' = '["ent-harbour", "ent-inn", "ent-mira", "ent-old", "ent-silas", "ent-wren"]'::jsonb);

\o
\pset footer off
\echo
\echo 'What changed in what each viewer receives:'
select label as "view", count(*) as "places" from t.diffs group by 1 order by 1;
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
