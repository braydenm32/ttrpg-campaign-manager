-- Tests 20261231205000_invite_check.sql on a scratch database: someone signed out who holds an invite link
-- learns whether it works and the world's name, and nothing else; every kind of dead link gets the same
-- empty answer. Run before and after 20261231203000_cogm_links_run_out.sql, since either may go live first.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas35 -f supabase/tests/invite_check.sql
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
\ir ../migrations/20261231205000_invite_check.sql
-- Safe to run twice.
\ir ../migrations/20261231205000_invite_check.sql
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

create function t.chk(token text, who uuid default null) returns jsonb language sql as $$ select t.ask(format('public.invite_check(%L)', token), who) $$;
select t.is('a player link, signed out: the world''s name and nothing else', t.chk('w1-invite-token-0123456789abcdef'), '{"works": true, "world": "Test Realm"}');
select t.is('a co-GM link too', t.chk('w1-cogm-token-0123456789abcdef'), '{"works": true, "world": "Test Realm"}');
select t.is('the same signed in', t.chk('w1-invite-token-0123456789abcdef', t.who('stranger')), '{"works": true, "world": "Test Realm"}');
select t.is('nothing for ' || what, t.chk(token), '{"works": false}') from (values
  ('a link that never was', 'zz-invite-token-0123456789abcdef'), ('a share link', 'w1-share-token-0123456789abcdef'), ('a short one', 'w1'), ('none', null), ('an empty one', ''),
  ('a world''s own id', '10000000-0000-4000-8000-000000000001'), ('a pattern', '%%%%%%%%%%%%%%%%%%%%%%%%'), ('one with capitals', 'W1-INVITE-TOKEN-0123456789ABCDEF')) x(what, token);
-- A world whose name was planted full of what must not go out keeps to its name.
update public.cloud_worlds set name = repeat('Long ', 60) where id = '20000000-0000-4000-8000-000000000002';
select t.is('a long name is cut at 120', to_jsonb(length(t.chk('va-invite-token-0123456789abcdef')->>'world')), '120');
select t.is('invite_preview still tells the signed out nothing', to_jsonb(t.ask($q$public.invite_preview('w1-invite-token-0123456789abcdef')$q$, null)->>'error' like '42501%'), 'true');
select t.is('nor can they join', to_jsonb(t.ask($q$public.join_world('w1-invite-token-0123456789abcdef', 'X')$q$, null)->>'error' like '42501%'), 'true');
-- Turned off, used up.
update public.cloud_worlds set invite_token = null where id = '10000000-0000-4000-8000-000000000001';
select t.is('a link turned off', t.chk('w1-invite-token-0123456789abcdef'), '{"works": false}');
select t.check('a co-GM link joins', t.run($q$select public.join_world('w1-cogm-token-0123456789abcdef', 'Dave')$q$, t.who('dave')) is null);
select t.is('and is used up', t.chk('w1-cogm-token-0123456789abcdef'), '{"works": false}');
-- Links that run out, once the server has that.
\ir ../migrations/20261231203000_cogm_links_run_out.sql
insert into public.gm_invites (world_id, token) values ('10000000-0000-4000-8000-000000000001', 'w1-cogm-again-0123456789abcdef');
select t.is('a co-GM link with days left', t.chk('w1-cogm-again-0123456789abcdef'), '{"works": true, "world": "Test Realm"}');
alter table public.gm_invites disable trigger gm_invite_seven_days;
update public.gm_invites set expires_at = now() - interval '1 second';
alter table public.gm_invites enable trigger gm_invite_seven_days;
select t.is('one that has run out', t.chk('w1-cogm-again-0123456789abcdef'), '{"works": false}');
select t.check('it only reads, with a fixed search_path', (select p.provolatile = 's' and p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = 'public.invite_check(text)'::regprocedure));

\ir finish.sql
