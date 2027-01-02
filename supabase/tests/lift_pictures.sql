-- “Players can lift this” on a picture laid over a map (January 2027: the app's side only, no migration).
-- Players get one more painted picture of the map for each layer they can lift, and it travels as an earlier
-- picture of a map does: a pin with no place on it whose note shows the file (src/liftPins.ts). This checks that
-- the server as it is live treats that pin as the app counts on: it goes with a map players can see, and its file
-- with it; neither goes while the map has fog, nor from the moment the pin is GM only; and the GM's list of
-- layers, their names and their files never go.
--
-- lift_guard.sql runs it, on everything that is live and the made-up world, before the change it tests itself
-- (20270102100000_lift_guard.sql, which asks one thing more of such a pin).
\set ON_ERROR_STOP on
\set QUIET on
\pset footer off
create table t.before_lifts as select max(seq) as seq from t.results;

insert into public.records (world_id, table_name, id, data)
select '10000000-0000-4000-8000-000000000001', x.t, x.d->>'id', jsonb_build_object('worldId', '10000000-0000-4000-8000-000000000001', 'createdAt', 1700000000000) || x.d from (values
  -- A map with a roof players can lift, and its two pictures: the one with every layer, and the one with the roof off.
  ('maps', $${"id": "map-mill", "name": "The Mill", "imageId": "a2000000-0000-4000-8000-000000000001", "playerImageId": "a2000000-0000-4000-8000-000000000002", "width": 100, "height": 100, "visibility": "players"}$$::jsonb),
  ('assets', $${"id": "a2000000-0000-4000-8000-000000000001", "name": "mill.png", "mime": "image/png", "size": 1, "tags": ["map"], "visibility": "gm"}$$),
  ('assets', $${"id": "a2000000-0000-4000-8000-000000000002", "name": "The Mill (players’ copy).webp", "mime": "image/webp", "size": 1, "tags": ["map", "drawn", "players"], "visibility": "gm"}$$),
  ('assets', $${"id": "a2000000-0000-4000-8000-000000000003", "name": "The Mill (players’ copy, 1 lifted).webp", "mime": "image/webp", "size": 1, "tags": ["map", "drawn", "players", "lift"], "visibility": "gm"}$$),
  ('assets', $${"id": "a2000000-0000-4000-8000-000000000004", "name": "PLANTED roof file.png", "mime": "image/png", "size": 1, "tags": ["map", "layer"], "visibility": "gm"}$$),
  ('assets', $${"id": "a2000000-0000-4000-8000-000000000005", "name": "PLANTED key file.png", "mime": "image/png", "size": 1, "tags": ["map", "layer"], "visibility": "gm"}$$),
  ('pins', $${"id": "b2000000-0000-4000-8000-000000000001", "mapId": "map-mill", "label": "", "kind": "point", "color": "#000000", "visibility": "players", "note": "![](asset:a2000000-0000-4000-8000-000000000003)", "picture": true, "lift": {"n": 1, "name": "Roof"}}$$)
) x(t, d);
update public.records set data = jsonb_set(data, '{gmScreen,pictureLayers}', $${"map-mill": [
    {"id": "lay-roof", "name": "Roof", "imageId": "a2000000-0000-4000-8000-000000000004", "players": true, "lift": true},
    {"id": "lay-key", "name": "PLANTED key", "imageId": "a2000000-0000-4000-8000-000000000005"}]}$$)
  where world_id = '10000000-0000-4000-8000-000000000001' and table_name = 'worlds';

/* Everyone who isn't a GM, as the app asks: the public link signed out, and two joined players. (plpgsql, and never kept: asked afresh each time.) */
create function t.viewers() returns table (who text, view jsonb) language plpgsql volatile as $$
begin
  return query select 'the public link'::text, t.ask($q$public.shared_world('w1-share-token-0123456789abcdef')$q$, null);
  return query select 'Alice'::text, t.ask($q$public.member_world('10000000-0000-4000-8000-000000000001')$q$, t.who('alice'));
  return query select 'Cara'::text, t.ask($q$public.member_world('10000000-0000-4000-8000-000000000001')$q$, t.who('cara'));
end
$$;
/* What they get of it: the pin whole, and whether the files they may fetch include the lifted picture, the players' own picture of the map, and the GM's. */
create function t.lift(view jsonb) returns table (pin jsonb, lifted boolean, theirs boolean, gms boolean) language sql as $$
  select t.ent(view, 'b2000000-0000-4000-8000-000000000001', 'pins'),
    t.ent(view, 'a2000000-0000-4000-8000-000000000003', 'assets') is not null,
    t.ent(view, 'a2000000-0000-4000-8000-000000000002', 'assets') is not null,
    t.ent(view, 'a2000000-0000-4000-8000-000000000001', 'assets') is not null
$$;
\o /dev/null

select t.check('the map is there for ' || who, t.ent(view, 'map-mill', 'maps') is not null) from t.viewers();
select t.check('a lifted picture goes with a map without fog, pin and file, to ' || v.who,
  l.pin->'lift' = '{"n": 1, "name": "Roof"}' and l.pin->'picture' = 'true' and l.pin->>'note' = '![](asset:a2000000-0000-4000-8000-000000000003)' and l.lifted and l.theirs and not l.gms, l::text)
  from t.viewers() v, t.lift(v.view) l;
select t.check('no file of a layer, no other layer''s name and no list of them, for ' || who,
  strpos(view::text, 'PLANTED roof') = 0 and strpos(view::text, 'PLANTED key') = 0 and strpos(view::text, 'a2000000-0000-4000-8000-000000000004') = 0 and strpos(view::text, 'a2000000-0000-4000-8000-000000000005') = 0
  and strpos(view::text, 'lay-roof') = 0 and strpos(view::text, 'pictureLayers') = 0) from t.viewers();

-- Fog on (the whole map uncovered, even): neither the pin nor its file, since the lifted picture has no fog on it.
update public.records set data = data || $${"fog": {"on": true, "imageId": "a2000000-0000-4000-8000-000000000006", "shapes": [{"id": "all", "mode": "reveal", "points": [[0, 0], [0, 100], [100, 100], [100, 0]]}]}}$$ where id = 'map-mill' and table_name = 'maps';
select t.check('with fog on, neither its pin nor its file, for ' || v.who, l.pin is null and not l.lifted and not l.theirs and not l.gms, l::text) from t.viewers() v, t.lift(v.view) l;
update public.records set data = data - 'fog' where id = 'map-mill' and table_name = 'maps';
select t.check('with the fog off again, both, for ' || v.who, l.pin is not null and l.lifted, l::text) from t.viewers() v, t.lift(v.view) l;

-- The pin made GM only: the file stops with it, though it is still in the cloud.
update public.records set data = data || '{"visibility": "gm"}' where id = 'b2000000-0000-4000-8000-000000000001';
select t.check('once the pin is GM only, neither, for ' || v.who, l.pin is null and not l.lifted and l.theirs, l::text) from t.viewers() v, t.lift(v.view) l;
update public.records set data = data || '{"visibility": "players"}' where id = 'b2000000-0000-4000-8000-000000000001';

-- The map GM only: nothing of it at all.
update public.records set data = data || '{"visibility": "gm"}' where id = 'map-mill' and table_name = 'maps';
select t.check('of a map that is GM only, nothing, for ' || v.who, l.pin is null and not l.lifted and not l.theirs and strpos(v.view::text, 'The Mill') = 0, l::text) from t.viewers() v, t.lift(v.view) l;
\o

\echo
\echo 'Checks on layers players can lift (none failed is good):'
select r.seq as "#", r.name as "check", r.detail from t.results r, t.before_lifts b where r.seq > b.seq and not r.ok order by r.seq;
select count(*) filter (where r.ok) as "passed", count(*) filter (where not r.ok) as "failed" from t.results r, t.before_lifts b where r.seq > b.seq;
do $$
declare
  good integer := (select count(*) from t.results r, t.before_lifts b where r.seq > b.seq and r.ok);
begin
  if good <> 21 then
    raise exception 'only % of 21 checks passed', good;
  end if;
end $$;
