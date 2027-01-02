import { underlayOf } from './mapDrawing'
import { picturesOver } from './pictureLayerList'
import { liftFileIds } from './liftPins'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect } from 'react'
import type { Table } from 'dexie'
import { toast } from './undo'
import { freshRows } from './keptFiles'
import { sightWrite } from './partySight'
import { changeBrought } from './sessions'
import { dayIsBack, dayIsOver } from './playDate'
import { BIN_KEEP_FOR, db, newId, type Asset, type BinItem, type Board, type Campaign, type GmScreen, type Pin, type Recording, type Session, type Sound, type WorldMap } from './db'

/**
 * The recently deleted bin: sessions, campaigns, files, maps, map pins, boards and sounds deleted on this
 * device are kept for a month, so a slip of the finger can be undone. (Pages have their own history.)
 * Deleting still reaches other devices through sync; restoring puts the rows back, and sync sends
 * them out again. Things deleted on another device land here too, so a co-GM's slip can be undone.
 */

type Rows = BinItem['rows']
type Relinks = NonNullable<BinItem['relinks']>

/** The pins or pages a relink touches. */
const linkTable = (l: Relinks[number]) => db[l.table] as unknown as Table<Record<string, unknown>, string>

export const BIN_TABLES = [db.bin, db.worlds, db.campaigns, db.sessions, db.assets, db.boards, db.sounds, db.maps, db.pins, db.entities, db.reputation]

/** The rows with their files made afresh (src/keptFiles.ts): they are about to be saved again somewhere else. */
async function withFreshFiles(rows: Rows): Promise<Rows> {
  if (!rows.some((r) => r.table === 'assets' && r.rows.length)) return rows
  const out: Rows = []
  for (const r of rows) out.push(r.table === 'assets' ? { table: r.table, rows: await freshRows(r.rows as Asset[]) } : r)
  return out
}

/** Moves the rows to the bin as one item, and returns its id (for an Undo note's restoreFromBin). */
async function moveToBin(worldId: string, kind: BinItem['kind'], label: string, rows: Rows, relinks: Relinks = []) {
  const id = newId()
  rows = await withFreshFiles(rows)
  await db.transaction('rw', BIN_TABLES, async () => {
    const links = relinks.filter((l) => l.ids.length)
    await db.bin.add({ id, worldId, at: Date.now(), kind, label, rows: rows.filter((r) => r.rows.length), ...(links.length ? { relinks: links } : {}) })
    for (const l of links) await linkTable(l).where(':id').anyOf(l.ids).modify({ [l.field]: undefined })
    for (const r of rows) await (db[r.table] as unknown as Table<unknown, string>).bulkDelete((r.rows as { id: string }[]).map((x) => x.id))
  })
  // A session gone takes the note of what it brought from the last one (its card on Prepare) with it.
  const sessions = rows.filter((r) => r.table === 'sessions').flatMap((r) => (r.rows as { id: string }[]).map((x) => x.id))
  if (sessions.length) await changeBrought(worldId, '', () => undefined, sessions)
  return id
}

const present = <T>(xs: (T | undefined)[]) => xs.filter((x): x is T => !!x)

export async function binSession(id: string) {
  const s = await db.sessions.get(id)
  if (!s) return
  const recordings = present(await db.assets.bulkGet(s.recordings.map((r) => r.assetId)))
  const bin = await moveToBin(s.worldId, 'session', `#${s.number} ${s.title}`.trim(), [
    { table: 'sessions', rows: [s] },
    { table: 'assets', rows: recordings },
  ])
  // Players don't go on reading the day of a game that isn't there.
  await dayIsOver(s)
  return bin
}

export async function binCampaign(id: string) {
  const c = await db.campaigns.get(id)
  if (!c) return
  const sessions = await db.sessions.where({ campaignId: id }).toArray()
  const recordings = present(await db.assets.bulkGet(sessions.flatMap((s) => s.recordings.map((r) => r.assetId))))
  // Its characters would otherwise belong to a campaign that's gone, and drop out of every party.
  const pcs = await db.entities.where({ worldId: c.worldId }).filter((e) => e.campaignId === id).primaryKeys()
  return moveToBin(
    c.worldId,
    'campaign',
    c.name,
    [
      { table: 'campaigns', rows: [c] },
      { table: 'sessions', rows: sessions },
      { table: 'assets', rows: recordings },
    ],
    [{ table: 'entities', field: 'campaignId', value: id, ids: pcs }],
  )
}

export async function binFile(id: string) {
  const a = await db.assets.get(id)
  if (a) return moveToBin(a.worldId, 'file', a.name, [{ table: 'assets', rows: [a] }])
}

