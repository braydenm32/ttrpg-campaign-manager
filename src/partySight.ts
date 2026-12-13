/**
 * Party's view on the GM's device (Round 4): the map uncovers itself where the player characters'
 * tokens can see, and a foe nobody sees is really hidden. The sums are src/mapSight.ts, the sight kept
 * in memory src/sightNow.ts; this works out when and writes it, decides a foe's visibility in the same
 * write that puts it somewhere (sightWrite), and switches it on and off with Undo. The React side is
 * src/partyView.tsx, which device runs it src/partySightHost.tsx.
 *
 * Worked out once per change: whichever tab of this device gets there first takes a lock for the map,
 * reads the newest map and pins, and compares what the party's sight depends on with what this device
 * last worked out (kept on the device: `atlas.partySight.<map id>`, the sight's fingerprint and
 * everything's); another tab, or the same change heard twice, finds it done and does nothing. New cells
 * are looked for only when the sight changed (so a cover made by hand stays until the party sees that
 * spot again); the foes after any change. The write is a
 * read-modify-write of the map as it is then, nothing is written when nothing new is seen and no foe
 * changes, and it never claims the map for this device (sightWroteHere, not fogChangedHere).
 */
import { useEffect } from 'react'
import type { Table } from 'dexie'
import { db, type GmScreen, type MapFog, type Pin, type TokenLoans, type WorldMap } from './db'
import { fogChangedHere, renderPlayerFog, sightWroteHere, shapesKeyOf } from './fog'
import { darkFeet, pagesOf } from './partyEyes'
import { byHandFog, eyeTokens, foesBack, seesOf, foesNow, isFoe, isSeen, listedFoes, nextSeen, ownLeftOver, ownView, partyFog, partyView, uncoveredAt, uncoveringOf, withDark, withoutOwn, type Uncovering } from './mapSight'
import { lentTo, sideOf, tokenPatch } from './mapTokens'
import { carriedOf } from './mapLight'
import { lookOwn } from './ownView'
import { hashOf, sightIfCurrent, sightNow, type Sight } from './sightNow'

export { partyView }

/** Whether a map needs looking after here: in Party's view, with foes still listed as out of sight (to show again), or with some of Each their own left on it (to tidy away). */
export const watched = (map: Pick<WorldMap, 'fog'> | undefined) => partyView(map) || listedAnywhere(map) || ownLeftOver(map)
const listedAnywhere = (map: Pick<WorldMap, 'fog'> | undefined) => Array.isArray(map?.fog?.unseen) && map.fog.unseen.length > 0

// ---------- what was last worked out here ----------

/**
 * Everything a working out reads besides the sight: the fog's shapes, the foes and the list of those out
 * of sight; in Each their own also what each character has seen and which tokens that can be eyes are on
 * the map (shown or not: eyeTokens, characters' and those lent to a player); and the tokens on the map
 * lent to a player (a foe lent is never out of sight), only when there are any. Nothing more for any
 * other map, so its fingerprint is the one the version before made (two tabs of this device on either
 * version don't take each other's for news). `loans`: the GM's gmScreen.tokenLoans.
 */
function allKey(map: WorldMap, pins: Pin[], loans: TokenLoans | undefined) {
  const foes = pins.filter((p) => p.token && p.token.side !== 'pc' && p.token.side !== 'ally').map((p) => [p.id, p.position ?? null, p.visibility, p.token?.size ?? null])
  const own = ownView(map) ? [map.fog?.own ?? null, eyeTokens(pins, loans).map((p) => p.id)] : []
  const lent = pins.filter((p) => p.token && lentTo(loans, p.id).length > 0).map((p) => p.id)
  return hashOf(JSON.stringify([map.fog?.shapes ?? [], foes, map.fog?.unseen ?? null, ...own, ...(lent.length ? [['lent', lent]] : [])]))
}

/** The GM's loans (gmScreen.tokenLoans) of a map's world, as stored now. */
const loansOf = async (map: Pick<WorldMap, 'worldId'>) => (await db.worlds.get(map.worldId))?.gmScreen?.tokenLoans

