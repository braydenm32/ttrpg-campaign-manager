/**
 * The cloud database's limits (supabase/migrations/20261231201000_cloud_limits.sql): one page, map or
 * session of at most 2 MB of writing, one world of at most 50,000 things, one account of at most 50
 * cloud worlds. The server refuses each with a sentence of its own, shown as it stands, and a hint this
 * reads. A server without them never says these, and nothing here happens.
 */
export type CloudLimit = 'row-too-big' | 'world-full'

export const cloudLimit = (error: unknown): CloudLimit | undefined => {
  const hint = (error as { hint?: unknown } | null)?.hint
  return hint === 'row-too-big' || hint === 'world-full' ? hint : undefined
}

/** What the last sync couldn't put in the cloud because of a limit, by sync key: its name and which limit. */
export type Held = Map<string, { label: string; why: CloudLimit }>

/** Said with the sync's other notes; everything else in the world still synced. */
export function heldNotes(world: string, held: Held | undefined): string[] {
  if (!held?.size) return []
  const big = [...held.values()].filter((h) => h.why === 'row-too-big').map((h) => h.label)
  const full = held.size - big.length
  const notes: string[] = []
  if (big.length)
    notes.push(
      `“${world}”: ${big.length === 1 ? `“${big[0]}” is` : `${big.length} things are`} too big for the cloud, which keeps up to 2 MB of writing for each page, map or session, so ${big.length === 1 ? 'it stays' : 'they stay'} on this device only${big.length === 1 ? '' : `: ${big.join('; ')}`}. Split ${big.length === 1 ? 'it in two' : 'each in two'} or make ${big.length === 1 ? 'it' : 'them'} shorter. Everything else still syncs.`,
    )
  if (full)
    notes.push(
      `“${world}” has reached the most the cloud keeps for one world, 50,000 things (pages, pins, files and so on), so ${full === 1 ? 'one new thing stays' : `${full.toLocaleString()} new things stay`} on this device only. Delete some you no longer need, and ${full === 1 ? 'it goes' : 'they go'} up by ${full === 1 ? 'itself' : 'themselves'}. Changes to what is already there still sync.`,
    )
  return notes
}
