import { expect, test } from './fixtures'
import type { FogShape, MapFog, Pin, WorldMap } from '../src/db'
import { pointRevealed } from '../src/fog'
import { readVtt } from '../src/mapArt/vttImport'
import { litAt, type Segment } from '../src/mapLight'
import {
  byHandFog,
  cellsOf,
  darkFeetOf,
  darkPatches,
  darkvisionOf,
  eyeAt,
  eyesOf,
  foesBack,
  foesNow,
  isSeen,
  latticeOf,
  MOST_RECTS,
  nextSeen,
  partyFog,
  seenCells,
  seenShapes,
  sightOf,
  tokenSpots,
  uncoveredAt,
  wholeMap,
  withDark,
} from '../src/mapSight'
import { wallsOf } from '../src/mapWalls'

/**
 * Party's view (Round 4), the sums alone: what the player characters' tokens see (walls and doors
 * stopping them, the dark), the cells it is kept in as ordinary fog shapes, a GM's hand-made cover, foes
 * nobody sees, and "Sees in the dark" from a Darkvision detail.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type XY = [number, number]
const H = 700

/** A 10 × 10 squares map (70 px a square). */
const squares = (id: string, more: Partial<WorldMap> = {}) => ({ id, worldId: 'w', name: id, imageId: 'i', width: 700, height: H, visibility: 'players', createdAt: 1, grid: { size: 70, x: 0, y: 0, lines: true }, ...more }) as WorldMap
/** A picture point as a map point [y up, x]. */
const pt = ([x, y]: XY, h = H): XY => [h - y, x]
/** A rectangle of picture points as a hand-made fog shape. */
const rect = (id: string, mode: FogShape['mode'], x0: number, y0: number, x1: number, y1: number, h = H): FogShape => ({ id, mode, points: [pt([x0, y0], h), pt([x1, y0], h), pt([x1, y1], h), pt([x0, y1], h)] })
/** Every cell middle of a map, and whether the fog shows it. */
const shown = (map: WorldMap, shapes: FogShape[]) => cellsOf(latticeOf(map)).map((c) => ({ key: c.key, x: c.x, y: c.y, open: pointRevealed(shapes, pt([c.x, c.y], map.height)) }))

/** A .dd2vtt map, 10 × 10 squares of 70 px: a wall across picture y 210 with two doorways, at x 140–210 and 420–490, and their doors. */
const VTT = JSON.stringify({
  format: 0.3,
  resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 10 }, pixels_per_grid: 70 },
  line_of_sight: [
    [{ x: 0, y: 3 }, { x: 2, y: 3 }],
    [{ x: 3, y: 3 }, { x: 6, y: 3 }],
    [{ x: 7, y: 3 }, { x: 10, y: 3 }],
  ],
  objects_line_of_sight: [],
  portals: [
    { position: { x: 2.5, y: 3 }, bounds: [{ x: 2, y: 3 }, { x: 3, y: 3 }], rotation: 0, closed: true, freestanding: false },
    { position: { x: 6.5, y: 3 }, bounds: [{ x: 6, y: 3 }, { x: 7, y: 3 }], rotation: 0, closed: true, freestanding: false },
  ],
  image: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64'),
})
const measure = async () => ({ width: 700, height: 700 })
const noArt = async () => ({ vttParts: (() => ({ walls: [], objects: [], portals: [], lights: [] })) as never })

const token = (id: string, side: 'pc' | 'ally' | 'foe', at: XY, more: Partial<Pin> = {}) => ({ id, kind: 'point', position: pt(at), visibility: 'players', token: { side }, ...more }) as Pin & { position: XY }

test('a view is stopped by a wall and let through a door the GM opened, and shut again it stops it', async () => {
  const vtt = await readVtt(VTT, measure)
  const room = (doors: MapFog['doors']) => squares(`sight-door-${JSON.stringify(doors)}`, { fog: { on: true, shapes: [], walls: vtt.walls, portals: vtt.portals, doors } })
  const eye = eyeAt(token('pc', 'pc', [105, 455]), H)
  const sees = async (doors: MapFog['doors']) => sightOf([eye], (await wallsOf(room(doors), noArt)).walls, wholeMap(room(doors)))
  // beyond the wall, past the first door: (175, 105) is in line with it, (105, 105) is not
  const shut = await sees({})
  expect([shut(105, 455), shut(600, 600), shut(175, 105), shut(105, 105), shut(455, 35)]).toEqual([true, true, false, false, false])
  const open = await sees({ 0: 'open' })
  expect([open(175, 105), open(190, 35), open(105, 105), open(455, 35)]).toEqual([true, true, false, false])
  const again = await sees({ 0: 'shut' })
  expect(again(175, 105)).toBe(false)
  // a token whose middle is on a wall line still sees (a hair off it), on one side
  const onWall = sightOf([{ id: 'x', x: 70, y: 210, dark: 0 }], [[0, 210, 700, 210]], wholeMap(room({})))
  expect(onWall(70, 300) !== onWall(70, 100)).toBe(true)
})

