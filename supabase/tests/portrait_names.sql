-- Tests 20261231210001_portrait_names.sql on a scratch database: a player's new
-- portrait needn't carry their account number, it is still theirs alone, old ones and older apps work as before.
-- With "room" set (-v room=1) S11 (20261231204000_portraits_make_room.sql) is live first.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas20 -f supabase/tests/portrait_names.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');
insert into storage.buckets (id, name) values ('assets', 'assets') on conflict do nothing;
\if :{?room}
\ir ../migrations/20261231204000_portraits_make_room.sql
\endif

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261231210001_portrait_names.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261231210001_portrait_names.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create table t.diffs as
select s.label, d.path, d.before, d.after from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');

/* Sends a picture as the app does (as the player), under this name in Test Realm; null when it went in. */
create function t.send(file text, who text) returns text language sql as $$
  select t.run(format($q$insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values ('assets', %L, %L, %L, '{"mimetype": "image/jpeg", "size": 50000}')$q$,
    '10000000-0000-4000-8000-000000000001/' || file, t.who(who), t.who(who)), t.who(who))
$$;
create function t.wear(file text, who text, page text) returns text language sql as $$
  select t.run(format('select public.set_my_portrait(%L, %L, %L)', '10000000-0000-4000-8000-000000000001', page, file), t.who(who))
$$;
create function t.kept(who text) returns text language sql as $$ select t.ask($q$public.portraits_kept('10000000-0000-4000-8000-000000000001')$q$, t.who(who))::text $$;
select t.ask('public.my_portrait_tag()', t.who('alice')) #>> '{}' as alice, t.ask('public.my_portrait_tag()', t.who('bob')) #>> '{}' as bob \gset
\set r1 '11111111-1111-4111-8111-111111111111'
\set r2 '22222222-2222-4222-8222-222222222222'
\set r3 '33333333-3333-4333-8333-333333333333'

