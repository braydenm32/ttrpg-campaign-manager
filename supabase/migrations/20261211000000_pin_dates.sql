-- Private pin dates (11 December 2026). Tested by supabase/tests/pin_dates.sql and latest.sql (run.sh).
-- No table or index changes, nothing is deleted, and it is safe to run more than once. Run it after
-- 20261210000000_players_shop.sql: player_view below is that one with one part changed.
--
-- Until now a pin players could see went to them whole, with every date on it: the day it appears, the
-- day it is gone, and each later spot or shape, also the ones still to come. From here on:
--  - players (and readers of a public wiki link) get nothing dated after today in the world: a pin
--    that isn't on the map yet is not sent, the day one will be gone is left off, and so is a later
--    spot. A day that has come is sent as before. A world with no date set for today has no "later",
--    so everything goes as before; a today that can't be read keeps every dated thing back.
--  - the GM can mark a date or a later spot Private (Pin.sinceGm, Pin.untilGm, a stage's gm): players
--    never get it, whenever it is. A pin with a Private first day looks to them as if it was always
--    there, one with a Private last day as if it still is, and a Private later spot never happened.
-- Dates are compared as the app compares them (src/mapTime.ts): a year alone is the whole year, a
-- month alone the whole month, and a month the calendar doesn't have counts as the year.

-- ---------- a pin's dates ----------

-- A date on a pin as the app reads it (cleanWhen): {year, month?, day?}, or null when it can't be read.
-- A number too big to be a year, a month or a day is not one (and sums on it could fail: nothing here
-- may ever raise, or a world would stop reaching its players).
create or replace function public.pin_when(w jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(w) = 'object' and jsonb_typeof(w->'year') = 'number' and abs((w->>'year')::numeric) < 1e15 then
    jsonb_build_object('year', floor((w->>'year')::numeric + 0.5))
    || case when jsonb_typeof(w->'month') = 'number' and (w->>'month')::numeric >= 0 and (w->>'month')::numeric < 1e6 then
         jsonb_build_object('month', floor((w->>'month')::numeric))
         || case when jsonb_typeof(w->'day') = 'number' and (w->>'day')::numeric >= 1 and (w->>'day')::numeric < 1e6
              then jsonb_build_object('day', floor((w->>'day')::numeric)) else '{}'::jsonb end
       else '{}'::jsonb end
  end
$$;
revoke execute on function public.pin_when(jsonb) from public, anon, authenticated;

-- The first day a date covers, as (year, month, day) to compare with today. `months` is how many
-- months the calendar has: a month past that counts as the whole year, as in the app (startOf).
create or replace function public.pin_when_key(w jsonb, months integer) returns numeric[]
language sql immutable set search_path = '' as $$
  select case when w ? 'month' and (w->>'month')::numeric < months
    then array[(w->>'year')::numeric, (w->>'month')::numeric, coalesce((w->>'day')::numeric, 1)]
    else array[(w->>'year')::numeric, 0, 1] end
$$;
revoke execute on function public.pin_when_key(jsonb, integer) from public, anon, authenticated;

-- Whether the GM marked something Private (Pin.sinceGm, Pin.untilGm, a stage's gm). The app writes
-- true or nothing; anything else that isn't a plain no counts as Private, so an odd mark keeps back.
create or replace function public.pin_mark(m jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select m is not null and m not in ('false'::jsonb, 'null'::jsonb)
$$;
revoke execute on function public.pin_mark(jsonb) from public, anon, authenticated;

-- A pin as players may have it, or null when it isn't on the map yet. `cal` is the world's calendar.
create or replace function public.player_pin(pin jsonb, cal jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  today jsonb := case when jsonb_typeof(cal) = 'object' then cal->'today' end;
  -- The world has a today (the app: calendar.today is set). Without one nothing counts as later.
  dated boolean := today is not null and jsonb_typeof(today) <> 'null';
  -- Today as (year, month, day); null when it is there but can't be read, and then everything dated stays back.
  tkey numeric[] := case when jsonb_typeof(today) = 'object' and jsonb_typeof(today->'year') = 'number'
      and jsonb_typeof(today->'month') = 'number' and jsonb_typeof(today->'day') = 'number'
    then array[(today->>'year')::numeric, (today->>'month')::numeric, (today->>'day')::numeric] end;
  months integer := case when jsonb_typeof(cal) = 'object' and jsonb_typeof(cal->'months') = 'array' then jsonb_array_length(cal->'months') else 0 end;
  since jsonb := public.pin_when(pin->'since');
  until jsonb := public.pin_when(pin->'until');
  passed boolean;
  stages jsonb;
  result jsonb := pin - 'since' - 'until' - 'stages' - 'sinceGm' - 'untilGm';
begin
  -- Not on the map yet (its first day is after today): players don't get it at all, Private day or not.
  if since is not null and dated and (tkey is null or not public.pin_when_key(since, months) <= tkey) then
    return null;
  end if;
  if since is not null and not public.pin_mark(pin->'sinceGm') then
    result := result || jsonb_build_object('since', since);
  end if;
  -- Its last day, only once that day is wholly behind today (endOf in the app: a year alone lasts to
  -- the end of the year, a month alone to the end of the month).
  if until is not null and not public.pin_mark(pin->'untilGm') then
    passed := case
      when not dated then true
      when tkey is null then false
      when not (until ? 'month' and (until->>'month')::numeric < months) then (until->>'year')::numeric < tkey[1]
      when not until ? 'day' then array[(until->>'year')::numeric, (until->>'month')::numeric] < tkey[1:2]
      else public.pin_when_key(until, months) < tkey end;
    if passed then
      result := result || jsonb_build_object('until', until);
    end if;
  end if;
  -- Its later spots and shapes: the ones that have come and aren't Private, each rebuilt from its date
  -- and its place, so nothing else kept on one can go along.
  if jsonb_typeof(pin->'stages') = 'array' then
    select jsonb_agg(
        jsonb_build_object('at', public.pin_when(s->'at'))
        || case when jsonb_typeof(s->'position') = 'array' then jsonb_build_object('position', s->'position') else '{}'::jsonb end
        || case when jsonb_typeof(s->'points') = 'array' then jsonb_build_object('points', s->'points') else '{}'::jsonb end
        order by k)
      into stages
    from jsonb_array_elements(pin->'stages') with ordinality as sl(s, k)
    where jsonb_typeof(s) = 'object' and public.pin_when(s->'at') is not null
      and not public.pin_mark(s->'gm')
      and (not dated or (tkey is not null and public.pin_when_key(public.pin_when(s->'at'), months) <= tkey));
    if stages is not null then
      result := result || jsonb_build_object('stages', stages);
    end if;
  end if;
  return result;
end $$;
revoke execute on function public.player_pin(jsonb, jsonb) from public, anon, authenticated;

-- ---------- what players receive ----------
-- As in 20261210000000_players_shop.sql, but for the pins (marked 20261211000000 below).

create or replace function public.player_view(wid uuid, viewer uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  names text[] := case when viewer is null then '{}'::text[] else public.viewer_names(wid, viewer) end;
begin
  with live as (
    select table_name, id, data from public.records where world_id = wid and not deleted and data is not null
  ),
  wrow as (select data from live where table_name = 'worlds' and id = wid::text),
  -- A campaign the GM keeps hidden (one they're planning, say) and its sessions stay GM-only.
  camps as (select id, data from live where table_name = 'campaigns' and coalesce(data->>'visibility', 'players') = 'players'),
  -- Templates are the GM's starting points, never pages players should see.
  ents as (
    select id, data from live
    where table_name = 'entities' and public.entity_visible_to(data, viewer) and coalesce(data->>'template', '') <> 'true'
  ),
  -- >>> 20261107000000 (VIS-1): the names of the pages this viewer gets, as links are matched.
  pagenames as (
    select coalesce(array_agg(lower(public.app_trim(data->>'name'))), '{}'::text[]) as page_names from ents
  ),
  -- <<< 20261107000000
  -- >>> 20261130000000 (GAP-3): the names of random tables this viewer doesn't get (and no table they do
  -- get shares), so "{Secret table}" inside a line they can read becomes "something".
  hiddentables as (
    select coalesce(array_agg(distinct lower(public.app_trim(coalesce(data->>'name', '')))), '{}'::text[]) as names from live
    where table_name = 'entities' and data->>'type' = 'table' and id not in (select id from ents)
      and lower(public.app_trim(coalesce(data->>'name', ''))) not in (
        select lower(public.app_trim(coalesce(data->>'name', ''))) from ents where data->>'type' = 'table')
  ),
  -- <<< 20261130000000
  -- A fogged map only goes out once its fogged picture exists.
  maps as (
    select id, data from live
    where table_name = 'maps' and data->>'visibility' = 'players'
      and (coalesce(data->'fog'->>'on', '') <> 'true' or coalesce(data->'fog'->>'imageId', '') <> '')
  ),
  -- The picture players get: the fogged one, or else a drawn map's players' copy (without its secrets), or else the map.
  mapimg as (
    select case when coalesce(data->'fog'->>'on', '') = 'true' then data->'fog'->>'imageId'
      else coalesce(nullif(data->>'playerImageId', ''), data->>'imageId') end as img from maps
  ),
  -- Pictures that are never sent (visible maps or not): the clean picture of a fogged map, the GM's copy
  -- of a map with secrets on it, and the players' copy of a fogged one (it has no fog on it).
  fogged as (
    select data->>'imageId' as img from live
    where table_name = 'maps' and data->>'imageId' is not null
      and (coalesce(data->'fog'->>'on', '') = 'true' or coalesce(data->>'playerImageId', '') <> '')
    union all
    select data->>'playerImageId' from live
    where table_name = 'maps' and coalesce(data->'fog'->>'on', '') = 'true' and coalesce(data->>'playerImageId', '') <> ''
  ),
  -- >>> 20261201000000 (A6): something shown to some players only (showingFor, with its "to" list of
  -- user ids) is, for those players, what's on screen; nobody else gets it, or the list.
  onscreen as (
    select case
      when viewer is not null and jsonb_typeof(data->'showingFor') = 'object' and jsonb_typeof(data->'showingFor'->'to') = 'array'
        and data->'showingFor'->'to' ? viewer::text then (data->'showingFor') - 'to'
      else data->'showing' end as s
    from wrow
  ),
  -- <<< 20261201000000
  -- What the GM shows at the table, now and earlier (handouts), goes to joined players only, never to a public wiki link.
  shown as (
    select (select s->>'assetId' from onscreen where s->>'kind' = 'image' and viewer is not null) as img
  ),
  -- A handout with a "reveal on" date stays back until then.
  -- >>> 20261201000000 (A6): a handout shown to some players only goes to them, without the list of who.
  handouts as (
    select h - 'to' as h from wrow, jsonb_array_elements(case when jsonb_typeof(data->'handouts') = 'array' and viewer is not null then data->'handouts' else '[]'::jsonb end) h
    where (not (h ? 'revealAt') or public.reveal_due(h))
      and (not (h ? 'to') or (jsonb_typeof(h->'to') = 'array' and h->'to' ? viewer::text))
  ),
  -- <<< 20261201000000
  handimg as (
    select h->>'assetId' as img from handouts where h->>'kind' = 'image' and h->>'assetId' is not null
  ),
  ses as (
    select id, data from live
    where table_name = 'sessions' and data->>'visibility' = 'players' and data->>'campaignId' in (select id from camps)
  ),
  -- >>> 20261211000000: a pin goes out as players may know it (player_pin): nothing dated after today
  -- in the world, and no date or later spot the GM marked Private. One not on the map yet stays back.
  pins as (
    select id, data from (
      select p.id, public.player_pin(p.data, (select data->'calendar' from wrow)) as data
      from live p join maps m on m.id = p.data->>'mapId'
      where p.table_name = 'pins' and p.data->>'visibility' = 'players' and public.fog_pin_revealed(m.data->'fog', p.data)
    ) dated
    where data is not null
  ),
  -- <<< 20261211000000
  -- Pictures placed in the text ("![…](asset:<id>)"), counted only from what players actually receive,
  -- including a map pin's note. Only text the GM writes counts: a player's own write-up (playerBody)
  -- could otherwise name any picture whose id they know and have it sent. A picture there still goes
  -- out when the picture itself is marked for players (the first test in "assets" below).
  inline as (
    select (regexp_matches(t, 'asset:([0-9a-fA-F-]{36})', 'g'))[1] as img
    from (
      select public.player_text(data->>'body', names) as t from ents
      union all select public.player_text(data->>'recap', names) from ses
      union all select public.player_text(data->>'note', names) from pins
    ) texts
  ),
  assets as (
    select id, data from live a where a.table_name = 'assets' and (
      a.data->>'visibility' = 'players'
      or a.id = (select data->>'coverId' from wrow)
      or a.id in (select data->>'imageId' from ents where data->>'imageId' is not null)
      or a.id in (select img from mapimg where img is not null)
      or a.id = (select img from shown)
      or a.id in (select img from handimg)
      or a.id in (select img from inline)
    ) and a.id not in (select img from fogged)
  )
  -- >>> 20261107000000 (VIS-1): every text players read goes through player_links(…, (select page_names from pagenames)).
  select jsonb_build_object(
    'worldId', wid,
    -- A public wiki link gets no safety tools (lines and veils are for the table), nothing shown and no handouts.
    -- The GM screen (pinned pages, saved rolls) is the GM's own.
    -- >>> 20261130000000 (GAP-4): the party table's columns are the GM's own (they can name GM-only
    -- details), and only the page types of pages this viewer gets go out (a type's name can be a secret).
    -- >>> 20261203000000 (SRV-5): the spread goes only to joined players, with only the handouts they get.
    'world', (select (data - 'gmNotes' - 'gmScreen' - 'showing' - 'showingFor' - 'handouts' - 'ages' - 'partyFields' - 'customTypes' - 'spread' - case when viewer is null then 'safety' else '' end)
        || case when viewer is not null and jsonb_typeof(data->'spread') = 'object' then coalesce((
            select jsonb_build_object('spread', (data->'spread') || jsonb_build_object('items', jsonb_agg(i order by k)))
            from jsonb_array_elements(case when jsonb_typeof(data->'spread'->'items') = 'array' then data->'spread'->'items' else '[]'::jsonb end) with ordinality as il(i, k)
            where i->>'handoutId' in (select h->>'id' from handouts
              where h->>'kind' = 'text'
                or (h->>'kind' = 'page' and h->>'entityId' in (select id from ents))
                or (h->>'kind' = 'image' and h->>'assetId' in (select id from assets)))
            having count(*) > 0), '{}'::jsonb) else '{}'::jsonb end
        -- <<< 20261203000000
        || case when data ? 'customTypes' then jsonb_build_object('customTypes', coalesce((
            select jsonb_agg(c order by k)
            from jsonb_array_elements(case when jsonb_typeof(data->'customTypes') = 'array' then data->'customTypes' else '[]'::jsonb end) with ordinality as cl(c, k)
            where exists (select 1 from ents e where e.data->>'type' = 'custom' and e.data->>'customType' = c->>'id')
          ), '[]'::jsonb)) else '{}'::jsonb end
        -- <<< 20261130000000
        -- >>> 20261107000000 (VIS-3): only the ages that hold an event this viewer gets, as the timeline shows them.
        || case when data ? 'ages' then jsonb_build_object('ages', coalesce((
            select jsonb_agg(a order by k)
            from jsonb_array_elements(case when jsonb_typeof(data->'ages') = 'array' then data->'ages' else '[]'::jsonb end) with ordinality as al(a, k)
            where exists (select 1 from ents e where e.data->>'type' = 'event' and coalesce(e.data->>'eventEra', '') <> 'campaign' and e.data->>'eventAge' = a->>'id')
          ), '[]'::jsonb)) else '{}'::jsonb end
        -- >>> 20261107000000 (VIS-1): the world's description.
        || case when jsonb_typeof(data->'description') = 'string'
            then jsonb_build_object('description', public.player_links(data->>'description', (select page_names from pagenames))) else '{}'::jsonb end
        -- >>> 20261201000000 (A6): what's on screen for this viewer (onscreen), not always the world's showing.
        || jsonb_build_object('showing', (select
        case
          when viewer is null or jsonb_typeof(s) is distinct from 'object' then 'null'::jsonb
          -- >>> 20261107000000 (SHOW-1): a picture only when the viewer gets that picture.
          when s->>'kind' = 'image' then
            case when s->>'assetId' in (select id from assets) then s else 'null'::jsonb end
          when s->>'kind' = 'page' and s->>'entityId' in (select id from ents) then s
          when s->>'kind' = 'text' then s || jsonb_build_object('text',
            public.player_links(public.player_text(s->>'text', names), (select page_names from pagenames)))
          else 'null'::jsonb
        end from onscreen),
        -- <<< 20261201000000
        'handouts', coalesce((select jsonb_agg(case
            when h->>'kind' = 'text' then h || jsonb_build_object('text', public.player_links(public.player_text(h->>'text', names), (select page_names from pagenames)))
            else h end)
          from handouts
          where h->>'kind' = 'text'
            or (h->>'kind' = 'page' and h->>'entityId' in (select id from ents))
            or (h->>'kind' = 'image' and h->>'assetId' in (select id from assets))), '[]'::jsonb)) from wrow),
    -- Session dates are for the table, not for a public wiki link.
    -- The story so far without secret passages.
    'campaigns', coalesce((select jsonb_agg((case when viewer is null then data - 'schedule' - 'booked' else data end)
        || case when data ? 'storySoFar' then jsonb_build_object('storySoFar',
            public.player_links(public.player_text(data->>'storySoFar', names), (select page_names from pagenames))) else '{}'::jsonb end) from camps), '[]'::jsonb),
    'entities', coalesce((select jsonb_agg(
        -- Nicknames and GM tags are the GM's own; details ticked "GM only" are left out, and so is a detail
        -- that links to a page this viewer doesn't get.
        -- >>> 20261210000000: "hooks" goes out rebuilt below; the "updated" time is when the page was made.
        (data - 'revealedTo' - 'aliases' - 'gmTags' - 'revealAt' - 'hooks') || jsonb_build_object(
          'updatedAt', coalesce(data->'createdAt', data->'updatedAt'),
        -- <<< 20261210000000
          'fields', coalesce((select jsonb_agg(case when jsonb_typeof(f->'value') = 'string'
                then f || jsonb_build_object('value', public.player_links(f->>'value', (select page_names from pagenames))) else f end)
            from jsonb_array_elements(case when jsonb_typeof(data->'fields') = 'array' then data->'fields' else '[]'::jsonb end) f
            where coalesce(f->>'gm', '') <> 'true'
              -- >>> 20261209000000: a detail that links to a page (the page's id in "to") only when the viewer gets that page.
              and (coalesce(f->>'to', '') = '' or f->>'to' in (select id from ents))), '[]'::jsonb),
              -- <<< 20261209000000
          'gmNotes', '',
          -- Pages revealed only to this viewer arrive as ordinary revealed pages, flagged so the app can say so.
          'visibility', 'players',
          'secretForYou', data->>'visibility' <> 'players' and not public.reveal_due(data),
          'body', public.player_links(public.player_text(data->>'body', names), (select page_names from pagenames)),
          'playerBody', case when data ? 'playerBody'
            then to_jsonb(public.player_links(public.player_text(data->>'playerBody', names), (select page_names from pagenames))) else 'null'::jsonb end,
          'parentId', case when data->>'parentId' in (select id from ents) then data->'parentId' else 'null'::jsonb end,
          'imageId', case when data->>'imageId' in (select id from assets) then data->'imageId' else 'null'::jsonb end,
          -- Who carries an item: the party, or a character the viewer can see.
          'heldBy', case when data->>'heldBy' = 'party' or data->>'heldBy' in (select id from ents) then data->'heldBy' else 'null'::jsonb end,
          -- A character's status (dead, missing...) only when the GM ticked "Players know this".
          'status', case when coalesce(data->>'statusKnown', '') = 'true' then coalesce(data->'status', 'null'::jsonb) else 'null'::jsonb end,
          -- Links and clocks only when the GM ticked "Players know", and links only to pages the viewer can see.
          -- A link's note loses its secret passages, like every other text.
          'relations', coalesce((select jsonb_agg(case when r ? 'note' then r || jsonb_build_object('note',
                public.player_links(public.player_text(r->>'note', names), (select page_names from pagenames))) else r end) from jsonb_array_elements(
              case when jsonb_typeof(data->'relations') = 'array' then data->'relations' else '[]'::jsonb end) r
            where r->>'known' = 'true' and r->>'to' in (select id from ents)), '[]'::jsonb),
          'clocks', coalesce((select jsonb_agg(c) from jsonb_array_elements(
              case when jsonb_typeof(data->'clocks') = 'array' then data->'clocks' else '[]'::jsonb end) c
            where c->>'known' = 'true'), '[]'::jsonb),
          -- A quest's steps and rewards only once the GM shows them, and a reward's item only if the viewer can see it.
          'objectives', coalesce((select jsonb_agg(o || jsonb_build_object('text', public.player_links(public.player_text(o->>'text', names), (select page_names from pagenames))))
            from jsonb_array_elements(case when jsonb_typeof(data->'objectives') = 'array' then data->'objectives' else '[]'::jsonb end) o
            where o->>'known' = 'true'), '[]'::jsonb),
          'rewards', coalesce((select jsonb_agg(w || jsonb_build_object(
                'text', public.player_links(public.player_text(w->>'text', names), (select page_names from pagenames)),
                'itemId', case when w->>'itemId' in (select id from ents) then w->'itemId' else 'null'::jsonb end))
            from jsonb_array_elements(case when jsonb_typeof(data->'rewards') = 'array' then data->'rewards' else '[]'::jsonb end) w
            where w->>'known' = 'true'), '[]'::jsonb)
        )
        -- >>> 20261210000000: a player character's wants and hooks that players know (src/wants.ts; the
        -- GM's own are in gmScreen, never on the page), rebuilt from their safe parts, each line like every
        -- other text: no secret passages, no names of pages the viewer doesn't get, none left empty.
        || case when jsonb_typeof(data->'hooks') = 'array' then jsonb_build_object('hooks', coalesce((
            select jsonb_agg(jsonb_build_object('id', h->>'id', 'text', t, 'at', case when jsonb_typeof(h->'at') = 'number' then h->'at' else '0'::jsonb end)
                || case when h->>'done' = 'true' then jsonb_build_object('done', true) else '{}'::jsonb end order by k)
            from (
              select h, k, public.player_links(public.player_text(h->>'text', names), (select page_names from pagenames)) as t
              from jsonb_array_elements(data->'hooks') with ordinality as hl(h, k)
              where jsonb_typeof(h) = 'object' and jsonb_typeof(h->'text') = 'string'
            ) kept where public.app_trim(t) <> ''), '[]'::jsonb))
          else '{}'::jsonb end
        -- <<< 20261210000000
        -- >>> 20261107000000 (VIS-1): the one-line summary.
        || case when jsonb_typeof(data->'summary') = 'string'
            then jsonb_build_object('summary', public.player_links(data->>'summary', (select page_names from pagenames))) else '{}'::jsonb end
        -- A random table's lines: no "#" notes, no secret passages, and no line left empty by them.
        -- >>> 20261107000000 (VIS-6): trimmed the way the app trims them (src/tables.tsx).
        || case when jsonb_typeof(data->'entries') = 'array' then jsonb_build_object('entries', coalesce((
            select jsonb_agg(t order by n) from (
              -- >>> 20261130000000 (GAP-3): no names of tables the viewer doesn't get.
              select public.player_table_refs(public.player_links(public.player_text(x, names), (select page_names from pagenames)),
                (select h.names from hiddentables h)) as t, n
              from jsonb_array_elements_text(data->'entries') with ordinality as l(x, n)
              where public.app_trim(x) not like '#%'
            ) kept where public.app_trim(t) <> ''), '[]'::jsonb))
          else '{}'::jsonb end
        ) from ents), '[]'::jsonb),
    'maps', coalesce((select jsonb_agg(
        (data - 'drawing' - 'fog' - 'playerImageId')
        -- >>> 20261203000000 (P0-4): a battle map drawn in the map builder keeps its squares in the drawing,
        -- which players never get; its squares go out as the map's grid (as the app reads them, gridOf).
        || case when not (jsonb_typeof(data->'grid') = 'object' and coalesce((data->'grid'->>'size')::numeric, 0) > 0)
              and data->'drawing'->>'scene' = 'battle' and jsonb_typeof(data->'drawing'->'gridSize') = 'number'
              and (data->'drawing'->>'gridSize')::numeric > 0
            then jsonb_build_object('grid', jsonb_build_object('size', data->'drawing'->'gridSize', 'x', 0, 'y', 0, 'lines', true))
            else '{}'::jsonb end
        -- <<< 20261203000000
        || jsonb_build_object(
          'imageId', case when coalesce(data->'fog'->>'on', '') = 'true' then data->'fog'->'imageId'
            when coalesce(data->>'playerImageId', '') <> '' then data->'playerImageId' else data->'imageId' end,
          'locationId', case when data->>'locationId' in (select id from ents) then data->'locationId' else 'null'::jsonb end
        )) from maps), '[]'::jsonb),
    'pins', coalesce((select jsonb_agg(
        data || jsonb_build_object(
          'note', public.player_links(public.player_text(data->>'note', names), (select page_names from pagenames)),
          'entityId', case when data->>'entityId' in (select id from ents) then data->'entityId' else 'null'::jsonb end,
          'childMapId', case when data->>'childMapId' in (select id from maps) then data->'childMapId' else 'null'::jsonb end
        )) from pins), '[]'::jsonb),
    -- Sessions are rebuilt from a list of player-safe fields, so GM-only additions (notes, recordings,
    -- transcripts, recap drafts, the Lectern, prep) can never slip through.
    'sessions', coalesce((select jsonb_agg(jsonb_build_object(
          'id', to_jsonb(id),
          'worldId', data->'worldId',
          'campaignId', data->'campaignId',
          'number', data->'number',
          'title', data->'title',
          -- The real-world date: always for the table, but for a public wiki link (no viewer) only once the
          -- session has been played, so a stranger never learns when the group meets next. "Played" here is
          -- what the app calls played (src/sessions.ts, sessionStage): marked played, or it has a recap, or
          -- its date is before today (the server's today, in UTC; a day early or late is harmless).
          'date', case
            when viewer is not null then data->'date'
            when coalesce(data->>'playedAt', '') <> ''
              or btrim(coalesce(data->>'recap', '')) <> ''
              or (coalesce(data->>'date', '') ~ '^\d{4}-\d{2}-\d{2}' and data->>'date' < to_char(current_date, 'YYYY-MM-DD'))
              then data->'date'
            else to_jsonb(''::text) end,
          'worldDate', data->'worldDate',
          'visibility', data->'visibility',
          'createdAt', data->'createdAt',
          'recap', public.player_links(public.player_text(data->>'recap', names), (select page_names from pagenames)),
          'highlights', coalesce((select jsonb_agg(jsonb_build_object(
                -- >>> 20261130000000 (GAP-6): who won it or said it, like every other text.
                'id', h->'id', 'kind', h->'kind',
                'who', case when jsonb_typeof(h->'who') = 'string'
                  then to_jsonb(public.player_links(public.player_text(h->>'who', names), (select page_names from pagenames))) else h->'who' end,
                'text', public.player_links(public.player_text(h->>'text', names), (select page_names from pagenames))))
            from jsonb_array_elements(case when jsonb_typeof(data->'highlights') = 'array' then data->'highlights' else '[]'::jsonb end) h), '[]'::jsonb),
          'notes', '',
          'recordings', '[]'::jsonb,
          'entityIds', coalesce((select jsonb_agg(e) from jsonb_array_elements_text(data->'entityIds') e where e in (select id from ents)), '[]'::jsonb),
          -- Who was there: only player characters the viewer can see.
          'present', coalesce((select jsonb_agg(p) from jsonb_array_elements_text(
              case when jsonb_typeof(data->'present') = 'array' then data->'present' else '[]'::jsonb end) p
            where p in (select id from ents where data->>'type' = 'pc')), '[]'::jsonb)
        )) from ses), '[]'::jsonb),
    -- How far the party's name (and each character's) has spread (20261103000003_reputation.sql).
    -- Rebuilt from a list of safe fields, like sessions: the reach, the lean and the ladder's level names,
    -- plus only the place notes and the reasons the GM ticked "Players can see" (known), each through
    -- player_text. A character's own reputation goes only to someone who can see that character's page;
    -- a note's place page and a change's session only when the viewer can see them.
    'reputation', coalesce((select jsonb_agg(jsonb_build_object(
          'id', to_jsonb(r.id),
          'worldId', r.data->'worldId',
          'of', r.data->'of',
          'reach', coalesce(r.data->'reach', '0'::jsonb),
          'lean', coalesce(r.data->'lean', '0'::jsonb),
          'levels', case when jsonb_typeof(r.data->'levels') = 'array' then r.data->'levels' else 'null'::jsonb end,
          'notes', coalesce((select jsonb_agg(jsonb_build_object(
                'id', n->'id',
                'known', true,
                'place', public.player_links(public.player_text(n->>'place', names), (select page_names from pagenames)),
                'text', public.player_links(public.player_text(n->>'text', names), (select page_names from pagenames)),
                'entityId', case when n->>'entityId' in (select id from ents) then n->'entityId' else 'null'::jsonb end) order by k)
            from jsonb_array_elements(case when jsonb_typeof(r.data->'notes') = 'array' then r.data->'notes' else '[]'::jsonb end) with ordinality as nl(n, k)
            where n->>'known' = 'true'), '[]'::jsonb),
          'history', coalesce((select jsonb_agg(jsonb_build_object(
                'id', h->'id',
                'at', h->'at',
                'known', true,
                'fromReach', h->'fromReach',
                'reach', h->'reach',
                'fromLean', h->'fromLean',
                'lean', h->'lean',
                'reason', public.player_links(public.player_text(h->>'reason', names), (select page_names from pagenames)),
                'sessionId', case when h->>'sessionId' in (select id from ses) then h->'sessionId' else 'null'::jsonb end) order by k)
            from jsonb_array_elements(case when jsonb_typeof(r.data->'history') = 'array' then r.data->'history' else '[]'::jsonb end) with ordinality as hl(h, k)
            where h->>'known' = 'true'), '[]'::jsonb),
          'createdAt', r.data->'createdAt',
          'updatedAt', r.data->'updatedAt'))
        from live r
        where r.table_name = 'reputation' and (r.data->>'of' = 'party' or r.data->>'of' in (select id from ents))), '[]'::jsonb),
    -- >>> 20261107000000 (VIS-9): each file from a list of safe fields, with a plain name and no tags, and
    -- the id of its own row (what the shared-asset function builds the storage path from).
    'assets', coalesce((select jsonb_agg(
        coalesce((select jsonb_object_agg(k, v) from jsonb_each(a.data) as d(k, v)
          where k in ('worldId', 'mime', 'size', 'visibility', 'createdAt', 'updatedAt')), '{}'::jsonb)
        || jsonb_build_object(
          'id', to_jsonb(a.id),
          'name', case
            when a.data->>'mime' like 'image/%' then 'Picture'
            when a.data->>'mime' like 'audio/%' then 'Sound'
            when a.data->>'mime' like 'video/%' then 'Video'
            else 'File' end,
          'tags', '[]'::jsonb))
      from assets a), '[]'::jsonb),
    -- <<< 20261107000000
    'updatedAt', (select max(updated_at) from public.records where world_id = wid)
  ) into result;
  return result;
end $$;
revoke execute on function public.player_view(uuid, uuid) from public, anon, authenticated;
