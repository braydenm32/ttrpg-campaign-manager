import { expect, test } from './fixtures'
import { doorsForPlayers, MOST_DOORS, readDoors } from '../src/cloud/livePins'
import type { MapFog, WorldMap } from '../src/db'
import { OPENINGS, TOKENS_PASS } from '../src/mapArt/openings'
import { readVtt } from '../src/mapArt/vttImport'
import { doorsOf, doorsText, fileWallsOf, wallsDrawing, withDoor } from '../src/mapDoors'
import { forPlayers, type Drawing } from '../src/mapDrawing'
import { fogWallSegments, segmentsOf, type Segment } from '../src/mapLight'
import { tokenWallsOf, wallsOf } from '../src/mapWalls'

/**
 * Doors the GM opens and shuts with a click (src/mapDoors.ts), without a browser: what light and a
 * player's token go by (src/mapWalls.ts), exactly as before on a map where no door was clicked, drawn
 * or brought in from a .dd2vtt file; a door opened or shut wins over its picture for both, bars and
 * gaps are left alone, and an entry for a door that is gone counts for nothing; a secret door is a
 * wall until it is opened; a new import keeps its doors apart and still shut; the remembered walls
 * notice the doors; the players' lit picture's key holds them; and the badges players are sent hold
 * only doors the GM clicked whose state differs from the picture, on uncovered map, read with care.
 * (In the app, tests/token-moves.spec.ts and tests/map-light.spec.ts.)
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type Point = [number, number]
type Piece = { id: string; kind: string; asset?: string; variant?: number; at?: Point; style?: string; points?: Point[]; gm?: boolean }

const H = 700
/**
 * A drawn battle map: a wall along picture y 210 with, from the left, bars (a portcullis down), a door
 * drawn shut, a door drawn open, a secret door (GM only), a broken door (a gap) and a wooden gate.
 */
const PIECES: Piece[] = [
  { id: 'wall', kind: 'line', style: 'wall', points: [[0, 210], [700, 210]] },
  { id: 'bars', kind: 'asset', asset: 'dg-portcullis', variant: 4, at: [35, 210] },
  { id: 'door-shut', kind: 'asset', asset: 'dg-door', variant: 0, at: [175, 210] },
  { id: 'door-open', kind: 'asset', asset: 'dg-door', variant: 3, at: [315, 210] },
  { id: 'secret', kind: 'asset', asset: 'gm-secret-door', variant: 0, at: [455, 210] },
  { id: 'broken', kind: 'asset', asset: 'dg-door', variant: 5, at: [525, 210] },
  { id: 'gate', kind: 'asset', asset: 'dg-portcullis', variant: 7, at: [630, 210] },
]
const drawing = (shapes: Piece[] = PIECES) => ({ gridSize: 70, scene: 'battle', shapes: shapes.map((s) => (s.kind === 'asset' ? { size: 70, seed: 1, ...s } : { smooth: false, ...s })) }) as unknown as Drawing

/**
 * The art library's sum, as far as doors go (the real one draws, so it needs a page): a wall line cut
 * round every door piece it runs through, and a door for each piece that isn't a gap, as src/mapArt/vtt.ts
 * makes them (closed for light by OPENINGS, stopping a token by TOKENS_PASS, with the piece's id).
 */
let sums = 0
const seen: Drawing[] = []
const fakeParts = (d: Drawing) => {
  sums++
  seen.push(d)
  const pieces = (d.shapes as unknown as Piece[]).filter((s) => s.kind === 'asset' && OPENINGS[s.asset!])
  const walls: Point[][] = []
  for (const s of d.shapes as unknown as Piece[]) {
    if (s.kind !== 'line' || s.style !== 'wall') continue
    const [[x0, y], [x1]] = s.points!
    const holes = pieces.filter((p) => p.at![1] === y).map((p) => [p.at![0] - 33, p.at![0] + 33]).sort((a, b) => a[0] - b[0])
    let from = x0
    for (const [a, b] of holes) {
      if (a > from) walls.push([[from, y], [a, y]])
      from = Math.max(from, b)
    }
    if (from < x1) walls.push([[from, y], [x1, y]])
  }
  const portals = pieces.flatMap((s) => {
    const v = (((s.variant ?? 0) % 8) + 8) % 8
    const kind = OPENINGS[s.asset!](v)
    if (kind === 'gap') return []
    const [x, y] = s.at!
    return [{ at: s.at!, ends: [[x - 30, y], [x + 30, y]] as Point[], rotation: 0, closed: kind === 'door', stops: !TOKENS_PASS[s.asset!](v), freestanding: false, id: s.id }]
  })
  return { walls, objects: [], portals, lights: [] }
}
const fake = async () => ({ vttParts: fakeParts as never })

