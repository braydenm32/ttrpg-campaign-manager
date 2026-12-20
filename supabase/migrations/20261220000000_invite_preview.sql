-- The invite link names its world (20 December 2026, the owner's answer 18g, PLAYERS-3). Tested by
-- supabase/tests/invite_preview.sql and latest.sql (run.sh). No table or index changes, nothing is
-- deleted, nothing players receive changes, and it is safe to run more than once.
--
-- Someone who opens an invite link (/join/<token>) and has signed in is asked what the table should call
-- them before they join. Until now nothing on that screen said which world it was or who sent the link,
-- because the app learns the world's name only by joining. invite_preview answers exactly that, for the
-- holder of a link that works right now and for nobody else:
--  - the world's name, as its owner's app last saved it (cloud_worlds.name);
--  - the name of who sent it, the world's owner: the name they go by at the table if they have one in
--    the world, else the first word of the name on their account (as the join screen offers a player
--    their own first name), and nothing when neither is a name a table could use (member_name_ok).
-- Nothing else: no ids, no email, no count of players, nothing from the world's pages. A wrong, turned
-- off, replaced or used-up link (a co-GM link is used up once joined) gets the very same empty answer
-- (null) as a token that never existed, so nobody can tell one kind of failure from another. It only
-- reads; joining is still join_world's alone, and it is given to the same people as join_world (signed
-- in; never signed out).
-- The app works as before while this isn't on the server: a missing function gets the screen as it was.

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
  select m.display_name into sender from public.world_members m where m.world_id = wid and m.user_id = boss;
  if not public.member_name_ok(coalesce(sender, '')) then
    select split_part(trim(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')), ' ', 1) into sender
    from auth.users u where u.id = boss;
  end if;
  if not public.member_name_ok(coalesce(sender, '')) then
    sender := null;
  end if;
  return jsonb_build_object('world', left(coalesce(world_name, ''), 120), 'from', left(sender, 60));
end $$;
revoke execute on function public.invite_preview(text) from public, anon;
grant execute on function public.invite_preview(text) to authenticated;
