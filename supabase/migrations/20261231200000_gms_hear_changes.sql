-- A world's GMs hear at once that something in it changed (S1, LIVE-1, written 30 December 2026).
-- Tested by supabase/tests/gms_hear_changes.sql and latest.sql (run.sh). No table or index changes,
-- nothing is deleted, nothing players receive changes, and it is safe to run more than once. It can go
-- live on its own, before or after any other change and any version of the app.
--
-- This project takes private channels only: a room is entered only if a rule on realtime.messages lets
-- that person listen on its topic. The rooms the app already uses (share, safety, members, table, gm)
-- have such rules ("world channels: listen" and "send", channel_allowed). The room a GM's app opens to
-- hear of changed rows, "records:<world id>", had none, so it was refused, and a second device or a
-- co-GM heard of a change only at its next look, up to five minutes later.
--
-- This adds one rule: the owner and the co-GMs of a world may listen on "records:<its id>". Nobody else
-- can: not its players, not a signed-in stranger, not someone signed out. Rules on one table add up, so
-- the ones that are there stay exactly as they are and channel_allowed is not touched.
-- Listening only: no rule lets anyone, a GM included, SEND in that room, so nothing said in it is ever
-- anyone's word but the database's own. And the rows themselves are still checked one by one: Supabase
-- sends a changed row only to someone the table's own rules let read it ("gms read records"), so this
-- room can never show anyone a row they could not already fetch.
-- An app that is older asks for the room the old way (public) and is refused as it is today.

create or replace function public.may_hear_records(topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if topic is null or topic !~ '^records:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_world_gm(substr(topic, length('records:') + 1)::uuid);
end $$;
revoke execute on function public.may_hear_records(text) from public, anon;
grant execute on function public.may_hear_records(text) to authenticated;

drop policy if exists "gms hear their worlds' changes" on realtime.messages;
create policy "gms hear their worlds' changes" on realtime.messages for select to authenticated
  using (public.may_hear_records((select realtime.topic())));
