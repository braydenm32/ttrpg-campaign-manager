import type { Browser, BrowserContext, Page } from '@playwright/test'
import { closeNote, expect, open, test, mapTool } from './fixtures'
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
  foeSeenBy,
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
import { carriesForSight, clearKey, inputsKey } from '../src/sightNow'
import { doorsForPlayers } from '../src/cloud/livePins'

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
 * The sight as src/sightNow.ts works it out for a map in Party's view (its fog and light as given): the
 * eyes' clear line first, the carriers that count by it (carriesForSight: an eye's, a foe's carrying
 * its own light while an eye has a clear line to it, any other token's players get), then the lit part
 * and what is seen with it.
 */
function sightAsKept(map: WorldMap, pins: Pin[], walls: Segment[], loans?: TokenLoans) {
  const eyePins = eyesOf(pins, loans)
  const eyes = eyePins.map((p) => eyeAt(p, map.height, 0, groundOf(map, p)))
  const clear = sightOf(eyes, walls, wholeMap(map))
  const spots = (p: { position: XY; token?: Pin['token'] }) => tokenSpots(map, p)
  const clearAt = (at: XY[]) => at.some(([x, y]) => clear(x, y))
  const light = map.fog?.light
  const lights = light ? carriedLights(map, light, pins, carriesForSight(map, eyePins, (p) => clearAt(spots(p)))) : []
  const lit = light?.level === 'dark' ? litAt(allLights(map, light, undefined, [], lights), walls) : undefined
  const sees = lit ? sightOf(eyes, walls, wholeMap(map), lit) : clear
  return { sees, seen: (at: XY[]) => at.some(([x, y]) => sees(x, y)), clear: clearAt, spots, lights: lights.map((l) => l.id) }
}

/**
 * One look at the foes, as src/partySight.ts makes it: the sight as kept (sightAsKept), then the rule
 * (foesNow, each foe by foeSeenBy). Returns the pins and fog after it, and what it changed (undefined:
 * nothing, so nothing would be written).
 */
function look(map: WorldMap, pins: Pin[], fog: MapFog, walls: Segment[], light: MapLight, loans?: TokenLoans) {
  const m = { ...map, fog: { ...fog, light } }
  const s = sightAsKept(m, pins, walls, loans)
  const lent = (id: string) => !!loans?.[id]?.length
  const r = foesNow(pins, m.fog, foeSeenBy(s, m.fog), lent)
  if (!r) return { pins, fog, r, lights: s.lights }
  return {
    pins: pins.map((p) => (r.hide.includes(p.id) ? { ...p, visibility: 'gm' as const } : r.show.includes(p.id) ? { ...p, visibility: 'players' as const } : p)),
    fog: { ...fog, unseen: r.unseen },
    r,
    lights: s.lights,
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
  const at = (p: Pin[], shapes: FogShape[] = [ALL]) => inputsKey({ ...map, fog: { on: true, uncover: 'party', shapes, light } }, p, feet)
  const k = at(pins)
  expect(at(pins)).toBe(k)
  expect(at(pins.map((p) => (p.id === 'a' ? { ...p, position: pt([175, 105]) } : p)))).not.toBe(k)
  expect(at(pins.map((p) => (p.id === 'e' ? { ...p, visibility: 'gm' as const } : p)))).not.toBe(k)
  expect(at(pins.map((p) => (p.id === 'b' ? { ...p, position: pt([175, 455]) } : p)))).toBe(k)
  // (and whether each carrier stands in uncovered map: the foe at (600, 600) covered over, its light goes)
  expect(at(pins, [ALL, { id: 'c', mode: 'hide', points: [[0, 560], [140, 560], [140, 700], [0, 700]] }])).not.toBe(k)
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

  // A scout who carries a lantern but is hidden, and a foe with a torch the GM hid himself, in her view
  // in Party's view: their lights light nothing, for the picture or for the party.
  const scoutLight: MapLight = { level: 'dark', lights: [], carried: { s: 'lantern', f: 'torch' } }
  const party = { ...map, fog: { on: true, uncover: 'party' as const, shapes: [ALL], light: scoutLight } }
  const pins = [token('w', 'pc', [105, 175]), token('s', 'ally', [455, 175], { visibility: 'gm' }), token('f', 'foe', [245, 245], { visibility: 'gm' })]
  expect(carriedLights(party, scoutLight, pins)).toEqual([])
  const dark = sightAsKept(party, pins, walls)
  expect(dark.lights).toEqual([])
  expect([dark.sees(455, 175), dark.sees(245, 245), dark.sees(315, 175)]).toEqual([false, false, false])
  // shown, the same scout lights it all up (and so is seen there)
  const shown = sightAsKept(
    party,
    pins.map((p) => (p.id === 's' ? { ...p, visibility: 'players' as const } : p)),
    walls,
  )
  expect([shown.sees(455, 175), shown.sees(315, 175)]).toEqual([true, true])
})

test('S1: on a dark map a foe carrying a torch is seen by the eyes’ clear line alone: it walks out of view and goes out of sight, its torch with it; walked back into view in the dark it is shown again, torch and all; one the GM hid stays hidden and lights nothing; every look after the first writes nothing', () => {
  const map = squares('m')
  // a short wall down x 350, from y 420 to y 630
  const walls: Segment[] = [[350, 420, 350, 630]]
  const light: MapLight = { level: 'dark', lights: [], carried: { f1: 'torch' } }
  const fog: MapFog = { on: true, uncover: 'party', shapes: [ALL] }
  // Wren carries nothing; a goblin with a torch stands in her view, lit by its own torch.
  let pins: Pin[] = [token('w', 'pc', [105, 525]), token('f1', 'foe', [245, 525])]
  let state = look(map, pins, fog, walls, light)
  expect(state.r).toBeUndefined()
  expect(state.lights).toEqual(['f1'])
  // It walks behind the wall: out of sight (hidden and listed), its torch gone with it, in the same look.
  pins = pins.map((p) => (p.id === 'f1' ? { ...p, position: pt([455, 525]) } : p))
  state = look(map, pins, fog, walls, light)
  expect(state.r).toEqual({ show: [], hide: ['f1'], unseen: ['f1'] })
  expect(state.lights).toEqual([])
  // The next look: nothing changes (no circle).
  expect(look(map, state.pins, state.fog, walls, light).r).toBeUndefined()
  // Walked back into her clear line while out of sight, to a spot nothing else lights: lit by its own
  // torch, so shown again at once, torch and all; and the next look changes nothing.
  pins = state.pins.map((p) => (p.id === 'f1' ? { ...p, position: pt([245, 525]) } : p))
  const back = look(map, pins, state.fog, walls, light)
  expect(back.r).toEqual({ show: ['f1'], hide: [], unseen: undefined })
  expect(back.lights).toEqual(['f1'])
  expect(look(map, back.pins, back.fog, walls, light).r).toBeUndefined()
  // History never matters: shown or out of sight before, at the same spot it ends the same.
  const shownThere = look(map, pins.map((p) => (p.id === 'f1' ? { ...p, visibility: 'players' as const } : p)), { ...state.fog, unseen: undefined }, walls, light)
  expect(shownThere.r).toBeUndefined()
  expect(shownThere.pins).toEqual(back.pins)

  // Two goblins: the one with the torch steps behind the wall while its light would still reach the
  // other, which stands in the dark in Wren's clear line (out of sight). The torch-bearer is decided by
  // line alone first (no line: out of sight, no light), so the other is never shown by a light about to go.
  const two: Pin[] = [token('w', 'pc', [105, 525]), token('f1', 'foe', [455, 525]), token('f2', 'foe', [455, 280], { visibility: 'gm' })]
  const listed: MapFog = { ...fog, unseen: ['f2'] }
  const one = look(map, two, listed, walls, light)
  expect(one.r).toEqual({ show: [], hide: ['f1'], unseen: ['f2', 'f1'] })
  expect(look(map, one.pins, one.fog, walls, light).r).toBeUndefined()
  // Back where Wren sees it: both shown in one look (the torch-bearer by line, the other by its light).
  const both = look(map, one.pins.map((p) => (p.id === 'f1' ? { ...p, position: pt([245, 525]) } : p)), one.fog, walls, light)
  expect(both.r).toEqual({ show: ['f1', 'f2'], hide: [], unseen: undefined })
  expect(look(map, both.pins, both.fog, walls, light).r).toBeUndefined()

  // One the GM hid himself (hidden, not listed): stays hidden in her clear line, and its torch lights
  // nothing (the other goblin, listed in the dark beside it, stays out of sight).
  const gms: Pin[] = [token('w', 'pc', [105, 525]), token('f1', 'foe', [245, 525], { visibility: 'gm' }), token('f2', 'foe', [245, 455], { visibility: 'gm' })]
  const hid = look(map, gms, { ...fog, unseen: ['f2'] }, walls, light)
  expect(hid.r).toBeUndefined()
  expect(hid.lights).toEqual([])
  // A foe in covered map is left to the fog and carries nothing there.
  const coveredFog: MapFog = { ...fog, shapes: [ALL, { id: 'c', mode: 'hide', points: [[70, 210], [210, 210], [210, 280], [70, 280]] }] }
  const under = look(map, [token('w', 'pc', [105, 525]), token('f1', 'foe', [245, 525])], coveredFog, walls, light)
  expect(under.r).toBeUndefined()
  expect(under.lights).toEqual([])
})