export async function binBoard(id: string) {
  const b = await db.boards.get(id)
  if (b) return moveToBin(b.worldId, 'board', b.name, [{ table: 'boards', rows: [b] }])
}

/** Removes a soundboard button, and its file when no other button uses it. */
export async function binSound(id: string) {
  const s = await db.sounds.get(id)
  if (!s) return
  const shared = s.assetId ? await db.sounds.where({ worldId: s.worldId }).filter((x) => x.id !== id && x.assetId === s.assetId).count() : 1
  const file = !shared && s.assetId ? await db.assets.get(s.assetId) : undefined
  return moveToBin(s.worldId, 'sound', s.name, [
    { table: 'sounds', rows: [s] },
    { table: 'assets', rows: present([file]) },
  ])
}

/** Deletes a map with its pins, its picture (unless something else uses it) and the players' copies (fogged, or without the secrets). */
export async function binMap(id: string) {
  const m = await db.maps.get(id)
  if (!m) return
  const pins = await db.pins.where({ mapId: id }).toArray()
  const usedElsewhere =
    (await db.maps.where({ worldId: m.worldId }).filter((x) => x.id !== id && (x.imageId === m.imageId || underlayOf(x) === m.imageId)).count()) +
    (await db.entities.where({ worldId: m.worldId }).filter((e) => e.imageId === m.imageId).count())
  // the uploaded picture a map is drawn on goes with it too, unless something else uses it
  const under = underlayOf(m)
  const underElsewhere =
    !!under &&
    (await db.maps.where({ worldId: m.worldId }).filter((x) => x.id !== id && (x.imageId === under || underlayOf(x) === under)).count()) +
      (await db.entities.where({ worldId: m.worldId }).filter((e) => e.imageId === under).count()) >
      0
  // so do the pictures the GM laid over it (the list of them stays in the GM's own things, for a restore)
  const over = picturesOver(await db.worlds.get(m.worldId), id).map((l) => l.imageId)
  // (asked for only here: src/assetUses.ts brings whole screens with it, and this file is in the first page's)
  const uses = over.length ? await (await import('./assetUses')).assetUses(m.worldId) : undefined
  const layers = over.filter((x) => (uses?.get(x)?.length ?? 0) < 2)
  const files = present(await db.assets.bulkGet([usedElsewhere ? undefined : m.imageId, m.fog?.imageId, m.playerImageId, underElsewhere ? undefined : under, ...layers, ...liftFileIds(id)].filter((x): x is string => !!x)))
  // Pins on other maps that led into this one stop leading anywhere; restoring it puts them back.
  const ways = await db.pins.where({ worldId: m.worldId }).filter((p) => p.childMapId === id && p.mapId !== id).primaryKeys()
  return moveToBin(
    m.worldId,
    'map',
    m.name,
    [
      { table: 'maps', rows: [m] },
      { table: 'pins', rows: pins },
      { table: 'assets', rows: files },
    ],
    [{ table: 'pins', field: 'childMapId', value: id, ids: ways }],
  )
}

/** What a pin is called: its label, or the page it opens. */
export async function pinName(p: Pin) {
  return p.label.trim() || (p.entityId ? (await db.entities.get(p.entityId))?.name : undefined) || 'Unnamed pin'
}

/**
 * Deletes one pin (or region) from its map. Restoring puts it back on the same spot of the same
 * map, linked as it was. Returns the bin item's id and what to call the pin.
 */
