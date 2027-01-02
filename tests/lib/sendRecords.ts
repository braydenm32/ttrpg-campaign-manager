/**
 * The server's send_records for the pretend clouds (supabase/migrations/20270102000000_send_records.sql, whose own
 * test is supabase/tests/send_records.sql): rows that have not moved since the device saw them are kept, those that
 * have are given back. Change the two together.
 */
interface Row {
  table_name: string
  id: string
  data: Record<string, unknown> | null
  deleted: boolean
  updated_at: string
}
interface Knows {
  seen?: string
  before?: string
  over?: boolean
  together?: boolean
}
export type SentTogether = Omit<Row, 'updated_at'> & Knows

/** What a server without the function answers (PostgREST's own words). */
export const NOT_THERE = {
  status: 404,
  contentType: 'application/json',
  body: JSON.stringify({ code: 'PGRST202', details: 'Searched for the function public.send_records with parameters sent, wid or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.', hint: null, message: 'Could not find the function public.send_records(sent, wid) in the schema cache' }),
}

/** `rows` is the cloud by "table:id", `take` keeps rows in it. */
export function sendRecords(rows: Map<string, Row>, take: (rows: Omit<Row, 'updated_at'>[]) => void, sent: SentTogether[]) {
  const there = (r: SentTogether) => rows.get(`${r.table_name}:${r.id}`)
  const moved = (r: SentTogether) => {
    const was = there(r)
    if (!was || r.over) return false
    if (r.seen) return Date.parse(was.updated_at) !== Date.parse(r.seen)
    return r.before ? Date.parse(was.updated_at) >= Date.parse(r.before) : !was.deleted
  }
  const apart = sent.some((r) => r.together && moved(r))
  const out = sent.filter((r) => moved(r) || (apart && r.together))
  const answer = { moved: out.filter(moved).map((r) => ({ ...there(r)! })), held: out.filter((r) => !moved(r)).map(({ table_name, id }) => ({ table_name, id })) }
  const going = sent.filter((r) => !out.includes(r)).map(({ table_name, id, data, deleted }) => ({ table_name, id, data, deleted }))
  if (going.length) take(going)
  return answer
}