test('S1 + M1: the sight’s key holds carried lights only on a dark map, a foe carrying a light there shown or out of sight alike; the eyes’ clear line keeps its own key through a carrier’s move', () => {
  const light = (level: MapLight['level']): MapLight => ({ level, lights: [], carried: { f: 'torch', a: 'lantern' } })
  const feet = new Map<string, number>()
  const pins: Pin[] = [token('w', 'pc', [105, 105]), token('f', 'foe', [245, 245]), token('a', 'ally', [385, 385])]
  const moved = pins.map((p) => (p.id === 'f' ? { ...p, position: pt([315, 245]) } : p))
  const allyMoved = pins.map((p) => (p.id === 'a' ? { ...p, position: pt([455, 385]) } : p))
  const listed = pins.map((p) => (p.id === 'f' ? { ...p, visibility: 'gm' as const } : p))
  for (const level of ['day', 'dim'] as const) {
    const m = squares('m', { fog: { on: true, uncover: 'party', shapes: [ALL], light: light(level) } })
    // daylight and dim: the sight looks at no light, so a carrier moved keeps the key (no slow path)
    expect(inputsKey(m, moved, feet)).toBe(inputsKey(m, pins, feet))
    expect(inputsKey(m, allyMoved, feet)).toBe(inputsKey(m, pins, feet))
  }
  const dark = squares('m', { fog: { on: true, uncover: 'party', shapes: [ALL], light: light('dark') } })
  const k = inputsKey(dark, pins, feet)
  expect(inputsKey(dark, moved, feet)).not.toBe(k)
  expect(inputsKey(dark, allyMoved, feet)).not.toBe(k)
  // out of sight by the rule (hidden and listed): decided by line alone either way, so the same key
  expect(inputsKey({ ...dark, fog: { ...dark.fog!, unseen: ['f'] } }, listed, feet)).toBe(k)
  // hidden by the GM (not listed): it lights nothing, so the key changes
  expect(inputsKey(dark, listed, feet)).not.toBe(k)
  // the clear line's own key: a foe moved, shown or hidden keeps it; an eye moved doesn't
  expect(clearKey(dark, moved)).toBe(clearKey(dark, pins))
  expect(clearKey(dark, listed)).toBe(clearKey(dark, pins))
  expect(clearKey(dark, pins.map((p) => (p.id === 'w' ? { ...p, position: pt([175, 105]) } : p)))).not.toBe(clearKey(dark, pins))
})

// ---------- B1: a carried light under the fog ----------

/** The left half of a 700 × 700 map uncovered by hand (picture x below 350). */
const LEFT: FogShape = { id: 'left', mode: 'reveal', points: [[0, 0], [700, 0], [700, 350], [0, 350]] }

test('B1: a token standing in covered map carries no light: nothing round its spot is lit for players, not in the picture, not by litAt, not for a door; uncovered, it lights', async () => {
  const light: MapLight = { level: 'dark', lights: [], carried: { f: 'lantern' } }
  const map = squares('m', { fog: { on: true, shapes: [LEFT], light } })
  // a shown foe with a lantern (30 ft bright, 30 dim: 840 px) on the covered half, at (420, 350)
  const foe = token('f', 'foe', [420, 350])
  expect(carriedLights(map, light, [foe])).toEqual([])
  const lit = litAt(allLights(map, light, undefined, [], carriedLights(map, light, [foe])), [])
  expect([lit(300, 350), lit(100, 350)]).toEqual([false, false])
  // a door on the uncovered half, opened by the GM (a .dd2vtt map's door), lit only by that lantern: no badge
  const door = { ...map, fog: { ...map.fog!, portals: [[[330, 300], [370, 300]]] as [number, number][][], doors: { 0: 'open' as const } } }
  const lightNow = (pins: Pin[]) => async (m: WorldMap) => ({ level: 'dark' as const, walls: [] as Segment[], lights: allLights(m, m.fog!.light!, undefined, [], carriedLights(m, m.fog!.light, pins)), dim: [] })
  expect(await doorsForPlayers(door, lightNow([foe]))).toEqual([])
  // nor by a hidden carrier standing right by it
  const hidden = token('f', 'foe', [250, 350], { visibility: 'gm' })
  expect(await doorsForPlayers(door, lightNow([hidden]))).toEqual([])
  // shown on the uncovered half, the same lantern lights it all, and the door's badge goes
  const there = token('f', 'foe', [250, 350])
  expect(carriedLights(map, light, [there])).toHaveLength(1)
  const litThere = litAt(allLights(map, light, undefined, [], carriedLights(map, light, [there])), [])
  expect([litThere(300, 350), litThere(100, 350)]).toEqual([true, true])
  expect(await doorsForPlayers(door, lightNow([there]))).toEqual([{ at: [350, 300], open: true }])
  // the whole map uncovered: the one on the right lights too (the fog's shapes decide, so the picture's key, which holds them, follows)
  const all = { ...map, fog: { ...map.fog!, shapes: [ALL] } }
  expect(carriedLights(all, light, [foe])).toHaveLength(1)
})

test('B1: in Party’s view a character’s torch always counts for the sight (its own ground is always seen), the first look after it is switched on with the fog not in use too; any other token’s only while players get it', () => {
  const light: MapLight = { level: 'dark', lights: [], carried: { w: 'torch', s: 'lantern' } }
  // switched on from a dark map whose fog was on only for the dark: everything covered (partyFog), nothing seen yet
  const map = squares('m', { fog: { on: true, uncover: 'party', shapes: [], light } })
  const wren = token('w', 'pc', [105, 175])
  const scout = token('s', 'ally', [455, 175])
  const pins = [wren, scout]
  const counts = carriesForSight(map, eyesOf(pins))
  expect(carriedLights(map, light, pins, counts).map((c) => c.id)).toEqual(['w'])
  // (what players get now: neither, both stand in covered map)
  expect(carriedLights(map, light, pins)).toEqual([])
  // the first look: lit by her torch and in view, so uncovered at once, 25 ft away; the scout's lantern lights nothing
  const eyes = eyesOf(pins).map((p) => eyeAt(p, map.height, 0, groundOf(map, p)))
  const sees = sightOf(eyes, [], wholeMap(map), litAt(allLights(map, light, undefined, [], carriedLights(map, light, pins, counts)), []))
  const L = latticeOf(map)
  const shapes = nextSeen([], L, sees)!
  expect(pointRevealed(shapes, pt([455, 175]))).toBe(true)
  expect(pointRevealed(shapes, pt([665, 665]))).toBe(false)
  // after that look her spot is uncovered, so players get her and her torch counts for them too
  expect(carriedLights({ ...map, fog: { ...map.fog!, shapes } }, light, pins).map((c) => c.id)).toEqual(['s', 'w'])
  // (the scout stands in what her torch lit: once uncovered, players get it and so its lantern)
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

test('M4: the sight’s key holds “They see” only on a map with no walls (the only one it counts on)', () => {
  const pins = [token('w', 'pc', [105, 105])]
  const feet = new Map<string, number>()
  const at = (sees: number | undefined, bare: boolean) => inputsKey(squares('m', { fog: { on: true, uncover: 'party', shapes: [], ...(sees ? { sees } : {}) } }), pins, feet, undefined, bare)
  // no walls: a new number is a new sight
  expect(at(30, true)).not.toBe(at(60, true))
  expect(at(30, true)).not.toBe(at(undefined, true))
  // walls: the number counts for nothing, so it changes nothing
  expect(at(30, false)).toBe(at(60, false))
  expect(at(30, false)).toBe(at(undefined, false))
  // (with none set, the key is the one the version before made, walls or not)
  expect(at(undefined, false)).toBe(at(undefined, true))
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

// ---------- in the app ----------

/**
 * A battle map drawn here, 10 × 10 squares of 70 px: a wall across picture y 280 with a door drawn shut
 * in it at x 175 (the next room above it), and a short wall down x 350 from y 280 to y 490, in the
 * party's room (as in tests/map-sight.spec.ts).
 */
const ROOMS = {
  background: 'stone',
  grid: 'square',
  gridSize: 70,
  scene: 'battle',
  style: 'classic',
  outside: 'ground',
  groundBase: 'stone',
  ground: [],
  shapes: [
    { id: 'test-wall-across', kind: 'line', style: 'wall', points: [[0, 280], [700, 280]], smooth: false },
    { id: 'test-wall-down', kind: 'line', style: 'wall', points: [[350, 280], [350, 490]], smooth: false },
    { id: 'test-door', kind: 'asset', asset: 'dg-door', variant: 0, at: [175, 280], size: 70, seed: 1, turn: 0 },
  ],
}

/** A plain picture w × h with squares drawn on, made in the page, as a PNG. */
const plainPicture = (p: Page, w: number, h: number) =>
  p.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#b8a888'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#3a3026'
      for (let x = 0; x <= w; x += 70) ctx.strokeRect(x, 0, 70, h)
      for (let y = 0; y <= h; y += 70) ctx.strokeRect(0, y, w, 70)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    },
    [w, h],
  )

/** Everything in a store of the app's database, read in the page. */
const readAll = <T,>(p: Page, store: string) =>
  p.evaluate(
    (store) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction(store, 'readonly').objectStore(store).getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve(all.result)
          }
        }
      }),
    store,
  ) as Promise<T[]>

