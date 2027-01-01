import type { Browser, BrowserContext, Page } from '@playwright/test'
import { closeNote, expect, open, test, mapTool } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'
import type { FogShape, MapFog, Pin, WorldMap } from '../src/db'
import { pointRevealed } from '../src/fog'
import { hexAt, hexCorners, hexMiddle } from '../src/hexGrid'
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
  groundOf,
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
  squareFeet,
  withDark,
  worksOutHere,
} from '../src/mapSight'
import { PICTURE_EVERY, partyPictures, pictureWait } from '../src/cloud/pictureHold'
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

/** `n` tiny walls (2 px) scattered up and to the left of (100, 100), all nearer to it than anything far away, blocking none of what is looked at. */
const tinyWalls = (n: number): Segment[] => {
  let seed = 11
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  return Array.from({ length: n }, () => {
    const x = -500 + rand() * 540
    const y = -500 + rand() * 540
    return [x, y, x + 2, y + 1] as Segment
  })
}

test('a far wall stops the party’s sight however many walls are nearer: past a doorway’s edge nothing is seen', () => {
  // a wall down x 3000, its doorway from y 900 to 1100
  const wall: Segment[] = [
    [3000, -20000, 3000, 900],
    [3000, 1100, 3000, 20000],
  ]
  const eye = { id: 'a', x: 100, y: 100, dark: 0 }
  // just outside the doorway's lower edge (as seen from the eye), beyond the wall; and inside it
  const edge = Math.atan2(900 - 100, 3000 - 100)
  const at = (a: number, x: number): XY => [x, 100 + (x - 100) * Math.tan(a)]
  const outside = [at(edge - 0.005, 3200), at(edge - 0.003, 4500), at(edge - 0.01, 9000)]
  const through = at(edge + 0.02, 6000)
  for (const n of [0, 450]) {
    const sees = sightOf([eye], [...wall, ...tinyWalls(n)], 12000)
    expect(outside.map(([x, y]) => sees(x, y)), `${n} tiny walls`).toEqual([false, false, false])
    expect(sees(...through), `${n} tiny walls`).toBe(true)
    expect(sees(2900, 1500), `${n} tiny walls`).toBe(true)
  }
})

test('a solid far wall: nothing behind it is seen, however many walls are nearer', () => {
  const wall: Segment[] = [[3000, -20000, 3000, 20000]]
  const eye = { id: 'a', x: 100, y: 100, dark: 0 }
  const behind: XY[] = [
    [3001, 100],
    [3500, 2000],
    [6000, -3000],
    [9000, 6000],
  ]
  for (const n of [0, 1600]) {
    const sees = sightOf([eye], [...wall, ...tinyWalls(n)], 12000)
    expect(behind.map(([x, y]) => sees(x, y)), `${n} tiny walls`).toEqual([false, false, false, false])
    expect(sees(2999, 100), `${n} tiny walls`).toBe(true)
  }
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
  // too many rectangles at half a square: whole squares instead, a square only when all four of its
  // quarters are seen or its own middle is (here: the left half of the map)
  const big = squares('sight-big', { width: 3500, height: 3500 })
  const BL = latticeOf(big)
  const chequer = new Set(cellsOf(BL).filter((c) => { const [a, b] = c.key.split(',').map(Number); return (a + b) % 2 === 0 }).map((c) => c.key))
  expect(seenShapes(chequer, { ...BL, half: false } as typeof BL).length).toBeGreaterThan(MOST_RECTS)
  const whole = seenShapes(chequer, BL, (x) => x < 1750)
  expect(whole.length).toBeLessThanOrEqual(MOST_RECTS)
  expect(shown(big, whole).every((c) => c.open === c.x < 1750)).toBe(true)
  expect(seenShapes(chequer, BL)).toEqual([])
})

test('whole squares (past MOST_RECTS): a square whose middle is behind a wall is never uncovered for the quarters of it that are seen', () => {
  const big = squares('sight-big-wall', { width: 3500, height: 3500 })
  const L = latticeOf(big)
  // seen: a chequer of half squares on the left (so there are too many rectangles), and everything up
  // to a wall at x 1780, which runs down the squares from x 1750 to 1820 left of their middles (1785)
  const sees = (x: number, y: number) => x < 1780 && (x > 1700 || (Math.floor(x / 35) + Math.floor(y / 35)) % 2 === 0)
  const shapes = nextSeen([], L, sees)!
  expect(shapes.length).toBeLessThanOrEqual(MOST_RECTS)
  for (let y = 35; y < 3500; y += 70) {
    // the quarter left of the wall was seen, but its square's middle wasn't: the square stays covered, the far side of the wall too
    expect(pointRevealed(shapes, pt([1767.5, y], 3500)), `row at ${y}`).toBe(false)
    expect(pointRevealed(shapes, pt([1800, y], 3500)), `row at ${y}`).toBe(false)
    // the squares left of them, whole and seen: uncovered
    expect(pointRevealed(shapes, pt([1715, y], 3500)), `row at ${y}`).toBe(true)
  }
})

test('a seen hex is uncovered as its own outline: no corner of a hex next to it, pointy or flat', () => {
  for (const pointy of [true, false]) {
    const map = { ...squares(`sight-hex-${pointy}`), grid: undefined, hexes: { size: 40, x: 40, y: 40, pointy, lines: true, numbers: true } } as WorldMap
    const L = latticeOf(map)
    const hx = map.hexes!
    const shapes = seenShapes(new Set(['3,3']), L)
    const [cx, cy] = hexMiddle(hx, { col: 3, row: 3 })
    expect(pointRevealed(shapes, pt([cx, cy]))).toBe(true)
    // the corners of the box round hex (3,3), just inside it: each lies in a hex next to it
    const [hw, hh] = pointy ? [(Math.sqrt(3) / 2) * 40, 40] : [40, (Math.sqrt(3) / 2) * 40]
    const corners: XY[] = [
      [cx + hw - 1, cy - hh + 1],
      [cx - hw + 1, cy - hh + 1],
      [cx + hw - 1, cy + hh - 1],
      [cx - hw + 1, cy + hh - 1],
    ]
    const others = corners.map((p) => ({ p, hex: hexAt(hx, p) })).filter(({ hex }) => !(hex.col === 3 && hex.row === 3))
    expect(others.length).toBe(4)
    if (pointy) expect(others.map(({ hex }) => `${hex.col},${hex.row}`)).toContain('4,2')
    for (const { p, hex } of others) expect(pointRevealed(shapes, pt(p)), `in hex ${hex.col},${hex.row}`).toBe(false)
    // a run of hexes is one outline, and reads back as those hexes exactly
    const run = new Set(['2,3', '3,3', '4,3', '5,3', '3,5'])
    const runs = seenShapes(run, L)
    expect(runs.length).toBe(pointy ? 2 : 5)
    expect(seenCells(runs, L)).toEqual(run)
    for (const c of cellsOf(L)) expect(pointRevealed(runs, pt([c.x, c.y])), c.key).toBe(run.has(c.key))
    for (const k of run) {
      const [col, row] = k.split(',').map(Number)
      for (const [x, y] of hexCorners(hx, { col, row })) {
        // a hair inside each corner of a seen hex is uncovered
        const [mx, my] = hexMiddle(hx, { col, row })
        expect(pointRevealed(runs, pt([x + (mx - x) * 0.02, y + (my - y) * 0.02])), `${k} corner`).toBe(true)
      }
    }
    // a cover by hand forgets the hexes it overlaps, and only those (not the ones its box reaches)
    const [ax, ay] = hexMiddle(hx, { col: 4, row: 3 })
    const cover: FogShape = { id: 'hand', mode: 'hide', points: [pt([ax - 5, ay - 5]), pt([ax + 5, ay - 5]), pt([ax + 5, ay + 5]), pt([ax - 5, ay + 5])] }
    const left = seenCells([...runs, cover], L)
    expect([...run].filter((k) => !left.has(k))).toEqual(['4,3'])
    // seen again later: a new group, with the forgotten hex left out until it is seen again
    const next = nextSeen([...runs, cover], L, (x, y) => Math.hypot(x - hexMiddle(hx, { col: 0, row: 0 })[0], y - hexMiddle(hx, { col: 0, row: 0 })[1]) < 1)!
    expect(next[0]).toEqual(cover)
    expect(seenCells(next, L)).toEqual(new Set([...run].filter((k) => k !== '4,3').concat('0,0')))
  }
})