test('on a dark map only what is lit for players is seen, plus what is within a token’s sight in the dark, walls stopping both', () => {
  // (a wall longer than the map, so nothing goes round its end)
  const walls: Segment[] = [[350, -1000, 350, 2000]]
  // a candle-sized light at (100, 100), 140 px, and another beyond the wall
  const lights = [
    { x: 100, y: 100, bright: 70, dim: 70 },
    { x: 600, y: 100, bright: 70, dim: 70 },
  ]
  const lit = litAt(lights, walls)
  const reach = wholeMap({ width: 700, height: 700 })
  const plain = sightOf([{ id: 'a', x: 100, y: 600, dark: 0 }], walls, reach, lit)
  // lit and in view; in view but dark; lit but beyond the wall
  expect([plain(100, 200), plain(300, 650), plain(600, 150)]).toEqual([true, false, false])
  // 30 ft in the dark: within 420 px, the wall still stopping it; lit or not past it
  const dark = sightOf([{ id: 'a', x: 100, y: 600, dark: 420 }], walls, reach, lit)
  expect([dark(300, 650), dark(100, 150), dark(330, 400), dark(400, 600), dark(300, 100), dark(600, 150)]).toEqual([true, true, true, false, false, false])
  // without the dark everything in view counts
  const dim = sightOf([{ id: 'a', x: 100, y: 600, dark: 0 }], walls, reach)
  expect([dim(300, 650), dim(300, 100), dim(400, 600)]).toEqual([true, true, false])
  // the patch players' picture shows dim: its view out to that reach, stopped by the wall
  const [patch] = darkPatches([{ id: 'a', x: 100, y: 600, dark: 420 }], walls)
  expect(Math.max(...patch.map(([x]) => x))).toBeLessThanOrEqual(350.01)
  expect(Math.min(...patch.map(([, y]) => y))).toBeLessThan(200)
  expect(darkPatches([{ id: 'b', x: 1, y: 1, dark: 0 }], walls)).toEqual([])
})

test('cells from a view: half squares, merged into rectangles that the fog check agrees with exactly', () => {
  const map = squares('sight-cells')
  const L = latticeOf(map)
  expect(L).toMatchObject({ kind: 'grid', step: 35, half: true })
  expect(cellsOf(L)).toHaveLength(400)
  // a room: walls round squares 0–3 across and 0–2 down (picture 0–280, 0–210), the eye in it
  const walls: Segment[] = [[280, 0, 280, 210], [0, 210, 280, 210]]
  const shapes = nextSeen([], L, sightOf([{ id: 'a', x: 105, y: 105, dark: 0 }], walls, wholeMap(map)))!
  // one rectangle, and the room exactly
  expect(shapes).toHaveLength(1)
  expect(shapes[0].id).toMatch(/^seen:/)
  expect(shapes[0].points).toEqual([pt([0, 0]), pt([280, 0]), pt([280, 210]), pt([0, 210])])
  for (const c of shown(map, shapes)) expect(c.open).toBe(c.x < 280 && c.y < 210)
  expect(seenCells(shapes, L).size).toBe(8 * 6)
})

test('any set of cells: runs along a row joined down the rows, few rectangles, and the fog check agrees with every cell', () => {
  const map = squares('sight-merge')
  const L = latticeOf(map)
  // an L shape: two rectangles
  const ell = new Set(['0,0', '1,0', '2,0', '0,1', '1,1', '2,1', '0,2', '0,3'])
  const two = seenShapes(ell, L)
  expect(two).toHaveLength(2)
  expect(two.every((s) => isSeen(s.id) && s.mode === 'reveal')).toBe(true)
  expect(new Set(shown(map, two).filter((c) => c.open).map((c) => c.key))).toEqual(ell)
  // a scatter, many times over
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let n = 0; n < 20; n++) {
    const cells = new Set(cellsOf(L).filter(() => rand() < 0.4).map((c) => c.key))
    const rects = seenShapes(cells, L)
    expect(new Set(shown(map, rects).filter((c) => c.open).map((c) => c.key))).toEqual(cells)
    expect(seenCells(rects, L)).toEqual(cells)
    expect(new Set(rects.map((r) => r.id)).size).toBe(rects.length)
  }
  // too many rectangles at half a square: whole squares instead (a square seen when any quarter is)
  const big = squares('sight-big', { width: 3500, height: 3500 })
  const BL = latticeOf(big)
  const chequer = new Set(cellsOf(BL).filter((c) => { const [a, b] = c.key.split(',').map(Number); return (a + b) % 2 === 0 }).map((c) => c.key))
  expect(seenShapes(chequer, { ...BL, half: false } as typeof BL).length).toBeGreaterThan(MOST_RECTS)
  const whole = seenShapes(chequer, BL)
  expect(whole.length).toBeLessThanOrEqual(MOST_RECTS)
  expect(shown(big, whole).every((c) => c.open)).toBe(true)
})

