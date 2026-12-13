/**
 * What the party sees on a map in Party's view, kept in memory on the GM's device (Round 4): worked out
 * once for the map as it is, and again only when what it depends on changes, so every write that puts
 * a foe somewhere can ask "is this spot seen?" at once (src/partySight.ts, sightWrite), and so can what
 * players are sent (pinsForPlayers in src/cloud/liveMap.ts, fightTokens in src/mapTokens.ts).
 *
 * What it depends on, as two fingerprints, neither of them the foes: `inputs` (the map's size, squares,
 * hexes and scale, the fog's doors and light, the party marker carrying a light, and each eye's spot,
 * size and sight in the dark: quick to work out, so a write checks it inside its own transaction) and
 * the walls' (the light's walls as wallsOf gives them, the drawing's and a .dd2vtt map's, with the drawn
 * torches: hashed from the walls themselves once per list of walls, so a drawing is never turned into
 * text for it). Each eye's view is kept by where it stands (for the same walls), so when one character
 * steps only that one is worked out again.
 */
import { db, type Pin, type TokenLoans, type WorldMap } from './db'
import { lightOn } from './fog'
import { carriedLights, carriesForPlayers, litAt, type Segment } from './mapLight'
import { eyesOf, indexWalls, latticeOf, ownView, partyView, seesFar, seesOf, sightMeasure, sightOf, tokenSpots, viewFrom, wholeMap, type Eye, type Lattice, type View, type WallIndex } from './mapSight'
import type { EyeSight } from './ownView'
import { gridOf } from './mapSquares'
import { wallsOf } from './mapWalls'
import { darkFeet, eyesFor, pagesOf } from './partyEyes'

type XY = [number, number]

/** What the party sees on a map, as worked out for the map as it was (`key`). */
export interface Sight {
  key: string
  /** The part of the key a write checks inside its transaction (inputsKey). */
  inputs: string
  /** Whether a picture point is seen. */
  sees: (x: number, y: number) => boolean
  /** Whether a token standing on these spots (tokenSpots) is seen. */
  seen: (spots: XY[]) => boolean
  spots: (p: { position: XY; token?: Pin['token'] }) => XY[]
  L: Lattice
  /**
   * In "Each their own" (src/ownView.ts): what each eye sees on its own, by its pin id, from the same
   * views as `sees` (nothing worked out twice).
   */
  each?: EyeSight[]
}

