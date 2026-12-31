import { db, type MapAge, type Pin, type WorldCalendar, type WorldMap } from './db'
import { changeScreen } from './changeScreen'
import { underlayOf } from './mapDrawing'
import { agesOf, cleanWhen, dayAfter } from './mapTime'

/**
 * A map's earlier pictures, as players get them.
 *
 * The GM's own list is gmScreen.mapAges, which never leaves the GM's devices. An earlier picture the GM
 * shows to players travels as a PIN of that map with no place on it (`Pin.picture`), made when it is shown
 * and deleted when it isn't. That puts it behind every lock a pin is behind already, on the server as it is
 * today and on this device: it goes only with a map players can see; under fog a pin with no place counts as
 * covered, so no earlier picture gets round the fog; and `since`, the day after the picture's last, holds it
 * back until that day has come in the world (player_pin, playersPin). The file itself goes because the pin's
 * note shows it (`![](asset:…)`, as a picture in any pin's note does), so the file keeps its own “GM only”
 * and stops going the moment the pin does. Nothing else is on the pin: no name, no words, no layer.
 *
 * Every list of a map's pins leaves these out (`!p.picture`).
 */

type Cal = WorldCalendar | undefined

const NOTE = /^!\[\]\(asset:([0-9a-fA-F-]{36})\)$/

/** The pin that carries a shown earlier picture: its id is the picture's own in the GM's list. */
export function picturePin(map: Pick<WorldMap, 'id' | 'worldId'>, age: MapAge, c: Cal): Pin {
  const until = cleanWhen(age.until)!
  return { id: age.id, worldId: map.worldId, mapId: map.id, label: '', kind: 'point', color: '#000000', visibility: 'players', note: `![](asset:${age.imageId})`, picture: true, since: dayAfter(c, until), until }
}

/** The earlier pictures these pins carry (as this reader has them: a player's pins have been through `playersPin`). */
export const picturesOn = (pins: readonly Pin[]): MapAge[] =>
  pins.flatMap((p) => {
    const imageId = p.picture ? NOTE.exec((p.note ?? '').trim())?.[1] : undefined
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

/** Changes the GM's list for a map, and in the same write what players have of it: a picture off the list is theirs no more, one with another date goes with that date. */
export const changeAges = (world: { id: string; calendar?: WorldCalendar }, map: Pick<WorldMap, 'id' | 'worldId'>, change: (list: MapAge[]) => MapAge[]) =>
  db.transaction('rw', db.worlds, db.pins, async () => {
    const pins = await db.pins.where({ mapId: map.id }).filter((p) => !!p.picture).toArray()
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
      if (age) await db.pins.put(picturePin(map, age, world.calendar))
      else await db.pins.delete(p.id)
    }
  })

/** Shows one earlier picture to players, or takes it back. It is looked for in the list as it is now: one removed meanwhile is not shown. */
export const showAge = (world: { id: string; calendar?: WorldCalendar }, map: Pick<WorldMap, 'id' | 'worldId'>, id: string, on: boolean) =>
  db.transaction('rw', db.worlds, db.pins, async () => {
    if (!on) return void (await db.pins.delete(id))
    const age = agesOf((await db.worlds.get(world.id))?.gmScreen?.mapAges?.[map.id], world.calendar).find((a) => a.age.id === id)?.age
    if (age) await db.pins.put(picturePin(map, age, world.calendar))
  })
