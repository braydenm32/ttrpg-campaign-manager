import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, open, test } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { drawn } from './lib/frames'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, type Row } from './lib/records'
import { PORT } from './lib/server'
import type { FogShape, MapFog, MapLight, Pin, TokenLoans, WorldMap } from '../src/db'
import { pointRevealed } from '../src/fog'
import { allLights, carriedLights, carriedOf, carriedTo, litAt, withCarried, type Segment } from '../src/mapLight'
import {
  cellsOf,
  eyeAt,
  eyesOf,
  eyeTokens,
  foesNow,
  groundOf,
  latticeOf,
  nextSeen,
  noWalls,
  SEES_MOST,
  seenCells,
  seesFar,
  seesOf,
  sightMeasure,
  sightOf,
  tokenSpots,
  wholeMap,
} from '../src/mapSight'
import { eyesOfPlayer, forPhone, gatherOwn, lookOwn, OTHERS, ownMessage, ownParts, readOwnPart, type EyeSight, type OwnPart, type SentPin } from '../src/ownView'
import { inputsKey } from '../src/sightNow'

/**
 * The owner's answers 31a, 32a and 33a about Party's view: each token's card says what light it carries
 * (MapFog.light.carried), a token lent to a player is one of the party's eyes (gmScreen.tokenLoans), and
 * "They see … ft" on a map with no walls (MapFog.sees). The sums alone first, then in the app.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type XY = [number, number]
const H = 700

/** A 10 × 10 squares map (70 px a square, 5 ft: 14 px a foot; cells are half squares, 35 px). */
const squares = (id: string, more: Partial<WorldMap> = {}) => ({ id, worldId: 'w', name: id, imageId: 'i', width: 700, height: H, visibility: 'players', createdAt: 1, grid: { size: 70, x: 0, y: 0, lines: true }, ...more }) as WorldMap
/** A picture point as a map point [y up, x]. */
const pt = ([x, y]: XY, h = H): XY => [h - y, x]
const token = (id: string, side: 'pc' | 'ally' | 'foe', at: XY, more: Partial<Pin> = {}) => ({ id, kind: 'point', position: pt(at), visibility: 'players', token: { side }, ...more }) as Pin & { position: XY }
/** The whole map uncovered by hand. */
const ALL: FogShape = { id: 'all', mode: 'reveal', points: [[0, 0], [0, 700], [700, 700], [700, 0]] }
const sorted = (s: Iterable<string>) => [...s].sort()

/** What the party sees on a map (eyesOf, with loans), with these walls and lights for players. */
function sightFor(map: WorldMap, pins: Pin[], walls: Segment[], light?: MapLight, loans?: TokenLoans, far?: number) {
  const eyes = eyesOf(pins, loans).map((p) => eyeAt(p, map.height, 0, groundOf(map, p)))
  const lit = light && light.level === 'dark' ? litAt(allLights(map, light, undefined, [], carriedLights(map, light, pins)), walls) : undefined
  return sightOf(eyes, walls, wholeMap(map), lit, undefined, far)
}

/**
 * One look at the foes, as src/partySight.ts makes it: the sight worked out with the lights tokens carry
 * that players get as the pins stand, then the rule (foesNow). Returns the pins and fog after it, and what
 * it changed (undefined: nothing, so nothing would be written).
 */
function look(map: WorldMap, pins: Pin[], fog: MapFog, walls: Segment[], light: MapLight, loans?: TokenLoans, carries = true) {
  const sees = sightFor(map, pins, walls, light, loans)
  const kinds = carriedOf(light)
  const lent = (id: string) => !!loans?.[id]?.length
  const r = foesNow(pins, fog, (spots) => spots.some(([x, y]) => sees(x, y)), (p) => tokenSpots(map, p), carries ? (id) => kinds.has(id) : undefined, lent)
  if (!r) return { pins, fog, r }
  return {
    pins: pins.map((p) => (r.hide.includes(p.id) ? { ...p, visibility: 'gm' as const } : r.show.includes(p.id) ? { ...p, visibility: 'players' as const } : p)),
    fog: { ...fog, unseen: r.unseen },
    r,
  }
}

