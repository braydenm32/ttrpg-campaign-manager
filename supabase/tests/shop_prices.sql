-- Tests 20261230140001_shop_prices.sql on a scratch database: a price is read whole and
-- read the same as in the app, each coin leaves its own line of the purse, nothing is sold at 0 left, and an app
-- and a server of different ages never take a price the player's app reads another way.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a
-- superuser, as "postgres":
--   psql -U postgres -d atlas18 -v prices=supabase/tests/prices.json -f supabase/tests/shop_prices.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');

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

select t.stock('i-rope', 'Silk Rope', '2 gp each', '{"quantity": 3}'), t.stock('i-comma', 'Lamp', '2,5 gp'), t.stock('i-two', 'Boots', '1 gp 5 sp'), t.stock('i-night', 'Room', '5 gp per night', '{"quantity": 9}'),
  t.stock('i-none', 'Last Hat', '1 gp', '{"quantity": 0}'), t.stock('i-minus', 'Odd Hat', '1 gp', '{"quantity": -2}'), t.stock('i-was', 'Cloak', '2 gp (was 5 gp)'), t.stock('i-dear', 'Crown', '1 gp 900 sp'),
  t.stock('i-crown', 'Ferry', '3 crowns'), t.stock('i-same', 'Plain Hat', '1 gp'), t.stock('i-zero', 'Trinket', '0 gp 5 sp') \gset
select t.coins('[{"name": "gp", "amount": 40}, {"name": "Silver", "amount": 12}, {"name": "Gold", "amount": 3}, {"name": "crowns", "amount": 4}]') \gset

\o /dev/null
\set phase before
\ir snapshot.sql
\ir ../migrations/20261230140001_shop_prices.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20261230140001_shop_prices.sql
\set phase again
\ir snapshot.sql

create function t.is(name text, actual jsonb, expected jsonb) returns void language sql as $$
  select t.check(name, actual is not distinct from expected, 'got ' || coalesce(actual::text, 'null') || ', wanted ' || coalesce(expected::text, 'null'))
$$;
create table t.diffs as
select s.label, d.path, d.before, d.after from t.snap s cross join lateral t.jdiff(s.view, t.v('after', s.label)) d
where s.phase = 'before' and s.label not in ('functions', 'table rights');

create function t.buy(id text, price text, reading jsonb, who text default 'alice') returns jsonb language sql as $$
  select t.ask(format('public.buy_item(%L, %L, %L, %L::jsonb)', '10000000-0000-4000-8000-000000000001', id, price, reading), t.who(who))
$$;
/* The same, undone afterwards. */
create function t.would(id text, price text, reading jsonb) returns jsonb language sql as $$
  select t.ask(format('public.buy_item(%L, %L, %L, %L::jsonb)', '10000000-0000-4000-8000-000000000001', id, price, reading), t.who('alice'), false)
$$;

-- ============ 1. Reading a price: the list the app is tried on too ============
\set json `cat :'prices'`
create table t.prices as select p->>0 as price, case when jsonb_typeof(p->1) = 'array' then (select jsonb_agg(jsonb_build_object('amount', c->0, 'coin', c->1) order by k) from jsonb_array_elements(p->1) with ordinality as cl(c, k)) end as want
from jsonb_array_elements((:'json')::jsonb->'prices') p;
select t.check('the list of prices was read', (select count(*) from t.prices) >= 70);
select t.is('"' || price || '"', public.read_price(price), want) from t.prices;
select t.check('a reading that can''t be sure of a price never gives one', public.read_price(null) is null);
select t.check('the old way of reading is as it was: ' || price, public.price_before(price) is not distinct from want::jsonb, public.price_before(price)::text)
from (values ('2,5 gp', '[{"amount": 25, "coin": "gp"}]'), ('1 gp 5 sp', '[{"amount": 1, "coin": "gp"}]'), ('5 gp per night', '[{"amount": 5, "coin": "gp per night"}]'),
  ('1,200 gold', '[{"amount": 1200, "coin": "gold"}]'), ('2 gp each', '[{"amount": 2, "coin": "gp"}]'), ('7', '[{"amount": 7, "coin": "gp"}]'), ('free', null), ('0 gp', null)) v(price, want);
