-- A device's changes never go over another's unseen (written 2 January 2027).
-- Tested by supabase/tests/send_records.sql and latest.sql (run.sh). One new function and nothing else: no
-- table, rule or trigger changes, nothing is deleted, nothing players receive changes, and it is safe to run
-- more than once. It needs nothing but the records table, so it can go live on its own, before or after any
-- other change and any version of the app. An app that doesn't know it sends as it always did; the app that
-- does asks for it, and until it is here sends as it always did too.
--
-- The app looks at the cloud just before it sends, and merges what another device changed since. Between that
-- look and the send there is about a tenth of a second in which another device's send was still written over.
-- Here the look and the send are one step: each row comes with the time it was last seen at, one that has not
-- moved since is written, and one that has is left alone and given back as it is now, so the app merges the two
-- and sends again.
--
-- send_records(wid, sent): `sent` is a list of rows of the world `wid`, as the app sends them to the table
-- ({table_name, id, data, deleted}), each with what the device knows of it:
--   seen      the row's updated_at, exactly as the device last read it: written if it is still that;
--   before    (without seen) a time the device knows the row was older than: written if it still is;
--   neither   the device knows of no such row: written if there is none, or only the mark a deleted one left;
--   over      true: written whatever is there, as an ordinary save does (what the app doesn't merge);
--   together  true: these rows are one thing (a fight and its characters' pages). If one of them has moved none
--             of them is written.
-- It answers {"moved": [...], "held": [...]}: `moved` are the rows that had moved, whole, as they are now (a
-- deleted one too); `held` names the rows that had not but waited for one they go together with. Every other row
-- is in. So a batch where some rows have moved is written in part, and the answer says which part.
-- What the table itself refuses (a stranger, a row too big, a full world, a kind of row it doesn't know) is an
-- error for the whole batch with nothing written, in the same words and with the same hint as an ordinary save.
--
-- It runs as whoever calls it (security invoker), so every rule, trigger, check and limit on the table holds
-- exactly as for an ordinary save, and it can neither write nor read anything its caller couldn't already.
-- Two calls in the same moment: the insert below locks each row it meets and looks at it as it is then, so the
-- second waits for the first, finds the row moved, and gives it back.

create or replace function public.send_records(wid uuid, sent jsonb) returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  known jsonb;                -- what the device knows of each row, by kind and id
  written text[];
  apart boolean := false;     -- what goes together is left out: one of it has moved
  every_together integer;
  in_together integer;
  answer jsonb;
begin
  if wid is null or jsonb_typeof(sent) is distinct from 'array' then
    raise exception 'send_records needs a world and a list of rows.' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(s.table_name || ':' || s.id, jsonb_build_object('seen', s.seen, 'before', s.before, 'over', coalesce(s.over, false), 'together', coalesce(s.together, false))), '{}')
    into known
    from jsonb_to_recordset(sent) as s(table_name text, id text, seen timestamptz, before timestamptz, over boolean, together boolean)
    where s.table_name is not null and s.id is not null;
  select count(*) into every_together from jsonb_each(known) k where (k.value->>'together')::boolean;

  -- Once, or twice when something that goes together has moved: then all of this is taken back and done again
  -- without it, which is what the inner block is for.
  loop
    begin
      with put as (
        -- The same statement an ordinary save is (the same columns set, updated_at and updated_by left to the
        -- table), but for its last lines.
        insert into public.records as r (world_id, table_name, id, data, deleted)
          select wid, s.table_name, s.id, nullif(s.data, 'null'::jsonb), coalesce(s.deleted, false)
          from jsonb_to_recordset(sent) as s(table_name text, id text, data jsonb, deleted boolean, together boolean)
          where not (apart and coalesce(s.together, false))
          -- (Always in one order, so two devices sending the same rows never wait for each other in a circle.)
          order by s.table_name, s.id
        on conflict (table_name, id) do update
          set world_id = excluded.world_id, data = excluded.data, deleted = excluded.deleted
          where case
            -- Another world's row under this id: the table's own rules say, as they always did.
            when r.world_id <> excluded.world_id then true
            when (known->(r.table_name || ':' || r.id)->>'over')::boolean then true
            when known->(r.table_name || ':' || r.id)->>'seen' is not null then r.updated_at = (known->(r.table_name || ':' || r.id)->>'seen')::timestamptz
            when known->(r.table_name || ':' || r.id)->>'before' is not null then r.updated_at < (known->(r.table_name || ':' || r.id)->>'before')::timestamptz
            else r.deleted
          end
        returning r.table_name || ':' || r.id as name
      )
      select coalesce(array_agg(put.name), '{}') into written from put;
      select count(*) into in_together from unnest(written) w where (known->w->>'together')::boolean;
      if in_together > 0 and in_together < every_together then
        raise exception using errcode = 'P0409', message = 'one of what goes together has moved';
      end if;
      exit;
    exception when sqlstate 'P0409' then
      apart := true;
    end;
  end loop;

  -- What was left, as it is now. One that is as the device knew it after all only waited for another.
  select jsonb_build_object(
      'moved', coalesce(jsonb_agg(jsonb_build_object('table_name', r.table_name, 'id', r.id, 'data', r.data, 'deleted', r.deleted, 'updated_at', r.updated_at)) filter (where r.moved), '[]'),
      'held', coalesce(jsonb_agg(jsonb_build_object('table_name', r.kind, 'id', r.name)) filter (where r.moved is not true), '[]'))
    into answer
    from (
      select s.table_name as kind, s.id as name, c.table_name, c.id, c.data, c.deleted, c.updated_at,
        c.id is not null and case when s.seen is not null then c.updated_at <> s.seen when s.before is not null then c.updated_at >= s.before else not c.deleted end as moved
      from jsonb_to_recordset(sent) as s(table_name text, id text, seen timestamptz, before timestamptz)
      left join public.records c on c.world_id = wid and c.table_name = s.table_name and c.id = s.id
      where s.table_name || ':' || s.id <> all (written)
    ) r;
  return answer;
end $$;
revoke execute on function public.send_records(uuid, jsonb) from public, anon;
grant execute on function public.send_records(uuid, jsonb) to authenticated;