const map = (id: string, more: Partial<WorldMap> = {}) => ({ id, worldId: 'w', name: id, imageId: 'i', width: 700, height: H, visibility: 'players', createdAt: 1, ...more }) as WorldMap
const across = (p: { ends: Point[] }): Segment => [p.ends[0][0], p.ends[0][1], p.ends[1][0], p.ends[1][1]]

/** The two sums exactly as they were before doors could be clicked (git history: src/mapWalls.ts). */
function before(m: WorldMap) {
  const fog = fogWallSegments(m)
  if (!m.drawing) return { light: fog, tokens: fog }
  const parts = fakeParts(forPlayers(m.drawing))
  const base = [...segmentsOf(parts.walls), ...segmentsOf(parts.objects, true)]
  return { light: [...fog, ...base, ...parts.portals.filter((p) => p.closed).map(across)], tokens: [...fog, ...base, ...parts.portals.filter((p) => p.stops).map(across)] }
}

/** Whether a wall runs through picture (x, y) along the wall across the map. */
const wallAt = (walls: Segment[], x: number, y = 210) => walls.some(([x1, y1, x2, y2]) => Math.abs(y1 - y) < 0.5 && Math.abs(y2 - y) < 0.5 && Math.min(x1, x2) <= x && x <= Math.max(x1, x2))

/** A .dd2vtt file (a 10 × 10 squares map, 70 to a square): a wall across picture y 210 with two doorways, at x 140–210 and 420–490, and their doors. */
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
    { position: { x: 6.5, y: 3 }, bounds: [{ x: 6, y: 3 }, { x: 7, y: 3 }], rotation: 0, closed: false, freestanding: false },
    { position: { x: 9, y: 9 }, bounds: [{ x: 9, y: 9 }], rotation: 0, closed: true, freestanding: false },
  ],
  // (only the first bytes of a PNG: the picture's size is measured by the test)
  image: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64'),
})
const measure = async () => ({ width: 700, height: 700 })

test('with no door clicked, light’s and tokens’ walls are exactly as before, on a drawn map and on one brought in from a .dd2vtt file', async () => {
  // A drawn map: no fog, a fog with no doors, an empty list of doors, and only an entry for a door that is gone.
  const d = drawing()
  const cases: Partial<WorldMap>[] = [
    {},
    { fog: { on: false, shapes: [] } },
    { fog: { on: false, shapes: [], doors: {} } },
    { fog: { on: false, shapes: [], doors: { gone: 'open', wall: 'open' } } },
    { fog: { on: true, shapes: [], doors: { gone: 'shut' } } },
  ]
  for (const [i, more] of cases.entries()) {
    const m = map(`test-same-drawn-${i}`, { drawing: d, ...more })
    const was = before(m)
    seen.length = 0
    expect((await wallsOf(m, fake)).walls, JSON.stringify(more)).toEqual(was.light)
    expect(await tokenWallsOf(m, fake), JSON.stringify(more)).toEqual(was.tokens)
    // (worked out from the drawing as players get it, and nothing else)
    expect(seen).toEqual([forPlayers(d)])
  }
  // The door drawn shut stops both, the door drawn open stops light only, the bars stop tokens only, the secret door is plain wall.
  const plain = await tokenWallsOf(map('test-same-drawn-0', { drawing: d }), fake)
  expect([35, 175, 315, 455, 525, 630].map((x) => wallAt(plain, x))).toEqual([true, true, false, true, false, true])
  const light = (await wallsOf(map('test-same-drawn-0', { drawing: d }), fake)).walls
  expect([35, 175, 315, 455, 525, 630].map((x) => wallAt(light, x))).toEqual([false, true, true, true, false, true])

  // Brought in from a .dd2vtt file: the walls and doors as they were kept before (all in the walls), and now (the doors apart).
  const vtt = await readVtt(VTT, measure)
  expect(vtt.walls).toEqual([
    [[490, 0], [490, 140]],
    [[490, 210], [490, 420]],
    [[490, 490], [490, 700]],
  ])
  // (a door needs both its ends: the third isn't one)
  expect(vtt.portals).toEqual([
    [[490, 140], [490, 210]],
    [[490, 420], [490, 490]],
  ])
  const old = map('test-same-vtt-old', { fog: { on: false, shapes: [], walls: [...vtt.walls, ...vtt.portals] } })
  for (const [i, fog] of [
    { on: false, shapes: [], walls: vtt.walls, portals: vtt.portals },
    { on: true, shapes: [], walls: vtt.walls, portals: vtt.portals, doors: { 0: 'shut', 7: 'open' } },
  ].entries()) {
    const now = map(`test-same-vtt-${i}`, { fog: fog as MapFog })
    expect((await wallsOf(now, fake)).walls).toEqual((await wallsOf(old, fake)).walls)
    expect(await tokenWallsOf(now, fake)).toEqual(await tokenWallsOf(old, fake))
    // The Room tool reads the walls and doors together, every door shut, as it read the old walls.
    expect(fileWallsOf(now.fog)).toEqual(old.fog!.walls)
  }
  expect(wallAt(await tokenWallsOf(old, fake), 175)).toBe(true)
  // An old import has nothing to click: its doors can't be told from its walls.
  expect(doorsOf(old)).toEqual([])
})

