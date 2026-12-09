-- Players' shop, portraits and wants (10 December 2026). Tested by supabase/tests/players_shop.sql
-- and latest.sql (run.sh). No table or index changes, nothing is deleted, and it is safe to run more
-- than once.
--  - player_view: a player character's wants and hooks (Entity.hooks, the ones players know; the GM's
--    own are in gmScreen, which never goes out) are rebuilt from their safe parts, each line through
--    player_text and player_links like every other text; and a page's "updated" time is the time it was
--    made, so an edit to a GM-only passage or the GM's notes never shows in a player's copy. Everything
--    else is as in 20261209000000_link_details.sql.
--  - buy_item: a joined player buys an item from a shop the GM has opened ("Players can buy here"): the
--    price comes out of the party's purse and the item goes to the party, in one step, only when the
--    purse holds enough and the price is still the one the player saw.
--  - request_character: a new character can come with a portrait the player uploaded (the same kind of
--    file as for set_my_portrait); answer_character_request makes it one of the world's files when the
--    GM says yes, so it can be the new page's picture.
--  - set_my_hooks: a player changes the wants and hooks players know on a character they play.

-- ---------- what players receive ----------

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
  pins as (
    select p.id, p.data from live p join maps m on m.id = p.data->>'mapId'
    where p.table_name = 'pins' and p.data->>'visibility' = 'players' and public.fog_pin_revealed(m.data->'fog', p.data)
  ),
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

-- ---------- coins and prices, as the app reads them (src/purse.ts, src/shopStock.tsx) ----------

-- Which coin a name is (coinKey): "Gold", "gold pieces" and "gp" are one coin.
create or replace function public.coin_key(name text) returns text
language sql immutable set search_path = '' as $$
  select case lower(public.app_trim(coalesce(name, '')))
    when 'platinum' then 'pp' when 'platinum pieces' then 'pp'
    when 'gold' then 'gp' when 'gold pieces' then 'gp'
    when 'electrum' then 'ep' when 'electrum pieces' then 'ep'
    when 'silver' then 'sp' when 'silver pieces' then 'sp'
    when 'copper' then 'cp' when 'copper pieces' then 'cp'
    else lower(public.app_trim(coalesce(name, ''))) end
$$;
revoke execute on function public.coin_key(text) from public, anon, authenticated;

