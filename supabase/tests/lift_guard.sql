-- Tests 20270102100000_lift_guard.sql on a scratch database: a map's picture with a layer lifted off goes to
-- players only beside the very picture of the map it was made with, and its file only by way of its pin; nothing
-- else players receive changes. lift_pictures.sql runs first, on the same database, before the change: what it says
-- of the server as it is live today stays true and is checked where it is true.
-- run.sh runs it; by hand, on an empty database owned by "postgres" with stubs.sql loaded by a superuser, as
-- "postgres":
--   psql -U postgres -d atlas39 -f supabase/tests/lift_guard.sql
-- It stops with an error if any check fails, after listing them.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;
\ir live_20261220.sql
\ir lib.sql
\ir seed.sql
insert into public.records (world_id, table_name, id, data) values ('20000000-0000-4000-8000-000000000002', 'worlds', '20000000-0000-4000-8000-000000000002',
  '{"id": "20000000-0000-4000-8000-000000000002", "name": "Vael Ardith"}');
\o /dev/null
select t.check('the made-up world is here, and nothing of this change yet', to_regprocedure('public.lifts_guarded()') is null);
\o
\ir lift_pictures.sql

-- From here on the pin says what it was made beside, as the app writes it, and both pictures have a time.
update public.records set data = data || '{"updatedAt": 1767340000000, "size": 4321}' where id = 'a2000000-0000-4000-8000-000000000002';
update public.records set data = data || $${"lift": {"n": 1, "name": "Roof", "of": "a2000000-0000-4000-8000-000000000002@1767340000000:4321"}}$$ where id = 'b2000000-0000-4000-8000-000000000001';
update public.records set data = data || '{"visibility": "players"}' where id = 'map-mill' and table_name = 'maps';
-- Another lifted picture the GM has taken back, and an earlier picture of the map, which this has nothing to do with.
-- A picture the GM tagged by hand with words of these, which is not one: it goes as ever.
insert into public.records (world_id, table_name, id, data)
select '10000000-0000-4000-8000-000000000001', x.t, x.d->>'id', jsonb_build_object('worldId', '10000000-0000-4000-8000-000000000001', 'createdAt', 1700000000000) || x.d from (values
  ('assets', $${"id": "a2000000-0000-4000-8000-000000000007", "name": "The Mill (players’ copy, 2 lifted).webp", "mime": "image/webp", "size": 1, "tags": ["map", "drawn", "players", "lift"], "visibility": "gm"}$$::jsonb),
  ('pins', $${"id": "b2000000-0000-4000-8000-000000000002", "mapId": "map-mill", "label": "", "kind": "point", "color": "#000000", "visibility": "gm", "note": "![](asset:a2000000-0000-4000-8000-000000000007)", "picture": true, "lift": {"n": 2, "name": "PLANTED snow", "of": "a2000000-0000-4000-8000-000000000002@1767340000000:4321"}}$$),
  ('assets', $${"id": "a2000000-0000-4000-8000-000000000008", "name": "then.webp", "mime": "image/webp", "size": 1, "tags": ["map"], "visibility": "gm"}$$),
  ('pins', $${"id": "b2000000-0000-4000-8000-000000000003", "mapId": "map-mill", "label": "", "kind": "point", "color": "#000000", "visibility": "players", "note": "![](asset:a2000000-0000-4000-8000-000000000008)", "picture": true}$$),
  ('assets', $${"id": "a2000000-0000-4000-8000-000000000009", "name": "crane.webp", "mime": "image/webp", "size": 1, "tags": ["lift", "map"], "visibility": "players"}$$),
  ('entities', $${"id": "ent-mill", "type": "location", "name": "The Mill page", "visibility": "players", "summary": "", "body": "Turning.", "gmNotes": "", "tags": [], "fields": []}$$)
) x(t, d);

\o /dev/null
\set phase before
\ir snapshot.sql
select t.check('before: nobody signed in could ask for what isn''t there', t.fails($q$select public.lifts_guarded()$q$, t.who('gm')) like '%does not exist%');
\ir ../migrations/20270102100000_lift_guard.sql
\set phase after
\ir snapshot.sql
\ir ../migrations/20270102100000_lift_guard.sql
\set phase again
\ir snapshot.sql

-- ---------- nothing else changes ----------
select t.check('with every pin right, what players get is the same to the letter (' || b.label || ')', b.view is not distinct from t.v('after', b.label),
  coalesce((select string_agg(d.path, ', ') from t.jdiff(b.view, t.v('after', b.label)) d), '')) from t.snap b where b.phase = 'before';
select t.check('running it again changes nothing (' || a.label || ')', a.view is not distinct from t.v('again', a.label)) from t.snap a where a.phase = 'after';
select t.check('an earlier picture of the map goes as ever, for ' || who, t.ent(view, 'b2000000-0000-4000-8000-000000000003', 'pins') is not null and t.ent(view, 'a2000000-0000-4000-8000-000000000008', 'assets') is not null) from t.viewers();
select t.check('a picture somebody tagged "lift" goes as ever, for ' || who, t.ent(view, 'a2000000-0000-4000-8000-000000000009', 'assets') is not null) from t.viewers();

-- ---------- the pin and the picture it was made beside ----------
select t.check('made beside the map''s picture as it is: the pin and the file, for ' || v.who, l.pin is not null and l.lifted and l.theirs and not l.gms, l::text) from t.viewers() v, t.lift(v.view) l;
select t.check('one the GM took back: neither its pin, its file nor its layer''s name, for ' || who, strpos(view::text, 'a2000000-0000-4000-8000-000000000007') = 0 and strpos(view::text, 'PLANTED snow') = 0) from t.viewers();

