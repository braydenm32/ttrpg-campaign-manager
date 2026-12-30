-- Tests 20261230150001_shop_piles.sql on a scratch database: buying two of the same
-- shop item makes one pile of two, two things that only share a name are never put together, and nothing is lost.
-- With "prices" set (-v prices=1) the new prices (20261230140001_shop_prices.sql) go live first, so both
-- orders are tried.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas19 -f supabase/tests/shop_piles.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');
\if :{?prices}
\o /dev/null
\ir ../migrations/20261230140001_shop_prices.sql
\o
\endif

-- A shop the GM opened, with things at every kind of price, and the party's purse.
insert into public.records (world_id, table_name, id, data) values ('10000000-0000-4000-8000-000000000001', 'entities', 'ent-shop',
  '{"id": "ent-shop", "worldId": "10000000-0000-4000-8000-000000000001", "type": "shop", "name": "Rope and Rigging", "visibility": "players", "shopOpen": true, "summary": "", "body": "", "gmNotes": "", "tags": [], "fields": [], "createdAt": 1, "updatedAt": 1}');
create function t.stock(id text, name text, price text, extra jsonb default '{}') returns void language sql as $$
  insert into public.records (world_id, table_name, id, data) values ('10000000-0000-4000-8000-000000000001', 'entities', stock.id,
    jsonb_build_object('id', stock.id, 'worldId', '10000000-0000-4000-8000-000000000001', 'type', 'item', 'name', stock.name, 'visibility', 'players', 'heldBy', 'ent-shop', 'summary', '', 'body', '',
      'gmNotes', '', 'tags', '[]'::jsonb, 'fields', jsonb_build_array(jsonb_build_object('key', 'Price', 'value', price)), 'createdAt', 1, 'updatedAt', 1) || extra)
$$;
create function t.coins(purse jsonb) returns void language sql as $$
  update public.records set data = data || jsonb_build_object('partyCoin', coins.purse) where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds'
$$;
create function t.purse() returns jsonb language sql stable as $$
  select data->'partyCoin' from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds'
$$;
create function t.rec(id text) returns jsonb language sql stable as $$
  select data from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and records.id = rec.id and not deleted
$$;
/* Buys as an app from before 30 December 2026 asks (the words of the price), and as one from after it (with what it read). */
create function t.buy_old(id text, price text, who text default 'alice') returns jsonb language sql as $$
  select t.ask(format('public.buy_item(%L, %L, %L)', '10000000-0000-4000-8000-000000000001', id, price), t.who(who))
$$;

select t.stock('i-lamp', 'Lantern', '5 gp', '{"quantity": 4, "gmNotes": "Haunted", "imageId": "a1000000-0000-4000-8000-000000000003"}'), t.stock('i-lamp2', 'Lantern', '5 gp', '{"quantity": 2, "gmNotes": "Haunted", "imageId": "a1000000-0000-4000-8000-000000000003"}'),
  t.stock('i-lamp3', 'Lantern', '5 gp', '{"summary": "A finer make", "quantity": 2}'), t.stock('i-one', 'Map', '1 gp'), t.stock('i-none', 'Hat', '1 gp', '{"quantity": 0}'), t.stock('i-rope', 'Rope', '1 gp', '{"quantity": 6}') \gset
select t.coins('[{"name": "gp", "amount": 1000}]') \gset

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261230150001_shop_piles.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261230150001_shop_piles.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create table t.diffs as
select s.label, d.path, d.before, d.after from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');

create view t.stash as select id, data from public.records where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'entities' and not deleted and data->>'heldBy' = 'party';
create table t.got (n serial, id text, a jsonb);
create function t.get(item text, price text default '5 gp') returns text language plpgsql as $$
declare a jsonb := t.buy_old(item, price);
begin
  insert into t.got (id, a) values (item, a);
  return coalesce(a->>'id', a->>'error');
end $$;

-- ============ 1. One pile ============
select t.get('i-lamp') as one, t.get('i-lamp') as two \gset
select t.check('two of the same lantern are one page', :'one' = :'two' and (select count(*) from t.stash) = 1);
select t.is('...that says two', (select data->'quantity' from t.stash), '2');
select t.is('...is everything the shop''s was', (select data - 'quantity' - 'createdAt' - 'updatedAt' - 'id' from t.stash), t.rec('i-lamp') - 'quantity' - 'createdAt' - 'updatedAt' - 'id' || '{"heldBy": "party", "visibility": "players"}');
select t.is('...and the shop has two left', t.rec('i-lamp')->'quantity', '2');
select t.is('the purse paid for each', t.purse(), '[{"name": "gp", "amount": 990}]');
select t.check('players see the pile with how many', (select e->>'quantity' from jsonb_array_elements(public.player_view('10000000-0000-4000-8000-000000000001', t.who('bob'))->'entities') e where e->>'id' = :'one') = '2');