test('a new import keeps no more walls and doors together than a map keeps, walls first, rounded as walls are', async () => {
  const file = JSON.parse(VTT)
  file.line_of_sight = Array.from({ length: 19_999 }, (_, i) => [{ x: 0.123456, y: i / 1000 }, { x: 1, y: i / 1000 }])
  const vtt = await readVtt(JSON.stringify(file), measure)
  expect(vtt.walls.length).toBe(19_999)
  expect(vtt.portals).toEqual([[[490, 140], [490, 210]]])
  expect(vtt.walls[0][0]).toEqual([700, 8.6])
  file.line_of_sight.push([{ x: 0, y: 1 }, { x: 1, y: 1 }])
  expect((await readVtt(JSON.stringify(file), measure)).portals).toEqual([])
})

test('an opened door lets light and tokens through and a shut one stops both, whatever its picture; bars, gaps and doors that are gone are left alone', async () => {
  const d = drawing()
  const set = async (id: string, doors: Record<string, string>) => {
    const m = map(id, { drawing: d, fog: { on: false, shapes: [], doors: doors as MapFog['doors'] } })
    return { light: (await wallsOf(m, fake)).walls, tokens: await tokenWallsOf(m, fake) }
  }
  const at = (walls: Segment[]) => [35, 175, 315, 525, 630].map((x) => wallAt(walls, x))
  // The door drawn shut opened, the door drawn open shut, the gate opened; and the bars, the broken door and a door that is gone "opened".
  const a = await set('test-doors-a', { 'door-shut': 'open', 'door-open': 'shut', gate: 'open', bars: 'open', broken: 'shut', gone: 'shut' })
  //                           bars   shut   open   broken gate
  expect(at(a.light)).toEqual([false, false, true, false, false])
  expect(at(a.tokens)).toEqual([true, false, true, false, false])
  // The door drawn open, opened: light goes through it now, as tokens already did; the door drawn shut, shut: as drawn.
  const b = await set('test-doors-b', { 'door-open': 'open', 'door-shut': 'shut', gate: 'shut' })
  expect(at(b.light)).toEqual([false, true, false, false, true])
  expect(at(b.tokens)).toEqual([true, true, false, false, true])
  // Anything else in the list (from another device or a backup) counts for nothing.
  const c = await set('test-doors-c', { 'door-shut': 'ajar', 'door-open': true, __proto__: 'open', constructor: 'open' } as never)
  expect(c).toEqual(before(map('test-doors-c', { drawing: d })))

  // A .dd2vtt map's doors: shut until opened, and an opened one lets both through.
  const vtt = await readVtt(VTT, measure)
  const opened = map('test-doors-vtt', { fog: { on: false, shapes: [], walls: vtt.walls, portals: vtt.portals, doors: { 1: 'open' } } })
  const walls = await tokenWallsOf(opened, fake)
  expect([175, 455].map((x) => wallAt(walls, x))).toEqual([true, false])
  expect((await wallsOf(opened, fake)).walls).toEqual(walls)
})