// ---------- 31a: what a token carries ----------

test('31a: what a token carries is read with care, kept only for tokens on the map, moved to new ids by a backup, and lights only while players get the token', () => {
  const map = squares('m')
  // read with care: only the Light bar's kinds, ids of a sensible length
  expect([...carriedOf({ carried: { a: 'torch', b: 'sun' as never, ['x'.repeat(81)]: 'torch', c: 'candle' } })]).toEqual([
    ['a', 'torch'],
    ['c', 'candle'],
  ])
  expect(carriedOf({ carried: ['torch'] as never }).size).toBe(0)
  expect(carriedOf(undefined).size).toBe(0)
  // one token's set, changed or taken away; a pin gone from the map is dropped on the way; none left: nothing kept
  const alive = (id: string) => id !== 'gone'
  expect(withCarried({ carried: { gone: 'torch', a: 'candle' } }, 'b', 'lantern', alive)).toEqual({ a: 'candle', b: 'lantern' })
  expect(withCarried({ carried: { a: 'candle' } }, 'a', 'torch', alive)).toEqual({ a: 'torch' })
  expect(withCarried({ carried: { a: 'candle' } }, 'a', undefined, alive)).toBeUndefined()
  expect(withCarried(undefined, 'gone', 'torch', alive)).toBeUndefined()
  // a backup coming back: the same lights under the new pin ids
  expect(carriedTo({ level: 'dark', lights: [], carried: { a: 'torch', b: 'nope' as never } }, (id) => `new-${id}`)).toEqual({ level: 'dark', lights: [], carried: { 'new-a': 'torch' } })
  expect(carriedTo({ level: 'dark', lights: [] }, (id) => id)).toEqual({ level: 'dark', lights: [] })
  // A light at the token's spot with its kind's reach (a torch: 20 ft bright and 20 ft dim, 14 px a foot),
  // only for a token players get: never a hidden one, one kept for one player, or a pin that isn't a token.
  const light: MapLight = { level: 'dark', lights: [], carried: { a: 'torch', b: 'torch', c: 'lantern', d: 'torch', e: 'candle' } }
  const pins = [
    token('a', 'pc', [105, 105]),
    token('b', 'foe', [245, 245], { visibility: 'gm' }),
    token('c', 'ally', [385, 385], { secretForYou: true }),
    { id: 'd', kind: 'point', position: pt([500, 500]), visibility: 'players' } as Pin,
    token('e', 'foe', [600, 600]),
  ]
  expect(carriedLights(map, light, pins)).toEqual([
    { id: 'a', x: 105, y: 105, bright: 280, dim: 280 },
    { id: 'e', x: 600, y: 600, bright: 70, dim: 70 },
  ])
  // A carrier moved, shown or hidden: what the party's sight depends on changes (and nothing else does)
  const feet = new Map<string, number>()
  const at = (p: Pin[]) => inputsKey({ ...map, fog: { on: true, uncover: 'party', shapes: [], light } }, p, feet)
  const k = at(pins)
  expect(at(pins)).toBe(k)
  expect(at(pins.map((p) => (p.id === 'a' ? { ...p, position: pt([175, 105]) } : p)))).not.toBe(k)
  expect(at(pins.map((p) => (p.id === 'e' ? { ...p, visibility: 'gm' as const } : p)))).not.toBe(k)
  expect(at(pins.map((p) => (p.id === 'b' ? { ...p, position: pt([175, 455]) } : p)))).toBe(k)
})

