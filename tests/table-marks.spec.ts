import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, open, test, mapTool } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { offline } from './lib/playerCopy'
import { drawn } from './lib/frames'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'
import { readRules, rulesOut } from '../src/tokenMoves'
import { dragWords } from '../src/mapTokens'
import {
  GM_COLOUR,
  inParts,
  keepRuler,
  keepStroke,
  lookOf,
  marksOn,
  memberColour,
  MOST_LINES,
  MOST_LINES_EACH,
  MOST_LINES_PERSON,
  MOST_RULER_POINTS,
  PART_MOST,
  POINTER_FOR,
  QUIET_FOR,
  readRuler,
  readStroke,
  readWipe,
  roundPoints,
  rulerChip,
  rulerPoints,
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
import { GM } from './lib/cloud'

/**
 * Drawing on the map being shown and the ruler everyone sees (src/tableMarks.ts, round 3 of "shared
 * maps players can move on"), on a laptop.
 *
 * Without a browser: a drawing, a ruler and a wipe read field by field as they arrive (a pen or a way
 * that isn't one of the words, too many points, points off the map, things that aren't numbers, ids too
 * long); a long freehand line thinned evenly to 200 points; at most 40 lines of a pen a person on a map;
 * a pointer's line fading; who may wipe what; a mark's colour and name worked out on the device (never
 * from the message, never from a token only lent); the rules with "Players can draw" off; what a ruler says,
 * from its points alone; nobody pushing out anyone else's lines (a sender's own oldest go, a full device
 * refuses); two GMs each keeping their own; points rounded to a tenth and a ruler's 60 points; and the
 * catch-up split into parts.
 *
 * In the app, with two browsers (the GM's, with a pretend cloud, and a joined player's copy on a phone-sized
 * screen) and pretend live rooms passing what each says to the other: the phone's tools along the bottom;
 * a marker arrow drawn on the phone shows on the GM's map and on the phone again after Back; Undo and
 * "Wipe mine"; the GM's own drawing and "Wipe drawings"; "Players can draw" off hides players' lines everywhere
 * and turns the phone's Draw off, and on again brings them back; a pointer's line fades; an app that
 * opens late gets the marker lines; stopping the showing clears them. Over the wire: lines on made-up
 * maps, from a stranger or with a GM's id in the members' room show nowhere and cost nobody a line; a
 * second phone opening (its hello with a request id) takes the GM's list while the first phone only adds
 * to its own and a line wiped there stays wiped; a burst of hellos gets one answer; a line that arrives
 * before the phone knows of the new showing is kept; a finger lifted off the map and a double click
 * while drawing. And the ruler: a player's shows on the GM's map with how far and goes when they let go,
 * and not at all with "Everyone sees it" off; the GM's own ruler reaches the phone the same way.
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
  expect(readRuler({ mapId: 'm', points: Array.from({ length: 90 }, (_, i) => [i, i]) }) as { points: Point[] }).toHaveProperty('points.length', 60)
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

test('a mark’s colour and name are worked out on the device, never taken from the message; “Players can draw” off hides players’ marks', () => {
  const people: MarkPeople = { names: new Map([['u-sam', 'Wren & Bram'], ['u-ash', 'Ash']]), plays: new Map([['u-sam', ['wren@mfeedc0de']], ['u-ash', []]]) }
  const tokens = [
    { side: 'pc', color: '#81C784', label: 'Wren Ashdown', entityId: 'wren' },
    // (Kit is lent to Ash, a Bandit to Kim: neither is a character they play)
    { side: 'pc', color: '#ba68c8', label: 'Kit', entityId: 'kit' },
    { side: 'foe', color: '#e57373', label: 'Bandit' },
  ]
  expect(lookOf({ gm: true }, tokens, people)).toEqual({ colour: GM_COLOUR, name: 'GM' })
  expect(lookOf({ gm: true, uid: GM.id }, tokens, people)).toEqual({ colour: GM_COLOUR, name: 'GM' })
  // The character they play on this map (by its page, whatever device's id it goes by).
  expect(lookOf({ uid: 'u-sam' }, tokens, people)).toEqual({ colour: '#81c784', name: 'Wren' })
  // A character only lent to them is not theirs: their own colour and their name at the table.
  expect(lookOf({ uid: 'u-ash' }, tokens, people)).toEqual({ colour: memberColour('u-ash'), name: 'Ash' })
  // No player character of theirs on the map: their own colour and name.
  expect(lookOf({ uid: 'u-kim' }, tokens, people)).toEqual({ colour: memberColour('u-kim'), name: 'A player' })
  expect(lookOf({ uid: 'u-ash' }, [], people)).toEqual({ colour: memberColour('u-ash'), name: 'Ash' })

  const marks = [stroke('s1'), stroke('g1', { uid: undefined, gm: true }), stroke('o1', { mapId: 'other' })]
  expect(marksOn(marks, 'm', false).map((s) => s.id)).toEqual(['s1', 'g1'])
  expect(marksOn(marks, 'm', true).map((s) => s.id)).toEqual(['g1'])
  expect(marksOn(marks, undefined, false)).toEqual([])
  // "Players can draw" is on to start with; off, it goes with the rules on the live map.
  expect(rulesOut(undefined)).toEqual({ turns: true })
  expect(rulesOut({ noDraw: true })).toEqual({ turns: true, noDraw: true })
  expect(readRules({ noDraw: true, turns: true })).toEqual({ turns: true, noDraw: true })
  expect(readRules({ noDraw: 'yes' })).toEqual({})
})

test('what a ruler says is worked out from its points: squares, a scale, hexes, or nothing', () => {
  const squares = { grid: { size: 70, x: 0, y: 0, lines: true }, height: 700 }
  // on squares a ruler counts them as a token's drag does (dragWords): every step to a next square once
  expect(rulerWords(squares, [[0, 0], [0, 420]])).toBe('30 ft · 6 squares')
  expect(rulerChip('Bram', rulerWords(squares, [[0, 0], [0, 420]]))).toBe('Bram · 30 ft · 6 squares')
  expect(rulerWords({ ...squares, grid: { ...squares.grid, feet: 10 } }, [[0, 0], [0, 140], [140, 140]])).toBe('40 ft · 4 squares · 28.3 ft straight')
  // three squares on the slant are three steps, as a drag counts them; the straight line is longer than that, so it isn't said (MAPSPLAY-26)
  expect(rulerWords(squares, [[665, 35], [455, 245]])).toBe('15 ft · 3 squares')
  // round a corner the straight way is the shorter, and is said
  expect(rulerWords(squares, [[0, 0], [0, 210], [280, 210]])).toBe('35 ft · 7 squares · 25 ft straight')
  expect(dragWords({ kind: 'squares', feet: 5 }, [[665, 35], [595, 105], [525, 175], [455, 245]], [455, 245], undefined, 'its')?.text).toBe('15 ft · 3 squares')
  // a battle map drawn here, with no squares set: 5 ft a square, the same way
  expect(rulerWords({ drawing: { scene: 'battle', gridSize: 70 } as never, height: 700 }, [[665, 35], [665, 385]])).toBe('25 ft · 5 squares')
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

test('nobody can push anyone else’s lines out: a person’s own oldest go first, and past the device’s limit a new line is refused', () => {
  // The review's case: one GM line and one of Ash's on map A, then 1000 of Sam's over 30 made-up maps.
  let list: Stroke[] = [stroke('gm1', { uid: GM.id, gm: true, mapId: 'A' }), stroke('ash1', { uid: 'u-ash', mapId: 'A' })]
  for (let i = 0; i < 1000; i++) list = keepStroke(list, stroke(`sam${i}`, { mapId: `made-up-${i % 30}` }), 1000)
  expect(list.map((s) => s.id)).toEqual(expect.arrayContaining(['gm1', 'ash1']))
  // Sam keeps his newest 80, every map and pen together.
  const sams = list.filter((s) => s.uid === 'u-sam')
  expect(sams).toHaveLength(MOST_LINES_PERSON)
  expect(sams.at(-1)!.id).toBe('sam999')
  expect(list).toHaveLength(MOST_LINES_PERSON + 2)
  // A full device: 1000 lines from 25 people, 40 each; a new person's line is refused, nobody's goes.
  let full: Stroke[] = []
  for (let p = 0; p < 25; p++) for (let i = 0; i < 40; i++) full = keepStroke(full, stroke(`p${p}-${i}`, { uid: `u-${p}`, mapId: 'A' }), 1000)
  expect(full).toHaveLength(MOST_LINES)
  expect(keepStroke(full, stroke('new', { uid: 'u-new', mapId: 'A' }), 1000)).toBe(full)
  // Someone already at their limit still draws: their own oldest goes.
  const more = keepStroke(full, stroke('p3-new', { uid: 'u-3', mapId: 'A' }), 1000)
  expect(more).toHaveLength(MOST_LINES)
  expect(more.some((s) => s.id === 'p3-0')).toBe(false)
  expect(more.filter((s) => s.uid !== 'u-3')).toEqual(full.filter((s) => s.uid !== 'u-3'))
  // A line growing never counts twice, even on a full device.
  const growing = keepStroke(full, stroke('p4-39', { uid: 'u-4', mapId: 'A', points: [[1, 1], [2, 2], [3, 3]] }), 1000)
  expect(growing).toHaveLength(MOST_LINES)
})

test('two GMs keep their own: Wipe mine, a ruler’s “off” and the 40-line limit go by each GM’s user id; Wipe drawings still takes everyone’s', () => {
  const list = [stroke('g1', { uid: 'u-gm1', gm: true }), stroke('g2', { uid: 'u-gm2', gm: true }), stroke('s1')]
  const ids = (l: Stroke[]) => l.map((s) => s.id)
  expect(ids(wipe(list, { mine: true, mapId: 'm' }, { gm: true, uid: 'u-gm1' }))).toEqual(['g2', 's1'])
  expect(ids(wipe(list, { all: true, mapId: 'm' }, { gm: true, uid: 'u-gm2' }))).toEqual([])
  // A player can't take off a GM's line, whichever.
  expect(wipe(list, { ids: ['g1', 'g2'] }, { uid: 'u-sam' })).toBe(list)
  let r = keepRuler([], { gm: true, uid: 'u-gm1' }, { mapId: 'm', points: [[0, 0], [1, 1]] }, 0)
  r = keepRuler(r, { gm: true, uid: 'u-gm2' }, { mapId: 'm', points: [[0, 0], [2, 2]] }, 0)
  expect(keepRuler(r, { gm: true, uid: 'u-gm1' }, 'off', 10).map((x) => x.uid)).toEqual(['u-gm2'])
  let many: Stroke[] = []
  for (let i = 0; i < 45; i++) many = keepStroke(many, stroke(`a${i}`, { uid: 'u-gm1', gm: true }), 0)
  many = keepStroke(many, stroke('b0', { uid: 'u-gm2', gm: true }), 0)
  expect(many.filter((s) => s.uid === 'u-gm1')).toHaveLength(MOST_LINES_EACH)
  expect(many.some((s) => s.id === 'b0')).toBe(true)
})

test('points are rounded to a tenth when sent and read; a ruler keeps up to 60 points, past that its first 59 and its last', () => {
  expect(roundPoints([[1.23456, 2.98], [-0.04, 699.96]])).toEqual([[1.2, 3], [0, 700]])
  expect(readStroke({ ...line, points: [[1.23456, 2.98765], [3.14159, 4.05]] })!.points).toEqual([[1.2, 3], [3.1, 4.1]])
  expect(readRuler({ mapId: 'm', points: [[1.26, 2], [3, 4.44]] })).toEqual({ mapId: 'm', points: [[1.3, 2], [3, 4.4]] })
  // Rounded, a long line is small enough: 200 points of a big map in a few kilobytes.
  const big = readStroke({ ...line, points: Array.from({ length: 200 }, (): Point => [1000 * Math.random(), 1000 * Math.random()]) })!
  expect(JSON.stringify(big).length).toBeLessThan(3500)
  // A ruler is never thinned: 60 clicks go whole, 100 go as the first 59 and the last (and are read so).
  const clicks = Array.from({ length: 100 }, (_, i): Point => [i, 2 * i])
  expect(rulerPoints(clicks.slice(0, 60))).toEqual(clicks.slice(0, 60))
  const sent = rulerPoints(clicks)
  expect(sent).toHaveLength(MOST_RULER_POINTS)
  expect(sent.slice(0, 59)).toEqual(clicks.slice(0, 59))
  expect(sent.at(-1)).toEqual([99, 198])
  expect((readRuler({ mapId: 'm', points: sent }) as { points: Point[] }).points).toEqual(sent)
})

test('the catch-up goes in parts of about 150 KB of JSON, in order, that add up to the whole', () => {
  const lines = Array.from({ length: 1000 }, (_, i) => ({ ...stroke(`l${i}`), points: Array.from({ length: 200 }, (_, j): Point => [123.4 + j, 567.8 + i]) }))
  const parts = inParts(lines)
  expect(parts.length).toBeGreaterThan(10)
  for (const part of parts) expect(JSON.stringify(part).length).toBeLessThanOrEqual(PART_MOST)
  expect(parts.flat()).toEqual(lines)
  // Small lists are one part; an empty list is one empty part (an empty list is news too).
  expect(inParts(lines.slice(0, 3))).toEqual([lines.slice(0, 3)])
  expect(inParts([])).toEqual([[]])
})

// ---------- in the app: a joined player's phone and the GM's map ----------

const CLOUD = 'feedc0de-3333-4333-8333-333333333333'
const TAIL = '@mfeedc0de'
// (named as the app names a joined copy, memberWorldId: the member list and who plays whom are read from it)
const COPY = `member-${CLOUD}`
const WREN_RING = '#4fc3f7'
const GOLD = '#d9ad55'

/** A plain picture w × h, made in the page, as a PNG. */
const picture = (p: Page, w: number, h: number) =>
  p.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#6b5a45'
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

const SHOW = (id: string, mapId: string) => ({ id, kind: 'image', title: 'The Glass Barrow', assetId: `tm-picture${TAIL}`, mapId: `${mapId}${TAIL}`, live: true, at: Date.now() })

/** A joined player's copy of the GM's world with its battle map up (the GM's map id, as the server's copy renames it): Sam plays Wren. */
async function makeCopy(page: Page, base: Row, mapId: string) {
  // (an earlier test in this worker's browser may have pressed Back on the same showing id: that is remembered on the device)
  await page.evaluate((key) => localStorage.removeItem(key), `codex.seenShowing.${COPY}`)
  const { cloud: _c, showing: _s, handouts: _h, spread: _p, gmScreen: _g, ...rest } = base
  const shared = {
    memberOf: CLOUD,
    fetchedAt: Date.now(),
    me: 'u-sam',
    members: [
      { userId: 'u-sam', name: 'Sam', role: 'player' },
      { userId: 'u-ash', name: 'Ash', role: 'player' },
    ],
    claims: [{ entityId: `tm-wren${TAIL}`, userId: 'u-sam', notes: '', approved: true }],
    notes: [],
    questions: [],
  }
  const now = Date.now()
  const map = `${mapId}${TAIL}`
  await putBack(page, 'worlds', [[COPY, { ...rest, id: COPY, shared, showing: SHOW('test-show-1', mapId), handouts: [SHOW('test-show-1', mapId)] } as Row]])
  await putBack(page, 'maps', [[map, { id: map, worldId: COPY, name: 'The Glass Barrow', imageId: `tm-picture${TAIL}`, width: 700, height: 700, visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true }, createdAt: now }]])
  await putBack(page, 'entities', [[`tm-wren${TAIL}`, { id: `tm-wren${TAIL}`, worldId: COPY, type: 'pc', name: 'Wren Ashdown', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'HP', value: '21 of 27' }], createdAt: now, updatedAt: now }]])
  await page.evaluate(
    async ({ id, worldId, png }) => {
      const blob = await (await fetch(`data:image/png;base64,${png}`)).blob()
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction('assets', 'readwrite')
          tx.objectStore('assets').put({ id, worldId, name: 'The Glass Barrow.png', mime: 'image/png', size: blob.size, blob, tags: [], visibility: 'players', createdAt: 1 })
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      })
    },
    { id: `tm-picture${TAIL}`, worldId: COPY, png: await picture(page, 700, 700) },
  )
  return async () => {
    await putBack(page, 'worlds', [[COPY, null]])
    await putBack(page, 'maps', [[map, null]])
    await putBack(page, 'entities', [[`tm-wren${TAIL}`, null]])
    await putBack(page, 'assets', [[`tm-picture${TAIL}`, null]])
    await page.evaluate(() => localStorage.removeItem('atlas.rulerShared'))
  }
}