select t.check('the same money, however it is spelt or ordered', public.same_price('[{"amount": 1.0, "coin": "Gold"}, {"amount": 5, "coin": "sp"}]', '[{"amount": 5, "coin": "silver pieces"}, {"amount": 1, "coin": "gp"}]'));
select t.check('and never the same as something else: ' || b, not public.same_price('[{"amount": 1, "coin": "gp"}]', b::jsonb))
from (values ('[{"amount": 2, "coin": "gp"}]'), ('[{"amount": 1, "coin": "sp"}]'), ('[]'), ('null'), ('{}'), ('"1 gp"'), ('[{"amount": "1", "coin": "gp"}]'), ('[{"coin": "gp"}]'), ('[{"amount": 1, "coin": "gp"}, {"amount": 5, "coin": "sp"}]'), ('[1]')) v(b);
select t.check('nor of nothing at all', not public.same_price('[{"amount": 1, "coin": "gp"}]', null) and not public.same_price(null, null) and not public.same_price('[]', '[]'));

-- ============ 2. The new app with this server ============
select t.is('a decimal comma costs what it says', t.buy('i-comma', '2,5 gp', '[{"amount": 2.5, "coin": "gp"}]') - 'id', '{"ok": true, "name": "Lamp", "amount": 2.5, "coin": "gp", "left": 40.5, "paid": [{"amount": 2.5, "coin": "gp", "left": 40.5}]}');
select t.is('...all the gold on one line, the rest as it was', t.purse(), '[{"name": "gp", "amount": 40.5}, {"name": "Silver", "amount": 12}, {"name": "crowns", "amount": 4}]');
select t.is('two coins are both paid', t.buy('i-two', '1 gp 5 sp', '[{"amount": 1, "coin": "gp"}, {"amount": 5, "coin": "sp"}]')->'paid', '[{"amount": 1, "coin": "gp", "left": 39.5}, {"amount": 5, "coin": "sp", "left": 7}]');
select t.is('...each from its own line', t.purse(), '[{"name": "gp", "amount": 39.5}, {"name": "Silver", "amount": 7}, {"name": "crowns", "amount": 4}]');
select t.is('"5 gp per night" is 5 gp', t.buy('i-night', '5 gp per night', '[{"amount": 5, "coin": "gp"}]')->'left', '34.5');
select t.is('...one of nine, so eight are left', t.rec('i-night')->'quantity', '8');
select t.is('a coin of the GM''s own', t.buy('i-crown', '3 crowns', '[{"amount": 3, "coin": "crowns"}]')->'left', '1');
select t.is('"0 gp 5 sp" is 5 sp', t.buy('i-zero', '0 gp 5 sp', '[{"amount": 5, "coin": "sp"}]')->'paid', '[{"amount": 5, "coin": "sp", "left": 2}]');
create table t.was as select t.purse() as purse;
select t.check('one of the two coins missing: nothing is taken, and it says which', t.buy('i-dear', '1 gp 900 sp', '[{"amount": 1, "coin": "gp"}, {"amount": 900, "coin": "sp"}]')->>'error' like '%purse has 2 sp, and this costs 1 gp, 900 sp%');
select t.is('...not even the gold', t.purse(), (select purse from t.was));
select t.check('...and the crown stays in the shop', t.rec('i-dear')->>'heldBy' = 'ent-shop');
select t.check('none left: nothing is sold', t.buy('i-none', '1 gp', '[{"amount": 1, "coin": "gp"}]')->>'error' like '%None left%' and t.buy('i-minus', '1 gp', '[{"amount": 1, "coin": "gp"}]')->>'error' like '%None left%');
select t.check('...and it stays where it was', t.rec('i-none')->>'heldBy' = 'ent-shop' and t.rec('i-none')->'quantity' = '0');
select t.check('a price that could be read two ways can''t be bought', t.buy('i-was', '2 gp (was 5 gp)', '[{"amount": 2, "coin": "gp"}]')->>'error' like '%no price to pay%');
select t.check('an app that reads the price another way buys nothing: ' || r, t.would('i-same', '1 gp', r::jsonb)->>'error' like '%reads this price another way%')
from (values ('[{"amount": 0.1, "coin": "gp"}]'), ('[{"amount": 1, "coin": "cp"}]'), ('[]'), ('[{"amount": 1, "coin": "gp"}, {"amount": 1, "coin": "cp"}]'), ('[{"amount": -1, "coin": "gp"}]')) v(r);
select t.check('nor one that sends nothing it read', t.ask($q$public.buy_item('10000000-0000-4000-8000-000000000001', 'i-same', '1 gp', null::jsonb)$q$, t.who('alice'), false)->>'error' like '%another way%');
select t.is('...while the right reading would', t.would('i-same', '1 gp', '[{"amount": 1, "coin": "Gold"}]')->'ok', 'true');
select t.check('a price the GM changed since still stops it', t.would('i-same', '0.5 gp', '[{"amount": 0.5, "coin": "gp"}]')->>'error' like '%price changed since%');
select t.is('nothing of all that touched the purse', t.purse(), (select purse from t.was));
select t.coins('[{"name": "gp", "amount": 1.0999999999999999}]') \gset
select t.is('a purse the app''s own sums left crooked comes out straight', t.buy('i-same', '1 gp', '[{"amount": 1, "coin": "gp"}]')->'left', '0.1');

