-- Players' portraits stop eating the GM's cloud space (S11, LEAKS-3, written 30 December 2026).
-- Tested by supabase/tests/portraits_make_room.sql and latest.sql (run.sh). No table or index changes,
-- nothing is deleted when it goes live, nothing players receive changes, and it is safe to run more
-- than once. It can go live on its own, before or after any other change and any version of the app
-- (an older app simply never tidies, and is held to the same limits).
--
-- A player's portrait is kept in the world's files, and counts against its owner's 300 MB. Until now a
-- player could keep 20 in each world, could send one even when the owner's space was full, and nobody
-- but a GM could remove one, so every picture ever tried stayed for good. Now:
--  - a new portrait is refused while the world's owner has no room, as the GMs' own files are;
--  - a player keeps at most 10 portraits in a world, and sends no more once theirs come to 12 MB there
--    (the app's own are about 0.1 MB each);
--  - a player can take their portrait off a character they play (take_off_my_portrait);
--  - a player can delete the portraits they sent that are shown nowhere (tidy_my_portraits names them,
--    and the app then deletes the files). Never one that is still in use: see portrait_shown.
-- The size of a file is known to these rules only once it is in place: Storage first tries the rule with
-- no size (see 20261215000000_storage_limits.sql). So one file over 3 MB may still get in, and then the
-- 12 MB stops the next one.

-- Whether a portrait is in use anywhere in its world, so its file must stay. It is, when:
--  - anything in the world that is not deleted names it: a character's picture, a token, a handout, what
--    is being shown, a page's words, a session;
--  - a GM has changed its entry among the world's files (they took it for their own);
--  - a request for a new character carries it, unless the character's page has it or has moved on;
--  - players' notes or a suggested change to a page name it;
--  - it was sent in the last hour and never used: its form may still be open.
create or replace function public.portrait_shown(wid uuid, file text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.records r
      where r.world_id = wid and not r.deleted and not (r.table_name = 'assets' and r.id = file) and strpos(r.data::text, file) > 0)
    or exists (
      select 1 from public.records r
      where r.world_id = wid and r.table_name = 'assets' and r.id = file and not r.deleted
        and strpos(file, 'portrait-' || coalesce(r.updated_by::text, '?') || '-') <> 1)
    or exists (
      select 1 from public.character_requests q
      where q.world_id = wid and q.sheet->>'portrait' = file
        and not (q.status = 'approved' and exists (
          select 1 from public.records r where r.world_id = wid and r.table_name = 'entities' and r.id = q.entity_id)))
    or exists (select 1 from public.player_notes n where n.world_id = wid and strpos(n.body, file) > 0)
    or exists (select 1 from public.page_suggestions s where s.world_id = wid and strpos(s.suggestion::text, file) > 0)
    or (exists (
        select 1 from storage.objects o
        where o.bucket_id = 'assets' and o.name = wid::text || '/' || file and o.created_at > now() - interval '1 hour')
      and not exists (select 1 from public.records r where r.world_id = wid and r.table_name = 'assets' and r.id = file))
$$;
revoke execute on function public.portrait_shown(uuid, text) from public, anon, authenticated;

-- Whether this file of a world's is a portrait the caller sent (and, to delete it, one shown nowhere).
create or replace function public.my_portrait_file(name text, to_delete boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  me text := auth.uid()::text;
  wid uuid;
  file text := storage.filename(name);
begin
  if me is null or not public.world_folder_ok(name) or array_length(storage.foldername(name), 1) <> 1
     or file !~ ('^portrait-' || me || '-[0-9a-f-]{36}$') then
    return false;
  end if;
  wid := ((storage.foldername(name))[1])::uuid;
  return public.is_world_member(wid) and (not to_delete or not public.portrait_shown(wid, file));
end $$;
revoke execute on function public.my_portrait_file(text, boolean) from public, anon;
grant execute on function public.my_portrait_file(text, boolean) to authenticated;

-- Why this player can send no portrait to this world right now: 'full' (its owner has no room), 'many'
-- (they keep the most they may), or 'ok'. Null for someone who isn't in the world.
create or replace function public.portrait_room(wid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not public.is_world_member(wid) then null
    when not coalesce((select public.storage_has_room(c.owner) from public.cloud_worlds c where c.id = wid), true) then 'full'
    when public.portraits_kept(wid) >= 10 or coalesce((
        select sum((o.metadata->>'size')::bigint) from storage.objects o
        where o.bucket_id = 'assets' and o.name like wid::text || '/portrait-' || (select auth.uid())::text || '-%'), 0) >= 12 * 1024 * 1024 then 'many'
    else 'ok' end
$$;
revoke execute on function public.portrait_room(uuid) from public, anon;
grant execute on function public.portrait_room(uuid) to authenticated;

-- As in 20261215000000_storage_limits.sql, with portrait_room in place of the count of 20.
drop policy if exists "players upload their portraits" on storage.objects;
create policy "players upload their portraits" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'assets'
    and array_length(storage.foldername(name), 1) = 1
    and public.world_folder_ok(name)
    and public.is_world_member(((storage.foldername(name))[1])::uuid)
    and storage.filename(name) ~ ('^portrait-' || (select auth.uid())::text || '-[0-9a-f-]{36}$')
    and public.portrait_room(((storage.foldername(name))[1])::uuid) = 'ok'
    and coalesce((metadata->>'size')::bigint, 0) <= 3 * 1024 * 1024
  );

-- Storage deletes a file only for someone who may also see it, so a player sees the ones they sent.
drop policy if exists "players see the portraits they sent" on storage.objects;
create policy "players see the portraits they sent" on storage.objects for select to authenticated
  using (bucket_id = 'assets' and storage.filename(name) like 'portrait-%' and public.my_portrait_file(name, false));
drop policy if exists "players delete portraits they no longer use" on storage.objects;
create policy "players delete portraits they no longer use" on storage.objects for delete to authenticated
  using (bucket_id = 'assets' and storage.filename(name) like 'portrait-%' and public.my_portrait_file(name, true));

-- The caller's own portraits in this world that are shown nowhere: their entries among the world's files
-- are marked deleted (so the GMs' apps let go of their copies), and the names come back for the app to
-- delete the files.
create or replace function public.tidy_my_portraits(wid uuid) returns setof text
language plpgsql volatile security definer set search_path = '' as $$
declare
  me text := auth.uid()::text;
  file text;
begin
  if me is null or not public.is_world_member(wid) then
    return;
  end if;
  for file in
    select storage.filename(o.name) from storage.objects o
    where o.bucket_id = 'assets' and o.name like wid::text || '/portrait-' || me || '-%'
      and array_length(storage.foldername(o.name), 1) = 1
    limit 40
  loop
    if file ~ ('^portrait-' || me || '-[0-9a-f-]{36}$') and not public.portrait_shown(wid, file) then
      update public.records r set deleted = true, data = null, updated_by = me::uuid
        where r.world_id = wid and r.table_name = 'assets' and r.id = file and not r.deleted;
      return next file;
    end if;
  end loop;
end $$;
revoke execute on function public.tidy_my_portraits(uuid) from public, anon;
grant execute on function public.tidy_my_portraits(uuid) to authenticated;

-- A player takes the portrait they sent off a character they play. A picture the GM chose stays.
create or replace function public.take_off_my_portrait(wid uuid, eid text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null
     or not exists (select 1 from public.character_claims c where c.world_id = wid and c.entity_id = eid and c.user_id = me and c.approved)
     or not public.claimable_character(wid, eid, me) then
    raise exception 'You can only change the picture of a character you play.';
  end if;
  update public.records r
    set data = (r.data - 'imageId') || jsonb_build_object('updatedAt', (extract(epoch from now()) * 1000)::bigint), updated_by = me
    where r.world_id = wid and r.table_name = 'entities' and r.id = eid and not r.deleted
      and r.data->>'imageId' ~ ('^portrait-' || me::text || '-[0-9a-f-]{36}$');
  return found;
end $$;
revoke execute on function public.take_off_my_portrait(uuid, text) from public, anon;
grant execute on function public.take_off_my_portrait(uuid, text) to authenticated;
