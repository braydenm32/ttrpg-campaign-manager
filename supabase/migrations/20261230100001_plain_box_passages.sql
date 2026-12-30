-- Secret passages typed where none are offered stay secret (30 December 2026; the audit's LEAKS-6, S4 on
-- the owner's list). Tested by supabase/tests/plain_box_passages.sql and latest.sql (run.sh). No table or
-- index changes, nothing saved is changed, and it is safe to run more than once. It needs nothing but what
-- was live on 20 December 2026, can go live before or after any other change of 30 December 2026, and
-- needs no new version of the app.
--
-- A ":::gm" passage was taken out of every text players read except four plain boxes: a world's
-- description, a campaign's description, a page's one-line summary and a page's details. The app offers no
-- passages there, but one typed there by habit went to players and to a stranger with the public link.
-- From here on those four go through player_text like every other text:
--  - passages come out whoever they are for: a ":::for Name" typed in one of these boxes reaches nobody
--    (the boxes are drawn plain, on shared screens too, with nothing to mark it as one player's). It
--    hides more, never less;
--  - a detail that is all one passage isn't sent at all, so its name doesn't stand there with nothing
--    beside it;
--  - a campaign's description also keeps back the name behind a labelled link to a page the viewer
--    doesn't get ("[[Sister Vey|the nun]]" reads "the nun"), as everywhere else;
--  - a player who edits their own character no longer gets the passage, so their form can't send it back.
--    It is kept for the GM: a detail that was all passage stays where it is, and when a player writes a
--    new summary, or new words in a detail that held a passage too, the passage goes to the page's GM
--    notes, or to a detail of the same name marked GM only.
-- The one web page the app saves does the same on the device (src/export/publicCopy.ts).

-- ---------- helpers ----------

-- Text from a plain box, without the passages in it. Most have none and stay exactly as they are.
create or replace function public.player_plain(t text) returns text
language sql immutable set search_path = '' as $$
  select case when t is null or strpos(t, ':::') = 0 then t else public.player_text(t, '{}'::text[]) end
$$;

-- The passages player_plain takes out, as they were typed ('' when there are none), closed if they
-- weren't. It reads the lines as player_text does: change the two together.
create or replace function public.gm_passages(t text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  line text;
  kept text[] := '{}';
  depth integer := 0;
  op text[];
begin
  if t is null or strpos(t, ':::') = 0 then
    return '';
  end if;
  foreach line in array string_to_array(regexp_replace(t, E'\r\n?', E'\n', 'g'), E'\n') loop
    op := regexp_match(line, '^[ \t]*:::[ \t]*(foryou|(?:gm|for)(?![a-z0-9]))(.*)$', 'i');
    if op is not null then
      kept := kept || line;
      if op[2] !~ (case when lower(op[1]) = 'for' then '^[ \t]+(.+?):::(.*):::[ \t]*$' else '^[: \t]*([^: \t].*?)[ \t]*:::[ \t]*$' end) then
        depth := depth + 1;
      end if;
    elsif depth > 0 then
      kept := kept || line;
      if line ~ '^[ \t]*:::[ \t]*$' then
        depth := depth - 1;
      end if;
    end if;
  end loop;
  return array_to_string(kept || array_fill(':::'::text, array[depth]), E'\n');
end $$;

-- Whether anything of a detail is left once its passages are out (an empty one always was, and is).
create or replace function public.detail_open(f jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select public.app_trim(coalesce(f->>'value', '')) = '' or public.app_trim(coalesce(public.player_plain(f->>'value'), '')) <> ''
$$;

-- The passages in a character's details that a player's new ones leave out, each as a GM-only detail of the
-- same name. (One that is all passage never reached the player and stays as it is: detail_page_visible.)
create or replace function public.passages_kept(was jsonb, now jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', coalesce(s->>'key', ''), 'value', public.gm_passages(s->>'value'), 'gm', true) order by k), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(was) = 'array' then was else '[]'::jsonb end) with ordinality as sl(s, k)
  where jsonb_typeof(s) = 'object' and coalesce(s->>'gm', '') <> 'true' and public.detail_open(s) and public.gm_passages(s->>'value') <> ''
    and not exists (select 1 from jsonb_array_elements(now) f where strpos(coalesce(f->>'value', ''), public.gm_passages(s->>'value')) > 0)
$$;
revoke execute on function public.player_plain(text), public.gm_passages(text), public.detail_open(jsonb), public.passages_kept(jsonb, jsonb) from public, anon, authenticated;

-- As in 20261209000000_link_details.sql (a detail reaches a viewer only with the page it links to), plus:
-- never one that is all passage. The players' forms (below) keep the ones this says no to.
create or replace function public.detail_page_visible(wid uuid, f jsonb, viewer uuid) returns boolean
language sql stable set search_path = '' as $$
  select jsonb_typeof(f) is distinct from 'object' or (public.detail_open(f) and (coalesce(f->>'to', '') = '' or exists (
    select 1 from public.records r
    where r.world_id = wid and r.table_name = 'entities' and r.id = f->>'to' and not r.deleted and r.data is not null
      and public.entity_visible_to(r.data, viewer) and coalesce(r.data->>'template', '') <> 'true')))
$$;
revoke execute on function public.detail_page_visible(uuid, jsonb, uuid) from public, anon, authenticated;

-- ---------- what players receive, and what their forms write ----------

-- Changes parts of a function as it is on the server now: each pair is the words there today and the
-- words that take their place. The rest stays exactly as it is, so changes to one function can go live
-- in any order. A function that already holds this change (its mark) is left alone, and if the words
-- aren't there just once this stops with an error and nothing at all is changed.
create or replace function pg_temp.swap(fn regprocedure, mark text, pairs text[]) returns void
language plpgsql as $swap$
declare
  src text := pg_get_functiondef(fn);
  i integer;
begin
  if strpos(src, mark) > 0 then
    return;
  end if;
  for i in 1 .. array_length(pairs, 1) loop
    if (length(src) - length(replace(src, pairs[i][1], ''))) <> length(pairs[i][1]) then
      raise exception '% isn''t as this change expects (part % of it). Nothing was changed.', fn, i;
    end if;
    src := replace(src, pairs[i][1], pairs[i][2]);
  end loop;
  if strpos(src, mark) = 0 then
    raise exception 'This change to % has no mark.', fn;
  end if;
  execute src;
end $swap$;

select pg_temp.swap('public.player_view(uuid, uuid)', '20261230100001', array[
  array[$a$public.player_links(data->>'description', (select page_names from pagenames))$a$,
    $b$public.player_links(public.player_plain(data->>'description'), (select page_names from pagenames))$b$],
  array[$a$then f || jsonb_build_object('value', public.player_links(f->>'value', (select page_names from pagenames))) else f end)$a$,
    $b$then f || jsonb_build_object('value', public.player_links(public.player_plain(f->>'value'), (select page_names from pagenames))) else f end)$b$],
  array[$a$            where coalesce(f->>'gm', '') <> 'true'
$a$,
    $b$            where coalesce(f->>'gm', '') <> 'true'
              -- >>> 20261230100001: passages come out of a detail, and one that is all passage stays back whole.
              and public.detail_open(f)
              -- <<< 20261230100001
$b$],
  array[$a$jsonb_build_object('summary', public.player_links(data->>'summary', (select page_names from pagenames)))$a$,
    $b$jsonb_build_object('summary', public.player_links(public.player_plain(data->>'summary'), (select page_names from pagenames)))$b$],
  array[$a$'campaigns', coalesce((select jsonb_agg((case when viewer is null then data - 'schedule' - 'booked' else data end)
$a$,
    $b$'campaigns', coalesce((select jsonb_agg((case when viewer is null then data - 'schedule' - 'booked' else data end)
        -- >>> 20261230100001: a campaign's description like every other text.
        || case when jsonb_typeof(data->'description') = 'string'
            then jsonb_build_object('description', public.player_links(public.player_plain(data->>'description'), (select page_names from pagenames))) else '{}'::jsonb end
        -- <<< 20261230100001
$b$],
  array[$a$'description', coalesce(data->'description', '""'::jsonb), 'system'$a$,
    $b$'description', coalesce(public.player_links(public.player_plain(data->>'description'), (select page_names from pagenames)), ''), 'system'$b$]
]);

-- "Edit my character", the newer call and the one copies of the app from before 3 December 2026 make.
select pg_temp.swap('public.edit_my_character(uuid, text, text, jsonb, text, jsonb)', '20261230100001', array[
  array[$a$coalesce(public.player_links(s->>'value', names), '') = f->>'value'$a$,
    $b$coalesce(public.player_links(public.player_plain(s->>'value'), names), '') = f->>'value'$b$],
  array[$a$      from jsonb_array_elements(mine) with ordinality as fl(f, k);
$a$,
    $b$      from jsonb_array_elements(mine) with ordinality as fl(f, k);
    -- 20261230100001: a GM-only passage in a detail the player rewrote is kept for the GM.
    kept := kept || public.passages_kept(row_data->'fields', kept);
$b$],
  array[$a$jsonb_build_object('summary', left(coalesce(summary, ''), 500)) else '{}'::jsonb end
$a$,
    $b$jsonb_build_object('summary', left(coalesce(summary, ''), 500))
              -- 20261230100001: and one in the summary they rewrote goes to the page's GM notes.
              || case when public.gm_passages(r.data->>'summary') <> '' then jsonb_build_object('gmNotes', public.app_trim(coalesce(r.data->>'gmNotes', '') || E'\n\n' || public.gm_passages(r.data->>'summary'))) else '{}'::jsonb end
            else '{}'::jsonb end
$b$]
]);
select pg_temp.swap('public.edit_my_character(uuid, text, text, jsonb, text)', '20261230100001', array[
  array[$a$          'fields', clean || coalesce($a$,
    $b$          -- 20261230100001: GM-only passages the player's words leave out are kept for the GM (see the newer call).
          'fields', clean || public.passages_kept(r.data->'fields', clean) || coalesce($b$],
  array[$a$          'updatedAt', (extract(epoch from now()) * 1000)::bigint),
$a$,
    $b$          'updatedAt', (extract(epoch from now()) * 1000)::bigint)
          || case when public.gm_passages(r.data->>'summary') <> '' then jsonb_build_object('gmNotes', public.app_trim(coalesce(r.data->>'gmNotes', '') || E'\n\n' || public.gm_passages(r.data->>'summary'))) else '{}'::jsonb end,
$b$]
]);

-- One detail from a phone tile.
select pg_temp.swap('public.set_my_detail(uuid, text, text, text, text)', '20261230100001', array[
  array[$a$    if coalesce(public.player_links(now_value, names), '') <> expected then
      return jsonb_build_object('ok', false, 'value', coalesce(public.player_links(now_value, names), ''));
$a$,
    $b$    -- 20261230100001: as the player was shown it, without its passages.
    if coalesce(public.player_links(public.player_plain(now_value), names), '') <> expected then
      return jsonb_build_object('ok', false, 'value', coalesce(public.player_links(public.player_plain(now_value), names), ''));
$b$],
  array[$a$            || jsonb_build_object('value', left(coalesce(value, ''), 2000)))
$a$,
    $b$            || jsonb_build_object('value', left(coalesce(value, ''), 2000)))
          -- 20261230100001: a GM-only passage the new words leave out becomes a GM-only detail of the same name.
          || case when public.gm_passages(now_value) <> '' and strpos(coalesce(value, ''), public.gm_passages(now_value)) = 0
               then jsonb_build_object('fields', jsonb_set(r.data->'fields', array[pos::text],
                      ((r.data->'fields'->pos) - 'to' - 'when') || jsonb_build_object('value', left(coalesce(value, ''), 2000)))
                    || jsonb_build_array(jsonb_build_object('key', set_my_detail.key, 'value', public.gm_passages(now_value), 'gm', true)))
               else '{}'::jsonb end
$b$]
]);

drop function pg_temp.swap(regprocedure, text, text[]);
