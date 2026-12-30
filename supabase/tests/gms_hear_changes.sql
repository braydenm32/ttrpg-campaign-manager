-- Tests 20261231200000_gms_hear_changes.sql on a scratch database: a world's owner and co-GMs, and
-- nobody else, may listen on "records:<world id>"; nobody at all may send there; every other room is as
-- it was.
-- What this can't show: a scratch database has no Realtime service. stubs.sql stands in for the two
-- things the rule touches (the table realtime.messages and realtime.topic(), with the names and columns
-- Supabase documents), and joining a private channel is tried as Supabase says it does it: may this
-- person read a row of that topic, may they add one. So the RULE is proved here; that Supabase asks it
-- when a "records:" room is opened is on paper only, until the three-account try is run on a Supabase
-- branch: a stranger, a player and a GM each open the room, and only the GM gets in.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas31 -f supabase/tests/gms_hear_changes.sql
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
\ir ../migrations/20261231200000_gms_hear_changes.sql
-- Safe to run twice.
\ir ../migrations/20261231200000_gms_hear_changes.sql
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

-- One message in each room; the topic a person joins is a setting, as Realtime makes it.
insert into realtime.messages (topic, extension) values
  ('records:10000000-0000-4000-8000-000000000001', 'broadcast'), ('records:30000000-0000-4000-8000-000000000003', 'broadcast'),
  ('members:10000000-0000-4000-8000-000000000001', 'broadcast'), ('table:10000000-0000-4000-8000-000000000001', 'broadcast');
create function t.hears(topic text, who uuid) returns jsonb language plpgsql as $$
begin
  perform set_config('realtime.topic', topic, true);
  return t.ask(format('(select count(*) > 0 from realtime.messages m where m.topic = %L)', topic), who);
end $$;
create function t.sends(topic text, who uuid) returns text language plpgsql as $$
begin
  perform set_config('realtime.topic', topic, true);
  return t.fails(format('insert into realtime.messages (topic, extension) values (%L, ''broadcast'')', topic), who);
end $$;

\set room '''records:10000000-0000-4000-8000-000000000001'''
select t.is('the owner hears', t.hears(:room, t.who('gm')), 'true');
select t.is('a co-GM hears', t.hears(:room, t.who('cogm')), 'true');
select t.is('a player does not', t.hears(:room, t.who('alice')), 'false');
select t.is('nor a stranger', t.hears(:room, t.who('stranger')), 'false');
select t.is('nor the GM of another world', t.hears(:room, t.who('gm2')), 'false');
select t.is('nor someone signed out', t.hears(:room, null), 'false');
select t.is('the GM of the other world hears their own', t.hears('records:30000000-0000-4000-8000-000000000003', t.who('gm2')), 'true');
select t.is('and this GM does not', t.hears('records:30000000-0000-4000-8000-000000000003', t.who('gm')), 'false');
select t.check('nobody sends there (' || who || ')', t.sends(:room, case who when 'signed out' then null else t.who(who) end) like '42501%')
from unnest(array['gm', 'cogm', 'alice', 'stranger', 'signed out']) who;

-- A room spelt oddly is a no, never an error.
select t.is('an odd room: ' || coalesce(odd, 'null'), t.ask(format('public.may_hear_records(%L)', odd), t.who('gm')), 'false')
from unnest(array['', 'records', 'records:', 'records:------------------------------------', 'records:10000000-0000-4000-8000-000000000001:x', ' records:10000000-0000-4000-8000-000000000001',
  'RECORDS:10000000-0000-4000-8000-000000000001', 'members:10000000-0000-4000-8000-000000000001', E'records:10000000-0000-4000-8000-000000000001\n', null]) odd;

-- A co-GM who is taken out, and a player who is, hear no more.
delete from public.world_members where user_id = t.who('cogm');
select t.is('a co-GM taken out hears no more', t.hears(:room, t.who('cogm')), 'false');

-- The other rooms, as before.
select t.is('players still hear their room', t.hears('members:10000000-0000-4000-8000-000000000001', t.who('alice')), 'true');
select t.is('and the table', t.hears('table:10000000-0000-4000-8000-000000000001', t.who('alice')), 'true');
select t.is('a stranger still does not', t.hears('table:10000000-0000-4000-8000-000000000001', t.who('stranger')), 'false');
select t.check('a player still can not send at the table', t.sends('table:10000000-0000-4000-8000-000000000001', t.who('alice')) like '42501%');
select t.check('its GM still can', t.sends('table:10000000-0000-4000-8000-000000000001', t.who('gm')) is null);

-- A changed row itself is checked by the table's own rule, which Realtime asks for every listener.
select t.is('a player can read no row of the world', t.ask('(select count(*) from public.records)', t.who('alice')), '0');
select t.is('nor a stranger', t.ask('(select count(*) from public.records)', t.who('stranger')), '0');
select t.check('it is a listening rule for signed-in people only', (select polcmd = 'r' and polroles = array['authenticated'::regrole::oid] from pg_policy where polname = 'gms hear their worlds'' changes'));
select t.check('the signed out may not call it', not has_function_privilege('anon', 'public.may_hear_records(text)', 'execute'));

\ir finish.sql
