-- Server fixes from the review of 2 December 2026. Each is marked with its finding's name. Tested by
-- supabase/tests/review_server.sql (run.sh). No table or index changes. Safe to run more than once.
--  - P0-4  player_view: a battle map drawn in the map builder sends its squares as the map's grid, so
--          players can place spell shapes and tokens are a square wide.
--  - SRV-5 player_view: the handout spread goes only to joined players, holding only handouts they get.
--  - SRV-3 for_names and viewer_names trim and split names on every kind of space, as the app does, so a
--          ":::for Wren" with a tab or no-break space after it still reaches Wren's player.
--  - PLAYER-2 save_player_note(…, based_on): a save over a newer one (from another player, or this
--          player's own other device, private notes too) comes back as a clash instead of replacing it.
--  - SRV-2 save_player_note: a "- **GM:**" line a player types after a no-break space (or the like) is
--          renamed too, so only the GM's reply looks like one.
--  - PLAYER-3 edit_my_character(…, seen): only what the player changed is written, never over a change
--          the GM made meanwhile; untouched text keeps the GM's links to pages players can't see.
--  - SRV-4 set_availability takes only dates the GM offers (and member_world sends only those answers).
--  - P0-5  suggest_page takes a suggested one-line summary up to 1000 characters, like the page's own.
--  - SRV-6 a player keeps at most 20 portrait pictures in a world's files.
--  - SRV-7 member names: letters that look alike in other alphabets count as the same, and "GM",
--          "Game Master", "DM" and "Dungeon Master" are kept for GMs.
--  - SRV-1 reputation rows: a party row's id names its own world, and a character's names a page in its
--          own world, so nobody can take the id first in a world of their own and block the GM's saves.

-- ---------- what players receive (P0-4, SRV-5) ----------

-- As in 20261201000000_players_round5.sql, plus P0-4 and SRV-5 (marked).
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
        -- Nicknames and GM tags are the GM's own; details ticked "GM only" are left out.
        (data - 'revealedTo' - 'aliases' - 'gmTags' - 'revealAt') || jsonb_build_object(
          'fields', coalesce((select jsonb_agg(case when jsonb_typeof(f->'value') = 'string'
                then f || jsonb_build_object('value', public.player_links(f->>'value', (select page_names from pagenames))) else f end)
            from jsonb_array_elements(case when jsonb_typeof(data->'fields') = 'array' then data->'fields' else '[]'::jsonb end) f
            where coalesce(f->>'gm', '') <> 'true'), '[]'::jsonb),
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

-- ---------- names in ":::for" passages (SRV-3) ----------

-- As in 20261022040000_for_passage_names.sql, trimming every kind of space (public.app_trim) as the app does.
create or replace function public.for_names(spec text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(lower(public.app_trim(n))) filter (where public.app_trim(n) <> ''), '{}')
  from unnest(regexp_split_to_array(public.app_trim(regexp_replace(spec, '[ \t]*:::[ \t]*$', '')),
    '[\u0009-\u000d    -     　﻿]*(,|&|\yand\y)[\u0009-\u000d    -     　﻿]*', 'i')) n
$$;

-- As in 20261025000000_audit_fixes.sql: a character's whole name and first name, split on any kind of space.
create or replace function public.viewer_names(wid uuid, viewer uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct n), '{}') from public.character_claims c
    join public.records r on r.world_id = c.world_id and r.table_name = 'entities' and r.id = c.entity_id and not r.deleted
    cross join lateral (values (public.app_trim(r.data->>'name')),
      ((regexp_split_to_array(public.app_trim(r.data->>'name'), '[\u0009-\u000d    -     　﻿]+'))[1])) v(n)
  where c.world_id = wid and c.user_id = viewer and c.approved and coalesce(n, '') <> ''
$$;

-- ---------- players' notes (PLAYER-2, SRV-2) ----------

-- based_on is the saved text the player's draft started from. When the note holds something else now
-- (another player saved, or this player on another device, private notes too), nothing is written and
-- the newer note comes back, so the app can offer to keep both. Without it (older copies of the app),
-- group notes are checked as before: by time, against other players only.
create or replace function public.save_player_note(wid uuid, eid text, shared boolean, body text, expected timestamptz, based_on text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  d jsonb;
  cur public.player_notes;
  -- Spaces as the app counts them (JavaScript's \s), so "- **GM:**" after a no-break space is caught too.
  sp text := '[\s   -     　﻿]';
begin
  if not exists (select 1 from public.world_members m where m.world_id = wid and m.user_id = me and m.role = 'player') then
    raise exception 'Only players in this world can write notes here.';
  end if;
  if eid <> '' then
    select r.data into d from public.records r where r.world_id = wid and r.table_name = 'entities' and r.id = eid and not r.deleted;
    if (d is null or not public.entity_visible_to(d, me)) and not public.session_visible(wid, eid) then
      raise exception 'That page isn''t available.';
    end if;
  end if;
  select * into cur from public.player_notes n
    where n.world_id = wid and n.entity_id = eid and n.scope = case when shared then 'group' else me::text end for update;
  if found and cur.body <> '' and cur.body is distinct from body and (
      (based_on is not null and cur.body is distinct from based_on)
      or (based_on is null and shared and cur.updated_by is distinct from me and (expected is null or cur.updated_at > expected + interval '1 millisecond'))) then
    return jsonb_build_object('body', cur.body, 'updatedBy', cur.updated_by, 'updatedAt', cur.updated_at);
  end if;
  if shared then
    select string_agg(
        case when l ~ ('^' || sp || '*[-*]' || sp || '+\*\*GM:\*\*') and not (l = any(string_to_array(replace(coalesce(cur.body, ''), E'\r', ''), E'\n')))
          then regexp_replace(l, '\*\*GM:\*\*', '**“GM”:**')
          else l end,
        E'\n' order by n)
      into body
      from unnest(string_to_array(replace(coalesce(body, ''), E'\r', ''), E'\n')) with ordinality as x(l, n);
  end if;
  insert into public.player_notes (world_id, entity_id, scope, body, updated_by)
  values (wid, eid, case when shared then 'group' else me::text end, left(coalesce(body, ''), 50000), me)
  on conflict (world_id, entity_id, scope) do update set body = excluded.body, updated_by = excluded.updated_by;
  return null;
end $$;
revoke execute on function public.save_player_note(uuid, text, boolean, text, timestamptz, text) from public, anon;
grant execute on function public.save_player_note(uuid, text, boolean, text, timestamptz, text) to authenticated;

-- The older call (copies of the app from before this): as before, plus the SRV-2 spaces.
create or replace function public.save_player_note(wid uuid, eid text, shared boolean, body text, expected timestamptz) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select public.save_player_note(wid, eid, shared, body, expected, null::text)
$$;
revoke execute on function public.save_player_note(uuid, text, boolean, text, timestamptz) from public, anon;
grant execute on function public.save_player_note(uuid, text, boolean, text, timestamptz) to authenticated;

-- ---------- "Edit my character" (PLAYER-3) ----------

-- A sheet's details as players get them: key and value only, no GM-only ones, no empty lines.
create or replace function public.sheet_fields(fields jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', left(coalesce(f->>'key', ''), 200), 'value', left(coalesce(f->>'value', ''), 2000)) order by k), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(fields) = 'array' then fields else '[]'::jsonb end) with ordinality as fl(f, k)
  where jsonb_typeof(f) = 'object' and coalesce(f->>'gm', '') <> 'true' and (coalesce(f->>'key', '') <> '' or coalesce(f->>'value', '') <> '')
$$;
revoke execute on function public.sheet_fields(jsonb) from public, anon;

-- "seen" is the sheet as the player's form opened ({summary, fields, playerBody}, as their copy had it).
-- Only the parts the player changed are written. If the GM changed one of those since, nothing is
-- written and {ok: false, changed, now} says which, with the sheet as the player gets it now. A detail
-- the player left as it was keeps the GM's own text (a link to a page players can't see stays a link).
create or replace function public.edit_my_character(wid uuid, eid text, summary text, fields jsonb, player_body text, seen jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  row_data jsonb;
  now_ent jsonb;
  now_sheet jsonb;
  was jsonb;
  mine jsonb := public.sheet_fields(fields);
  names text[];
  ch_summary boolean;
  ch_fields boolean;
  ch_body boolean;
  clash text[] := '{}';
  kept jsonb;
begin
  if not exists (select 1 from public.character_claims c where c.world_id = wid and c.entity_id = eid and c.user_id = me and c.approved)
     or not public.claimable_character(wid, eid, me) then
    raise exception 'You can only edit a character you play.';
  end if;
  if jsonb_typeof(coalesce(fields, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(fields, '[]'::jsonb)) > 60 then
    raise exception 'Too many details (60 at most).';
  end if;
  select r.data into row_data from public.records r
    where r.world_id = wid and r.table_name = 'entities' and r.id = eid and not r.deleted
    for update;
  if row_data is null then
    raise exception 'You can only edit a character you play.';
  end if;
  -- The sheet as this player gets it now, and as the form opened.
  select e into now_ent from jsonb_array_elements(public.player_view(wid, me)->'entities') e where e->>'id' = eid;
  now_sheet := jsonb_build_object('summary', coalesce(now_ent->>'summary', ''), 'fields', public.sheet_fields(now_ent->'fields'),
    'playerBody', coalesce(now_ent->>'playerBody', ''));
  was := jsonb_build_object('summary', coalesce(seen->>'summary', ''), 'fields', public.sheet_fields(seen->'fields'),
    'playerBody', coalesce(seen->>'playerBody', ''));
  ch_summary := left(coalesce(summary, ''), 500) is distinct from left(was->>'summary', 500);
  ch_fields := mine is distinct from was->'fields';
  ch_body := left(coalesce(player_body, ''), 20000) is distinct from left(was->>'playerBody', 20000);
  if ch_summary and now_sheet->'summary' is distinct from was->'summary' then clash := clash || 'summary'::text; end if;
  if ch_fields and now_sheet->'fields' is distinct from was->'fields' then clash := clash || 'fields'::text; end if;
  if ch_body and now_sheet->'playerBody' is distinct from was->'playerBody' then clash := clash || 'playerBody'::text; end if;
  if cardinality(clash) > 0 then
    return jsonb_build_object('ok', false, 'changed', to_jsonb(clash), 'now', now_sheet);
  end if;
  if not (ch_summary or ch_fields or ch_body) then
    return jsonb_build_object('ok', true);
  end if;
  if ch_fields then
    -- A detail the player sent back as they were shown it keeps the GM's own text.
    select coalesce(array_agg(lower(public.app_trim(r.data->>'name'))), '{}'::text[]) into names
      from public.records r
      where r.world_id = wid and r.table_name = 'entities' and not r.deleted and r.data is not null
        and public.entity_visible_to(r.data, me) and coalesce(r.data->>'template', '') <> 'true';
    select coalesce(jsonb_agg(coalesce((
        select jsonb_build_object('key', s->>'key', 'value', s->>'value')
        from jsonb_array_elements(case when jsonb_typeof(row_data->'fields') = 'array' then row_data->'fields' else '[]'::jsonb end) s
        where jsonb_typeof(s) = 'object' and coalesce(s->>'gm', '') <> 'true' and s->>'key' = f->>'key'
          and coalesce(public.player_links(s->>'value', names), '') = f->>'value'
        limit 1), f) order by k), '[]'::jsonb)
      into kept
      from jsonb_array_elements(mine) with ordinality as fl(f, k);
  end if;
  update public.records r
    set data = r.data
          || case when ch_summary then jsonb_build_object('summary', left(coalesce(summary, ''), 500)) else '{}'::jsonb end
          -- The player's details, plus any the GM keeps to themselves (which the player never sees).
          || case when ch_fields then jsonb_build_object('fields', kept || coalesce((select jsonb_agg(f) from jsonb_array_elements(
              case when jsonb_typeof(r.data->'fields') = 'array' then r.data->'fields' else '[]'::jsonb end) f
            where f->>'gm' = 'true'), '[]'::jsonb)) else '{}'::jsonb end
          || case when ch_body then jsonb_build_object('playerBody', left(coalesce(player_body, ''), 20000)) else '{}'::jsonb end
          || jsonb_build_object('updatedAt', (extract(epoch from now()) * 1000)::bigint),
        updated_by = me
    where r.world_id = wid and r.table_name = 'entities' and r.id = eid and not r.deleted;
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.edit_my_character(uuid, text, text, jsonb, text, jsonb) from public, anon;
grant execute on function public.edit_my_character(uuid, text, text, jsonb, text, jsonb) to authenticated;

-- ---------- dates players can answer (SRV-4) ----------

-- Whether a date is one the GM offers in one of the world's campaigns (its schedule).
create or replace function public.offered_date(wid uuid, option_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.records r, jsonb_array_elements(case when jsonb_typeof(r.data->'schedule') = 'array' then r.data->'schedule' else '[]'::jsonb end) o
    where r.world_id = wid and r.table_name = 'campaigns' and not r.deleted and jsonb_typeof(o) = 'object' and o->>'id' = option_id)
$$;
revoke execute on function public.offered_date(uuid, text) from public, anon, authenticated;

-- As in 20261022050000_cogm_schedule_loot.sql, but only for a date the GM offers, and only yes, maybe or no.
create or replace function public.set_availability(wid uuid, option_id text, answer text) returns void
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me uuid := auth.uid();
begin
  if not exists (select 1 from public.world_members m where m.world_id = wid and m.user_id = me) then
    raise exception 'Only players in this world can answer.';
  end if;
  if answer is null then
    delete from public.availability a where a.world_id = wid and a.option_id = set_availability.option_id and a.user_id = me;
    return;
  end if;
  if not public.offered_date(wid, set_availability.option_id) then
    raise exception 'That date isn''t on offer any more.';
  end if;
  insert into public.availability (world_id, option_id, user_id, answer)
  values (wid, left(set_availability.option_id, 100), me, answer)
  on conflict on constraint availability_pkey do update set answer = excluded.answer;
end $$;

-- As in 20261103000001_between_sessions.sql, plus SRV-4 (marked).
create or replace function public.member_world(wid uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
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
        and (n.entity_id = '' or public.session_visible(wid, n.entity_id) or exists (
          select 1 from public.records r where r.world_id = wid and r.table_name = 'entities' and r.id = n.entity_id
            and not r.deleted and public.entity_visible_to(r.data, me)))), '[]'::jsonb),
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
            and not r.deleted and public.entity_visible_to(r.data, me)))), '[]'::jsonb)
  );