test('31a: on a dark map a character carrying a torch sees as far as it reaches, walls stopping it; it follows the character, and a hidden token’s or an out-of-sight foe’s light counts for nothing', () => {
  const map = squares('m')
  // a wall across the map at y 350, the party above it
  const walls: Segment[] = [[0, 350, 700, 350]]
  const light: MapLight = { level: 'dark', lights: [], carried: { w: 'torch' } }
  const wren = token('w', 'pc', [105, 175])
  let sees = sightFor(map, [wren], walls, light)
  // 350 px away (25 ft), lit and in view: seen; past the torch's 40 ft (560 px): not; behind the wall: not
  expect(sees(455, 175)).toBe(true)
  expect(sees(665, 35)).toBe(false)
  expect(sees(105, 455)).toBe(false)
  // The same light, as the players' picture and their doors' badges have it (litAt): the same reach and the same wall.
  const lit = litAt(allLights(map, light, undefined, [], carriedLights(map, light, [wren])), walls)
  expect([lit(455, 175), lit(665, 35), lit(105, 455)]).toEqual([true, false, false])
  // Carrying nothing she sees only the square she stands on.
  const none = sightFor(map, [wren], walls, { level: 'dark', lights: [] })
  expect([none(455, 175), none(105, 175)]).toEqual([false, true])

  // She walks on: the seen ground follows, and nothing she saw is forgotten.
  const L = latticeOf(map)
  const first = nextSeen([], L, sees)!
  const moved = { ...wren, position: pt([595, 175]) }
  sees = sightFor(map, [moved], walls, light)
  expect(sees(665, 35)).toBe(true)
  const after = nextSeen(first, L, sees)!
  const had = seenCells(first, L)
  const now = seenCells(after, L)
  for (const k of had) expect(now.has(k)).toBe(true)
  expect(now.has('19,1')).toBe(true)
  expect(had.has('19,1')).toBe(false)
  // and the light goes with her: lit where she stands now, no longer where she stood
  const litNow = litAt(allLights(map, light, undefined, [], carriedLights(map, light, [moved])), walls)
  expect([litNow(665, 35), litNow(35, 175)]).toEqual([true, false])

  // A scout who carries a lantern but is hidden, and a foe with a torch put out of sight (hidden and
  // listed): their lights light nothing, for the picture or for the party.
  const scoutLight: MapLight = { level: 'dark', lights: [], carried: { s: 'lantern', f: 'torch' } }
  const pins = [token('w', 'pc', [105, 175]), token('s', 'ally', [455, 175], { visibility: 'gm' }), token('f', 'foe', [245, 245], { visibility: 'gm' })]
  expect(carriedLights(map, scoutLight, pins)).toEqual([])
  const dark = sightFor(map, pins, walls, scoutLight)
  expect([dark(455, 175), dark(245, 245), dark(315, 175)]).toEqual([false, false, false])
  // shown, the same scout lights it all up (and so is seen there)
  const shown = sightFor(
    map,
    pins.map((p) => (p.id === 's' ? { ...p, visibility: 'players' as const } : p)),
    walls,
    scoutLight,
  )
  expect([shown(455, 175), shown(315, 175)]).toEqual([true, true])
})

test('31a: a foe carrying a torch that walks out of view on a dark map goes out of sight and takes its light with it; walked back it stays out of sight until a character’s light reaches it; no look shows a foe one only that light showed, and a second look writes nothing', () => {
  const map = squares('m')
  // a short wall down x 350, from y 420 to y 630
  const walls: Segment[] = [[350, 420, 350, 630]]
  const light: MapLight = { level: 'dark', lights: [], carried: { f1: 'torch' } }
  const fog: MapFog = { on: true, uncover: 'party', shapes: [ALL] }
  // Wren carries nothing; a goblin with a torch stands in her view, lit by its own torch.
  let pins: Pin[] = [token('w', 'pc', [105, 525]), token('f1', 'foe', [245, 525])]
  let state = look(map, pins, fog, walls, light)
  expect(state.r).toBeUndefined()
  // It walks behind the wall: out of sight (hidden and listed), its torch gone with it.
  pins = pins.map((p) => (p.id === 'f1' ? { ...p, position: pt([455, 525]) } : p))
  state = look(map, pins, fog, walls, light)
  expect(state.r).toEqual({ show: [], hide: ['f1'], unseen: ['f1'] })
  // The next look, worked out without its torch: nothing changes (no circle).
  expect(look(map, state.pins, state.fog, walls, light).r).toBeUndefined()
  // Walked back into her view while out of sight: in the dark, so still out of sight, and again nothing changes.
  pins = state.pins.map((p) => (p.id === 'f1' ? { ...p, position: pt([245, 525]) } : p))
  const back = look(map, pins, state.fog, walls, light)
  expect(back.r).toBeUndefined()
  expect(look(map, back.pins, back.fog, walls, light).r).toBeUndefined()
  // Wren lights a lantern: it is seen and shown again, its torch with it, and the next look changes nothing.
  const lantern: MapLight = { ...light, carried: { f1: 'torch', w: 'lantern' } }
  const seen = look(map, back.pins, back.fog, walls, lantern)
  expect(seen.r).toEqual({ show: ['f1'], hide: [], unseen: undefined })
  expect(look(map, seen.pins, seen.fog, walls, lantern).r).toBeUndefined()

  // Two goblins: the one with the torch steps behind the wall while its light still reaches the other,
  // which hides in the dark in Wren's view (out of sight). The look that hides the torch shows nobody;
  // the next, without the torch, leaves the other out of sight: it is never shown for a moment.
  const two: Pin[] = [token('w', 'pc', [105, 525]), token('f1', 'foe', [455, 525]), token('f2', 'foe', [455, 280], { visibility: 'gm' })]
  const listed: MapFog = { ...fog, unseen: ['f2'] }
  const one = look(map, two, listed, walls, light)
  expect(one.r).toEqual({ show: [], hide: ['f1'], unseen: ['f1', 'f2'] })
  expect(look(map, one.pins, one.fog, walls, light).r).toBeUndefined()
  // (without holding back, that same look would have shown the other goblin by a light about to go)
  expect(look(map, two, listed, walls, light, undefined, false).r?.show).toEqual(['f2'])
})