test('a hand-made cover forgets the seen cells it touches and wins, before or after them, until a character sees them again', () => {
  const map = squares('sight-cover')
  const L = latticeOf(map)
  // the party sees everything left of a wall at x 650
  const left = sightOf([{ id: 'a', x: 105, y: 105, dark: 0 }], [[650, 0, 650, 700]], wholeMap(map))
  const seen = nextSeen([], L, left)!
  expect(seen.length).toBe(1)
  // the GM covers a part by hand (ending part way across cells: every cell it touches is forgotten)
  const cover = rect('hand', 'hide', 400, 400, 620, 600)
  const after = [...seen, cover]
  const covered = (shapes: FogShape[]) => shown(map, shapes).filter((c) => !c.open).map((c) => c.key)
  expect(covered(after).filter((k) => Number(k.split(',')[0]) < 19)).toHaveLength(7 * 6)
  const forgot = seenCells(after, L)
  expect(['12,12', '17,16', '17,17', '11,11'].map((k) => forgot.has(k))).toEqual([false, false, false, false])
  expect(['10,12', '11,10', '18,18'].map((k) => forgot.has(k))).toEqual([true, true, true])
  // nothing new seen: nothing to write, the cover as it is
  expect(nextSeen(after, L, (x) => x < 300)).toBeUndefined()
  // something new is seen elsewhere: the group is written again at the end, without the covered cells
  const elsewhere = nextSeen(after, L, (x, y) => x > 680 && y > 680)!
  expect(elsewhere.findIndex((s) => s.id === 'hand')).toBe(0)
  expect(elsewhere.slice(1).every((s) => isSeen(s.id))).toBe(true)
  // the cover wins, whichever comes first in the list
  for (const shapes of [after, elsewhere]) {
    expect(pointRevealed(shapes, pt([500, 500]))).toBe(false)
    expect(pointRevealed(shapes, pt([610, 590]))).toBe(false)
    expect(pointRevealed(shapes, pt([100, 100]))).toBe(true)
  }
  // (written again, the whole cells it touched stay covered)
  expect(pointRevealed(elsewhere, pt([395, 395]))).toBe(false)
  expect(pointRevealed(elsewhere, pt([690, 690]))).toBe(true)
  // seen again: uncovered again (the party still looking at it, the next time what they see changes)
  expect(pointRevealed(nextSeen(after, L, left)!, pt([500, 500]))).toBe(true)
  const again = nextSeen(elsewhere, L, (x, y) => x > 400 && x < 470 && y > 400 && y < 470)!
  expect(pointRevealed(again, pt([440, 440]))).toBe(true)
  expect(pointRevealed(again, pt([550, 550]))).toBe(false)
  // "cover everything" leaves no shapes: nothing remembered
  expect(seenCells([], L).size).toBe(0)
  // other shapes keep their order and stay as they were
  const hands = [rect('r1', 'reveal', 0, 0, 10, 10), rect('h1', 'hide', 0, 0, 5, 5)]
  const next = nextSeen(hands, L, (x, y) => x > 600 && y > 600)!
  expect(next.slice(0, 2)).toEqual(hands)
})

test('seen cells only ever grow: nothing new seen, nothing to write; walking away forgets nothing', () => {
  const map = squares('sight-grow')
  const L = latticeOf(map)
  const walls: Segment[] = [[350, 0, 350, 700]]
  const left = sightOf([{ id: 'a', x: 105, y: 105, dark: 0 }], walls, wholeMap(map))
  const first = nextSeen([], L, left)!
  expect(nextSeen(first, L, left)).toBeUndefined()
  const right = sightOf([{ id: 'a', x: 600, y: 105, dark: 0 }], walls, wholeMap(map))
  const second = nextSeen(first, L, right)!
  expect(shown(map, second).every((c) => c.open)).toBe(true)
  expect(nextSeen(second, L, left)).toBeUndefined()
})

