/**
 * One press, one job (CODE-1). A double click, or a second tap on a slow screen, used to do the job
 * twice: the shop took the price twice, "New session" made two sessions with one number, "Skip to
 * arrival" moved the date twice. A second press of the same thing (the same `key`) while the first
 * is still at work, or within half a second of it, is the same press: it gets the first one's
 * answer, and nothing is done again. Pressing again after that is a new press (two candles bought
 * on purpose are two presses). So is pressing it again once Undo has put the first one back: what it
 * made is gone, and its answer with it (see pressesUndone).
 *
 * For anything that makes, sells or moves something at a press. A button that only shows or hides
 * something doesn't need it.
 */
const pressed = new Map<string, Promise<unknown>>()
/** The presses whose job is over, held only for the rest of the gap. */
const over = new Set<string>()

/** How long after a press another one on the same thing counts as the same press (a double click is under half a second). */
export const PRESS_GAP = 500

export function onePress<T>(key: string, job: () => T | Promise<T>): Promise<T> {
  const going = pressed.get(key)
  if (going) return going as Promise<T>
  const at = Date.now()
  const mine = Promise.resolve().then(job)
  pressed.set(key, mine)
  over.delete(key)
  const free = () => {
    if (pressed.get(key) !== mine) return
    over.add(key)
    setTimeout(() => {
      if (pressed.get(key) !== mine) return
      pressed.delete(key)
      over.delete(key)
    }, Math.max(0, PRESS_GAP - (Date.now() - at)))
  }
  mine.then(free, free)
  return mine
}

/**
 * An Undo has run (src/undo.tsx): no finished press is still "the same press" after it. Without this,
 * making a session, pressing Undo and making it again within half a second handed back the session
 * that Undo had just taken away, and nothing was made.
 */
export function pressesUndone() {
  for (const key of over) pressed.delete(key)
  over.clear()
}
