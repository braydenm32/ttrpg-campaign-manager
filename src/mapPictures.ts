import { db, newId, type MapAge, type Pin, type WorldCalendar, type WorldMap } from './db'
import { changeScreen } from './changeScreen'
import { freshBlob } from './keptFiles'
import { underlayOf } from './mapDrawing'
import { agesOf, cleanWhen, dayAfter } from './mapTime'
import { picturesOver } from './pictureLayerList'
import { isLiftPin, liftFileIds } from './liftPins'

/**
 * A map's earlier pictures, as players get them.
 *
 * The GM's own list is gmScreen.mapAges, which never leaves the GM's devices. An earlier picture the GM
 * shows to players travels as a PIN of that map with no place on it (`Pin.picture`), made when it is first shown.
 * Hidden again, or taken off the map, the pin is made GM only and stays: never deleted, because in sync a
 * change made on another device wins over a deletion, and the picture would come back for players by itself
 * (`visibility` merges on its own, and stays hidden). That puts it behind every lock a pin is behind already, on the server as it is
 * today and on this device: it goes only with a map players can see; under fog a pin with no place counts as
 * covered, so no earlier picture gets round the fog; and `since`, the day after the picture's last, holds it
 * back until that day has come in the world (player_pin, playersPin). The file itself goes because the pin's
 * note shows it (`![](asset:…)`, as a picture in any pin's note does), so the file keeps its own “GM only”
 * and stops going the moment the pin is GM only. Nothing else is on the pin: no name, no words, no layer.
 *
 * Every list of a map's pins leaves these out (`!p.picture`). A picture with a layer lifted off travels the same
 * way and isn't one of these (`Pin.lift`, src/liftPins.ts): nothing here reads or changes its pin.
 */

type Cal = WorldCalendar | undefined

const NOTE = /^!\[\]\(asset:([0-9a-fA-F-]{36})\)$/

/** The pin that carries a shown earlier picture: its id is the picture's own in the GM's list. `visibility` 'gm': one shown once and hidden since. */
export function picturePin(map: Pick<WorldMap, 'id' | 'worldId'>, age: MapAge, c: Cal, visibility: Pin['visibility'] = 'players'): Pin {
  const until = cleanWhen(age.until)!
  return { id: age.id, worldId: map.worldId, mapId: map.id, label: '', kind: 'point', color: '#000000', visibility, note: `![](asset:${age.imageId})`, picture: true, since: dayAfter(c, until), until }
}

/** The earlier pictures these pins carry (as this reader has them: a player's pins have been through `playersPin`). */
export const picturesOn = (pins: readonly Pin[]): MapAge[] =>
  pins.flatMap((p) => {
    const imageId = p.picture && !isLiftPin(p) ? NOTE.exec((p.note ?? '').trim())?.[1] : undefined
    const until = cleanWhen(p.until)
    return imageId && until && p.visibility === 'players' ? [{ id: p.id, until, imageId }] : []
  })

/** The GM's list of a map's earlier pictures, with any players still have that it has lost (two devices, a backup), so each can always be hidden again. */
export function ownPictures(list: unknown, pins: readonly Pin[], c: Cal): MapAge[] {
  const mine = agesOf(list, c).map((a) => a.age)
  return agesOf([...mine, ...picturesOn(pins).filter((a) => !mine.some((m) => m.id === a.id))], c).map((a) => a.age)
}

/**
 * Pictures that never go to players whatever shows them, as player_view decides it ("fogged"): the clean
 * picture of a map with fog, the GM's copy of one with secrets, and the upload a map is drawn on.
 */
export function neverForPlayers(maps: readonly WorldMap[]): Set<string> {
  const out = new Set<string>()
  for (const m of maps) {
    if (m.fog?.on || m.playerImageId) out.add(m.imageId)
    if (m.fog?.on && m.playerImageId) out.add(m.playerImageId)
    const under = underlayOf(m)
    if (under && under !== m.imageId) out.add(under)
  }
  return out
}

/**
 * Files the app paints or changes in place: every map's own picture and its players' copies, the upload a map
 * is drawn on, and the pictures laid over a map. As an earlier picture one would go on changing after the GM
 * looked it over (a GM-only map's next drawing went to players), so `ownFile` keeps a copy instead.
 */