/** How bright a spot of a file's picture is on average (0 to 255), the 16 px round picture pixel (x, y) of a 700-wide map. */
function brightness(page: Page, id: string, [x, y]: XY) {
  return page.evaluate(
    ({ id, x, y }) =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const get = idb.transaction('assets', 'readonly').objectStore('assets').get(id)
          get.onerror = () => reject(get.error)
          get.onsuccess = async () => {
            idb.close()
            if (!get.result) return resolve(-1)
            const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
            const k = bmp.width / 700
            const c = document.createElement('canvas')
            c.width = c.height = 16
            const ctx = c.getContext('2d')!
            ctx.drawImage(bmp, (x - 8) * k, (y - 8) * k, 16 * k, 16 * k, 0, 0, 16, 16)
            const d = ctx.getImageData(0, 0, 16, 16).data
            let sum = 0
            for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3
            resolve(Math.round(sum / 256))
          }
        }
      }),
    { id, x, y },
  )
}

/** Tells the app in a page that a record changed under it (as another tab would), so it reads it again. */
const tell = (p: Page, table: string, id: string) =>
  p.evaluate(
    ([table, id]) => {
      const bc = new BroadcastChannel('x-storagemutated-1')
      bc.postMessage({ [`idb://ttrpg-campaign-manager/${table}/`]: { from: id, to: id, d: 1, l: null, r: null } })
      bc.close()
    },
    [table, id],
  )

/**
 * For addInitScript: every pin row the page's database holds after a write, in window.pinWrites, and
 * every party's view mark written to the device's storage, in window.sightMarks (as in map-sight.spec).
 */
function recordWrites() {
  const w = window as unknown as { pinWrites: { id: unknown; position: unknown; visibility: unknown; tx: number }[]; sightMarks: string[] }
  w.pinWrites = []
  w.sightMarks = []
  // (each write with the number of the transaction it was in, so "one write" can be told from two)
  const txs = new WeakMap<IDBTransaction, number>()
  let n = 0
  const keep = (store: IDBObjectStore, value: unknown) => {
    if (store.name !== 'pins' || !value || typeof value !== 'object') return
    const v = value as Record<string, unknown>
    const t = store.transaction
    if (!txs.has(t)) txs.set(t, ++n)
    const tx = txs.get(t)!
    t.addEventListener('complete', () => w.pinWrites.push({ id: v.id, position: v.position, visibility: v.visibility, tx }))
  }
  const put = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
    keep(this, value)
    return put.call(this, value, key)
  }
  const add = IDBObjectStore.prototype.add
  IDBObjectStore.prototype.add = function (value: unknown, key?: IDBValidKey) {
    keep(this, value)
    return add.call(this, value, key)
  }
  const update = IDBCursor.prototype.update
  IDBCursor.prototype.update = function (value: unknown) {
    if (this.source instanceof IDBObjectStore) keep(this.source, value)
    return update.call(this, value)
  }
  const setItem = Storage.prototype.setItem
  Storage.prototype.setItem = function (key: string, value: string) {
    if (key.startsWith('atlas.sightWrote.') || key.startsWith('atlas.partySight.')) w.sightMarks.push(key)
    return setItem.call(this, key, value)
  }
}
const pinWrites = (p: Page) => p.evaluate(() => (window as unknown as { pinWrites: unknown[] }).pinWrites.length)
/** The pin writes recorded since `from` (a count from pinWrites), of one pin. */
const writesOf = (p: Page, id: string, from: number) =>
  p.evaluate(([id, from]) => (window as unknown as { pinWrites: { id: string; position: XY; visibility: string; tx: number }[] }).pinWrites.slice(from as number).filter((w) => w.id === id), [id, from] as const)

/** Where a picture point of the 700 × 700 map is on the GM's screen. */
async function onGmScreen(p: Page, [x, y]: XY) {
  await drawn(p)
  const box = (await p.locator('.leaflet-image-layer').first().boundingBox())!
  return { x: box.x + (x / 700) * box.width, y: box.y + (y / 700) * box.height }
}

/** The GM drags a token on their map from one picture point to another. */
async function gmDrag(p: Page, from: XY, to: XY) {
  // (a note, such as the one that the map is on players' screens, can sit over the foot of the map)
  await closeNote(p)
  const a = await onGmScreen(p, from)
  const b = await onGmScreen(p, to)
  await p.mouse.move(a.x, a.y)
  await p.mouse.down()
  await p.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 })
  await p.mouse.move(b.x, b.y, { steps: 5 })
  await p.mouse.up()
}
const sightMarks = (p: Page) => p.evaluate(() => (window as unknown as { sightMarks: string[] }).sightMarks.length)

/**
 * The GM's side, in a browser of its own, 1366 × 860: a new world (pretend cloud and live rooms) where
 * Sam has joined and plays Wren, these pages, a 700 × 700 map (drawn as ROOMS unless `drawing` is null)
 * with these tokens on it, open on the map's page (shown to players when `show`).
 */
