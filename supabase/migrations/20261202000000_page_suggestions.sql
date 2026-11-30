-- Players suggest an edit, or a new page (Mithos plan, round 6). A player writes what a page they
-- can see should say (its name, its line and its text) or writes up a page that isn't there yet, and
-- sends it to the GM. Nothing in the world changes: the suggestion waits in the GM's Inbox, and only
-- the GM's app changes a page, when the GM takes the suggestion. Turning it down sends a note back.
--  - New table page_suggestions. A player reads only their own; the GM (and co-GMs) read the world's.
--    Nobody writes to it directly: players go through suggest_page and withdraw_suggestion, the GM
--    through answer_suggestion.
--  - A suggestion keeps the words the player saw when they wrote it ("base"): that is their copy of the
--    page, which player_view had already stripped of secrets. The GM's app compares base with the
--    suggestion and changes only the lines the player changed, so a GM-only passage the player never
--    saw is never touched.
--  - Nothing here touches public.records or player_view: what players see of the world still comes
--    only from player_view.
-- Safe to run more than once.

create table if not exists public.page_suggestions (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null references public.cloud_worlds (id) on delete cascade,
  user_id uuid not null,
  -- The GM's page id; '' for a new page.
  entity_id text not null default '',
  -- { name, summary, body, base: { name, summary, body } } (base only for an edit)
  suggestion jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  gm_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Leaving (or being removed from) a world drops their suggestions too.
  foreign key (world_id, user_id) references public.world_members (world_id, user_id) on delete cascade
);
create index if not exists page_suggestions_world on public.page_suggestions (world_id, status);
-- (Made only when missing, rather than dropped and made again, so running this twice is harmless.)
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'page_suggestions_touch' and tgrelid = 'public.page_suggestions'::regclass) then
    create trigger page_suggestions_touch before update on public.page_suggestions for each row execute function public.touch_updated_at();
  end if;
end $$;
alter table public.page_suggestions enable row level security;
revoke all on public.page_suggestions from public, anon, authenticated;
grant select on public.page_suggestions to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'page_suggestions' and policyname = 'players see their own suggestions') then
    create policy "players see their own suggestions" on public.page_suggestions for select to authenticated
      using (user_id = (select auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'page_suggestions' and policyname = 'gms see suggestions') then
    create policy "gms see suggestions" on public.page_suggestions for select to authenticated
      using (public.is_world_gm(world_id));
  end if;
end $$;

-- A player sends a suggestion: for a page they can see (eid), or a new page (eid ''). Each text is
-- kept as it is (a cut would make the GM's app change the wrong lines), so one that's too long is refused.
create or replace function public.suggest_page(wid uuid, eid text, suggestion jsonb) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  e text := coalesce(eid, '');
  d jsonb;
  b jsonb := case when jsonb_typeof(suggestion->'base') = 'object' then suggestion->'base' else '{}'::jsonb end;
  nm text := trim(coalesce(suggestion->>'name', ''));
  clean jsonb;
  sid uuid;
begin
  if not exists (select 1 from public.world_members m where m.world_id = wid and m.user_id = me and m.role = 'player') then
    raise exception 'Only players in this world can suggest changes.';
  end if;
  if e <> '' then
    select r.data into d from public.records r where r.world_id = wid and r.table_name = 'entities' and r.id = e and not r.deleted;
    if d is null or not public.entity_visible_to(d, me) or coalesce(d->>'template', '') = 'true' then
      raise exception 'That page isn''t available.';
    end if;
  elsif nm = '' then
    raise exception 'Give the new page a name.';
  end if;
  if length(nm) > 120 or length(coalesce(suggestion->>'summary', '')) > 300
    or length(coalesce(suggestion->>'body', '')) > 50000 or length(coalesce(b->>'body', '')) > 50000
    or length(coalesce(b->>'name', '')) > 120 or length(coalesce(b->>'summary', '')) > 1000 then
    raise exception 'That suggestion is too long to send.';
  end if;
  if (select count(*) from public.page_suggestions s where s.world_id = wid and s.user_id = me and s.status = 'pending') >= 20 then
    raise exception 'You have 20 suggestions waiting already. Give your GM a chance to read them.';
  end if;
  clean := jsonb_build_object(
    'name', nm,
    'summary', coalesce(suggestion->>'summary', ''),
    'body', coalesce(suggestion->>'body', '')
  ) || case when e <> '' then jsonb_build_object('base', jsonb_build_object(
    'name', coalesce(b->>'name', ''),
    'summary', coalesce(b->>'summary', ''),
    'body', coalesce(b->>'body', ''))) else '{}'::jsonb end;
  insert into public.page_suggestions (world_id, user_id, entity_id, suggestion) values (wid, me, e, clean) returning id into sid;
  return sid;
end $$;
revoke execute on function public.suggest_page(uuid, text, jsonb) from public, anon;
grant execute on function public.suggest_page(uuid, text, jsonb) to authenticated;

-- A player takes back a suggestion that's waiting, or clears away an answered one.
create or replace function public.withdraw_suggestion(sid uuid) returns void
language sql volatile security definer set search_path = '' as $$
  delete from public.page_suggestions s where s.id = sid and s.user_id = (select auth.uid());
$$;
revoke execute on function public.withdraw_suggestion(uuid) from public, anon;
grant execute on function public.withdraw_suggestion(uuid) to authenticated;

-- The GM answers. Taking a new page names the page the GM's app made for it (eid), for the player's link.
create or replace function public.answer_suggestion(sid uuid, accept boolean, note text, eid text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  s public.page_suggestions;
begin
  select * into s from public.page_suggestions x where x.id = sid for update;
  if not found or not public.is_world_gm(s.world_id) then
    raise exception 'That suggestion isn''t there any more.';
  end if;
  if s.status <> 'pending' then
    return;
  end if;
  update public.page_suggestions
    set status = case when accept then 'accepted' else 'declined' end,
        gm_note = left(coalesce(note, ''), 2000),
        entity_id = case when accept and s.entity_id = '' then left(coalesce(eid, ''), 200) else s.entity_id end
    where id = sid;
end $$;
revoke execute on function public.answer_suggestion(uuid, boolean, text, text) from public, anon;
grant execute on function public.answer_suggestion(uuid, boolean, text, text) to authenticated;