async function inUse(worldId: string): Promise<{ changes: Set<string>; never: Set<string> }> {
  const [world, maps] = await Promise.all([db.worlds.get(worldId), db.maps.where({ worldId }).toArray()])
  const changes = new Set(maps.flatMap((m) => [m.imageId, m.playerImageId, m.fog?.imageId, underlayOf(m), ...liftFileIds(m.id), ...picturesOver(world, m.id).map((l) => l.imageId)]).filter((x): x is string => !!x))
  return { changes, never: neverForPlayers(maps) }
}

export type OwnFile = Pick<MapAge, 'imageId' | 'from'> | 'never' | 'missing'

/**
 * The file an earlier picture keeps: the one picked, or, when that belongs to a map, a copy of it as it is
 * now (`from` remembers which it was). 'never': a picture players may never be sent, which a copy under
 * another id must not get round. 'missing': it isn't on this device, so it can't be copied.
 */
export async function ownFile(map: Pick<WorldMap, 'worldId' | 'name'>, picked: Pick<MapAge, 'imageId' | 'from'>): Promise<OwnFile> {
  const { imageId } = picked
  const { changes, never } = await inUse(map.worldId)
  if (never.has(imageId) || (picked.from && never.has(picked.from))) return 'never'
  if (!changes.has(imageId)) return picked
  const file = await db.assets.get(imageId)
  if (!file?.blob?.size) return 'missing'
  // (made afresh from its bytes, as every picture read from the device is before it is saved: src/keptFiles.ts)
  const blob = await freshBlob(file.blob)
  const id = newId()
  await db.assets.add({ id, worldId: map.worldId, name: `${map.name} (earlier): ${file.name}`, mime: file.mime, size: blob.size, blob, tags: ['map'], visibility: 'gm', createdAt: Date.now() })
  return { imageId: id, from: imageId }
}

/** Changes the GM's list for a map, and in the same write what players have of it: a picture off the list is theirs no more, one with another date goes with that date. One hidden stays hidden. */
export const changeAges = (world: { id: string; calendar?: WorldCalendar }, map: Pick<WorldMap, 'id' | 'worldId'>, change: (list: MapAge[]) => MapAge[]) =>
  db.transaction('rw', db.worlds, db.pins, async () => {
    const pins = await db.pins.where({ mapId: map.id }).filter((p) => !!p.picture && !isLiftPin(p)).toArray()
    let next: MapAge[] = []
    await changeScreen(world.id, (g) => {
      // (one players have that the list has lost is taken back into it)
      next = change(ownPictures(g.mapAges?.[map.id], pins, world.calendar))
      const all = { ...g.mapAges }
      if (next.length) all[map.id] = next
      else delete all[map.id]
      g.mapAges = all
    })
    for (const p of pins) {
      const age = next.find((a) => a.id === p.id)
      if (age) await db.pins.put(picturePin(map, age, world.calendar, p.visibility === 'players' ? 'players' : 'gm'))
      else await hide(p.id)
    }
  })

/** Takes one back from players: its pin is made GM only, and nothing else of it changes. */
const hide = (id: string) => db.pins.where('id').equals(id).filter((p) => p.visibility !== 'gm').modify({ visibility: 'gm' })

/**
 * Shows one earlier picture to players, or takes it back. It is looked for in the list as it is now: one removed
 * meanwhile is not shown, nor one players may never be sent. One added before copies were kept, whose file is
 * still a map's own, gets a file of its own first (`ownFile`). Answers whether it is as asked.
 */
export async function showAge(world: { id: string; calendar?: WorldCalendar }, map: Pick<WorldMap, 'id' | 'worldId' | 'name'>, id: string, on: boolean): Promise<boolean> {
  if (!on) {
    await hide(id)
    return true
  }
  const inList = async () => agesOf((await db.worlds.get(world.id))?.gmScreen?.mapAges?.[map.id], world.calendar).find((a) => a.age.id === id)?.age
  const was = await inList()
  const own = was && (await ownFile(map, was))
  if (!own || typeof own === 'string') return false
  return db.transaction('rw', db.worlds, db.pins, async () => {
    const age = await inList()
    if (!age || age.imageId !== was.imageId) return false
    if (own.imageId !== age.imageId) await changeAges(world, map, (l) => l.map((a) => (a.id === id ? { ...a, ...own } : a)))
    await db.pins.put(picturePin(map, { ...age, ...own }, world.calendar))
    return true
  })
}
