-- The players' Archivist offers the newest Claude models (S14, LAUNCH-20, written 30 December 2026).
-- Tested by supabase/tests/newest_claudes.sql and latest.sql (run.sh). No new tables; no world's choice
-- is changed, nothing is deleted, nothing players receive changes, and it is safe to run more than once.
--
-- ORDER: deploy the ask-archivist function that comes with this FIRST, then run this. (The function that
-- is live today answers a model it does not know with Claude Sonnet 5.5, so the other way round a GM who
-- picked Haiku would pay for Sonnet until the function is up. Nothing breaks either way.) The app may
-- come before or after: it offers the new names only once archivist_models says the server takes them.
--
-- archivist_settings.model took two names, Claude Sonnet 5.5 and Claude Opus 5.5. It now also takes
-- Claude Opus 5.6, Claude Sonnet 5.6 and Claude Haiku 5.5. A world set to a 5.5 one keeps it and goes on
-- working; a world that sets this up from now on starts with Claude Sonnet 5.6 (the same price as 5.5).
-- The monthly cap works as before: ask-archivist sets aside the most a question could cost.

do $$
begin
  alter table public.archivist_settings drop constraint if exists archivist_settings_model_check;
  alter table public.archivist_settings add constraint archivist_settings_model_check
    check (model in ('claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'));
  alter table public.archivist_settings alter column model set default 'claude-sonnet-5-6';
end $$;

-- The names a GM can pick, for the app's list.
create or replace function public.archivist_models() returns text[]
language sql immutable set search_path = '' as $$
  select array['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6']
$$;
revoke execute on function public.archivist_models() from public, anon;
grant execute on function public.archivist_models() to authenticated;
