-- Shop prices read properly, every coin of them, and nothing sold when there is none left (30 December
-- 2026; the audit's CODE-8 and CAMPAIGN-3, S6 on the owner's list). Tested by supabase/tests/shop_prices.sql
-- and latest.sql (run.sh), and tests/prices.spec.ts for the app's half. No table or index changes,
-- nothing saved is changed, and it is safe to run more than once. It needs nothing but what was live on 20
-- December 2026, and can go live before or after any other change of 30 December 2026.
--
-- "2,5 gp" cost 25 gp, "1 gp 5 sp" cost 1 gp, "5 gp per night" asked for a coin called "gp per night",
-- and an item with 0 left could still be bought. From here on:
--  - a price is read by read_price, as the app reads it (readPrices in src/purse.ts): decimal commas,
--    thousands, and every coin named. One that could be read two ways can't be bought at all;
--  - each coin is taken from its own line of the purse, and only when all of them are there;
--  - with a How many of 0 nothing is sold, whichever app asks.
--
-- It needn't go live at the same moment as the new app. A price is never taken unless the app the player
-- holds and the server agree on it:
--  - old app, old server: as today.
--  - old app, this server: the app sends only the words of the price. When the old way of reading them
--    (price_before) gives something else than the new one, nothing is sold and the player is asked to
--    reload. Every plain price ("25 gp") buys as before.
--  - new app, old server: the new call isn't there, so the app falls back to the old one, and only for a
--    price both ways read the same; for the rest it says to ask the GM.
--  - new app, this server: the app sends what it read beside the words, and a different reading stops it.

-- ---------- reading a price ----------

