-- A deleted cloud world's place stays its owner's (S7, LIVE-3, written 30 December 2026).
-- Tested by supabase/tests/world_places.sql and latest.sql (run.sh). One new table that nobody can read
-- or change from the app; nothing is deleted, nothing players receive changes, and it is safe to run
-- more than once. It can go live on its own, before or after any other change and any version of the app.
--
-- A world keeps its id for life, on every device that has a copy. When its owner deletes the cloud copy,
-- the id was free again: a co-GM whose device still had the world could press "Upload again" and become
-- the OWNER of the world's cloud copy, with the real owner shut out of their own world. Now the server
-- remembers whose each deleted world was:
--  - that account can upload it again whenever it likes, as before;
--  - anyone else is refused with a sentence the app shows.
-- When an account is deleted its places are forgotten with it: the person may start again with a new
-- account and the worlds on their device, and a table whose GM has left for good can carry on.
-- Worlds deleted before this went live are not known, so their places are as open as they were.

create table if not exists public.world_places (
  world_id uuid primary key,
  owner uuid not null references auth.users (id) on delete cascade,
  deleted_at timestamptz not null default now()
);
create index if not exists world_places_owner on public.world_places (owner);
alter table public.world_places enable row level security;
revoke all on public.world_places from public, anon, authenticated;

create or replace function public.keep_world_place() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- The owner's account going takes its worlds with it: nothing to remember then.
  insert into public.world_places (world_id, owner)
    select old.id, u.id from auth.users u where u.id = old.owner
    on conflict (world_id) do update set owner = excluded.owner, deleted_at = now();
  return null;
end $$;
revoke execute on function public.keep_world_place() from public, anon, authenticated;
drop trigger if exists keep_world_place on public.cloud_worlds;
create trigger keep_world_place after delete on public.cloud_worlds
  for each row execute function public.keep_world_place();

create or replace function public.world_place_is_mine() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.world_places p where p.world_id = new.id and p.owner is distinct from new.owner) then
    raise exception 'This world’s place in the cloud belongs to the account that first put it there, so only that account can upload it again. Ask them to, or keep working on this device.' using hint = 'place-kept';
  end if;
  return new;
end $$;
revoke execute on function public.world_place_is_mine() from public, anon, authenticated;
drop trigger if exists world_place_is_mine on public.cloud_worlds;
create trigger world_place_is_mine before insert or update of id on public.cloud_worlds
  for each row execute function public.world_place_is_mine();
