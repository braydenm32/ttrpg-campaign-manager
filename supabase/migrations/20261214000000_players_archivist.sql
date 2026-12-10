-- Players ask the Archivist (14 December 2026). Tested by supabase/tests/players_archivist.sql and
-- latest.sql (run.sh); the edge function that uses it is supabase/functions/ask-archivist.
-- New tables and functions only: nothing is changed or deleted, and it is safe to run more than once.
--
-- A GM can let the players of a synced world ask the Archivist questions in their Common Room. The
-- answers come from Claude, on the GM's own Claude key (the one they saved to their account, ai_keys),
-- so the GM pays, and only up to a monthly cap they set. The edge function works out what a player may
-- see by calling member_world as that player, so a question can only ever be answered from what that
-- player could already read; nothing in these tables reaches player_view.
--  - archivist_settings: per world, the owner's own: switched on or not, which Claude, the monthly cap in
--    US dollars, and how many questions one player may ask a day.
--  - archivist_spend: one row per question: who asked, when, and what it cost. The owner can read their
--    worlds' rows; nobody writes them but the edge function (through the two functions below).
--  - archivist_reserve(world, player, estimate): run by the edge function before it asks Claude. One at a
--    time per world, it checks the switch, that the asker joined as a player, the cap (with the highest
--    the question could cost set aside) and the player's questions today, then writes the row.
--  - archivist_settle(row, cost): the cost Claude actually charged, once the answer is in.
--  - archivist_month(world): this month's spend and questions, for the owner's World settings.

create table if not exists public.archivist_settings (
  world_id uuid primary key references public.cloud_worlds (id) on delete cascade,
  open boolean not null default false,
  model text not null default 'claude-sonnet-5-5' check (model in ('claude-sonnet-5-5', 'claude-opus-5-5')),
  monthly_cap numeric(8, 2) not null default 5 check (monthly_cap >= 0 and monthly_cap <= 500),
  daily_per_player integer not null default 20 check (daily_per_player between 1 and 500),
  updated_at timestamptz not null default now()
);
drop trigger if exists archivist_settings_touch on public.archivist_settings;
create trigger archivist_settings_touch before update on public.archivist_settings for each row execute function public.touch_updated_at();
alter table public.archivist_settings enable row level security;
revoke all on public.archivist_settings from anon, public;
grant select, insert, update, delete on public.archivist_settings to authenticated;
drop policy if exists "owners set their worlds' archivist" on public.archivist_settings;
create policy "owners set their worlds' archivist" on public.archivist_settings for all to authenticated
  using (public.is_world_owner(world_id))
  with check (public.is_world_owner(world_id));

create table if not exists public.archivist_spend (
  id bigint generated always as identity primary key,
  world_id uuid not null references public.cloud_worlds (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  at timestamptz not null default now(),
  model text not null default '',
  cost numeric(12, 6) not null default 0 check (cost >= 0),
  settled boolean not null default false
);
create index if not exists archivist_spend_world_at on public.archivist_spend (world_id, at);
create index if not exists archivist_spend_user_at on public.archivist_spend (user_id, at);
alter table public.archivist_spend enable row level security;
revoke all on public.archivist_spend from anon, public, authenticated;
grant select on public.archivist_spend to authenticated;
drop policy if exists "owners read their worlds' archivist spend" on public.archivist_spend;
create policy "owners read their worlds' archivist spend" on public.archivist_spend for select to authenticated
  using (public.is_world_owner(world_id));

-- Before a question goes to Claude. `estimate` is the most it could cost, in US dollars. Never raises for
-- a refusal: it answers {ok: false, why: off | not_player | cap | daily}.
create or replace function public.archivist_reserve(wid uuid, uid uuid, estimate numeric) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  s public.archivist_settings;
  spent numeric;
  today integer;
  rid bigint;
begin
  if wid is null or uid is null or estimate is null or estimate < 0 or estimate > 100 then
    return jsonb_build_object('ok', false, 'why', 'off');
  end if;
  -- One question at a time per world, so two at once can't both slip under the cap.
  perform pg_advisory_xact_lock(hashtextextended('archivist:' || wid::text, 0));
  select * into s from public.archivist_settings where world_id = wid;
  if not found or not s.open then
    return jsonb_build_object('ok', false, 'why', 'off');
  end if;
  if not exists (select 1 from public.world_members m where m.world_id = wid and m.user_id = uid and m.role = 'player') then
    return jsonb_build_object('ok', false, 'why', 'not_player');
  end if;
  select coalesce(sum(cost), 0) into spent from public.archivist_spend
    where world_id = wid and at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  if spent + estimate > s.monthly_cap then
    return jsonb_build_object('ok', false, 'why', 'cap');
  end if;
  select count(*) into today from public.archivist_spend
    where world_id = wid and user_id = uid and at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc';
  if today >= s.daily_per_player then
    return jsonb_build_object('ok', false, 'why', 'daily');
  end if;
  insert into public.archivist_spend (world_id, user_id, model, cost) values (wid, uid, s.model, estimate) returning id into rid;
  return jsonb_build_object('ok', true, 'id', rid, 'model', s.model, 'left', s.daily_per_player - today - 1);
end $$;
revoke execute on function public.archivist_reserve(uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function public.archivist_reserve(uuid, uuid, numeric) to service_role;

-- Once the answer is in (or the question failed): what it really cost. Only an unsettled row changes.
create or replace function public.archivist_settle(rid bigint, actual numeric) returns void
language sql volatile security definer set search_path = '' as $$
  update public.archivist_spend set cost = greatest(0, least(coalesce(actual, 0), 100)), settled = true
  where id = rid and not settled;
$$;
revoke execute on function public.archivist_settle(bigint, numeric) from public, anon, authenticated;
grant execute on function public.archivist_settle(bigint, numeric) to service_role;

-- This month's spend on a world the caller owns: {spent, questions, cap, open}; null for anyone else.
create or replace function public.archivist_month(wid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_world_owner(wid) then jsonb_build_object(
    'spent', coalesce((select sum(cost) from public.archivist_spend where world_id = wid and at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'), 0),
    'questions', (select count(*) from public.archivist_spend where world_id = wid and at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'),
    'cap', (select monthly_cap from public.archivist_settings where world_id = wid),
    'open', coalesce((select open from public.archivist_settings where world_id = wid), false)
  ) end
$$;
revoke execute on function public.archivist_month(uuid) from public, anon;
grant execute on function public.archivist_month(uuid) to authenticated;
