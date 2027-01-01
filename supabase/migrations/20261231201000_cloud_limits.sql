-- Limits on what one account can put in the cloud database (S3, LEAKS-2, written 30 December 2026).
-- Tested by supabase/tests/cloud_limits.sql and latest.sql (run.sh). No table changes, nothing is
-- deleted, nothing players receive changes, and it is safe to run more than once. It can go live on its
-- own, before or after any other change and any version of the app.
--
-- Files have had a limit since 20261215000000_storage_limits.sql (300 MB an account); writing had none,
-- so one account could fill the whole database, which every world shares. Three limits:
--  - one thing (a page, a map, a session: one row) of at most 2 MB of writing. The biggest in the Vael
--    Ardith example is a session of 57 KB, so this is about 37 times that. Something that is already
--    bigger may still be saved as long as it does not grow;
--  - one world of at most 50,000 things. Vael Ardith has 645. Things that were deleted don't count, but
--    the marks they leave behind do, up to 100,000 rows in all, so making and deleting for ever is not
--    a way round it. Only NEW things are refused: a world that is full still saves changes and deletes;
--  - one account of at most 50 worlds in the cloud. Worlds it was invited to don't count.
-- Each is refused with a sentence the app shows as it stands, and a hint the app can tell them apart
-- by (row-too-big, world-full, too-many-worlds).

create or replace function public.record_not_too_big() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  most constant integer := 2 * 1024 * 1024;
  size integer := octet_length(new.data::text);
  was integer;
begin
  if size is null or size <= most then
    return new;
  end if;
  -- Already this big before the limit (or saved over by itself): it may stay, not grow.
  select octet_length(r.data::text) into was from public.records r where r.table_name = new.table_name and r.id = new.id;
  if was >= size then
    return new;
  end if;
  raise exception 'It is too big for the cloud, which keeps up to 2 MB of writing for each page, map or session. Split it in two, or make it shorter.' using hint = 'row-too-big';
end $$;
revoke execute on function public.record_not_too_big() from public, anon, authenticated;
drop trigger if exists record_not_too_big on public.records;
create trigger record_not_too_big before insert or update of data on public.records
  for each row execute function public.record_not_too_big();

-- Counted once for each batch the app sends, and only when the batch really added something new.
create or replace function public.world_not_too_full() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  wid uuid;
  living bigint;
  every bigint;
begin
  for wid in select distinct a.world_id from added a loop
    select count(*) into every from (select 1 from public.records r where r.world_id = wid limit 100001) x;
    if every <= 50000 then
      continue;
    end if;
    select count(*) into living from (select 1 from public.records r where r.world_id = wid and not r.deleted limit 50001) x;
    if living > 50000 or every > 100000 then
      raise exception 'This world has reached the most the cloud keeps for one world: 50,000 things (pages, pins, files and so on). Delete some you no longer need, then sync again.' using hint = 'world-full';
    end if;
  end loop;
  return null;
end $$;
revoke execute on function public.world_not_too_full() from public, anon, authenticated;
drop trigger if exists world_not_too_full on public.records;
create trigger world_not_too_full after insert on public.records
  referencing new table as added for each statement execute function public.world_not_too_full();

create or replace function public.account_not_too_many_worlds() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- A world put there for somebody else is refused by the table's own rule, not counted here.
  if new.owner is distinct from auth.uid() or exists (select 1 from public.cloud_worlds w where w.id = new.id) then
    return new;
  end if;
  if (select count(*) from public.cloud_worlds w where w.owner = new.owner) >= 50 then
    raise exception 'Your account already keeps 50 worlds in the cloud, which is the most. Delete the cloud copy of one you no longer use, then try again.' using hint = 'too-many-worlds';
  end if;
  return new;
end $$;
revoke execute on function public.account_not_too_many_worlds() from public, anon, authenticated;
drop trigger if exists account_not_too_many_worlds on public.cloud_worlds;
create trigger account_not_too_many_worlds before insert on public.cloud_worlds
  for each row execute function public.account_not_too_many_worlds();
