-- The database behind the browser tests when they run on the real send_records instead of their stand-in
-- (app_on_sql.sh): what is live, the cloud's limits, the function, and the tests' own GM.
\set ON_ERROR_STOP on
set client_min_messages = warning;
\o /dev/null
\ir live_20261220.sql
\ir ../migrations/20261231201000_cloud_limits.sql
\ir ../migrations/20270102000000_send_records.sql
\o
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000aa', 'gm@example.com') on conflict do nothing;
