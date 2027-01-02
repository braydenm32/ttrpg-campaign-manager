-- Tests 20261214000000_players_archivist.sql on a scratch database: the owner's settings and spend are
-- theirs alone, only the edge function (service role) can book a question, a question is refused when
-- the switch is off, the asker isn't a player there, the month's cap would be passed or the player has
-- asked their share today, and nothing players receive changes.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas10 -f supabase/tests/players_archivist.sql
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

\ir lib.sql
\ir seed.sql

create function t.is(name text, actual text, expected text) returns void language sql as $$
  select t.check(name, actual is not distinct from expected,
    'got ' || coalesce(to_jsonb(actual)::text, 'null') || ', wanted ' || coalesce(to_jsonb(expected)::text, 'null'))
$$;
-- What players receive, before the migration, to compare after.
create table t.before as select u.name, public.player_view('10000000-0000-4000-8000-000000000001', t.who(u.name)) as v
  from (values ('alice'), ('bob'), ('cara'), ('stranger')) u(name);
create table t.fn_before as select p.oid::regprocedure::text as proname, md5(pg_get_functiondef(p.oid)) as fp from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prokind = 'f';

\ir ../migrations/20261214000000_players_archivist.sql
-- Safe to run twice.
\ir ../migrations/20261214000000_players_archivist.sql

\o /dev/null
-- Nothing players receive changes, and no function that was there before changes.
select t.check('player_view gives ' || b.name || ' exactly what it did',
  public.player_view('10000000-0000-4000-8000-000000000001', t.who(b.name)) = b.v) from t.before b;
select t.check('no function that was there before changed', not exists (
  select 1 from t.fn_before f join pg_proc p on p.prokind = 'f' and p.oid::regprocedure::text = f.proname
  where md5(pg_get_functiondef(p.oid)) <> f.fp), '');

-- The settings: the world's owner only.
select t.is('the owner switches it on for Test Realm',
  t.run($q$insert into public.archivist_settings (world_id, open) values ('10000000-0000-4000-8000-000000000001', true)$q$, t.who('gm')), null);
select t.check('a co-GM can''t change them',
  (select count(*) from public.archivist_settings where world_id = '10000000-0000-4000-8000-000000000001' and monthly_cap = 9) = 0
  and t.run($q$update public.archivist_settings set monthly_cap = 9$q$, t.who('cogm')) is null
  and (select monthly_cap from public.archivist_settings where world_id = '10000000-0000-4000-8000-000000000001') = 5);
select t.check('a co-GM can''t switch it on for a world they don''t own',
  t.run($q$insert into public.archivist_settings (world_id, open) values ('20000000-0000-4000-8000-000000000002', true)$q$, t.who('cogm')) like '42501%');
select t.check('a player can''t switch it on',
  t.run($q$insert into public.archivist_settings (world_id, open) values ('20000000-0000-4000-8000-000000000002', true)$q$, t.who('vera')) like '42501%');
select t.is('a player reads no settings', t.ask('select count(*) from public.archivist_settings', t.who('alice'))::text, '0');
select t.is('nor does a stranger', t.ask('select count(*) from public.archivist_settings', t.who('stranger'))::text, '0');
select t.check('signed out, nothing at all', t.ask('select count(*) from public.archivist_settings', null) ? 'error');
select t.check('the cap can''t be set past 500',
  t.run($q$update public.archivist_settings set monthly_cap = 501$q$, t.who('gm')) like '23514%');
select t.check('nor a Claude that isn''t offered',
  t.run($q$update public.archivist_settings set model = 'claude-mythos'$q$, t.who('gm')) like '23514%');
select t.is('the owner sets the cap and the daily share',
  t.run($q$update public.archivist_settings set monthly_cap = 0.10, daily_per_player = 3 where world_id = '10000000-0000-4000-8000-000000000001'$q$, t.who('gm')), null);

-- Booking a question: the edge function's own key only.
select t.check('a player can''t book a question themselves',
  t.ask($q$public.archivist_reserve('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000b1', 0)$q$, t.who('alice')) ? 'error');
select t.check('nor settle one',
  t.run($q$select public.archivist_settle(1, 0)$q$, t.who('gm')) like '42501%');