end $$;
revoke execute on function public.member_world(uuid) from public, anon;
grant execute on function public.member_world(uuid) to authenticated;

-- ---------- suggested edits (P0-5) ----------

-- As in 20261202000000_page_suggestions.sql, but a suggested one-line summary may be as long as the
-- page's own (1000 characters), so a page with a long one can still have edits suggested.
create or replace function public.suggest_page(wid uuid, eid text, suggestion jsonb) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  e text := coalesce(eid, '');
  d jsonb;
  b jsonb := case when jsonb_typeof(suggestion->'base') = 'object' then suggestion->'base' else '{}'::jsonb end;
  nm text := trim(coalesce(suggestion->>'name', ''));
  clean jsonb;
  sid uuid;
begin
  if not exists (select 1 from public.world_members m where m.world_id = wid and m.user_id = me and m.role = 'player') then
    raise exception 'Only players in this world can suggest changes.';
  end if;
  if e <> '' then
    select r.data into d from public.records r where r.world_id = wid and r.table_name = 'entities' and r.id = e and not r.deleted;
    if d is null or not public.entity_visible_to(d, me) or coalesce(d->>'template', '') = 'true' then
      raise exception 'That page isn''t available.';
    end if;
  elsif nm = '' then
    raise exception 'Give the new page a name.';
  end if;
  if length(nm) > 120 or length(coalesce(suggestion->>'summary', '')) > 1000
    or length(coalesce(suggestion->>'body', '')) > 50000 or length(coalesce(b->>'body', '')) > 50000
    or length(coalesce(b->>'name', '')) > 120 or length(coalesce(b->>'summary', '')) > 1000 then
    raise exception 'That suggestion is too long to send.';
  end if;
  if (select count(*) from public.page_suggestions s where s.world_id = wid and s.user_id = me and s.status = 'pending') >= 20 then
    raise exception 'You have 20 suggestions waiting already. Give your GM a chance to read them.';
  end if;
  clean := jsonb_build_object(
    'name', nm,
    'summary', coalesce(suggestion->>'summary', ''),
    'body', coalesce(suggestion->>'body', '')
  ) || case when e <> '' then jsonb_build_object('base', jsonb_build_object(
    'name', coalesce(b->>'name', ''),
    'summary', coalesce(b->>'summary', ''),
    'body', coalesce(b->>'body', ''))) else '{}'::jsonb end;
  insert into public.page_suggestions (world_id, user_id, entity_id, suggestion) values (wid, me, e, clean) returning id into sid;
  return sid;
