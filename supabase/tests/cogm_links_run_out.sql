-- Tests 20261231203000_cogm_links_run_out.sql on a scratch database: a co-GM link works for 7 days and no
-- longer, a new one starts a new 7 days whatever the app sends, player links and co-GMs who already
-- joined are untouched, and links out on the day it goes live get 7 days from then.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas34 -f supabase/tests/cogm_links_run_out.sql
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
update public.gm_invites set created_at = now() - interval '300 days';
\ir ../migrations/20261231203000_cogm_links_run_out.sql
-- Safe to run twice.
\ir ../migrations/20261231203000_cogm_links_run_out.sql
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
create function t.join(token text, who text) returns text language sql as $$
  select t.run(format('select public.join_world(%L, %L)', token, initcap(who)), t.who(who))
$$;
create function t.role(who text) returns text language sql as $$
  select role from public.world_members where world_id = '10000000-0000-4000-8000-000000000001' and user_id = t.who(who)
$$;
-- Moves the link's last day, as time would (the trigger lets nobody do it from the app).
create function t.age_link(back interval) returns void language plpgsql as $$
begin
  alter table public.gm_invites disable trigger gm_invite_seven_days;
  update public.gm_invites set expires_at = expires_at - back;
  alter table public.gm_invites enable trigger gm_invite_seven_days;
end $$;

select t.check('a link that was out already gets 7 days from the day this goes live', (select expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour' from public.gm_invites));
select t.is('its owner reads the date', t.ask('(select expires_at > now() from public.gm_invites)', t.who('gm')), 'true');
select t.is('a co-GM does not see the link', t.ask('(select count(*) from public.gm_invites)', t.who('cogm')), '0');

-- Nobody makes one last longer.
select t.check('the owner asks for a year', t.run($q$update public.gm_invites set expires_at = now() + interval '1 year', created_at = now() + interval '1 year'$q$, t.who('gm')) is null);
select t.check('and still has 7 days', (select expires_at < now() + interval '7 days 1 hour' and created_at < now() from public.gm_invites));

-- On its last day, and after.
select t.age_link('6 days 23 hours');
select t.check('it works on the last day', t.join('w1-cogm-token-0123456789abcdef', 'dave') is null);
select t.check('and is there (dave)', t.role('dave') = 'gm');
select t.check('and is used up', not exists (select 1 from public.gm_invites));
select t.check('a new one, made as the app makes it', t.run(format($q$insert into public.gm_invites (world_id, token) values (%L, 'w1-cogm-second-0123456789abcdef') on conflict (world_id) do update set token = excluded.token$q$, :W1), t.who('gm')) is null);
select t.age_link('7 days 1 minute');
select t.is('a link that has run out says so', to_jsonb(t.join('w1-cogm-second-0123456789abcdef', 'erin')), '"P0001: This co-GM link has run out: one works for 7 days. Ask the GM who sent it for a new one."');
select t.check('and lets nobody in', t.role('erin') is null);
select t.check('nor makes a player a GM', t.join('w1-cogm-second-0123456789abcdef', 'alice') like 'P0001: This co-GM link has run out%' and t.role('alice') = 'player');
select t.check('a co-GM who opens it again just goes in', t.join('w1-cogm-second-0123456789abcdef', 'cogm') is null);
select t.check('and is there (cogm)', t.role('cogm') = 'gm');
select t.check('so does the owner', t.join('w1-cogm-second-0123456789abcdef', 'gm') is null);
-- Replaced the way the app does it (an upsert over the old row): a new 7 days.
select t.check('the link is replaced', t.run(format($q$insert into public.gm_invites (world_id, token) values (%L, 'w1-cogm-third-0123456789abcdef') on conflict (world_id) do update set token = excluded.token$q$, :W1), t.who('gm')) is null);
select t.check('with 7 days of its own', (select expires_at > now() + interval '6 days 23 hours' and created_at > now() - interval '1 minute' from public.gm_invites));
select t.is('the old one is dead', t.ask($q$public.join_world('w1-cogm-second-0123456789abcdef', 'Erin')$q$, t.who('erin')), null);
select t.check('the new one works', t.join('w1-cogm-third-0123456789abcdef', 'erin') is null);
select t.check('and is there (erin)', t.role('erin') = 'gm');

-- Player links and everyone already in.
select t.check('a player link never runs out', t.join('w1-invite-token-0123456789abcdef', 'finn') is null);
select t.check('and is there (finn)', t.role('finn') = 'player');
select t.check('co-GMs stay co-GMs', t.role('cogm') = 'gm' and t.role('dave') = 'gm');
select t.check('a co-GM can still be renamed', t.run(format('select public.rename_member(%L, %L, ''Dana Two'')', :W1, t.who('cogm')), t.who('cogm')) is null);
select t.check('nobody makes themselves a GM', t.run(format($q$update public.world_members set role = 'gm' where user_id = %L$q$, t.who('alice')), t.who('alice')) is null);
select t.check('Alice is still a player', t.role('alice') = 'player');

\ir finish.sql