select t.check('Alice''s tag is no part of her account number, nor Bob''s tag', :'alice' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' and :'alice' <> t.who('alice')::text and :'alice' <> :'bob');
select t.check('...and the same each time she asks', t.ask('public.my_portrait_tag()', t.who('alice')) #>> '{}' = :'alice');
select t.check('she sends a picture under it', t.send('portrait-' || :'alice' || '-' || :'r1', 'alice') is null);
select t.check('...and wears it', t.wear('portrait-' || :'alice' || '-' || :'r1', 'alice', 'ent-wren') is null);
select t.check('what a stranger with the link gets has the picture, and nobody''s account number (' || v.label || ')',
  strpos(v.view::text, 'portrait-' || :'alice' || '-' || :'r1') > 0 and strpos(v.view::text, t.who('alice')::text) = 0)
from (values ('the link', public.player_view('10000000-0000-4000-8000-000000000001')), ('Bob', public.player_view('10000000-0000-4000-8000-000000000001', t.who('bob')))) v(label, view);
select t.check('a picture named the old way still goes in and can be worn', t.send('portrait-' || t.who('alice') || '-' || :'r2', 'alice') is null and t.wear('portrait-' || t.who('alice') || '-' || :'r2', 'alice', 'ent-wren') is null);
select t.check('both count as hers', t.kept('alice') = '2' and t.kept('bob') = '0', t.kept('alice') || ' and ' || t.kept('bob'));
select t.check('Bob can''t send one under her tag or her number, nor under none', t.send('portrait-' || :'alice' || '-' || :'r3', 'bob') like '%row-level security%' and t.send('portrait-' || t.who('alice') || '-' || :'r3', 'bob') like '%row-level security%'
  and t.send('portrait-' || :'r3', 'bob') like '%row-level security%' and t.send('portrait-' || :'bob' || '-' || :'r3' || '/x', 'bob') like '%row-level security%' and t.send('x-portrait-' || :'bob' || '-' || :'r3', 'bob') like '%row-level security%');
select t.check('nor wear hers', t.wear('portrait-' || :'alice' || '-' || :'r1', 'bob', 'ent-silas') like '%isn’t one you sent%' and t.wear('portrait-' || t.who('alice') || '-' || :'r2', 'bob', 'ent-silas') like '%isn’t one you sent%');
select t.check('someone outside the world can''t send one at all', t.send('portrait-' || (t.ask('public.my_portrait_tag()', t.who('stranger')) #>> '{}') || '-' || :'r3', 'stranger') like '%row-level security%');
select t.check('a file under her tag that somebody else owns isn''t hers to wear', (select t.wear(f, 'alice', 'ent-wren') from (select 'portrait-' || :'alice' || '-' || :'r3' as f) x) like '%isn’t one you sent%');

-- A new character with one, and the GM's yes.
select t.check('Bob sends one for a new character', t.send('portrait-' || :'bob' || '-' || :'r1', 'bob') is null);
select t.ask(format('public.request_character(%L, %L)', '10000000-0000-4000-8000-000000000001', jsonb_build_object('name', 'Pell', 'portrait', 'portrait-' || :'bob' || '-' || :'r1')), t.who('bob')) #>> '{}' as req \gset
select t.check('the request is taken', :'req' ~ '^[0-9a-f-]{36}$', :'req');
select t.check('...but not with Alice''s', t.ask(format('public.request_character(%L, %L)', '10000000-0000-4000-8000-000000000001', jsonb_build_object('name', 'Pell', 'portrait', 'portrait-' || :'alice' || '-' || :'r1')), t.who('bob'))->>'error' like '%isn’t one you sent%');
select t.check('the GM says yes, and the picture is one of the world''s files', t.run(format('select public.answer_character_request(%L, true, %L, %L)', :'req', 'Hi', 'ent-pell'), t.who('gm')) is null
  ) ;
select t.check('...named after the character', (select data->>'name' from public.records where table_name = 'assets' and id = 'portrait-' || :'bob' || '-' || :'r1') = 'Pell (portrait).jpg');

-- The most a player may keep holds for both kinds of name together.
\if :{?room}
\set most 10
\else
\set most 20
\endif
select count(*) as sent from (select t.send('portrait-' || case when n % 2 = 0 then :'alice' else t.who('alice')::text end || '-' || gen_random_uuid(), 'alice') as said from generate_series(1, :most) n) x where said is null \gset
select t.check('Alice may send up to the most a player keeps, whichever way they are named', :sent = :most - 2, :'sent');
\if :{?room}
-- S11's own, with the new names.
update storage.objects set created_at = now() - interval '2 hours';
select t.check('she tidies away the ones shown nowhere, both kinds, and keeps the one she wears', (select count(*) from jsonb_array_elements_text(t.ask($q$select jsonb_agg(f) from public.tidy_my_portraits('10000000-0000-4000-8000-000000000001') f$q$, t.who('alice'))) f where f like '%' || :'r2') = 0
  and strpos(t.ask($q$select jsonb_agg(f) from public.tidy_my_portraits('10000000-0000-4000-8000-000000000001') f$q$, t.who('alice'))::text, :'alice') > 0);
select t.check('she wears the new kind again and takes it off', t.wear('portrait-' || :'alice' || '-' || :'r1', 'alice', 'ent-wren') is null and t.ask($q$public.take_off_my_portrait('10000000-0000-4000-8000-000000000001', 'ent-wren')$q$, t.who('alice')) = 'true');
\endif
select t.check('nothing asks by the number alone any more', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosrc ~ 'portrait-'' \|\|')
  and (select with_check from pg_policies where policyname = 'players upload their portraits') !~ 'auth\.uid');
select t.check('a tag is told to its own player only', t.fails($q$select public.my_portrait_tag()$q$, null) like '%permission denied%' and t.fails($q$select public.portrait_tag('x')$q$, t.who('alice')) like '%permission denied%'
  and t.fails($q$select public.portrait_of('x', 'y')$q$, t.who('alice')) like '%permission denied%');
select t.check('nothing changes but nothing (' || l.label || ')', not exists (select 1 from t.diffs d where d.label = l.label and not (false)),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 150) || ' -> ' || left(coalesce(d.after::text, 'none'), 150), E'\n') from t.diffs d where d.label = l.label and not (false)), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running it again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label)) from t.snap a where a.phase = 'after';
select t.check('the functions that were there keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
\ir finish.sql
