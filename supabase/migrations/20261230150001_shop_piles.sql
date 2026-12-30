-- Buying two of the same makes one pile of two (30 December 2026; the audit's LIVE-10, S15 on the owner's
-- list). Tested by supabase/tests/shop_piles.sql and latest.sql (run.sh). No table or index changes,
-- nothing saved is changed, and it is safe to run more than once. It needs nothing but what was live on 20
-- December 2026, can go live before or after any other change of 30 December 2026, and needs no new
-- version of the app: a pile is a page with a "How many", as the app already draws it.
--
-- Each one a player bought from a stack became a page of its own, so two lanterns were two pages called
-- Lantern. From here on the second joins the first. Two things are never put together because they share a
-- name; one joins a pile only when all of this holds:
--  - the pile is the party's own, of this very shop item: the first one bought gets an id worked out from
--    the shop item's (party_pile_id), so the pile is found by where it came from, not by what it is called;
--  - nothing on it has been changed since (its name, text, details, picture, GM notes…), on either side. A
--    lantern the GM made special, or one bought at another price, stays apart, and a new pile begins;
--  - it is still in the party's stash. One that was given to a character stays theirs alone.
-- The last one of a stack still goes to the party as it is, unless there is a pile for it to join: then the
-- shop's page stays with a How many of 0 ("None left"), so the GM can fill it up again and no link breaks.

-- The id of the n-th pile the party makes of a shop item (n from 0).
create or replace function public.party_pile_id(eid text, n integer) returns text
language sql immutable set search_path = '' as $$
  select md5('party pile ' || n || ' of ' || eid)::uuid::text
$$;
revoke execute on function public.party_pile_id(text, integer) from public, anon, authenticated;

-- What makes two copies of an item the same thing: everything on the page but where it is, how many there
-- are, who sees it and when it was made or touched.
create or replace function public.item_itself(item jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(item - 'id' - 'quantity' - 'heldBy' - 'visibility' - 'revealedTo' - 'revealAt' - 'createdAt' - 'updatedAt')
$$;
revoke execute on function public.item_itself(jsonb) from public, anon, authenticated;

-- One of the item goes to the party's stash, seen by players. Gives the id of what the party now has.
-- (20261230140001_shop_prices.sql has this too, without the piles; whichever goes live last, this one stays.)
create or replace function public.shop_handover(wid uuid, eid text, me uuid) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  item jsonb;
  many numeric;
  pile public.records;
  fresh text;
  n integer;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select r.data into item from public.records r where r.world_id = wid and r.table_name = 'entities' and r.id = eid and not r.deleted for update;
  many := case when jsonb_typeof(item->'quantity') = 'number' then (item->>'quantity')::numeric else 1 end;
  -- The party's pile of this item, and the first id free for a new one. A pile that was changed, given away
  -- or deleted keeps its id and is passed over (100 of them, and the next one gets an id of its own).
  for n in 0 .. 99 loop
    select * into pile from public.records r where r.table_name = 'entities' and r.id = public.party_pile_id(eid, n) for update;
    if not found then
      fresh := public.party_pile_id(eid, n);
      exit;
    end if;
    exit when pile.world_id = wid and not pile.deleted and pile.data->>'heldBy' = 'party' and pile.data->>'visibility' = 'players'
      and public.item_itself(pile.data) = public.item_itself(item);
    pile := null;
  end loop;
  if pile.id is not null then
    update public.records r
      set data = r.data || jsonb_build_object('quantity', (case when jsonb_typeof(r.data->'quantity') = 'number' then greatest((r.data->>'quantity')::numeric, 0) else 1 end) + 1, 'updatedAt', now_ms), updated_by = me
      where r.world_id = wid and r.table_name = 'entities' and r.id = pile.id;
    update public.records r
      set data = case when many - 1 = 1 then r.data - 'quantity' else r.data || jsonb_build_object('quantity', greatest(many - 1, 0)) end
          || jsonb_build_object('updatedAt', now_ms), updated_by = me
      where r.world_id = wid and r.table_name = 'entities' and r.id = eid;
    return pile.id;
  end if;
  if many > 1 then
    fresh := coalesce(fresh, gen_random_uuid()::text);
    insert into public.records (world_id, table_name, id, data, deleted, updated_by)
      values (wid, 'entities', fresh, (item - 'quantity' - 'revealedTo' - 'revealAt')
        || jsonb_build_object('id', fresh, 'heldBy', 'party', 'visibility', 'players', 'createdAt', now_ms, 'updatedAt', now_ms), false, me);
    update public.records r
      set data = case when many - 1 = 1 then r.data - 'quantity' else r.data || jsonb_build_object('quantity', many - 1) end
          || jsonb_build_object('updatedAt', now_ms), updated_by = me
      where r.world_id = wid and r.table_name = 'entities' and r.id = eid;
    return fresh;
  end if;
  update public.records r set data = (r.data - 'revealedTo' - 'revealAt') || jsonb_build_object('heldBy', 'party', 'visibility', 'players', 'updatedAt', now_ms), updated_by = me
    where r.world_id = wid and r.table_name = 'entities' and r.id = eid;
  return eid;
end $$;
revoke execute on function public.shop_handover(uuid, text, uuid) from public, anon, authenticated;

-- The buying itself calls shop_handover once 20261230140001_shop_prices.sql is live. Until then it does
-- the handing over in its own words, so here they make way for the call, and an item with none left (this
-- change leaves such ones) is refused.
do $do$
declare
  src text := pg_get_functiondef('public.buy_item(uuid, text, text)'::regprocedure);
  a integer;
  b integer;
  before_shown constant text := $a$  shown := public.item_price(item);
$a$;
begin
  if to_regprocedure('public.buy_item(uuid, text, text, jsonb)') is not null or strpos(src, 'shop_handover') > 0 then
    return;
  end if;
  a := strpos(src, $a$  many := case when jsonb_typeof(item->'quantity')$a$);
  b := strpos(src, $a$  return jsonb_build_object('ok', true, 'id', bought$a$);
  if a = 0 or b <= a or strpos(src, before_shown) = 0 then
    raise exception 'buy_item isn''t as this change expects. Nothing was changed.';
  end if;
  src := left(src, a - 1) || $b$  -- 20261230150001: into the party's pile of this item, when there is one.
  bought := public.shop_handover(wid, eid, me);
$b$ || substr(src, b);
  src := replace(src, before_shown, $b$  -- 20261230150001: none left, nothing sold.
  if jsonb_typeof(item->'quantity') = 'number' and (item->>'quantity')::numeric <= 0 then
    raise exception 'None left. The last one has gone.';
  end if;
$b$ || before_shown);
  execute src;
end $do$;
