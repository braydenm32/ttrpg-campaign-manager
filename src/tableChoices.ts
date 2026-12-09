import { db, type World } from './db'

/**
 * What someone chose for a kind's table of pages (src/pageTable.tsx): which columns show, the
 * sorting, the grouping, a filter on a column, and whether the list opens as a table at all.
 *
 * Where it's kept: the owner's choices go with the world, in gmScreen.tables (which players are
 * never sent), so they follow the owner to their other devices. A player's, a wiki reader's and a
 * world's first choices before that stay on the device (localStorage), as they always did.
 */
export interface TableChoices {
  cols?: string[]
  sort?: string
  desc?: boolean
  group?: string
  /**
   * A filter on a column, by the column's id ('name' for the name). "=Rising" is exactly that,
   * "=" is nothing written there, anything else is words the cell must hold.
   */
  filters?: Record<string, string>
  /** The Cards | Table switch: the list opens as a table. */
  on?: boolean
}

const storeKey = (worldId: string, kind: string) => `atlas:table:${worldId}:${kind}`

/** Choices from anywhere (another device, a backup, an older version), made safe to use. */
export function cleanChoices(v: unknown): TableChoices {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const x = v as Record<string, unknown>
  const text = (s: unknown) => (typeof s === 'string' && s ? s : undefined)
  const filters =
    x.filters && typeof x.filters === 'object' && !Array.isArray(x.filters)
      ? Object.fromEntries(Object.entries(x.filters as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1] && e[1].length <= 200).slice(0, 40))
      : undefined
  return {
    ...(Array.isArray(x.cols) ? { cols: x.cols.filter((c): c is string => typeof c === 'string').slice(0, 60) } : {}),
    ...(text(x.sort) ? { sort: text(x.sort) } : {}),
    ...(x.desc === true ? { desc: true } : {}),
    ...(text(x.group) ? { group: text(x.group) } : {}),
    ...(filters && Object.keys(filters).length ? { filters } : {}),
    ...(typeof x.on === 'boolean' ? { on: x.on } : {}),
  }
}

/** The choices kept on this device. */
export function deviceChoices(worldId: string, kind: string): TableChoices {
  try {
    const kept = cleanChoices(JSON.parse(localStorage.getItem(storeKey(worldId, kind)) ?? '{}'))
    const on = localStorage.getItem(`${storeKey(worldId, kind)}:on`)
    return { ...kept, ...(on === '1' ? { on: true } : {}) }
  } catch {
    return {}
  }
}

/** The owner's choices kept with the world, if they have made any there. */
export const accountChoices = (world: Pick<World, 'gmScreen' | 'shared'> | null | undefined, kind: string): TableChoices | undefined => {
  const kept = world && !world.shared ? world.gmScreen?.tables?.[kind] : undefined
  return kept ? cleanChoices(kept) : undefined
}

/** The choices to start from: the owner's own from the world, else this device's. */
export const choicesFor = (world: Pick<World, 'id' | 'gmScreen' | 'shared'> | null | undefined, worldId: string, kind: string): TableChoices => {
  const device = deviceChoices(worldId, kind)
  const account = accountChoices(world, kind)
  return account ? { ...account, on: account.on ?? device.on } : device
}

/**
 * Keeps the choices: on this device always (so a table opens the same way before the world has been
 * read, and offline), and with the world when it is the owner's own. Whether the list opens as a
 * table is not among them: the Cards | Table switch keeps that itself (keepAsTable), so a choice
 * made in a table opened from a link never decides how the list opens next time.
 */
export function keepChoices(worldId: string, kind: string, next: TableChoices, own: boolean) {
  const clean = cleanChoices(next)
  delete clean.on
  try {
    localStorage.setItem(storeKey(worldId, kind), JSON.stringify(clean))
  } catch {
    // Private browsing: the choice lasts as long as the screen does.
  }
  if (!own) return
  // The world is written a moment later, once: a filter typed letter by letter is one change to send, not one per letter.
  const key = storeKey(worldId, kind)
  clearTimeout(waiting.get(key))
  waiting.set(
    key,
    setTimeout(() => {
      waiting.delete(key)
      // The switch as this device has it goes along the first time, for a world whose choices were made before they were kept there.
      const here = deviceChoices(worldId, kind).on
      void writeToWorld(worldId, kind, (before) => {
        const on = before.on ?? here
        return { ...clean, ...(on === undefined ? {} : { on }) }
      })
    }, 700),
  )
}
const waiting = new Map<string, ReturnType<typeof setTimeout>>()

/** Keeps the Cards | Table switch: on this device, and with the world when it is the owner's own. */
export async function keepAsTable(worldId: string, kind: string, on: boolean, own: boolean) {
  // Read before the switch is kept: what this device chose before choices went with the world.
  const { on: _was, ...here } = deviceChoices(worldId, kind)
  try {
    if (on) localStorage.setItem(`${storeKey(worldId, kind)}:on`, '1')
    else localStorage.removeItem(`${storeKey(worldId, kind)}:on`)
  } catch {
    // Private browsing.
  }
  if (!own) return
  // A world that holds no choices for this table yet takes this device's along, or the switch alone would stand in for them.
  await writeToWorld(worldId, kind, (before, any) => ({ ...(any ? before : here), on }))
}

/** Writes a kind's choices among the owner's own things on the world, only when they differ. */
function writeToWorld(worldId: string, kind: string, change: (before: TableChoices, any: boolean) => TableChoices) {
  return db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      if (w.shared) return
      const before = cleanChoices(w.gmScreen?.tables?.[kind])
      const any = !!w.gmScreen?.tables?.[kind]
      const next = change(before, any)
      if (any && stable(before) === stable(next)) return
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, tables: { ...(w.gmScreen?.tables ?? {}), [kind]: next } }
      w.updatedAt = Date.now()
    })
}

/** The same words whatever order the keys came back in (the server keeps them in its own). */
const stable = (c: TableChoices) => JSON.stringify(Object.entries({ ...c, filters: c.filters && Object.entries(c.filters).sort() }).sort())

/** A filter as it is kept, read: exactly this, nothing at all, or holding these words. */
export function readFilter(v: string | undefined): { exactly?: string; holds?: string } | undefined {
  if (!v) return undefined
  return v.startsWith('=') ? { exactly: v.slice(1) } : { holds: v }
}

/** Whether a cell's words pass a column's filter. `fold` makes words comparable (case, accents). */
export function passes(text: string, filter: string | undefined, fold: (s: string) => string) {
  const f = readFilter(filter)
  if (!f) return true
  if (f.exactly !== undefined) return fold(text.trim()) === fold(f.exactly.trim())
  return fold(text).includes(fold(f.holds!.trim()))
}