// ---------- 32a: tokens lent to a player are eyes ----------

/** Three rooms: a wall across y 350, and one down x 350 below it. Top: T; bottom left: L; bottom right: R. */
const THREE: Segment[] = [
  [0, 350, 700, 350],
  [350, 350, 350, 700],
]

test('32a: a token lent to a player is one of the party’s eyes while players get it; a loan taken back, and it isn’t; a lent foe is never out of sight, and one out of sight before the loan is shown again', () => {
  const map = squares('m')
  const pins: Pin[] = [token('w', 'pc', [175, 525]), token('dog', 'ally', [525, 525]), token('gob', 'foe', [595, 595]), token('cat', 'ally', [455, 175], { visibility: 'gm' }), token('hid', 'foe', [105, 105], { visibility: 'gm' })]
  const loans: TokenLoans = { dog: ['u-sam'], cat: ['u-sam'] }
  expect(eyesOf(pins).map((p) => p.id)).toEqual(['w'])
  expect(eyesOf(pins, loans).map((p) => p.id)).toEqual(['w', 'dog'])
  // a loan is read as lentTo reads it: nothing usable in it, no loan
  expect(eyesOf(pins, { dog: [42 as never, ''] }).map((p) => p.id)).toEqual(['w'])
  // which tokens keep what they have seen in Each their own: shown or hidden, characters' and lent ones
  expect(eyeTokens(pins, loans).map((p) => p.id)).toEqual(['w', 'dog', 'cat'])
  expect(eyeTokens(pins).map((p) => p.id)).toEqual(['w'])

  // The dog, lent to Sam, uncovers the room it stands in; the loan taken back, it doesn't.
  expect(sightFor(map, pins, THREE, undefined, loans)(525, 455)).toBe(true)
  expect(sightFor(map, pins, THREE)(525, 455)).toBe(false)
  // The key the sight is kept by changes with the loan (so it is worked out again at once).
  const feet = new Map<string, number>()
  const m = { ...map, fog: { on: true, uncover: 'party' as const, shapes: [] } }
  expect(inputsKey(m, pins, feet, loans)).not.toBe(inputsKey(m, pins, feet))
  // a loan of a token that isn't an eye (hidden) changes nothing
  expect(inputsKey(m, pins, feet, { cat: ['u-sam'] })).toBe(inputsKey(m, pins, feet))

  // The goblin in the right room no one sees: out of sight. Lent to Kim, it is an eye and never out of
  // sight (its own ground is always seen); and the one out of sight before it was lent is shown again.
  const fog: MapFog = { on: true, uncover: 'party', shapes: [ALL], unseen: ['hid'] }
  const light: MapLight = { level: 'day', lights: [] }
  expect(look(map, pins, fog, THREE, light).r).toEqual({ show: [], hide: ['gob'], unseen: ['hid', 'gob'] })
  const lent = look(map, pins, fog, THREE, light, { gob: ['u-kim'], hid: ['u-kim'] })
  expect(lent.r).toEqual({ show: ['hid'], hide: [], unseen: undefined })
  expect(look(map, lent.pins, lent.fog, THREE, light, { gob: ['u-kim'], hid: ['u-kim'] }).r).toBeUndefined()
})

