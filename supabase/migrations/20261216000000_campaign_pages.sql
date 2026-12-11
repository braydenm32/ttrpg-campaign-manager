-- Pages that belong to a campaign (11 December 2026). Tested by supabase/tests/campaign_pages.sql and
-- latest.sql (run.sh). No table or index changes, nothing is deleted, and it is safe to run more than
-- once. Run it after 20261213000000_scene_art.sql: player_view below is that one with three parts changed.
--
-- In a world with two or more campaigns any page can belong to one (Entity.campaignId; a player
-- character's says which campaign it plays in, as before). From here on a player gets a campaign's
-- pages, its sessions and the campaign itself only when one of their characters plays in it:
--  - a character with no campaign, or one naming a campaign that is gone, plays in all of them;
--  - a page of no campaign (or of one that is gone) is the shared world's and goes to every player;
--  - player characters always go out as before, so a player can still find and claim theirs;
--  - a page the GM showed to one player by name (revealedTo) still reaches that player;
--  - a player with no character approved yet gets only the shared world's pages, and the bare names of
--    the campaigns players can see (to say which one a new character is for), not their story or sessions;
--  - a page of a campaign the GM keeps hidden reaches only a player with a character in it;
--  - otherwise it takes two campaigns players can see: a world with one (hidden ones aside), a public
--    wiki link (no viewer), the GM and co-GMs see no change. A hidden campaign and its sessions reach no
--    player, as before.
--  - member_world's notes and questions follow: none on a page or session of a campaign held back.
-- The app does the same sum for the GM's view as one player (src/campaignRule.ts): change both together.

-- The campaigns none of a player's characters play in (an empty list when nothing is held back): a
-- campaign the GM keeps hidden unless one of their characters is in it, and, in a world with two or more
-- campaigns players can see, each of those they have no character in (unless one of their characters
-- plays in any: no campaign, or one that is gone). Only for players: nobody else is held back.
create or replace function public.withheld_campaigns(wid uuid, viewer uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  with camps as (
    select r.id, coalesce(r.data->>'visibility', 'players') = 'players' as shown
    from public.records r where r.world_id = wid and r.table_name = 'campaigns' and not r.deleted and r.data is not null
  ),
  chars as (
    select coalesce(r.data->>'campaignId', '') as cid from public.character_claims c
      join public.records r on r.world_id = c.world_id and r.table_name = 'entities' and r.id = c.entity_id and not r.deleted and r.data is not null
    where c.world_id = wid and c.user_id = viewer and c.approved
  ),
  split as (
    select (select count(*) from camps where shown) >= 2 and not exists (select 1 from chars where cid not in (select id from camps)) as yes
  )
  select case
    when viewer is null or not exists (select 1 from public.world_members m where m.world_id = wid and m.user_id = viewer and m.role = 'player')
    then '{}'::text[]
    else coalesce((select array_agg(c.id order by c.id) from camps c
      where c.id not in (select cid from chars) and (not c.shown or (select yes from split))), '{}'::text[])
  end
$$;
revoke execute on function public.withheld_campaigns(uuid, uuid) from public, anon, authenticated;

create or replace function public.player_view(wid uuid, viewer uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  names text[] := case when viewer is null then '{}'::text[] else public.viewer_names(wid, viewer) end;
  -- >>> 20261216000000: the campaigns none of this player's characters play in.
  withheld text[] := public.withheld_campaigns(wid, viewer);
  -- A player with no character approved yet still gets the names of the campaigns they could join
  -- (not their story or sessions), so they can say which one a new character is for.
  bare boolean := viewer is not null and cardinality(withheld) > 0 and not exists (
    select 1 from public.character_claims c where c.world_id = wid and c.user_id = viewer and c.approved);
  -- <<< 20261216000000
begin
  with live as (
    select table_name, id, data from public.records where world_id = wid and not deleted and data is not null
  ),
  wrow as (select data from live where table_name = 'worlds' and id = wid::text),
  -- A campaign the GM keeps hidden (one they're planning, say) and its sessions stay GM-only.
  camps as (select id, data from live where table_name = 'campaigns' and coalesce(data->>'visibility', 'players') = 'players'
    -- >>> 20261216000000: and only the campaigns this player plays in (so only their sessions too).
    and not (id = any(withheld))),
    -- <<< 20261216000000
  -- Templates are the GM's starting points, never pages players should see.
  ents as (
    select id, data from live
    where table_name = 'entities' and public.entity_visible_to(data, viewer) and coalesce(data->>'template', '') <> 'true'
      -- >>> 20261216000000: a page of a campaign this player doesn't play in stays back, unless it is a
      -- player character (so theirs can still be found and claimed) or the GM showed it to them by name.
      and (data->>'type' = 'pc' or not (coalesce(data->>'campaignId', '') = any(withheld))
        or (viewer is not null and jsonb_typeof(data->'revealedTo') = 'array' and data->'revealedTo' ? viewer::text))
      -- <<< 20261216000000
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
  -- >>> 20261212000000: a GM-only pin the GM showed to some players (revealedTo, their user ids) goes to
  -- them too, and only to a signed-in viewer on that list: never to a public wiki link. `mine` says so.
  pins as (
    select id, data, mine from (
      select p.id, public.player_pin(p.data, (select data->'calendar' from wrow)) as data,
        coalesce(p.data->>'visibility', '') <> 'players' as mine
      from live p join maps m on m.id = p.data->>'mapId'
      where p.table_name = 'pins'
        and (p.data->>'visibility' = 'players'
          or (viewer is not null and jsonb_typeof(p.data->'revealedTo') = 'array' and p.data->'revealedTo' ? viewer::text))
        and public.fog_pin_revealed(m.data->'fog', p.data)
    ) dated
    where data is not null
  ),
  -- <<< 20261212000000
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
      -- >>> 20261213000000: the scene art up now, for joined players only (never a public wiki link).
      or (viewer is not null and a.id = (select data->'sceneArt'->>'assetId' from wrow))
      -- <<< 20261213000000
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
    'world', (select (data - 'gmNotes' - 'gmScreen' - 'showing' - 'showingFor' - 'handouts' - 'ages' - 'partyFields' - 'customTypes' - 'spread' - 'sceneArt' - case when viewer is null then 'safety' else '' end)
        -- >>> 20261213000000: the scene art up now, to joined players only, and only when they get its picture.
        || case when viewer is not null and jsonb_typeof(data->'sceneArt') = 'object' and data->'sceneArt'->>'assetId' in (select id from assets)
            then jsonb_build_object('sceneArt', jsonb_build_object('assetId', data->'sceneArt'->'assetId', 'at', data->'sceneArt'->'at')) else '{}'::jsonb end
        -- <<< 20261213000000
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
            public.player_links(public.player_text(data->>'storySoFar', names), (select page_names from pagenames))) else '{}'::jsonb end) from camps), '[]'::jsonb)
      -- >>> 20261216000000: the campaigns players can see that a player with no character yet could join, bare.
      || case when bare then coalesce((select jsonb_agg(jsonb_build_object('id', id, 'worldId', data->'worldId', 'name', data->'name',
            'description', coalesce(data->'description', '""'::jsonb), 'system', data->'system', 'status', data->'status', 'createdAt', data->'createdAt'))
          from live where table_name = 'campaigns' and coalesce(data->>'visibility', 'players') = 'players' and id = any(withheld)), '[]'::jsonb)
        else '[]'::jsonb end,
      -- <<< 20261216000000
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
        -- >>> 20261212000000: who a pin was shown to never goes out; one shown to this viewer alone arrives
        -- as an ordinary pin players see, flagged secretForYou so their app keeps it off the table's screens.
        (data - 'revealedTo' - 'secretForYou')
        || case when mine then jsonb_build_object('visibility', 'players', 'secretForYou', true) else '{}'::jsonb end
        -- <<< 20261212000000
        || jsonb_build_object(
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

-- Whether a page goes to a player as far as campaigns go: a player character always, a page the GM
-- showed to that player by name, or a page of no campaign held back from them (player_view does the
-- same inline, in "ents").
create or replace function public.campaign_lets(data jsonb, withheld text[], viewer uuid) returns boolean
language sql immutable set search_path = '' as $$
  select data->>'type' = 'pc' or not (coalesce(data->>'campaignId', '') = any(withheld))
    or (viewer is not null and jsonb_typeof(data->'revealedTo') = 'array' and data->'revealedTo' ? viewer::text)
$$;
revoke execute on function public.campaign_lets(jsonb, text[], uuid) from public, anon, authenticated;

-- As in 20261203000000_review_server_fixes.sql, but players' notes and questions on a page or a session
-- of a campaign held back from this player aren't sent either.
create or replace function public.member_world(wid uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  -- >>> 20261216000000: notes and questions on a page or session of a campaign held back from this player stay back too.
  withheld text[] := public.withheld_campaigns(wid, auth.uid());
  -- <<< 20261216000000
begin
  if not public.is_world_member(wid) then
    return null;
  end if;
  return public.player_view(wid, me) || jsonb_build_object(
    'me', me,
    'name', (select name from public.cloud_worlds where id = wid),
    'members', coalesce((select jsonb_agg(jsonb_build_object('userId', m.user_id, 'name', m.display_name, 'role', m.role))
      from public.world_members m where m.world_id = wid), '[]'::jsonb),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('entityId', c.entity_id, 'userId', c.user_id, 'notes', c.player_notes, 'approved', c.approved))
      from public.character_claims c where c.world_id = wid and public.claimable_character(wid, c.entity_id, me)), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object(
        'entityId', n.entity_id, 'shared', n.scope = 'group', 'body', n.body, 'updatedBy', n.updated_by, 'updatedAt', n.updated_at))
      from public.player_notes n
      where n.world_id = wid and (n.scope = 'group' or n.scope = me::text)
        and (n.entity_id = '' or (public.session_visible(wid, n.entity_id) and not exists (
          select 1 from public.records s where s.world_id = wid and s.table_name = 'sessions' and s.id = n.entity_id
            and coalesce(s.data->>'campaignId', '') = any(withheld))) or exists (
          select 1 from public.records r where r.world_id = wid and r.table_name = 'entities' and r.id = n.entity_id
            and not r.deleted and public.entity_visible_to(r.data, me) and public.campaign_lets(r.data, withheld, me)))), '[]'::jsonb),
    -- >>> 20261203000000 (SRV-4): only answers for dates the GM offers now.
    'availability', coalesce((select jsonb_agg(jsonb_build_object('optionId', a.option_id, 'userId', a.user_id, 'answer', a.answer))
      from public.availability a where a.world_id = wid and public.offered_date(wid, a.option_id)), '[]'::jsonb),
    -- Your own questions to the GM and the answers; nobody else's.
    'questions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', q.id, 'entityId', q.entity_id, 'body', q.body, 'answer', q.answer, 'answeredAt', q.answered_at, 'createdAt', q.created_at))
      from public.player_questions q
      where q.world_id = wid and q.user_id = me
        and (q.entity_id = '' or exists (
          select 1 from public.records r where r.world_id = wid and r.table_name = 'entities' and r.id = q.entity_id
            and not r.deleted and public.entity_visible_to(r.data, me) and public.campaign_lets(r.data, withheld, me)))), '[]'::jsonb)
  );
end $$;
revoke execute on function public.member_world(uuid) from public, anon;
grant execute on function public.member_world(uuid) to authenticated;
