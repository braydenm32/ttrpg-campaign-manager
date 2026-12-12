import { expect, test } from './fixtures'
import { readRules, rulesOut } from '../src/tokenMoves'
import {
  GM_COLOUR,
  keepRuler,
  keepStroke,
  lookOf,
  marksOn,
  memberColour,
  MOST_LINES_EACH,
  POINTER_FOR,
  QUIET_FOR,
  readRuler,
  readStroke,
  readWipe,
  rulerChip,
  rulerWords,
  rulersUp,
  stillUp,
  strokeOpacity,
  thin,
  wipe,
  type MarkPeople,
  type Point,
  type Stroke,
} from '../src/tableMarks'

/**
 * Drawing on the map being shown and the ruler everyone sees (src/tableMarks.ts, round 3 of "shared
 * maps players can move on"), on a laptop.
 *
 * Without a browser: a drawing, a ruler and a wipe read field by field as they arrive (a pen or a way
 * that isn't one of the words, too many points, points off the map, things that aren't numbers, ids too
 * long); a long freehand line thinned evenly to 200 points; at most 40 lines of a pen a person on a map;
 * a pointer's line fading; who may wipe what; a mark's colour and name worked out on the device (never
 * from the message); the rules with "Can draw" off; and what a ruler says, from its points alone.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const SIZE: Point = [700, 700]
const line = { id: 'l1', mapId: 'm', pen: 'marker', way: 'free', points: [[10, 10], [20, 20], [30, 30]] }
const stroke = (id: string, more: Partial<Stroke> = {}): Stroke => ({ id, mapId: 'm', pen: 'marker', way: 'free', points: [[1, 1], [2, 2]], uid: 'u-sam', time: 0, done: true, ...more })

test('a drawing, a ruler and a wipe are read field by field as they arrive', () => {
  expect(readStroke(line)).toEqual(line)
  // Anything else in the message is left behind: its colour and its name are never taken from it.
  expect(readStroke({ ...line, done: true, colour: '#ff0000', who: 'The GM', uid: 'u-ash' })).toEqual({ ...line, done: true })
  // A pen and a way only from the fixed words.
  for (const bad of [{ pen: 'laser' }, { pen: '<b>' }, { way: 'circle' }, { way: 1 }, { pen: undefined }]) expect(readStroke({ ...line, ...bad }), JSON.stringify(bad)).toBeUndefined()
  // Ids of a sensible length (never cut short), and two points or more.
  for (const bad of [{ id: 'x'.repeat(65) }, { id: '' }, { id: 7 }, { mapId: 'm'.repeat(81) }, { points: [[1, 1]] }, { points: 'lots' }, null, [line], 'draw'])
    expect(readStroke(bad === null || typeof bad !== 'object' || Array.isArray(bad) ? bad : { ...line, ...bad }), JSON.stringify(bad)).toBeUndefined()
  // Only pairs of finite numbers are points; a straight line or an arrow keeps its two ends.
  expect(readStroke({ ...line, points: [[1, 2], [1], ['1', 2], [Infinity, 1], [NaN, 0], 'x', [1, 2, 3], null, [3, 4], [1e9, 1]] })!.points).toEqual([[1, 2], [3, 4]])
  expect(readStroke({ ...line, way: 'arrow', points: [[1, 1], [5, 5], [9, 9]] })!.points).toEqual([[1, 1], [9, 9]])
  // Too many points: only the first 200 are read.
  const long = Array.from({ length: 500 }, (_, i): Point => [i, i])
  expect(readStroke({ ...line, points: long })!.points).toEqual(long.slice(0, 200))
  // Points off the map are kept inside the picture.
  expect(readStroke({ ...line, points: [[-50, 20], [900, 1200]] }, SIZE)!.points).toEqual([[0, 20], [700, 700]])

  expect(readWipe({ ids: ['l1', 'x'.repeat(65), 3, 'l2'], mapId: 'm' })).toEqual({ ids: ['l1', 'l2'], mapId: 'm' })
  expect(readWipe({ mine: true, all: 'yes' })).toEqual({ mine: true })
  expect(readWipe({ all: true, mapId: 'm' })).toEqual({ all: true, mapId: 'm' })
  expect(readWipe({ ids: Array.from({ length: 90 }, (_, i) => `l${i}`) })!.ids).toHaveLength(MOST_LINES_EACH)
  for (const bad of [{}, { mapId: 'm' }, { ids: [] }, { ids: [5] }, null, 'wipe']) expect(readWipe(bad), JSON.stringify(bad)).toBeUndefined()

  expect(readRuler({ mapId: 'm', points: [[1, 2], [3, 4]], who: 'Bram · 300 ft' })).toEqual({ mapId: 'm', points: [[1, 2], [3, 4]] })
  expect(readRuler({ off: true })).toBe('off')
  expect(readRuler({ mapId: 'm', points: Array.from({ length: 30 }, (_, i) => [i, i]) }) as { points: Point[] }).toHaveProperty('points.length', 20)
  expect(readRuler({ mapId: 'm', points: [[-1, 2], [3, 9999]] }, SIZE)).toEqual({ mapId: 'm', points: [[0, 2], [3, 700]] })
  for (const bad of [{ mapId: 'm', points: [[1, 2]] }, { points: [[1, 2], [3, 4]] }, { mapId: 'x'.repeat(81), points: [[1, 2], [3, 4]] }, { mapId: 'm', points: [['a', 2], [3, 4]] }, { off: 'yes' }, null])
    expect(readRuler(bad), JSON.stringify(bad)).toBeUndefined()
})

test('a long freehand line is thinned evenly to 200 points, its two ends kept', () => {
  const long = Array.from({ length: 1000 }, (_, i): Point => [i, 2 * i])
  const t = thin(long)
  expect(t).toHaveLength(200)
  expect(t[0]).toEqual([0, 0])
  expect(t[199]).toEqual([999, 1998])
  // evenly: each step about the same
  const steps = t.slice(1).map((p, i) => p[0] - t[i][0])
  expect(Math.max(...steps) - Math.min(...steps)).toBeLessThanOrEqual(1)
  const short = long.slice(0, 50)
  expect(thin(short)).toEqual(short)
})

test('at most 40 lines of a pen a person on a map (the oldest goes); a finished line never grows again; a pointer fades', () => {
  let list: Stroke[] = []
  for (let i = 0; i < 45; i++) list = keepStroke(list, stroke(`s${i}`), 1000)
  expect(list).toHaveLength(40)
  expect(list[0].id).toBe('s5')
  // Someone else's, another map's and the other pen's each count apart.
  list = keepStroke(list, stroke('a1', { uid: 'u-ash' }), 1000)
  list = keepStroke(list, stroke('o1', { mapId: 'other' }), 1000)
  list = keepStroke(list, stroke('p1', { pen: 'pointer' }), 1000)
  expect(list).toHaveLength(43)
  // A line growing keeps its place; finished, it doesn't grow again; someone else's id is left alone.
  let g = keepStroke([], stroke('g', { done: false }), 0)
  g = keepStroke(g, stroke('g', { done: false, points: [[1, 1], [2, 2], [3, 3]] }), 10)
  expect(g[0].points).toHaveLength(3)
  g = keepStroke(g, stroke('g', { done: true }), 20)
  g = keepStroke(g, stroke('g', { done: false, points: [[9, 9], [8, 8], [7, 7], [6, 6]] }), 30)
  expect(g[0]).toMatchObject({ done: true, doneAt: 20, points: [[1, 1], [2, 2]] })
  expect(keepStroke(g, stroke('g', { uid: 'u-ash', points: [[5, 5], [6, 6]] }), 40)).toEqual(g)
  // A pointer's line fades over its last second, then it is gone.
  const p = keepStroke([], stroke('p', { pen: 'pointer', done: true }), 0)
  expect(strokeOpacity(p[0], 1000)).toBe(1)
  expect(strokeOpacity(p[0], POINTER_FOR - 500)).toBeCloseTo(0.5)
  expect(stillUp(p, POINTER_FOR - 1)).toHaveLength(1)
  expect(stillUp(p, POINTER_FOR)).toHaveLength(0)
  // A marker's line stays; one still being drawn whose sender went quiet goes.
  expect(stillUp([stroke('m', { time: 0 })], 60_000)).toHaveLength(1)
  expect(stillUp([stroke('q', { done: false, pen: 'pointer', time: 0 })], QUIET_FOR)).toHaveLength(0)
})

test('who may wipe what: a player only their own lines, the GM everyone’s', () => {
  const list = [stroke('s1'), stroke('s2'), stroke('a1', { uid: 'u-ash' }), stroke('g1', { uid: undefined, gm: true }), stroke('o1', { mapId: 'other' })]
  const ids = (l: Stroke[]) => l.map((s) => s.id)
  // Undo (by id) and Wipe mine, on one map.
  expect(ids(wipe(list, { ids: ['s2', 'a1', 'g1'] }, { uid: 'u-sam' }))).toEqual(['s1', 'a1', 'g1', 'o1'])
  expect(ids(wipe(list, { mine: true, mapId: 'm' }, { uid: 'u-sam' }))).toEqual(['a1', 'g1', 'o1'])
  // A player's "all" counts for nothing.
  expect(wipe(list, { all: true, mapId: 'm' }, { uid: 'u-sam' })).toBe(list)
  expect(wipe(list, { mine: true }, { uid: '' })).toBe(list)
  // The GM: their own, or everyone's on the map.
  expect(ids(wipe(list, { mine: true, mapId: 'm' }, { gm: true }))).toEqual(['s1', 's2', 'a1', 'o1'])
  expect(ids(wipe(list, { all: true, mapId: 'm' }, { gm: true }))).toEqual(['o1'])
})

test('one ruler a person, gone when they let go or after ten quiet seconds', () => {
  let r = keepRuler([], { uid: 'u-sam' }, { mapId: 'm', points: [[0, 0], [1, 1]] }, 0)
  r = keepRuler(r, { uid: 'u-sam' }, { mapId: 'm', points: [[0, 0], [2, 2]] }, 100)
  r = keepRuler(r, { gm: true }, { mapId: 'm', points: [[5, 5], [6, 6]] }, 200)
  expect(r.map((x) => [x.uid ?? 'gm', x.points[1]])).toEqual([
    ['u-sam', [2, 2]],
    ['gm', [6, 6]],
  ])
  expect(keepRuler(r, { uid: 'u-sam' }, 'off', 300).map((x) => x.gm)).toEqual([true])
  expect(rulersUp(r, 100 + QUIET_FOR)).toHaveLength(1)
})

test('a mark’s colour and name are worked out on the device, never taken from the message; “Can draw” off hides players’ marks', () => {
  const people: MarkPeople = { names: new Map([['u-sam', 'Wren & Bram'], ['u-ash', 'Ash']]), plays: new Map([['u-sam', ['wren@mfeedc0de']], ['u-ash', []]]) }
  const tokens = [
    { side: 'pc', color: '#81C784', label: 'Wren Ashdown', entityId: 'wren' },
    { side: 'pc', color: '#ba68c8', label: 'Kit', movers: ['u-ash'] },
    { side: 'foe', color: '#e57373', label: 'Bandit', movers: ['u-kim'] },
  ]
  expect(lookOf({ gm: true }, tokens, people)).toEqual({ colour: GM_COLOUR, name: 'GM' })
  // The character they play on this map (by its page, whatever device's id it goes by), else a token they may move.
  expect(lookOf({ uid: 'u-sam' }, tokens, people)).toEqual({ colour: '#81c784', name: 'Wren' })
  expect(lookOf({ uid: 'u-ash' }, tokens, people)).toEqual({ colour: '#ba68c8', name: 'Kit' })
  // No player character of theirs on the map (a foe they may move doesn't count): their own colour and name.
  expect(lookOf({ uid: 'u-kim' }, tokens, people)).toEqual({ colour: memberColour('u-kim'), name: 'A player' })
  expect(lookOf({ uid: 'u-ash' }, [], people)).toEqual({ colour: memberColour('u-ash'), name: 'Ash' })

  const marks = [stroke('s1'), stroke('g1', { uid: undefined, gm: true }), stroke('o1', { mapId: 'other' })]
  expect(marksOn(marks, 'm', false).map((s) => s.id)).toEqual(['s1', 'g1'])
  expect(marksOn(marks, 'm', true).map((s) => s.id)).toEqual(['g1'])
  expect(marksOn(marks, undefined, false)).toEqual([])
  // "Can draw" is on to start with; off, it goes with the rules on the live map.
  expect(rulesOut(undefined)).toEqual({ turns: true })
  expect(rulesOut({ noDraw: true })).toEqual({ turns: true, noDraw: true })
  expect(readRules({ noDraw: true, turns: true })).toEqual({ turns: true, noDraw: true })
  expect(readRules({ noDraw: 'yes' })).toEqual({})
})

test('what a ruler says is worked out from its points: squares, a scale, hexes, or nothing', () => {
  const squares = { grid: { size: 70, x: 0, y: 0, lines: true }, height: 700 }
  expect(rulerWords(squares, [[0, 0], [0, 420]])).toBe('30 ft')
  expect(rulerChip('Bram', rulerWords(squares, [[0, 0], [0, 420]]))).toBe('Bram · 30 ft')
  expect(rulerWords({ ...squares, grid: { ...squares.grid, feet: 10 } }, [[0, 0], [0, 140], [140, 140]])).toBe('40 ft')
  expect(rulerWords({ scale: { pixels: 100, distance: 2, unit: 'miles' }, height: 700 }, [[0, 0], [0, 300]])).toBe('6 miles')
  // Hexes: one hex is 6 miles unless the map says.
  const hexes = { hexes: { size: 50, x: 50, y: 50 }, height: 700 }
  expect(rulerWords(hexes, [[650, 50], [650, 50 + 2 * 75]])).toBe('2 hexes · 12 miles')
  expect(rulerWords({ hexes: { ...hexes.hexes, miles: 3 }, height: 700 }, [[650, 50], [650, 50 + 75]])).toBe('1 hex · 3 miles')
  // A map with none of them: only the line, no words and no chip.
  expect(rulerWords({ height: 700 }, [[0, 0], [0, 420]])).toBeUndefined()
  expect(rulerChip('Bram', undefined)).toBeUndefined()
  expect(rulerWords(squares, [[0, 0]])).toBeUndefined()
})