export async function binPin(id: string) {
  const p = await db.pins.get(id)
  if (!p) return
  const name = await pinName(p)
  const map = await db.maps.get(p.mapId)
  // A foe out of sight by Party's view's rule (hidden, and on the map's list) goes in the bin as shown and
  // off the list, so brought back it is under the rule again (restoreFromBin), never hidden for good as
  // if by the GM's hand. One the GM hid by hand goes as it is. A character's token goes without what it
  // had seen of its own in Each their own (src/ownView.ts), and a token without the light it carried
  // (MapLight.carried): brought back, it starts from nothing.
  const listed = p.visibility === 'gm' && !!map?.fog?.unseen?.includes(p.id)
  const sawOwn = !!map?.fog?.own?.eyes && Object.hasOwn(map.fog.own.eyes, p.id)
  const held = (x: unknown) => !!x && typeof x === 'object' && Object.hasOwn(x, p.id)
  const carried = held(map?.fog?.light?.carried) || held(map?.fog?.light?.carriedLook)
  let bin = ''
  await db.transaction('rw', BIN_TABLES, async () => {
    bin = await moveToBin(p.worldId, 'pin', `“${name}” on the map “${map?.name ?? 'a map'}”`, [{ table: 'pins', rows: [listed ? { ...p, visibility: 'players' } : p] }])
    if (listed || sawOwn || carried)
      await db.maps
        .where('id')
        .equals(p.mapId)
        .modify((m) => {
          if (m.fog?.unseen?.includes(p.id)) {
            const list = m.fog.unseen.filter((x) => x !== p.id)
            if (list.length) m.fog.unseen = list
            else delete m.fog.unseen
          }
          if (m.fog?.own?.eyes && Object.hasOwn(m.fog.own.eyes, p.id)) {
            const { [p.id]: _gone, ...eyes } = m.fog.own.eyes
            if (Object.keys(eyes).length) m.fog.own = { ...m.fog.own, eyes }
            else delete m.fog.own
          }
          const light = m.fog?.light
          if (light?.carried && typeof light.carried === 'object' && Object.hasOwn(light.carried, p.id)) {
            const { [p.id]: _gone, ...left } = light.carried
            if (Object.keys(left).length) light.carried = left
            else delete light.carried
          }
          if (light?.carriedLook && held(light.carriedLook)) {
            const { [p.id]: _gone, ...left } = light.carriedLook
            if (Object.keys(left).length) light.carriedLook = left
            else delete light.carriedLook
          }
        })
  })
  return { bin, name }
}

type Removed = { table: BinItem['rows'][number]['table']; row: Record<string, unknown> }

/**
 * Keeps what a sync just removed because it was deleted on another device, as one bin item per
 * sync. Pins only count with their map; anything else (a session, a file) is kept on its own too.
 */
export async function binRemovedElsewhere(worldId: string, removed: Removed[]) {
  const maps = removed.filter((r) => r.table === 'maps').map((r) => r.row as unknown as WorldMap)
  const mapIds = new Set(maps.map((m) => m.id))
  const mapPictures = new Set(maps.flatMap((m) => [m.imageId, m.playerImageId, m.fog?.imageId, underlayOf(m)]))
  // The players' copies of a map's picture are remade by the map, so on their own they aren't worth keeping.
  const remade = (a: Asset) => !mapPictures.has(a.id) && (a.tags.includes('fog') || (a.tags.includes('drawn') && a.tags.includes('players')))
  const kept = removed.filter((r) => (r.table === 'pins' ? mapIds.has(r.row.mapId as string) : r.table !== 'assets' || !remade(r.row as unknown as Asset)))
  if (!kept.some((r) => r.table !== 'pins')) return
  const name = (r: Removed) => {
    if (r.table === 'sessions') return `#${(r.row as unknown as Session).number} ${(r.row as unknown as Session).title}`.trim()
    return (r.row as unknown as Campaign | WorldMap | Board | Sound | Asset).name
  }
  const names = kept.filter((r) => r.table !== 'pins').map(name)
  const rows: Rows = []
  for (const r of kept) {
    const group = rows.find((x) => x.table === r.table)
    if (group) group.rows.push(r.row)
    else rows.push({ table: r.table, rows: [r.row] })
  }
  const label = `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`
  await db.bin.add({ id: newId(), worldId, at: Date.now(), kind: 'elsewhere', label, rows })
}

/**
 * Puts a bin item back. A pin whose map is gone can't go back on its own, and nothing changes: it
 * says "no map" when the map is in the bin too (restore the map first), or "map gone" when the map
 * was deleted for good.
 */
export async function restoreFromBin(id: string): Promise<'no map' | 'map gone' | void> {
  const item = await db.bin.get(id)
  if (!item) return
  if (item.kind === 'pin') {
    const mapIds = item.rows.flatMap((r) => (r.table === 'pins' ? (r.rows as Pin[]).map((p) => p.mapId) : []))
    const maps = await db.maps.bulkGet(mapIds)
    const missing = mapIds.filter((_, i) => !maps[i])
    if (missing.length) {
      const binned = new Set((await db.bin.where({ worldId: item.worldId }).toArray()).flatMap((b) => b.rows.flatMap((r) => (r.table === 'maps' ? (r.rows as WorldMap[]).map((m) => m.id) : []))))
      return missing.every((m) => binned.has(m)) ? 'no map' : 'map gone'
    }
    // A pin goes back onto its map as a write that puts it there: on a Party's view map a foe no
    // character sees goes out of sight in the same write (src/partySight.ts).
    const [mapId] = new Set(mapIds)
    if (mapId) return sightWrite(mapId, () => putBack(item), BIN_TABLES)
  }
  await putBack(item)
  if (item.kind === 'session') for (const r of item.rows) if (r.table === 'sessions') for (const s of r.rows as Session[]) await dayIsBack(s)
}

