/**
 * Why a world that was open here has gone from this device: said where the world stood (src/App.tsx), and
 * kept for as long as the tab is, so opening it again says the same. The server only ever says “nothing
 * for you”, so the reason is what the GM's app said in the room only GMs may speak in (src/cloud/table.ts),
 * and a phone that wasn't listening then is told both things it may be.
 */
export type Gone = 'cloud' | 'removed'

/** Said in the GM's room when the world is deleted from the cloud, so a player's open app closes it at once and says why (LIVE-7). */
export const WORLD_GONE = 'world-gone'

const KEY = 'atlas.gone'
const kept = new Map<string, Gone>()

function all(): Record<string, unknown> {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as unknown
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Notes why a world is about to go, or (with nothing) that it is still there after all. */
export function noteGone(worldId: string, why?: Gone) {
  const before = all()
  if (!why && !kept.has(worldId) && !(worldId in before)) return
  if (why) kept.set(worldId, why)
  else kept.delete(worldId)
  try {
    const { [worldId]: _was, ...rest } = before
    sessionStorage.setItem(KEY, JSON.stringify(why ? { ...rest, [worldId]: why } : rest))
  } catch {
    // Storage blocked: remembered until the page is closed.
  }
}

/** The sentence for a world that isn't here any more, by its id on this device. */
export function goneWords(worldId: string) {
  const why = kept.get(worldId) ?? all()[worldId]
  if (worldId.startsWith('shared-')) return 'The link to this world has been turned off or replaced. Ask your GM for a new one.'
  if (why === 'cloud') return 'Your GM has taken this world out of the cloud, so it can’t be read here any more. If they bring it back, ask them for a new invite.'
  if (why === 'removed') return 'You’re no longer a player in this world. Ask your GM for a new invite if that’s a mistake.'
  return 'This world isn’t open to you any more. Your GM took it out of the cloud, or you’re no longer one of its players. Ask them for a new invite if that’s a mistake.'
}
