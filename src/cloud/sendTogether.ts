import { supabase } from './client'
import { same } from './mergeParts'

/**
 * The look and the send in one step, on the server (send_records, supabase/migrations/20270102000000_send_records.sql):
 * each row goes with the time it was last seen at in the cloud, one that has moved since is not written over, and it
 * comes back as it is now for src/cloud/sync.ts to merge and send again. A server that hasn't the function yet gets
 * the ordinary save it always got, and nobody is told. docs/notes/sync.md says what this closes and what it doesn't.
 */

/** What the last look before a send saw of the cloud (lookAgain in src/cloud/sync.ts). */
export interface Look {
  /** A row it didn't get back was last changed before this, and this device has it from a pull. */
  before: string
  /** When each row it did get back was last changed, by sync key, in the cloud's own words (to the microsecond: never through a Date). */
  seen: Map<string, string>
}

/** How often one batch is sent when something in it keeps moving (each time merged first); then it is left to the next sync. */
export const SEND_TRIES = 3

/** A server without the function is asked again after this long, and each time the app opens. */
const ASK_AGAIN = 10 * 60_000
let notThereUntil = 0
let there = false

/**
 * The function isn't there, or isn't this account's to call: PostgREST answers 404 with PGRST202 when no function of
 * that name and those arguments is known to it, and Postgres 42501 naming the function when it may not be called.
 * (A row the table's rules refuse is 42501 too, and says "row-level security": that is an answer, and stands.)
 */
const noFunction = (error: { code?: string; message?: string }) => error.code === 'PGRST202' || (error.code === '42501' && /permission denied for function/i.test(error.message ?? ''))

/**
 * Whether the server has the function. Asked with an empty list, and before the last look at the cloud: finding out
 * costs one tiny request, no batch goes twice for it, and the moment between that look and the send gets no longer.
 * Anything but a clear yes and the rows go the ordinary way; an answer that says nothing either way (the server
 * waking up, say) is no answer, and it is asked again before the next batch.
 */
export async function looksAndWrites(worldId: string): Promise<boolean> {
  if (there || Date.now() < notThereUntil) return there
  const { data, error } = await supabase.rpc('send_records', { wid: worldId, sent: [] })
  if (!error && Array.isArray((data as { moved?: unknown } | null)?.moved)) there = true
  else if (error && noFunction(error)) notThereUntil = Date.now() + ASK_AGAIN
  return there
}

/** One row to send, and what is known of it: whether this device has a note of it in the cloud, and whether rows of its kind are merged at all. */
interface Going {
  row: { world_id: string; table_name: string; id: string; data: unknown; deleted: boolean }
  known: boolean
  /** One that isn't goes whatever is there, as it always did (something deleted here, a transcript, a file's details). */
  merged: boolean
  /** Goes up whole with the others that do, or not at all (a fight and its characters' pages). */
  together: boolean
}

/**
 * Sends one batch. Without `look` it is saved the ordinary way, over whatever is there. Gives back the rows that had
 * moved, and the keys of every row that is not in the cloud (those, and what waited to go together with them);
 * `twice` when the request had already arrived once; `error` and `status` are as an ordinary save's.
 */
export async function sendTogether<Row extends { table_name: string; id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string }>(going: Going[], look: Look | undefined) {
  const plain = async () => {
    const { error, status } = await supabase.from('records').upsert(
      going.map((g) => g.row),
      { onConflict: 'table_name,id' },
    )
    return { error, status, moved: [] as Row[], out: new Set<string>(), twice: false }
  }
  if (!look) return plain()
  const key = (r: { table_name: string; id: string }) => `${r.table_name}:${r.id}`
  const sent = going.map(({ row: { table_name, id, data, deleted }, known, merged, together }) => {
    const seen = look.seen.get(key({ table_name, id }))
    const knows = !merged ? { over: true } : seen ? { seen } : known ? { before: look.before } : {}
    return { table_name, id, data, deleted, ...knows, ...(together ? { together } : {}) }
  })
  const { data, error, status } = await supabase.rpc('send_records', { wid: going[0].row.world_id, sent })
  if (error && !noFunction(error)) return { error, status, moved: [] as Row[], out: new Set<string>(), twice: false }
  const answer = data as { moved?: Row[]; held?: { table_name: string; id: string }[] } | null
  // Taken away since it was asked for: the same rows, the ordinary way.
  if (error || !Array.isArray(answer?.moved) || !Array.isArray(answer.held)) {
    there = false
    notThereUntil = Date.now() + ASK_AGAIN
    return plain()
  }
  for (const r of answer.moved) look.seen.set(key(r), r.updated_at)
  // Exactly what was sent is there: this request went twice (a browser does that on a broken line), and the first arrived.
  const mine = new Map(going.map((g) => [key(g.row), g.row.data]))
  const moved = answer.moved.filter((r) => r.deleted || !same(r.data, mine.get(key(r))))
  return { error: null, status, moved, out: new Set([...moved, ...answer.held].map(key)), twice: moved.length < answer.moved.length }
}