test('hexes are cells on a map with hexes and no squares, and a sixtieth of the longer side on a map with neither', () => {
  const hexMap = { ...squares('sight-hex'), grid: undefined, hexes: { size: 40, x: 40, y: 40, pointy: true, lines: true, numbers: true } } as WorldMap
  const L = latticeOf(hexMap)
  expect(L.kind).toBe('hex')
  const cells = new Set(cellsOf(L).filter((c) => c.x < 300 && c.y < 300).map((c) => c.key))
  const rects = seenShapes(cells, L)
  const open = new Set(cellsOf(L).filter((c) => pointRevealed(rects, pt([c.x, c.y]))).map((c) => c.key))
  expect(open).toEqual(cells)
  expect(seenCells(rects, L)).toEqual(cells)
  const plain = latticeOf({ ...squares('sight-plain'), grid: undefined, width: 1200, height: 600 } as WorldMap)
  expect(plain).toMatchObject({ kind: 'grid', step: 20 })
  expect(cellsOf(plain)).toHaveLength(60 * 30)
  // no walls: the whole map is seen at once
  const hm = { ...hexMap }
  expect(shown(hm, nextSeen([], L, sightOf([{ id: 'a', x: 300, y: 300, dark: 0 }], [], wholeMap(hm)))!).every((c) => c.open)).toBe(true)
})

test('whose eyes: player characters’ tokens players can see', () => {
  const pins = [
    token('pc', 'pc', [100, 100]),
    token('hidden', 'pc', [100, 100], { visibility: 'gm' }),
    token('secret', 'pc', [100, 100], { secretForYou: true }),
    token('ally', 'ally', [100, 100]),
    token('foe', 'foe', [100, 100]),
    { id: 'pin', kind: 'point', position: [1, 1], visibility: 'players' } as Pin,
    { id: 'party', kind: 'point', position: [1, 1], visibility: 'players', party: true } as Pin,
  ]
  expect(eyesOf(pins).map((p) => p.id)).toEqual(['pc'])
  expect(eyeAt(token('pc', 'pc', [120, 80]), H, 210)).toEqual({ id: 'pc', x: 120, y: 80, dark: 210 })
})

test('a foe no one sees is hidden and listed, and shown again when seen; big tokens by any square; one hidden on purpose stays hidden', () => {
  const map = squares('sight-foes')
  const walls: Segment[] = [[350, 0, 350, 700]]
  const sees = sightOf([{ id: 'a', x: 105, y: 105, dark: 0 }], walls, wholeMap(map))
  const L = latticeOf(map)
  // everything uncovered by hand, the party on the left
  const fog: MapFog = { on: true, shapes: [rect('all', 'reveal', 0, 0, 700, 700)], uncover: 'party' }
  const seen = (spots: XY[]) => spots.some(([x, y]) => sees(x, y))
  const spots = (p: Pin & { position: XY }) => tokenSpots(map, p)
  const pins = [
    token('left', 'foe', [175, 175]),
    token('right', 'foe', [525, 175]),
    token('ally', 'ally', [525, 175]),
    token('own', 'foe', [525, 245], { visibility: 'gm' }),
    // a Large one with its corner on the wall: its left squares are seen
    token('large', 'foe', [350, 350], { token: { side: 'foe', size: 'large' } }),
    // under covered map: nothing to do
    token('covered', 'foe', [525, 600]),
  ]
  const covered = { ...fog, shapes: [...fog.shapes, rect('c', 'hide', 420, 560, 700, 700)] }
  const a = foesNow(pins, covered, seen, spots)!
  expect(a).toEqual({ show: [], hide: ['right'], unseen: ['right'] })
  expect(tokenSpots(map, pins[4])).toHaveLength(4)
  // hidden as asked: now the GM's screen has it hidden and listed; nothing more to do while unseen
  const hiddenNow = pins.map((p) => (a.hide.includes(p.id) ? { ...p, visibility: 'gm' as const } : p))
  expect(foesNow(hiddenNow, { ...covered, unseen: a.unseen }, seen, spots)).toBeUndefined()
  // a character steps round the wall: shown again, off the list; the GM's own hidden foe stays hidden
  const everywhere = () => true
  expect(foesNow(hiddenNow, { ...covered, unseen: ['right', 'own-gone'] }, everywhere, spots)).toEqual({ show: ['right'], hide: [], unseen: undefined })
  // the GM unticks Hidden on a listed foe that no one sees: the rule hides it again at once
  const unticked = hiddenNow.map((p) => (p.id === 'right' ? { ...p, visibility: 'players' as const } : p))
  expect(foesNow(unticked, { ...covered, unseen: ['right'] }, seen, spots)).toEqual({ show: [], hide: ['right'], unseen: ['right'] })
  // the GM ticks Hidden on it: their own choice, taken off the list (that is done by the card) and left alone after
  expect(foesNow(hiddenNow, { ...covered, unseen: [] }, everywhere, spots)).toBeUndefined()
  // a foe the GM hid on purpose is never shown by the rule
  expect(foesNow([token('own', 'foe', [100, 100], { visibility: 'gm' })], fog, everywhere, spots)).toBeUndefined()
  // back to By hand: every listed foe is shown and the list cleared
  const listed = { ...covered, unseen: ['right', 'gone', 'left'] }
  expect(foesBack(hiddenNow, listed)).toEqual(['right'])
  expect(byHandFog(listed)).toEqual({ on: true, shapes: covered.shapes })
  expect(L.kind).toBe('grid')
  // the rule agrees with the fog check on what is uncovered
  expect(uncoveredAt(covered.shapes, pt([525, 600]))).toBe(pointRevealed(covered.shapes, pt([525, 600])))
})

