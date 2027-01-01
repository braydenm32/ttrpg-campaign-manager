-- A token on a map goes out with its known facts only (30 December 2026; the audit's LEAKS-7, S5 on the
-- owner's list). Tested by supabase/tests/token_facts.sql and latest.sql (run.sh). No table or index
-- changes, nothing saved is changed, and it is safe to run more than once. It needs nothing but what was
-- live on 20 December 2026, can go live before or after any other change of 30 December 2026, and needs
-- no new version of the app.
--
-- Until now whatever was kept inside a pin's "token" went to players, and to a stranger with the public
-- link, as it was. The app keeps nothing secret there, but a token put down by an old test build can
-- still hold who may move it ("movers", players' account ids), and a field added there one day would
-- have gone out with nothing to stop it. From here on a token is built again from the three things
-- players' screens draw it by, as the app itself writes one (cleanToken in src/mapTokens.ts):
--  - its side: "pc", "ally", or "foe" for anything else;
--  - the combatant it stands for ("fighter", an id), when it has one;
--  - its size, when it is one the app knows (TOKEN_SIZES in src/tokenSizes.ts). A new size there needs a
--    line here too: until it has one, players see that token one square wide.

-- A token as players may have it, or null when the pin isn't a token.
create or replace function public.player_token(token jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when token is null or token in ('null'::jsonb, 'false'::jsonb, '""'::jsonb, '0'::jsonb) then null else
    jsonb_build_object('side', case when token->>'side' in ('pc', 'ally') then token->>'side' else 'foe' end)
    || case when jsonb_typeof(token->'fighter') = 'string' and token->>'fighter' ~ '^[A-Za-z0-9_-]{1,80}$'
         then jsonb_build_object('fighter', token->'fighter') else '{}'::jsonb end
    || case when jsonb_typeof(token->'size') = 'string' and token->>'size' in ('large', 'huge', 'gargantuan')
         then jsonb_build_object('size', token->'size') else '{}'::jsonb end
  end
$$;
revoke execute on function public.player_token(jsonb) from public, anon, authenticated;

-- As in 20261211000000_pin_dates.sql, with the one part marked 20261230110001.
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
  -- >>> 20261230110001: the token goes out rebuilt from its known facts (player_token), never as it is kept.
  result jsonb := (pin - 'since' - 'until' - 'stages' - 'sinceGm' - 'untilGm' - 'token')
    || case when public.player_token(pin->'token') is null then '{}'::jsonb else jsonb_build_object('token', public.player_token(pin->'token')) end;
  -- <<< 20261230110001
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
