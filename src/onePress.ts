/**
 * One press, one job (CODE-1). A double click, or a second tap on a slow screen, used to do the job
 * twice: the shop took the price twice, "New session" made two sessions with one number, "Skip to
 * arrival" moved the date twice. A second press of the same thing (the same `key`) while the first
 * is still at work, or within half a second of it, is the same press: it gets the first one's
 * answer, and nothing is done again. Pressing again after that is a new press (two candles bought
 * on purpose are two presses).
 *
 * For anything that makes, sells or moves something at a press. A button that only shows or hides
 * something doesn't need it.
 */
const pressed = new Map<string, Promise<unknown>>()

/** How long after a press another one on the same thing counts as the same press (a double click is under half a second). */
export const PRESS_GAP = 500

export function onePress<T>(key: string, job: () => T | Promise<T>): Promise<T> {
  const going = pressed.get(key)
  if (going) return going as Promise<T>
  const at = Date.now()
  const mine = Promise.resolve().then(job)
  pressed.set(key, mine)
  const free = () => void setTimeout(() => pressed.get(key) === mine && pressed.delete(key), Math.max(0, PRESS_GAP - (Date.now() - at)))
  mine.then(free, free)
  return mine
}
