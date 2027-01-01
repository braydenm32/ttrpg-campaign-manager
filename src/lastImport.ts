import { useSyncExternalStore } from 'react'
import { BIN_TABLES } from './bin'
import { db, keepVersion, newId, type Asset, type Entity, type PageRelink, type World, type WorldMap } from './db'
import { freshRows } from './keptFiles'
import { nameIndex } from './links'
import { newHome } from './nesting'
import { onePress } from './onePress'

/**
 * What the last import into a world made (src/ImportPages.tsx), so its pages can be seen together
 * (Everything with ?new=1) and, for a day, the import taken back. Kept on this device, per world, until the
 * next import; nothing of it is in the world.
 */

export interface ImportMade {
  at: number
  /** Each page made, and when it was last changed as the import left it: one changed since is somebody's work and is never taken back. */
  pages: [id: string, updatedAt: number][]
  /** Each map, with a sum of it and its pins as the import left them. */
  maps: [id: string, sum: string][]
  /** The pictures that came with them. */
  assets: string[]
  /** What each of them points at among the others (`importPoints`). None: kept by an older version, so everything counts as written since. */
  points?: number[][]
  /** It was taken back: these are the ones that stayed, still found together, with nothing to undo any more. */
  undone?: true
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
      made = { at: Number(x.at) || 0, pages: x.pages.filter((p) => isPair(p, 'number')), maps: x.maps.filter((m) => isPair(m, 'string')), assets: x.assets.filter((a) => typeof a === 'string'), ...(Array.isArray(x.points) && x.points.every(Array.isArray) ? { points: x.points } : {}), ...(x.undone === true ? { undone: true as const } : {}) }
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

/** What the GM keeps of a map on their own side, by its id: its layers, the pictures over it, its earlier ones, its hexes. */
const gmSideOf = (world: World | undefined, mapId: string) =>
  Object.entries(world?.gmScreen ?? {})
    .filter(([, v]) => !!v && typeof v === 'object' && Object.hasOwn(v, mapId))
    .map(([k, v]) => [k, (v as Record<string, unknown>)[mapId]])

/** A map, its pins and what the GM keeps of it apart, in one line, to tell whether anyone has touched it since. */
export async function mapSum(mapId: string) {
  const map = await db.maps.get(mapId)
  const pins = (await db.pins.where({ mapId }).toArray()).sort((a, b) => a.id.localeCompare(b.id))
  const mine = gmSideOf(map && (await db.worlds.get(map.worldId)), mapId)
  let h = 0x811c9dc5
  for (const c of JSON.stringify(mine.length ? [map, pins, mine] : [map, pins])) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193)
  return (h >>> 0).toString(36)
}