/** A new showing on the player's copy, saved as the GM's world arriving would save it (and Dexie in another tab says so). */
async function showNow(page: Page, showing: Row | null) {
  await patchRecord(page, 'worlds', COPY, { showing })
  await page.evaluate((id) => {
    const bc = new BroadcastChannel('x-storagemutated-1')
    bc.postMessage({ 'idb://ttrpg-campaign-manager/worlds/': { from: id, to: id, d: 1, l: null, r: null } })
    bc.close()
  }, COPY)
}

/** Where a spot on a map ([y up from the bottom, x], map units, 700 × 700) is on the screen. */
async function spot(page: Page, picture: string, [y, x]: Point) {
  await drawn(page)
  const box = (await page.locator(picture).first().boundingBox())!
  return { x: box.x + (x / 700) * box.width, y: box.y + ((700 - y) / 700) * box.height }
}
const PHONE_MAP = '.live-map-layer .leaflet-image-layer'
const GM_MAP = '.map-body .leaflet-image-layer'

/** A drag with the mouse from one spot to another, through the middle; `hold` keeps the button down at the end. */
async function drag(page: Page, picture: string, from: Point, to: Point, hold = false) {
  const a = await spot(page, picture, from)
  const b = await spot(page, picture, to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 6 })
  await page.mouse.move(b.x, b.y, { steps: 6 })
  if (!hold) await page.mouse.up()
}