select t.check('nor write a spend row',
  t.run($q$insert into public.archivist_spend (world_id, user_id) values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000b1')$q$, t.who('gm')) like '42501%');

create function t.svc(expr text) returns jsonb language plpgsql as $$
declare
  answer jsonb;
  sql text := t.q(expr);
begin
  set local role service_role;
  execute sql into answer;
  reset role;
  return answer;
end $$;
create function t.book(world text, who text, estimate numeric) returns jsonb language sql as $$
  select t.svc(format('public.archivist_reserve(%L::uuid, %L::uuid, %s)', world, t.who(who), estimate))
$$;

select t.is('Alice asks: booked, with two more today', (select r - 'id' from (select t.book('10000000-0000-4000-8000-000000000001', 'alice', 0.03) r) x)::text,
  '{"ok": true, "left": 2, "model": "claude-sonnet-5-5"}');
select t.is('the co-GM isn''t a player there', t.book('10000000-0000-4000-8000-000000000001', 'cogm', 0.01)->>'why', 'not_player');
select t.is('nor is the owner', t.book('10000000-0000-4000-8000-000000000001', 'gm', 0.01)->>'why', 'not_player');
select t.is('nor a stranger', t.book('10000000-0000-4000-8000-000000000001', 'stranger', 0.01)->>'why', 'not_player');
select t.is('nor a player of another world', t.book('10000000-0000-4000-8000-000000000001', 'vera', 0.01)->>'why', 'not_player');
select t.is('a world with it switched off says so', t.book('20000000-0000-4000-8000-000000000002', 'vera', 0.01)->>'why', 'off');
select t.is('a silly estimate is refused', t.book('10000000-0000-4000-8000-000000000001', 'bob', 101)->>'why', 'off');
select t.is('...and a negative one', t.book('10000000-0000-4000-8000-000000000001', 'bob', -1)->>'why', 'off');

-- The cap counts what's set aside: 0.03 booked of 0.10.
select t.is('Bob''s question would pass the cap with what''s set aside', t.book('10000000-0000-4000-8000-000000000001', 'bob', 0.08)->>'why', 'cap');
-- Alice's question comes back costing less than was set aside.
select t.svc(format('public.archivist_settle(%s, 0.005)', (select max(id) from public.archivist_spend)));
select t.is('settling keeps the real cost', (select cost::text from public.archivist_spend order by id desc limit 1), '0.005000');
select t.svc(format('public.archivist_settle(%s, 0.05)', (select max(id) from public.archivist_spend)));
select t.is('...and only once', (select cost::text from public.archivist_spend order by id desc limit 1), '0.005000');
select t.is('once settled, Bob''s question fits', t.book('10000000-0000-4000-8000-000000000001', 'bob', 0.08)->>'ok', 'true');

-- The daily share: three a day each.
update public.archivist_settings set monthly_cap = 50 where world_id = '10000000-0000-4000-8000-000000000001';
select t.is('Alice''s second', t.book('10000000-0000-4000-8000-000000000001', 'alice', 0.01)->>'left', '1');
select t.is('Alice''s third', t.book('10000000-0000-4000-8000-000000000001', 'alice', 0.01)->>'left', '0');
select t.is('Alice''s fourth today is refused', t.book('10000000-0000-4000-8000-000000000001', 'alice', 0.01)->>'why', 'daily');
update public.archivist_spend set at = now() - interval '1 day 1 hour'
  where id = (select min(id) from public.archivist_spend where user_id = t.who('alice'));
select t.is('yesterday''s don''t count', t.book('10000000-0000-4000-8000-000000000001', 'alice', 0.01)->>'ok', 'true');
update public.archivist_settings set open = false where world_id = '10000000-0000-4000-8000-000000000001';
select t.is('switched off, Bob is told so', t.book('10000000-0000-4000-8000-000000000001', 'bob', 0.01)->>'why', 'off');
update public.archivist_settings set open = true where world_id = '10000000-0000-4000-8000-000000000001';

-- Who reads the spend.
select t.is('the owner reads every question asked in Test Realm',
  t.ask('select count(*) from public.archivist_spend', t.who('gm'))::text, (select count(*)::text from public.archivist_spend));
select t.is('a player reads none, not even their own', t.ask('select count(*) from public.archivist_spend', t.who('alice'))::text, '0');
select t.is('nor does a co-GM', t.ask('select count(*) from public.archivist_spend', t.who('cogm'))::text, '0');
-- Alice's first question was moved to a day and an hour ago (above). On the first day of a month, and the first hour
-- of the second, that is last month, so it is not in this month's count or sum: the test says which it expects.
select t.is('this month, for the owner', (t.ask($q$public.archivist_month('10000000-0000-4000-8000-000000000001')$q$, t.who('gm')) - 'spent')::text,
  case when now() - interval '1 day 1 hour' >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
    then '{"cap": 50.00, "open": true, "questions": 5}' else '{"cap": 50.00, "open": true, "questions": 4}' end);
select t.is('...what was spent this month', t.ask($q$public.archivist_month('10000000-0000-4000-8000-000000000001')$q$, t.who('gm'))->>'spent',
  (select sum(cost)::text from public.archivist_spend where world_id = '10000000-0000-4000-8000-000000000001'
    and at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'));
select t.is('...and every question in Test Realm adds up to what was asked', (select sum(cost)::text from public.archivist_spend where world_id = '10000000-0000-4000-8000-000000000001'), '0.115000');
select t.check('a player is told nothing', t.ask($q$public.archivist_month('10000000-0000-4000-8000-000000000001')$q$, t.who('alice')) is null);
select t.check('signed out, not at all', t.ask($q$public.archivist_month('10000000-0000-4000-8000-000000000001')$q$, null) ? 'error');
select t.is('a world never switched on', (t.ask($q$public.archivist_month('30000000-0000-4000-8000-000000000003')$q$, t.who('gm2')))::text,
  '{"cap": null, "open": false, "spent": 0, "questions": 0}');

-- A player leaving keeps the spend (it was the GM's money), without them.
delete from auth.users where id = t.who('bob');
select t.is('a deleted account''s questions stay, nameless', (select count(*)::text from public.archivist_spend where user_id is null), '1');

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
