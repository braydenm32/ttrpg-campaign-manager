-- A map's picture with a layer lifted off goes to players only while it is known to be right (written
-- 2 January 2027). Tested by supabase/tests/lift_guard.sql, any_order.sh and latest.sql (run.sh). No table or
-- index changes, nothing saved is changed, nothing is deleted, and it is safe to run more than once. It needs
-- nothing but what was live on 20 December 2026 (20261216000000_campaign_pages.sql is the last it builds on) and
-- can go live before or after any change written since. The app offers "Players can lift this" only once this is
-- here (lifts_guarded, below).
--
-- Where the GM lets players lift a layer off a map (a roof), players get one more painted picture of the map,
-- carried by a pin with no place on it, as an earlier picture is ("lift" on the pin: src/liftPins.ts). A GM's
-- other device, still on a version of the app that knows nothing of these, makes a layer GM only and paints the
-- players' ordinary picture again without it, but leaves the lifted one as it was, with that layer on it. So:
--  - such a pin says which ordinary picture it was made beside ("of": that file's id, time and size), and goes out
--    only while that is still the map's picture, as the cloud has it. A pin that doesn't say goes to nobody;
--  - a lifted picture's file goes out by way of such a pin alone. Its id can be worked out from the map's, so a
--    picture named in a page's or a pin's words, where somebody got it in there, sends nothing. And so nothing
--    under fog either: a pin with no place counts as covered (fog_pin_revealed).
-- Everything else players receive stays as it is, to the letter.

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

select pg_temp.swap('public.player_view(uuid, uuid)', '20270102100000', array[
  array[$a$        and public.fog_pin_revealed(m.data->'fog', p.data)
    ) dated
$a$,
    $b$        and public.fog_pin_revealed(m.data->'fog', p.data)
        -- >>> 20270102100000: a picture with a layer lifted off only beside the picture of the map it was made with
        -- (the app's own words for a file, `stamp` in src/pictureFit.ts: id@time:size).
        and (not (p.data ? 'lift') or p.data->'lift'->>'of' = (
          select f.id || '@' || coalesce(f.data->>'updatedAt', f.data->>'createdAt') || ':' || (f.data->>'size') from live f
          where f.table_name = 'assets' and f.id = coalesce(nullif(m.data->>'playerImageId', ''), m.data->>'imageId')))
        -- <<< 20270102100000
    ) dated
$b$],
  array[$a$    ) and a.id not in (select img from fogged)
$a$,
    $b$    ) and a.id not in (select img from fogged)
      -- >>> 20270102100000: and the file of one (it says so in its tags, or such a pin of any kind shows it) only by way
      -- of a pin this viewer gets.
      and (not (coalesce(a.data->'tags' @> '["map", "drawn", "players", "lift"]'::jsonb, false)
          or a.id in (select coalesce(substring(p.data->>'note' from 'asset:([0-9a-fA-F-]{36})'), '') from live p where p.table_name = 'pins' and p.data ? 'lift'))
        or a.id in (select coalesce(substring(p.data->>'note' from '^!\[\]\(asset:([0-9a-fA-F-]{36})\)$'), '') from pins p where p.data ? 'lift'))
      -- <<< 20270102100000
$b$]
]);

drop function pg_temp.swap(regprocedure, text, text[]);

-- Whether the two rules above are here. The app asks before it offers "Players can lift this" (src/liftsAllowed.ts).
create or replace function public.lifts_guarded() returns boolean
language sql immutable set search_path = '' as $$ select true $$;
revoke execute on function public.lifts_guarded() from public, anon;
grant execute on function public.lifts_guarded() to authenticated;