async function gmMap(browser: Browser, name: string, pages: Row[], tokens: Row[], opts: { show?: boolean; init?: () => void; drawing?: object | null; more?: Record<string, unknown> } = {}) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  if (opts.init) await context.addInitScript(opts.init)
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  await fakeCloud(context, state)
  const page = await context.newPage()
  const gm = await fakeRealtime(page)
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  const w = new URL(page.url()).pathname.match(/^\/w\/[^/]+/)![0]
  const worldRow = (await readAll<Row>(page, 'worlds'))[0]
  const wid = worldRow.id as string
  state.worldId = wid
  const now = Date.now()
  await putRows(page, 'entities', pages.map((x) => ({ worldId: wid, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now, ...x })))
  await putRows(page, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
  await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
  state.world_members.push({ world_id: wid, user_id: 'u-sam', display_name: 'Sam', role: 'player', created_at: '2026-12-01T10:00:00Z' })
  state.character_claims.push({ world_id: wid, entity_id: 'test-wren', user_id: 'u-sam', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' })
  await open(page, `${w}/maps`)
  await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${name}.png`, mimeType: 'image/png', buffer: Buffer.from(await plainPicture(page, 700, 700), 'base64') })
  await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
  await page.waitForURL(/\/maps\/[^/]+$/)
  const map = (await readAll<Row & { name: string }>(page, 'maps')).find((m) => m.name === name)!
  await patchRecord(page, 'maps', map.id, { visibility: 'players', ...(opts.drawing === null ? {} : { drawing: opts.drawing ?? ROOMS }), ...opts.more })
  await putRows(page, 'pins', tokens.map((x) => ({ worldId: wid, mapId: map.id, kind: 'point', color: '#4fc3f7', visibility: 'players', note: '', ...x })))
  await open(page, `${w}/maps/${map.id}`)
  const mapId = map.id as string
  const fog = async () => (await getRecord(page, 'maps', mapId))!.fog as MapFog | undefined
  const lastMap = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}` && Array.isArray(x.payload.pins)).at(-1)?.payload
  const sent = () => lastMap()?.pins as { id: string; label: string }[] | undefined
  if (opts.show) {
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    await expect.poll(() => sent()?.length, { timeout: 20_000 }).toBe(tokens.filter((t) => t.visibility !== 'gm').length)
  }
  return { context, page, gm, wid, mapId, fog, sent, path: `${w}/maps/${map.id}` }
}

/** Whether a picture point is uncovered by the fog as stored. */
const open_ = (fog: MapFog | undefined, at: XY) => !!fog?.on && pointRevealed(fog.shapes, pt(at))

/** The players' picture of a map once it is made (after `after`, a version), and its version. */
async function playersPicture(host: Page, fog: () => Promise<MapFog | undefined>, after = 0) {
  await expect
    .poll(
      async () => {
        const f = await fog()
        if (!f?.imageId || !f.renderedFrom) return 0
        const a = (await getRecord(host, 'assets', f.imageId)) as (Row & { updatedAt?: number }) | undefined
        return (a?.updatedAt ?? 0) > after ? 1 : 0
      },
      { timeout: 20_000 },
    )
    .toBe(1)
  const f = (await fog())!
  return { id: f.imageId!, v: ((await getRecord(host, 'assets', f.imageId!)) as Row & { updatedAt?: number }).updatedAt ?? 0 }
}

test('in the app 31a: on a dark map in Party’s view, “Carries: Torch” on a character’s card lights its reach for players and for the party’s sight, walls stopping it, and follows it; a hidden token’s and an out-of-sight foe’s light count for nothing; a second look writes nothing; the entry goes with the pin', async ({ browser }) => {
  test.setTimeout(240_000)
  let context: BrowserContext | undefined
  try {
    const WREN: XY = [105, 455]
    const GOB: XY = [245, 595]
    const it = await gmMap(
      browser,
      'Test carries',
      [{ id: 'test-wren', type: 'pc', name: 'Wren' }],
      [
        { id: 'test-t-wren', label: 'Wren', position: pt(WREN), token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-gob', label: 'Enemy 1', position: pt(GOB), color: '#e57373', token: { side: 'foe' } },
        { id: 'test-t-scout', label: 'Ally 1', position: pt([455, 630]), token: { side: 'ally' }, visibility: 'gm' },
      ],
      { show: true, init: recordWrites },
    )
    context = it.context
    const { page: host, mapId, fog, sent } = it
    // Dark, the fog on only for the dark (as the Light bar does it), no lights; then Party's view.
    await patchRecord(host, 'maps', mapId, { fog: { on: true, shapes: [{ id: 'light:all', mode: 'reveal', points: [[0, 0], [0, 700], [700, 700], [700, 0]] }], light: { level: 'dark', lights: [], fogForLight: true } } })
    await open(host, it.path)
    await (await mapTool(host, 'What players see')).click()
    await host.locator('.players-see').getByRole('radio', { name: 'Party’s view' }).click()
    await expect.poll(async () => (await fog())?.uncover).toBe('party')
    await (await mapTool(host, 'Tokens')).click()
    const NEAR: XY = [245, 455]
    const BEHIND: XY = [525, 385]
    const FAR: XY = [665, 665]
    // No light and no sight in the dark: only the square she stands on is uncovered; the goblin stands
    // under the fog (left to it), so players don't get it.
    await expect.poll(async () => open_(await fog(), WREN), { timeout: 20_000 }).toBe(true)
    expect(open_(await fog(), NEAR)).toBe(false)
    await expect.poll(() => sent()?.map((x) => x.id), { timeout: 20_000 }).toEqual(['test-t-wren'])

    // Her card: Carries a torch. Kept in the fog, never on the pin.
    await host.locator('.token-row').filter({ hasText: 'Wren' }).first().getByRole('button').click()
    const card = host.locator('.token-card')
    const carries = card.getByRole('combobox', { name: 'The light this token carries', exact: true })
    await expect(carries).toHaveValue('')
    // (M6: one pattern for every kind, its name as the pick-list shows it)
    await carries.selectOption('spell')
    await expect(host.locator('.undo-toast')).toContainText('“Wren” now carries: Light (the spell).')
    await carries.selectOption('')
    await expect(host.locator('.undo-toast')).toContainText('“Wren” now carries nothing.')
    await expect.poll(async () => (await fog())?.light?.carried ?? null).toBeNull()
    await carries.selectOption('torch')
    await expect(host.locator('.undo-toast')).toContainText('“Wren” now carries: Torch.')
    await expect.poll(async () => (await fog())?.light?.carried).toEqual({ 'test-t-wren': 'torch' })
    expect(JSON.stringify(await getRecord(host, 'pins', 'test-t-wren'))).not.toContain('torch')
    // Lit within its 40 ft and in view: uncovered, the goblin seen and shown again; behind the short
    // wall and past its reach: not.
    await expect.poll(async () => { const f = await fog(); return [NEAR, GOB].map((at) => open_(f, at)) }, { timeout: 20_000 }).toEqual([true, true])
    expect([open_(await fog(), BEHIND), open_(await fog(), FAR)]).toEqual([false, false])
    await expect.poll(async () => (await getRecord(host, 'pins', 'test-t-gob'))!.visibility, { timeout: 20_000 }).toBe('players')
    await expect.poll(() => sent()?.map((x) => x.id).sort(), { timeout: 20_000 }).toEqual(['test-t-gob', 'test-t-wren'])
    // The players' picture: bright round her, dark past the torch.
    let p = await playersPicture(host, fog)
    await expect.poll(() => brightness(host, p.id, NEAR), { timeout: 20_000 }).toBeGreaterThan(40)
    expect(await brightness(host, p.id, FAR)).toBeLessThan(25)
    if (process.env.SHOTS_DIR) await host.screenshot({ path: `${process.env.SHOTS_DIR}/answers-carries-card.png` })

    // She goes through to the room above: the light goes with her. Her old spot stays uncovered (seen)
    // but is dark now; the room above is lit and seen; the goblin, in the dark now, goes out of sight.
    const ABOVE: XY = [595, 175]
    await patchRecord(host, 'pins', 'test-t-wren', { position: pt(ABOVE) })
    await tell(host, 'pins', 'test-t-wren')
    await expect.poll(async () => open_(await fog(), [455, 175]), { timeout: 20_000 }).toBe(true)
    await expect.poll(async () => (await getRecord(host, 'pins', 'test-t-gob'))!.visibility, { timeout: 20_000 }).toBe('gm')
    p = await playersPicture(host, fog, p.v)
    await expect.poll(() => brightness(host, p.id, [455, 175]), { timeout: 20_000 }).toBeGreaterThan(40)
    await expect.poll(() => brightness(host, p.id, NEAR), { timeout: 20_000 }).toBeLessThan(25)
    expect(open_(await fog(), NEAR)).toBe(true)

    // A hidden scout with a lantern and the goblin (out of sight) with a torch: neither lights anything,
    // and the goblin stays out of sight. In the same write a candle goes down in the far corner of the
    // room above, so the players' picture is surely made again: the one looked at has the candle in it.
    const f0 = (await fog())!
    const CANDLE: XY = [35, 35]
    await patchRecord(host, 'maps', mapId, {
      fog: { ...f0, light: { ...f0.light!, lights: [...f0.light!.lights, { id: 'test-candle', kind: 'candle', at: pt(CANDLE), bright: 70, dim: 70 }], carried: { ...f0.light!.carried, 'test-t-scout': 'lantern', 'test-t-gob': 'torch' } } },
    })
    await tell(host, 'maps', mapId)
    p = await playersPicture(host, fog, p.v)
    await expect.poll(() => brightness(host, p.id, CANDLE), { timeout: 20_000 }).toBeGreaterThan(40)
    expect(await brightness(host, p.id, [455, 630])).toBeLessThan(25)
    expect(await brightness(host, p.id, GOB)).toBeLessThan(25)
    expect((await getRecord(host, 'pins', 'test-t-gob'))!.visibility).toBe('gm')
    expect((await fog())!.unseen).toEqual(['test-t-gob'])
    expect(sent()?.map((x) => x.id)).toEqual(['test-t-wren'])

    // Nothing changes, and a look is made again from the start (this device's note of what it last
    // worked out taken away): it writes no pin and no fog. And once more: not even a look.
    await host.waitForTimeout(2000)
    const pinsBefore = await pinWrites(host)
    const fogBefore = JSON.stringify(await fog())
    const marks = await sightMarks(host)
    await host.evaluate((id) => localStorage.removeItem(`atlas.partySight.${id}`), mapId)
    await tell(host, 'maps', mapId)
    await expect.poll(() => sightMarks(host), { timeout: 20_000 }).toBe(marks + 1)
    await host.waitForTimeout(1500)
    expect(await pinWrites(host)).toBe(pinsBefore)
    expect(JSON.stringify(await fog())).toBe(fogBefore)
    await tell(host, 'maps', mapId)
    await host.waitForTimeout(2000)
    expect(await sightMarks(host)).toBe(marks + 1)
    expect(await pinWrites(host)).toBe(pinsBefore)

    // Wren taken off the map: what she carried goes in the same write.
    if (!(await card.isVisible())) await host.locator('.token-row').filter({ hasText: 'Wren' }).first().getByRole('button').click()
    await card.getByRole('button', { name: 'Take off the map' }).click()
    await expect.poll(async () => (await fog())?.light?.carried).toEqual({ 'test-t-scout': 'lantern', 'test-t-gob': 'torch' })
    expect(await getRecord(host, 'pins', 'test-t-wren')).toBeFalsy()
  } finally {
    await context?.close()
  }
})

test('in the app M1: on a daylight map in Party’s view the GM drags a foe carrying a torch to another spot a character sees: its row is written once, shown, and never hidden on the way', async ({ browser }) => {
  test.setTimeout(120_000)
  let context: BrowserContext | undefined
  try {
    const WREN: XY = [105, 455]
    const GOB: XY = [245, 595]
    const TO: XY = [315, 595]
    const it = await gmMap(
      browser,
      'Test daylight carrier',
      [{ id: 'test-wren', type: 'pc', name: 'Wren' }],
      [
        { id: 'test-t-wren', label: 'Wren', position: pt(WREN), token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-gob', label: 'Enemy 1', position: pt(GOB), color: '#e57373', token: { side: 'foe' } },
      ],
      { show: true, init: recordWrites, more: { fog: { on: true, uncover: 'party', shapes: [ALL], light: { level: 'day', lights: [], carried: { 'test-t-gob': 'torch' } } } } },
    )
    context = it.context
    const { page: host } = it
    await expect.poll(() => it.sent()?.map((x) => x.id).sort(), { timeout: 20_000 }).toEqual(['test-t-gob', 'test-t-wren'])
    await (await mapTool(host, 'Tokens')).click()
    await host.waitForTimeout(1500)
    const from = await pinWrites(host)
    await gmDrag(host, GOB, TO)
    await expect.poll(async () => (await getRecord(host, 'pins', 'test-t-gob'))!.position).toEqual(pt(TO))
    await host.waitForTimeout(2500)
    const rows = await writesOf(host, 'test-t-gob', from)
    expect(rows.map((r) => [r.visibility, r.position])).toEqual([['players', pt(TO)]])
  } finally {
    await context?.close()
  }
})

test('in the app S1: on a dark map a foe carrying a torch dragged from out of sight into a character’s clear line is shown, and dragged behind a wall is put out of sight, each in the one write of the drag, and the same with the arrow keys and Move; two looks with nothing changed write nothing', async ({ browser }) => {
  test.setTimeout(180_000)
  let context: BrowserContext | undefined
  try {
    const WREN: XY = [105, 455]
    const HIDE: XY = [525, 385]
    const SEEN: XY = [245, 595]
    const it = await gmMap(
      browser,
      'Test dark carrier',
      [{ id: 'test-wren', type: 'pc', name: 'Wren' }],
      [
        { id: 'test-t-wren', label: 'Wren', position: pt(WREN), token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-gob', label: 'Enemy 1', position: pt(HIDE), color: '#e57373', token: { side: 'foe' }, visibility: 'gm' },
      ],
      { show: true, init: recordWrites, more: { fog: { on: true, uncover: 'party', shapes: [ALL], unseen: ['test-t-gob'], light: { level: 'dark', lights: [], carried: { 'test-t-gob': 'torch' } } } } },
    )
    context = it.context
    const { page: host, fog } = it
    const pin = async () => (await getRecord(host, 'pins', 'test-t-gob')) as Row & { position: XY; visibility: string }
    // Behind the short wall, out of sight: its torch lights nothing and it stays out of sight.
    await (await mapTool(host, 'Tokens')).click()
    await host.waitForTimeout(2000)
    expect((await pin()).visibility).toBe('gm')
    expect((await fog())!.unseen).toEqual(['test-t-gob'])
    // Dragged into Wren's clear line, a spot nothing else lights: shown in the drag's own write (lit by its torch).
    let from = await pinWrites(host)
    await gmDrag(host, HIDE, SEEN)
    await expect.poll(async () => (await pin()).position).toEqual(pt(SEEN))
    await host.waitForTimeout(2500)
    let rows = await writesOf(host, 'test-t-gob', from)
    expect(new Set(rows.map((r) => r.tx)).size).toBe(1)
    expect(rows.at(-1)!.visibility).toBe('players')
    expect((await pin()).visibility).toBe('players')
    expect((await fog())!.unseen ?? []).toEqual([])
    await expect.poll(() => it.sent()?.map((x) => x.id).sort(), { timeout: 20_000 }).toEqual(['test-t-gob', 'test-t-wren'])
    // Dragged behind the wall again: out of sight in the drag's own write, never written shown there.
    from = await pinWrites(host)
    await gmDrag(host, SEEN, HIDE)
    await expect.poll(async () => (await pin()).position).toEqual(pt(HIDE))
    await host.waitForTimeout(2500)
    rows = await writesOf(host, 'test-t-gob', from)
    expect(new Set(rows.map((r) => r.tx)).size).toBe(1)
    expect(rows.at(-1)!.visibility).toBe('gm')
    expect((await fog())!.unseen).toEqual(['test-t-gob'])
    await expect.poll(() => it.sent()?.map((x) => x.id), { timeout: 20_000 }).toEqual(['test-t-wren'])
    // Without a drag it is the same road (question 25, A11Y-3): the arrow keys bring it into the clear line, and Move and a
    // press put it back behind the wall, each decided in the one write. Carried over the clear line on the way, it is never written there.
    const token = host.locator('[data-moves="test-t-gob"]')
    from = await pinWrites(host)
    await token.focus()
    for (let i = 0; i < 4; i++) await host.keyboard.press('ArrowLeft')
    for (let i = 0; i < 3; i++) await host.keyboard.press('ArrowDown')
    await expect(host.locator('.carry-bar')).toContainText('Moving')
    await host.waitForTimeout(800)
    expect(await writesOf(host, 'test-t-gob', from)).toEqual([])
    await host.keyboard.press('Enter')
    await expect.poll(async () => (await pin()).position).toEqual(pt(SEEN))
    await host.waitForTimeout(2500)
    rows = await writesOf(host, 'test-t-gob', from)
    expect(new Set(rows.map((r) => r.tx)).size).toBe(1)
    expect(rows.at(-1)!.visibility).toBe('players')
    from = await pinWrites(host)
    await closeNote(host)
    await host.locator('.tokens-panel').getByRole('button', { name: 'Move', exact: true }).or(host.locator('.tokens-panel .token-row').filter({ hasText: 'Enemy 1' }).getByRole('button')).first().click()
    const move = host.locator('.tokens-panel').getByRole('button', { name: 'Move', exact: true })
    if (!(await host.locator('.carry-bar').isVisible())) await move.click()
    await expect(host.locator('.carry-bar')).toBeVisible()
    const spot = await onGmScreen(host, HIDE)
    await host.mouse.click(spot.x, spot.y)
    await expect.poll(async () => (await pin()).position).toEqual(pt(HIDE))
    await host.waitForTimeout(2500)
    rows = await writesOf(host, 'test-t-gob', from)
    expect(new Set(rows.map((r) => r.tx)).size).toBe(1)
    expect(rows.at(-1)!.visibility).toBe('gm')
    expect((await fog())!.unseen).toEqual(['test-t-gob'])
    await expect.poll(() => it.sent()?.map((x) => x.id), { timeout: 20_000 }).toEqual(['test-t-wren'])
    // Two looks with nothing changed (this device's note of what it last worked out taken away first): no pin, no fog written.
    await host.waitForTimeout(1500)
    const pinsBefore = await pinWrites(host)
    const fogBefore = JSON.stringify(await fog())
    const marks = await sightMarks(host)
    await host.evaluate((id) => localStorage.removeItem(`atlas.partySight.${id}`), it.mapId)
    await tell(host, 'maps', it.mapId)
    await expect.poll(() => sightMarks(host), { timeout: 20_000 }).toBe(marks + 1)
    await tell(host, 'maps', it.mapId)
    await host.waitForTimeout(2000)
    expect(await pinWrites(host)).toBe(pinsBefore)
    expect(JSON.stringify(await fog())).toBe(fogBefore)
  } finally {
    await context?.close()
  }
})

test('in the app B1: a foe with a lantern standing in covered map lights nothing on the players’ picture; the fog taken off its spot, it lights', async ({ browser }) => {
  test.setTimeout(120_000)
  let context: BrowserContext | undefined
  try {
    const light: MapLight = { level: 'dark', lights: [], carried: { 'test-t-gob': 'lantern' } }
    const it = await gmMap(browser, 'Test covered carrier', [], [{ id: 'test-t-gob', label: 'Enemy 1', position: pt([420, 350]), color: '#e57373', token: { side: 'foe' } }], {
      drawing: null,
      more: { grid: { size: 70, x: 0, y: 0, lines: true }, fog: { on: true, shapes: [LEFT], light } },
    })
    context = it.context
    const { page: host, mapId, fog } = it
    await (await mapTool(host, 'Show this map (live)')).click()
    await expect(host.locator('.map-live-chip')).toBeVisible()
    // Under the fog: players don't get the goblin, and its lantern lights nothing on their half.
    let p = await playersPicture(host, fog)
    expect(await brightness(host, p.id, [300, 350])).toBeLessThan(25)
    expect(await brightness(host, p.id, [100, 350])).toBeLessThan(25)
    expect(it.sent()?.map((x) => x.id) ?? []).toEqual([])
    // The fog taken off its spot (the whole map uncovered): the picture is made again, lit round it.
    await patchRecord(host, 'maps', mapId, { fog: { ...(await fog())!, shapes: [LEFT, ALL] } })
    await tell(host, 'maps', mapId)
    p = await playersPicture(host, fog, p.v)
    await expect.poll(() => brightness(host, p.id, [300, 350]), { timeout: 20_000 }).toBeGreaterThan(40)
    await expect.poll(() => it.sent()?.map((x) => x.id), { timeout: 20_000 }).toEqual(['test-t-gob'])
  } finally {
    await context?.close()
  }
})

test('in the app 31a and 33a: a backup keeps what each token carries under its new pin id, and “They see”, through a restore and a backup of that', async ({ page }) => {
  const W = crypto.randomUUID()
  const [map, pin, asset] = Array.from({ length: 3 }, () => crypto.randomUUID())
  const now = Date.now()
  const dot = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const backup = {
    format: 'campaign-codex-world',
    version: 1,
    exportedAt: new Date().toISOString(),
    world: { id: W, name: 'Test Carries Backup', description: '', system: 'System agnostic', createdAt: now, updatedAt: now },
    campaigns: [],
    entities: [],
    maps: [{ id: map, worldId: W, name: 'Map', imageId: asset, width: 700, height: 700, visibility: 'gm', grid: { size: 70, x: 0, y: 0, lines: true }, createdAt: now, fog: { on: true, uncover: 'party', shapes: [], sees: 30, light: { level: 'dark', lights: [], carried: { [pin]: 'torch' } } } }],
    pins: [{ id: pin, worldId: W, mapId: map, label: 'Wren', kind: 'point', position: [350, 350], color: '#000', visibility: 'players', note: '', token: { side: 'pc' } }],
    sounds: [],
    boards: [],
    sessions: [],
    assets: [{ id: asset, worldId: W, name: 'dot.png', mime: 'image/png', size: 68, tags: [], visibility: 'gm', createdAt: now, data: dot }],
  }
  const worldIds = async () => new Set((await readAll<Row>(page, 'worlds')).map((x) => x.id as string))
  const check = async (worldId: string) => {
    const m = (await readAll<Row & { fog?: MapFog }>(page, 'maps')).find((x) => x.worldId === worldId)!
    const p = (await readAll<Row>(page, 'pins')).find((x) => x.worldId === worldId)!
    expect(p.id).not.toBe(pin)
    expect(m.fog?.light?.carried).toEqual({ [p.id as string]: 'torch' })
    expect(m.fog?.sees).toBe(30)
  }
  const made: string[] = []
  try {
    await open(page, '/')
    const had = await worldIds()
    await page.locator('input[type=file]').first().setInputFiles({ name: 'test.codex.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await expect.poll(async () => [...(await worldIds())].filter((x) => !had.has(x)).length).toBe(1)
    const first = [...(await worldIds())].find((x) => !had.has(x))!
    made.push(first)
    await check(first)
    await open(page, `/w/${first}/settings?tab=data`)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download backup/ }).first().click()])
    await open(page, '/')
    const before = await worldIds()
    await page.locator('input[type=file]').first().setInputFiles(await download.path())
    // A backup of a world still here asks first (SAFETY-12): a second world, as before.
    await page.getByRole('dialog').getByRole('button', { name: 'Keep both' }).click()
    await expect.poll(async () => [...(await worldIds())].filter((x) => !before.has(x)).length).toBe(1)
    const second = [...(await worldIds())].find((x) => !before.has(x))!
    made.push(second)
    await check(second)
  } finally {
    await page.evaluate(
      (ids) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onerror = () => reject(req.error)
          req.onsuccess = () => {
            const idb = req.result
            const tables = ['worlds', 'campaigns', 'entities', 'maps', 'pins', 'sessions', 'assets', 'boards', 'sounds', 'history']
            const tx = idb.transaction(tables, 'readwrite')
            for (const t of tables) {
              const all = tx.objectStore(t).getAll()
              all.onsuccess = () => {
                for (const r of all.result as { id: string; worldId?: string }[]) if (ids.includes(t === 'worlds' ? r.id : (r.worldId ?? ''))) tx.objectStore(t).delete(r.id)
              }
            }
            tx.oncomplete = () => {
              idb.close()
              resolve()
            }
            tx.onerror = () => reject(tx.error)
          }
        }),
      made,
    )
  }
})