test('a secret door is plain wall for players until the GM opens it, then a doorway for light and tokens; shut again, a wall', async () => {
  const d = drawing()
  // Not opened: the drawing light and tokens are worked out from is the players' own.
  expect(wallsDrawing(d, undefined)).toEqual(forPlayers(d))
  expect(wallsDrawing(d, { secret: 'shut', 'door-shut': 'open' })).toEqual(forPlayers(d))
  expect(forPlayers(d).shapes.some((s) => s.id === 'secret')).toBe(false)
  // Opened: the secret door is put back in, so its doorway is cut in the wall, and it is open.
  expect(wallsDrawing(d, { secret: 'open' }).shapes.filter((s) => s.id === 'secret')).toHaveLength(1)
  for (const [doors, wall] of [
    [undefined, true],
    [{ secret: 'open' }, false],
    [{ secret: 'shut' }, true],
  ] as const) {
    const m = map(`test-secret-${JSON.stringify(doors)}`, { drawing: d, fog: { on: false, shapes: [], ...(doors ? { doors } : {}) } })
    expect(wallAt(await tokenWallsOf(m, fake), 455), JSON.stringify(doors)).toBe(wall)
    expect(wallAt((await wallsOf(m, fake)).walls, 455), JSON.stringify(doors)).toBe(wall)
  }
})

test('the remembered walls notice a door opened or shut, and work the drawing out again only for a secret door', async () => {
  const d = drawing()
  const fog = (doors?: Record<string, 'open' | 'shut'>): MapFog => ({ on: false, shapes: [], ...(doors ? { doors } : {}) })
  const m = map('test-memo', { drawing: d, fog: fog() })
  sums = 0
  const first = await tokenWallsOf(m, fake)
  expect(sums).toBe(1)
  // The same map again, or one that reads the same: nothing worked out again.
  await tokenWallsOf(m, fake)
  await tokenWallsOf({ ...m, fog: fog() }, fake)
  expect(sums).toBe(1)
  // A door opened: the walls change at once, from the drawing's parts as they were.
  const open = await tokenWallsOf({ ...m, fog: fog({ 'door-shut': 'open' }) }, fake)
  expect(wallAt(first, 175)).toBe(true)
  expect(wallAt(open, 175)).toBe(false)
  expect(sums).toBe(1)
  // and shut again, the same walls as at first
  expect(await tokenWallsOf({ ...m, fog: fog({ 'door-shut': 'shut' }) }, fake)).toEqual(first)
  expect(sums).toBe(1)
  // A secret door opened changes the drawing they come from: worked out again.
  expect(wallAt(await tokenWallsOf({ ...m, fog: fog({ secret: 'open' }) }, fake), 455)).toBe(false)
  expect(sums).toBe(2)
  // A .dd2vtt map's doors: a door opened, or a new list of doors, is noticed too.
  const vtt = await readVtt(VTT, measure)
  const f = map('test-memo-vtt', { fog: { on: false, shapes: [], walls: vtt.walls, portals: vtt.portals } })
  expect(wallAt(await tokenWallsOf(f, fake), 175)).toBe(true)
  expect(wallAt(await tokenWallsOf({ ...f, fog: { ...f.fog!, doors: { 0: 'open' } } }, fake), 175)).toBe(false)
  expect(wallAt(await tokenWallsOf({ ...f, fog: { ...f.fog!, portals: vtt.portals.slice(1) } }, fake), 175)).toBe(false)
})