/** The lines drawn on a map screen (a line and its arrow head are two), and their colours. */
const lines = (page: Page, scope: string) => page.locator(`${scope} .leaflet-table-drawings-pane path.table-line`)
const colours = (page: Page, scope: string) => lines(page, scope).evaluateAll((els) => els.map((e) => e.getAttribute('stroke')))

/**
 * The GM's side, in a browser of its own: a synced world where Sam plays Wren (approved) and Ash has
 * joined, a 700 × 700 battle map with squares of 70 and Wren's token, shown to players. Then the
 * player's copy (on `page`, offline, with pretend live rooms) and a relay passing what the GM's app says
 * in its room to the phone and what the phone says in the members' room to the GM's app.
 */
async function table(browser: Browser, page: Page, world: { world: unknown }) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  await fakeCloud(context, state)
  const host = await context.newPage()
  const gm = await fakeRealtime(host)
  await host.goto('/')
  await host.getByRole('button', { name: /New world/ }).click()
  await host.getByLabel('Name').fill('Test table marks')
  await host.getByLabel(/Just building it for now/).check()
  await host.getByRole('button', { name: 'Create world' }).click()
  await host.waitForURL(/\/w\/[^/]+/)
  const w = new URL(host.url()).pathname.match(/^\/w\/[^/]+/)![0]
  const worldRow = (await readAll<Row>(host, 'worlds'))[0]
  const wid = worldRow.id
  state.worldId = wid
  const now = Date.now()
  const page0 = { worldId: wid, type: 'pc', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now }
  // (Bram, a Large character nobody plays yet)
  await putRows(host, 'entities', [
    { ...page0, id: 'tm-wren', name: 'Wren Ashdown', fields: [{ key: 'HP', value: '21' }] },
    { ...page0, id: 'tm-bram', name: 'Bram' },
  ])
  await putRows(host, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
  await putRows(host, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
  state.world_members.push(
    { world_id: wid, user_id: 'u-sam', display_name: 'Sam', role: 'player', created_at: '2026-12-01T10:00:00Z' },
    { world_id: wid, user_id: 'u-ash', display_name: 'Ash', role: 'player', created_at: '2026-12-01T10:00:00Z' },
  )
  state.character_claims.push({ world_id: wid, entity_id: 'tm-wren', user_id: 'u-sam', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' })
  await open(host, `${w}/maps`)
  await host.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: 'Test marks.png', mimeType: 'image/png', buffer: Buffer.from(await picture(host, 700, 700), 'base64') })
  await host.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
  await host.waitForURL(/\/maps\/[^/]+$/)
  const map = (await readAll<Row & { name: string }>(host, 'maps')).find((m) => m.name === 'Test marks')!
  await patchRecord(host, 'maps', map.id, { visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true } })
  await putRows(host, 'pins', [
    { id: 'tm-t-wren', worldId: wid, mapId: map.id, label: 'Wren', kind: 'point', position: [595, 105], color: WREN_RING, visibility: 'players', note: '', token: { side: 'pc' }, entityId: 'tm-wren' },
    { id: 'tm-t-bram', worldId: wid, mapId: map.id, label: 'Bram', kind: 'point', position: [630, 630], color: '#81c784', visibility: 'players', note: '', token: { side: 'pc', size: 'large' }, entityId: 'tm-bram' },
  ])
  await open(host, `${w}/maps/${map.id}`)
  await (await mapTool(host, 'Show this map (live)')).click()
  await expect(host.locator('.map-live-chip')).toBeVisible()
  const maps = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}` && Array.isArray(x.payload.pins))
  await expect.poll(() => maps().length, { timeout: 20_000 }).toBeGreaterThan(0)

  // The player's phone.
  await offline(page)
  const rt = await fakeRealtime(page)
  await page.goto('/')
  const remove = await makeCopy(page, world.world as Row, map.id)
  await open(page, `/w/${COPY}`)
  await expect(page.locator('.live-map-layer')).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => [...rt.joined]).toContain(`realtime:members:${CLOUD}`)
  // From now on what each says reaches the other, as the server would pass it on (the picture is the one the phone has).
  type Phone = { rt: typeof rt; toPhone: number; toGm: number }
  const mapFor = (x: (typeof gm.sent)[number]) => ({ asset: 'tm-picture', v: 1, pins: x.payload.pins, rules: x.payload.rules })
  const phones: Phone[] = [{ rt, toPhone: Math.max(0, gm.sent.indexOf(maps().at(-1)!)), toGm: 0 }]
  const relay = setInterval(() => {
    for (const ph of phones) {
      for (; ph.toPhone < gm.sent.length; ph.toPhone++) {
        const x = gm.sent[ph.toPhone]
        if (x.topic !== `realtime:table:${wid}`) continue
        if (x.event === 'map' && Array.isArray(x.payload.pins)) ph.rt.say(`table:${CLOUD}`, 'map', mapFor(x))
        if (['draw', 'draw-wipe', 'ruler', 'drawings', 'ping'].includes(x.event)) ph.rt.say(`table:${CLOUD}`, x.event, x.payload)
      }
      for (; ph.toGm < ph.rt.sent.length; ph.toGm++) {
        const x = ph.rt.sent[ph.toGm]
        if (x.topic === `realtime:members:${CLOUD}` && ['draw', 'draw-wipe', 'ruler', 'hello', 'ping'].includes(x.event)) gm.say(`members:${wid}`, x.event, x.payload)
      }
    }
  }, 50)
  // The phone has the pins (Wren is Sam's to move), so his colour is Wren's ring.
  await expect(page.locator('.live-map-layer .map-token.mine')).toHaveCount(1)
  const others: BrowserContext[] = []
  /** A second phone of Sam's (a browser of its own, with its own copy), opening now: its hello reaches the GM's app once `ready` is done. */
  const addPhone = async (ready?: () => Promise<void>) => {
    const ctx = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 390, height: 844 } })
    others.push(ctx)
    await ctx.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
    const p2 = await ctx.newPage()
    await offline(p2)
    const rt2 = await fakeRealtime(p2)
    await p2.goto('/')
    await makeCopy(p2, world.world as Row, map.id)
    await open(p2, `/w/${COPY}`)
    await expect(p2.locator('.live-map-layer')).toBeVisible()
    await expect.poll(() => [...rt2.joined]).toContain(`realtime:table:${CLOUD}`)
    rt2.say(`table:${CLOUD}`, 'map', mapFor(maps().at(-1)!))
    await ready?.()
    // (from now on: its hello, said as it joined, goes to the GM's app, and the answer comes back)
    phones.push({ rt: rt2, toPhone: gm.sent.length, toGm: 0 })
    return { page: p2, rt: rt2 }
  }
  const done = async () => {
    clearInterval(relay)
    await remove()
    for (const c of others) await c.close()
    await context.close()
  }
  /** Waits until everything the GM's app has said so far has been passed on to every phone. */
  const relayed = async () => {
    const n = gm.sent.length
    await expect.poll(() => phones.every((ph) => ph.toPhone >= n)).toBe(true)
  }
  return { host, gm, rt, wid, w, mapId: map.id, done, addPhone, relayed }
}

/** A line as a member's app would send it, on the members' room. */
const said = (id: string, mapId: string, uid: string, points: Point[] = [[100, 100], [100, 600]]) => ({ id, mapId, pen: 'marker', way: 'free', points, done: true, uid })
/** Each point of every line or ruler sent is rounded to a tenth. */
const tenths = (sent: { event: string; payload: Record<string, unknown> }[]) =>
  sent.filter((x) => x.event === 'draw' || (x.event === 'ruler' && Array.isArray(x.payload.points))).every((x) => (x.payload.points as Point[]).flat().every((n) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-6))

test('a player draws on the shown map from their phone: the GM’s map and theirs show it, Undo, Wipe mine, the GM’s own lines, Players can draw, a pointer that fades, a late app, and stopping the showing', async ({ browser, page, world }) => {
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 390, height: 844 })
  let t: Awaited<ReturnType<typeof table>> | undefined
  try {
    t = await table(browser, page, world)
    const { host, gm, rt, wid } = t
    const layer = page.locator('.live-map-layer')
    const draws = () => rt.sent.filter((x) => x.event === 'draw')

    // The tools along the bottom, big enough to tap, and the token strip with Move.
    const tools = layer.getByRole('navigation', { name: 'Map tools' })
    for (const name of ['Move', 'Ruler', 'Draw', 'Ping']) {
      const b = (await tools.getByRole('button', { name }).boundingBox())!
      expect(b.height, name).toBeGreaterThanOrEqual(44)
    }
    await expect(tools.getByRole('button', { name: 'Move' })).toHaveAttribute('aria-pressed', 'true')
    await expect(layer.locator('.play-strip')).toContainText('Wren')
    // (no Shapes here: their placing lives inside the map's own screen)
    await expect(tools.getByRole('button', { name: 'Shapes' })).toHaveCount(0)

    // Draw: a pen, a way, their colour (only shown), Undo and Wipe mine (nothing yet).
    await tools.getByRole('button', { name: 'Draw' }).click()
    const row = layer.getByRole('group', { name: 'Drawing' })
    await expect(row.getByRole('button', { name: /Pointer/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(row.getByRole('img', { name: 'Your colour' })).toHaveCSS('background-color', 'rgb(79, 195, 247)')
    await expect(row.getByRole('button', { name: 'Undo' })).toBeDisabled()
    await expect(row.getByRole('button', { name: 'Wipe mine' })).toBeDisabled()
    await expect(layer.locator('.play-strip')).toHaveCount(0)
    // It fits a phone 360 wide.
    await page.setViewportSize({ width: 360, height: 740 })
    for (const box of [row, tools]) expect(await box.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
    expect((await tools.getByRole('button', { name: 'Ping' }).boundingBox())!.x + (await tools.getByRole('button', { name: 'Ping' }).boundingBox())!.width).toBeLessThanOrEqual(360)
    await page.setViewportSize({ width: 390, height: 844 })
    // Two rows of buttons, not three, with Wipe mine beside Undo (MAPSPLAY-26).
    expect((await row.boundingBox())!.height).toBeLessThan(120)
    const [undoAt, wipeAt] = [(await row.getByRole('button', { name: 'Undo' }).boundingBox())!, (await row.getByRole('button', { name: 'Wipe mine' }).boundingBox())!]
    expect(Math.abs(undoAt.y - wipeAt.y)).toBeLessThan(4)

    // A marker arrow, starting on Wren's own token: it draws (the token stays where it is).
    await row.getByRole('button', { name: /Marker/ }).click()
    await row.getByRole('button', { name: 'Arrow' }).click()
    await drag(page, PHONE_MAP, [595, 105], [385, 385], true)
    // While the finger is down the phone draws the line itself (a line and its head), and the GM's map gets it growing.
    const preview = layer.locator('.leaflet-table-drawings-pane path.table-line-preview')
    await expect(preview).toHaveCount(2)
    expect(await preview.evaluateAll((els) => els.map((e) => e.getAttribute('stroke')))).toEqual([WREN_RING, WREN_RING])
    await expect(lines(page, '.live-map-layer')).toHaveCount(0)
    await expect(lines(host, '.map-body')).toHaveCount(2)
    await page.mouse.up()
    await expect(lines(page, '.live-map-layer')).toHaveCount(2)
    await expect(preview).toHaveCount(0)
    expect(await colours(page, '.live-map-layer')).toEqual([WREN_RING, WREN_RING])
    // It went growing, under one id, in the members' room with Sam's user id and never a colour; the last finished.
    await expect.poll(() => draws().at(-1)?.payload.done).toBe(true)
    expect(new Set(draws().map((x) => x.topic))).toEqual(new Set([`realtime:members:${CLOUD}`]))
    expect(new Set(draws().map((x) => x.payload.id)).size).toBe(1)
    for (const x of draws()) expect(Object.keys(x.payload).sort().join()).toMatch(/^(done,)?id,mapId,pen,points,uid,way$/)
    expect(draws().at(-1)!.payload).toMatchObject({ mapId: t.mapId, pen: 'marker', way: 'arrow', uid: 'u-sam' })
    expect((draws().at(-1)!.payload.points as Point[]).length).toBe(2)
    expect((await getRecord(host, 'pins', 'tm-t-wren'))!.position).toEqual([595, 105])
    // The GM's map shows it in Wren's colour.
    await expect(lines(host, '.map-body')).toHaveCount(2)
    expect(await colours(host, '.map-body')).toEqual([WREN_RING, WREN_RING])
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/table-marks-phone-draw.png` })
    // A second look: Back, then back to the map, and it is still there.
    await layer.getByRole('button', { name: 'Back' }).click()
    await expect(layer).toHaveCount(0)
    await page.locator('.showing-reopen').click()
    await expect(layer).toBeVisible()
    await tools.getByRole('button', { name: 'Draw' }).click()
    await expect(lines(page, '.live-map-layer')).toHaveCount(2)

    // Undo takes it off, here and on the GM's map.
    await row.getByRole('button', { name: 'Undo' }).click()
    await expect(lines(page, '.live-map-layer')).toHaveCount(0)
    await expect(lines(host, '.map-body')).toHaveCount(0)
    // Two free lines, then Wipe mine.
    await row.getByRole('button', { name: /Marker/ }).click()
    await row.getByRole('button', { name: 'Free' }).click()
    await drag(page, PHONE_MAP, [455, 105], [455, 385])
    await drag(page, PHONE_MAP, [315, 105], [315, 385])
    await expect(lines(host, '.map-body')).toHaveCount(2)
    await row.getByRole('button', { name: 'Wipe mine' }).click()
    await expect(lines(page, '.live-map-layer')).toHaveCount(0)
    await expect(lines(host, '.map-body')).toHaveCount(0)

    // The GM draws too, in gold, on their own map: the phone shows it.
    await (await mapTool(host, 'Draw')).click()
    const bar = host.locator('.draw-bar')
    await bar.getByRole('button', { name: 'Marker' }).click()
    await drag(host, GM_MAP, [525, 175], [525, 455])
    await expect(lines(host, '.map-body')).toHaveCount(1)
    expect(await colours(host, '.map-body')).toEqual([GOLD])
    await expect(lines(page, '.live-map-layer')).toHaveCount(1)
    expect(await colours(page, '.live-map-layer')).toEqual([GOLD])
    // (in the GM's room, by the GM's own user id: only GMs can send there)
    expect(gm.sent.filter((x) => x.event === 'draw').every((x) => x.topic === `realtime:table:${wid}` && x.payload.uid === GM.id)).toBe(true)
    // A player's Wipe mine leaves the GM's lines alone; the GM's Wipe drawings takes everyone's.
    await drag(page, PHONE_MAP, [455, 105], [455, 385])
    await expect(lines(host, '.map-body')).toHaveCount(2)
    await row.getByRole('button', { name: 'Wipe mine' }).click()
    await expect(lines(host, '.map-body')).toHaveCount(1)
    await expect(lines(page, '.live-map-layer')).toHaveCount(1)
    await drag(page, PHONE_MAP, [455, 105], [455, 385])
    await expect(lines(host, '.map-body')).toHaveCount(2)
    await bar.getByRole('button', { name: 'Wipe drawings' }).click()
    await expect(lines(host, '.map-body')).toHaveCount(0)
    await expect(lines(page, '.live-map-layer')).toHaveCount(0)

    // "Players can draw" off: players' lines are hidden everywhere (the GM's still show), and the phone's Draw says so and draws nothing.
    await drag(page, PHONE_MAP, [455, 105], [455, 385])
    await drag(host, GM_MAP, [525, 175], [525, 455])
    await expect(lines(host, '.map-body')).toHaveCount(2)
    await expect(lines(page, '.live-map-layer')).toHaveCount(2)
    const canDraw = bar.getByRole('switch', { name: 'Players can draw' })
    await expect(canDraw).toHaveAttribute('aria-checked', 'true')
    await canDraw.click()
    await expect(canDraw).toHaveAttribute('aria-checked', 'false')
    expect(((await getRecord(host, 'worlds', wid))!.gmScreen as { tokenRules?: object }).tokenRules).toEqual({ noDraw: true })
    await expect(lines(host, '.map-body')).toHaveCount(1)
    expect(await colours(host, '.map-body')).toEqual([GOLD])
    await expect(lines(page, '.live-map-layer')).toHaveCount(1)
    await expect(row).toContainText('Your GM has switched drawing off.')
    await expect(row.getByRole('button', { name: /Marker/ })).toHaveCount(0)
    const before = draws().length
    await drag(page, PHONE_MAP, [245, 105], [245, 385])
    // (a ping after it: once it has gone out, a line drawn before it would have too)
    await tools.getByRole('button', { name: 'Ping' }).click()
    const pinged = rt.sent.filter((x) => x.event === 'ping').length
    // (the drag above moved the map instead: a spot still on the screen)
    const at = await spot(page, PHONE_MAP, [385, 245])
    await page.mouse.click(at.x, at.y)
    await expect.poll(() => rt.sent.filter((x) => x.event === 'ping').length).toBe(pinged + 1)
    expect(draws().length).toBe(before)
    await tools.getByRole('button', { name: 'Draw' }).click()
    // (the same switch sits with the players' switches under More in the Tokens panel)
    await (await mapTool(host, 'Tokens')).click()
    const more = host.locator('.tokens-panel .tokens-more')
    if ((await more.getAttribute('open')) === null) await more.locator('summary').click()
    await expect(more.getByRole('switch', { name: 'Players can draw' })).toHaveAttribute('aria-checked', 'false')
    await more.getByRole('switch', { name: 'Players can draw' }).click()
    // On again: their marker line is back on both.
    await expect(lines(host, '.map-body')).toHaveCount(2)
    await expect(lines(page, '.live-map-layer')).toHaveCount(2)
    await expect(row.getByRole('button', { name: /Marker/ })).toBeVisible()

    // A pointer's line fades a few seconds after it is finished.
    await row.getByRole('button', { name: /Pointer/ }).click()
    await drag(page, PHONE_MAP, [105, 105], [105, 385])
    await expect(lines(host, '.map-body')).toHaveCount(3)
    await expect(lines(page, '.live-map-layer')).toHaveCount(3)
    await expect(lines(host, '.map-body')).toHaveCount(2, { timeout: 8000 })
    await expect(lines(page, '.live-map-layer')).toHaveCount(2, { timeout: 8000 })

    // An app that opens late (the phone reloads) gets the marker lines from the GM's app.
    await page.reload()
    // (they pressed Back on this showing before, so it waits behind its button)
    await page.locator('.showing-reopen').click()
    await expect(layer).toBeVisible()
    await expect(lines(page, '.live-map-layer')).toHaveCount(2, { timeout: 15_000 })
    expect(gm.sent.some((x) => x.event === 'drawings' && x.topic === `realtime:table:${wid}`)).toBe(true)

    // Stopping the showing: gone on the GM's map, and gone on the phone, even when the map is shown again.
    await host.getByRole('button', { name: 'Stop showing' }).first().click()
    await expect(host.locator('.map-live-chip')).toHaveCount(0)
    await expect(lines(host, '.map-body')).toHaveCount(0)
    await showNow(page, null)
    await expect(layer).toHaveCount(0)
    await (await mapTool(host, 'Show this map (live)')).click()
    await expect(host.locator('.map-live-chip')).toBeVisible()
    await showNow(page, SHOW('test-show-2', t.mapId))
    await expect(layer).toBeVisible()
    await expect(layer.locator('.map-token.mine')).toHaveCount(1)
    // What could bring the lines back is a catch-up from the GM's app: ask for one, and wait until the phone has it
    // (a line of Ash's said to the phone after the answer: once it shows, the answer was heard first).
    const answers = gm.sent.filter((x) => x.event === 'drawings').length
    gm.say(`members:${wid}`, 'hello', { uid: 'u-ash', req: 'after-stop' })
    await expect.poll(() => gm.sent.filter((x) => x.event === 'drawings').length).toBeGreaterThan(answers)
    await t.relayed()
    rt.say(`members:${CLOUD}`, 'draw', said('after-stop-ash', t.mapId, 'u-ash'))
    await expect(lines(page, '.live-map-layer')).toHaveCount(1)
    await expect(lines(host, '.map-body')).toHaveCount(0)
    // Every point of every line sent, both ways, was rounded to a tenth.
    expect(tenths(rt.sent)).toBe(true)
    expect(tenths(gm.sent)).toBe(true)
  } finally {
    await t?.done()
  }
})

