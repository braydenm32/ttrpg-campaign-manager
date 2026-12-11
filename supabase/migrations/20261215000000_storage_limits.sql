-- Cloud space per account (item 45, December 2026). Tested by supabase/tests/storage_limits.sql and
-- latest.sql (run.sh). No change to records or to anything players receive, and safe to run more than once.
--
-- Everyone shares the free plan's 1 GB of files, so each account may keep 300 MB of files in the cloud:
-- the files of every world it owns (the "assets" bucket, folder <world id>, players' portraits in those
-- worlds included) and its own map-piece packs (the "map-packs" bucket, folder <user id>). Once an
-- account has that much, its new files are refused (a GM or co-GM uploading into its worlds, or a pack
-- picture of its own): the app keeps them on the device and says so in the sync note
-- (src/cloud/sync.ts, STORAGE_FULL), and everything else keeps syncing. The check is on what is kept
-- already, so the last file in can take an account past 300 MB by up to one file (50 MB at most).
-- A full account can't upload a new copy of a file it has either (the app uploads with upsert, and
-- Postgres checks the insert rule on that too), or replacing small files with big ones would get round
-- the limit; deleting a file makes room. Moving a file (an update) adds nothing, so it isn't held back.
-- Players' portraits are not refused: there are at most 20 per player in a world, and from here on at
-- most 3 MB each, as set_my_portrait already wanted (20261210000000_players_shop.sql).
--
-- A world's folder must be spelt as the app spells a world id (lower case, with hyphens): the rules
-- read the folder as a uuid, which takes other spellings too, and files under one of those would be
-- counted against nobody (nor would they count towards a player's 20 portraits). Every file live had
-- the usual spelling when this went in.
--
-- An account with a row in storage_limits has that limit instead; a row with no bytes has none. The
-- owner's own account got such a row when this went live (not written here: the repository is public).
-- To change someone's limit, in the SQL Editor:
--   insert into public.storage_limits (user_id, bytes) values ('<user id>', 500 * 1024 * 1024)
--   on conflict (user_id) do update set bytes = excluded.bytes;

create table if not exists public.storage_limits (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- The most this account may keep, in bytes; null for no limit.
  bytes bigint check (bytes is null or bytes >= 0)
);
-- Nobody reads or changes it but these functions and the owner of the project.
alter table public.storage_limits enable row level security;
revoke all on public.storage_limits from public, anon, authenticated;

-- How much an account keeps in the cloud, in bytes.
create or replace function public.storage_used(who uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select sum(coalesce((o.metadata->>'size')::bigint, 0))
    from storage.objects o join public.cloud_worlds c on c.owner = who
    where o.bucket_id = 'assets' and o.name like c.id::text || '/%'
  ), 0) + coalesce((
    select sum(coalesce((o.metadata->>'size')::bigint, 0))
    from storage.objects o
    where o.bucket_id = 'map-packs' and o.name like who::text || '/%'
  ), 0)
$$;

-- The most an account may keep, in bytes, or null for no limit.
create or replace function public.storage_limit(who uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.storage_limits l where l.user_id = who)
    then (select l.bytes from public.storage_limits l where l.user_id = who)
    else 300::bigint * 1024 * 1024 end
$$;

-- Whether an account may add another file.
create or replace function public.storage_has_room(who uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select l is null or public.storage_used(who) < l from (select public.storage_limit(who) as l) x
$$;
-- Only the functions below read other people's numbers.
revoke execute on function public.storage_used(uuid), public.storage_limit(uuid), public.storage_has_room(uuid) from public, anon, authenticated;

-- For the upload rules: whether a GM of this world may add a file to it (its owner has room). Anyone
-- else is told yes, which tells them nothing: the rules let only the world's GMs add files to it.
create or replace function public.world_has_room(wid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.is_world_gm(wid) or coalesce((select public.storage_has_room(c.owner) from public.cloud_worlds c where c.id = wid), true)
$$;
-- For the pack upload rule: whether the person uploading has room.
create or replace function public.i_have_room() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is null or public.storage_has_room((select auth.uid()))
$$;
revoke execute on function public.world_has_room(uuid), public.i_have_room() from public, anon;
grant execute on function public.world_has_room(uuid), public.i_have_room() to authenticated;

-- What the app shows: the space this account uses and may use ("limit" null: no limit).
create or replace function public.my_storage() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select auth.uid()) is null then null else
    jsonb_build_object('used', public.storage_used((select auth.uid())), 'limit', public.storage_limit((select auth.uid()))) end
$$;
-- The same for a world's owner, asked by one of its GMs before uploading (a co-GM's files count
-- against the owner's space); null for anyone else.
create or replace function public.world_storage(wid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_world_gm(wid) then (
    select jsonb_build_object('used', public.storage_used(c.owner), 'limit', public.storage_limit(c.owner), 'mine', c.owner = (select auth.uid()))
    from public.cloud_worlds c where c.id = wid
  ) end
$$;
revoke execute on function public.my_storage(), public.world_storage(uuid) from public, anon;
grant execute on function public.my_storage(), public.world_storage(uuid) to authenticated;

-- Whether a file's world folder is spelt as the app spells a world id.
create or replace function public.world_folder_ok(name text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce((storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false)
$$;
revoke execute on function public.world_folder_ok(text) from public, anon;
grant execute on function public.world_folder_ok(text) to authenticated;

-- The rules for world files, as in 20261022000000_cloud_sync_and_sharing.sql (and the portraits' as in
-- 20261203000000_review_server_fixes.sql), plus: a new file only while there is room, a portrait of
-- 3 MB at most (Storage's first check of an upload has no size yet, so an unknown size passes there;
-- the file itself is checked when it is saved), and the world's folder spelt as the app spells it,
-- moved files included.
drop policy if exists "gms upload world files" on storage.objects;
create policy "gms upload world files" on storage.objects for insert to authenticated
  with check (bucket_id = 'assets' and public.world_folder_ok(name) and public.is_world_gm(((storage.foldername(name))[1])::uuid)
    and public.world_has_room(((storage.foldername(name))[1])::uuid));
drop policy if exists "gms replace world files" on storage.objects;
create policy "gms replace world files" on storage.objects for update to authenticated
  using (bucket_id = 'assets' and public.is_world_gm(((storage.foldername(name))[1])::uuid))
  with check (bucket_id = 'assets' and public.world_folder_ok(name) and public.is_world_gm(((storage.foldername(name))[1])::uuid));
drop policy if exists "players upload their portraits" on storage.objects;
create policy "players upload their portraits" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'assets'
    and array_length(storage.foldername(name), 1) = 1
    and public.world_folder_ok(name)
    and public.is_world_member(((storage.foldername(name))[1])::uuid)
    and storage.filename(name) ~ ('^portrait-' || (select auth.uid())::text || '-[0-9a-f-]{36}$')
    and public.portraits_kept(((storage.foldername(name))[1])::uuid) < 20
    and coalesce((metadata->>'size')::bigint, 0) <= 3 * 1024 * 1024
  );

-- The pack rules, as in 20261105000000_map_packs.sql, plus: a new picture only while there is room.
drop policy if exists "pack owners upload pack pictures" on storage.objects;
create policy "pack owners upload pack pictures" on storage.objects for insert to authenticated
  with check (bucket_id = 'map-packs' and (storage.foldername(name))[1] = (select auth.uid())::text
    and coalesce((storage.foldername(name))[2], '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.i_have_room());
