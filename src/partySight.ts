/**
 * Party's view on the GM's device (Round 4): the map uncovers itself where the player characters'
 * tokens can see, and a foe nobody sees is really hidden. The sums are src/mapSight.ts; this works out
 * when and writes it, and switches it on and off with Undo. The React side is src/partyView.tsx.
 *
 * Worked out once per change: whichever tab of this device gets there first takes a lock for the map,
 * reads the newest map and pins, and compares what the party's sight depends on with what this device
 * last worked out (kept on the device: `atlas.partySight.<map id>`, the sight's fingerprint and then
 * everything's); another tab, or the same change heard twice, finds it done and does nothing. New
 * cells are looked for only when the sight changed (so a cover made by hand stays until the party
 * sees that spot again); the foes after any change. The write is a read-modify-write of the map as it
 * is then, and nothing is written when nothing new is seen and no foe changes.
 */
import { useEffect } from 'react'
import { db, type GmScreen, type MapFog, type Pin, type WorldMap } from './db'
import { fogChangedHere, lightOn, renderPlayerFog } from './fog'
import { litAt } from './mapLight'
import { darkFeet, eyesFor, pagesOf } from './partyEyes'
import {
  byHandFog,
  eyesOf,
  foesBack,
  foesNow,
  isSeen,
  latticeOf,
  listedFoes,
  nextSeen,
  partyFog,
  partyView,
  sightOf,
  tokenSpots,
  wholeMap,
  withDark,
  type Eye,
} from './mapSight'
import { tokenPatch } from './mapTokens'
import { wallsOf } from './mapWalls'

export { partyView }

type XY = [number, number]

/** Whether a map needs looking after here: in Party's view, or with foes still listed as out of sight (to show again). */
export const watched = (map: Pick<WorldMap, 'fog'> | undefined) => partyView(map) || listedAnywhere(map)
const listedAnywhere = (map: Pick<WorldMap, 'fog'> | undefined) => Array.isArray(map?.fog?.unseen) && map.fog.unseen.length > 0

// ---------- what it depends on ----------

/** A short fingerprint of some text (two hashes, so two different texts all but never share one). */
function hashOf(s: string) {
  let a = 0
  let b = 7
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = (a * 31 + c) | 0
    b = (b * 131 + c) | 0
  }
  return `${a.toString(36)}.${b.toString(36)}`
}

/**
 * What the party's sight on a map depends on, as a fingerprint: the map's size, squares, hexes and
 * drawing, the fog's walls, doors and light, the party marker (it can carry a light), and each eye's
 * spot and sight in the dark.
 */
function sightKey(map: WorldMap, pins: Pin[], feet: Map<string, number>) {
  const f = map.fog
  const party = f?.light?.party ? (pins.find((p) => p.party && p.position && p.visibility === 'players')?.position ?? null) : null
  const eyes = eyesOf(pins).map((p) => [p.id, p.position, feet.get(p.id) ?? 0])
  return hashOf(JSON.stringify([map.width, map.height, map.grid ?? null, map.hexes ?? null, map.drawing ?? null, !!f?.on, f?.uncover ?? null, f?.walls ?? null, f?.portals ?? null, f?.doors ?? null, f?.light ?? null, party, eyes]))
}

/** Everything a working out reads: the sight, the fog's shapes, the foes and the list of those out of sight. */
function allKey(sight: string, map: WorldMap, pins: Pin[]) {
  const foes = pins.filter((p) => p.token && p.token.side !== 'pc' && p.token.side !== 'ally').map((p) => [p.id, p.position ?? null, p.visibility, p.token?.size ?? null])
  return hashOf(JSON.stringify([sight, map.fog?.shapes ?? [], foes, map.fog?.unseen ?? null]))
}

const doneKey = (mapId: string) => `atlas.partySight.${mapId}`
const doneHere = new Map<string, string>()
function readDone(mapId: string) {
  try {
    return localStorage.getItem(doneKey(mapId)) ?? undefined
  } catch {
    return doneHere.get(mapId)
  }
}
function writeDone(mapId: string, key: string) {
  doneHere.set(mapId, key)
  try {
    localStorage.setItem(doneKey(mapId), key)
  } catch {
    // Storage blocked: this tab remembers.
  }
}