test('the doors of a map, and setting one keeps the rest of the fog and drops doors that are gone', () => {
  const d = drawing()
  const m = map('test-list', { drawing: d })
  // Doors light counts as doors (never bars nor a gap), secret ones too, where their badges go ([y up, x]), as drawn.
  expect(doorsOf(m)).toEqual([
    { key: 'door-shut', at: [490, 175], drawnOpen: false, open: false },
    { key: 'door-open', at: [490, 315], drawnOpen: true, open: true },
    { key: 'secret', at: [490, 455], drawnOpen: false, open: false, secret: true },
    { key: 'gate', at: [490, 630], drawnOpen: false, open: false },
  ])
  // A curtained arch is a door that is open as drawn; the other arches are gaps.
  expect(doorsOf(map('test-arch', { drawing: drawing([{ id: 'curtain', kind: 'asset', asset: 'dg-arch', variant: 4, at: [100, 100] }, { id: 'arch', kind: 'asset', asset: 'dg-arch', variant: 0, at: [200, 100] }]) }))).toEqual([
    { key: 'curtain', at: [600, 100], drawnOpen: true, open: true },
  ])
  // Pieces hidden in the map builder have no doors; a piece listed twice is one door.
  expect(doorsOf(map('test-hidden', { drawing: { ...d, hidden: ['objects'] } as Drawing }))).toEqual([])
  expect(doorsOf(map('test-twice', { drawing: drawing([...PIECES, PIECES[2]]) })).map((x) => x.key)).toEqual(['door-shut', 'door-open', 'secret', 'gate'])

  // No fog: one comes, off, with only the door in it.
  const one = withDoor(m, 'door-shut', 'open')
  expect(one).toEqual({ on: false, shapes: [], doors: { 'door-shut': 'open' } })
  // A fog with everything else in it: all of it stays; an entry for a door that is gone goes.
  const fog = { on: true, shapes: [{ id: 'f', mode: 'reveal', points: [[0, 0], [0, 1], [1, 1]] }], imageId: 'p', light: { level: 'dark', lights: [] }, doors: { gone: 'open', secret: 'open' } } as unknown as MapFog
  const two = withDoor({ ...m, fog }, 'door-open', 'shut')
  expect(two).toEqual({ ...fog, doors: { 'door-open': 'shut', secret: 'open' } })
  // Taking the last entry away leaves no list of doors at all.
  expect(withDoor({ ...m, fog: one }, 'door-shut', undefined)).toEqual({ on: false, shapes: [] })
  // As the GM set them.
  expect(doorsOf({ ...m, fog: two }).map((x) => [x.key, x.open])).toEqual([
    ['door-shut', false],
    ['door-open', false],
    ['secret', true],
    ['gate', false],
  ])
  // A .dd2vtt map's doors by their number, shut, their badge in the middle; one without two good ends is skipped, its number kept.
  const portals = [[[490, 140], [490, 210]], [[1, 2]], [[490, 420], [490, Infinity]], [[490, 420], [490, 490]]] as [number, number][][]
  expect(doorsOf(map('test-vtt-list', { fog: { on: false, shapes: [], portals, doors: { 3: 'open' } } }))).toEqual([
    { key: '0', at: [490, 175], drawnOpen: false, open: false },
    { key: '3', at: [490, 455], drawnOpen: false, open: true },
  ])
})

