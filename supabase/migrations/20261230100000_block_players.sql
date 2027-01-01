-- Remove and block (30 December 2026, the owner's answer 3a: S9, LAUNCH-4). Tested by
-- supabase/tests/block_players.sql and latest.sql (run.sh). One new table, one new function, and
-- join_world and invite_preview are replaced by themselves with one check more each. Nothing is
-- deleted, nothing players receive changes, and it is safe to run more than once.
--
-- Until now a removed player could open the invite link they first joined with and walk back in.
-- world_blocks is a list, per world, of accounts that may not join it. The world's owner puts someone
-- on it with block_player, which takes them out of the world in the same step (with everything a
-- removal takes: their claims, notes, questions and dates), reads it, and takes them off it again
-- (Unblock is a plain delete). Only the owner: as with removing, not a co-GM and never a player.
--
-- join_world is the only way into a world (rows can't be added to world_members any other way since
-- 20261107000000_security_audit.sql), for the players' link and the co-GM link alike. A blocked
-- account gets from it exactly what a link that was turned off gives (nothing), and the same from
-- invite_preview, so neither says "you are blocked". A co-GM link they try isn't used up.
--
-- It holds an account, not a person: someone can make another account. A new invite link is the
-- answer to that, and the app says so. A public wiki link needs no account, so it isn't held here.

create table if not exists public.world_blocks (
  world_id uuid not null references public.cloud_worlds (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The name they went by at the table, so the owner knows who this is.
  display_name text not null default '' check (length(display_name) <= 60),
  created_at timestamptz not null default now(),
  primary key (world_id, user_id)
);
alter table public.world_blocks enable row level security;
revoke all on public.world_blocks from public, anon, authenticated;
grant select, delete on public.world_blocks to authenticated;
do $$
begin
  drop policy if exists "owners see who is blocked" on public.world_blocks;
  create policy "owners see who is blocked" on public.world_blocks for select to authenticated
    using (public.is_world_owner(world_id));
  drop policy if exists "owners unblock" on public.world_blocks;
  create policy "owners unblock" on public.world_blocks for delete to authenticated
    using (public.is_world_owner(world_id));
end $$;

-- Takes someone out of the world and keeps their account from joining it again.
create or replace function public.block_player(wid uuid, uid uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  shown text;
begin
  if auth.uid() is null or wid is null or uid is null or not public.is_world_owner(wid) then
    raise exception 'Only the world''s owner can block someone.';
  end if;
  if uid = auth.uid() then
    raise exception 'You can''t block yourself.';
  end if;
  -- Holds joins to this world until this is done (see join_world).
  perform 1 from public.cloud_worlds w where w.id = wid for update;
  if exists (select 1 from public.world_blocks b where b.world_id = wid and b.user_id = uid) then
    -- Already blocked (a second press, or another device): out, if they are somehow still in.
    delete from public.world_members m where m.world_id = wid and m.user_id = uid;
    return;
  end if;
  select m.display_name into shown from public.world_members m where m.world_id = wid and m.user_id = uid;
  if not found then
    raise exception 'That person isn''t in this world any more.';
  end if;
  insert into public.world_blocks (world_id, user_id, display_name) values (wid, uid, left(coalesce(shown, ''), 60));
  delete from public.world_members m where m.world_id = wid and m.user_id = uid;
end $$;
revoke execute on function public.block_player(uuid, uuid) from public, anon;
grant execute on function public.block_player(uuid, uuid) to authenticated;

-- As in 20261107000000_security_audit.sql, plus the check between the marks.
create or replace function public.join_world(token text, name text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  wid uuid;
  as_role text;
  me uuid := auth.uid();
  clean text := left(coalesce(trim(name), ''), 60);
begin
  if me is null or token is null or length(token) < 20 then
    return null;
  end if;
  if not public.member_name_ok(clean) then
    clean := '';
  end if;
  select id, 'player' into wid, as_role from public.cloud_worlds where invite_token = token;
  if wid is null then
    -- Locked until this join is done, so two people can't both use one co-GM link at the same moment.
    select world_id, 'gm' into wid, as_role from public.gm_invites g where g.token = join_world.token for update;
  end if;
  if wid is null then
    return null;
  end if;
  -- >>> 20261230100000: an account the owner blocked gets what a link that was turned off gives. The lock
  -- waits for a block being made at this very moment (block_player), so a join can't slip in behind it.
  perform 1 from public.cloud_worlds w where w.id = wid for key share;
  if exists (select 1 from public.world_blocks b where b.world_id = wid and b.user_id = me) then
    return null;
  end if;
  -- <<< 20261230100000
  if public.is_world_gm(wid) then
    return wid;
  end if;
  if clean <> ''
     and exists (select 1 from public.world_members m
                 where m.world_id = wid and m.user_id <> me and public.member_name_key(m.display_name) = public.member_name_key(clean))
     and not exists (select 1 from public.world_members m
                     where m.world_id = wid and m.user_id = me and public.member_name_key(m.display_name) = public.member_name_key(clean)) then
    raise exception 'Someone in this world already goes by that name. Pick another (adding an initial works).';
  end if;
  insert into public.world_members (world_id, user_id, role, display_name)
  values (wid, me, as_role, clean)
  on conflict (world_id, user_id) do update set
    role = case when excluded.role = 'gm' then 'gm' else public.world_members.role end,
    display_name = case when excluded.display_name <> '' then excluded.display_name else public.world_members.display_name end;
  if as_role = 'gm' then
    delete from public.gm_invites g where g.token = join_world.token;
  end if;
  return wid;
end $$;
revoke execute on function public.join_world(text, text) from public, anon;
grant execute on function public.join_world(text, text) to authenticated;

-- As in 20261220000000_invite_preview.sql, plus the check between the marks.
create or replace function public.invite_preview(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  wid uuid;
  world_name text;
  boss uuid;
  sender text;
begin
  -- The same checks join_world makes before it looks a token up.
  if auth.uid() is null or token is null or length(token) < 20 then
    return null;
  end if;
  select w.id, w.name, w.owner into wid, world_name, boss from public.cloud_worlds w where w.invite_token = invite_preview.token;
  if wid is null then
    select w.id, w.name, w.owner into wid, world_name, boss
    from public.gm_invites g join public.cloud_worlds w on w.id = g.world_id where g.token = invite_preview.token;
  end if;
  if wid is null then
    return null;
  end if;
  -- >>> 20261230100000
  if exists (select 1 from public.world_blocks b where b.world_id = wid and b.user_id = auth.uid()) then
    return null;
  end if;
  -- <<< 20261230100000
  select m.display_name into sender from public.world_members m where m.world_id = wid and m.user_id = boss;
  if not public.member_name_ok(coalesce(sender, '')) then
    sender := null;
  end if;
  return jsonb_build_object('world', left(coalesce(world_name, ''), 120), 'from', left(sender, 60));
end $$;
revoke execute on function public.invite_preview(text) from public, anon;
grant execute on function public.invite_preview(text) to authenticated;