-- ============ 3. An app from before, with this server ============
select t.coins('[{"name": "gp", "amount": 100}, {"name": "sp", "amount": 100}]') \gset
select t.stock('o-comma', 'Lamp', '2,5 gp'), t.stock('o-two', 'Boots', '1 gp 5 sp'), t.stock('o-night', 'Room', '5 gp per night'), t.stock('o-plain', 'Hat', '1,200 cp'), t.stock('o-was', 'Cloak', '2 gp (was 5 gp)') \gset
select t.is('a plain price buys as before, and says what that app expects', t.buy_old('i-rope', '2 gp each') - 'id', '{"ok": true, "name": "Silk Rope", "amount": 2, "coin": "gp", "left": 98, "paid": [{"amount": 2, "coin": "gp", "left": 98}]}');
select t.check('a price it would read wrongly buys nothing, and says to reload: ' || p, t.buy_old(i, p)->>'error' like '%a version behind%') from (values ('o-comma', '2,5 gp'), ('o-two', '1 gp 5 sp'), ('o-night', '5 gp per night')) v(i, p);
select t.check('one nobody can read for sure has no price', t.buy_old('o-was', '2 gp (was 5 gp)')->>'error' like '%no price to pay%');
select t.check('none left holds for it too', t.buy_old('i-none', '1 gp')->>'error' like '%None left%');
select t.is('the purse lost the rope''s 2 gp and no more', t.purse(), '[{"name": "gp", "amount": 98}, {"name": "sp", "amount": 100}]');

-- ============ 4. Who may buy ============
select t.check('the co-GM isn''t a buyer, nor someone outside the world', t.buy('i-same', '1 gp', '[{"amount": 1, "coin": "gp"}]', 'cogm')->>'error' like '%Only players%' and t.buy('i-same', '1 gp', '[{"amount": 1, "coin": "gp"}]', 'stranger')->>'error' like '%Only players%');
select t.check('signed out, neither call may be made', t.fails($q$select public.buy_item('10000000-0000-4000-8000-000000000001', 'i-same', '1 gp', '[]')$q$, null) like '%permission denied%'
  and t.fails($q$select public.buy_item('10000000-0000-4000-8000-000000000001', 'i-same', '1 gp')$q$, null) like '%permission denied%');
select t.check('nobody signed in can use the helpers, least of all hand things over', t.fails($q$select public.shop_handover('10000000-0000-4000-8000-000000000001', 'i-dear', null)$q$, t.who('alice')) like '%permission denied%'
  and t.fails($q$select public.read_price('1 gp')$q$, t.who('alice')) like '%permission denied%' and t.fails($q$select public.same_price('[]', '[]')$q$, t.who('gm')) like '%permission denied%'
  and t.fails($q$select public.price_before('1 gp')$q$, t.who('alice')) like '%permission denied%' and t.fails($q$select public.price_words('[]')$q$, t.who('alice')) like '%permission denied%');
select t.check('nothing changes but nothing (' || l.label || ')', not exists (select 1 from t.diffs d where d.label = l.label and not (false)),
  coalesce((select string_agg(d.path || ': ' || left(coalesce(d.before::text, 'none'), 150) || ' -> ' || left(coalesce(d.after::text, 'none'), 150), E'\n') from t.diffs d where d.label = l.label and not (false)), ''))
from (select label from t.snap where phase = 'before' and label not in ('functions', 'table rights')) l;
select t.check('running it again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label)) from t.snap a where a.phase = 'after';
select t.check('the functions that were there keep their arguments, rights and settings', t.v('before', 'functions') is not distinct from t.v('after', 'functions'));
\ir finish.sql