test('every eye always sees the ground it stands on: in the dark with no light and no sight in the dark, and with a wall through it', () => {
  const map = squares('sight-own')
  const L = latticeOf(map)
  const wren = token('wren', 'pc', [105, 455])
  const nothingLit = () => false
  const own = eyeAt(wren, H, 0, groundOf(map, wren))
  const sees = sightOf([own], [], wholeMap(map), nothingLit)
  expect([sees(105, 455), sees(75, 425), sees(135, 485), sees(105, 525), sees(175, 455)]).toEqual([true, true, true, false, false])
  const shapes = nextSeen([], L, sees)!
  expect(pointRevealed(shapes, wren.position)).toBe(true)
  expect(seenCells(shapes, L)).toEqual(new Set(['2,12', '3,12', '2,13', '3,13']))
  // without its ground (as before): nothing at all
  expect(nextSeen([], L, sightOf([eyeAt(wren, H)], [], wholeMap(map), nothingLit))).toBeUndefined()
  // a Large token: the four squares it covers; on hexes: its hex; with neither: a token's width round it
  const large = token('big', 'pc', [140, 420], { token: { side: 'pc', size: 'large' } })
  expect(groundOf(map, large)).toHaveLength(4)
  const hexMap = { ...map, grid: undefined, hexes: { size: 40, x: 40, y: 40, pointy: true, lines: true, numbers: true } } as WorldMap
  expect(groundOf(hexMap, wren)).toEqual([hexCorners(hexMap.hexes!, hexAt(hexMap.hexes!, [105, 455]))])
  expect(groundOf({ ...map, grid: undefined } as WorldMap, wren)).toEqual([[[96.25, 446.25], [113.75, 446.25], [113.75, 463.75], [96.25, 463.75]]])
  // a wall through its square: it still sees all of its square, and nothing past the wall
  const walls: Segment[] = [[105, 0, 105, 700]]
  const walled = sightOf([own], walls, wholeMap(map))
  expect([walled(130, 455), walled(80, 455), walled(60, 455)]).toEqual([true, true, false])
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

test('a hand cover taken away (the fog tools’ Undo): what the party still sees is uncovered again at once, with no new look', () => {
  const map = squares('sight-uncover')
  const L = latticeOf(map)
  const left = sightOf([{ id: 'a', x: 105, y: 105, dark: 0 }], [[650, 0, 650, 700]], wholeMap(map))
  const seen = nextSeen([], L, left)!
  const cover = rect('hand', 'hide', 400, 400, 620, 600)
  const without = (shapes: FogShape[]) => shapes.filter((x) => x.id !== 'hand')
  // taken away before anything else changed: the seen cells before it uncover it again
  expect(pointRevealed(without([...seen, cover]), pt([500, 500]))).toBe(true)
  // taken away after the seen group was written again with the party still looking at it (it is in the group again)
  const looked = nextSeen([...seen, cover], L, (x, y) => left(x, y) || (x > 680 && y > 680))!
  expect(looked.findIndex((x) => x.id === 'hand')).toBe(0)
  expect(pointRevealed(without(looked), pt([500, 500]))).toBe(true)
  // looking again finds nothing new to write either way
  expect(nextSeen(without([...seen, cover]), L, left)).toBeUndefined()
  expect(nextSeen(without(looked), L, (x, y) => left(x, y) || (x > 680 && y > 680))).toBeUndefined()
})

test('which tab works out a map: the shown one only where it is kept live, any other only open and in front', () => {
  const at = (shown: boolean, keptHere: boolean, openHere: boolean, inFront: boolean) => worksOutHere({ shown, keptHere, openHere, inFront })
  // shown: the device that keeps it live, open or not, in front or not; never another device with it open in front
  expect([at(true, true, false, false), at(true, true, true, true), at(true, false, true, true), at(true, false, false, false)]).toEqual([true, true, false, false])
  // shown nowhere (or another map shown): only a tab with it open and in front, a mark of an old showing or not
  expect([at(false, false, true, true), at(false, true, true, true), at(false, true, true, false), at(false, true, false, true), at(false, false, true, false)]).toEqual([true, true, false, false, false])
})

test('the cloud copy of a Party’s view picture: not sent more often than every 10 s, sent once after changes stop, other pictures never held', () => {
  const party = partyPictures([
    { table: 'maps', data: { id: 'm1', fog: { on: true, uncover: 'party', imageId: 'pic-party' } } },
    { table: 'maps', data: { id: 'm2', fog: { on: true, imageId: 'pic-hand' } } },
    { table: 'maps', data: { id: 'm3', fog: { on: false, uncover: 'party', imageId: 'pic-off' } } },
  ])
  expect([...party]).toEqual(['pic-party'])
  // never sent, not in the cloud yet, or not a Party's view picture: it goes now
  expect(pictureWait('pic-party', true, party, undefined, 5000)).toBeUndefined()
  expect(pictureWait('pic-party', false, party, 1000, 2000)).toBeUndefined()
  expect(pictureWait('pic-hand', true, party, 1000, 2000)).toBeUndefined()
  expect(pictureWait('pic-off', true, party, 1000, 2000)).toBeUndefined()
  // A party walking for 25 s, the picture changing every second: sync runs at each change and when it
  // said it would wake; it goes up at most every PICTURE_EVERY, and once more after the last change.
  const changes = Array.from({ length: 26 }, (_, i) => i * 1000)
  const sends: number[] = []
  let changed = false
  let wake: number | undefined
  const sync = (now: number) => {
    if (!changed) return
    const until = pictureWait('pic-party', sends.length > 0, party, sends.at(-1), now)
    if (until === undefined) {
      sends.push(now)
      changed = false
      wake = undefined
    } else wake = Math.min(wake ?? Infinity, until)
  }
  for (let t = 0; t <= 60_000; t += 100) {
    if (changes.includes(t)) changed = true
    if (changes.includes(t) || t === wake) sync(t)
  }
  for (let i = 1; i < sends.length; i++) expect(sends[i] - sends[i - 1]).toBeGreaterThanOrEqual(PICTURE_EVERY)
  expect(sends.at(-1)).toBeGreaterThanOrEqual(25_000)
  expect(sends).toEqual([0, 10_000, 20_000, 30_000])
  expect(changed).toBe(false)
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
  // (whether a foe is seen: by any of its spots)
  const seen = (p: Pin & { position: XY }) => tokenSpots(map, p).some(([x, y]) => sees(x, y))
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
  const a = foesNow(pins, covered, seen)!
  expect(a).toEqual({ show: [], hide: ['right'], unseen: ['right'] })
  expect(tokenSpots(map, pins[4])).toHaveLength(4)
  // hidden as asked: now the GM's screen has it hidden and listed; nothing more to do while unseen
  const hiddenNow = pins.map((p) => (a.hide.includes(p.id) ? { ...p, visibility: 'gm' as const } : p))
  expect(foesNow(hiddenNow, { ...covered, unseen: a.unseen }, seen)).toBeUndefined()
  // a character steps round the wall: shown again, off the list; the GM's own hidden foe stays hidden
  const everywhere = () => true
  expect(foesNow(hiddenNow, { ...covered, unseen: ['right', 'own-gone'] }, everywhere)).toEqual({ show: ['right'], hide: [], unseen: undefined })
  // the GM unticks Hidden on a listed foe that no one sees: the rule hides it again at once
  const unticked = hiddenNow.map((p) => (p.id === 'right' ? { ...p, visibility: 'players' as const } : p))
  expect(foesNow(unticked, { ...covered, unseen: ['right'] }, seen)).toEqual({ show: [], hide: ['right'], unseen: ['right'] })
  // the GM ticks Hidden on it: their own choice, taken off the list (that is done by the card) and left alone after
  expect(foesNow(hiddenNow, { ...covered, unseen: [] }, everywhere)).toBeUndefined()
  // a foe the GM hid on purpose is never shown by the rule
  expect(foesNow([token('own', 'foe', [100, 100], { visibility: 'gm' })], fog, everywhere)).toBeUndefined()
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
  // (many sheets write it among the Senses)
  expect(darkvisionOf(page('Senses', 'darkvision 60 ft'))).toBe(60)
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

test('how far a page says it sees in the dark, however the distance is written: metres, yards and squares become feet, and what can’t be read says nothing', () => {
  const own: [string, number | undefined][] = [
    ['60', 60], ['60 ft.', 60], ['60ft', 60], ['60-foot', 60], ['60 feet', 60], ['60’', 60], ["60'", 60], ['1,000 ft', 1000], ['Yes (60 ft)', 60], ['range 60', 60], ['60 radius', 60], ['60 - see the notes', 60],
    ['18 m', 60], ['18m', 60], ['18 m.', 60], ['18 metres', 60], ['18 meters', 60], ['36 m', 120], ['9 m', 30], ['1,5 m', 5], ['22.5 m', 75], ['18 m (60 ft)', 60], ['60 ft (18 m)', 60], ['20 yards', 60],
    ['12 squares', 60], ['12 sq.', 60], ['1 square', 5],
    ['At level 5: 120 ft', 120], ['2nd level, 60 ft', 60], ['60 ft. (120 ft. from level 9)', 60],
    ['1/2 mile', undefined], ['1 mile', undefined], ['60 km', undefined], ['60 hexes', undefined], ['yes', undefined], ['', undefined], ['1.2.3', undefined], ['d20', undefined],
  ]
  for (const [value, feet] of own) expect(darkvisionOf({ fields: [{ key: 'Darkvision', value }] }), `Darkvision: ${value}`).toBe(feet)
  const senses: [string, number | undefined][] = [
    ['darkvision 60 ft., passive Perception 14', 60], ['blindsight 10 ft., Darkvision 120 ft.', 120], ['darkvision, 60 ft', 60], ['darkvision range 60', 60], ['darkvision (range 60 ft)', 60], ['darkvision with a range of 60 feet', 60], ['darkvision out to 18 m', 60], ['darkvision: 18 m, passive Perception 14', 60], ['darkvision 12 squares', 60], ['Darkvision – 60 ft', 60],
    ['darkvision, blindsight 10 ft', undefined], ['darkvision, passive Perception 14', undefined], ['darkvision 1 mile', undefined], ['passive Perception 14', undefined],
  ]
  for (const [value, feet] of senses) expect(darkvisionOf({ fields: [{ key: 'Senses', value }] }), `Senses: ${value}`).toBe(feet)
  // Squares are the map's own: 12 squares of 10 ft are 120 ft; feet and metres stay what they are.
  const page = (value: string) => ({ fields: [{ key: 'Darkvision', value }] })
  const tens = squareFeet({ grid: { size: 70, x: 0, y: 0, lines: true, feet: 10 } })
  expect([squareFeet(undefined), squareFeet({}), tens]).toEqual([5, 5, 10])
  expect([darkFeetOf(undefined, 'p', page('12 squares'), tens), darkFeetOf(undefined, 'p', page('18 m'), tens)]).toEqual([120, 60])
  expect(withDark(undefined, 'p', 60, page('18 m'), () => true)).toBeUndefined()
})

// ---------- in the app ----------

/**
 * A battle map drawn here, 10 × 10 squares of 70 px: a wall across picture y 280 with a door drawn shut
 * in it at x 175 (the next room above it), and a short wall down x 350 from y 280 to y 490, in the
 * party's room.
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

/**
 * The GM's side, in a browser of its own: a new world (pretend cloud and live rooms) where Sam has
 * joined and plays Wren, these pages, a 700 × 700 map drawn as ROOMS with these tokens on it, open on
 * the map's page (shown to players when `show`).
 */
async function gmMap(browser: Browser, name: string, pages: Row[], tokens: Row[], show: boolean, init?: () => void) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  if (init) await context.addInitScript(init)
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
  await patchRecord(page, 'maps', map.id, { visibility: 'players', drawing: ROOMS })
  await putRows(page, 'pins', tokens.map((x) => ({ worldId: wid, mapId: map.id, kind: 'point', color: '#4fc3f7', visibility: 'players', note: '', ...x })))
  await open(page, `${w}/maps/${map.id}`)
  const mapId = map.id as string
  const fog = async () => (await getRecord(page, 'maps', mapId))!.fog as MapFog | undefined
  const lastMap = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}` && Array.isArray(x.payload.pins)).at(-1)?.payload
  const sent = () => lastMap()?.pins as { id: string; label: string }[] | undefined
  if (show) {
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    await expect.poll(() => sent()?.length, { timeout: 20_000 }).toBe(tokens.length)
  }
  return { context, page, gm, wid, mapId, fog, sent }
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
 * For addInitScript: every pin row the page's database holds after a write (put, add or a cursor's
 * update), noted when the write's transaction is done (what anyone reading it then would read), in
 * window.pinWrites (id, position, visibility); and every party's view mark written to the device's
 * storage, in window.sightMarks. So a test sees each stored state however short-lived.
 */
function recordWrites() {
  const w = window as unknown as { pinWrites: { id: unknown; position: unknown; visibility: unknown }[]; sightMarks: string[] }
  w.pinWrites = []
  w.sightMarks = []
  const open = new WeakMap<IDBTransaction, Map<unknown, Record<string, unknown>>>()
  const keep = (store: IDBObjectStore, value: unknown) => {
    if (store.name !== 'pins' || !value || typeof value !== 'object') return
    const tx = store.transaction
    let rows = open.get(tx)
    if (!rows) {
      const made = new Map<unknown, Record<string, unknown>>()
      rows = made
      open.set(tx, made)
      tx.addEventListener('complete', () => {
        for (const v of made.values()) w.pinWrites.push({ id: v.id, position: v.position, visibility: v.visibility })
      })
    }
    const v = value as Record<string, unknown>
    rows.set(v.id, JSON.parse(JSON.stringify(v)))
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
const pinWrites = (p: Page) => p.evaluate(() => (window as unknown as { pinWrites: { id: string; position?: XY; visibility?: string }[] }).pinWrites)
const sightMarks = (p: Page) => p.evaluate(() => (window as unknown as { sightMarks: string[] }).sightMarks.length)

/** Where a picture point of the 700 × 700 map is on the GM's screen. */
async function onGmScreen(p: Page, [x, y]: XY) {
  const box = (await p.locator('.leaflet-image-layer').first().boundingBox())!
  return { x: box.x + (x / 700) * box.width, y: box.y + (y / 700) * box.height }
}

const CLOUD = 'feedc0de-4444-4444-8444-444444444444'
const TAIL = '@mfeedc0de'
const COPY = 'member-partysight'

/** A joined player's copy of a world with the map up, as Sam (who plays Wren) has it. */
async function playerCopy(page: Page, base: Row) {
  const { cloud: _c, showing: _s, handouts: _h, spread: _p, gmScreen: _g, ...rest } = base
  const show = { id: 'test-show-sight', kind: 'image', title: 'Test sight', assetId: `ps-picture${TAIL}`, mapId: `ps-map${TAIL}`, live: true, at: Date.now() }
  const shared = { memberOf: CLOUD, fetchedAt: Date.now(), me: 'u-sam', members: [{ userId: 'u-sam', name: 'Sam', role: 'player' }], claims: [{ entityId: `ps-wren${TAIL}`, userId: 'u-sam', notes: '', approved: true }], notes: [], questions: [] }
  const now = Date.now()
  await putBack(page, 'worlds', [[COPY, { ...rest, id: COPY, shared, showing: show, handouts: [show] } as Row]])
  await putBack(page, 'maps', [[`ps-map${TAIL}`, { id: `ps-map${TAIL}`, worldId: COPY, name: 'Test sight', imageId: `ps-picture${TAIL}`, width: 700, height: 700, visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true }, createdAt: now }]])
  await putBack(page, 'entities', [[`ps-wren${TAIL}`, { id: `ps-wren${TAIL}`, worldId: COPY, type: 'pc', name: 'Wren', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now }]])
  await page.evaluate(
    async ({ id, worldId, png }) => {
      const blob = await (await fetch(`data:image/png;base64,${png}`)).blob()
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction('assets', 'readwrite')
          tx.objectStore('assets').put({ id, worldId, name: 'Test sight.png', mime: 'image/png', size: blob.size, blob, tags: [], visibility: 'players', createdAt: 1 })
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      })
    },
    { id: `ps-picture${TAIL}`, worldId: COPY, png: await plainPicture(page, 700, 700) },
  )
  return async () => {
    await putBack(page, 'worlds', [[COPY, null]])
    await putBack(page, 'maps', [[`ps-map${TAIL}`, null]])
    await putBack(page, 'entities', [[`ps-wren${TAIL}`, null]])
    await putBack(page, 'assets', [[`ps-picture${TAIL}`, null]])
  }
}

/** Whether a picture point is uncovered by the fog as stored. */
const open_ = (fog: MapFog | undefined, at: XY) => !!fog?.on && pointRevealed(fog.shapes, pt(at))

test('in the app: Party’s view uncovers what the characters see, a player’s move and an opened door uncover more, a foe no one sees is really hidden, and Undo puts the fog back', async ({ browser, page, world }) => {
  test.setTimeout(240_000)
  // The player's side: their copy, pretend live rooms.
  await offline(page)
  const rt = await fakeRealtime(page)
  await page.route(/\/realtime\/v1\/api\/broadcast\//, (r) => r.fulfill({ status: 202, contentType: 'application/json', body: '{}' }))
  await page.goto('/')
  const remove = await playerCopy(page, world.world as Row)
  let context: BrowserContext | undefined
  let relay: ReturnType<typeof setInterval> | undefined
  try {
    // Wren in the party's room, left of the short wall; a foe in the next room, in line with the door.
    const WREN: XY = [105, 455]
    const FOE: XY = [245, 105]
    const it = await gmMap(
      browser,
      'Test sight',
      [{ id: 'test-wren', type: 'pc', name: 'Wren' }],
      [
        { id: 'test-t-wren', label: 'Wren', position: pt(WREN), token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-foe', label: 'Enemy 1', position: pt(FOE), color: '#e57373', token: { side: 'foe' } },
      ],
      true,
    )
    context = it.context
    const { page: host, gm, wid, fog, sent } = it
    await expect.poll(() => [...gm.joined]).toContain(`realtime:gm:${wid}`)
    await (await mapTool(host, 'What players see')).click()
    const bar = host.locator('.players-see')
    const byHand = bar.getByRole('radio', { name: 'By hand' })
    const partys = bar.getByRole('radio', { name: 'Party’s view' })
    await expect(byHand).toHaveAttribute('aria-checked', 'true')
    expect(await fog()).toBeUndefined()

    // Party's view on a map with no fog: everything covered but what Wren sees, in one go.
    await partys.click()
    await expect(partys).toHaveAttribute('aria-checked', 'true')
    await expect.poll(async () => (await fog())?.uncover).toBe('party')
    const first = (await fog())!
    expect(first.on).toBe(true)
    expect(first.shapes.length).toBeGreaterThan(0)
    expect(first.shapes.every((s) => s.id.startsWith('seen:') && s.mode === 'reveal')).toBe(true)
    // her room (and round the short wall's end) uncovered; the next room, and behind the short wall, not
    expect([WREN, [245, 630], [595, 595], [175, 175], FOE, [525, 385]].map((at) => open_(first, at as XY))).toEqual([true, true, true, false, false, false])
    // A door opened meanwhile (here as from another of the GM's devices, while the note is up), then
    // Undo: only what the switch changed goes back (no fog in use, nothing uncovered, the choice, the
    // picture made for it gone); the door stays open.
    const madeFor = await expect.poll(async () => (await fog())?.imageId ?? '', { timeout: 20_000 }).not.toBe('').then(async () => (await fog())!.imageId!)
    await patchRecord(host, 'maps', it.mapId, { fog: { ...(await fog())!, doors: { 'test-door': 'open' } } })
    await tell(host, 'maps', it.mapId)
    await expect.poll(async () => open_(await fog(), [175, 175])).toBe(true)
    await host.locator('.undo-toast').filter({ hasText: 'Party’s view' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await fog())?.uncover ?? 'none').toBe('none')
    const undone = (await fog())!
    expect([undone.on, undone.shapes, undone.doors, undone.imageId, undone.unseen]).toEqual([false, [], { 'test-door': 'open' }, undefined, undefined])
    await expect(byHand).toHaveAttribute('aria-checked', 'true')
    await expect.poll(async () => !!(await getRecord(host, 'assets', madeFor))).toBe(false)
    // (the door shut again, as from that device, for what follows)
    await patchRecord(host, 'maps', it.mapId, { fog: undefined })
    await tell(host, 'maps', it.mapId)
    await expect.poll(fog).toBeUndefined()
    // On again.
    await partys.click()
    await expect.poll(async () => (await fog())?.uncover).toBe('party')

    // The players' picture: made on this device with the fog painted on, her room light, the next room dark.
    const picture = async () => {
      await expect.poll(async () => { const f = await fog(); return (f?.renderedFrom && f.imageId) || '' }, { timeout: 20_000 }).not.toBe('')
      return (await fog())!.imageId!
    }
    let pic = await picture()
    await expect.poll(() => brightness(host, pic, [245, 630]), { timeout: 20_000 }).toBeGreaterThan(100)
    expect(await brightness(host, pic, [175, 175])).toBeLessThan(40)
    // The foe stands in covered map: the fog keeps it back already, so it is left as it was, and not sent.
    expect((await getRecord(host, 'pins', 'test-t-foe'))!.visibility).toBe('players')
    await expect.poll(() => sent()?.map((x) => x.id)).toEqual(['test-t-wren'])

    // The player's app hears the live map (the GM's messages passed on, as the server would).
    await open(page, `/w/${COPY}`)
    const layer = page.locator('.live-map-layer')
    await expect(layer).toBeVisible()
    await expect.poll(() => [...rt.joined]).toContain(`realtime:table:${CLOUD}`)
    let passed = 0
    relay = setInterval(() => {
      for (; passed < gm.sent.length; passed++) {
        const x = gm.sent[passed]
        if (x.topic === `realtime:table:${wid}` && x.event === 'map' && Array.isArray(x.payload.pins)) rt.say(`table:${CLOUD}`, 'map', { ...x.payload, asset: 'ps-picture' })
      }
    }, 50)
    const theirTokens = layer.locator('.map-token')
    await expect(theirTokens).toHaveCount(1)

    // The GM opens the door: the next room is seen through it, and so is the foe.
    const door = async () => {
      const box = (await host.locator('.leaflet-image-layer').first().boundingBox())!
      const all = host.locator('.leaflet-marker-icon:has(.door-badge)')
      await expect(all).toHaveCount(1)
      const b = (await all.first().boundingBox())!
      expect(Math.abs(b.x + b.width / 2 - (box.x + (175 / 700) * box.width))).toBeLessThan(8)
      return all.first()
    }
    await (await door()).click()
    await expect.poll(async () => open_(await fog(), [175, 175])).toBe(true)
    expect(open_(await fog(), FOE)).toBe(true)
    await expect.poll(() => sent()?.map((x) => x.id).sort()).toEqual(['test-t-foe', 'test-t-wren'])
    await expect(theirTokens).toHaveCount(2)
    expect((await fog())!.unseen).toBeUndefined()

    // Shut again: what was seen stays uncovered, but no one sees the foe now: it is really hidden,
    // listed as out of sight, gone from what players get, and "out of sight" under it on the GM's map.
    await picture()
    await host.waitForTimeout(500)
    const shut = gm.sent.length
    await (await door()).click()
    await expect.poll(async () => (await getRecord(host, 'pins', 'test-t-foe'))!.visibility).toBe('gm')
    expect((await fog())!.unseen).toEqual(['test-t-foe'])
    expect(open_(await fog(), [175, 175])).toBe(true)
    await expect.poll(() => sent()?.map((x) => x.id)).toEqual(['test-t-wren'])
    await expect(theirTokens).toHaveCount(1)
    await expect(host.locator('.map-token.hidden .map-token-health')).toHaveText('out of sight')
    // (nothing of it in any list of pins players were sent since the door shut, every one of them, nor the fog's lists)
    const since = gm.sent.slice(shut).filter((x) => x.event === 'map')
    expect(since.length).toBeGreaterThan(0)
    for (const x of since) expect(JSON.stringify(x.payload)).not.toMatch(/test-t-foe|seen:|unseen|uncover/)
    // and nothing of it, nor of the fog's lists, kept anywhere in the player's copy (the device also holds
    // the GM's example world the test began from, whose Glass Barrow is in Party's view: not the player's)
    const theirs = (rows: Row[]) => rows.filter((r) => (r.worldId ?? r.id) === COPY)
    for (const store of ['worlds', 'maps', 'pins', 'assets']) expect(JSON.stringify(theirs(await readAll<Row>(page, store)))).not.toMatch(/test-t-foe|Enemy 1|seen:|unseen|uncover|tokenDark/)
    // its card says why, and its Hidden box is the GM's own choice (not ticked)
    await (await mapTool(host, 'Tokens')).click()
    await host.locator('.token-row').filter({ hasText: 'Enemy 1' }).getByRole('button').click()
    const card = host.locator('.token-card')
    await expect(card).toContainText('Out of sight: players see it when a character does.')
    await expect(card.getByRole('checkbox', { name: 'Hidden from players' })).not.toBeChecked()
    await card.getByRole('button', { name: 'Close the token’s card' }).click()
    // (What players see, behind the Tokens panel, comes back in front)
    await (await mapTool(host, 'What players see')).click()
    await expect(byHand).toBeVisible()
    if (process.env.SHOTS_DIR) {
      await host.screenshot({ path: `${process.env.SHOTS_DIR}/party-view-gm.png` })
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/party-view-player.png` })
    }

    // Sam moves Wren past the short wall's end, through the GM's app (the referee): behind it is seen
    // now, and the players' picture follows (made again here, a piece of it sent at once).
    pic = await picture()
    expect(await brightness(host, pic, [525, 385])).toBeLessThan(40)
    const patches = gm.sent.filter((x) => x.event === 'map' && typeof x.payload.img === 'string').length
    // (what Party's view writes on its own never claims the map for this device: the mark of when the
    // GM last showed it or changed its fog by hand stays as it was)
    const claim = () => host.evaluate((id) => localStorage.getItem(`atlas.liveMapHost.${id}`), it.mapId)
    const claimed = await claim()
    expect(Number(claimed)).toBeGreaterThan(0)
    await gm.say(`gm:${wid}`, 'token-move', { pin: 'test-t-wren', to: pt([245, 595]), uid: 'u-sam', n: 'test-sight-1' })
    await expect.poll(async () => (await getRecord(host, 'pins', 'test-t-wren'))!.position).toEqual(pt([245, 595]))
    await expect.poll(async () => open_(await fog(), [525, 385])).toBe(true)
    expect(await claim()).toBe(claimed)
    await expect.poll(() => brightness(host, pic, [525, 385]), { timeout: 20_000 }).toBeGreaterThan(100)
    await expect.poll(() => gm.sent.filter((x) => x.event === 'map' && typeof x.payload.img === 'string').length).toBeGreaterThan(patches)
    // the foe stays out of sight (Wren can't see it from there either)
    expect((await getRecord(host, 'pins', 'test-t-foe'))!.visibility).toBe('gm')

    // Back to By hand: everything uncovered stays, the foe is shown again and the list goes; Undo hides it again.
    const shapes = (await fog())!.shapes
    await byHand.click()
    await expect.poll(async () => (await getRecord(host, 'pins', 'test-t-foe'))!.visibility).toBe('players')
    const now = (await fog())!
    expect(now.uncover).toBeUndefined()
    expect(now.unseen).toBeUndefined()
    expect(now.shapes).toEqual(shapes)
    await expect.poll(() => sent()?.map((x) => x.id).sort()).toEqual(['test-t-foe', 'test-t-wren'])
    await host.locator('.undo-toast').filter({ hasText: 'By hand' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(host, 'pins', 'test-t-foe'))!.visibility).toBe('gm')
    expect((await fog())!.uncover).toBe('party')
    expect((await fog())!.unseen).toEqual(['test-t-foe'])

    // The GM covers everything by hand: it stays covered, though the party still stands there, until
    // a character sees again (here: the door opened, and Wren sees her room and through the door).
    await host.locator('.players-see').getByRole('button', { name: 'Cover all', exact: true }).click()
    await expect.poll(async () => (await fog())!.shapes.length).toBe(0)
    await host.waitForTimeout(1500)
    expect((await fog())!.shapes).toEqual([])
    await (await door()).click()
    await expect.poll(async () => open_(await fog(), [245, 595])).toBe(true)
    expect(open_(await fog(), [175, 175])).toBe(true)
    expect((await getRecord(host, 'pins', 'test-t-foe'))!.visibility).toBe('gm')

    // Nothing new was ever kept on a pin.
    for (const p of await readAll<Row>(host, 'pins')) expect(Object.keys(p).sort()).toEqual(['color', 'entityId', 'id', 'kind', 'label', 'mapId', 'note', 'position', 'token', 'visibility', 'worldId'].filter((k) => k in p).sort())
  } finally {
    if (relay) clearInterval(relay)
    await context?.close()
    await remove()
  }
})