/** Whether a token is lent to a player (an eye: never out of sight), by the GM's loans. */
const lentBy = (loans: TokenLoans | undefined) => (id: string) => lentTo(loans, id).length > 0

/** What this device last worked out for a map: the sight's key and everything's. */
interface Done {
  s: string
  a: string
}
const doneKey = (mapId: string) => `atlas.partySight.${mapId}`
const doneHere = new Map<string, Done>()
function readDone(mapId: string): Done | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(doneKey(mapId)) ?? 'null')
    return v && typeof v.s === 'string' && typeof v.a === 'string' ? v : undefined
  } catch {
    return doneHere.get(mapId)
  }
}
function writeDone(mapId: string, done: Done) {
  doneHere.set(mapId, done)
  try {
    localStorage.setItem(doneKey(mapId), JSON.stringify(done))
  } catch {
    // Storage blocked: this tab remembers.
  }
}

// ---------- working it out ----------

/**
 * The fog and the foes once the party has looked (pure): the fog to write (or undefined) and the foes to
 * hide and show. Without `cells` only the foes are looked at (the fog's shapes stay as they are). In
 * "Each their own" (`own`, src/ownView.ts) what each character has seen is kept up in the same look and
 * written with it (lookOwn: the party's seen cells come from the same tests; every token on the map that
 * can be an eye keeps its own, an eye now or not); `own` false (the switch itself) leaves it be, so what
 * is uncovered when it is switched on is everyone's. Anything of Each their own left on a map not in it
 * goes in the same write (ownLeftOver). `loans`: the GM's gmScreen.tokenLoans (lent tokens are eyes).
 */
function looked(fog: MapFog, pins: Pin[], s: Sight, loans: TokenLoans | undefined, cells = true, own = false) {
  let shapes: MapFog['shapes'] | undefined
  let next: MapFog = fog
  let ownChanged = false
  if (own && s.each) {
    const r = lookOwn(fog, s.L, s.each, cells, eyeTokens(pins, loans).map((p) => p.id))
    shapes = r.shapes
    if (shapes || r.changed) {
      next = { ...fog, ...(shapes ? { shapes } : {}) }
      if (r.own) next.own = r.own
      else delete next.own
      ownChanged = r.changed
    }
  } else {
    shapes = cells ? nextSeen(fog.shapes, s.L, s.sees) : undefined
    if (shapes) next = { ...fog, shapes }
    if (ownLeftOver({ fog })) {
      next = withoutOwn(next)
      ownChanged = true
    }
  }
  if (next === fog) next = { ...fog }
  const kinds = carriedOf(fog.light)
  const foes = foesNow(pins, next, s.seen, s.spots, (id) => kinds.has(id), lentBy(loans))
  if (foes) {
    if (foes.unseen) next.unseen = foes.unseen
    else delete next.unseen
  }
  return { fog: shapes || foes || ownChanged ? next : undefined, hide: foes?.hide ?? [], show: foes?.show ?? [] }
}

/** Writes foes hidden or shown by the rule (inside a transaction on pins). */
async function setFoes(pins: Pin[], ids: string[], visibility: Pin['visibility']) {
  for (const id of ids) {
    const p = pins.find((x) => x.id === id)
    if (p) await db.pins.update(id, tokenPatch(p, { visibility }))
  }
}

/** Writes a map's fog as given (inside a transaction on maps). */
const putFog = (mapId: string, fog: MapFog) =>
  db.maps
    .where('id')
    .equals(mapId)
    .modify((x) => {
      x.fog = fog
    })

/** The pins as they are once foes are hidden or shown (for the fingerprint of what was written). */
const pinsAfter = (pins: Pin[], hide: string[], show: string[]) => pins.map((p) => (hide.includes(p.id) ? { ...p, visibility: 'gm' as const } : show.includes(p.id) ? { ...p, visibility: 'players' as const } : p))