-- ============ 2. Never two things that share a name ============
select t.get('i-lamp2') as other \gset
select t.check('the same lantern from another page of the shop''s is a page of its own, though every word is the same', :'other' <> :'one' and (select count(*) from t.stash) = 2);
select t.get('i-lamp3') as finer \gset
select t.check('and so is another lantern', :'finer' not in (:'one', :'other') and (select count(*) from t.stash) = 3);
select t.is('nobody''s pile grew', (select jsonb_agg(coalesce(data->'quantity', '1') order by coalesce(data->>'quantity', '1')) from t.stash), '[1, 1, 2]');

-- The party's pile was changed by the GM: the next one starts a pile of its own, and the one after joins that.
select t.get('i-rope', '1 gp') as r1 \gset
update public.records set data = data || '{"gmNotes": "This one is cursed"}' where id = :'r1';
select t.get('i-rope', '1 gp') as r2, t.get('i-rope', '1 gp') as r3 \gset
select t.check('a rope the GM made special stays alone, and the next two are one pile', :'r1' <> :'r2' and :'r2' = :'r3' and t.rec(:'r2')->'quantity' = '2' and not t.rec(:'r1') ? 'quantity' and t.rec(:'r2')->>'gmNotes' = '');
-- Given to a character, or deleted: that one is left as it is.
update public.records set data = data || '{"heldBy": "ent-wren"}' where id = :'r2';
select t.get('i-rope', '1 gp') as r4 \gset
select t.check('a pile given to a character is theirs: the next rope isn''t added to it', :'r4' not in (:'r1', :'r2') and t.rec(:'r2')->'quantity' = '2' and t.rec(:'r2')->>'heldBy' = 'ent-wren');
update public.records set data = null, deleted = true where id = :'r4';
select t.get('i-rope', '1 gp') as r5 \gset
select t.check('a deleted pile stays deleted', :'r5' <> :'r4' and (select deleted from public.records where id = :'r4') and t.rec(:'r5')->>'heldBy' = 'party');
select t.check('another world can''t be reached by a pile''s id', (select count(*) from public.records where world_id <> '10000000-0000-4000-8000-000000000001' and data->>'heldBy' = 'party') = 0);

-- ============ 3. The last one ============
select t.check('the last rope goes into its pile', t.rec('i-rope') -> 'quantity' is null and t.get('i-rope', '1 gp') = :'r5');
select t.is('...which is now two', t.rec(:'r5')->'quantity', '2');
select t.is('...and the shop''s page stays, with none left', jsonb_build_array(t.rec('i-rope')->'heldBy', t.rec('i-rope')->'quantity'), '["ent-shop", 0]');
select t.check('...so a seventh isn''t sold', t.get('i-rope', '1 gp') like '%None left%');
update public.records set data = data || '{"quantity": 2}' where id = 'i-rope';
select t.get('i-rope', '1 gp') as r7, t.get('i-one', '1 gp') as map \gset
select t.check('the GM fills it up again, and it sells into the same pile', :'r7' = :'r5' and t.rec(:'r5')->'quantity' = '3' and not t.rec('i-rope') ? 'quantity');
select t.check('a thing there was only one of goes as it is, as before', :'map' = 'i-one' and t.rec('i-one')->>'heldBy' = 'party' and not t.rec('i-one') ? 'quantity');
select t.check('nothing is sold at none left', t.get('i-none', '1 gp') like '%None left%' and t.rec('i-none')->>'heldBy' = 'ent-shop');

-- ============ 4. Nothing lost ============
select t.is('every coin paid is an item more, and every item more was paid', to_jsonb(1000 - (t.purse()->0->>'amount')::numeric), (select to_jsonb(sum((a->>'amount')::numeric)) from t.got where a ? 'ok'));
select t.check('...as many things as were bought', (select count(*) from t.got where a ? 'ok') = 12, (select count(*)::text from t.got where a ? 'ok'));
select t.check('no GM-only note rides out on a pile', public.player_view('10000000-0000-4000-8000-000000000001', t.who('alice'))::text !~ 'Haunted|cursed');
select t.check('nobody signed in can use the helpers', t.fails($q$select public.party_pile_id('x', 0)$q$, t.who('alice')) like '%permission denied%' and t.fails($q$select public.item_itself('{}')$q$, t.who('alice')) like '%permission denied%'
  and t.fails($q$select public.shop_handover('10000000-0000-4000-8000-000000000001', 'i-none', null)$q$, t.who('alice')) like '%permission denied%');
select t.check('nothing changes but nothing (' || l.label || ')', not exists (select 1 from t.diffs d where d.label = l.label and not (false)),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 150) || ' -> ' || left(coalesce(d.after::text, 'none'), 150), E'\n') from t.diffs d where d.label = l.label and not (false)), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running it again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label)) from t.snap a where a.phase = 'after';
select t.check('the functions that were there keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
\ir finish.sql
