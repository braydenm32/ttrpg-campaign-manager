import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, open, test } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'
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
 *
 * In the app, with two browsers (the GM's, with a pretend cloud, and a joined player's copy on a phone-sized
 * screen) and pretend live rooms passing what each says to the other: the phone's tools along the bottom;
 * a marker arrow drawn on the phone shows on the GM's map and on the phone again after Back; Undo and
 * "Wipe mine"; the GM's own drawing and "Wipe drawings"; "Can draw" off hides players' lines everywhere
 * and turns the phone's Draw off, and on again brings them back; a pointer's line fades; an app that
 * opens late gets the marker lines; stopping the showing clears them. And the ruler: a player's shows on
 * the GM's map with how far and goes when they let go, and not at all with "Everyone sees it" off; the
 * GM's own ruler reaches the phone the same way.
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

// ---------- in the app: a joined player's phone and the GM's map ----------

const CLOUD = 'feedc0de-3333-4333-8333-333333333333'
const TAIL = '@mfeedc0de'
const COPY = 'member-tablemarks'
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
  await host.waitForURL(/\/maps\/[^/]+$/)
  const map = (await readAll<Row & { name: string }>(host, 'maps')).find((m) => m.name === 'Test marks')!
  await patchRecord(host, 'maps', map.id, { visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true } })
  await putRows(host, 'pins', [
    { id: 'tm-t-wren', worldId: wid, mapId: map.id, label: 'Wren', kind: 'point', position: [595, 105], color: WREN_RING, visibility: 'players', note: '', token: { side: 'pc' }, entityId: 'tm-wren' },
    { id: 'tm-t-bram', worldId: wid, mapId: map.id, label: 'Bram', kind: 'point', position: [630, 630], color: '#81c784', visibility: 'players', note: '', token: { side: 'pc', size: 'large' }, entityId: 'tm-bram' },
  ])
  await open(host, `${w}/maps/${map.id}`)
  await host.locator('.map-tools').getByRole('button', { name: 'Show players' }).click()
  await expect(host.locator('.map-live-chip')).toBeVisible()
  const maps = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}` && Array.isArray(x.payload.pins))
  await expect.poll(() => maps().length, { timeout: 20_000 }).toBeGreaterThan(0)

  // The player's phone.
  await offline(page)
  const rt = await fakeRealtime(page)
  await page.goto('/')
  const remove = await makeCopy(page, world.world as Row, map.id)
  await open(page, `/w/${COPY}`)
  await expect(page.locator('.live-map-layer')).toBeVisible()
  await expect.poll(() => [...rt.joined]).toContain(`realtime:members:${CLOUD}`)
  // From now on what each says reaches the other, as the server would pass it on (the picture is the one the phone has).
  let toPhone = Math.max(0, gm.sent.indexOf(maps().at(-1)!))
  let toGm = 0
  const relay = setInterval(() => {
    for (; toPhone < gm.sent.length; toPhone++) {
      const x = gm.sent[toPhone]
      if (x.topic !== `realtime:table:${wid}`) continue
      if (x.event === 'map' && Array.isArray(x.payload.pins)) rt.say(`table:${CLOUD}`, 'map', { asset: 'tm-picture', v: 1, pins: x.payload.pins, rules: x.payload.rules })
      if (['draw', 'draw-wipe', 'ruler', 'drawings'].includes(x.event)) rt.say(`table:${CLOUD}`, x.event, x.payload)
    }
    for (; toGm < rt.sent.length; toGm++) {
      const x = rt.sent[toGm]
      if (x.topic === `realtime:members:${CLOUD}` && ['draw', 'draw-wipe', 'ruler', 'hello'].includes(x.event)) gm.say(`members:${wid}`, x.event, x.payload)
    }
  }, 50)
  // The phone has the pins (Wren is Sam's to move), so his colour is Wren's ring.
  await expect(page.locator('.live-map-layer .map-token.mine')).toHaveCount(1)
  const done = async () => {
    clearInterval(relay)
    await remove()
    await context.close()
  }
  return { host, gm, rt, wid, w, mapId: map.id, done }
}

test('a player draws on the shown map from their phone: the GM’s map and theirs show it, Undo, Wipe mine, the GM’s own lines, Can draw, a pointer that fades, a late app, and stopping the showing', async ({ browser, page, world }) => {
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

    // A marker arrow, starting on Wren's own token: it draws (the token stays where it is).
    await row.getByRole('button', { name: /Marker/ }).click()
    await row.getByRole('button', { name: 'Arrow' }).click()
    await drag(page, PHONE_MAP, [595, 105], [385, 385])
    await expect(lines(page, '.live-map-layer')).toHaveCount(2)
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
    await host.locator('.map-tools').getByRole('button', { name: 'Draw', exact: true }).click()
    const bar = host.locator('.draw-bar')
    await bar.getByRole('button', { name: 'Marker' }).click()
    await drag(host, GM_MAP, [525, 175], [525, 455])
    await expect(lines(host, '.map-body')).toHaveCount(1)
    expect(await colours(host, '.map-body')).toEqual([GOLD])
    await expect(lines(page, '.live-map-layer')).toHaveCount(1)
    expect(await colours(page, '.live-map-layer')).toEqual([GOLD])
    expect(gm.sent.filter((x) => x.event === 'draw').every((x) => x.topic === `realtime:table:${wid}` && !('uid' in x.payload))).toBe(true)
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

    // "Can draw" off: players' lines are hidden everywhere (the GM's still show), and the phone's Draw says so and draws nothing.
    await drag(page, PHONE_MAP, [455, 105], [455, 385])
    await drag(host, GM_MAP, [525, 175], [525, 455])
    await expect(lines(host, '.map-body')).toHaveCount(2)
    await expect(lines(page, '.live-map-layer')).toHaveCount(2)
    const canDraw = bar.getByRole('switch', { name: 'Can draw' })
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
    await page.waitForTimeout(500)
    expect(draws().length).toBe(before)
    // (the same switch sits with the players' switches in the Tokens bar)
    await host.locator('.map-tools').getByRole('button', { name: 'Tokens' }).click()
    await expect(host.locator('.tokens-bar').getByRole('switch', { name: 'Can draw' })).toHaveAttribute('aria-checked', 'false')
    await host.locator('.tokens-bar').getByRole('switch', { name: 'Can draw' }).click()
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
    await host.locator('.map-tools').getByRole('button', { name: 'Show players' }).click()
    await expect(host.locator('.map-live-chip')).toBeVisible()
    await showNow(page, SHOW('test-show-2', t.mapId))
    await expect(layer).toBeVisible()
    await expect(layer.locator('.map-token.mine')).toHaveCount(1)
    await page.waitForTimeout(500)
    await expect(lines(page, '.live-map-layer')).toHaveCount(0)
    await expect(lines(host, '.map-body')).toHaveCount(0)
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
    const row = layer.getByRole('group', { name: 'Ruler' })
    const share = row.getByRole('switch', { name: 'Everyone sees it' })
    await expect(share).toHaveAttribute('aria-checked', 'true')
    await drag(page, PHONE_MAP, [455, 105], [455, 525], true)
    await expect(gmRuler).toHaveCount(1)
    await expect(gmRuler).toHaveAttribute('stroke', WREN_RING)
    await expect(gmChip).toHaveText('Wren · 30 ft')
    await expect(layer.locator('.ruler-chip')).toHaveText('Wren · 30 ft')
    // Only its points went: the words are worked out where it is drawn.
    for (const x of rulers()) expect(Object.keys(x.payload).sort()).toEqual(['mapId', 'points', 'uid'])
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
      await expect(gmChip).toHaveText('Wren · 30 ft')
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
    await expect(layer.locator('.ruler-chip')).toHaveText('Wren · 30 ft')
    await page.waitForTimeout(600)
    expect(rulers().length).toBe(sent)
    await expect(gmRuler).toHaveCount(0)
    await page.mouse.up()
    await share.click()

    // The GM's ruler on the map being shown reaches the phone, in gold, "GM · 30 ft", until it is cleared.
    await host.locator('.map-tools').getByRole('button', { name: 'Ruler' }).click()
    const measure = host.locator('.measure-bar')
    await expect(measure.getByRole('switch', { name: 'Everyone sees it' })).toHaveAttribute('aria-checked', 'true')
    for (const at of [[525, 175], [525, 595]] as Point[]) {
      const s = await spot(host, GM_MAP, at)
      await host.mouse.click(s.x, s.y)
    }
    await expect(measure.locator('.measure-total')).toHaveText('30 ft')
    const phoneRuler = layer.locator('.leaflet-table-drawings-pane path.table-ruler')
    await expect(phoneRuler).toHaveCount(1)
    await expect(phoneRuler).toHaveAttribute('stroke', GOLD)
    await expect(layer.locator('.ruler-chip')).toHaveText('GM · 30 ft')
    // (the GM's own map draws its ruler once, as before)
    await expect(gmRuler).toHaveCount(0)
    expect(t.gm.sent.filter((x) => x.event === 'ruler').every((x) => x.topic === `realtime:table:${wid}`)).toBe(true)
    await measure.getByRole('button', { name: 'Clear' }).click()
    await expect(phoneRuler).toHaveCount(0)

    // Catching up with the mock-up: the party list's short notes, and "hidden" under a token players can't see.
    await host.getByRole('complementary', { name: 'Post a link for the group' }).getByRole('button', { name: 'Close' }).click()
    await host.locator('.map-tools').getByRole('button', { name: 'Tokens' }).click()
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