test('in the app: on a dark map a character sees only as far as “Sees in the dark”, and players’ picture shows that reach dim while the token stands there', async ({ browser }) => {
  test.setTimeout(180_000)
  let context: BrowserContext | undefined
  try {
    const WREN: XY = [105, 455]
    // Wren's page says she sees 60 ft in the dark (420 px is 30 ft here: 70 px a 5 ft square).
    const it = await gmMap(browser, 'Test dark sight', [{ id: 'test-wren', type: 'pc', name: 'Wren', fields: [{ key: 'Darkvision', value: '60 ft.' }] }], [{ id: 'test-t-wren', label: 'Wren', position: pt(WREN), token: { side: 'pc' }, entityId: 'test-wren' }], true)
    context = it.context
    const { page: host, mapId, fog, sent } = it
    // Dark, the fog on only for the dark (as the Light bar does it), no lights.
    await patchRecord(host, 'maps', mapId, { fog: { on: true, shapes: [{ id: 'light:all', mode: 'reveal', points: [[0, 0], [0, 700], [700, 700], [700, 0]] }], light: { level: 'dark', lights: [], fogForLight: true } } })
    await open(host, new URL(host.url()).pathname)
    await (await mapTool(host, 'What players see')).click()
    await host.locator('.players-see').getByRole('radio', { name: 'Party’s view' }).click()
    await expect.poll(async () => (await fog())?.uncover).toBe('party')
    await (await mapTool(host, 'Tokens')).click()
    // within 30 ft and within 60 ft of her, both in view; the next room is past 60 ft and behind the wall
    const NEAR: XY = [245, 455]
    const MID: XY = [595, 630]
    await expect.poll(async () => { const f = await fog(); return [NEAR, MID].map((at) => open_(f, at)) }).toEqual([true, true])
    expect(open_(await fog(), [595, 105])).toBe(false)
    const pic = async (after = 0) => {
      await expect.poll(async () => { const f = await fog(); if (!f?.imageId || !f.renderedFrom) return 0; const a = (await getRecord(host, 'assets', f.imageId)) as (Row & { updatedAt?: number }) | undefined; return (a?.updatedAt ?? 0) > after ? 1 : 0 }, { timeout: 20_000 }).toBe(1)
      const f = (await fog())!
      return { id: f.imageId!, v: ((await getRecord(host, 'assets', f.imageId!)) as Row & { updatedAt?: number }).updatedAt ?? 0 }
    }
    // Within her reach the players' picture is dim, not lit and not dark; out of it, covered.
    let p = await pic()
    await expect.poll(() => brightness(host, p.id, NEAR), { timeout: 20_000 }).toBeGreaterThan(40)
    expect(await brightness(host, p.id, NEAR)).toBeLessThan(130)
    expect(await brightness(host, p.id, MID)).toBeGreaterThan(40)
    expect(await brightness(host, p.id, [595, 105])).toBeLessThan(25)

    // The GM says 30 ft on her card: kept as the GM's own number (never on the pin), and what lies
    // between 30 and 60 ft stays uncovered (seen once) but is dark now; within 30 ft, still dim.
    await host.locator('.token-row').filter({ hasText: 'Wren' }).first().getByRole('button').click()
    const card = host.locator('.token-card')
    const box = card.getByRole('spinbutton', { name: /Sees in the dark/ })
    await expect(box).toHaveValue('60')
    await box.fill('30')
    await box.press('Enter')
    await expect.poll(async () => ((await getRecord(host, 'worlds', it.wid)) as Row & { gmScreen?: { tokenDark?: unknown } }).gmScreen?.tokenDark).toEqual({ 'test-t-wren': 30 })
    expect(Object.keys((await getRecord(host, 'pins', 'test-t-wren'))!)).not.toContain('dark')
    p = await pic(p.v)
    await expect.poll(() => brightness(host, p.id, MID), { timeout: 20_000 }).toBeLessThan(25)
    expect(open_(await fog(), MID)).toBe(true)
    expect(await brightness(host, p.id, NEAR)).toBeGreaterThan(40)
    if (process.env.SHOTS_DIR) await host.screenshot({ path: `${process.env.SHOTS_DIR}/party-view-dark.png` })

    // No sight in the dark at all, and put (by the GM) on a square in the next room no one has seen, no
    // light near: she still sees the square she stands on, so it is uncovered and her token stays on
    // her player's phone (it is in what players are sent); the square beside it stays covered.
    await box.fill('0')
    await box.press('Enter')
    await expect.poll(async () => ((await getRecord(host, 'worlds', it.wid)) as Row & { gmScreen?: { tokenDark?: Record<string, number> } }).gmScreen?.tokenDark?.['test-t-wren'] ?? 0).toBe(0)
    const ALONE: XY = [595, 105]
    expect(open_(await fog(), ALONE)).toBe(false)
    await patchRecord(host, 'pins', 'test-t-wren', { position: pt(ALONE) })
    await tell(host, 'pins', 'test-t-wren')
    await expect.poll(async () => open_(await fog(), ALONE), { timeout: 20_000 }).toBe(true)
    expect(open_(await fog(), [665, 105])).toBe(false)
    await expect.poll(() => sent()?.map((x) => x.id), { timeout: 20_000 }).toEqual(['test-t-wren'])
    // Waited for: she was already the only pin sent before the move, so the list above can pass on the old message.
    await expect.poll(() => JSON.stringify(sent()), { timeout: 20_000 }).toContain(JSON.stringify(pt(ALONE)))
  } finally {
    await context?.close()
  }
})

