-- Players reading a session get the pages that came up in play, not every one that was planned
-- (30 December 2026; the audit's SESSION-31). Tested by supabase/tests/pages_in_play.sql and latest.sql
-- (run.sh). No table or index changes, nothing saved is changed, and it is safe to run more than once. It
-- needs nothing but what was live on 20 December 2026, can go live before or after any other change of
-- 30 December 2026, and needs no new version of the app (one that is newer shows the GM the same list
-- when they look as a player).
--
-- A session keeps the pages its plan linked (Session.entityIds), and players who read it got the name of
-- each one they may see: none GM only, but who and where the GM had planned and didn't use. From here on
-- they get those that came up in play, by the app's own sum (featuredInPlay in src/sessions.ts, what Wrap
-- up counts): added after play began, or in the scene, the fight or the place at the Lectern. A session
-- nobody pressed "Start playing" on has no mark of what was only planned: once it has been played (marked
-- played, or it has a recap; for one from before 27 November 2026 also when its day has passed) its pages
-- go out as before; until then none do.
-- src/sessions.ts has the same sum for what the GM sees as a player and for the one web page
-- (pagesPlayersRead): change the two together.

create or replace function public.pages_in_play(s jsonb) returns text[]
language sql stable set search_path = '' as $$
  with linked as (
    select e, k from jsonb_array_elements_text(case when jsonb_typeof(s->'entityIds') = 'array' then s->'entityIds' else '[]'::jsonb end) with ordinality as l(e, k)
  ),
  -- In a scene, a fight or the Lectern's place.
  used as (
    select s->'lectern'->>'sceneId' as e
    union select jsonb_array_elements_text(case when jsonb_typeof(s->'lectern'->'presentIds') = 'array' then s->'lectern'->'presentIds' else '[]'::jsonb end)
    union select c->>'entityId' from jsonb_array_elements(case when jsonb_typeof(s->'lectern'->'combat'->'combatants') = 'array' then s->'lectern'->'combat'->'combatants' else '[]'::jsonb end) c
  )
  select coalesce(array_agg(l.e order by l.k) filter (where case
      when coalesce(s->>'startedAt', '0') in ('', '0', 'false') then
        coalesce(s->>'playedAt', '') <> '' or btrim(coalesce(s->>'recap', '')) <> ''
        -- (its date going by counts only for one made before "Mark as played" existed: isPlayed in src/sessions.ts)
        or (coalesce(s->>'date', '') <> '' and s->>'date' < to_char(current_date, 'YYYY-MM-DD') and coalesce(case when jsonb_typeof(s->'createdAt') = 'number' then (s->>'createdAt')::numeric end, 0) < 1795737600000)
      when l.e in (select u.e from used u where u.e is not null) then true
      when jsonb_typeof(s->'playStart') = 'object' then
        not coalesce(case when jsonb_typeof(s->'playStart'->'entityIds') = 'array' then s->'playStart'->'entityIds' end ? l.e, false)
      -- Started before the app kept what was planned: all of them, unless the Lectern says who was there.
      else not exists (select 1 from used u where coalesce(u.e, '') <> '')
    end), '{}'::text[])
  from linked l
$$;
revoke execute on function public.pages_in_play(jsonb) from public, anon, authenticated;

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

select pg_temp.swap('public.player_view(uuid, uuid)', '20261230130001', array[
  array[$a$jsonb_array_elements_text(data->'entityIds') e where$a$,
    $b$unnest(public.pages_in_play(data)) e -- 20261230130001: only those that came up in play
            where$b$]
]);

drop function pg_temp.swap(regprocedure, text, text[]);
