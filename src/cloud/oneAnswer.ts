/**
 * One answer for everyone who asks the server the same small question at about the same time (LIVE-13):
 * who has joined, who plays whom, the downtime list. A dozen parts of the screen each want them, and
 * after a sync they all asked at once.
 *
 * Asked in the same moment, they share one request. Asked again soon after, they share one more, made
 * when the gap is over: a request never begins before the asking, so nobody is told something older
 * than what they asked about. After a change made here, `askAfresh` lets the next question through at once.
 */
const SAME_MOMENT = 150
const GAP = 1000

interface Asked {
  at: number
  answer: Promise<unknown>
  next?: Promise<unknown>
}
const asked = new Map<string, Asked>()

export function oneAnswer<T>(what: string, worldId: string, ask: () => Promise<T>): Promise<T> {
  const key = `${worldId} ${what}`
  const now = Date.now()
  const last = asked.get(key)
  const since = last ? now - last.at : Infinity
  if (last && since >= 0 && since < SAME_MOMENT) return last.answer as Promise<T>
  // (asked straight, never by coming back here: a timer can ring a moment early, and would find itself to wait for)
  if (last && since >= 0 && since < GAP) return (last.next ??= new Promise((r) => setTimeout(r, GAP - since)).then(() => begin(key, ask))) as Promise<T>
  return begin(key, ask)
}

function begin<T>(key: string, ask: () => Promise<T>): Promise<T> {
  const answer = ask()
  asked.set(key, { at: Date.now(), answer })
  return answer
}

/** Something of this world was just changed on the server from here: what is asked next must see it. */
export function askAfresh(worldId: string) {
  for (const key of asked.keys()) if (key.startsWith(`${worldId} `)) asked.delete(key)
}
