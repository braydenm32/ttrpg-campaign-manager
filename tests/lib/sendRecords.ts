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

let moments = 0
/**
 * A moment as the real server says it: to the microsecond, `2027-01-02T10:00:00.123456+00:00`. A browser's Date knows
 * only the first three digits, so an app that passes one of these through a Date gives back another time than it got,
 * and no row of its would ever go up again: with times like these the tests see that.
 */
export const serverTime = (ms: number) => new Date(ms).toISOString().replace('Z', `${String((moments++ % 999) + 1).padStart(3, '0')}+00:00`)
/** Any time, in that form, to compare as text (the server compares to the microsecond too). */
export const toMicros = (time: string) => {
  const [, whole, part = ''] = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(time) ?? [, '']
  if (!whole) throw new Error(`Not a time the pretend cloud knows: ${time}`)
  return `${whole}.${part.padEnd(6, '0')}+00:00`
}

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
    if (r.seen) return toMicros(was.updated_at) !== toMicros(r.seen)
    return r.before ? toMicros(was.updated_at) >= toMicros(r.before) : !was.deleted
  }
  const apart = sent.some((r) => r.together && moved(r))
  const out = sent.filter((r) => moved(r) || (apart && r.together))
  const answer = { moved: out.filter(moved).map((r) => ({ ...there(r)! })), held: out.filter((r) => !moved(r)).map(({ table_name, id }) => ({ table_name, id })) }
  const going = sent.filter((r) => !out.includes(r)).map(({ table_name, id, data, deleted }) => ({ table_name, id, data, deleted }))
  if (going.length) take(going)
  return answer
}
