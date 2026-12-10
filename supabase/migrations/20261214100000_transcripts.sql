-- A session's transcripts as rows of their own (item 45, December 2026).
--
-- The app used to keep each transcript inside its session's row, so a change to a session's notes
-- sent hours of transcript up again, every other device downloaded it again, and player_view read
-- through it each time players opened the world (it never sent it). Now each transcript is a row of
-- its own: table_name 'transcripts', id '<session id>/<recording file id>', its data the transcript
-- with its own id, worldId, sessionId and assetId (src/cloud/transcriptRows.ts). On the device it
-- still lives in its session.
--
-- The only change here is that the records table takes the new kind of row. Nothing that players
-- receive reads it: player_view, shared_world and member_world pick rows by kind, and 'transcripts'
-- is not one of them, so transcripts stay with the GM and co-GMs (whose rights on records are as for
-- every other row). Rows are checked as every row is (records_check_ids: its id and world inside).
alter table public.records drop constraint if exists records_table_name_check;
alter table public.records add constraint records_table_name_check
  check (table_name in ('worlds', 'campaigns', 'entities', 'maps', 'pins', 'sessions', 'assets', 'boards', 'sounds', 'reputation', 'transcripts'));