/** Which of `ids` something names anywhere in it, by its id, or (with `byName`) by a [[link]]. */
function namedIn(row: unknown, ids: ReadonlySet<string>, byName?: ReadonlyMap<string, Entity>) {
  const text = JSON.stringify(row) ?? ''
  const out = new Set<string>()
  for (const m of text.matchAll(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi)) if (ids.has(m[0])) out.add(m[0])
  if (byName)
    for (const m of text.matchAll(/\[\[((?:\\.|[^\]|\\])+)/g)) {
      let name = m[1]
      try {
        name = JSON.parse(`"${name}"`) as string
      } catch {
        // (cut in the middle of a mark: read as it stands)
      }
      const id = byName.get(name.trim().toLowerCase())?.id
      if (id && ids.has(id)) out.add(id)
    }
  return out
}

/** What each page and map of an import points at in the same import, in the order of `[...pages, ...maps]`, by place in that list: what isn't here was written since. */
export async function importPoints(made: ImportMade, all: Entity[]) {
  const order = [...made.pages, ...made.maps].map(([id]) => id)
  const at = new Map(order.map((id, i) => [id, i]))
  const ids = new Set(order)
  const byName = nameIndex(all)
  const byId = new Map(all.map((e) => [e.id, e]))
  const out: number[][] = []
  for (const id of order) {
    const row = byId.get(id) ?? [await db.maps.get(id), await db.pins.where({ mapId: id }).toArray()]
    out.push([...namedIn(row, ids, byName)].filter((x) => x !== id).map((x) => at.get(x)!))
  }
  return out
}

export interface UndoPlan {
  /** The pages and maps that go. */
  pages: Entity[]
  maps: WorldMap[]
  /** How many stay because somebody has worked on them since. */
  changed: number
  /** How many stay because something in the world has come to use them: a session, a scene, a hook, a pin, another page. */
  used: number
}

/** What undoing the import would take out now, and what stays. Read inside the write as well as for the question before it. */
export async function planUndo(worldId: string, made: ImportMade): Promise<UndoPlan> {
  const [all, maps, pins, sessions, campaigns, boards, reputation, world] = await Promise.all([
    db.entities.where({ worldId }).toArray(),
    db.maps.where({ worldId }).toArray(),
    db.pins.where({ worldId }).toArray(),
    db.sessions.where({ worldId }).toArray(),
    db.campaigns.where({ worldId }).toArray(),
    db.boards.where({ worldId }).toArray(),
    db.reputation.where({ worldId }).toArray(),
    db.worlds.get(worldId),
  ])
  const order = [...made.pages, ...made.maps].map(([id]) => id)
  const place = new Map(order.map((id, i) => [id, i]))
  const ids = new Set(order)
  const asLeft = new Map(made.pages)
  const sums = new Map(made.maps)
  const changed = new Set<string>()
  for (const e of all) if (asLeft.has(e.id) && asLeft.get(e.id) !== e.updatedAt) changed.add(e.id)
  for (const m of maps) if (sums.has(m.id) && (await mapSum(m.id)) !== sums.get(m.id)) changed.add(m.id)

  // What the rest of the world names. An id can only have been written since; a [[link]] may have waited for
  // its page from before the import, so one counts only in something changed since.
  const byName = nameIndex(all)
  const used = new Set<string>()
  const see = (row: { updatedAt?: number }) => namedIn(row, ids, (row.updatedAt ?? Infinity) > made.at ? byName : undefined).forEach((id) => used.add(id))
  for (const e of all) if (!ids.has(e.id)) see(e)
  for (const m of maps) if (!ids.has(m.id)) see(m as { updatedAt?: number })
  for (const p of pins) if (!ids.has(p.mapId)) see(p as { updatedAt?: number })
  for (const s of sessions) see({ ...s, recordings: undefined } as { updatedAt?: number })
  for (const r of [...campaigns, ...boards, ...reputation]) see(r as { updatedAt?: number })
  // (which note each page came from is the import's own mark, not a use)
  if (world) see({ ...world, gmScreen: { ...world.gmScreen, fromNotes: undefined } } as unknown as { updatedAt?: number })
  // Of a page or map of the import that was worked on, only what it didn't point at when it came.
  const pinsOn = (mapId: string) => pins.filter((p) => p.mapId === mapId)
  const rows = new Map<string, unknown>([...all.map((e) => [e.id, e] as const), ...maps.map((m) => [m.id, [m, pinsOn(m.id)]] as const)])
  for (const id of changed) {
    const before = new Set((made.points?.[place.get(id)!] ?? []).map((i) => order[i]))
    for (const x of namedIn(rows.get(id), ids, byName)) if (x !== id && !before.has(x)) used.add(x)
  }

  const goes = (id: string) => ids.has(id) && !changed.has(id) && !used.has(id)
  const here = [...all, ...maps].filter((x) => ids.has(x.id))
  return { pages: all.filter((e) => goes(e.id)), maps: maps.filter((m) => goes(m.id)), changed: changed.size, used: here.filter((x) => used.has(x.id) && !changed.has(x.id)).length }
}

/** How long an import can be taken back: after a day its pages are the world's like any others, and deleted one by one. */
const UNDO_FOR = 24 * 60 * 60_000
export const canUndoImport = (made: ImportMade | undefined) => !!made && !made.undone && Date.now() - made.at < UNDO_FOR

/**
 * Takes the last import back: every page and map it made that nobody has changed since and nothing in
 * the world has come to use goes to Recently deleted, with the pictures only they used, in one write.
 * What pointed at a page that goes (a page filed inside it, a pin, an item it carries) lets go of it as
 * if it had been deleted, and is remembered for Restore.
 */
export async function undoImport(worldId: string): Promise<{ pages: number; maps: number; changed: number; used: number; late?: true }> {
  const none = { pages: 0, maps: 0, changed: 0, used: 0 }
  const made = lastImport(worldId)
  if (!made || made.undone) return none
  if (!canUndoImport(made)) return { ...none, late: true }
  // (read only now: it knows every screen that shows a picture, and the importer needs none of them)
  const { assetUses } = await import('./assetUses')
  // The pictures are made afresh before the write: they are saved again in Recently deleted (src/keptFiles.ts).
  const files = new Map((await freshRows((await db.assets.bulkGet(made.assets)).filter((a): a is Asset => !!a))).map((a) => [a.id, a]))
  const out = await db.transaction('rw', [...BIN_TABLES, db.history], async () => {
    const plan = await planUndo(worldId, made)
    const said = { pages: plan.pages.length, maps: plan.maps.length, changed: plan.changed, used: plan.used }
    if (!said.pages && !said.maps) return said
    const all = await db.entities.where({ worldId }).toArray()
    const byId = new Map(all.map((e) => [e.id, e]))
    const gone = new Set(plan.pages.map((e) => e.id))
    const goneMaps = new Set(plan.maps.map((m) => m.id))
    const stays = new Map([...byId].filter(([id]) => !gone.has(id)))
    const pins = await db.pins.where({ worldId }).toArray()
    const at = Date.now()

    // The pages, each with the links to it that are let go, so Restore puts them back.
    const relinks = new Map<string, PageRelink[]>()
    const relink = (page: string, table: PageRelink['table'], field: PageRelink['field'], id: string, to?: string) => {
      const list = relinks.get(page) ?? []
      let l = list.find((x) => x.table === table && x.field === field)
      if (!l) list.push((l = { table, field, ids: [] }))
      l.ids.push(id)
      if (to) l.to = { ...l.to, [id]: to }
      relinks.set(page, list)
    }
    for (const e of stays.values()) {
      const patch: Partial<Entity> = {}
      if (e.parentId && gone.has(e.parentId)) {
        // The first page above it that stays and can hold it, else the top of its list.
        let up = byId.get(e.parentId)?.parentId
        for (let n = 0; up && gone.has(up) && n < 50; n++) up = byId.get(up)?.parentId
        patch.parentId = newHome(e, up, stays)
        relink(e.parentId, 'entities', 'parentId', e.id, patch.parentId)
      }
      if (e.heldBy && gone.has(e.heldBy)) {
        patch.heldBy = undefined
        relink(e.heldBy, 'entities', 'heldBy', e.id)
      }
      if (Object.keys(patch).length) await db.entities.update(e.id, { ...patch, updatedAt: at })
    }
    for (const p of pins)
      if (p.entityId && gone.has(p.entityId) && !goneMaps.has(p.mapId)) {
        relink(p.entityId, 'pins', 'entityId', p.id)
        await db.pins.update(p.id, { entityId: undefined })
      }
    for (const m of await db.maps.where({ worldId }).toArray())
      if (m.locationId && gone.has(m.locationId) && !goneMaps.has(m.id)) {
        relink(m.locationId, 'maps', 'locationId', m.id)
        await db.maps.update(m.id, { locationId: undefined })
      }
    for (const e of plan.pages) await keepVersion(e, 'deleted', relinks.get(e.id))
    await db.entities.bulkDelete([...gone])

    // The maps, each one thing in the bin with its pins, as when one is deleted by hand (binMap, src/bin.ts).
    for (const m of plan.maps) {
      const ways = pins.filter((p) => p.childMapId === m.id && !goneMaps.has(p.mapId)).map((p) => p.id)
      for (const id of ways) await db.pins.update(id, { childMapId: undefined })
      const own = pins.filter((p) => p.mapId === m.id)
      await db.pins.bulkDelete(own.map((p) => p.id))
      await db.maps.delete(m.id)
      // (its picture only once the map is gone, or it would count as a use)
      const file = files.get(m.imageId)
      const picture = file && !(await assetUses(worldId)).has(m.imageId) ? [file] : []
      await db.bin.add({
        id: newId(),
        worldId,
        at,
        kind: 'map',
        label: m.name,
        rows: [{ table: 'maps' as const, rows: [m] }, { table: 'pins' as const, rows: own }, { table: 'assets' as const, rows: picture }].filter((r) => r.rows.length),
        ...(ways.length ? { relinks: [{ table: 'pins' as const, field: 'childMapId' as const, value: m.id, ids: ways }] } : {}),
      })
      await db.assets.bulkDelete(picture.map((f) => f.id))
      for (const f of picture) files.delete(f.id)
    }

    // The notes they came from are forgotten with them, so picking the vault again brings them in as new.
    await db.worlds.where({ id: worldId }).modify((w) => {
      const from = w.gmScreen?.fromNotes
      if (!from || !Object.keys(from).some((id) => gone.has(id))) return
      w.gmScreen = { ...w.gmScreen!, fromNotes: Object.fromEntries(Object.entries(from).filter(([id]) => !gone.has(id))) }
      w.updatedAt = at
    })

    // The pages' pictures, but only the ones nothing left in the world uses: one thing in the bin.
    const uses = await assetUses(worldId)
    const left = [...files.values()].filter((a) => !uses.has(a.id))
    if (left.length) {
      await db.bin.add({ id: newId(), worldId, at, kind: 'file', label: left.length === 1 ? left[0].name : `The ${left.length} pictures of the pages the undone import brought in`, rows: [{ table: 'assets', rows: left }] })
      await db.assets.bulkDelete(left.map((a) => a.id))
    }
    return said
  })
  if (out.pages || out.maps) {
    // What stayed is still found together under Just brought in, for whoever wants the rest gone too.
    const [pages, maps] = await Promise.all([db.entities.bulkGet(made.pages.map(([id]) => id)), db.maps.bulkGet(made.maps.map(([id]) => id))])
    const stayed = { pages: made.pages.filter((_, i) => pages[i]), maps: made.maps.filter((_, i) => maps[i]) }
    rememberImport(worldId, stayed.pages.length || stayed.maps.length ? { at: made.at, ...stayed, assets: [], undone: true } : undefined)
  }
  return out
}

export const nPages = (n: number) => `${n} page${n === 1 ? '' : 's'}`
export const nMaps = (n: number) => `${n} map${n === 1 ? '' : 's'}`

const went = (p: { pages: number; maps: number }) => [p.pages > 0 && nPages(p.pages), p.maps > 0 && nMaps(p.maps)].filter(Boolean).join(' and ')

/** The question before an import is taken back: what goes, where to, and what stays and why. Undefined when nothing would go. */
export function undoQuestion(plan: UndoPlan): string | undefined {
  const n = { pages: plan.pages.length, maps: plan.maps.length }
  if (!n.pages && !n.maps) return undefined
  const one = n.pages + n.maps === 1
  return [
    `${went(n)} ${one ? 'goes' : 'go'} to Recently deleted, with the pictures only ${one ? 'it uses' : 'they use'}. You can restore ${one ? 'it' : 'any of them'} there; maps and pictures are kept for a month.`,
    plan.changed ? `${plan.changed} you have changed since ${plan.changed === 1 ? 'stays' : 'stay'}.` : '',
    plan.used ? `${plan.used} ${plan.used === 1 ? 'stays because something in this world uses it' : 'stay because something in this world uses them'} now: a session, a pin, a hook, another page.` : '',
    'The file you brought them in from isn’t touched.',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Takes the last import back, and says what went, and what stayed and why. */
export async function takeImportBack(worldId: string) {
  const { pages, maps, changed, used, late } = await onePress(`undo-import/${worldId}`, () => undoImport(worldId))
  if (late) return 'It is more than a day since that import, so it can’t be undone in one go. Nothing was taken out; its pages can still be deleted one by one.'
  const gone = went({ pages, maps })
  const kept = `${changed > 0 ? ` ${changed} changed since ${changed === 1 ? 'stays' : 'stay'}.` : ''}${used > 0 ? ` ${used} ${used === 1 ? 'stays because something in this world uses it' : 'stay because something in this world uses them'} now.` : ''}`
  return gone ? `Import undone: ${gone} taken out again.${kept} What went is in Recently deleted (World settings › Data and backups).` : `Nothing was taken out.${kept}`
}
