import { db, newId, saveEntity, type Entity, type Hook, type Session, type World } from './db'
import { isPlayed } from './sessions'

/**
 * Wants and hooks on player characters: the wants, fears, bonds and unfinished business a GM builds
 * sessions around. The ones players know sit on the character (Entity.hooks) and reach players with
 * the page; the GM's own sit in gmScreen.hooks, which players never get. The screen is
 * src/wantsBox.tsx; the prep helper (src/ai/PrepHelper.tsx) and Spotlight (src/ai/Spotlight.tsx)
 * read them through the sums here.
 */

/** A want or hook with where it's kept: `known` ones are on the character, the rest are the GM's own. */
export interface PlacedHook extends Hook {
  known: boolean
}

/** A character's wants and hooks: the ones players know first, then the GM's own. */
export function hooksOf(e: Pick<Entity, 'id' | 'hooks'>, world: Pick<World, 'gmScreen'> | null | undefined, { secrets = true } = {}): PlacedHook[] {
  return [...(e.hooks ?? []).map((h) => ({ ...h, known: true })), ...(secrets ? (world?.gmScreen?.hooks?.[e.id] ?? []).map((h) => ({ ...h, known: false })) : [])]
}

/** When a session happened, as near as the app knows (marked played, started, its date, or made). */
export function sessionTime(s: Pick<Session, 'playedAt' | 'startedAt' | 'date' | 'createdAt'>) {
  return s.playedAt ?? s.startedAt ?? (Date.parse(s.date) || s.createdAt)
}

/**
 * How many played sessions of the campaign went by since a hook was written down or last came up.
 * `sessions` are the world's; only those of `campaignId` (when given) count.
 */
export function sessionsSince(h: Hook, sessions: Session[], campaignId?: string) {
  const since = Math.max(h.at, h.touched ?? 0)
  return sessions.filter((s) => (!campaignId || s.campaignId === campaignId) && isPlayed(s) && sessionTime(s) > since).length
}

/** The lines the prep helper and the Archivist read: open ones, then done, each marked. */
export function hooksText(e: Entity, world: Pick<World, 'gmScreen'>, sessions: Session[], { secrets = true } = {}) {
  const list = hooksOf(e, world, { secrets })
  if (!list.length) return ''
  const line = (h: PlacedHook) => {
    const waited = h.done ? 0 : sessionsSince(h, sessions, e.campaignId)
    const notes = [
      h.done && 'done',
      secrets && !h.known && 'players don’t know',
      waited >= 2 && `untouched for ${waited} sessions`,
    ].filter(Boolean)
    return `- ${h.text.trim()}${notes.length ? ` (${notes.join('; ')})` : ''}`
  }
  return ['Wants and hooks:', ...list.filter((h) => !h.done).map(line), ...list.filter((h) => h.done).map(line)].join('\n')
}

/** Puts a character's wants and hooks back where each belongs, in one go: known ones on the page, the rest in gmScreen. */
export async function saveHooks(e: Entity, list: PlacedHook[]) {
  const strip = ({ known: _k, ...h }: PlacedHook): Hook => h
  const known = list.filter((h) => h.known).map(strip)
  const mine = list.filter((h) => !h.known).map(strip)
  const now = await db.entities.get(e.id)
  if (!now) return
  if (JSON.stringify(now.hooks ?? []) !== JSON.stringify(known)) await saveEntity({ ...now, hooks: known.length ? known : undefined, updatedAt: Date.now() })
  await db.worlds
    .where('id')
    .equals(e.worldId)
    .modify((w) => {
      const all = { ...w.gmScreen?.hooks }
      if (JSON.stringify(all[e.id] ?? []) === JSON.stringify(mine)) return
      if (mine.length) all[e.id] = mine
      else delete all[e.id]
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, hooks: all }
      w.updatedAt = Date.now()
    })
}

/** Undo for a removed want or hook: puts it back, read fresh, unless it's already there. */
export async function putBackHook(entityId: string, h: PlacedHook) {
  const e = await db.entities.get(entityId)
  const world = e && (await db.worlds.get(e.worldId))
  if (!e) return
  const list = hooksOf(e, world)
  if (!list.some((x) => x.id === h.id)) await saveHooks(e, [...list, h])
}

/** A new want or hook, not yet kept anywhere. Starts as the GM's own, like everything new. */
export const newHook = (text: string, known = false): PlacedHook => ({ id: newId(), text: text.trim(), at: Date.now(), known })
