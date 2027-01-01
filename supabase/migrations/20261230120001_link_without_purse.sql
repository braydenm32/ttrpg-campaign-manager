-- A public wiki link no longer carries the party's purse (30 December 2026; the audit's LIVE-8, S12 on the
-- owner's list). Tested by supabase/tests/link_without_purse.sql and latest.sql (run.sh). No table or
-- index changes, nothing saved is changed, and it is safe to run more than once. It needs nothing but what
-- was live on 20 December 2026, can go live before or after any other change of 30 December 2026, and
-- needs no new version of the app: a reader's copy has no screen that shows the purse.
--
-- What the party has in its purse (World.partyCoin) is for the table. Players who joined get it as before;
-- a stranger with the link (no viewer) doesn't. The one web page the app saves never held it.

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

select pg_temp.swap('public.player_view(uuid, uuid)', '20261230120001', array[
  array[$a$case when viewer is null then 'safety' else '' end)
$a$,
    $b$case when viewer is null then 'safety' else '' end
        -- >>> 20261230120001: nor the party's purse for a public wiki link.
        - case when viewer is null then 'partyCoin' else '' end)
        -- <<< 20261230120001
$b$]
]);

drop function pg_temp.swap(regprocedure, text, text[]);
