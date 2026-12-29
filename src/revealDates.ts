import { db, type CalDate } from './db'

/**
 * A page that has been revealed has no date left to wait for (the pre-publish audit's PAGES-1, the
 * reviewer's fix 4). "Reveal on a date…" keeps a real date on the page (`Entity.revealAt`) or a day in
 * the world with the GM's screen (`gmScreen.revealOn`, by the page's id). Either has done its job the
 * moment the page is revealed, by whatever door: left behind, it would reveal the page again, with no
 * review, on a day long forgotten, after the GM hid it once more.
 *
 *  - The doors that reveal a page with a review and an Undo (the page's own Reveal, the editor's Save,
 *    the table of pages, What players will see, Ready to publish?, Reveal and show) clear the real date
 *    with the page and call `dropRevealDays` for the day in the world, before the page is written, and
 *    put it back in their Undo, after the page is hidden again.
 *  - Every other door (a handout shown from behind the curtain, a reward handed out, a page revealed
 *    on another device, and whatever is added later) is caught by `settleRevealDates`, which the GM's
 *    app runs for the open world when it opens and once a minute (useTimedReveals).
 *
 * Nothing here is sent to players: the day in the world is the GM's own.
 */

/**
 * Takes the day in the world off these pages. Gives back how to put those days back (for the door's
 * Undo: call it once the page is GM only again), each only where no day has been set since.
 */
export async function dropRevealDays(worldId: string, pageIds: string[]): Promise<() => Promise<void>> {
  let had: Record<string, CalDate> = {}
  if (pageIds.length)
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        had = {}
        const on = w.gmScreen?.revealOn
        if (!on) return
        const left = { ...on }
        for (const id of pageIds)
          if (left[id]) {
            had[id] = left[id]
            delete left[id]
          }
        if (!Object.keys(had).length) return
        w.gmScreen!.revealOn = left
        w.updatedAt = Date.now()
      })
  return async () => {
    if (!Object.keys(had).length) return
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((w) => {
        if (!w.gmScreen) return
        w.gmScreen.revealOn = { ...had, ...w.gmScreen.revealOn }
        w.updatedAt = Date.now()
      })
  }
}

/**
 * The catch-all: any page players can see that still carries a date loses it, whichever door revealed
 * it. Writes nothing when there is nothing to tidy.
 */
export async function settleRevealDates(worldId: string) {
  await db.entities
    .where({ worldId })
    .filter((e) => e.visibility === 'players' && typeof e.revealAt === 'number')
    .modify((e) => {
      delete e.revealAt
    })
  const on = (await db.worlds.get(worldId))?.gmScreen?.revealOn
  const ids = Object.keys(on ?? {})
  if (!ids.length) return
  const shown = (await db.entities.bulkGet(ids)).flatMap((e) => (e && e.worldId === worldId && e.visibility === 'players' ? [e.id] : []))
  if (shown.length) await dropRevealDays(worldId, shown)
}
