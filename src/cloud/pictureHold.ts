/**
 * The players' picture of a map in Party's view (src/partySight.ts) is made again every time the party
 * sees more: a party walking down a corridor would upload it every few seconds. Players on the live link
 * get each change as a piece of it at once (src/liveMap.tsx) and the GM's own screens read the copy on
 * the device, so the cloud's copy (one file, replaced each time) goes up at most this often while
 * changes go on, and once more when they stop (sync, src/cloud/sync.ts, wakes itself for it). The
 * deciding sums, apart from sync so they can be tested alone.
 */
export const PICTURE_EVERY = 10_000

/** The players' pictures of maps in Party's view (Each their own too: it is Party's view with `each`) among a world's rows (as sync reads them). */
export const partyPictures = (rows: { table: string; data: Record<string, unknown> }[]) =>
  new Set(
    rows.flatMap((r) => {
      const fog = r.table === 'maps' ? (r.data.fog as { on?: unknown; uncover?: unknown; imageId?: unknown } | undefined) : undefined
      return fog?.on && fog.uncover === 'party' && typeof fog.imageId === 'string' ? [fog.imageId] : []
    }),
  )

/**
 * When a changed file may go up, if it has to wait (undefined: now): only the players' picture of a map
 * in Party's view (`party`) that is in the cloud already (`uploaded`) and was sent from here less than
 * PICTURE_EVERY ago (`sent`) waits, until PICTURE_EVERY after it was sent.
 */
export function pictureWait(id: string, uploaded: boolean, party: ReadonlySet<string>, sent: number | undefined, now: number): number | undefined {
  if (!uploaded || !party.has(id) || sent === undefined || now - sent >= PICTURE_EVERY) return undefined
  return sent + PICTURE_EVERY
}