test('in the app: a foe put where no character sees it never reaches players there, however slow the sum (the GM’s drag); a foe lent to a player is one of the eyes until the loan is taken back (32a); and Hidden, the bin, the fog box and Remove fog keep the rule', async ({ browser }) => {
  test.setTimeout(240_000)
  let context: BrowserContext | undefined
  try {
    // Wren in the party's room; two foes she sees; behind the short wall, spots she can't see.
    const WREN: XY = [105, 455]
    const FOE: XY = [245, 595]
    const FOE2: XY = [315, 595]
    const HIDE: XY = [525, 385]
    const HIDE2: XY = [595, 455]
    const it = await gmMap(
      browser,
      'Test sight slow',
      [{ id: 'test-wren', type: 'pc', name: 'Wren' }],
      [
        { id: 'test-t-wren', label: 'Wren', position: pt(WREN), token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-foe', label: 'Enemy 1', position: pt(FOE), color: '#e57373', token: { side: 'foe' } },
        { id: 'test-t-foe2', label: 'Enemy 2', position: pt(FOE2), color: '#e57373', token: { side: 'foe' } },
      ],
      true,
      recordWrites,
    )
    context = it.context
    const { page: host, gm, wid, mapId, fog, sent } = it
    await expect.poll(() => [...gm.joined]).toContain(`realtime:gm:${wid}`)
    // Party's view with everything uncovered by hand, and 1600 tiny walls in the next room (so the
    // party's sight takes its time).
    const tiny = Array.from({ length: 1600 }, (_, i) => {
      const x = 10 + (i % 80) * 8.5
      const y = 15 + Math.floor(i / 80) * 12
      return [pt([x, y]), pt([x + 3, y + 2])]
    })
    const all: FogShape = { id: 'all', mode: 'reveal', points: [[0, 0], [700, 0], [700, 700], [0, 700]] }
    await patchRecord(host, 'maps', mapId, { fog: { on: true, uncover: 'party', walls: tiny, shapes: [all] } })
    await tell(host, 'maps', mapId)
    await expect.poll(() => sent()?.map((x) => x.id).sort(), { timeout: 20_000 }).toEqual(['test-t-foe', 'test-t-foe2', 'test-t-wren'])
    const pin = async (id: string) => (await getRecord(host, 'pins', id)) as Row & { position: XY; visibility: string }
    // Every "map" message players were sent from `from` on, and every write of the pin row since `wrote`:
    // none carries the foe, and the row was never shown at the spot it hides in.
    const neverThere = async (id: string, at: XY, from: number, wrote: number) => {
      const since = gm.sent.slice(from).filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}`)
      for (const x of since) expect(((x.payload.pins ?? []) as { id: string }[]).map((p) => p.id)).not.toContain(id)
      const rows = (await pinWrites(host)).slice(wrote).filter((w) => w.id === id)
      expect(rows.length).toBeGreaterThan(0)
      for (const r of rows) if (JSON.stringify(r.position) === JSON.stringify(pt(at))) expect(r.visibility).toBe('gm')
    }

    // (nothing still on its way to players from before: no message for a while)
    const settled = async () => {
      let n = -1
      await expect.poll(async () => {
        const was = n
        n = gm.sent.length
        await host.waitForTimeout(1500)
        return was === n && gm.sent.length === n
      }, { timeout: 30_000 }).toBe(true)
    }

    // The GM drags Enemy 1 behind the short wall: out of sight in the same write.
    await (await mapTool(host, 'Tokens')).click()
    // (the note that the map is on players' screens can sit over the foe at the foot of the map)
    await closeNote(host)
    await settled()
    let from = gm.sent.length
    const wrote = (await pinWrites(host)).length
    const a = await onGmScreen(host, FOE)
    const b = await onGmScreen(host, HIDE)
    await host.mouse.move(a.x, a.y)
    await host.mouse.down()
    await host.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 })
    await host.mouse.move(b.x, b.y, { steps: 5 })
    await host.mouse.up()
    await expect.poll(async () => (await pin('test-t-foe')).position).toEqual(pt(HIDE))
    expect((await pin('test-t-foe')).visibility).toBe('gm')
    expect((await fog())!.unseen).toEqual(['test-t-foe'])
    await expect.poll(() => sent()?.map((x) => x.id).sort()).toEqual(['test-t-foe2', 'test-t-wren'])
    await host.waitForTimeout(1500)
    await neverThere('test-t-foe', HIDE, from, wrote)

    // Enemy 2 lent to Sam: a token lent to a player is one of the party's eyes (32a), and from where it
    // stands (below the short wall's end) it sees Enemy 1 behind the wall: shown again, off the list.
    await settled()
    const worldRow = (await getRecord(host, 'worlds', wid))!
    await patchRecord(host, 'worlds', wid, { gmScreen: { pages: [], rolls: [], ...(worldRow.gmScreen as object), tokenLoans: { 'test-t-foe2': ['u-sam'] } } })
    await tell(host, 'worlds', wid)
    await expect.poll(async () => (await pin('test-t-foe')).visibility, { timeout: 20_000 }).toBe('players')
    expect((await fog())!.unseen ?? []).toEqual([])
    await expect.poll(() => sent()?.map((x) => x.id).sort(), { timeout: 20_000 }).toEqual(['test-t-foe', 'test-t-foe2', 'test-t-wren'])
    // Sam moves Enemy 2 behind the wall too, through the GM's app: an eye always sees its own ground, so it
    // is never put out of sight; both stay shown and off the list.
    await settled()
    await gm.say(`gm:${wid}`, 'token-move', { pin: 'test-t-foe2', to: pt(HIDE2), uid: 'u-sam', n: 'test-slow-1' })
    await expect.poll(async () => (await pin('test-t-foe2')).position, { timeout: 20_000 }).toEqual(pt(HIDE2))
    await expect.poll(() => sent()?.map((x) => x.id).sort(), { timeout: 20_000 }).toEqual(['test-t-foe', 'test-t-foe2', 'test-t-wren'])
    expect([(await pin('test-t-foe')).visibility, (await pin('test-t-foe2')).visibility]).toEqual(['players', 'players'])
    expect((await fog())!.unseen ?? []).toEqual([])
    // The loan taken back: Enemy 2 is a foe like any other, and no character sees either foe: both out of
    // sight and listed, and no list of pins players are sent from then on carries Enemy 2.
    await settled()
    from = gm.sent.length
    const lentRow = (await getRecord(host, 'worlds', wid))!
    await patchRecord(host, 'worlds', wid, { gmScreen: { ...(lentRow.gmScreen as object), tokenLoans: {} } })
    await tell(host, 'worlds', wid)
    await expect.poll(async () => (await pin('test-t-foe2')).visibility, { timeout: 20_000 }).toBe('gm')
    expect((await fog())!.unseen?.sort()).toEqual(['test-t-foe', 'test-t-foe2'])
    await expect.poll(() => sent()?.map((x) => x.id)).toEqual(['test-t-wren'])
    await settled()
    for (const x of gm.sent.slice(from).filter((m) => m.event === 'map' && m.topic === `realtime:table:${wid}`)) {
      expect(((x.payload.pins ?? []) as { id: string }[]).map((p) => p.id)).not.toContain('test-t-foe2')
    }

    // Hidden ticked on Enemy 1: hidden by the GM's own hand now, off the list.
    const card = host.locator('.token-card')
    const openCard = async (name: string) => {
      // (from the Tokens panel's list, the Tokens tool in hand)
      if (!(await host.locator('.tokens-bar').isVisible())) await (await mapTool(host, 'Tokens')).click()
      await host.locator('.token-row').filter({ hasText: name }).getByRole('button').click()
    }
    await openCard('Enemy 1')
    await card.getByRole('checkbox', { name: 'Hidden from players' }).click()
    await expect.poll(async () => (await fog())!.unseen).toEqual(['test-t-foe2'])
    await expect(card.getByRole('checkbox', { name: 'Hidden from players' })).toBeChecked()
    expect((await pin('test-t-foe')).visibility).toBe('gm')
    await card.getByRole('button', { name: 'Close the token’s card' }).click()

    // Taken off the map and brought back: Enemy 2 (out of sight) is under the rule again, out of sight
    // and listed; Enemy 1 (hidden by hand) stays hidden and off the list.
    for (const name of ['Enemy 2', 'Enemy 1']) {
      await openCard(name)
      await card.getByRole('button', { name: 'Take off the map' }).click()
      await host.locator('.undo-toast').filter({ hasText: 'is off the map' }).getByRole('button', { name: 'Undo' }).click()
    }
    await expect.poll(async () => !!(await getRecord(host, 'pins', 'test-t-foe'))).toBe(true)
    await expect.poll(async () => (await fog())!.unseen).toEqual(['test-t-foe2'])
    expect([(await pin('test-t-foe')).visibility, (await pin('test-t-foe2')).visibility]).toEqual(['gm', 'gm'])
    await expect.poll(() => sent()?.map((x) => x.id)).toEqual(['test-t-wren'])

    // The fog's box switched off: back to By hand, the foe out of sight shown again and the list gone;
    // the one hidden by hand stays hidden.
    await (await mapTool(host, 'What players see')).click()
    const box = host.locator('.fog-bar').getByRole('checkbox', { name: 'Players see only what you uncover' })
    await box.click()
    await expect.poll(async () => (await pin('test-t-foe2')).visibility).toBe('players')
    expect([(await fog())!.on, (await fog())!.uncover, (await fog())!.unseen, (await pin('test-t-foe')).visibility]).toEqual([false, undefined, undefined, 'gm'])

    // On again, Party's view again (Enemy 2 out of sight again), then Remove fog: the same.
    await box.click()
    await expect.poll(async () => (await fog())!.on).toBe(true)
    // (What players see is still open: How it lifts is in it, beside the fog)
    await host.locator('.players-see').getByRole('radio', { name: 'Party’s view' }).click()
    await expect.poll(async () => (await pin('test-t-foe2')).visibility).toBe('gm')
    expect((await fog())!.unseen).toEqual(['test-t-foe2'])
    const beforeRemove = JSON.stringify(await fog())
    await host.locator('.fog-bar').getByRole('button', { name: 'Remove fog' }).click()
    await host.getByRole('dialog').getByRole('button', { name: 'Remove fog' }).click()
    await expect.poll(async () => (await pin('test-t-foe2')).visibility).toBe('players')
    expect([(await fog())?.on ?? false, (await fog())?.unseen, (await pin('test-t-foe')).visibility]).toEqual([false, undefined, 'gm'])
    // Undo puts back everything Remove fog changed: the fog as it was (Party's view, the list) and the foe out of sight.
    await host.locator('.undo-toast').filter({ hasText: 'The fog is off this map.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await pin('test-t-foe2')).visibility).toBe('gm')
    expect([(await fog())?.on, (await fog())?.uncover, (await fog())?.unseen, (await pin('test-t-foe')).visibility]).toEqual([true, 'party', ['test-t-foe2'], 'gm'])
    const back = JSON.parse(JSON.stringify(await fog()))
    const was = JSON.parse(beforeRemove)
    expect(back.shapes).toEqual(was.shapes)
  } finally {
    await context?.close()
  }
})

test('in the app: two tabs with one map open work out a change once between them, and a tab behind does nothing', async ({ browser }) => {
  test.setTimeout(180_000)
  let context: BrowserContext | undefined
  try {
    const WREN: XY = [105, 455]
    const it = await gmMap(browser, 'Test sight tabs', [{ id: 'test-wren', type: 'pc', name: 'Wren' }], [{ id: 'test-t-wren', label: 'Wren', position: pt(WREN), token: { side: 'pc' }, entityId: 'test-wren' }], false, recordWrites)
    context = it.context
    const { page: one, mapId, fog } = it
    await (await mapTool(one, 'What players see')).click()
    await one.locator('.players-see').getByRole('radio', { name: 'Party’s view' }).click()
    await expect.poll(async () => (await fog())?.uncover).toBe('party')
    const two = await context.newPage()
    await open(two, new URL(one.url()).pathname)
    await expect(two.locator('.leaflet-image-layer').first()).toBeVisible()
    await two.waitForTimeout(1500)
    // Both in front: Wren steps past the short wall's end; one of the two works it out and writes it.
    const marks = async () => (await sightMarks(one)) + (await sightMarks(two))
    const before = [await sightMarks(one), await sightMarks(two)]
    await patchRecord(one, 'pins', 'test-t-wren', { position: pt([245, 595]) })
    await tell(one, 'pins', 'test-t-wren')
    await tell(two, 'pins', 'test-t-wren')
    await expect.poll(async () => open_(await fog(), [525, 385]), { timeout: 20_000 }).toBe(true)
    await one.waitForTimeout(2000)
    const after = [await sightMarks(one), await sightMarks(two)]
    // (each working out that writes notes two marks: the shapes it wrote, and what it worked out)
    expect(after[0] - before[0] + after[1] - before[1]).toBe(2)
    expect(after[0] === before[0] || after[1] === before[1]).toBe(true)

    // The first tab goes behind: a change is worked out by the one in front only.
    await one.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const behind = await sightMarks(one)
    const front = await sightMarks(two)
    expect(open_(await fog(), [455, 315])).toBe(false)
    await patchRecord(one, 'pins', 'test-t-wren', { position: pt([665, 665]) })
    await tell(one, 'pins', 'test-t-wren')
    await tell(two, 'pins', 'test-t-wren')
    await expect.poll(async () => open_(await fog(), [455, 315]), { timeout: 20_000 }).toBe(true)
    await one.waitForTimeout(1500)
    expect(await sightMarks(one)).toBe(behind)
    expect(await sightMarks(two)).toBeGreaterThan(front)
    expect(await marks()).toBeGreaterThan(0)
  } finally {
    await context?.close()
  }
})