/** Takes the worlds with these ids, and everything in them, off the page's database (a test's own worlds). */
const dropWorlds = (page: Page, ids: string[]) =>
  page.evaluate(
    (ids) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tables = ['worlds', 'campaigns', 'entities', 'maps', 'pins', 'sessions', 'assets', 'boards', 'sounds', 'history']
          const tx = idb.transaction(tables, 'readwrite')
          for (const t of tables) {
            const all = tx.objectStore(t).getAll()
            all.onsuccess = () => {
              for (const r of all.result as { id: string; worldId?: string }[]) if (ids.includes(t === 'worlds' ? r.id : (r.worldId ?? ''))) tx.objectStore(t).delete(r.id)
            }
          }
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    ids,
  )

test('in the app S4: a restored world keeps its foes out of sight (the list under the new pin ids), “Sees in the dark” by the new pin ids and the GM’s own hooks by the new page ids; loans to the old world’s players don’t come along; and the same through a backup of that', async ({ page }) => {
  const W = crypto.randomUUID()
  const [map, wren, gob, pet, page_, asset] = Array.from({ length: 6 }, () => crypto.randomUUID())
  const now = Date.now()
  const dot = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  const hook = { id: 'h1', text: 'Owes the ferryman', at: now }
  const backup = {
    format: 'campaign-codex-world',
    version: 1,
    exportedAt: new Date().toISOString(),
    world: { id: W, name: 'Test Sight Backup', description: '', system: 'System agnostic', createdAt: now, updatedAt: now, gmScreen: { pages: [], rolls: [], tokenDark: { [wren]: 60 }, tokenLoans: { [pet]: ['u-sam'] }, hooks: { [page_]: [hook] } } },
    campaigns: [],
    entities: [{ id: page_, worldId: W, type: 'pc', name: 'Wren', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now }],
    maps: [{ id: map, worldId: W, name: 'Map', imageId: asset, width: 700, height: 700, visibility: 'gm', grid: { size: 70, x: 0, y: 0, lines: true }, createdAt: now, fog: { on: true, uncover: 'party', shapes: [], unseen: [gob] } }],
    pins: [
      { id: wren, worldId: W, mapId: map, label: 'Wren', kind: 'point', position: [350, 350], color: '#000', visibility: 'players', note: '', token: { side: 'pc' }, entityId: page_ },
      { id: gob, worldId: W, mapId: map, label: 'Enemy 1', kind: 'point', position: [105, 105], color: '#000', visibility: 'gm', note: '', token: { side: 'foe' } },
      { id: pet, worldId: W, mapId: map, label: 'Ally 1', kind: 'point', position: [595, 595], color: '#000', visibility: 'players', note: '', token: { side: 'ally' } },
    ],
    sounds: [],
    boards: [],
    sessions: [],
    assets: [{ id: asset, worldId: W, name: 'dot.png', mime: 'image/png', size: 68, tags: [], visibility: 'gm', createdAt: now, data: dot }],
  }
  const worldIds = async () => new Set((await readAll<Row>(page, 'worlds')).map((x) => x.id as string))
  const check = async (worldId: string) => {
    const m = (await readAll<Row & { fog?: MapFog }>(page, 'maps')).find((x) => x.worldId === worldId)!
    const pins = (await readAll<Row & { label: string }>(page, 'pins')).filter((x) => x.worldId === worldId)
    const idOf = (label: string) => pins.find((x) => x.label === label)!.id as string
    const pc = (await readAll<Row & { name: string }>(page, 'entities')).find((x) => x.worldId === worldId && x.name === 'Wren')!
    const w = (await readAll<Row & { gmScreen?: { tokenDark?: unknown; tokenLoans?: unknown; hooks?: unknown } }>(page, 'worlds')).find((x) => x.id === worldId)!
    expect(idOf('Enemy 1')).not.toBe(gob)
    // still out of sight by the rule (hidden and listed), never hidden by the GM's own hand
    expect(m.fog?.unseen).toEqual([idOf('Enemy 1')])
    expect(pins.find((x) => x.label === 'Enemy 1')!.visibility).toBe('gm')
    expect(w.gmScreen?.tokenDark).toEqual({ [idOf('Wren')]: 60 })
    expect(w.gmScreen?.hooks).toEqual({ [pc.id as string]: [hook] })
    expect(w.gmScreen?.tokenLoans).toBeUndefined()
  }
  const made: string[] = []
  try {
    await open(page, '/')
    const had = await worldIds()
    await page.locator('input[type=file]').first().setInputFiles({ name: 'test.codex.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await expect.poll(async () => [...(await worldIds())].filter((x) => !had.has(x)).length).toBe(1)
    const first = [...(await worldIds())].find((x) => !had.has(x))!
    made.push(first)
    await check(first)
    await open(page, `/w/${first}/settings?tab=data`)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download backup/ }).first().click()])
    await open(page, '/')
    const before = await worldIds()
    await page.locator('input[type=file]').first().setInputFiles(await download.path())
    // A backup of a world still here asks first (SAFETY-12): a second world, as before.
    await page.getByRole('dialog').getByRole('button', { name: 'Keep both' }).click()
    await expect.poll(async () => [...(await worldIds())].filter((x) => !before.has(x)).length).toBe(1)
    const second = [...(await worldIds())].find((x) => !before.has(x))!
    made.push(second)
    await check(second)
  } finally {
    await dropWorlds(page, made)
  }
})