test('switching Party’s view on: fog off becomes all covered; fog in use is kept; fog only for the dark counts as off', () => {
  expect(partyFog(undefined)).toEqual({ on: true, shapes: [], uncover: 'party' })
  const off: MapFog = { on: false, shapes: [rect('x', 'reveal', 0, 0, 10, 10)], doors: { a: 'open' } }
  expect(partyFog(off)).toEqual({ on: true, shapes: [], doors: { a: 'open' }, uncover: 'party' })
  const used: MapFog = { on: true, shapes: [rect('x', 'reveal', 0, 0, 10, 10)], imageId: 'img' }
  expect(partyFog(used)).toEqual({ ...used, uncover: 'party' })
  const forLight: MapFog = { on: true, shapes: [{ id: 'light:all', mode: 'reveal', points: [[0, 0], [0, 700], [700, 700], [700, 0]] }], light: { level: 'dark', lights: [], fogForLight: true } }
  expect(partyFog(forLight)).toEqual({ on: true, shapes: [], light: { level: 'dark', lights: [] }, uncover: 'party' })
  // the fog used since it came with the dark: kept
  const usedSince: MapFog = { ...forLight, shapes: [...forLight.shapes, rect('h', 'hide', 0, 0, 10, 10)] }
  expect(partyFog(usedSince).shapes).toEqual(usedSince.shapes)
})

test('“Sees in the dark” starts from the first number in a Darkvision detail, and the GM’s own number is kept only where it differs', () => {
  const page = (key: string, value: string) => ({ fields: [{ key: 'Speed', value: '30 ft' }, { key, value }] })
  expect(darkvisionOf(page('Darkvision', '60 ft.'))).toBe(60)
  expect(darkvisionOf(page('  darkVISION ', 'yes, 120 feet'))).toBe(120)
  expect(darkvisionOf(page('Darkvision', 'none'))).toBeUndefined()
  expect(darkvisionOf(page('Senses', 'darkvision 60 ft'))).toBeUndefined()
  expect(darkvisionOf(page('Darkvision', '99999'))).toBe(1000)
  expect(darkvisionOf(undefined)).toBeUndefined()
  const elf = page('Darkvision', '60')
  expect(darkFeetOf(undefined, 'p', elf)).toBe(60)
  expect(darkFeetOf({ p: 0 }, 'p', elf)).toBe(0)
  expect(darkFeetOf({ p: 30 }, 'p', undefined)).toBe(30)
  expect(darkFeetOf({ q: 30 }, 'p', undefined)).toBe(0)
  const alive = (id: string) => id !== 'gone'
  expect(withDark(undefined, 'p', 30, elf, alive)).toEqual({ p: 30 })
  expect(withDark({ p: 30 }, 'p', 60, elf, alive)).toBeUndefined()
  expect(withDark({ p: 30, gone: 10 }, 'p', undefined, elf, alive)).toEqual({ p: 0 })
  expect(withDark({ q: 10, gone: 10 }, 'p', undefined, undefined, alive)).toEqual({ q: 10 })
  expect(withDark({ q: 'x' as never }, 'p', 45.4, undefined, alive)).toEqual({ p: 45 })
})