/** A short fingerprint of some text (two hashes, so two different texts all but never share one). */
export function hashOf(s: string) {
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
 * What the party's sight depends on besides the walls, as a fingerprint: the map's size, squares, hexes
 * and scale (feet to pixels, for sight in the dark), the fog on or off, the choice (Each their own
 * too: its sight keeps each eye's own test), the doors and the light, the party marker (it can carry a
 * light), each eye's spot, size and sight in the dark (feet), and the lights tokens carry that reach
 * players (where each carrier stands and how far its light reaches: a carrier moved, hidden or shown
 * changes what is lit). Foes are in it only as carriers of a light players get, or as eyes when lent
 * to a player (`loans`, the GM's gmScreen.tokenLoans: a loan given or taken back changes the eyes).
 * And "They see" (seesOf) with the measure it is in (sightMeasure: a scale bar drawn on the map counts),
 * which counts only on a map with no walls (the walls are the other fingerprint).
 */
export function inputsKey(map: WorldMap, pins: Pin[], feet: Map<string, number>, loans?: TokenLoans) {
  const f = map.fog
  const party = f?.light?.party ? (pins.find((p) => p.party && p.position && p.visibility === 'players')?.position ?? null) : null
  const eyePins = eyesOf(pins, loans)
  const eyes = eyePins.map((p) => [p.id, p.position, p.token?.size ?? null, feet.get(p.id) ?? 0])
  const carried = carriedLights(map, f?.light, pins, carriesForSight(map, eyePins)).map((c) => [c.id, c.x, c.y, c.bright, c.dim])
  // (Each their own adds its own word at the end, and so do carried lights and "They see", so the fingerprint of any other map is the one the version before made)
  const sees = seesOf(f)
  const more = [...(ownView(map) ? ['each'] : []), ...(carried.length ? [carried] : []), ...(sees !== undefined ? [['sees', sees, sightMeasure(map) ?? null]] : [])]
  return hashOf(JSON.stringify([map.width, map.height, gridOf(map) ?? null, map.hexes ?? null, map.scale ?? null, !!f?.on, f?.uncover ?? null, f?.doors ?? null, f?.light ?? null, party, eyes, ...more]))
}

/**
 * Which tokens' carried lights count for the party's sight: an eye's always (it stands on ground it
 * sees: its own ground is uncovered by the very look that works this out, the first one after Party's
 * view is switched on included), any other token's while players get it now (carriesForPlayers: shown,
 * and not under the fog).
 */
export function carriesForSight(map: Pick<WorldMap, 'fog'>, eyePins: readonly { id: string }[]) {
  const eyes = new Set(eyePins.map((p) => p.id))
  return (p: Parameters<typeof carriesForPlayers>[0] & { id: string }) => eyes.has(p.id) || carriesForPlayers(p, map.fog)
}

/** The walls' fingerprint, made once per list of walls (wallsOf gives the same list while they are the same). */
const wallKeys = new WeakMap<Segment[], { pieces: unknown; key: string }>()
export function wallsKeyOf(walls: Segment[], pieces: { at: XY; range: number }[] = []) {
  const had = wallKeys.get(walls)
  if (had && had.pieces === pieces) return had.key
  let a = walls.length | 0
  let b = 7
  const mix = (n: number) => {
    const v = Math.round(n * 1000) | 0
    a = (Math.imul(a, 31) + v) | 0
    b = (Math.imul(b, 131) + (v ^ (v >>> 13))) | 0
  }
  for (const w of walls) for (const n of w) mix(n)
  for (const p of pieces) {
    mix(p.at[0])
    mix(p.at[1])
    mix(p.range)
  }
  const key = `${walls.length}.${a.toString(36)}.${b.toString(36)}.${pieces.length}`
  wallKeys.set(walls, { pieces, key })
  return key
}

interface Kept {
  key: string
  inputs: string
  walls: string
  reach: number
  ix: WallIndex
  views: Map<string, View | undefined>
  sight: Sight
}
const kept = new Map<string, Kept>()
const working = new Map<string, { key: string; run: Promise<Sight> }>()

/**
 * What the party sees on a map in Party's view (none for a map that isn't): the one kept for the map as
 * it is, else worked out now (one eye at a time, an eye that hasn't moved kept). `pins`: the map's pins
 * as just read, if they are to hand. Its reads come first, so inside a live query they are watched.
 */
export async function sightNow(map: WorldMap, given?: Pin[]): Promise<Sight | undefined> {
  if (!partyView(map)) return undefined
  const pins = given ?? (await db.pins.where({ mapId: map.id }).toArray())
  const world = await db.worlds.get(map.worldId)
  const mine = world?.gmScreen?.tokenDark
  const loans = world?.gmScreen?.tokenLoans
  const pages = await pagesOf(pins, loans)
  const inputs = inputsKey(map, pins, darkFeet(pins, mine, pages, loans), loans)
  const { walls, pieces } = await wallsOf(map)
  const wk = wallsKeyOf(walls, pieces)
  const key = `${inputs}|${wk}`
  const had = kept.get(map.id)
  if (had?.key === key) return had.sight
  const busy = working.get(map.id)
  if (busy?.key === key) return busy.run
  const run = (async (): Promise<Sight> => {
    // (the very pins the key was made of: a carrier's light is where they say it is)
    const light = await lightOn(map, undefined, false, pins, carriesForSight(map, eyesOf(pins, loans)))
    const dark = light?.level === 'dark' ? litAt(light.lights, light.walls) : undefined
    const reach = wholeMap(map)
    // ("They see", on a map with no walls: views still reach the whole map, so a new number works nothing out again)
    const far = seesFar(map, walls)
    const prev = kept.get(map.id)
    const same = !!prev && prev.walls === wk && prev.reach === reach
    const ix = same ? prev.ix : indexWalls(walls, [0, 0, map.width, map.height])
    const views = same ? prev.views : new Map<string, View | undefined>()
    const used = new Set<string>()
    const viewOf = (e: Eye) => {
      const k = `${e.x},${e.y}`
      used.add(k)
      if (!views.has(k)) views.set(k, viewFrom(e.x, e.y, reach, ix))
      return views.get(k)
    }
    const eyes = eyesFor(map, pins, mine, pages, loans, far)
    const sees = sightOf(eyes, ix, reach, dark, viewOf, far)
    // (each eye on its own: the same views, kept above)
    const each = ownView(map) ? eyes.map((e): EyeSight => ({ id: e.id, sees: sightOf([e], ix, reach, dark, viewOf, far) })) : undefined
    // (an eye that moved on: its old view goes)
    for (const k of [...views.keys()]) if (!used.has(k)) views.delete(k)
    const sight: Sight = { key, inputs, sees, seen: (spots) => spots.some(([x, y]) => sees(x, y)), spots: (p) => tokenSpots(map, p), L: latticeOf(map), ...(each ? { each } : {}) }
    kept.set(map.id, { key, inputs, walls: wk, reach, ix, views, sight })
    return sight
  })()
  working.set(map.id, { key, run })
  try {
    return await run
  } finally {
    if (working.get(map.id)?.run === run) working.delete(map.id)
  }
}

/**
 * The sight kept for a map if it is still the one for the map and pins as they are (by `inputs` alone:
 * a quick sum, for inside a write's transaction; the walls were checked by sightNow just before), else
 * undefined. `feet`: each eye's sight in the dark, as darkFeet gives it; `loans`: the GM's tokenLoans.
 */
export function sightIfCurrent(map: WorldMap, pins: Pin[], feet: Map<string, number>, loans?: TokenLoans): Sight | undefined {
  const k = kept.get(map.id)
  return k && partyView(map) && k.inputs === inputsKey(map, pins, feet, loans) ? k.sight : undefined
}