test('in the app 32a: a token lent to a player uncovers the map in Party’s view and gets “Sees in the dark” from its page; the loan taken back, it uncovers nothing more', async ({ browser }) => {
  test.setTimeout(180_000)
  let context: BrowserContext | undefined
  try {
    const WREN: XY = [105, 455]
    const it = await gmMap(
      browser,
      'Test lent eye',
      [
        { id: 'test-wren', type: 'pc', name: 'Wren' },
        { id: 'test-rex', type: 'npc', name: 'Rex', fields: [{ key: 'Darkvision', value: '60 ft' }] },
      ],
      [
        { id: 'test-t-wren', label: 'Wren', position: pt(WREN), token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-rex', label: 'Rex', position: pt([595, 595]), token: { side: 'ally' }, entityId: 'test-rex' },
      ],
    )
    context = it.context
    const { page: host, wid, fog } = it
    await (await mapTool(host, 'What players see')).click()
    await host.locator('.players-see').getByRole('radio', { name: 'Party’s view' }).click()
    await expect.poll(async () => (await fog())?.uncover).toBe('party')
    await (await mapTool(host, 'Tokens')).click()
    // Behind the short wall from Wren: covered (Rex, not lent, is no eye).
    const BEHIND: XY = [525, 385]
    await expect.poll(async () => open_(await fog(), WREN), { timeout: 20_000 }).toBe(true)
    await host.waitForTimeout(1500)
    expect(open_(await fog(), BEHIND)).toBe(false)
    // Rex's card: his "Sees in the dark" from his page, for the GM alone until he is lent.
    await host.locator('.token-row').filter({ hasText: 'Rex' }).first().getByRole('button').click()
    const card = host.locator('.token-card')
    await expect(card.getByRole('spinbutton', { name: /Sees in the dark/ })).toHaveValue('60')
    await card.getByRole('checkbox', { name: 'Let Sam move this' }).click()
    await expect.poll(async () => ((await getRecord(host, 'worlds', wid)) as Row & { gmScreen?: { tokenLoans?: unknown } }).gmScreen?.tokenLoans).toEqual({ 'test-t-rex': ['u-sam'] })
    // Lent: one of the party's eyes at once, his "Sees in the dark" from his page.
    await expect.poll(async () => open_(await fog(), BEHIND), { timeout: 20_000 }).toBe(true)
    await expect(card.getByRole('spinbutton', { name: /Sees in the dark/ })).toHaveValue('60')
    if (process.env.SHOTS_DIR) await host.screenshot({ path: `${process.env.SHOTS_DIR}/answers-lent-eye.png` })
    // The loan taken back: he goes into the room above and uncovers nothing there.
    await card.getByRole('checkbox', { name: 'Let Sam move this' }).click()
    await expect.poll(async () => ((await getRecord(host, 'worlds', wid)) as Row & { gmScreen?: { tokenLoans?: unknown } }).gmScreen?.tokenLoans ?? null).toBeNull()
    await expect(card.getByRole('spinbutton', { name: /Sees in the dark/ })).toHaveValue('60')
    const ABOVE: XY = [455, 175]
    await patchRecord(host, 'pins', 'test-t-rex', { position: pt([595, 175]) })
    await tell(host, 'pins', 'test-t-rex')
    await host.waitForTimeout(2500)
    expect(open_(await fog(), ABOVE)).toBe(false)
    // Lent again: there at once.
    await card.getByRole('checkbox', { name: 'Let Sam move this' }).click()
    await expect.poll(async () => open_(await fog(), ABOVE), { timeout: 20_000 }).toBe(true)
  } finally {
    await context?.close()
  }
})

test('in the app 33a: “They see … ft” under How it lifts on a map with no walls: switched on with a number, only what is within reach is uncovered; emptied, all of it; a smaller number covers nothing; miles on hexes; no box on a map with walls, whose left-behind number counts for nothing; it fits the panel at 1366 px', async ({ browser }) => {
  test.setTimeout(180_000)
  let context: BrowserContext | undefined
  try {
    const WREN: XY = [105, 455]
    const it = await gmMap(browser, 'Test they see', [{ id: 'test-wren', type: 'pc', name: 'Wren' }], [{ id: 'test-t-wren', label: 'Wren', position: pt(WREN), token: { side: 'pc' }, entityId: 'test-wren' }], {
      show: true,
      drawing: null,
      more: { grid: { size: 70, x: 0, y: 0, lines: true }, fog: { on: false, shapes: [], sees: 30 } },
    })
    context = it.context
    const { page: host, mapId, fog } = it
    await (await mapTool(host, 'What players see')).click()
    const bar = host.locator('.players-see .see-lifts')
    const box = bar.getByRole('spinbutton', { name: /They see/ })
    // By hand: no box.
    await expect(bar.getByRole('radio', { name: 'By hand' })).toHaveAttribute('aria-checked', 'true')
    await expect(box).toHaveCount(0)

    // Party's view with the fog not in use and 30 ft set: everything covered but what is within 30 ft.
    await bar.getByRole('radio', { name: 'Party’s view' }).click()
    await expect(box).toHaveValue('30')
    await expect(bar.locator('.tokens-sees')).toContainText('ft')
    const IN: XY = [455, 455]
    const OUT: XY = [595, 595]
    await expect.poll(async () => { const f = await fog(); return [WREN, IN, [105, 105] as XY, OUT].map((at) => open_(f, at)) }, { timeout: 20_000 }).toEqual([true, true, true, false])
    // The box sits under the choice, inside the panel, and nothing in the part overlaps it.
    await drawn(host)
    const outer = (await bar.boundingBox())!
    const sees = (await bar.locator('.tokens-sees').boundingBox())!
    expect(sees.x).toBeGreaterThanOrEqual(outer.x)
    expect(sees.x + sees.width).toBeLessThanOrEqual(outer.x + outer.width)
    expect(sees.y).toBeGreaterThanOrEqual((await bar.getByRole('radiogroup', { name: 'Uncovering' }).boundingBox())!.y)
    const others = await bar.locator(':scope > *:not(.tokens-sees)').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as { x: number; y: number; width: number; height: number }))
    for (const o of others) {
      if (!o.width || !o.height) continue
      expect(o.x + o.width <= sees.x + 0.5 || sees.x + sees.width <= o.x + 0.5 || o.y + o.height <= sees.y + 0.5 || sees.y + sees.height <= o.y + 0.5, JSON.stringify(o)).toBe(true)
    }
    if (process.env.SHOTS_DIR) await host.screenshot({ path: `${process.env.SHOTS_DIR}/answers-they-see.png` })

    // Emptied: as far as the map goes.
    await box.fill('')
    await box.press('Enter')
    await expect(host.locator('.undo-toast')).toContainText('see as far as the map goes')
    await expect.poll(async () => (await fog())?.sees ?? null).toBeNull()
    await expect.poll(async () => open_(await fog(), OUT), { timeout: 20_000 }).toBe(true)
    // 15 ft now: nothing is covered again.
    await box.fill('15')
    await box.press('Enter')
    await expect.poll(async () => (await fog())?.sees).toBe(15)
    await host.waitForTimeout(2000)
    expect([open_(await fog(), OUT), open_(await fog(), [665, 105])]).toEqual([true, true])
    // 0 is empty, on purpose (M3): the number taken off, the box empty, as far as the map goes.
    await box.fill('0')
    await box.press('Enter')
    await expect(host.locator('.undo-toast')).toContainText('see as far as the map goes')
    await expect.poll(async () => (await fog())?.sees ?? null).toBeNull()
    await expect(box).toHaveValue('')
    // Its tip says so, and that a token lent to a player uncovers too (M7).
    await bar.locator('.tokens-sees .help-button').hover()
    // A long tip shows its first two sentences; More opens the rest (19a).
    await host.getByRole('tooltip').getByRole('button', { name: 'More of this tip' }).click()
    await expect(host.getByRole('tooltip')).toContainText('Leave it empty to see the whole map')
    await expect(host.getByRole('tooltip')).toContainText('Each character, and each token you lent to a player, uncovers')
    await bar.locator('.tokens-sees .help-button').click()
    await expect(host.getByRole('tooltip')).toHaveCount(0)
    await host.mouse.move(5, 5)
    await box.fill('15')
    await box.press('Enter')
    await expect.poll(async () => (await fog())?.sees).toBe(15)

    // A map with hexes and no squares: miles.
    await patchRecord(host, 'maps', mapId, { grid: null, hexes: { size: 40, x: 40, y: 40, miles: 6 } })
    await tell(host, 'maps', mapId)
    await expect(bar.locator('.tokens-sees')).toContainText('miles')

    // Walls (the rooms drawn): no box, and the 15 left behind counts for nothing: from scratch, Wren
    // sees as far as the walls let her (well past 15 ft), and not behind the short wall.
    const f = (await fog())!
    await patchRecord(host, 'maps', mapId, { hexes: null, drawing: ROOMS, fog: { ...f, shapes: [], sees: 15 } })
    await tell(host, 'maps', mapId)
    await expect(box).toHaveCount(0)
    await expect.poll(async () => open_(await fog(), [665, 665]), { timeout: 20_000 }).toBe(true)
    expect(open_(await fog(), [525, 385])).toBe(false)
    expect((await fog())?.sees).toBe(15)
  } finally {
    await context?.close()
  }
})