-- An item's price as players read it (priceOf(item, false)): its first "Price" detail that isn't GM
-- only, else its first such "Value", trimmed. '' when it has neither.
create or replace function public.item_price(data jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce((
    select public.app_trim(f->>'value') from jsonb_array_elements(case when jsonb_typeof(data->'fields') = 'array' then data->'fields' else '[]'::jsonb end) with ordinality as fl(f, k)
    where jsonb_typeof(f) = 'object' and coalesce(f->>'gm', '') <> 'true' and lower(public.app_trim(coalesce(f->>'key', ''))) in ('price', 'value')
    order by lower(public.app_trim(f->>'key')) = 'price' desc, k
    limit 1), '')
$$;
revoke execute on function public.item_price(jsonb) from public, anon, authenticated;

-- ---------- a player buys from an open shop ----------

-- The item (eid) must be on sale in a shop the GM marked "Players can buy here" (shopOpen), and both
-- must be pages this player gets. `price` is the price the player saw: if the GM changed it since,
-- nothing happens and the player is told. The price is read as the app reads it (readPrice: "25 gp",
-- "1,200 gold", a number alone is gp) and taken from the party's purse (World.partyCoin), all lines
-- of that coin added together first (tidyPurse); with too little in it, nothing happens. One of a
-- stack of several becomes an item of its own; the last one goes as it is. Either way it is the
-- party's (heldBy "party") and players see it.
create or replace function public.buy_item(wid uuid, eid text, price text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  item jsonb;
  shop jsonb;
  w jsonb;
  shown text;
  m text[];
  amount numeric;
  coin text;
  have numeric;
  purse jsonb;
  many numeric;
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
  shown := public.item_price(item);
  if shown is distinct from public.app_trim(coalesce(price, '')) then
    raise exception 'The price changed since you looked. Have another look.';
  end if;
  m := regexp_match(shown, '(\d[\d,]*(?:\.\d+)?)\s*([a-zA-Z][a-zA-Z ]*)?');
  amount := case when m is null then null else nullif(replace(m[1], ',', ''), '')::numeric end;
  if amount is null or amount <= 0 then
    raise exception 'This has no price to pay. Ask your GM for it instead.';
  end if;
  coin := coalesce(nullif(regexp_replace(public.app_trim(coalesce(m[2], 'gp')), '\s+(each|apiece)$', '', 'i'), ''), 'gp');
  select r.data into w from public.records r
    where r.world_id = wid and r.table_name = 'worlds' and r.id = wid::text and not r.deleted
    for update;
  select coalesce(sum(case when jsonb_typeof(c->'amount') = 'number' then (c->>'amount')::numeric else 0 end), 0) into have
    from jsonb_array_elements(case when jsonb_typeof(w->'partyCoin') = 'array' then w->'partyCoin' else '[]'::jsonb end) c
    where jsonb_typeof(c) = 'object' and public.coin_key(c->>'name') = public.coin_key(coin);
  if have < amount then
    raise exception 'The party’s purse has % %, and this costs % %.', have, coin, amount, coin;
  end if;
  -- The purse with that coin on one line (its first), less the price; every other line as it was.
  select coalesce(jsonb_agg(case when public.coin_key(c->>'name') = public.coin_key(coin) then c || jsonb_build_object('amount', have - amount) else c end order by k), '[]'::jsonb)
    into purse
    from jsonb_array_elements(w->'partyCoin') with ordinality as cl(c, k)
    where not (jsonb_typeof(c) = 'object' and public.coin_key(c->>'name') = public.coin_key(coin)
      and k > (select min(k2) from jsonb_array_elements(w->'partyCoin') with ordinality as c2(x, k2)
               where jsonb_typeof(x) = 'object' and public.coin_key(x->>'name') = public.coin_key(coin)));
  update public.records r set data = r.data || jsonb_build_object('partyCoin', purse, 'updatedAt', now_ms), updated_by = me
    where r.world_id = wid and r.table_name = 'worlds' and r.id = wid::text;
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
    bought := eid;
    update public.records r set data = (r.data - 'revealedTo' - 'revealAt') || jsonb_build_object('heldBy', 'party', 'visibility', 'players', 'updatedAt', now_ms), updated_by = me
      where r.world_id = wid and r.table_name = 'entities' and r.id = eid;
  end if;
  return jsonb_build_object('ok', true, 'id', bought, 'name', item->>'name', 'amount', amount, 'coin', coin, 'left', have - amount);
end $$;
revoke execute on function public.buy_item(uuid, text, text) from public, anon;
grant execute on function public.buy_item(uuid, text, text) to authenticated;

-- ---------- a new character with a portrait ----------

-- As in 20261029000000_gm_replies_and_new_characters.sql, plus the portrait marked 20261210000000.
create or replace function public.request_character(wid uuid, sheet jsonb) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  nm text := left(trim(coalesce(sheet->>'name', '')), 120);
  clean jsonb;
  rid uuid;
  pic text := coalesce(sheet->>'portrait', '');
  obj_owner text;
  obj_meta jsonb;
begin
  if not exists (select 1 from public.world_members m where m.world_id = wid and m.user_id = me and m.role = 'player') then
    raise exception 'Only players in this world can send a new character.';
  end if;
  if nm = '' then
    raise exception 'Give your character a name.';
  end if;
  if (select count(*) from public.character_requests r where r.world_id = wid and r.user_id = me and r.status = 'pending') >= 3 then
    raise exception 'You already have characters waiting for your GM. Wait for an answer, or take one back.';
  end if;
  clean := jsonb_build_object(
    'name', nm,
    'summary', left(coalesce(sheet->>'summary', ''), 300),
    'playerBody', left(coalesce(sheet->>'playerBody', ''), 20000),
    'fields', coalesce((
      select jsonb_agg(jsonb_build_object('key', left(coalesce(f->>'key', ''), 60), 'value', left(coalesce(f->>'value', ''), 300)))
      from (select f from jsonb_array_elements(case when jsonb_typeof(sheet->'fields') = 'array' then sheet->'fields' else '[]'::jsonb end) f limit 30) x
      where coalesce(f->>'key', '') <> '' or coalesce(f->>'value', '') <> ''
    ), '[]'::jsonb)
  );
  -- >>> 20261210000000: a portrait the player uploaded, checked as set_my_portrait checks one.
  if pic <> '' then
    select o.owner_id, o.metadata into obj_owner, obj_meta from storage.objects o
      where o.bucket_id = 'assets' and o.name = wid::text || '/' || pic;
    if pic !~ ('^portrait-' || me::text || '-[0-9a-f-]{36}$') or obj_owner is null or obj_owner <> me::text then
      raise exception 'That picture isn’t one you sent.';
    end if;
    if coalesce(obj_meta->>'mimetype', '') not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif')
       or coalesce((obj_meta->>'size')::bigint, 0) > 3 * 1024 * 1024 then
      raise exception 'Use a picture (JPEG, PNG or WebP) under 3 MB.';
    end if;
    clean := clean || jsonb_build_object('portrait', pic);
  end if;
  -- <<< 20261210000000
  insert into public.character_requests (world_id, user_id, sheet) values (wid, me, clean) returning id into rid;
  return rid;
end $$;
revoke execute on function public.request_character(uuid, jsonb) from public, anon;
grant execute on function public.request_character(uuid, jsonb) to authenticated;


-- As in 20261029000000_gm_replies_and_new_characters.sql, plus (20261210000000) a yes makes the
-- request's portrait one of the world's files (GM only until the page is revealed), named after the
-- character, so the GM's app can make it the new page's picture.
create or replace function public.answer_character_request(rid uuid, approve boolean, note text, eid text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  req public.character_requests;
  pic text;
  obj_meta jsonb;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select * into req from public.character_requests r where r.id = rid for update;
  if not found or not public.is_world_gm(req.world_id) then
    raise exception 'That request isn''t there any more.';
  end if;
  if req.status <> 'pending' then
    return;
  end if;
  if approve then
    if coalesce(eid, '') = '' then
      raise exception 'The character''s page is missing.';
    end if;
    insert into public.character_claims (world_id, entity_id, user_id, approved)
    values (req.world_id, eid, req.user_id, true)
    on conflict (world_id, entity_id) do update set user_id = excluded.user_id, approved = true;
    update public.character_requests set status = 'approved', entity_id = eid, gm_note = left(coalesce(note, ''), 2000) where id = rid;
    -- >>> 20261210000000
    pic := coalesce(req.sheet->>'portrait', '');
    if pic ~ ('^portrait-' || req.user_id::text || '-[0-9a-f-]{36}$') then
      select o.metadata into obj_meta from storage.objects o
        where o.bucket_id = 'assets' and o.name = req.world_id::text || '/' || pic and o.owner_id = req.user_id::text;
      if obj_meta is not null then
        insert into public.records (world_id, table_name, id, data, deleted, updated_by)
          values (req.world_id, 'assets', pic, jsonb_build_object(
            'id', pic, 'worldId', req.world_id::text, 'name', left(coalesce(req.sheet->>'name', 'A character'), 80) || ' (portrait).jpg',
            'mime', obj_meta->>'mimetype', 'size', coalesce((obj_meta->>'size')::bigint, 0),
            'tags', jsonb_build_array('portrait'), 'visibility', 'gm', 'createdAt', now_ms, 'updatedAt', now_ms), false, req.user_id)
          on conflict (table_name, id) do nothing;
      end if;
    end if;
    -- <<< 20261210000000
  else
    update public.character_requests set status = 'declined', gm_note = left(coalesce(note, ''), 2000) where id = rid;
  end if;
end $$;
revoke execute on function public.answer_character_request(uuid, boolean, text, text) from public, anon;
grant execute on function public.answer_character_request(uuid, boolean, text, text) to authenticated;

-- ---------- a player's own wants and hooks ----------

-- A player changes the wants and hooks players know on a character they play (Entity.hooks; the GM's
-- own, in gmScreen, are never touched or seen). `seen` is the list as the form opened, as player_view
-- sent it: if it has changed since (the GM edited it), nothing is written and the list as it is now
-- comes back, so the app can show it. A line sent back as the player was shown it keeps the GM's own
-- words (a link to a page the player doesn't get stays a link); a changed or new line is the player's;
-- a line they never got (all of it a secret passage) stays. At most 20 lines of 300 characters.
create or replace function public.set_my_hooks(wid uuid, eid text, hooks jsonb, seen jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  row_data jsonb;
  now_list jsonb;
  was jsonb;
  kept jsonb;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  if me is null
     or not exists (select 1 from public.character_claims c where c.world_id = wid and c.entity_id = eid and c.user_id = me and c.approved)
     or not public.claimable_character(wid, eid, me) then
    raise exception 'You can only change a character you play.';
  end if;
  if jsonb_typeof(coalesce(hooks, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(hooks, '[]'::jsonb)) > 20 then
    raise exception 'Too many wants and hooks (20 at most).';
  end if;
  select r.data into row_data from public.records r
    where r.world_id = wid and r.table_name = 'entities' and r.id = eid and not r.deleted and r.data is not null
    for update;
  if row_data is null or row_data->>'type' is distinct from 'pc' then
    raise exception 'You can only change a character you play.';
  end if;
  -- The list as this player gets it now, and as the form opened: only ids, words and ticks count.
  select coalesce(e->'hooks', '[]'::jsonb) into now_list from jsonb_array_elements(public.player_view(wid, me)->'entities') e where e->>'id' = eid;
  now_list := coalesce(now_list, '[]'::jsonb);
  select coalesce(jsonb_agg(jsonb_build_object('id', h->>'id', 'text', h->>'text', 'done', coalesce(h->>'done', '') = 'true') order by k), '[]'::jsonb) into was
    from jsonb_array_elements(case when jsonb_typeof(seen) = 'array' then seen else '[]'::jsonb end) with ordinality as sl(h, k);
  if was is distinct from (select coalesce(jsonb_agg(jsonb_build_object('id', h->>'id', 'text', h->>'text', 'done', coalesce(h->>'done', '') = 'true') order by k), '[]'::jsonb)
      from jsonb_array_elements(now_list) with ordinality as nl(h, k)) then
    return jsonb_build_object('ok', false, 'now', now_list);
  end if;
  -- Each line once: a repeated id is refused, and a line claiming the id of one the player was never
  -- shown (a secret line, kept below) is given an id of its own.
  if (select count(*) <> count(distinct h->>'id') from jsonb_array_elements(coalesce(hooks, '[]'::jsonb)) h
      where jsonb_typeof(h) = 'object' and coalesce(h->>'id', '') <> '') then
    raise exception 'The same want or hook is in the list twice.';
  end if;
  select coalesce(jsonb_agg(coalesce((
      -- The GM's own line, as it was, when it comes back with the words the player was shown.
      select (o - 'done') || case when h->>'done' = 'true' then jsonb_build_object('done', true) else '{}'::jsonb end
      from jsonb_array_elements(case when jsonb_typeof(row_data->'hooks') = 'array' then row_data->'hooks' else '[]'::jsonb end) o
      where jsonb_typeof(o) = 'object' and o->>'id' = h->>'id'
        and exists (select 1 from jsonb_array_elements(now_list) n where n->>'id' = h->>'id' and n->>'text' = h->>'text')
      limit 1),
      jsonb_build_object('id', left(case when coalesce(h->>'id', '') = '' or (
          exists (select 1 from jsonb_array_elements(case when jsonb_typeof(row_data->'hooks') = 'array' then row_data->'hooks' else '[]'::jsonb end) o where o->>'id' = h->>'id')
          and not exists (select 1 from jsonb_array_elements(now_list) n where n->>'id' = h->>'id'))
        then gen_random_uuid()::text else h->>'id' end, 64), 'text', left(public.app_trim(h->>'text'), 300),
        'at', case when jsonb_typeof(h->'at') = 'number' then h->'at' else to_jsonb(now_ms) end)
        || case when h->>'done' = 'true' then jsonb_build_object('done', true) else '{}'::jsonb end) order by k), '[]'::jsonb)
    into kept
    from jsonb_array_elements(coalesce(hooks, '[]'::jsonb)) with ordinality as hl(h, k)
    where jsonb_typeof(h) = 'object' and public.app_trim(coalesce(h->>'text', '')) <> '';
  -- Lines the player never got (all a secret passage) stay as they are, after theirs.
  kept := kept || coalesce((select jsonb_agg(o order by k)
    from jsonb_array_elements(case when jsonb_typeof(row_data->'hooks') = 'array' then row_data->'hooks' else '[]'::jsonb end) with ordinality as ol(o, k)
    where not exists (select 1 from jsonb_array_elements(now_list) n where n->>'id' = o->>'id')), '[]'::jsonb);
  update public.records r
    set data = case when jsonb_array_length(kept) > 0 then r.data || jsonb_build_object('hooks', kept) else r.data - 'hooks' end
          || jsonb_build_object('updatedAt', now_ms),
        updated_by = me
    where r.world_id = wid and r.table_name = 'entities' and r.id = eid and not r.deleted;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.set_my_hooks(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.set_my_hooks(uuid, text, jsonb, jsonb) to authenticated;