test('players get a badge only for a door the GM clicked whose state differs from its picture, on uncovered map, and nothing else about it', () => {
  const d = drawing()
  const with_ = (doors: Record<string, 'open' | 'shut'> | undefined, more: Partial<WorldMap> = {}, fog: Partial<MapFog> = {}) =>
    doorsForPlayers(map('test-badges', { drawing: d, fog: { on: false, shapes: [], ...fog, ...(doors ? { doors } : {}) }, ...more }))
  // Nothing clicked: nothing, the secret door included.
  expect(with_(undefined)).toEqual([])
  expect(doorsForPlayers(map('test-badges', { drawing: d }))).toEqual([])
  // Clicked: only those unlike their picture (the door drawn shut opened, the secret door opened; not the door drawn open opened, nor the gate shut).
  const all = { 'door-shut': 'open', 'door-open': 'open', secret: 'open', gate: 'shut' } as const
  expect(with_(all)).toEqual([
    { at: [490, 175], open: true },
    { at: [490, 455], open: true },
  ])
  expect(with_({ 'door-open': 'shut' })).toEqual([{ at: [490, 315], open: false }])
  // Under the fog: not sent (only the left half uncovered, so not the secret door at x 455).
  const left = { on: true, shapes: [{ id: 'f', mode: 'reveal' as const, points: [[0, 0], [0, 350], [700, 350], [700, 0]] as Point[] }] }
  expect(with_(all, {}, left)).toEqual([{ at: [490, 175], open: true }])
  // (the fog switched off: everything is uncovered)
  expect(with_(all, {}, { ...left, on: false })).toHaveLength(2)
  // A map players can't see: nothing.
  expect(with_(all, { visibility: 'gm' })).toEqual([])
  expect(doorsForPlayers(undefined)).toEqual([])
  // Never the door's key: a spot and a yes or no, the spot to a tenth.
  const odd = drawing([{ id: 'odd-secret-key', kind: 'asset', asset: 'dg-door', variant: 0, at: [100.04321, 200.98765] }])
  const sent = doorsForPlayers(map('test-odd', { drawing: odd, fog: { on: false, shapes: [], doors: { 'odd-secret-key': 'open' } } }))
  expect(sent).toEqual([{ at: [499, 100] }].map((x) => ({ ...x, open: true })))
  expect(JSON.stringify(sent)).not.toContain('odd-secret-key')
  // A .dd2vtt map's door opened, in the middle of the doorway.
  expect(doorsForPlayers(map('test-vtt-badges', { fog: { on: false, shapes: [], portals: [[[490, 140], [490, 210]]], doors: { 0: 'open' } } }))).toEqual([{ at: [490, 175], open: true }])
  // At most MOST_DOORS.
  const many = drawing(Array.from({ length: 250 }, (_, i) => ({ id: `d${i}`, kind: 'asset', asset: 'dg-door', variant: 0, at: [i * 2 + 1, 300] as Point })))
  const lots = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`d${i}`, 'open' as const]))
  expect(doorsForPlayers(map('test-many', { drawing: many, fog: { on: false, shapes: [], doors: lots } }))).toHaveLength(MOST_DOORS)
  expect(MOST_DOORS).toBe(200)
})

test('badges are read with care when they arrive: a spot of two finite numbers inside the picture and a yes or no, nothing else, at most 200', () => {
  expect(readDoors(undefined)).toEqual([])
  expect(readDoors({ at: [1, 2], open: true })).toEqual([])
  expect(readDoors('[]')).toEqual([])
  const got = readDoors(
    [
      { at: [10, 20], open: true, key: 'secret', id: 'x' },
      { at: [10, 20], open: 'yes' },
      { at: [10, 20] },
      { at: [10, Infinity], open: true },
      { at: [10, Number.NaN], open: false },
      { at: ['10', 20], open: false },
      { at: [10, 20, 30], open: false },
      { at: [1e9, 20], open: false },
      null,
      [10, 20, true],
      { at: [700, 0], open: false },
      { at: [701, 0], open: false },
      { at: [-1, 5], open: false },
    ],
    [700, 700],
  )
  expect(got).toEqual([
    { at: [10, 20], open: true },
    { at: [700, 0], open: false },
  ])
  // (before the picture's size is known, any spot of finite numbers that aren't huge)
  expect(readDoors([{ at: [-1, 5], open: false }])).toEqual([{ at: [-1, 5], open: false }])
  expect(readDoors(Array.from({ length: 300 }, () => ({ at: [1, 1], open: true })), [700, 700])).toHaveLength(200)
})

test('what the players’ lit picture depends on holds the doors, and nothing new on a map without them', () => {
  // (fogKey in src/fog.ts adds this to the walls it holds: '' keeps a map's key as it was)
  expect(doorsText(undefined)).toBe('')
  expect(doorsText({})).toBe('')
  expect(doorsText({ doors: {} })).toBe('')
  const a = doorsText({ doors: { x: 'open', y: 'shut' } })
  expect(a).not.toBe('')
  // the same doors in another order: the same
  expect(doorsText({ doors: { y: 'shut', x: 'open' } })).toBe(a)
  expect(doorsText({ doors: { x: 'shut', y: 'shut' } })).not.toBe(a)
  // a .dd2vtt map's doors count even before one is opened (they are what its light stops at)
  const portals = [[[490, 140], [490, 210]]] as [number, number][][]
  expect(doorsText({ portals })).not.toBe('')
  expect(doorsText({ portals, doors: { 0: 'open' } })).not.toBe(doorsText({ portals }))
})