test('32a: in Each their own a lent token is its borrower’s eye: the message names who it is lent to, the borrower’s phone treats it as theirs, another character’s player doesn’t, and a loan taken back drops what it saw', () => {
  const map = squares('m')
  const L = latticeOf(map)
  // Wren (Sam's) in L, Bram (Ash's) in T, the dog (lent to Sam) in R.
  const pins: Pin[] = [token('t-wren', 'pc', [175, 525], { entityId: 'wren' }), token('t-bram', 'pc', [455, 175], { entityId: 'bram' }), token('t-dog', 'ally', [525, 525])]
  const loans: TokenLoans = { 't-dog': ['u-sam'] }
  const eyes = eyesOf(pins, loans)
  const each: EyeSight[] = eyes.map((p) => ({ id: p.id, sees: sightOf([eyeAt(p, H, 0, groundOf(map, p))], THREE, wholeMap(map)) }))
  const fog0: MapFog = { on: true, uncover: 'party', each: true, shapes: [] }
  const r = lookOwn(fog0, L, each, true, eyeTokens(pins, loans).map((p) => p.id))
  const fog: MapFog = { ...fog0, shapes: r.shapes!, ...(r.own ? { own: r.own } : {}) }
  expect(sorted(Object.keys(r.own!.eyes))).toEqual(['t-bram', 't-dog', 't-wren'])

  const sent: SentPin[] = [
    { id: 't-wren', kind: 'point', position: pt([175, 525]), entityId: 'wren', token: { side: 'pc', movers: ['u-sam'] } },
    { id: 't-bram', kind: 'point', position: pt([455, 175]), entityId: 'bram', token: { side: 'pc', movers: ['u-ash'] } },
    { id: 't-dog', kind: 'point', position: pt([525, 525]), token: { side: 'ally', movers: ['u-sam'] } },
  ]
  const players = new Map([
    ['wren', ['u-sam']],
    ['bram', ['u-ash']],
  ])
  const pages = new Map<string, string | undefined>([
    ['t-wren', 'wren'],
    ['t-bram', 'bram'],
    ['t-dog', undefined],
  ])
  const out = ownMessage(fog, L, sent, { each, spots: (p) => tokenSpots(map, p) }, { players, pages, lent: new Map([['t-dog', ['u-sam']]]) })!
  expect(out.eyes.map(([id]) => id)).toEqual(['t-wren', 't-bram', 't-dog'])
  expect(out.by).toEqual([
    ['t-wren', ['u-sam']],
    ['t-bram', ['u-ash']],
    ['t-dog', ['u-sam']],
  ])
  const heard = gatherOwn(JSON.parse(JSON.stringify(ownParts(out, { id: 'msg', asset: 'pic', show: 'show' }))).map(readOwnPart).filter(Boolean) as OwnPart[])!
  const room = (keys: Set<string> | string[]) => new Set([...keys].map((k) => {
    const [c, r2] = k.split(',').map(Number)
    const [x, y] = [c * 35 + 17.5, r2 * 35 + 17.5]
    return y < 350 ? 'T' : x < 350 ? 'L' : 'R'
  }))
  const coveredRooms = (who: { uid?: string; plays: Set<string> }) => {
    const p = forPhone(heard, sent, [], who)
    const keys: string[] = []
    if (p.cover && p.cover.lat.k === 'g') {
      const lat = p.cover.lat
      const cols = lat.c1 - lat.c0 + 1
      p.cover.mask.forEach((v, i) => v === 1 && keys.push(`${lat.c0 + (i % cols)},${lat.r0 + Math.floor(i / cols)}`))
    }
    return { mine: p.mine, rooms: sorted(room(keys)) }
  }
  // Sam: Wren and the dog are his; only Bram's room is covered on his phone.
  expect(coveredRooms({ uid: 'u-sam', plays: new Set(['wren']) })).toEqual({ mine: ['t-wren', 't-dog'], rooms: ['T'] })
  // Ash: only Bram is his; the dog's room and Wren's are covered on his phone.
  expect(coveredRooms({ uid: 'u-ash', plays: new Set(['bram']) })).toEqual({ mine: ['t-bram'], rooms: ['L', 'R'] })
  // (whose an eye is goes by what the GM's app said: a token lent to someone else is never theirs)
  expect(eyesOfPlayer(sent, { uid: 'u-kim', plays: new Set() }, new Map(out.by))).toEqual([])

  // The loan taken back: the dog is no eye now and what it alone saw is nobody's (no one's cover holds it).
  const back = lookOwn(fog, L, each.filter((e) => e.id !== 't-dog'), true, eyeTokens(pins).map((p) => p.id))
  expect(sorted(Object.keys(back.own!.eyes))).toEqual(['t-bram', 't-wren'])
  const fog2: MapFog = { ...fog, own: back.own }
  const out2 = ownMessage(fog2, L, sent, { each: each.filter((e) => e.id !== 't-dog'), spots: (p) => tokenSpots(map, p) }, { players, pages, lent: new Map() })!
  expect(out2.eyes.map(([id]) => id)).toEqual(['t-wren', 't-bram'])
  expect(out2.eyes.some(([id]) => id === OTHERS)).toBe(false)
  expect(out2.by.map(([id]) => id)).toEqual(['t-wren', 't-bram'])
})