test('only the shown map’s lines are taken, from members; a late phone’s catch-up adds and never takes away; a wiped line stays wiped; a burst of hellos gets one answer; lines that arrive before a new showing is known are kept', async ({ browser, page, world }) => {
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 390, height: 844 })
  let t: Awaited<ReturnType<typeof table>> | undefined
  try {
    t = await table(browser, page, world)
    const { host, gm, rt, wid, mapId } = t
    const layer = page.locator('.live-map-layer')
    const tools = layer.getByRole('navigation', { name: 'Map tools' })
    const answers = () => gm.sent.filter((x) => x.event === 'drawings' && x.topic === `realtime:table:${wid}`)

    // Sam draws a marker line on his phone, the GM one on the map: both on both.
    await tools.getByRole('button', { name: 'Draw' }).click()
    const row = layer.getByRole('group', { name: 'Drawing' })
    await row.getByRole('button', { name: /Marker/ }).click()
    await drag(page, PHONE_MAP, [455, 105], [455, 385])
    await (await mapTool(host, 'Draw')).click()
    await host.locator('.draw-bar').getByRole('button', { name: 'Marker' }).click()
    await drag(host, GM_MAP, [525, 175], [525, 455])
    await expect(lines(host, '.map-body')).toHaveCount(2)
    await expect(lines(page, '.live-map-layer')).toHaveCount(2)
    const gmLine = gm.sent.findLast((x) => x.event === 'draw')!.payload.id as string

    // Two fingers down on the GM's map, the second lifted outside it: the next one-finger drag still draws.
    await host.evaluate(() => {
      const box = document.querySelector('.map-body .leaflet-container')!
      const r = box.getBoundingClientRect()
      const say = (type: string, pointerId: number, isPrimary: boolean, on: EventTarget) =>
        on.dispatchEvent(new PointerEvent(type, { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId, isPrimary, pointerType: 'touch', bubbles: true, cancelable: true }))
      say('pointerdown', 11, true, box)
      say('pointerdown', 12, false, box)
      say('pointerup', 11, true, box)
      say('pointerup', 12, false, document.body)
    })
    await drag(host, GM_MAP, [595, 175], [595, 455])
    await expect(lines(host, '.map-body')).toHaveCount(3)
    await expect(lines(page, '.live-map-layer')).toHaveCount(3)
    await host.locator('.draw-bar').getByRole('button', { name: 'Undo' }).click()
    await expect(lines(host, '.map-body')).toHaveCount(2)
    await expect(lines(page, '.live-map-layer')).toHaveCount(2)
    // A double click while drawing doesn't zoom the map. (Zoomed in one step and settled, a double click, then
    // one step out: back to where it began. Had the double click zoomed, it never could be: a zoom asked for
    // during another's animation is dropped, and otherwise it would end a step further in.)
    const wide = (await host.locator(GM_MAP).first().boundingBox())!.width
    const ratio = async () => Math.round(((await host.locator(GM_MAP).first().boundingBox())!.width / wide) * 10) / 10
    const settled = () => expect(host.locator('.map-body .leaflet-zoom-anim')).toHaveCount(0)
    await host.locator('.map-body .leaflet-control-zoom-in').click()
    await expect.poll(ratio).toBe(2)
    await settled()
    const mid = await spot(host, GM_MAP, [245, 455])
    await host.mouse.dblclick(mid.x, mid.y)
    await host.locator('.map-body .leaflet-control-zoom-out').click()
    await expect.poll(ratio).toBe(1)
    await settled()
    await expect(lines(host, '.map-body')).toHaveCount(2)

    // In the members' room, on both: lines on made-up maps (from a member), one from someone who isn't a
    // member, and one with the GM's own id. None shows, and nothing of anyone else's goes. Then a real
    // line of Ash's on the shown map: once it shows, everything before it was heard.
    for (const [say, room] of [
      [gm.say, `members:${wid}`],
      [rt.say, `members:${CLOUD}`],
    ] as const) {
      // (Ash is heard at most a dozen times a second: eight, a ruler, and the real line)
      for (let i = 0; i < 8; i++) say(room, 'draw', said(`made-up-${i}`, `made-up-map-${i}`, 'u-ash'))
      say(room, 'draw', said('stranger', mapId, 'u-stranger'))
      say(room, 'draw', said('posing', mapId, GM.id))
      say(room, 'ruler', { mapId: 'made-up-map-0', points: [[10, 10], [500, 500]], uid: 'u-ash' })
      say(room, 'draw', said('ash-ok', mapId, 'u-ash', [[200, 100], [200, 600]]))
    }
    await expect(lines(host, '.map-body')).toHaveCount(3)
    await expect(lines(page, '.live-map-layer')).toHaveCount(3)
    await expect(host.locator('.map-body .leaflet-table-drawings-pane path.table-ruler')).toHaveCount(0)
    await expect(layer.locator('.leaflet-table-drawings-pane path.table-ruler')).toHaveCount(0)

    // A line only phone A has (the GM's app missed it), and the GM's line wiped on phone A (the wipe
    // reached it, not the GM's app).
    rt.say(`members:${CLOUD}`, 'draw', said('ash-phone-only', mapId, 'u-ash', [[300, 100], [300, 600]]))
    rt.say(`table:${CLOUD}`, 'draw-wipe', { ids: [gmLine], uid: GM.id })
    const heardAt = Date.now()
    await expect(lines(page, '.live-map-layer')).toHaveCount(3)
    await expect(lines(host, '.map-body')).toHaveCount(3)

    // Phone B opens: its hello carries a request id, and the GM's answer names it. (Only once phone A's
    // line is more than ten seconds old: an asker keeps lines it heard itself in the last ten seconds.)
    const before = answers().length
    const b = await t.addPhone(() => page.waitForTimeout(Math.max(0, heardAt + 10_500 - Date.now())))
    const bReqs = b.rt.sent.filter((x) => x.event === 'hello').map((x) => x.payload.req as string)
    expect(bReqs.length).toBeGreaterThan(0)
    for (const r of bReqs) expect(r).toMatch(/^[\w-]{1,64}$/)
    await expect.poll(() => answers().slice(before).some((x) => (x.payload.reqs as string[] | undefined)?.some((r) => bReqs.includes(r)))).toBe(true)
    // Phone B takes it as the whole truth: Sam's, the GM's and Ash's.
    await expect(lines(b.page, '.live-map-layer')).toHaveCount(3)
    // Phone A only adds what it lacks: its own line of Ash's stays, and the GM's line it saw wiped doesn't come back
    // (a line said to it after the answer: once that shows, the answer was heard first).
    await t.relayed()
    rt.say(`members:${CLOUD}`, 'draw', said('sentinel', mapId, 'u-ash', [[400, 100], [400, 600]]))
    await expect(lines(page, '.live-map-layer')).toHaveCount(4)
    expect(await colours(page, '.live-map-layer')).not.toContain(GOLD)

    // A burst of ten hellos: one answer, naming every one of them, and no other for the next two seconds.
    const burst = Array.from({ length: 10 }, (_, i) => `burst-${i}`)
    const n = answers().length
    for (const req of burst) gm.say(`members:${wid}`, 'hello', { uid: 'u-ash', req })
    await expect.poll(() => answers().length).toBeGreaterThan(n)
    const got = answers().slice(n)
    expect(new Set(got.map((x) => x.payload.answer)).size).toBe(1)
    expect(got[0].payload.reqs).toEqual(burst)
    expect(got[0].payload).toMatchObject({ mapId, part: 0, of: 1 })
    // (the GM's app answers at most once every two seconds: wait those out, and nothing more came)
    await host.waitForTimeout(2500)
    expect(new Set(answers().slice(n).map((x) => x.payload.answer)).size).toBe(1)

    // A phone learns of a new showing a moment late: a line on the new showing's map that came first is
    // kept (here: the phone stops showing, a line arrives for the map, then the map is shown again).
    await showNow(page, null)
    await expect(layer).toHaveCount(0)
    rt.say(`members:${CLOUD}`, 'draw', said('early', mapId, 'u-ash', [[500, 100], [500, 600]]))
    rt.say(`members:${CLOUD}`, 'draw', said('elsewhere', 'made-up-map-9', 'u-ash', [[500, 100], [500, 600]]))
    await t.relayed()
    await showNow(page, SHOW('test-show-3', mapId))
    await expect(layer).toBeVisible()
    await expect(lines(page, '.live-map-layer')).toHaveCount(1)
  } finally {
    await t?.done()
  }
})