// ---------- working it out ----------

/** What the party sees on a map, for the cells and the foes (worked out from the map as it would be with `fog`). */
async function sightFor(map: WorldMap, eyes: Eye[]) {
  const { walls } = await wallsOf(map)
  const light = await lightOn(map, undefined, false)
  const dark = light?.level === 'dark' ? litAt(light.lights, light.walls) : undefined
  const sees = sightOf(eyes, walls, wholeMap(map), dark)
  return { sees, L: latticeOf(map), seen: (spots: XY[]) => spots.some(([x, y]) => sees(x, y)), spots: (p: { position: XY; token?: Pin['token'] }) => tokenSpots(map, p) }
}

/**
 * The fog and the foes once the party has looked (pure): the fog to write (or undefined) and the foes to
 * hide and show. Without `cells` only the foes are looked at (the fog's shapes stay as they are).
 */
function looked(fog: MapFog, pins: Pin[], s: Awaited<ReturnType<typeof sightFor>>, cells = true) {
  const shapes = cells ? nextSeen(fog.shapes, s.L, s.sees) : undefined
  const next: MapFog = shapes ? { ...fog, shapes } : fog
  const foes = foesNow(pins, next, s.seen, s.spots)
  if (foes) {
    if (foes.unseen) next.unseen = foes.unseen
    else delete next.unseen
  }
  return { fog: shapes || foes ? next : undefined, hide: foes?.hide ?? [], show: foes?.show ?? [] }
}

/** Writes foes hidden or shown by the rule (inside a transaction on pins). */
async function setFoes(pins: Pin[], ids: string[], visibility: Pin['visibility']) {
  for (const id of ids) {
    const p = pins.find((x) => x.id === id)
    if (p) await db.pins.update(id, tokenPatch(p, { visibility }))
  }
}

/** The pins as they are once foes are hidden or shown (for the fingerprint of what was written). */
const pinsAfter = (pins: Pin[], hide: string[], show: string[]) => pins.map((p) => (hide.includes(p.id) ? { ...p, visibility: 'gm' as const } : show.includes(p.id) ? { ...p, visibility: 'players' as const } : p))

/** One at a time per map, across this device's tabs. */
function locked<T>(mapId: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(`atlas-sight:${mapId}`, fn) as Promise<T>
  return fn()
}

/** A map not in Party's view with foes still listed: they are shown again and the list goes. */
async function letListedGo(mapId: string) {
  await db.transaction('rw', db.maps, db.pins, async () => {
    const map = await db.maps.get(mapId)
    if (!map?.fog || partyView(map) || !listedAnywhere(map)) return
    const pins = await db.pins.where({ mapId }).toArray()
    fogChangedHere(mapId)
    await setFoes(pins, foesBack(pins, map.fog), 'players')
    await db.maps
      .where('id')
      .equals(mapId)
      .modify((m) => {
        if (m.fog) m.fog = byHandFog(m.fog)
      })
  })
}

/** Works out a map once: 'again' when what the sight depends on changed while it was being worked out. */
async function once(mapId: string): Promise<'done' | 'again'> {
  const map = await db.maps.get(mapId)
  if (!map?.fog || !watched(map)) return 'done'
  if (!partyView(map)) {
    await letListedGo(mapId)
    return 'done'
  }
  const pins = await db.pins.where({ mapId }).toArray()
  const world = await db.worlds.get(map.worldId)
  const mine = world?.gmScreen?.tokenDark
  const pages = await pagesOf(pins)
  const feet = darkFeet(pins, mine, pages)
  const sight = sightKey(map, pins, feet)
  const last = readDone(mapId)
  if (last === `${sight} ${allKey(sight, map, pins)}`) return 'done'
  // Cells are added only when what the party sees may have changed: a cover the GM made by hand over
  // what they still see stays covered until they see it again (a token moves, a door, the light...).
  // Any other change (the fog by hand, a foe moved, shown or hidden) is only looked at for the foes.
  const cells = last?.split(' ')[0] !== sight
  const s = await sightFor(map, eyesFor(map, pins, mine, pages))
  let done: string | undefined
  const out = await db.transaction('rw', db.maps, db.pins, async () => {
    const m = await db.maps.get(mapId)
    if (!m?.fog || !partyView(m)) return 'done' as const
    const now = await db.pins.where({ mapId }).toArray()
    // (the pages and the GM's numbers as read above: a change to them is heard and worked out next)
    if (sightKey(m, now, darkFeet(now, mine, pages)) !== sight) return 'again' as const
    const r = looked(m.fog, now, s, cells)
    if (r.fog) {
      // This device keeps the map live now (see fogChangedHere), as for any fog change made here.
      fogChangedHere(mapId)
      const fog = r.fog
      await db.maps
        .where('id')
        .equals(mapId)
        .modify((x) => {
          x.fog = fog
        })
      await setFoes(now, r.hide, 'gm')
      await setFoes(now, r.show, 'players')
    }
    done = `${sight} ${allKey(sight, r.fog ? { ...m, fog: r.fog } : m, pinsAfter(now, r.hide, r.show))}`
    return 'done' as const
  })
  if (done) writeDone(mapId, done)
  // On a dark map, what the party sees in the dark is part of the players' picture: it follows the
  // tokens even when they see nothing new (made again only if it changed).
  if (out === 'done' && light(map) === 'dark' && [...feet.values()].some((f) => f > 0)) void renderPlayerFog(mapId).catch(() => {})
  return out
}