// ---------- 33a: "They see … ft" on a map with no walls ----------

test('33a: the measure “They see” is in, the number as it may be used, and that it counts only on a map with no walls', () => {
  // squares: feet (5 a square unless the squares say), so 14 px a foot here
  expect(sightMeasure(squares('m'))).toEqual({ unit: 'ft', px: 14 })
  expect(sightMeasure(squares('m', { grid: { size: 70, x: 0, y: 0, lines: true, feet: 10 } }))).toEqual({ unit: 'ft', px: 7 })
  // a battle map drawn here: its squares, 5 ft
  expect(sightMeasure({ ...squares('m'), grid: undefined, drawing: { scene: 'battle', gridSize: 50 } as never })).toEqual({ unit: 'ft', px: 10 })
  // hexes: miles, from one hex's middle to the next (√3 × the hex's size) a hex, 6 unless the hexes say
  const hexMap = { ...squares('m'), grid: undefined, hexes: { size: 40, x: 40, y: 40, pointy: false, lines: true, numbers: false, miles: 4 } }
  expect(sightMeasure(hexMap)!.unit).toBe('miles')
  expect(sightMeasure(hexMap)!.px).toBeCloseTo((Math.sqrt(3) * 40) / 4, 6)
  expect(sightMeasure({ ...hexMap, hexes: { ...hexMap.hexes, miles: undefined } })!.px).toBeCloseTo((Math.sqrt(3) * 40) / 6, 6)
  // else the map's scale, in its own unit; nothing at all: no measure (no box)
  expect(sightMeasure({ ...squares('m'), grid: undefined, scale: { pixels: 100, distance: 2, unit: 'km' } })).toEqual({ unit: 'km', px: 50 })
  expect(sightMeasure({ ...squares('m'), grid: undefined })).toBeUndefined()

  // the number: above 0, at most SEES_MOST, to a hundredth; anything else is "everything"
  expect([30, 12.345, 1e9, 0, -5, Number.NaN, Infinity, '30' as never, undefined].map((sees) => seesOf({ sees }))).toEqual([30, 12.35, SEES_MOST, undefined, undefined, undefined, undefined, undefined, undefined])
  // only on a map with no walls at all (the light's walls, doors as they are)
  const set = squares('m', { fog: { on: true, uncover: 'party', shapes: [], sees: 30 } })
  expect(noWalls([])).toBe(true)
  expect(seesFar(set, [])).toBe(420)
  expect(seesFar(set, [[0, 0, 1, 1]])).toBeUndefined()
  expect(seesFar({ ...set, grid: undefined }, [])).toBeUndefined()
  expect(seesFar(squares('m', { fog: { on: true, uncover: 'party', shapes: [] } }), [])).toBeUndefined()
  // the key the sight is kept by holds it (looked at again at once), and a map without it keeps its key
  const feet = new Map<string, number>()
  const k30 = inputsKey(set, [], feet)
  expect(inputsKey(squares('m', { fog: { on: true, uncover: 'party', shapes: [], sees: 20 } }), [], feet)).not.toBe(k30)
  expect(inputsKey(squares('m', { fog: { on: true, uncover: 'party', shapes: [] } }), [], feet)).not.toBe(k30)
})