-- Every coin of a price as [{amount, coin}], or null when it can't be read for sure. Keep it in step with
-- readPrices in src/purse.ts, line by line; supabase/tests/prices.json is the list both are tried on.
create or replace function public.read_price(price text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  coins constant text := '(?:pp|gp|ep|sp|cp|platinum|gold|electrum|silver|copper)';
  rest text := regexp_replace(regexp_replace(coalesce(price, ''), '[\t\r\n\u00a0\u2000-\u200a\u202f\u205f\u3000]', ' ', 'g'),
    '([0-9])[ ,](?=[0-9]{3}(?![0-9]))', '\1', 'g');
  before text := substring(rest from '^[^0-9]*');
  run text;
  chunk text;
  words text[];
  stop integer;
  coin text;
  tail text;
  more text;
  result jsonb := '[]';
  all_known boolean := true;
  keys text[] := '{}';
begin
  if rest !~ '[0-9]' then
    return null;
  end if;
  -- "-5", ".5", "1/2", or a coin named first ("gp 5"): not read, so never read wrongly.
  if before ~ '[-.,+%/*\u00d7\u2010-\u2015\u2212] *$' or before ~* ('(?:^|[^a-z])' || coins || '(?: pieces?)?[ :=]*$') then
    return null;
  end if;
  rest := substr(rest, length(before) + 1);
  loop
    run := regexp_replace(substring(rest from '^[0-9][0-9.,]*'), '[.,]+$', '');
    if run !~ '^[0-9]{1,9}(?:[.,][0-9]{1,2})?$' then
      return null;
    end if;
    rest := substr(rest, length(run) + 1);
    chunk := substring(rest from '^[^0-9!-/:-@\[-`{-~\u00d7\u2010-\u2015\u2018-\u201f\u2026\u2212]*');
    words := array_remove(string_to_array(chunk, ' '), '');
    -- The first word that ends a coin's name: "5 gp per night", "2 gp each".
    stop := (select min(k) from unnest(words) with ordinality as w(x, k) where lower(x) in ('each', 'apiece', 'per', 'a', 'an', 'for', 'with', 'and', 'plus', 'or'));
    coin := array_to_string(case when stop is null then words else words[1:stop - 1] end, ' ');
    tail := case when stop is null then '' else array_to_string(words[stop:], ' ') || ' ' end || substr(rest, length(chunk) + 1);
    -- No coin named, and what follows makes it something else than a price: "5%", "10-15".
    if coin = '' and tail ~ '^ *[-%*\u00b0\u00d7\u2010-\u2015\u2212]' then
      return null;
    end if;
    all_known := all_known and coin ~* ('^' || coins || '(?: pieces?)?$');
    coin := coalesce(nullif(regexp_replace(coin, '^([a-z]+) piece$', '\1 pieces', 'i'), ''), 'gp');
    if public.coin_key(coin) = any(keys) then
      return null;
    end if;
    keys := keys || public.coin_key(coin);
    if replace(run, ',', '.')::numeric > 0 then
      result := result || jsonb_build_array(jsonb_build_object('amount', trim_scale(replace(run, ',', '.')::numeric), 'coin', coin));
    end if;
    more := substring(tail from '(?i)^[ ,;+&]*(?:(?:and|plus) +)?(?=[0-9])');
    if more is not null then
      if not all_known then
        return null;
      end if;
      rest := substr(tail, length(more) + 1);
      continue;
    end if;
    -- Something else to pay that can't be counted ("and a favour"), a choice, a range, or another price further on.
    if tail ~* '^[ ,;]*(?:[+&]|(?:and|plus|or)(?![a-z]))' or tail ~ '^ *[-\u2010-\u2015\u2212] *[0-9]' or tail ~* ('[0-9] *' || coins || '(?![a-z])') then
      return null;
    end if;
    exit;
  end loop;
  if cardinality(keys) > 1 and not all_known then
    return null;
  end if;
  return case when jsonb_array_length(result) > 0 then result end;
end $$;

-- How a price was read before this (the first number and its coin, no more): what an app from before
-- 30 December 2026 believes it costs (readPriceBefore in src/purse.ts).
create or replace function public.price_before(price text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  m text[] := regexp_match(coalesce(price, ''), '([0-9][0-9,]*(?:\.[0-9]+)?)[\u0009-\u000d \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*([a-zA-Z][a-zA-Z ]*)?');
  amount numeric := case when m is null then null else nullif(replace(m[1], ',', ''), '')::numeric end;
begin
  if amount is null or amount <= 0 then
    return null;
  end if;
  return jsonb_build_array(jsonb_build_object('amount', trim_scale(amount),
    'coin', coalesce(nullif(regexp_replace(public.app_trim(coalesce(m[2], 'gp')), '\s+(each|apiece)$', '', 'i'), ''), 'gp')));
end $$;

-- Whether two readings are the same money: each coin once, however it is spelt ("Gold", "gp"). Anything
-- that isn't a reading is not the same as anything.
create or replace function public.same_price(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(a) = 'array' and jsonb_typeof(b) = 'array' and jsonb_array_length(a) between 1 and 10
    and (select array_agg(public.coin_key(p->>'coin') || ' ' || trim_scale(case when jsonb_typeof(p->'amount') = 'number' then (p->>'amount')::numeric end) order by public.coin_key(p->>'coin')) from jsonb_array_elements(a) p)
      = (select array_agg(public.coin_key(p->>'coin') || ' ' || trim_scale(case when jsonb_typeof(p->'amount') = 'number' then (p->>'amount')::numeric end) order by public.coin_key(p->>'coin')) from jsonb_array_elements(b) p), false)
$$;
-- "1 gp, 5 sp"
create or replace function public.price_words(price jsonb) returns text
language sql immutable set search_path = '' as $$
  select string_agg((p->>'amount') || ' ' || (p->>'coin'), ', ' order by k) from jsonb_array_elements(price) with ordinality as pl(p, k)
$$;
revoke execute on function public.read_price(text), public.price_before(text), public.same_price(jsonb, jsonb), public.price_words(jsonb) from public, anon, authenticated;

-- ---------- handing the item over ----------

-- One of the item goes to the party's stash, seen by players: one of a stack becomes an item of its own,
-- the last one goes as it is. Gives the id of what the party now has. As buy_item did it itself since
-- 20261210000000_players_shop.sql. 20261230150001_shop_piles.sql makes piles of it; when that is live
-- already, it stays.
do $do$
begin
  if to_regprocedure('public.shop_handover(uuid, text, uuid)') is null then
    execute $def$
create function public.shop_handover(wid uuid, eid text, me uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  item jsonb;
  many numeric;
  bought text := eid;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select r.data into item from public.records r where r.world_id = wid and r.table_name = 'entities' and r.id = eid and not r.deleted for update;
  many := case when jsonb_typeof(item->'quantity') = 'number' then (item->>'quantity')::numeric else 1 end;
  if many > 1 then
    bought := gen_random_uuid()::text;
    insert into public.records (world_id, table_name, id, data, deleted, updated_by)
      values (wid, 'entities', bought, (item - 'quantity' - 'revealedTo' - 'revealAt')
        || jsonb_build_object('id', bought, 'heldBy', 'party', 'visibility', 'players', 'createdAt', now_ms, 'updatedAt', now_ms), false, me);
    update public.records r
      set data = case when many - 1 = 1 then r.data - 'quantity' else r.data || jsonb_build_object('quantity', many - 1) end
          || jsonb_build_object('updatedAt', now_ms), updated_by = me
      where r.world_id = wid and r.table_name = 'entities' and r.id = eid;
  else
    update public.records r set data = (r.data - 'revealedTo' - 'revealAt') || jsonb_build_object('heldBy', 'party', 'visibility', 'players', 'updatedAt', now_ms), updated_by = me
      where r.world_id = wid and r.table_name = 'entities' and r.id = eid;
  end if;
  return bought;
end $$
$def$;
  end if;
end $do$;
revoke execute on function public.shop_handover(uuid, text, uuid) from public, anon, authenticated;

-- ---------- a player buys from an open shop ----------

-- As in 20261210000000_players_shop.sql, with what the header says. `price` is the price as the player saw
-- it (if the GM changed it since, nothing happens and they are told) and `reading` what their app read in
-- it, [{amount, coin}]: unless the server reads the same, nothing happens either. Gives what it cost coin
-- by coin in "paid" (amount, coin, and what that line of the purse has left); "amount", "coin" and "left"
-- are its first coin, for older copies of the app.
create or replace function public.buy_item(wid uuid, eid text, price text, reading jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  item jsonb;
  shop jsonb;
  w jsonb;
  shown text;
  cost jsonb;
  c jsonb;
  have numeric;
  purse jsonb;
  paid jsonb := '[]';
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  bought text;
begin
  if me is null or not exists (select 1 from public.world_members wm where wm.world_id = wid and wm.user_id = me and wm.role = 'player') then
    raise exception 'Only players in this world can buy from its shops.';
  end if;
  select r.data into item from public.records r
    where r.world_id = wid and r.table_name = 'entities' and r.id = eid and not r.deleted and r.data is not null
    for update;
  if item is null or item->>'type' is distinct from 'item' or coalesce(item->>'template', '') = 'true' or not public.entity_visible_to(item, me) then
    raise exception 'That isn’t for sale any more.';
  end if;
  select r.data into shop from public.records r
    where r.world_id = wid and r.table_name = 'entities' and r.id = item->>'heldBy' and not r.deleted and r.data is not null;
  if shop is null or shop->>'type' is distinct from 'shop' or coalesce(shop->>'template', '') = 'true' or not public.entity_visible_to(shop, me) then
    raise exception 'That isn’t for sale any more.';
  end if;
  if coalesce(shop->>'shopOpen', '') <> 'true' then
    raise exception 'This shop isn’t open for buying. Ask your GM for it instead.';
  end if;
  if jsonb_typeof(item->'quantity') = 'number' and (item->>'quantity')::numeric <= 0 then
    raise exception 'None left. The last one has gone.';
  end if;
  shown := public.item_price(item);
  if shown is distinct from public.app_trim(coalesce(price, '')) then
    raise exception 'The price changed since you looked. Have another look.';
  end if;
  cost := public.read_price(shown);
  if cost is null then
    raise exception 'This has no price to pay. Ask your GM for it instead.';
  end if;
  if not public.same_price(cost, reading) then
    raise exception 'Your app reads this price another way, so nothing was bought. Reload the app, then try again, or ask your GM for it.';
  end if;
  select r.data into w from public.records r
    where r.world_id = wid and r.table_name = 'worlds' and r.id = wid::text and not r.deleted
    for update;
  purse := case when jsonb_typeof(w->'partyCoin') = 'array' then w->'partyCoin' else '[]'::jsonb end;
  for c in select p from jsonb_array_elements(cost) with ordinality as pl(p, k) order by k loop
    -- Everything the purse has of that coin, on however many lines, to two places as the app keeps it.
    select round(coalesce(sum(case when jsonb_typeof(l->'amount') = 'number' then (l->>'amount')::numeric else 0 end), 0), 2) into have
      from jsonb_array_elements(purse) l
      where jsonb_typeof(l) = 'object' and public.coin_key(l->>'name') = public.coin_key(c->>'coin');
    if have < (c->>'amount')::numeric then
      raise exception 'The party’s purse has % %, and this costs %.', trim_scale(have), c->>'coin', public.price_words(cost);
    end if;
    have := trim_scale(have - (c->>'amount')::numeric);
    -- The purse with that coin on one line (its first), less the price; every other line as it was.
    select coalesce(jsonb_agg(case when jsonb_typeof(l) = 'object' and public.coin_key(l->>'name') = public.coin_key(c->>'coin') then l || jsonb_build_object('amount', have) else l end order by k), '[]'::jsonb)
      into purse
      from jsonb_array_elements(purse) with ordinality as cl(l, k)
      where not (jsonb_typeof(l) = 'object' and public.coin_key(l->>'name') = public.coin_key(c->>'coin')
        and k > (select min(k2) from jsonb_array_elements(purse) with ordinality as c2(x, k2)
                 where jsonb_typeof(x) = 'object' and public.coin_key(x->>'name') = public.coin_key(c->>'coin')));
    paid := paid || jsonb_build_array(c || jsonb_build_object('left', have));
  end loop;
  update public.records r set data = r.data || jsonb_build_object('partyCoin', purse, 'updatedAt', now_ms), updated_by = me
    where r.world_id = wid and r.table_name = 'worlds' and r.id = wid::text;
  bought := public.shop_handover(wid, eid, me);
  return jsonb_build_object('ok', true, 'id', bought, 'name', item->>'name', 'amount', paid->0->'amount', 'coin', paid->0->'coin', 'left', paid->0->'left', 'paid', paid);
end $$;
revoke execute on function public.buy_item(uuid, text, text, jsonb) from public, anon;
grant execute on function public.buy_item(uuid, text, text, jsonb) to authenticated;

-- The call apps from before 30 December 2026 make, with the words of the price alone. They read it the old
-- way, so it buys only when that is what it costs; the rest of the checks are the newer call's own.
create or replace function public.buy_item(wid uuid, eid text, price text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if public.read_price(price) is not null and not public.same_price(public.read_price(price), public.price_before(price)) then
    raise exception 'Your app is a version behind and would read this price wrongly, so nothing was bought. Reload the app, then buy it.';
  end if;
  return public.buy_item(wid, eid, price, public.read_price(price));
end $$;
revoke execute on function public.buy_item(uuid, text, text) from public, anon;
grant execute on function public.buy_item(uuid, text, text) to authenticated;