/** How dark a map is (none: daylight). */
const light = (map: WorldMap) => (map.fog?.on && (map.fog.light?.level === 'dim' || map.fog.light?.level === 'dark') ? map.fog.light.level : undefined)

const running = new Map<string, Promise<void>>()
const wanted = new Set<string>()

/**
 * Works out what the party sees on a map and writes what is new (the seen cells, foes hidden or shown),
 * if this device hasn't already for the map as it is. Called again while it runs, it runs once more after.
 */
export function workOutSight(mapId: string): Promise<void> {
  const now = running.get(mapId)
  if (now) {
    wanted.add(mapId)
    return now
  }
  const run = (async () => {
    try {
      do {
        wanted.delete(mapId)
        await locked(mapId, async () => {
          for (let tries = 0; tries < 3; tries++) if ((await once(mapId)) === 'done') return
        })
      } while (wanted.has(mapId))
    } catch (e) {
      console.warn('Could not work out what the party sees', e)
    } finally {
      running.delete(mapId)
    }
  })()
  running.set(mapId, run)
  return run
}

// ---------- the choice ----------

/**
 * Switches a map to Party's view (`party`) or back to By hand. Party's view: a map whose fog isn't in use
 * gets it, everything covered but what the party sees now; one in use keeps what is uncovered and adds
 * what they see, in the same write. By hand: everything uncovered stays, and every foe the rule put
 * out of sight is shown again. Returns Undo, which puts the fog back exactly as it was (and the foes).
 */