test('a player’s ruler shows on the GM’s map with how far, and goes when they let go; not at all with “Everyone sees it” off; the GM’s reaches the phone', async ({ browser, page, world }) => {
  test.setTimeout(240_000)
  let t: Awaited<ReturnType<typeof table>> | undefined
  try {
    t = await table(browser, page, world)
    const { host, rt, wid } = t
    const layer = page.locator('.live-map-layer')
    const tools = layer.getByRole('navigation', { name: 'Map tools' })
    const rulers = () => rt.sent.filter((x) => x.event === 'ruler')
    const gmRuler = host.locator('.map-body .leaflet-table-drawings-pane path.table-ruler')
    const gmChip = host.locator('.map-body .ruler-chip')

    // Press and drag six squares: the GM's map shows Sam's ruler, dashed in Wren's colour, "Wren · 30 ft".
    await tools.getByRole('button', { name: 'Ruler' }).click()
    // With a finger first (real touch events, MAPSPLAY-3): the browser leaves the whole drag to the ruler, and takes none of it for scrolling.
    await expect(layer.locator('.leaflet-container')).toHaveCSS('touch-action', 'none')
    {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true })
      const [a, b] = [await spot(page, PHONE_MAP, [455, 105]), await spot(page, PHONE_MAP, [455, 525])]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] })
      for (let i = 1; i <= 12; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 12, y: a.y + ((b.y - a.y) * i) / 12 }] })
        await page.waitForTimeout(30)
      }
      await expect(gmChip).toHaveText('Wren · 30 ft · 6 squares')
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect(gmRuler).toHaveCount(0)
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
      await cdp.detach()
    }
    const row = layer.getByRole('group', { name: 'Ruler' })
    const share = row.getByRole('switch', { name: 'Everyone sees it' })
    await expect(share).toHaveAttribute('aria-checked', 'true')
    await drag(page, PHONE_MAP, [455, 105], [455, 525], true)
    await expect(gmRuler).toHaveCount(1)
    await expect(gmRuler).toHaveAttribute('stroke', WREN_RING)
    await expect(gmChip).toHaveText('Wren · 30 ft · 6 squares')
    await expect(layer.locator('.ruler-chip')).toHaveText('Wren · 30 ft · 6 squares')
    // Only its points went: the words are worked out where it is drawn.
    // (the finger's ruler was let go above, which goes out as “off”)
    for (const x of rulers().filter((x) => !x.payload.off)) expect(Object.keys(x.payload).sort()).toEqual(['mapId', 'points', 'uid'])
    expect((rulers().at(-1)!.payload.points as Point[]).length).toBe(2)
    if (process.env.SHOTS_DIR) {
      // (with a marker line of theirs on it too)
      await page.mouse.up()
      await tools.getByRole('button', { name: 'Draw' }).click()
      await layer.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: /Marker/ }).click()
      await layer.getByRole('group', { name: 'Drawing' }).getByRole('button', { name: 'Arrow' }).click()
      await drag(page, PHONE_MAP, [595, 175], [385, 315])
      await tools.getByRole('button', { name: 'Ruler' }).click()
      await drag(page, PHONE_MAP, [455, 105], [455, 525], true)
      await expect(gmChip).toHaveText('Wren · 30 ft · 6 squares')
      await expect(host.locator('.map-body .leaflet-table-drawings-pane path.table-line')).toHaveCount(2)
      await host.screenshot({ path: `${process.env.SHOTS_DIR}/table-marks-gm-map.png` })
    }
    // Let go: gone on the GM's map at once.
    await page.mouse.up()
    await expect.poll(() => rulers().at(-1)?.payload).toEqual({ off: true, uid: 'u-sam' })
    await expect(gmRuler).toHaveCount(0)
    await expect(gmChip).toHaveCount(0)

    // "Everyone sees it" off: their own ruler still shows on the phone, nothing goes out, the GM sees none.
    await share.click()
    await expect(share).toHaveAttribute('aria-checked', 'false')
    expect(await page.evaluate(() => localStorage.getItem('atlas.rulerShared'))).toBe('0')
    const sent = rulers().length
    await drag(page, PHONE_MAP, [455, 105], [455, 525], true)
    await expect(layer.locator('.ruler-chip')).toHaveText('Wren · 30 ft · 6 squares')
    await page.mouse.up()
    // (a ping after it: once that has reached the GM's app, any ruler said before it would have too)
    await tools.getByRole('button', { name: 'Ping' }).click()
    const at = await spot(page, PHONE_MAP, [175, 595])
    await page.mouse.click(at.x, at.y)
    await expect(host.locator('.map-body .map-ping')).not.toHaveCount(0)
    expect(rulers().length).toBe(sent)
    await expect(gmRuler).toHaveCount(0)
    await tools.getByRole('button', { name: 'Ruler' }).click()
    await share.click()

    // The GM's ruler on the map being shown reaches the phone, in gold, "GM · 30 ft", until it is cleared.
    await (await mapTool(host, 'Ruler')).click()
    const measure = host.locator('.measure-bar')
    await expect(measure.getByRole('switch', { name: 'Everyone sees it' })).toHaveAttribute('aria-checked', 'true')
    for (const at of [[525, 175], [525, 595]] as Point[]) {
      const s = await spot(host, GM_MAP, at)
      await host.mouse.click(s.x, s.y)
    }
    await expect(measure.locator('.measure-total')).toHaveText('30 ft · 6 squares')
    const phoneRuler = layer.locator('.leaflet-table-drawings-pane path.table-ruler')
    await expect(phoneRuler).toHaveCount(1)
    await expect(phoneRuler).toHaveAttribute('stroke', GOLD)
    await expect(layer.locator('.ruler-chip')).toHaveText('GM · 30 ft · 6 squares')
    // (the GM's own map draws its ruler once, as before)
    await expect(gmRuler).toHaveCount(0)
    expect(t.gm.sent.filter((x) => x.event === 'ruler').every((x) => x.topic === `realtime:table:${wid}`)).toBe(true)
    await measure.getByRole('button', { name: 'Clear' }).click()
    await expect(phoneRuler).toHaveCount(0)

    // Catching up with the mock-up: the party list's short notes, and "hidden" under a token players can't see.
    await (await mapTool(host, 'Tokens')).click()
    const panel = host.locator('.tokens-panel')
    const note = (name: string) => panel.locator('.token-row').filter({ hasText: name }).locator('.token-row-note')
    await expect(note('Wren')).toHaveText('moved by Sam')
    await expect(note('Bram')).toHaveText('Large')
    await panel.locator('.token-row').filter({ hasText: 'Bram' }).getByRole('button').first().click()
    const card = panel.locator('.token-card')
    await card.getByRole('checkbox', { name: 'Let Ash move this' }).click()
    await expect(note('Bram')).toHaveText('lent to Ash')
    await expect(host.locator('.map-body .map-token.hidden')).toHaveCount(0)
    await card.getByRole('checkbox', { name: 'Hidden from players' }).click()
    await expect(note('Bram')).toHaveText('Hidden')
    await expect(host.locator('.map-body .map-token.hidden .map-token-health')).toHaveText('hidden')
  } finally {
    await t?.done()
  }
})
