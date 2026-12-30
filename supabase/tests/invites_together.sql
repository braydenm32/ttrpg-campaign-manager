-- Tests 20261231220000_invites_together.sql on a scratch database with every change that touches invites:
-- the last word on join_world, invite_preview and invite_check carries the block list, the 7 days of a
-- co-GM link and the answer to someone signed out, whichever of the three files before it ran last.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas23 -f supabase/tests/invites_together.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql

\o /dev/null
-- The three it needs, the block list last: that file writes invite_preview too, so this is the worse order.
\ir ../migrations/20261231203000_cogm_links_run_out.sql
\ir ../migrations/20261231205000_invite_check.sql
\ir ../migrations/20261230100000_block_players.sql
\set phase before
\ir snapshot.sql
\ir ../migrations/20261231220000_invites_together.sql
-- Safe to run twice.
\ir ../migrations/20261231220000_invites_together.sql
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
select t.check('the functions players are served by keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
select t.check('no table changes its rights', t.v('before', 'table rights') is not distinct from t.v('after', 'table rights'));

\set w1 '10000000-0000-4000-8000-000000000001'
create function t.chk(token text, who text) returns jsonb language sql as $$ select t.ask(format('public.invite_check(%L)', token), t.who(who)) $$;
create function t.pre(token text, who text) returns jsonb language sql as $$ select t.ask(format('public.invite_preview(%L)', token), t.who(who)) $$;
create function t.join(token text, who text) returns jsonb language sql as $$ select t.ask(format('public.join_world(%L, %L)', token, initcap(who)), t.who(who)) $$;
create function t.role(who text) returns text language sql as $$
  select role from public.world_members where world_id = '10000000-0000-4000-8000-000000000001' and user_id = t.who(who)
$$;

-- ============ links that work ============
select t.is('signed out, a player link says the world''s name and nothing else', t.ask($q$public.invite_check('w1-invite-token-0123456789abcdef')$q$, null), '{"works": true, "world": "Test Realm"}');
select t.is('a co-GM link too', t.ask($q$public.invite_check('w1-cogm-token-0123456789abcdef')$q$, null), '{"works": true, "world": "Test Realm"}');
select t.is('signed in, the join screen names it', t.pre('w1-invite-token-0123456789abcdef', 'stranger')->'world', '"Test Realm"');
select t.is('and a co-GM link''s world', t.pre('w1-cogm-token-0123456789abcdef', 'stranger')->'world', '"Test Realm"');
select t.is('invite_preview tells the signed out nothing', to_jsonb(t.ask($q$public.invite_preview('w1-invite-token-0123456789abcdef')$q$, null)->>'error' like '42501%'), 'true');
select t.is('nor can they join', to_jsonb(t.ask($q$public.join_world('w1-invite-token-0123456789abcdef', 'X')$q$, null)->>'error' like '42501%'), 'true');

-- ============ someone blocked: every answer is a dead link's ============
select t.check('the owner blocks Bob', t.run(format('select public.block_player(%L, %L)', :'w1', t.who('bob')), t.who('gm')) is null);
select t.is('the player link names no world for him', t.pre('w1-invite-token-0123456789abcdef', 'bob'), null);
select t.is('and says it is dead', t.chk('w1-invite-token-0123456789abcdef', 'bob'), '{"works": false}');
select t.is('and does not let him in', t.join('w1-invite-token-0123456789abcdef', 'bob'), null);
select t.is('the co-GM link names no world for him', t.pre('w1-cogm-token-0123456789abcdef', 'bob'), null);
select t.is('and says it is dead too', t.chk('w1-cogm-token-0123456789abcdef', 'bob'), '{"works": false}');
select t.is('and does not let him in either', t.join('w1-cogm-token-0123456789abcdef', 'bob'), null);
select t.check('Bob is out', t.role('bob') is null);
select t.is('everyone else reads the link as before', t.chk('w1-invite-token-0123456789abcdef', 'stranger'), '{"works": true, "world": "Test Realm"}');
select t.is('and joins', t.join('w1-invite-token-0123456789abcdef', 'finn'), to_jsonb(:'w1'::text));

-- ============ a co-GM link past its 7 days ============
alter table public.gm_invites disable trigger gm_invite_seven_days;
update public.gm_invites set expires_at = now() - interval '1 second';
alter table public.gm_invites enable trigger gm_invite_seven_days;
select t.is('signed out: dead', t.ask($q$public.invite_check('w1-cogm-token-0123456789abcdef')$q$, null), '{"works": false}');
select t.is('signed in: dead', t.chk('w1-cogm-token-0123456789abcdef', 'stranger'), '{"works": false}');
select t.is('and it names no world', t.pre('w1-cogm-token-0123456789abcdef', 'stranger'), null);
select t.check('joining with it is refused in words', t.join('w1-cogm-token-0123456789abcdef', 'dave')->>'error' like '%This co-GM link has run out%');
select t.check('and makes nobody a GM', t.role('dave') is null);
select t.is('for someone blocked it is only dead: nothing about days', t.join('w1-cogm-token-0123456789abcdef', 'bob'), null);
select t.check('a co-GM already in just goes in', t.join('w1-cogm-token-0123456789abcdef', 'cogm') = to_jsonb(:'w1'::text) and t.role('cogm') = 'gm');

-- ============ unblocked ============
select t.check('the owner unblocks Bob', t.run(format('delete from public.world_blocks where world_id = %L and user_id = %L', :'w1', t.who('bob')), t.who('gm')) is null);
select t.is('the link works for him again', t.chk('w1-invite-token-0123456789abcdef', 'bob'), '{"works": true, "world": "Test Realm"}');
select t.is('and lets him in', t.join('w1-invite-token-0123456789abcdef', 'bob'), to_jsonb(:'w1'::text));

select t.check('both only read, with a fixed search_path', (select bool_and(p.provolatile = 's' and p.prosecdef and p.proconfig = array['search_path=""']) from pg_proc p
  where p.oid in ('public.invite_check(text)'::regprocedure, 'public.invite_preview(text)'::regprocedure)));

\ir finish.sql