export async function setUncover(mapId: string, party: boolean): Promise<(() => Promise<void>) | undefined> {
  const map = await db.maps.get(mapId)
  if (!map || partyView(map) === party) return undefined
  fogChangedHere(mapId)
  if (!party) {
    let before: MapFog | undefined
    let shown: string[] = []
    await db.transaction('rw', db.maps, db.pins, async () => {
      const m = await db.maps.get(mapId)
      if (!m?.fog) return
      const pins = await db.pins.where({ mapId }).toArray()
      before = m.fog
      shown = foesBack(pins, m.fog)
      await setFoes(pins, shown, 'players')
      await db.maps
        .where('id')
        .equals(mapId)
        .modify((x) => {
          if (x.fog) x.fog = byHandFog(x.fog)
        })
    })
    if (!before) return undefined
    const was = before
    return async () => {
      fogChangedHere(mapId)
      await db.transaction('rw', db.maps, db.pins, async () => {
        const m = await db.maps.get(mapId)
        if (!m?.fog?.on) return
        const pins = await db.pins.where({ mapId }).toArray()
        // the foes shown by the switch and not touched since go out of sight again
        const back = shown.filter((id) => pins.find((p) => p.id === id)?.visibility === 'players')
        await setFoes(pins, back, 'gm')
        await db.maps
          .where('id')
          .equals(mapId)
          .modify((x) => {
            if (!x.fog) return
            x.fog.uncover = was.uncover
            const list = [...new Set([...(x.fog.unseen ?? []), ...back])]
            if (list.length) x.fog.unseen = list
          })
      })
      void workOutSight(mapId)
    }
  }
  // Party's view: what the party sees is worked out on the map as it will be, then written with the switch.
  let written: { before: MapFog | undefined; hadPicture: boolean } | undefined
  for (let tries = 0; tries < 3 && !written; tries++) {
    const m0 = await db.maps.get(mapId)
    if (!m0 || partyView(m0)) return undefined
    const pins0 = await db.pins.where({ mapId }).toArray()
    const mine = (await db.worlds.get(m0.worldId))?.gmScreen?.tokenDark
    const pages = await pagesOf(pins0)
    const at = { ...m0, fog: partyFog(m0.fog) }
    const sight = sightKey(at, pins0, darkFeet(pins0, mine, pages))
    const s = await sightFor(at, eyesFor(at, pins0, mine, pages))
    let gone = false
    await db.transaction('rw', db.maps, db.pins, async () => {
      const m = await db.maps.get(mapId)
      if (!m || partyView(m)) return void (gone = true)
      const pins = await db.pins.where({ mapId }).toArray()
      // (moved or changed meanwhile: worked out again)
      if (sightKey({ ...m, fog: partyFog(m.fog) }, pins, darkFeet(pins, mine, pages)) !== sight) return
      written = { before: m.fog, hadPicture: !!m.fog?.imageId }
      const start = partyFog(m.fog)
      const r = looked(start, pins, s)
      const fog = r.fog ?? start
      await db.maps
        .where('id')
        .equals(mapId)
        .modify((x) => {
          x.fog = fog
        })
      await setFoes(pins, r.hide, 'gm')
      await setFoes(pins, r.show, 'players')
    })
    if (gone) return undefined
  }
  if (!written) return undefined
  const { before: was, hadPicture } = written
  return async () => {
    fogChangedHere(mapId)
    let made: string | undefined
    await db.transaction('rw', db.maps, db.pins, async () => {
      const m = await db.maps.get(mapId)
      if (!m) return
      const pins = await db.pins.where({ mapId }).toArray()
      // every foe the rule put out of sight since is shown again
      await setFoes(pins, foesBack(pins, m.fog), 'players')
      // a players' picture made only for Party's view goes with it (as Remove fog does)
      made = !hadPicture && m.fog?.imageId && m.fog.imageId !== was?.imageId ? m.fog.imageId : undefined
      await db.maps
        .where('id')
        .equals(mapId)
        .modify((x) => {
          if (!was) {
            delete x.fog
            return
          }
          // exactly as it was; its picture is made again from it (the copy kept was drawn over since)
          const { renderedFrom: _, ...fog } = was
          x.fog = fog
        })
    })
    if (made) await db.assets.delete(made)
  }
}

/**
 * The fog switched off with its box in the fog tools: back to By hand too, and every foe the rule put
 * out of sight shown again, in the same write.
 */
export async function fogOff(mapId: string) {
  fogChangedHere(mapId)
  await db.transaction('rw', db.maps, db.pins, async () => {
    const m = await db.maps.get(mapId)
    if (!m) return
    const pins = await db.pins.where({ mapId }).toArray()
    await setFoes(pins, foesBack(pins, m.fog), 'players')
    await db.maps
      .where('id')
      .equals(mapId)
      .modify((x) => {
        x.fog = { ...byHandFog({ shapes: [], ...x.fog, on: false }) }
      })
  })
}

/** Before a map's fog is removed (Remove fog): every foe the rule put out of sight is shown again. */
export async function showListedFoes(map: Pick<WorldMap, 'id' | 'fog'>) {
  if (!listedAnywhere(map)) return
  await db.transaction('rw', db.pins, async () => {
    const pins = await db.pins.where({ mapId: map.id }).toArray()
    await setFoes(pins, listedFoes(pins, map.fog?.unseen), 'players')
  })
}

// ---------- a foe's Hidden switch, and sees in the dark ----------

/** Whether a token is out of sight by Party's view's rule (hidden and listed), not hidden by the GM. */
export const outOfSight = (map: Pick<WorldMap, 'fog'> | undefined, pin: Pick<Pin, 'id' | 'visibility'>) => pin.visibility === 'gm' && !!map?.fog?.unseen?.includes(pin.id)

