-- A co-GM link runs out after 7 days (S8, LEAKS-8, written 30 December 2026).
-- Tested by supabase/tests/cogm_links_run_out.sql and latest.sql (run.sh). One new column on
-- gm_invites; nothing is deleted, nothing players receive changes, and it is safe to run more than once.
-- It can go live on its own, before or after any other change and any version of the app: join_world and
-- invite_preview are left exactly as they are (20261230100000_block_players.sql replaces both).
--
-- A co-GM link gives whoever opens it everything a GM sees. It already works once only, but an unused
-- one worked for ever: a link in an old message could be opened a year later. Now:
--  - a link works for 7 days from when it was made. expires_at says until when (the app shows the date);
--    the server sets it, whatever the app sends, and making a new link starts a new 7 days;
--  - links that are out there on the day this goes live get 7 days from that day;
--  - somebody opening a link that has run out is told so and does not become a GM. The check sits on the
--    one thing the link gives, a co-GM's place in the world (world_members), so no way in can miss it.
-- Co-GMs who already joined are not touched. Player links do not run out.

alter table public.gm_invites add column if not exists expires_at timestamptz not null default now() + interval '7 days';

create or replace function public.gm_invite_seven_days() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.token is distinct from old.token then
    new.created_at := now();
    new.expires_at := now() + interval '7 days';
  else
    new.created_at := old.created_at;
    new.expires_at := old.expires_at;
  end if;
  return new;
end $$;
revoke execute on function public.gm_invite_seven_days() from public, anon, authenticated;
drop trigger if exists gm_invite_seven_days on public.gm_invites;
create trigger gm_invite_seven_days before insert or update on public.gm_invites
  for each row execute function public.gm_invite_seven_days();

create or replace function public.cogm_link_in_time() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_world_gm(new.world_id)
     or exists (select 1 from public.gm_invites g where g.world_id = new.world_id and g.expires_at > now()) then
    return new;
  end if;
  raise exception 'This co-GM link has run out: one works for 7 days. Ask the GM who sent it for a new one.' using hint = 'link-ran-out';
end $$;
revoke execute on function public.cogm_link_in_time() from public, anon, authenticated;
drop trigger if exists cogm_link_in_time on public.world_members;
create trigger cogm_link_in_time before insert or update of role on public.world_members
  for each row when (new.role = 'gm') execute function public.cogm_link_in_time();
