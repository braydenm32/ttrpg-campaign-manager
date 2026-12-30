-- A place for reports (30 December 2026, the owner's answer 3a: S10, LAUNCH-4, LAUNCH-11). Tested by
-- supabase/tests/reports.sql and latest.sql (run.sh). One new table and one new function. Nothing that
-- exists changes, nothing is deleted, nothing players receive changes, and it is safe to run more than once.
--
-- The app's Report form (src/reportForm.tsx) sends what someone wrote about a world, a page, a player,
-- an Archivist answer, or something that doesn't work. send_report puts it in public.reports, which
-- nobody can read, change or empty through the app or its key: not the person who wrote it, not the GM
-- it may be about. The owner of the project reads it in the Supabase dashboard (Table Editor ›
-- reports); docs/REPORTS.md says how to act on one.
--
-- What is kept is small: what it is about, the words the person wrote, up to 1,500 letters of an
-- Archivist answer when they left that ticked, and for a fault the screen's kind, the app's version and
-- the kind of device. The names of the world and the person are read here from the server's own tables
-- where they are known, not taken from the sender. A wiki link sent along only finds its world and is
-- never kept.
--
-- An account may send 10 reports in any 24 hours; after that the app offers an email instead. Until
-- this is on the server the app offers the email every time.

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- What it is about: something that doesn't work, or a world, a page, a player or an Archivist answer.
  kind text not null check (kind in ('problem', 'world', 'page', 'player', 'archivist')),
  -- The answer picked under "What is wrong?" ("Hurtful or hateful").
  reason text not null default '' check (length(reason) <= 60),
  words text not null check (length(words) between 1 and 4000),
  world_name text not null default '' check (length(world_name) <= 200),
  page_name text not null default '' check (length(page_name) <= 200),
  about_name text not null default '' check (length(about_name) <= 60),
  -- The Archivist's words, when the person left them ticked.
  quote text not null default '' check (length(quote) <= 1500),
  screen text not null default '' check (length(screen) <= 120),
  app_version text not null default '' check (length(app_version) <= 80),
  device text not null default '' check (length(device) <= 200),
  -- Who sent it. Emptied when they delete their account; the report stays.
  user_id uuid references auth.users (id) on delete set null,
  -- Whether they were in that world (or its owner, or held its wiki link) when they sent it.
  was_there boolean not null default false,
  world_id uuid,
  page_id text not null default '' check (length(page_id) <= 80),
  -- The account it is about, only when it belongs to that world.
  about_user uuid,
  -- For the owner's own use in the dashboard: when it was dealt with, and what was done.
  done_at timestamptz,
  done_note text
);
create index if not exists reports_by_user on public.reports (user_id, created_at);
-- Nobody reads or writes it but send_report and the owner of the project, in the dashboard.
alter table public.reports enable row level security;
revoke all on public.reports from public, anon, authenticated;

-- Keeps one report. Says {"ok": true}, or {"ok": false, "why": ...}: "limit" (10 already in the last
-- 24 hours), "empty" (no words) or "signed-out". Nothing in the answer says whether a world, a page or
-- an account exists.
create or replace function public.send_report(report jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  uuid_shape constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  what text := coalesce(report->>'kind', '');
  body text := left(btrim(coalesce(report->>'words', ''), E' \t\n\r'), 4000);
  token text := coalesce(report->>'token', '');
  wid uuid;
  there boolean := false;
  world text;
  boss uuid;
  who uuid;
  who_name text;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'why', 'signed-out');
  end if;
  if body = '' then
    return jsonb_build_object('ok', false, 'why', 'empty');
  end if;
  -- One at a time for each account, so a burst can't get past the count.
  perform pg_advisory_xact_lock(hashtextextended('send_report ' || me::text, 0));
  if (select count(*) from public.reports r where r.user_id = me and r.created_at > now() - interval '24 hours') >= 10 then
    return jsonb_build_object('ok', false, 'why', 'limit');
  end if;

  if what not in ('problem', 'world', 'page', 'player', 'archivist') then
    what := 'problem';
  end if;
  -- The world: by its wiki link (never kept), or by its id.
  if length(token) >= 20 then
    select w.id, w.name, w.owner into wid, world, boss from public.cloud_worlds w where w.share_token = token;
    there := wid is not null;
  end if;
  if wid is null and coalesce(report->>'world', '') ~ uuid_shape then
    select w.id, w.name, w.owner into wid, world, boss from public.cloud_worlds w where w.id = (report->>'world')::uuid;
  end if;
  if wid is not null and not there then
    there := boss = me or public.is_world_member(wid);
  end if;
  -- The person: only someone who belongs to that world.
  if wid is not null and coalesce(report->>'about', '') ~ uuid_shape then
    select m.user_id, m.display_name into who, who_name from public.world_members m
    where m.world_id = wid and m.user_id = (report->>'about')::uuid;
    if who is null and boss = (report->>'about')::uuid then
      who := boss;
    end if;
  end if;

  insert into public.reports (kind, reason, words, world_name, page_name, about_name, quote, screen, app_version, device,
    user_id, was_there, world_id, page_id, about_user)
  values (
    what,
    left(coalesce(report->>'reason', ''), 60),
    body,
    left(coalesce(world, report->>'worldName', ''), 200),
    left(coalesce(report->>'pageName', ''), 200),
    left(coalesce(nullif(who_name, ''), report->>'aboutName', ''), 60),
    left(coalesce(report->>'quote', ''), 1500),
    left(coalesce(report->>'screen', ''), 120),
    left(coalesce(report->>'version', ''), 80),
    left(coalesce(report->>'device', ''), 200),
    me, there, wid,
    left(coalesce(report->>'page', ''), 80),
    who
  );
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.send_report(jsonb) from public, anon;
grant execute on function public.send_report(jsonb) to authenticated;