end $$;

-- ---------- players' portraits (SRV-6) ----------

-- How many portrait files this player has put in a world's files.
create or replace function public.portraits_kept(wid uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from storage.objects o
  where o.bucket_id = 'assets' and o.name like wid::text || '/portrait-' || (select auth.uid())::text || '-%'
$$;
revoke execute on function public.portraits_kept(uuid) from public, anon;
grant execute on function public.portraits_kept(uuid) to authenticated;

-- As in 20261201000000_players_round5.sql, plus: at most 20 portrait files per player in a world (the
-- size and kind are checked when one becomes a character's picture, set_my_portrait).
do $$
begin
  drop policy if exists "players upload their portraits" on storage.objects;
  create policy "players upload their portraits" on storage.objects for insert to authenticated
    with check (
      bucket_id = 'assets'
      and array_length(storage.foldername(name), 1) = 1
      and public.is_world_member(((storage.foldername(name))[1])::uuid)
      and storage.filename(name) ~ ('^portrait-' || (select auth.uid())::text || '-[0-9a-f-]{36}$')
      and public.portraits_kept(((storage.foldername(name))[1])::uuid) < 20
    );
end $$;

-- ---------- member names (SRV-7) ----------

-- As in 20261107000000_security_audit.sql, plus: Cyrillic and Greek letters that look like Latin ones
-- count as those ("Аlice" with a Cyrillic А is "alice").
create or replace function public.member_name_key(name text) returns text
language sql immutable set search_path = '' as $$
  select translate(btrim(lower(regexp_replace(regexp_replace(normalize(coalesce(name, ''), nfkc),
    '[͏᠋-᠍᠏‌‍︀-️]|[\U000e0000-\U000e007f\U000e0100-\U000e01ef]', '', 'g'),
    '[\u0009-\u000d    -     　﻿]+', ' ', 'g'))),
    'аеорсухкмтвніјѕԁԛԝһӏαεορτυχνικμβηζ',
    'aeopcyxkmtbhijsdqwhlaeoptyxvikmbhz')
$$;

-- A player can't call themselves the GM.
create or replace function public.member_name_not_gm() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.role = 'player' and (tg_op = 'INSERT' or new.display_name is distinct from old.display_name)
     and regexp_replace(public.member_name_key(new.display_name), '[^a-z]', '', 'g') in ('gm', 'gamemaster', 'dm', 'dungeonmaster') then
    raise exception 'That name is kept for the GM. Pick another.';
  end if;
  return new;
end $$;
drop trigger if exists member_name_not_gm on public.world_members;
create trigger member_name_not_gm before insert or update of display_name on public.world_members
  for each row execute function public.member_name_not_gm();

-- ---------- reputation rows (SRV-1) ----------

-- The party's reputation row is "rep-party-<world id>" and a character's is "rep-<their page id>"
-- (src/db.ts repId), ids anyone can work out. A row id is unique across all worlds, so someone could
-- save one first in a world of their own and the GM's could never be saved. Now a party row must be in
-- the world its id names, and a character's in the world that has that page.
create or replace function public.reputation_id_ok() returns trigger
language plpgsql volatile security definer set search_path = '' as $$
begin
  if new.table_name = 'reputation' and new.id like 'rep-%' and not (
      (new.id like 'rep-party-%' and substr(new.id, 11) = new.world_id::text)
      or (new.id not like 'rep-party-%' and exists (select 1 from public.records e
        where e.world_id = new.world_id and e.table_name = 'entities' and e.id = substr(new.id, 5)))) then
    raise exception 'That reputation belongs to another world.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public.reputation_id_ok() from public, anon, authenticated;
drop trigger if exists reputation_id_ok on public.records;
create trigger reputation_id_ok before insert on public.records
  for each row when (new.table_name = 'reputation') execute function public.reputation_id_ok();