/* Does one thing to the cloud, looks as every viewer, and takes it back. */
create function t.with_change(change text) returns table (who text, pin jsonb, lifted boolean, theirs boolean, gms boolean) language plpgsql as $$
declare
  got jsonb;
begin
  begin
    execute change;
    select jsonb_agg(jsonb_build_object('who', v.who, 'pin', l.pin, 'lifted', l.lifted, 'theirs', l.theirs, 'gms', l.gms)) into got from t.viewers() v, t.lift(v.view) l;
    raise exception 'undo' using errcode = 'P0099';
  exception when sqlstate 'P0099' then null;
  end;
  return query select x.who, nullif(x.pin, 'null'), x.lifted, x.theirs, x.gms from jsonb_to_recordset(got) as x(who text, pin jsonb, lifted boolean, theirs boolean, gms boolean);
end
$$;
/* A change after which the lifted picture goes to nobody, pin and file, while the map's own picture (theirs) is as `map` says. */
create function t.never(name text, change text, map boolean default true) returns void language sql as $$
  select t.check(name || ', for ' || c.who, c.pin is null and not c.lifted and c.theirs = map and not c.gms, c::text) from t.with_change(change) c
$$;
select t.never('the ordinary picture painted again since (an older device hid a layer), neither', $q$update public.records set data = data || '{"updatedAt": 1767340000001}' where id = 'a2000000-0000-4000-8000-000000000002'$q$);
select t.never('...or of another size', $q$update public.records set data = data || '{"size": 4322}' where id = 'a2000000-0000-4000-8000-000000000002'$q$);
select t.never('...or another picture altogether', $q$update public.records set data = data || '{"playerImageId": "a2000000-0000-4000-8000-000000000009"}' where id = 'map-mill'$q$, false);
select t.never('...or gone from the cloud', $q$update public.records set deleted = true, data = null where id = 'a2000000-0000-4000-8000-000000000002'$q$, false);
select t.never('a pin that doesn''t say what it was made beside, neither', $q$update public.records set data = jsonb_set(data, '{lift}', '{"n": 1, "name": "Roof"}') where id = 'b2000000-0000-4000-8000-000000000001'$q$);
select t.never('...or says something odd', $q$update public.records set data = jsonb_set(data, '{lift}', '"yes"') where id = 'b2000000-0000-4000-8000-000000000001'$q$);
select t.never('with fog on, neither', $q$update public.records set data = data || '{"fog": {"on": true, "imageId": "a2000000-0000-4000-8000-000000000006", "shapes": []}}' where id = 'map-mill'$q$, false);
select t.never('the pin GM only, neither', $q$update public.records set data = data || '{"visibility": "gm"}' where id = 'b2000000-0000-4000-8000-000000000001'$q$);
-- A file with no time of its own goes by the one it was made at, as in the app.
select t.check('a picture of the map never painted again is told by when it was made, for ' || c.who, c.pin is not null and c.lifted, c::text) from t.with_change($q$
  update public.records set data = (case when table_name = 'pins' then jsonb_set(data, '{lift,of}', '"a2000000-0000-4000-8000-000000000002@1700000000000:4321"') else data - 'updatedAt' end)
  where id in ('a2000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000001')$q$) c;

-- ---------- its file, named in words ----------
-- (the picture is in the cloud with no fog on it, and its id can be worked out from the map's)
create function t.named(what text, more text) returns void language sql as $$
  select t.never('a page players can see that names it, ' || what, more || $q$;
    update public.records set data = data || '{"body": "Look: ![](asset:a2000000-0000-4000-8000-000000000003)", "playerBody": "![](asset:a2000000-0000-4000-8000-000000000003)"}' where id = 'ent-mill'$q$, what <> 'with fog on')
$$;
select t.named('with fog on', $q$update public.records set data = data || '{"fog": {"on": true, "imageId": "a2000000-0000-4000-8000-000000000006", "shapes": []}}' where id = 'map-mill'$q$);
select t.named('the pin GM only', $q$update public.records set data = data || '{"visibility": "gm"}' where id = 'b2000000-0000-4000-8000-000000000001'$q$);
select t.named('its tags taken off by hand, the pin out of date', $q$update public.records set data = data || '{"tags": []}' where id = 'a2000000-0000-4000-8000-000000000003';
  update public.records set data = data || '{"updatedAt": 5}' where id = 'a2000000-0000-4000-8000-000000000002'$q$);
select t.never('another pin that names it, the pin GM only', $q$update public.records set data = data || '{"visibility": "gm"}' where id = 'b2000000-0000-4000-8000-000000000001';
  update public.records set data = data || '{"note": "![](asset:a2000000-0000-4000-8000-000000000003)"}' where id = 'b2000000-0000-4000-8000-000000000003'$q$);
select t.never('the picture itself marked for players, the pin GM only', $q$update public.records set data = data || '{"visibility": "gm"}' where id = 'b2000000-0000-4000-8000-000000000001';
  update public.records set data = data || '{"visibility": "players"}' where id = 'a2000000-0000-4000-8000-000000000003'$q$);

-- ---------- asking whether this is here ----------
select t.check('someone signed in is told yes', t.ask('public.lifts_guarded()', t.who('gm')) = 'true');
select t.check('the signed out may not ask', t.fails('select public.lifts_guarded()', null) like '%permission denied%', t.fails('select public.lifts_guarded()', null));
\ir finish.sql