test('33a: on a squares map with no walls and 30 ft, exactly the cells whose middle is within 30 ft of a character, and its own square; empty, the whole map; a smaller number forgets nothing', () => {
  const map = squares('m', { fog: { on: true, uncover: 'party', shapes: [], sees: 30 } })
  const L = latticeOf(map)
  const wren = token('w', 'pc', [315, 315])
  const far = seesFar(map, [])!
  expect(far).toBe(420)
  const sees = sightFor(map, [wren], [], undefined, undefined, far)
  const shapes = nextSeen([], L, sees)!
  const want = cellsOf(L)
    .filter((c) => Math.hypot(c.x - 315, c.y - 315) <= 420 || (c.x > 280 && c.x < 350 && c.y > 280 && c.y < 350))
    .map((c) => c.key)
  expect(sorted(seenCells(shapes, L))).toEqual(sorted(want))
  expect(want.length).toBeLessThan(cellsOf(L).length)
  // what the fog shows agrees, cell by cell
  for (const c of cellsOf(L)) expect(pointRevealed(shapes, pt([c.x, c.y])), c.key).toBe(want.includes(c.key))
  // a dark map: within reach and lit, or within its sight in the dark (here none: only its own square)
  const darkSees = sightOf([eyeAt(wren, H, 0, groundOf(map, wren))], [], wholeMap(map), () => false, undefined, far)
  expect([darkSees(315, 315), darkSees(455, 315)]).toEqual([true, false])
  // empty: everything
  const all = nextSeen([], L, sightFor(map, [wren], []))!
  expect(seenCells(all, L).size).toBe(cellsOf(L).length)
  // 15 ft now: nothing new to write, and nothing seen is forgotten
  expect(nextSeen(shapes, L, sightFor(map, [wren], [], undefined, undefined, 210))).toBeUndefined()
})

test('33a: on a hex map, a hex is seen when its middle is within reach (in miles), and the hex a character stands in always', () => {
  const hexes = { size: 40, x: 40, y: 40, pointy: false, lines: true, numbers: false, miles: 6 }
  const map = { ...squares('m'), grid: undefined, hexes, fog: { on: true, uncover: 'party' as const, shapes: [], sees: 16.8 } } as WorldMap
  const L = latticeOf(map)
  expect(L.kind).toBe('hex')
  const far = seesFar(map, [])!
  // 16.8 miles is 2.8 hexes across (6 miles a hex)
  expect(far).toBeCloseTo(2.8 * Math.sqrt(3) * 40, 6)
  const middle = cellsOf(L).find((c) => c.x > 330 && c.x < 380 && c.y > 300 && c.y < 400)!
  const wren = { ...token('w', 'pc', [0, 0]), position: pt([middle.x, middle.y]) }
  const shapes = nextSeen([], L, sightFor(map, [wren], [], undefined, undefined, far))!
  const want = cellsOf(L)
    .filter((c) => Math.hypot(c.x - middle.x, c.y - middle.y) <= far)
    .map((c) => c.key)
  expect(sorted(seenCells(shapes, L))).toEqual(sorted(want))
  // two rings of hexes round the one it stands in, and the third ring but its six corners (3 hexes away): 31
  expect(want.length).toBe(31)
  // with no number: every hex
  expect(seenCells(nextSeen([], L, sightFor(map, [wren], []))!, L).size).toBe(cellsOf(L).length)
})