/** The sight as stored now, if the one kept in memory is still it (read inside a transaction on maps, pins, worlds and entities). */
async function sightThen(map: WorldMap, pins: Pin[]) {
  const world = await db.worlds.get(map.worldId)
  const loans = world?.gmScreen?.tokenLoans
  return sightIfCurrent(map, pins, darkFeet(pins, world?.gmScreen?.tokenDark, await pagesOf(pins, loans), loans), loans)
}

/** One at a time per map, across this device's tabs. */
function locked<T>(mapId: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(`atlas-sight:${mapId}`, fn) as Promise<T>
  return fn()
}

/**
 * A map not in Party's view with foes still listed: they are shown again and the list goes. Anything of
 * Each their own left on it (an app of the version before switched it to By hand, or the fog off, and
 * kept the rest of the fog as it was) goes too.
 */
async function letListedGo(mapId: string) {
  await db.transaction('rw', db.maps, db.pins, async () => {
    const map = await db.maps.get(mapId)
    if (!map?.fog || partyView(map)) return
    if (listedAnywhere(map)) {
      const pins = await db.pins.where({ mapId }).toArray()
      await setFoes(pins, foesBack(pins, map.fog), 'players')
      await putFog(mapId, byHandFog(map.fog))
    } else if (ownLeftOver(map)) await putFog(mapId, withoutOwn(map.fog))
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
  const s = await sightNow(map, pins)
  if (!s) return 'done'
  const last = readDone(mapId)
  if (last?.s === s.key && last.a === allKey(map, pins, await loansOf(map))) return 'done'
  let done: Done | undefined
  let dark = false
  const out = await db.transaction('rw', [db.maps, db.pins, db.worlds, db.entities], async () => {
    const m = await db.maps.get(mapId)
    if (!m?.fog || !partyView(m)) return 'done' as const
    const now = await db.pins.where({ mapId }).toArray()
    const cur = await sightThen(m, now)
    if (!cur) return 'again' as const
    const loans = await loansOf(m)
    // Cells are added only when what the party sees may have changed: a cover the GM made by hand over
    // what they still see stays covered until they see it again (a token moves, a door, the light...).
    // Any other change (the fog by hand, a foe moved, shown or hidden) is only looked at for the foes.
    // (A cover taken away needs no new look: what it covered is still in the seen cells before it, or
    // in a later look that found it seen.)
    const r = looked(m.fog, now, cur, loans, last?.s !== cur.key, ownView(m))
    if (r.fog) {
      // An automatic write: it never claims the map for this device (see sightWroteHere).
      if (shapesKeyOf(r.fog) !== shapesKeyOf(m.fog)) sightWroteHere(mapId, r.fog)
      await putFog(mapId, r.fog)
      await setFoes(now, r.hide, 'gm')
      await setFoes(now, r.show, 'players')
    }
    const after = r.fog ? { ...m, fog: r.fog } : m
    done = { s: cur.key, a: allKey(after, pinsAfter(now, r.hide, r.show), loans) }
    dark = m.fog.light?.level === 'dark'
    return 'done' as const
  })
  if (done) writeDone(mapId, done)
  // On a dark map, what the party sees in the dark is part of the players' picture: it follows the
  // tokens even when they see nothing new (made again only if it changed).
  if (out === 'done' && dark) void renderPlayerFog(mapId).catch(() => {})
  return out
}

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

// ---------- deciding at the write ----------

/** Whether a write put a pin somewhere new, showed it or changed its size. */
const moved = (was: Pin | undefined, p: Pin) =>
  !was || was.visibility !== p.visibility || was.position?.[0] !== p.position?.[0] || was.position?.[1] !== p.position?.[1] || was.token?.size !== p.token?.size

/**
 * A write that may put a shown foe on a spot of a Party's view map, or show one there (the GM's drag, a
 * player's move the referee allowed, a new token, Hidden unticked, a new size, an Undo of one of them):
 * what the party sees is worked out first (kept in memory: at once unless it is missing or stale), and
 * in the same transaction as the write the rule decides every foe on the map as it then stands, so a
 * foe no character sees is never stored, and never sent, as shown where it is hiding. If the sight
 * isn't the one for the map as written (a character moved in the same write, or the walls changed
 * meanwhile), every foe the write moved or showed in uncovered map goes out of sight for now, and is
 * shown again as soon as a character is found to see it (workOutSight). `more`: the other tables the
 * write reads or writes. Any other map: just the write.
 */
export async function sightWrite<T>(mapId: string, write: () => Promise<T>, more: Table[] = []): Promise<T> {
  const map = await db.maps.get(mapId)
  if (!map || !partyView(map)) return write()
  await sightNow(map).catch(() => undefined)
  let out: { v: T } | undefined
  // (foes this write put out of sight for now that carry a light: looked at again below, with it)
  let carriers: string[] = []
  await db.transaction('rw', [...new Set([db.maps, db.pins, db.worlds, db.entities, ...more])], async () => {
    const before = new Map((await db.pins.where({ mapId }).toArray()).map((p) => [p.id, p]))
    out = { v: await write() }
    const m = await db.maps.get(mapId)
    if (!m?.fog || !partyView(m)) return
    const pins = await db.pins.where({ mapId }).toArray()
    const s = await sightThen(m, pins)
    const lent = lentBy(await loansOf(m))
    let hide: string[]
    let show: string[] = []
    let unseen: string[] | undefined
    if (s) {
      const kinds = carriedOf(m.fog.light)
      const r = foesNow(pins, m.fog, s.seen, s.spots, (id) => kinds.has(id), lent)
      if (!r) return
      ;({ hide, show, unseen } = r)
    } else {
      const fog = m.fog
      // (a token lent to a player is one of the eyes: never out of sight)
      hide = pins.filter((p) => isFoe(p) && !lent(p.id) && p.visibility === 'players' && uncoveredAt(fog.shapes, p.position) && moved(before.get(p.id), p)).map((p) => p.id)
      if (!hide.length) return
      unseen = [...new Set([...listedFoes(pins, fog.unseen), ...hide])]
      const kinds = carriedOf(fog.light)
      carriers = hide.filter((id) => kinds.has(id))
    }
    await setFoes(pins, hide, 'gm')
    await setFoes(pins, show, 'players')
    await db.maps
      .where('id')
      .equals(mapId)
      .modify((x) => {
        if (!x.fog) return
        if (unseen?.length) x.fog.unseen = unseen
        else delete x.fog.unseen
      })
  })
  if (carriers.length) await seeCarriersAgain(mapId, carriers).catch(() => undefined)
  return out!.v
}

/**
 * Foes a write put out of sight for now (sightWrite: the sight wasn't the one for the map as written)
 * that carry a light. Hidden, they carry none (a hidden token's light never counts), so the next look
 * could never find one seen by its own light, though it was shown, light and all, when it was written
 * there. So they are looked at once more as they were written: the sight worked out with them shown (and
 * their lights), and in one transaction each one still out of sight where it was put is shown again if
 * a character sees it then. Nothing else is decided here (the next look decides every foe, as always),
 * and if anything changed meanwhile nothing is written.
 */
async function seeCarriersAgain(mapId: string, ids: string[]) {
  const asShown = (pins: Pin[], back: ReadonlySet<string>) => pins.map((p) => (back.has(p.id) ? { ...p, visibility: 'players' as const } : p))
  const m0 = await db.maps.get(mapId)
  if (!m0?.fog || !partyView(m0)) return
  const back0 = new Set(listedFoes(await db.pins.where({ mapId }).toArray(), m0.fog.unseen).filter((id) => ids.includes(id)))
  if (!back0.size) return
  await sightNow(m0, asShown(await db.pins.where({ mapId }).toArray(), back0))
  await db.transaction('rw', [db.maps, db.pins, db.worlds, db.entities], async () => {
    const m = await db.maps.get(mapId)
    if (!m?.fog || !partyView(m)) return
    const now = await db.pins.where({ mapId }).toArray()
    const back = new Set(listedFoes(now, m.fog.unseen).filter((id) => back0.has(id)))
    if (back.size !== back0.size) return
    const shown = asShown(now, back)
    const s = await sightThen(m, shown)
    if (!s) return
    const seen = shown.filter((p) => back.has(p.id) && isFoe(p) && s.seen(s.spots(p))).map((p) => p.id)
    if (!seen.length) return
    await setFoes(now, seen, 'players')
    await db.maps
      .where('id')
      .equals(mapId)
      .modify((x) => {
        if (!x.fog?.unseen) return
        const list = x.fog.unseen.filter((id) => !seen.includes(id))
        if (list.length) x.fog.unseen = list
        else delete x.fog.unseen
      })
  })
}

// ---------- the choice ----------

/** Writes how a map in Party's view is uncovered, Party's view or Each their own, and what each character has seen (none: nothing). */
const putOwn = (mapId: string, to: 'party' | 'own', own: MapFog['own']) =>
  db.maps
    .where('id')
    .equals(mapId)
    .modify((x) => {
      if (!x.fog || !partyView(x)) return
      if (to === 'own') x.fog.each = true
      else delete x.fog.each
      if (own && to === 'own') x.fog.own = own
      else delete x.fog.own
    })

/**
 * Switches how a map is uncovered: Party's view (`party`), Each their own (`own`, src/ownView.ts) or
 * back to By hand (`hand`). From By hand: a map whose fog isn't in use gets it, everything covered but
 * what the party sees now; one in use keeps what is uncovered and adds what they see, in the same
 * write (nothing is anybody's own yet: everything uncovered then is everyone's). Between Party's view
 * and Each their own only the choice changes (what is uncovered stays; leaving Each their own forgets
 * what each character had seen of their own). By hand: everything uncovered stays, and every foe the
 * rule put out of sight is shown again. Returns Undo, which puts back only what the switch changed (a
 * door opened or a light moved since stays as it is now).
 */
export async function setUncover(mapId: string, to: Uncovering): Promise<(() => Promise<void>) | undefined> {
  const map = await db.maps.get(mapId)
  if (!map || uncoveringOf(map) === to) return undefined
  fogChangedHere(mapId)
  if (to !== 'hand' && partyView(map)) {
    let before: MapFog | undefined
    await db.transaction('rw', db.maps, async () => {
      const m = await db.maps.get(mapId)
      if (!m?.fog || !partyView(m)) return
      before = m.fog
      await putOwn(mapId, to, undefined)
    })
    if (!before) return undefined
    const was = before
    return async () => {
      fogChangedHere(mapId)
      await db.transaction('rw', db.maps, () => putOwn(mapId, ownView({ fog: was }) ? 'own' : 'party', was.own))
    }
  }
  if (to === 'hand') {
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
            // (Each their own comes back with what each character had seen; anything of it left over before doesn't)
            if (ownView({ fog: was })) {
              x.fog.each = true
              if (was.own) x.fog.own = was.own
            }
            const list = [...new Set([...(x.fog.unseen ?? []), ...back])]
            if (list.length) x.fog.unseen = list
          })
      })
    }
  }
  // Party's view: what the party sees is worked out on the map as it will be, then written with the switch.
  let written: { before: MapFog | undefined; hadPicture: boolean } | undefined
  for (let tries = 0; tries < 3 && !written; tries++) {
    const m0 = await db.maps.get(mapId)
    if (!m0 || partyView(m0)) return undefined
    await sightNow({ ...m0, fog: partyFog(m0.fog, to) })
    let gone = false
    await db.transaction('rw', [db.maps, db.pins, db.worlds, db.entities], async () => {
      const m = await db.maps.get(mapId)
      if (!m || partyView(m)) return void (gone = true)
      const pins = await db.pins.where({ mapId }).toArray()
      const at = { ...m, fog: partyFog(m.fog, to) }
      // (moved or changed meanwhile: worked out again)
      const s = await sightThen(at, pins)
      if (!s) return
      written = { before: m.fog, hadPicture: !!m.fog?.imageId }
      const r = looked(at.fog, pins, s, await loansOf(m))
      await putFog(mapId, r.fog ?? at.fog)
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
    await db.transaction('rw', db.maps, db.pins, db.assets, async () => {
      const m = await db.maps.get(mapId)
      if (!m) return
      const pins = await db.pins.where({ mapId }).toArray()
      // every foe the rule put out of sight since is shown again, unless it was listed before the switch
      const listedBefore = new Set(listedFoes(pins, was?.unseen))
      await setFoes(
        pins,
        foesBack(pins, m.fog).filter((id) => !listedBefore.has(id)),
        'players',
      )
      // a players' picture made only for Party's view goes with it (as Remove fog does)
      made = !hadPicture && m.fog?.imageId ? m.fog.imageId : undefined
      if (made) await db.assets.delete(made)
      await db.maps
        .where('id')
        .equals(mapId)
        .modify((x) => {
          // Only what the switch changed goes back: the fog's switch, its shapes, the choice, the list of
          // foes out of sight, and the lighting's own fog; doors, lights and walls stay as they are now.
          const { imageId, renderedFrom: _r, uncover: _u, unseen: _s, each: _e, own: _o, ...now } = x.fog ?? { on: false, shapes: [] }
          const fog: MapFog = { ...now, on: was?.on ?? false, shapes: was?.shapes ?? [] }
          if (imageId && !made) fog.imageId = imageId
          if (was?.uncover) fog.uncover = was.uncover
          if (listedBefore.size) fog.unseen = [...listedBefore]
          if (fog.light) {
            const { fogForLight: _f, ...light } = fog.light
            fog.light = was?.light?.fogForLight ? { ...light, fogForLight: was.light.fogForLight } : light
          }
          const kept = Object.keys(fog).filter((k) => k !== 'on' && k !== 'shapes')
          if (!was && !fog.on && !fog.shapes.length && !kept.length) delete x.fog
          else x.fog = fog
        })
    })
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

// ---------- how far they see, on a map with no walls ----------

/**
 * Sets "They see" on a map (MapFog.sees, in the map's measure: sightMeasure; none or 0: as far as the
 * map goes), cleaned by seesOf. What the party has seen stays: a smaller number forgets nothing, and the
 * next look (PartySightHost hears the map change) works out the rest. Returns what it was, to put back.
 */
export async function setSees(mapId: string, n: number | undefined): Promise<number | undefined> {
  let was: number | undefined
  fogChangedHere(mapId)
  await db.transaction('rw', db.maps, async () => {
    const m = await db.maps.get(mapId)
    if (!m?.fog) return
    was = seesOf(m.fog)
    const v = seesOf({ sees: n })
    await db.maps
      .where('id')
      .equals(mapId)
      .modify((x) => {
        if (!x.fog) return
        if (v === undefined) delete x.fog.sees
        else x.fog.sees = v
      })
  })
  return was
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
  // (unticked: shown, and in the same write out of sight again if no character sees it)
  await sightWrite(mapId, async () => {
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
  const before = was
  return async () => {
    if (!before) return
    await sightWrite(mapId, async () => {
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
  }
}

/**
 * A token's "Hidden from players", as the token card's box sets it (and the master screen's "Reveal
 * what's here", src/gmCorner.tsx): in Party's view a foe's goes through setFoeHidden (unticked, the rule
 * decides again at once: a foe no character sees goes out of sight); anything else is a plain write.
 * Returns what puts it back.
 */
export async function setTokenHidden(map: Pick<WorldMap, 'id' | 'fog'>, token: Pin, hidden: boolean): Promise<() => Promise<unknown>> {
  if (partyView(map) && sideOf(token.token?.side) === 'foe') return setFoeHidden(map.id, token.id, hidden)
  const was = token.visibility
  await db.pins.update(token.id, tokenPatch(token, { visibility: hidden ? 'gm' : 'players' }))
  return () => sightWrite(map.id, () => db.pins.update(token.id, { visibility: was }))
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