/**
 * The GM ticks or unticks Hidden on a foe in Party's view. Ticked: hidden by the GM's own choice (off the
 * list of foes out of sight). Unticked: shown, and the rule decides again at once (out of sight again if
 * no character sees it). Returns what it was, to put back.
 */
export async function setFoeHidden(mapId: string, pinId: string, hidden: boolean) {
  let was: { visibility: Pin['visibility']; listed: boolean } | undefined
  await db.transaction('rw', db.maps, db.pins, async () => {
    const [m, p] = await Promise.all([db.maps.get(mapId), db.pins.get(pinId)])
    if (!p) return
    const listed = !!m?.fog?.unseen?.includes(pinId)
    was = { visibility: p.visibility, listed }
    await db.pins.update(pinId, tokenPatch(p, { visibility: hidden ? 'gm' : 'players' }))
    if (listed)
      await db.maps
        .where('id')
        .equals(mapId)
        .modify((x) => {
          if (!x.fog?.unseen) return
          const list = x.fog.unseen.filter((id) => id !== pinId)
          if (list.length) x.fog.unseen = list
          else delete x.fog.unseen
        })
  })
  void workOutSight(mapId)
  const before = was
  return async () => {
    if (!before) return
    await db.transaction('rw', db.maps, db.pins, async () => {
      const p = await db.pins.get(pinId)
      if (!p) return
      await db.pins.update(pinId, tokenPatch(p, { visibility: before.visibility }))
      await db.maps
        .where('id')
        .equals(mapId)
        .modify((x) => {
          if (!x.fog) return
          const list = (x.fog.unseen ?? []).filter((id) => id !== pinId)
          if (before.listed) list.push(pinId)
          if (list.length) x.fog.unseen = list
          else delete x.fog.unseen
        })
    })
    void workOutSight(mapId)
  }
}

/**
 * Sets how far a token sees in the dark (feet; none: undefined or 0). Kept in gmScreen.tokenDark only
 * where it differs from its page's Darkvision, never on the pin; an entry for a pin that is gone is
 * dropped on the way (withDark).
 */
export async function setTokenDark(worldId: string, pinId: string, feet: number | undefined) {
  await db.transaction('rw', db.worlds, db.pins, db.entities, async () => {
    const w = await db.worlds.get(worldId)
    const pin = await db.pins.get(pinId)
    if (!w) return
    const had = w.gmScreen?.tokenDark
    const alive = new Set((await db.pins.bulkGet([...new Set([...Object.keys(had ?? {}), pinId])])).flatMap((p) => (p ? [p.id] : [])))
    const page = pin?.entityId ? await db.entities.get(pin.entityId) : undefined
    const next = withDark(had, pinId, feet, page, (id) => alive.has(id))
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((x) => {
        const screen: GmScreen = { pages: [], rolls: [], ...x.gmScreen }
        if (next) screen.tokenDark = next
        else delete screen.tokenDark
        x.gmScreen = screen
        x.updatedAt = Date.now()
      })
  })
}

// ---------- maps open in this tab ----------

const openHere = new Map<string, number>()
const openListeners = new Set<() => void>()

/** Notes that a map is open on this tab's screen (MapView), for as long as `close` isn't called. */
export function mapOpened(mapId: string) {
  openHere.set(mapId, (openHere.get(mapId) ?? 0) + 1)
  openListeners.forEach((l) => l())
  return () => {
    const n = (openHere.get(mapId) ?? 1) - 1
    if (n > 0) openHere.set(mapId, n)
    else openHere.delete(mapId)
    openListeners.forEach((l) => l())
  }
}

/** Notes that this map is open on this tab's screen (MapView), so what the party sees on it is worked out here. */
export function useMapOpenHere(mapId: string | undefined) {
  useEffect(() => (mapId ? mapOpened(mapId) : undefined), [mapId])
}

export const isOpenHere = (mapId: string) => (openHere.get(mapId) ?? 0) > 0
export function onOpenChange(fn: () => void) {
  openListeners.add(fn)
  return () => void openListeners.delete(fn)
}

/** Whether a fog shape is one of Party's view's seen cells (the fog tools' Undo leaves them be). */
export { isSeen }
