-- An invite link says whether it works before anyone signs in (S13, LIVE-12, JOURNEYS-29, PLAYERS-16,
-- written 30 December 2026). Tested by supabase/tests/invite_check.sql and latest.sql (run.sh). No table
-- or index changes, nothing is deleted, nothing players receive changes, and it is safe to run more than
-- once. It can go live on its own, before or after any other change and any version of the app.
--
-- Someone who opens an invite link signed out was asked to make an account first, and only then told
-- that the link was dead, or which world it was for. invite_check answers two things, to anyone who
-- holds the link: does it work right now, and what is the world called. Nothing else: not who sent it
-- (invite_preview tells that, to someone signed in), no ids, no counts, nothing from the world's pages.
-- A wrong, turned off, replaced, used-up or run-out link gets the very same answer ({"works": false}) as
-- one that never existed. A link is 32 random characters, so nobody can find worlds by guessing.
-- It only reads; joining is still join_world's alone, and needs an account.
-- (A co-GM link's last day is read only where the server has one: 20261231203000_cogm_links_run_out.sql.)

create or replace function public.invite_check(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  world_name text;
begin
  -- The same check join_world makes before it looks a token up.
  if token is null or length(token) < 20 then
    return '{"works": false}'::jsonb;
  end if;
  select w.name into world_name from public.cloud_worlds w where w.invite_token = invite_check.token;
  if not found then
    select w.name into world_name
    from public.gm_invites g join public.cloud_worlds w on w.id = g.world_id
    where g.token = invite_check.token and coalesce((to_jsonb(g)->>'expires_at')::timestamptz > now(), true);
    if not found then
      return '{"works": false}'::jsonb;
    end if;
  end if;
  return jsonb_build_object('works', true, 'world', left(coalesce(world_name, ''), 120));
end $$;
revoke execute on function public.invite_check(text) from public;
grant execute on function public.invite_check(text) to anon, authenticated;
