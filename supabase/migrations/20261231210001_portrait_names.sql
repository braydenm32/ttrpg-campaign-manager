-- New portraits are named without the player's account number (30 December 2026; the audit's LIVE-8, the
-- second half of S12 on the owner's list). Tested by supabase/tests/portrait_names.sql and latest.sql
-- (run.sh). No table or index changes, nothing saved is changed, and it is safe to run more than once.
--
-- A player's portrait is kept in a file named "portrait-<their account number>-<a random id>", and the name
-- goes wherever the picture goes: to every player, and to a stranger with the public link. The number is
-- how the server knows whose a file is, so it can't just be left out. From here on a new one may be
-- "portrait-<a tag>-<a random id>": the tag is worked out from the account number one way only, so the
-- server still knows whose it is and nobody can read the number back from it. Old files keep their names.
--
-- When it can go live: before or after the new app (an app that finds no my_portrait_tag here, and one from
-- before this, names files as they always did, and those are still taken), and before or after any other
-- change of 30 December 2026 but one: when 20261231204000_portraits_make_room.sql (S11) goes live after
-- this, run this once more. Until then new pictures keep the old kind of name; nothing breaks.

-- ---------- whose a file is ----------

create or replace function public.portrait_tag(who text) returns text
language sql immutable set search_path = '' as $$
  select md5('the warded atlas, portrait of ' || lower(who))::uuid::text
$$;

-- Whether a file's name says this account sent it, by its number (as until now) or by its tag.
create or replace function public.portrait_of(file text, who text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(file ~ ('^portrait-(' || who || '|' || public.portrait_tag(who) || ')-[0-9a-f-]{36}$'), false)
$$;
revoke execute on function public.portrait_tag(text), public.portrait_of(text, text) from public, anon, authenticated;

-- What the app puts in a new portrait's name: the caller's own tag, never anyone else's.
create or replace function public.my_portrait_tag() returns text
language sql stable security definer set search_path = '' as $$
  select public.portrait_tag((select auth.uid())::text)
$$;
revoke execute on function public.my_portrait_tag() from public, anon;
grant execute on function public.my_portrait_tag() to authenticated;

-- Whether a file name is the caller's own portrait: for the storage rule, which runs as the caller.
create or replace function public.my_portrait_name(file text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.portrait_of(file, (select auth.uid())::text), false)
$$;
revoke execute on function public.my_portrait_name(text) from public, anon;
grant execute on function public.my_portrait_name(text) to authenticated;

-- ---------- everything that asked by the number asks portrait_of ----------

-- The functions as they are on the server now, with only that test changed: set_my_portrait,
-- request_character, answer_character_request, portraits_kept, and S11's own when it is live. If one asks
-- in a way this doesn't know, it stops with an error and nothing at all is changed.
do $do$
declare
  fn regprocedure;
  src text;
begin
  for fn in
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.prosrc ~ 'portrait-'' \|\|'
  loop
    src := pg_get_functiondef(fn);
    -- file ~ ('^portrait-' || me::text || '-[0-9a-f-]{36}$'), and the same with !~
    src := regexp_replace(src, '([a-z][a-z_.]*(?:->>''[A-Za-z]+''|\([a-z.]+\))?) (!?)~ \(''\^portrait-'' \|\| ([a-z_.():]+(?: auth\.uid\(\)\)::text)?) \|\| ''-\[0-9a-f-\]\{36\}\$''\)', '(\2public.portrait_of(\1, \3))', 'g');
    src := replace(src, '(!public.portrait_of(', '(not public.portrait_of(');
    -- o.name like wid::text || '/portrait-' || (select auth.uid())::text || '-%'
    src := regexp_replace(src, 'o\.name like wid::text \|\| ''/portrait-'' \|\| (\(select auth\.uid\(\)\)::text|me(?:::text)?) \|\| ''-%''', '(o.name like wid::text || ''/portrait-%'' and public.portrait_of(storage.filename(o.name), \1))', 'g');
    -- strpos(file, 'portrait-' || coalesce(r.updated_by::text, '?') || '-') <> 1
    src := replace(src, $a$strpos(file, 'portrait-' || coalesce(r.updated_by::text, '?') || '-') <> 1$a$, $b$not public.portrait_of(file, coalesce(r.updated_by::text, '?'))$b$);
    if src ~ 'portrait-'' \|\|' then
      raise exception '% asks whose a portrait is in a way this change doesn''t know. Nothing was changed.', fn;
    end if;
    execute src;
  end loop;
end $do$;

-- The rule for sending one, as it is now (20261215000000_storage_limits.sql, or S11's) with that one test changed.
drop policy if exists "players upload their portraits" on storage.objects;
do $do$
begin
  execute $p$
create policy "players upload their portraits" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'assets'
    and array_length(storage.foldername(name), 1) = 1
    and public.world_folder_ok(name)
    and public.is_world_member(((storage.foldername(name))[1])::uuid)
    and public.my_portrait_name(storage.filename(name))
    and $p$ || case when to_regprocedure('public.portrait_room(uuid)') is null
      then 'public.portraits_kept(((storage.foldername(name))[1])::uuid) < 20'
      else 'public.portrait_room(((storage.foldername(name))[1])::uuid) = ''ok''' end || $p$
    and coalesce((metadata->>'size')::bigint, 0) <= 3 * 1024 * 1024
  )$p$;
end $do$;
