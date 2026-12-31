import { useSyncExternalStore } from 'react'
import { db, type Entity } from './db'
import { newHome } from './nesting'
import { onePress } from './onePress'

/**
 * What the last import into a world made (src/ImportPages.tsx), so its pages can be seen together
 * (Everything with ?new=1) and the import taken back. Kept on this device, per world, until the next
 * import; nothing of it is in the world.
 */

export interface ImportMade {
  at: number
  /** Each page made, and when it was last changed as the import left it: one changed since is somebody's work and is never taken back. */
  pages: [id: string, updatedAt: number][]
  /** Each map, with a sum of it and its pins as the import left them. */
  maps: [id: string, sum: string][]
  /** The pictures that came with them. */
  assets: string[]
}

const key = (worldId: string) => `atlas.lastImport.${worldId}`
const listeners = new Set<() => void>()
/** Read once, so the same thing is given back each time (and for when storage is blocked). */
const known = new Map<string, ImportMade | undefined>()

const isPair = (x: unknown, second: 'number' | 'string') => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === second

export function lastImport(worldId: string): ImportMade | undefined {
  if (known.has(worldId)) return known.get(worldId)
  let made: ImportMade | undefined
  try {
    const x = JSON.parse(localStorage.getItem(key(worldId)) ?? 'null') as ImportMade | null
    if (x && Array.isArray(x.pages) && Array.isArray(x.maps) && Array.isArray(x.assets))
      made = { at: Number(x.at) || 0, pages: x.pages.filter((p) => isPair(p, 'number')), maps: x.maps.filter((m) => isPair(m, 'string')), assets: x.assets.filter((a) => typeof a === 'string') }
  } catch {
    // Storage blocked, or not something this app wrote: there is no last import to show.
  }
  known.set(worldId, made)
  return made
}

export function rememberImport(worldId: string, made: ImportMade | undefined) {
  known.set(worldId, made)
  try {
    if (made) localStorage.setItem(key(worldId), JSON.stringify(made))
    else localStorage.removeItem(key(worldId))
  } catch {
    // Storage blocked: it lasts until the page closes.
  }
  listeners.forEach((l) => l())
}

export const useLastImport = (worldId: string) =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => lastImport(worldId),
  )

/** A map and its pins in one line, to tell whether anyone has touched it since. */
export async function mapSum(mapId: string) {
  const map = await db.maps.get(mapId)
  const pins = (await db.pins.where({ mapId }).toArray()).sort((a, b) => a.id.localeCompare(b.id))
  let h = 0x811c9dc5
  for (const c of JSON.stringify([map, pins])) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193)
  return (h >>> 0).toString(36)
}

/**
 * Takes the last import back: every page and map it made that nobody has changed since goes, with the
 * pictures only they used. Anything changed since stays, and what pointed at a page that goes (a page
 * filed inside it, a pin, an item it carries) is let go as if it had been deleted. Nothing goes to
 * Recently deleted: it is all still in the file it came from.
 */
export async function undoImport(worldId: string) {
  const made = lastImport(worldId)
  if (!made) return { pages: 0, maps: 0, stayed: 0 }
  const out = await db.transaction('rw', [db.entities, db.maps, db.pins, db.worlds], async () => {
    const all = await db.entities.where({ worldId }).toArray()
    const byId = new Map(all.map((e) => [e.id, e]))
    const as = new Map(made.pages)
    const gone = new Set(all.filter((e) => as.get(e.id) === e.updatedAt).map((e) => e.id))
    const maps: string[] = []
    let mapsHere = 0
    for (const [id, sum] of made.maps) {
      if (!(await db.maps.get(id))) continue
      mapsHere++
      if ((await mapSum(id)) === sum) maps.push(id)
    }
    const stays = new Map([...byId].filter(([id]) => !gone.has(id)))
    const at = Date.now()
    for (const e of stays.values()) {
      const patch: Partial<Entity> = {}
      if (e.parentId && gone.has(e.parentId)) {
        // The first page above it that stays and can hold it, else the top of its list.
        let up = byId.get(e.parentId)?.parentId
        for (let n = 0; up && gone.has(up) && n < 50; n++) up = byId.get(up)?.parentId
        patch.parentId = newHome(e, up, stays)
      }
      if (e.heldBy && gone.has(e.heldBy)) patch.heldBy = undefined
      if (Object.keys(patch).length) await db.entities.update(e.id, { ...patch, updatedAt: at })
    }
    const ids = [...gone]
    await db.pins.where('mapId').anyOf(maps).delete()
    await db.maps.bulkDelete(maps)
    await db.pins.where({ worldId }).filter((p) => !!p.entityId && gone.has(p.entityId)).modify({ entityId: undefined })
    await db.maps.where({ worldId }).filter((m) => !!m.locationId && gone.has(m.locationId)).modify({ locationId: undefined })
    await db.entities.bulkDelete(ids)
    // The notes they came from are forgotten with them, so picking the vault again brings them in as new.
    await db.worlds.where({ id: worldId }).modify((w) => {
      const from = w.gmScreen?.fromNotes
      if (!from || !ids.some((id) => id in from)) return
      w.gmScreen = { ...w.gmScreen!, fromNotes: Object.fromEntries(Object.entries(from).filter(([id]) => !gone.has(id))) }
      w.updatedAt = at
    })
    const here = made.pages.filter(([id]) => byId.has(id)).length
    return { pages: ids.length, maps: maps.length, stayed: here - ids.length + (mapsHere - maps.length) }
  })
  // Their pictures, but only the ones nothing left in the world uses.
  if (made.assets.length) {
    // (read only now: it knows every screen that shows a picture, and the importer needs none of them)
    const { assetUses } = await import('./assetUses')
    const used = await assetUses(worldId)
    await db.assets.bulkDelete(made.assets.filter((id) => !used.get(id)?.length))
  }
  rememberImport(worldId, undefined)
  return out
}

export const nPages = (n: number) => `${n} page${n === 1 ? '' : 's'}`
export const nMaps = (n: number) => `${n} map${n === 1 ? '' : 's'}`

/** Takes the last import back, and says what went and what stayed because somebody has worked on it since. */
export async function takeImportBack(worldId: string) {
  const { pages, maps, stayed } = await onePress(`undo-import/${worldId}`, () => undoImport(worldId))
  const went = [pages > 0 && nPages(pages), maps > 0 && nMaps(maps)].filter(Boolean).join(' and ')
  const kept = stayed > 0 ? ` ${stayed} changed since ${stayed === 1 ? 'stays' : 'stay'}.` : ''
  return went ? `Import undone: ${went} taken out again.${kept}` : `Nothing was taken out.${kept}`
}