/** The Web Locks the browser holds and waits for, by name, as a page of the app's origin sees them. */
const locksNow = (p: Page) =>
  p.evaluate(async () => {
    const q = await navigator.locks.query()
    return { held: (q.held ?? []).map((l) => l.name ?? ''), pending: (q.pending ?? []).map((l) => l.name ?? '') }
  })
const howMany = (names: string[], name: string) => names.filter((n) => n === name).length

test('in the app S2: while a window of this version looks after a map, a tab of the version before (asking for “atlas-sight:<id>” and waiting, as it did) never gets it; two windows of this version take turns, one leaving the map hands the old name on with no gap, and closing the last lets it go', async ({ browser }) => {
  test.setTimeout(240_000)
  let context: BrowserContext | undefined
  try {
    // Wren in the room above the long wall; a foe in the room below, by the short wall's end. Party's view, nothing uncovered yet.
    const it = await gmMap(
      browser,
      'Test old tab',
      [{ id: 'test-wren', type: 'pc', name: 'Wren' }],
      [
        { id: 'test-t-wren', label: 'Wren', position: pt([105, 105]), token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-gob', label: 'Enemy 1', position: pt([175, 630]), color: '#e57373', token: { side: 'foe' } },
      ],
      { more: { fog: { on: true, uncover: 'party', shapes: [] } } },
    )
    context = it.context
    const { page: one, mapId, fog, path } = it
    const OLD = `atlas-sight:${mapId}`
    const GUARD = `atlas-sight-guard:${mapId}`
    const OWN = `atlas-sight-2:${mapId}`
    await expect.poll(async () => open_(await fog(), [105, 105]), { timeout: 20_000 }).toBe(true)
    await expect.poll(async () => howMany((await locksNow(one)).held, OLD)).toBe(1)
    const move = async (p: Page, id: string, at: XY) => {
      await patchRecord(p, 'pins', id, { position: pt(at) })
      await tell(p, 'pins', id)
    }

    // A tab of the version before on the same device: it asks for the old name exactly as it did (and
    // waits), and would count a look when it got it.
    const old = await context.newPage()
    await old.goto('/privacy.html')
    await old.evaluate((name) => {
      const w = window as unknown as { looks: number }
      w.looks = 0
      void navigator.locks.request(name, async () => {
        w.looks++
      })
    }, OLD)
    const looks = () => old.evaluate(() => (window as unknown as { looks: number }).looks)

    // Wren walks into the room below: this window works it out; the old tab gets nothing.
    await move(one, 'test-t-wren', [105, 455])
    await expect.poll(async () => open_(await fog(), [105, 630]), { timeout: 20_000 }).toBe(true)
    await one.waitForTimeout(1000)
    expect(await looks()).toBe(0)

    // A second window of this version on the same map: one holds the old name, the other waits its turn
    // to (never behind the old tab), and the work goes under this version's own lock, in turn.
    const two = await context.newPage()
    await open(two, path)
    await expect(two.locator('.leaflet-image-layer').first()).toBeVisible()
    await expect
      .poll(async () => {
        const l = await locksNow(one)
        return [howMany(l.held, OLD), howMany(l.pending, OLD), howMany(l.held, GUARD), howMany(l.pending, GUARD)]
      })
      .toEqual([1, 1, 1, 1])
    await move(two, 'test-t-wren', [595, 455])
    await expect.poll(async () => open_(await fog(), [630, 400]), { timeout: 20_000 }).toBe(true)
    await move(one, 'test-t-wren', [525, 525])
    await move(two, 'test-t-wren', [595, 455])
    await expect
      .poll(async () => {
        const l = await locksNow(one)
        return howMany(l.held, OWN) + howMany(l.pending, OWN)
      }, { timeout: 20_000 })
      .toBe(0)
    expect(await looks()).toBe(0)

    // The first window leaves the map (within the app): the second takes the old name from it, with no
    // moment it is free, and works the map out alone (a foe put where Wren can't see goes out of sight).
    await one.getByRole('navigation', { name: 'Atlas' }).getByRole('link', { name: 'Maps' }).click()
    await one.waitForURL(/\/maps$/)
    await expect
      .poll(async () => {
        const l = await locksNow(two)
        return [howMany(l.held, OLD), howMany(l.held, GUARD), howMany(l.pending, GUARD)]
      })
      .toEqual([1, 1, 0])
    await move(two, 'test-t-gob', [105, 350])
    await expect.poll(async () => (await getRecord(two, 'pins', 'test-t-gob'))!.visibility, { timeout: 20_000 }).toBe('gm')
    await two.waitForTimeout(1000)
    expect(await looks()).toBe(0)

    // The last window of this version that looks after the map closes: the old name goes with it.
    await two.close()
    await expect.poll(looks, { timeout: 10_000 }).toBe(1)
  } finally {
    await context?.close()
  }
})

test('in the app S2: where Web Locks are missing, Party’s view is worked out as before', async ({ browser }) => {
  test.setTimeout(180_000)
  let context: BrowserContext | undefined
  try {
    const it = await gmMap(browser, 'Test no locks', [{ id: 'test-wren', type: 'pc', name: 'Wren' }], [{ id: 'test-t-wren', label: 'Wren', position: pt([105, 105]), token: { side: 'pc' }, entityId: 'test-wren' }], {
      init: () => Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined, configurable: true }),
      more: { fog: { on: true, uncover: 'party', shapes: [] } },
    })
    context = it.context
    const { page, fog } = it
    expect(await page.evaluate(() => typeof navigator.locks)).toBe('undefined')
    await expect.poll(async () => open_(await fog(), [105, 105]), { timeout: 20_000 }).toBe(true)
    expect(open_(await fog(), [105, 630])).toBe(false)
    await patchRecord(page, 'pins', 'test-t-wren', { position: pt([105, 455]) })
    await tell(page, 'pins', 'test-t-wren')
    await expect.poll(async () => open_(await fog(), [105, 630]), { timeout: 20_000 }).toBe(true)
  } finally {
    await context?.close()
  }
})