/** Puts a bin item's rows (and links) back, in one write. */
async function putBack(item: BinItem) {
  const id = item.id
  const rows = item.fields ? item.rows : await withFreshFiles(item.rows)
  await db.transaction('rw', BIN_TABLES, async () => {
    // Another device's version kept after a clash: only the parts that clashed go back, on top of the row as it is now.
    if (item.fields)
      for (const r of item.rows)
        for (const row of r.rows as Record<string, unknown>[]) {
          const table = db[r.table] as unknown as Table<Record<string, unknown>, string>
          const now = await table.get(row.id as string)
          if (!now) continue
          const back = Object.fromEntries(item.fields.map((k) => [k, row[k]]))
          if (r.table === 'worlds' && back.gmScreen) back.gmScreen = layersNoWider(now.gmScreen as GmScreen | undefined, back.gmScreen as GmScreen)
          if (r.table === 'sessions' && Array.isArray(back.recordings)) back.recordings = recordingsBack(now.recordings as Recording[], back.recordings as Recording[], item.transcript)
          await table.put({ ...now, ...back, updatedAt: Date.now() })
        }
    else for (const r of rows) await (db[r.table] as unknown as { bulkPut: (rows: unknown[]) => Promise<unknown> }).bulkPut(r.rows)
    // Only links still missing go back: a pin that has since been pointed somewhere else stays as it is.
    for (const l of item.relinks ?? [])
      await linkTable(l)
        .where(':id')
        .anyOf(l.ids)
        .filter((x) => !x[l.field])
        .modify({ [l.field]: l.value })
    await db.bin.delete(id)
  })
}

/** The GM's own things put back from another device's version: a picture over a map that is GM only now stays so (showing one goes through its review, src/pictureLayersPanel.tsx). */
function layersNoWider(now: GmScreen | undefined, back: GmScreen): GmScreen {
  if (!back.pictureLayers) return back
  const pictureLayers = Object.fromEntries(
    Object.entries(back.pictureLayers).map(([mapId, list]) => {
      const [shown, lifted] = (['players', 'lift'] as const).map((part) => new Set((now?.pictureLayers?.[mapId] ?? []).flatMap((l) => (l[part] ? [l.id] : []))))
      return [mapId, Array.isArray(list) ? list.map((l) => (l ? { ...l, ...(shown.has(l.id) ? {} : { players: undefined }), ...(lifted.has(l.id) ? {} : { lift: undefined }) } : l)) : list]
    }),
  )
  return { ...back, pictureLayers, ...(now?.pictureTurns ? { pictureTurns: now.pictureTurns } : {}) }
}

/**
 * A session's recordings put back from another device's version. Transcripts travel apart from
 * their session (src/cloud/transcriptRows.ts), so that version may hold none: each recording keeps
 * the transcript it has now unless the version kept holds its own. A transcript's own clash puts
 * back only that one transcript, on the recordings as they are now.
 */
function recordingsBack(now: Recording[] = [], kept: Recording[], only?: string): Recording[] {
  if (only) {
    const t = kept.find((r) => r.assetId === only)?.transcript
    return t ? now.map((r) => (r.assetId === only ? { ...r, transcript: t } : r)) : now
  }
  const have = new Map(now.map((r) => [r.assetId, r.transcript]))
  return kept.map((r) => (r.transcript || !have.get(r.assetId) ? r : { ...r, transcript: have.get(r.assetId) }))
}

/** Removes something from the bin for good. */
export const deleteFromBin = (id: string) => db.bin.delete(id)

/** Empties this world's bin. */
export const emptyBin = (worldId: string) => db.bin.where({ worldId }).delete()

/** How much space the files in bin items take. */
export const binSize = (item: BinItem) =>
  item.rows.filter((r) => r.table === 'assets').reduce((n, r) => n + (r.rows as Asset[]).reduce((m, a) => m + (a.size || 0), 0), 0)

/** Things in this world's bin, newest first. Anything older than a month is cleared out. */
export function useBin(worldId: string) {
  useEffect(() => {
    db.bin.where('at').below(Date.now() - BIN_KEEP_FOR).delete()
  }, [])
  return useLiveQuery(() => db.bin.where({ worldId }).reverse().sortBy('at'), [worldId]) ?? []
}

/**
 * The note after something goes to the bin, with Undo that puts it back at once: `text` says what
 * went (“Map “Brindlemark” deleted, with its 12 pins.”), and the note adds where to find it later.
 */
export function deletedNote(text: string, binId: string | undefined) {
  if (binId) toast(`${text} It’s in Recently deleted (World settings › Data and backups).`, () => restoreFromBin(binId))
  else toast(text)
}
