-- What an invite link says, with every rule at once (written 30 December 2026, when the changes that touch
-- invites were put together). Tested by supabase/tests/invites_together.sql and latest.sql (run.sh). No
-- table or index changes, nothing is deleted, nothing players receive changes, and it is safe to run more
-- than once.
--
-- Three changes were written side by side: Remove and block (20261230100000_block_players.sql), co-GM links
-- that run out after 7 days (20261231203000_cogm_links_run_out.sql) and invite_check for someone signed out
-- (20261231205000_invite_check.sql). Joining is right with all three in: join_world looks at the block list,
-- and the check on world_members refuses a co-GM link that has run out. What a link SAYS had two gaps:
--  - invite_preview still named the world of a co-GM link that had run out, to someone signed in;
--  - invite_check told a blocked account "this link works", while invite_preview and join_world give it
--    what a dead link gives, so the two together told them they are blocked.
-- Both are written again here with every rule. (Signed out, nobody can tell who is asking, so a blocked
-- person who signs out reads the world's name like anyone else who holds the link; they still can't join.)
--
-- When it can go live: after those three, and it says so and changes nothing if one is missing. If one of
-- them is ever run again after this, run this once more.

do $$
begin
  if to_regclass('public.world_blocks') is null
     or to_regprocedure('public.invite_check(text)') is null
     or not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'gm_invites' and c.column_name = 'expires_at') then
    raise exception 'Run 20261230100000_block_players.sql, 20261231203000_cogm_links_run_out.sql and 20261231205000_invite_check.sql first. Nothing was changed.';
  end if;
end $$;

-- As in 20261230100000_block_players.sql, and a co-GM link counts only until its last day.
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
    from public.gm_invites g join public.cloud_worlds w on w.id = g.world_id
    where g.token = invite_preview.token and g.expires_at > now();
  end if;
  if wid is null then
    return null;
  end if;
  if exists (select 1 from public.world_blocks b where b.world_id = wid and b.user_id = auth.uid()) then
    return null;
  end if;
  select m.display_name into sender from public.world_members m where m.world_id = wid and m.user_id = boss;
  if not public.member_name_ok(coalesce(sender, '')) then
    sender := null;
  end if;
  return jsonb_build_object('world', left(coalesce(world_name, ''), 120), 'from', left(sender, 60));
end $$;
revoke execute on function public.invite_preview(text) from public, anon;
grant execute on function public.invite_preview(text) to authenticated;

-- As in 20261231205000_invite_check.sql, and a blocked account that is signed in gets a dead link's answer.
create or replace function public.invite_check(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  wid uuid;
  world_name text;
begin
  if token is null or length(token) < 20 then
    return '{"works": false}'::jsonb;
  end if;
  select w.id, w.name into wid, world_name from public.cloud_worlds w where w.invite_token = invite_check.token;
  if wid is null then
    select w.id, w.name into wid, world_name
    from public.gm_invites g join public.cloud_worlds w on w.id = g.world_id
    where g.token = invite_check.token and g.expires_at > now();
  end if;
  if wid is null or exists (select 1 from public.world_blocks b where b.world_id = wid and b.user_id = auth.uid()) then
    return '{"works": false}'::jsonb;
  end if;
  return jsonb_build_object('works', true, 'world', left(coalesce(world_name, ''), 120));
end $$;
revoke execute on function public.invite_check(text) from public;
grant execute on function public.invite_check(text) to anon, authenticated;
