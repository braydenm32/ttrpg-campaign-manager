import type { Browser, BrowserContext, Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { readdirSync, readFileSync } from 'node:fs'
import { expect, test, mapTool } from './fixtures'
import { allText } from './lib/checks'
import { fakeCloud, GM, putRows, type CloudState } from './lib/cloud'
import { drawn } from './lib/frames'
import { realtimeHub } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { readDatabase, type World } from './lib/world'
import { PORT } from './lib/server'
import { cardCorner, lockCorner, nearestEdge } from '../src/masterDock'
import { afterTry, hasPin, makePin, MOST_WRONG, nextWait, pinLength, pinMatches, pinShape, WAIT_FOR, waitFor, waitLeft, waitWords, type Tries } from '../src/masterPin'
import { GM_COLOUR, lookOf, markBy, marksOn, personOf, TABLE_COLOUR, TABLE_NAME, wipe } from '../src/tableMarks'
import { judgeMove, STOP_WORDS, WHY_WORDS, type MoveCase } from '../src/tokenMoves'
import { claimTime, DEAD_GRACE, HOST_QUIET, hostLooksGone, onClaimHeard, outranks, RELEASE_WAIT, releaseWait, takesOverAfterRelease, type Claim } from '../src/liveHost'
import type { MapFog, Pin } from '../src/db'

/**
 * The master screen (src/masterScreen.tsx): a touchscreen or TV in the middle of the table, the GM's own
 * app in a locked-down page at /master/<world>, showing the live map as players see it.
 *
 * Without a browser: the PIN as it is kept (a salt and a hash, never the digits; five wrong in a row and
 * the pad waits 30 seconds, then longer), the referee for a drag at the table (no "whose is it", the turn rule only
 * for the token whose turn it is), the table's own marks ("Table", in stone grey, its own Undo and
 * Wipe mine, hidden while Players can draw is off), and where the dock, the card and the GM button go.
 *
 * In the app, the GM's own browser (a pretend cloud and live rooms) with a battle map shown to players,
 * the master screen opened in a second tab: only what players get is on it (no hidden token, GM-only pin,
 * GM-only name, hit point numbers or "hidden"/"out of sight", locked or open); a drag there is judged as
 * a player's try (a wall, the fog, Hold still, the turn rule, with the same words), any token players
 * see can be dragged, Undo walks it back, and a phone hears the move; by touch too (one finger pans, a
 * second finger on another token changes nothing). The GM corner: no PIN, a wrong one, five wrong and
 * the wait, the right one; open, a drag goes through a wall (not after Lock); Uncover a room or a circle,
 * Cover again, Reveal tokens here and Reveal pins here (near things only, each its own kind, each with Undo; in Party's view a foe no character
 * sees stays out of sight), Hold still, Next turn, Leave. Its marks go out as the table's; a player's
 * move, line and ruler show on it. The dock goes to every edge and is remembered; nothing overlaps or
 * is cut off at four screen sizes. A player's device at its address gets one line; a worldbuilding world
 * offers no button. Shots go to SHOTS_DIR when it is set.
 */

test.skip(({ device }) => device !== 'laptop', 'a screen of its own: the laptop project covers it')

type Point = [number, number]
const SHOTS = process.env.SHOTS_DIR

// ---------- without a browser ----------

test('the PIN is kept as a salt and a hash, never the digits; five wrong in a row and the pad waits 30 seconds, then 1, 2 and 5 minutes for each five more, until the right PIN', async () => {
  expect(pinShape('1234')).toBe(true)
  expect(pinShape('12345678')).toBe(true)
  expect(pinShape('123')).toBe(false)
  expect(pinShape('123456789')).toBe(false)
  expect(pinShape('12a4')).toBe(false)
  await expect(makePin('12')).rejects.toThrow()
  const kept = await makePin('924613')
  expect(Object.keys(kept).sort()).toEqual(['hash', 'length', 'salt'])
  expect(JSON.stringify(kept)).not.toContain('924613')
  expect(kept.hash).toMatch(/^[0-9a-f]{64}$/)
  expect(pinLength(kept)).toBe(6)
  expect(hasPin(kept)).toBe(true)
  expect(hasPin(undefined)).toBe(false)
  // A new salt each time: the same digits never keep the same code.
  const again = await makePin('924613')
  expect(again.salt).not.toBe(kept.salt)
  expect(again.hash).not.toBe(kept.hash)
  expect(await pinMatches(kept, '924613')).toBe(true)
  expect(await pinMatches(again, '924613')).toBe(true)
  expect(await pinMatches(kept, '924614')).toBe(false)
  expect(await pinMatches(kept, '')).toBe(false)
  expect(await pinMatches(undefined, '924613')).toBe(false)
  // An odd length kept counts for nothing (the pad then asks for Open).
  expect(pinLength({ ...kept, length: 12 })).toBeUndefined()
  expect(pinLength({ salt: kept.salt, hash: kept.hash })).toBeUndefined()
  // Wrong tries in a row: the fifth makes the pad wait 30 seconds, a right one starts again.
  let t: Tries = { wrong: 0 }
  for (let i = 1; i < MOST_WRONG; i++) {
    t = afterTry(t, false, 1000)
    expect(t).toEqual({ wrong: i })
  }
  expect(nextWait(t)).toBe(30_000)
  t = afterTry(t, false, 1000)
  expect(t).toEqual({ wrong: 0, waits: 1, until: 1000 + WAIT_FOR })
  expect(waitLeft(t, 1000)).toBe(30_000)
  expect(waitLeft(t, 1000 + WAIT_FOR)).toBe(0)
  expect(afterTry({ wrong: 3 }, true)).toEqual({ wrong: 0 })
  // Each five more wrong waits longer: 1 minute, 2, then 5, and 5 from then on; a right PIN clears it all.
  const waited: number[] = [WAIT_FOR]
  for (let round = 2; round <= 6; round++) {
    const from = 10_000 * round
    for (let i = 1; i < MOST_WRONG; i++) {
      t = afterTry(t, false, from)
      expect(t).toEqual({ wrong: i, waits: round - 1 })
    }
    t = afterTry(t, false, from)
    expect(t.wrong).toBe(0)
    expect(t.waits).toBe(round)
    waited.push(t.until! - from)
  }
  expect(waited).toEqual([30_000, 60_000, 120_000, 300_000, 300_000, 300_000])
  expect([waitFor(0), waitFor(1), waitFor(2), waitFor(3), waitFor(4), waitFor(99)]).toEqual([30_000, 30_000, 60_000, 120_000, 300_000, 300_000])
  expect([waitWords(30_000), waitWords(60_000), waitWords(120_000), waitWords(300_000)]).toEqual(['30 seconds', '1 minute', '2 minutes', '5 minutes'])
  expect(afterTry({ wrong: 2, waits: 4 }, true)).toEqual({ wrong: 0 })
})

test('which device keeps the map live: a later claim outranks (a tie goes to the larger device id), a claim is never before one heard, a release is taken over after up to 2 s unless a claim is heard, and a quiet 20 s makes a try a sign the device keeping it is gone', () => {
  expect(outranks({ at: 2, device: 'a' }, { at: 1, device: 'b' })).toBe(true)
  expect(outranks({ at: 1, device: 'b' }, { at: 2, device: 'a' })).toBe(false)
  expect(outranks({ at: 5, device: 'b' }, { at: 5, device: 'a' })).toBe(true)
  expect(outranks({ at: 5, device: 'a' }, { at: 5, device: 'b' })).toBe(false)
  expect(outranks({ at: 1, device: 'a' }, undefined)).toBe(true)
  // A device whose clock is behind still claims after what it heard.
  expect(claimTime(1000, 5000)).toBe(5001)
  expect(claimTime(9000, 5000)).toBe(9000)
  // Hearing: nothing while not keeping the map; down for a claim that outranks this one; else say this one again.
  expect(onClaimHeard(false, undefined, { at: 1, device: 'x' })).toBe('none')
  expect(onClaimHeard(true, { at: 10, device: 'a' }, { at: 20, device: 'b' })).toBe('down')
  expect(onClaimHeard(true, { at: 30, device: 'a' }, { at: 20, device: 'b' })).toBe('again')
  for (const r of [0, 0.5, 0.9999, 1, -1, 7]) expect(releaseWait(r)).toBeGreaterThanOrEqual(0), expect(releaseWait(r)).toBeLessThan(RELEASE_WAIT)
  expect(takesOverAfterRelease({ here: false, releaseHeard: 100, claimHeard: 50 })).toBe(true)
  expect(takesOverAfterRelease({ here: false, releaseHeard: 100, claimHeard: 150 })).toBe(false)
  expect(takesOverAfterRelease({ here: true, releaseHeard: 100, claimHeard: 0 })).toBe(false)
  expect(hostLooksGone(0, HOST_QUIET)).toBe(false)
  expect(hostLooksGone(0, HOST_QUIET + 1)).toBe(true)
  expect(DEAD_GRACE).toBeGreaterThan(0)
})

/**
 * GM devices passing claims and a release in the GM's room, each message arriving 20 to 300 ms after it
 * is said, each device's clock off by up to 5 s, each waiting releaseWait after the release: the rules of
 * src/liveHost.ts as LiveMapHost follows them. Returns who keeps the map in the end and how many words were said.
 */
function afterRelease(devices: string[], rand: () => number, skews: number[]) {
  type Dev = { id: string; skew: number; here: boolean; mine?: Claim; heard: number; claimHeard: number; releaseHeard: number }
  const devs: Dev[] = devices.map((id, i) => ({ id, skew: skews[i], here: false, heard: 0, claimHeard: -1, releaseHeard: -1 }))
  type Ev = { t: number; run: () => void }
  const queue: Ev[] = []
  let words = 0
  const at = (t: number, run: () => void) => queue.push({ t, run })
  let now = 0
  const say = (from: Dev, c: Claim) => {
    words++
    for (const d of devs) if (d !== from) at(now + 20 + rand() * 280, () => hear(d, c))
  }
  const hear = (d: Dev, c: Claim) => {
    d.heard = Math.max(d.heard, c.at)
    d.claimHeard = now
    const what = onClaimHeard(d.here, d.mine, c)
    if (what === 'down') d.here = false
    else if (what === 'again' && d.mine) say(d, d.mine)
  }
  // The device that kept the map lets it go at 0: every other device hears it 20 to 300 ms later.
  for (const d of devs)
    at(20 + rand() * 280, () => {
      d.releaseHeard = now
      at(now + releaseWait(rand()), () => {
        if (!takesOverAfterRelease({ here: d.here, releaseHeard: d.releaseHeard, claimHeard: d.claimHeard })) return
        d.mine = { at: claimTime(1_000_000 + now + d.skew, d.heard), device: d.id }
        d.here = true
        say(d, d.mine)
      })
    })
  for (let n = 0; queue.length && n < 10_000; n++) {
    queue.sort((a, b) => a.t - b.t)
    const e = queue.shift()!
    now = e.t
    e.run()
  }
  return { hosts: devs.filter((d) => d.here).map((d) => d.id), words }
}

test('two (or three) GM devices hearing the same release end with exactly one keeping the map live, whatever their clocks, with no storm of words', () => {
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  for (let i = 0; i < 500; i++) {
    const n = i % 3 === 0 ? 3 : 2
    const ids = ['dev-a', 'dev-b', 'dev-c'].slice(0, n)
    const skews = ids.map(() => (rand() - 0.5) * 10_000)
    const { hosts, words } = afterRelease(ids, rand, skews)
    expect(hosts, `trial ${i}`).toHaveLength(1)
    // Each device claims at most once, and says its claim again at most once for each other device's.
    expect(words, `trial ${i}`).toBeLessThanOrEqual(n * n)
  }
  // Two devices with the same clock that both wait the same time: the larger id keeps it.
  const same = afterRelease(['dev-a', 'dev-b'], () => 0.5, [0, 0])
  expect(same.hosts).toEqual(['dev-b'])
})

const MAP = { id: 'm', visibility: 'players' as const, width: 700, height: 700, grid: { size: 70, x: 0, y: 0, lines: true }, fog: undefined as MapFog | undefined }
const token = (id: string, side: 'pc' | 'ally' | 'foe', position: Point, more: Partial<Pin> = {}) => ({ id, mapId: 'm', kind: 'point', position, visibility: 'players', token: { side }, ...more }) as Pin
const WREN = token('t-wren', 'pc', [595, 105], { entityId: 'wren' })
const FOE = token('t-foe', 'foe', [105, 595])
const atTable = (more: Partial<MoveCase> = {}): MoveCase => ({
  map: MAP,
  pin: WREN,
  forPlayers: new Set(['t-wren', 't-foe']),
  players: new Map(),
  members: new Set(),
  rules: undefined,
  move: { uid: '', to: [385, 105] },
  table: true,
  ...more,
})
const verdict = (c: MoveCase) => {
  const v = judgeMove(c)
  return v.ok ? v.at : v.why
}

test('at the table a drag is judged as a player’s try is, with no “whose is it”: walls, the fog, Hold still, and only the token whose turn it is', () => {
  // Anyone at the table may move any token players get, a foe too; nobody is a member or plays anyone here.
  expect(verdict(atTable())).toEqual([385, 105])
  expect(verdict(atTable({ pin: FOE, move: { uid: '', to: [175, 595] } }))).toEqual([175, 595])
  // A player's try with the same case is "not yours": the table flag is what lets it through.
  expect(verdict(atTable({ table: undefined, move: { uid: 'u-sam', to: [385, 105] } }))).toBe('not-yours')
  // Never a token players don't get, nor one shown to some only (the table shows everyone).
  expect(verdict(atTable({ forPlayers: new Set(['t-foe']) }))).toBe('gone')
  expect(verdict(atTable({ pin: { ...WREN, visibility: 'gm' } }))).toBe('gone')
  expect(verdict(atTable({ shownTo: ['u-ash'] }))).toEqual([385, 105])
  // Hold still.
  expect(verdict(atTable({ rules: { hold: true } }))).toBe('hold')
  // In a fight: only the token whose turn it is (by its combatant), unless the GM turned the rule off.
  const fight = (activeId: string) => ({
    activeId,
    combatants: [
      { id: 'c-foe', name: 'Bandit', init: 18, side: 'foe' as const, conditions: [] },
      { id: 'c-wren', name: 'Wren', init: 15, side: 'pc' as const, conditions: [], entityId: 'wren' },
    ],
  })
  expect(verdict(atTable({ fight: fight('c-foe') }))).toBe('turn')
  expect(verdict(atTable({ fight: fight('c-wren') }))).toEqual([385, 105])
  expect(verdict(atTable({ fight: fight('c-foe'), pin: { ...FOE, token: { side: 'foe', fighter: 'c-foe' } }, move: { uid: '', to: [175, 595] } }))).toEqual([175, 595])
  expect(verdict(atTable({ fight: fight('c-wren'), pin: FOE, move: { uid: '', to: [175, 595] } }))).toBe('turn')
  expect(verdict(atTable({ fight: fight('c-foe'), rules: { anyTurn: true } }))).toEqual([385, 105])
  // Walls and the fog as for a player: it stops before a wall, at the edge of the covered map.
  const wall: MoveCase['walls'] = [[0, 280, 700, 280]]
  expect(judgeMove(atTable({ walls: wall }))).toEqual({ ok: true, at: [455, 105], stopped: 'wall' })
  const fog = { on: true, shapes: [{ id: 'f', mode: 'reveal', points: [[0, 0], [0, 500], [700, 500], [700, 0]] }] } as unknown as MapFog
  expect(judgeMove(atTable({ map: { ...MAP, fog }, move: { uid: '', to: [595, 595] } }))).toEqual({ ok: true, at: [595, 455], stopped: 'fog' })
  // ... and with the same words a player's phone shows.
  expect(STOP_WORDS.wall).toBe('Stopped at a wall.')
  expect(WHY_WORDS.turn).toBe('It isn’t your turn.')
})

test('the table’s marks are its own: “Table” in stone grey, its own Undo and Wipe mine, and hidden while Players can draw is off', () => {
  const table = markBy({ gm: true, uid: GM.id, table: true })
  const gm = markBy({ gm: true, uid: GM.id })
  const sam = markBy({ uid: 'u-sam' })
  expect(personOf(table)).toBe(`table:${GM.id}`)
  expect(personOf(gm)).toBe(`gm:${GM.id}`)
  expect(personOf(table)).not.toBe(personOf(gm))
  // The same everywhere, worked out by the device that draws it.
  expect(lookOf(table, [])).toEqual({ colour: TABLE_COLOUR, name: TABLE_NAME })
  expect(TABLE_NAME).toBe('Table')
  // Wipe mine at the table takes only the table's lines; the GM's "Wipe drawings" takes everyone's.
  const line = (id: string, by: object) => ({ id, mapId: 'm', pen: 'marker', way: 'free', points: [[1, 1]], time: 1, ...by })
  const lines = [line('a', table), line('b', gm), line('c', sam)] as unknown as Parameters<typeof wipe>[0]
  const ids = (l: readonly { id: string }[]) => l.map((x) => x.id)
  expect(ids(wipe(lines, { mine: true, mapId: 'm' }, table))).toEqual(['b', 'c'])
  expect(ids(wipe(lines, { all: true, mapId: 'm' }, table))).toEqual(['a', 'b', 'c'])
  expect(ids(wipe(lines, { all: true, mapId: 'm' }, gm))).toEqual([])
  // (an unsynced world's master screen has no user id: it still takes back its own)
  const local = markBy({ gm: true, table: true })
  expect(ids(wipe([line('d', local), line('e', gm)] as unknown as Parameters<typeof wipe>[0], { mine: true, mapId: 'm' }, local))).toEqual(['e'])
  // Players can draw off hides the table's like a player's; the GM's own never hide.
  const on = (by: object, noDraw: boolean) => marksOn([{ ...by, mapId: 'm' }], 'm', noDraw).length === 1
  expect(on(table, true)).toBe(false)
  expect(on(sam, true)).toBe(false)
  expect(on(gm, true)).toBe(true)
  expect(on(table, false)).toBe(true)
})

test('the dock goes to the nearest edge, and the card and the GM button keep out of its way', () => {
  expect(nearestEdge(800, 1070, 1600, 1080)).toBe('bottom')
  expect(nearestEdge(800, 5, 1600, 1080)).toBe('top')
  expect(nearestEdge(5, 500, 1600, 1080)).toBe('left')
  expect(nearestEdge(1595, 500, 1600, 1080)).toBe('right')
  expect(lockCorner('bottom')).toBe('bottom-right')
  expect(lockCorner('right')).toBe('bottom-left')
  expect(cardCorner('bottom')).toBe('top-left')
  expect(cardCorner('top')).toBe('bottom-left')
  expect(cardCorner('left')).toBe('top-right')
})

// ---------- in the app ----------

/** A plain picture w × h with squares of 70, made in the page, as a PNG. */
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

/** Tells every tab of the app that these rows changed (as Dexie in another tab tells it). */
async function told(p: Page, table: string, ids: string[]) {
  await p.evaluate(
    ({ table, ids }) => {
      const bc = new BroadcastChannel('x-storagemutated-1')
      for (const id of ids) bc.postMessage({ [`idb://ttrpg-campaign-manager/${table}/`]: { from: id, to: id, d: 1, l: null, r: null } })
      bc.close()
    },
    { table, ids },
  )
}

/** One record changed (a shallow merge), then told to the app. */
async function change(p: Page, table: string, id: string, changes: Record<string, unknown>) {
  await patchRecord(p, table, id, changes)
  await told(p, table, [id])
}

/** A battle map drawn with one wall straight across it, at picture y 280 (map y 420). */
const WALLED = {
  background: 'stone',
  grid: 'square',
  gridSize: 70,
  scene: 'battle',
  style: 'classic',
  outside: 'ground',
  groundBase: 'stone',
  ground: [],
  shapes: [{ id: 'test-wall', kind: 'line', style: 'wall', points: [[0, 280], [700, 280]], smooth: false }],
}

/** Two rooms dug out of rock: A (picture x 70–350, y 70–280) and B (x 70–350, y 420–630), with no way between them. */
const ROOMS = {
  background: 'stone',
  grid: 'square',
  gridSize: 70,
  scene: 'battle',
  style: 'classic',
  outside: 'rock',
  groundBase: 'stone',
  ground: [],
  shapes: [],
  rooms: [
    { id: 'test-room-a', mode: 'dig', shape: 'rect', points: [[70, 70], [350, 280]] },
    { id: 'test-room-b', mode: 'dig', shape: 'rect', points: [[70, 420], [350, 630]] },
  ],
}

/** The left part of the map uncovered (x up to 500). */
const LEFT = (more: object = {}) => ({ on: true, shapes: [{ id: 'test-left', mode: 'reveal', points: [[0, 0], [0, 500], [700, 500], [700, 0]] }], ...more })

const FIGHT = (wren: string, activeId: string) => ({
  round: 1,
  activeId,
  combatants: [
    { id: 'c-wren', name: 'Wren', init: 15, side: 'pc', conditions: [], entityId: wren, hp: 21, maxHp: 27 },
    // (a page players can't see: the turn order calls it "Enemy 1")
    { id: 'c-bandit', name: 'Bandit Captain Vex', init: 12, side: 'foe', conditions: [], hp: 34, maxHp: 68, entityId: 'test-vex' },
  ],
})

type Hub = ReturnType<typeof realtimeHub>
type Socket = Awaited<ReturnType<Hub['join']>>

interface Made {
  context: BrowserContext
  page: Page
  /** The pretend realtime server every page of the test shares (src: tests/lib/realtime.ts), as the real one is shared. */
  hub: Hub
  gm: Socket
  wid: string
  w: string
  mapId: string
  state: CloudState
  /** The pins in the last list the GM's app (either tab) sent to players. */
  heard: (rt?: Socket) => { id: string; label: string; position?: Point }[] | undefined
}

/**
 * The GM's own browser: a new world (pretend cloud and live rooms) where Sam has joined and plays Wren,
 * a 700 × 700 battle map drawn as `drawing` with these pins on it, shown to players from the map's page.
 */
async function gmShowing(browser: Browser, o: { name: string; drawing: object; fog?: object; pages?: Row[]; pins: Row[]; session?: (wid: string) => Row; viewport?: { width: number; height: number }; touch?: boolean; campaign?: boolean; init?: () => void }): Promise<Made> {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: o.viewport ?? { width: 1366, height: 860 }, ...(o.touch ? { hasTouch: true } : {}) })
  if (o.init) await context.addInitScript(o.init)
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  await fakeCloud(context, state)
  const page = await context.newPage()
  const hub = realtimeHub()
  const gm = await hub.join(page, 'gm window')
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill(o.name)
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  const w = new URL(page.url()).pathname.match(/^\/w\/[^/]+/)![0]
  const worldRow = (await readAll<Row>(page, 'worlds'))[0]
  const wid = worldRow.id
  state.worldId = wid
  const now = Date.now()
  const pages = [{ id: 'test-wren', type: 'pc', name: 'Wren' }, ...(o.pages ?? [])]
  await putRows(page, 'entities', pages.map((x) => ({ worldId: wid, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now, ...x })))
  if (o.campaign !== false) await putRows(page, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
  await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
  state.world_members.push({ world_id: wid, user_id: 'u-sam', display_name: 'Sam', role: 'player', created_at: '2026-12-01T10:00:00Z' })
  state.character_claims.push({ world_id: wid, entity_id: 'test-wren', user_id: 'u-sam', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' })
  if (o.session) await putRows(page, 'sessions', [o.session(wid)])
  await page.goto(`${w}/maps`)
  await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${o.name}.png`, mimeType: 'image/png', buffer: Buffer.from(await picture(page, 700, 700), 'base64') })
  await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
  await page.waitForURL(/\/maps\/[^/]+$/)
  const map = (await readAll<Row & { name: string }>(page, 'maps')).find((m) => m.name === o.name)!
  await patchRecord(page, 'maps', map.id, { visibility: 'players', drawing: o.drawing, ...(o.fog ? { fog: o.fog } : {}) })
  await putRows(page, 'pins', o.pins.map((x) => ({ worldId: wid, mapId: map.id, kind: 'point', color: '#4fc3f7', visibility: 'players', note: '', ...x })))
  await page.goto(`${w}/maps/${map.id}`)
  await (await mapTool(page, 'Show this map (live)')).click()
  await expect(page.locator('.map-live-chip')).toBeVisible()
  const heard = (rt = gm) => rt.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}` && Array.isArray(x.payload.pins)).at(-1)?.payload.pins as { id: string; label: string; position?: Point }[] | undefined
  await expect.poll(() => heard()?.length, { timeout: 20_000 }).toBeGreaterThan(0)
  return { context, page, hub, gm, wid, w, mapId: map.id, state, heard }
}

/** The master screen, opened in a tab of the GM's own browser (as Table screen opens it with “Usable with a touchscreen” ticked), on the same realtime server. */
async function openMaster(m: Made) {
  const master = await m.context.newPage()
  const rt = await m.hub.join(master, 'master window')
  await master.goto(m.w.replace(/^\/w\//, '/master/'))
  await expect(master.locator('.master-map .leaflet-image-layer')).toBeVisible({ timeout: 20_000 })
  await expect(master).toHaveTitle(/^Table screen · usable with a touchscreen · /)
  return { master, rt }
}

/** Where a spot on the master screen's map ([y up from the bottom, x], map units) is on the screen. */
async function onMaster(p: Page, [y, x]: Point) {
  await drawn(p)
  const box = (await p.locator('.master-map .leaflet-image-layer').first().boundingBox())!
  return { x: box.x + (x / 700) * box.width, y: box.y + ((700 - y) / 700) * box.height }
}

/** A mouse drag on the master screen from one spot to another, through `via` (map units). */
async function dragOn(p: Page, from: Point, to: Point, via: Point[] = [], up = true) {
  const a = await onMaster(p, from)
  await p.mouse.move(a.x, a.y)
  await p.mouse.down()
  for (const v of [...via, to]) {
    const b = await onMaster(p, v)
    await p.mouse.move(b.x, b.y, { steps: 6 })
  }
  if (up) await p.mouse.up()
}

const at = async (p: Page, id: string) => (await getRecord(p, 'pins', id))?.position as Point | undefined
const note = (p: Page) => p.locator('.master-note')
const dock = (p: Page, name: string) => p.locator('.master-dock').getByRole('button', { name, exact: true })

/** Things that must never be on the master screen's page, nor in anything it sends. */
const SECRETS = ['Secret Lich', 'Trapdoor Secret', 'Isolde', 'Darkthorn', 'Bandit Captain', 'Vex', 'Far Hidden', 'out of sight', '34 of 68', '/68', '21 of 27']

async function nothingSecret(p: Page, sent: { payload: Record<string, unknown> }[]) {
  const text = await allText(p)
  for (const s of SECRETS) expect(text.toLowerCase(), `“${s}” on the master screen`).not.toContain(s.toLowerCase())
  // (the GM's own map writes "hidden" under a token players can't see; the corner's own tips may say the word)
  const onMap = await p.locator('.master-map .leaflet-container').evaluate((e) => e.textContent ?? '')
  expect(onMap.toLowerCase()).not.toContain('hidden')
  // (numbers alone: no 34 or 68 anywhere in a word of the page)
  expect(text).not.toMatch(/\b(34|68)\b/)
  const out = JSON.stringify(sent.map((x) => x.payload))
  for (const s of ['Secret Lich', 'Trapdoor Secret', 'Isolde', 'Darkthorn', 'Bandit Captain', 'Far Hidden']) expect(out, `“${s}” sent by the master screen`).not.toContain(s)
}

test('locked, the master screen shows only what players get, and a drag there is judged as a player’s try: a wall, the fog, the turn rule, Hold still; Undo walks it back and a phone hears every move', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, {
      name: 'Test table',
      drawing: WALLED,
      fog: LEFT(),
      pages: [
        { id: 'test-isolde', type: 'pc', name: 'Isolde Darkthorn', visibility: 'gm' },
        { id: 'test-vex', type: 'npc', name: 'Bandit Captain Vex', visibility: 'gm' },
      ],
      pins: [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-foe', label: 'Enemy 1', position: [525, 315], token: { side: 'foe', fighter: 'c-bandit' }, color: '#e57373' },
        // A hidden foe, a GM-only pin, and a token for a page players can't see (its pin says what players see: "Ally 1").
        { id: 'test-t-lich', label: 'Secret Lich', position: [595, 245], token: { side: 'foe' }, visibility: 'gm', color: '#e57373' },
        { id: 'test-trapdoor', label: 'Trapdoor Secret', position: [525, 245], visibility: 'gm' },
        { id: 'test-t-isolde', label: 'Ally 1', position: [525, 385], token: { side: 'pc' }, entityId: 'test-isolde', color: '#81c784' },
      ],
      // A fight in a session that has started (the one the table screen follows), on Wren's turn.
      session: (wid) => ({ id: 'test-fight', worldId: wid, campaignId: 'test-campaign', number: 1, title: 'Test fight', date: '', notes: '', recap: '', visibility: 'gm', entityIds: [], recordings: [], startedAt: Date.now(), lectern: { sceneText: '', presentIds: [], rolls: [], timers: [], combat: FIGHT('test-wren', 'c-wren') } }),
    })
    const { page, wid, w, mapId, heard, gm } = made
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), masterPin: await makePin('1357') } })
    const { master, rt } = await openMaster(made)
    // The map as players get it: Wren, Enemy 1 (with how hurt it looks) and Ally 1; the card says whose turn.
    await expect(master.locator('.map-token')).toHaveCount(3)
    expect((await master.locator('.map-token-name').allTextContents()).sort()).toEqual(['Ally 1', 'Enemy 1', 'Wren'])
    await expect(master.locator('.map-token').filter({ hasText: 'Enemy 1' })).toContainText('Bloodied')
    await expect(master.locator('.master-card')).toContainText('Test table')
    await expect(master.locator('.master-card')).toContainText('Wren’s turn · then Enemy 1')
    await expect(dock(master, 'Move')).toHaveAttribute('aria-pressed', 'true')
    await expect(dock(master, 'Undo')).toBeDisabled()
    await nothingSecret(master, rt.sent)

    // Not its turn: Enemy 1 springs back, with the words a player's phone shows.
    await dragOn(master, [525, 315], [455, 315])
    await expect(note(master)).toHaveText(WHY_WORDS.turn)
    expect(await at(page, 'test-t-foe')).toEqual([525, 315])
    // Wren across the wall: she stops just before it, and says so.
    await dragOn(master, [595, 105], [385, 105])
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([455, 105])
    await expect(note(master)).toHaveText(STOP_WORDS.wall)
    // Into the covered map: she stops at its edge.
    await dragOn(master, [455, 105], [455, 595])
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([455, 455])
    await expect(note(master)).toHaveText(STOP_WORDS.fog)
    // A phone hears where she is now (the map's live list of pins).
    await expect.poll(() => (heard(rt) ?? heard(gm))?.find((x) => x.id === 'test-t-wren')?.position).toEqual([455, 455])
    // Undo walks her back the way she came, the last move first, then the one before.
    await expect(dock(master, 'Undo')).toBeEnabled()
    await dock(master, 'Undo').click()
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([455, 105])
    await dock(master, 'Undo').click()
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([595, 105])
    await expect(dock(master, 'Undo')).toBeDisabled()

    // The foe's turn: now any token players see moves only on its own turn, a foe's too.
    const session = (await getRecord(page, 'sessions', 'test-fight'))!
    await change(page, 'sessions', 'test-fight', { lectern: { ...(session.lectern as object), combat: FIGHT('test-wren', 'c-bandit') } })
    await expect(master.locator('.master-card')).toContainText('Enemy 1’s turn · then Wren')
    await dragOn(master, [595, 105], [525, 105])
    await expect(note(master)).toHaveText(WHY_WORDS.turn)
    await dragOn(master, [525, 315], [455, 315])
    await expect.poll(() => at(page, 'test-t-foe')).toEqual([455, 315])
    // Hold still (the GM's switch): nothing moves, with the phone's words.
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), tokenRules: { hold: true } } })
    await master.waitForTimeout(300)
    await dragOn(master, [455, 315], [385, 315])
    await expect(note(master)).toHaveText(WHY_WORDS.hold)
    expect(await at(page, 'test-t-foe')).toEqual([455, 315])

    // The GM hides a token from the laptop, with the Hidden box on its card on the GM's own map, and the
    // master screen drops it at once; unticked, it is back (answer 25: nothing new on the laptop).
    await (await mapTool(page, 'Tokens')).click()
    await page.locator('.token-row').filter({ hasText: 'Isolde' }).getByRole('button').first().click()
    const hidden = page.locator('.token-card').getByRole('checkbox', { name: 'Hidden from players' })
    await hidden.click()
    await expect(hidden).toBeChecked()
    await expect(master.locator('.map-token')).toHaveCount(2)
    await hidden.click()
    await expect(hidden).not.toBeChecked()
    await expect(master.locator('.map-token')).toHaveCount(3)
    await nothingSecret(master, rt.sent)

    // The GM corner open: still nothing hidden on the page, and nothing in what it sends.
    await master.locator('.gm-corner-button').click()
    await typePin(master, '1357')
    await expect(master.locator('.gm-corner-panel')).toBeVisible()
    await nothingSecret(master, rt.sent)
    await master.locator('.gm-corner-panel').getByRole('button', { name: 'Lock' }).click()
    await expect(master.locator('.master-screen')).not.toHaveClass(/corner-open/)

    // A GM-only pin revealed from its editor on the laptop shows on the master screen at once, and goes
    // again when it is made GM only.
    await page.goto(`${w}/maps/${mapId}?pin=test-trapdoor`)
    await page.locator('.map-panel').getByRole('button', { name: 'Edit pin' }).click()
    const vis = page.locator('.pin-editor .vis-control')
    await expect(vis).toContainText('GM only')
    const beforeReveal = rt.sent.length
    await vis.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Reveal to players' }).click()
    await expect(vis).toContainText('Players know')
    await expect.poll(async () => (await allText(master)).includes('Trapdoor Secret')).toBe(true)
    await vis.click()
    await expect(vis).toContainText('GM only')
    await expect.poll(async () => (await allText(master)).includes('Trapdoor Secret')).toBe(false)
    // (while it was revealed players were sent it, as they should be; the newest list leaves it out again)
    await nothingSecret(master, rt.sent.slice(0, beforeReveal))
    await expect.poll(() => JSON.stringify([heard(rt) ?? [], heard(gm) ?? []])).not.toContain('Trapdoor Secret')
  } finally {
    await made?.context.close()
  }
})

/** The map's picture on the master screen once it has stopped moving (a pan glides on a little). */
async function still(p: Page) {
  const box = () => p.locator('.master-map .leaflet-image-layer').first().boundingBox()
  let last = await box()
  await expect
    .poll(async () => {
      await p.waitForTimeout(200)
      const now = await box()
      const same = !!now && !!last && Math.abs(now.x - last.x) < 0.5 && Math.abs(now.y - last.y) < 0.5 && Math.abs(now.width - last.width) < 0.5
      last = now
      return same
    }, { intervals: [0] })
    .toBe(true)
  return last!
}

/** Touches by Chrome's own input (a real touchscreen's events: touch and pointer), each finger at a spot on the screen. */
async function fingers(p: Page) {
  const cdp = await p.context().newCDPSession(p)
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
}

test('by touch: a finger drags a token, one finger on the map pans it, a second finger on another token changes nothing, and Ping goes out as the table’s', async ({ browser }) => {
  test.setTimeout(180_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, {
      name: 'Test touch',
      drawing: WALLED,
      viewport: { width: 1024, height: 768 },
      touch: true,
      pins: [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-foe', label: 'Enemy 1', position: [525, 315], token: { side: 'foe' }, color: '#e57373' },
      ],
    })
    const { page, wid } = made
    const { master, rt } = await openMaster(made)
    await expect(master.locator('.map-token')).toHaveCount(2)
    const touch = await fingers(master)
    const slide = async (id: number, from: { x: number; y: number }, to: { x: number; y: number }, others: { x: number; y: number; id: number }[] = []) => {
      for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8, id }, ...others])
    }
    // A finger drags Wren two squares along.
    const a = await onMaster(master, [595, 105])
    const b = await onMaster(master, [595, 245])
    await touch('touchStart', [{ ...a, id: 1 }])
    await slide(1, a, b)
    await touch('touchEnd', [])
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([595, 245])

    // One finger on the open map pans it (nothing moves on it).
    const before = (await master.locator('.master-map .leaflet-image-layer').boundingBox())!
    const c = await onMaster(master, [245, 455])
    await touch('touchStart', [{ ...c, id: 2 }])
    await slide(2, c, { x: c.x - 120, y: c.y - 60 })
    await touch('touchEnd', [])
    await expect.poll(async () => Math.round((await master.locator('.master-map .leaflet-image-layer').boundingBox())!.x - before.x)).toBeLessThan(-60)
    // (the map glides on a little after the finger lifts: wait until it is still)
    const panned = await still(master)
    expect(Math.round(panned.width)).toBe(Math.round(before.width))
    expect(await at(page, 'test-t-wren')).toEqual([595, 245])

    // Ping, by touch: it goes out in the GM's room as the table's.
    await dock(master, 'Ping').tap()
    await expect(dock(master, 'Ping')).toHaveAttribute('aria-pressed', 'true')
    const p = await onMaster(master, [245, 245])
    await master.touchscreen.tap(p.x, p.y)
    await expect.poll(() => rt.sent.find((x) => x.event === 'ping')).toMatchObject({ topic: `realtime:table:${wid}`, payload: { who: 'Table', table: true, gm: true } })
    // (back to Move for the rest)
    await dock(master, 'Move').tap()
    await expect(dock(master, 'Move')).toHaveAttribute('aria-pressed', 'true')

    // A finger holds Wren; a second finger lands on Enemy 1 and lifts again; the first carries on: only Wren moves, and the map doesn't zoom.
    const w1 = await onMaster(master, [595, 245])
    const w2 = await onMaster(master, [525, 245])
    const w3 = await onMaster(master, [455, 245])
    const foe = await onMaster(master, [525, 315])
    await touch('touchStart', [{ ...w1, id: 3 }])
    await slide(3, w1, w2)
    await touch('touchStart', [{ ...w2, id: 3 }, { ...foe, id: 4 }])
    await touch('touchMove', [{ ...w2, id: 3 }, { x: foe.x + 40, y: foe.y + 30, id: 4 }])
    await touch('touchMove', [{ ...w2, id: 3 }, { x: foe.x, y: foe.y, id: 4 }])
    // (the second finger lifts: Chrome's input takes the fingers to lift)
    await touch('touchEnd', [{ ...foe, id: 4 }])
    await slide(3, w2, w3)
    await touch('touchEnd', [])
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([455, 245])
    expect(await at(page, 'test-t-foe')).toEqual([525, 315])
    expect(Math.round((await master.locator('.master-map .leaflet-image-layer').boundingBox())!.width)).toBe(Math.round(before.width))

  } finally {
    await made?.context.close()
  }
})

const pad = (p: Page) => p.getByRole('dialog', { name: 'GM corner: your PIN' })
async function typePin(p: Page, digits: string) {
  for (const d of digits) await pad(p).getByRole('button', { name: d, exact: true }).click()
}
const toast = (p: Page) => p.locator('.master-toast')
const row = (p: Page, name: string) => p.locator('.gm-corner-panel').getByRole('button', { name: new RegExp(`^${name}`) })
const shapes = async (p: Page, mapId: string) => ((await getRecord(p, 'maps', mapId))!.fog as { shapes: { id: string; mode: string }[] }).shapes
const pinRow = (p: Page, id: string) => getRecord(p, 'pins', id) as Promise<Row & { visibility: string; position: Point }>

/** Room A's floor, in map units ([y, x]): picture x 70–350, y 70–280. */
const ROOM_A: Point[] = [
  [420, 70],
  [420, 350],
  [630, 350],
  [630, 70],
]
const FIGHT_SESSION = (wid: string) => ({ id: 'test-fight', worldId: wid, campaignId: 'test-campaign', number: 1, title: 'Test fight', date: '', notes: '', recap: '', visibility: 'gm', entityIds: [], recordings: [], startedAt: Date.now(), lectern: { sceneText: '', presentIds: [], rolls: [], timers: [], combat: FIGHT('test-wren', 'c-wren') } })
const VEX = { id: 'test-vex', type: 'npc', name: 'Bandit Captain Vex', visibility: 'gm' }

test('the GM corner: no PIN, then the PIN set in World settings (kept scrambled, never the digits, in the world, a backup or the cloud); a wrong one, five wrong and the wait, the right one', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, {
      name: 'Test pin',
      drawing: ROOMS,
      fog: { on: true, shapes: [{ id: 'test-room-a', mode: 'reveal', points: ROOM_A }] },
      pages: [VEX],
      pins: [{ id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' }],
      session: FIGHT_SESSION,
    })
    const { page, wid, w, context } = made
    // Everything the app sends the cloud, to look for the digits in.
    const bodies: string[] = []
    context.on('request', (r) => {
      if (r.method() !== 'GET' && /supabase\.co/.test(r.url())) bodies.push(r.postData() ?? '')
    })
    const { master } = await openMaster(made)
    const gmButton = master.locator('.gm-corner-button')
    await expect(gmButton).toHaveText('GM')
    // No PIN: a note says where to set one, and no pad.
    await gmButton.click()
    await expect(master.locator('.gm-corner-nopin')).toHaveText('Set a PIN to open the GM corner: World settings › Features › Table screen with touch')
    await expect(pad(master)).toHaveCount(0)

    // World settings › Features › Table screen with touch: typed twice (they must agree), 4 to 8 digits.
    await page.goto(`${w}/settings?tab=features`)
    const box = page.locator('#settings-master-pin')
    await expect(box).toContainText('No PIN')
    // Digits drawn as dots, in boxes that aren't password boxes and ask for no autocomplete, so the
    // browser doesn't offer to keep the PIN as a saved password.
    for (const label of ['PIN', 'Again']) {
      const input = box.getByLabel(label, { exact: true })
      expect(await input.getAttribute('type')).toBe('text')
      expect(await input.getAttribute('autocomplete')).toBe('off')
      expect(await input.evaluate((e) => getComputedStyle(e).getPropertyValue('-webkit-text-security'))).toBe('disc')
    }
    await box.getByLabel('PIN', { exact: true }).fill('924613')
    await box.getByLabel('Again').fill('924610')
    await expect(box.getByRole('alert')).toHaveText('The two PINs aren’t the same.')
    await expect(box.getByRole('button', { name: 'Set the PIN' })).toBeDisabled()
    await box.getByLabel('Again').fill('924613')
    await expect(box.getByRole('button', { name: 'Set the PIN' })).toBeEnabled()
    if (SHOTS) {
      await box.evaluate((e) => e.scrollIntoView({ block: 'start' }))
      await box.screenshot({ path: `${SHOTS}/master-pin-setting.png` })
    }
    await box.getByRole('button', { name: 'Set the PIN' }).click()
    await expect(box).toContainText('A PIN is set.')
    await expect(box).toContainText('PIN set')
    // Kept as a salt and a hash (and how many digits, for the pad's dots), never the digits.
    const world = (await getRecord(page, 'worlds', wid))!
    const kept = (world.gmScreen as { masterPin: { salt: string; hash: string; length: number } }).masterPin
    expect(Object.keys(kept).sort()).toEqual(['hash', 'length', 'salt'])
    expect(kept.length).toBe(6)
    expect(JSON.stringify(world)).not.toContain('924613')
    // A backup holds the scrambled code only.
    await page.goto(`${w}/settings?tab=data`)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download backup/ }).click()])
    const files = unzipSync(new Uint8Array(readFileSync((await download.path())!)))
    const text = Object.entries(files)
      .filter(([n]) => n.endsWith('.json'))
      .map(([, f]) => strFromU8(f))
      .join('\n')
    expect(text).toContain(kept.hash)
    expect(text).not.toContain('924613')
    // The cloud gets the world as it is kept (players never get gmScreen: player_view leaves it out).
    await expect.poll(() => bodies.some((b) => b.includes(kept.hash)), { timeout: 20_000 }).toBe(true)
    expect(bodies.join('\n')).not.toContain('924613')
    // A player's device: the server's player_view (its newest form) takes gmScreen off the world, and a
    // player's copy made as it sends one (tests/lib/playerCopy.ts) holds nothing of the PIN.
    const migrations = readdirSync('supabase/migrations')
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .filter((f) => /create or replace function public\.player_view\(/.test(readFileSync(`supabase/migrations/${f}`, 'utf8')))
    expect(readFileSync(`supabase/migrations/${migrations.at(-1)}`, 'utf8')).toMatch(/'world', \(select \(data[^)]*- 'gmScreen'/)
    await page.goto('/')
    const copy = await makePlayerCopy(page, { dump: await readDatabase(page) } as unknown as World, 'member')
    try {
      const theirs = JSON.stringify(await getRecord(page, 'worlds', copy.id))
      expect(theirs).toContain('memberOf')
      for (const s of ['masterPin', kept.hash, kept.salt, '924613']) expect(theirs).not.toContain(s)
    } finally {
      await copy.remove()
    }

    // At the table: the pad, six dots for six digits.
    await gmButton.click()
    await expect(pad(master)).toBeVisible()
    // (the note from before is gone now there is a PIN)
    await expect(master.locator('.gm-corner-nopin')).toHaveCount(0)
    await expect(pad(master)).toContainText('Your PIN, so only you can reach this at the table.')
    await expect(pad(master).locator('.master-pin-dots span')).toHaveCount(6)
    await typePin(master, '92')
    await expect(pad(master).locator('.master-pin-dots span.on')).toHaveCount(2)
    if (SHOTS) await master.screenshot({ path: `${SHOTS}/master-gm-corner-pin.png` })
    await pad(master).getByRole('button', { name: 'Delete' }).click()
    await pad(master).getByRole('button', { name: 'Delete' }).click()
    // Wrong, four times: each counts, the last ones say how many are left.
    for (let i = 1; i < 5; i++) {
      await typePin(master, '111111')
      await expect(pad(master).locator('.master-pin-note')).toHaveText(5 - i <= 2 ? `That isn’t the PIN. ${5 - i} more wrong and the pad waits 30 seconds.` : 'That isn’t the PIN.')
    }
    // The fifth: the pad waits 30 seconds, kept on this device (not in the world).
    await typePin(master, '111111')
    await expect(pad(master).locator('.master-pin-note')).toHaveText(/^Five wrong tries in a row\. The pad waits 30 seconds: (30|29) left\.$/)
    await expect(pad(master).getByRole('button', { name: '9', exact: true })).toBeDisabled()
    const tries = await master.evaluate((wid) => localStorage.getItem(`atlas.masterPinTries.${wid}`), wid)
    expect(JSON.parse(tries!).until).toBeGreaterThan(Date.now() + 25_000)
    expect(JSON.stringify((await getRecord(page, 'worlds', wid))!.gmScreen)).not.toContain('Tries')
    // Closed and opened again, it still waits.
    await pad(master).getByRole('button', { name: 'Cancel' }).click()
    await gmButton.click()
    await expect(pad(master).getByRole('button', { name: '9', exact: true })).toBeDisabled()
    await pad(master).getByRole('button', { name: 'Cancel' }).click()
    // (the test doesn't wait the whole 30 seconds: the wait is cut to a second on this device)
    const cut = (waits: number) => master.evaluate(([wid, waits]) => localStorage.setItem(`atlas.masterPinTries.${wid}`, JSON.stringify({ wrong: 0, waits, until: Date.now() + 1000 })), [wid, waits] as const)
    expect(JSON.parse(tries!).waits).toBe(1)
    await cut(1)
    await gmButton.click()
    await expect(pad(master).getByRole('button', { name: '9', exact: true })).toBeEnabled({ timeout: 5_000 })
    // Five more wrong: the pad waits longer, a minute, and says so before and after.
    for (let i = 1; i < 5; i++) {
      await typePin(master, '111111')
      await expect(pad(master).locator('.master-pin-note')).toHaveText(5 - i <= 2 ? `That isn’t the PIN. ${5 - i} more wrong and the pad waits 1 minute.` : 'That isn’t the PIN.')
    }
    await typePin(master, '111111')
    await expect(pad(master).locator('.master-pin-note')).toHaveText(/^Five more wrong tries\. The pad waits 1 minute: (1:00|59) left\.$/)
    await expect(pad(master).getByRole('button', { name: '9', exact: true })).toBeDisabled()
    const longer = JSON.parse((await master.evaluate((wid) => localStorage.getItem(`atlas.masterPinTries.${wid}`), wid))!)
    expect(longer.waits).toBe(2)
    expect(longer.until).toBeGreaterThan(Date.now() + 50_000)
    await pad(master).getByRole('button', { name: 'Cancel' }).click()
    await cut(2)
    await gmButton.click()
    await expect(pad(master).getByRole('button', { name: '9', exact: true })).toBeEnabled({ timeout: 5_000 })
    // The right PIN: the panel, open until Lock, with a gold ring round the screen.
    await typePin(master, '924613')
    await expect(pad(master)).toHaveCount(0)
    const panel = master.locator('.gm-corner-panel')
    await expect(panel).toBeVisible()
    await expect(master.locator('.master-screen')).toHaveClass(/corner-open/)
    expect(await master.evaluate((wid) => localStorage.getItem(`atlas.masterPinTries.${wid}`), wid)).toBeNull()
    await panel.getByRole('button', { name: 'Lock' }).click()
    await expect(panel).toHaveCount(0)
    await expect(master.locator('.master-screen')).not.toHaveClass(/corner-open/)
    // Locked again: the pad asks once more.
    await gmButton.click()
    await expect(pad(master)).toBeVisible()
  } finally {
    await made?.context.close()
  }
})

test('the GM corner open: a drag goes through walls (not after Lock); Uncover a room or a circle, Cover again and Reveal tokens here, each with Undo; Hold still, Next turn and Leave', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, {
      name: 'Test corner',
      drawing: ROOMS,
      fog: { on: true, shapes: [{ id: 'test-room-a', mode: 'reveal', points: ROOM_A }] },
      pages: [VEX],
      pins: [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        // Hidden near the middle of room A: a foe's token and a GM-only pin; one further off.
        { id: 'test-t-lich', label: 'Secret Lich', position: [525, 245], token: { side: 'foe' }, visibility: 'gm', color: '#e57373' },
        { id: 'test-trapdoor', label: 'Trapdoor Secret', position: [495, 265], visibility: 'gm' },
        { id: 'test-t-far', label: 'Far Hidden', position: [455, 105], token: { side: 'foe' }, visibility: 'gm', color: '#e57373' },
      ],
      session: FIGHT_SESSION,
    })
    const { page, wid, mapId } = made
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), masterPin: await makePin('2468') } })
    const { master, rt } = await openMaster(made)
    await expect(master.locator('.map-token')).toHaveCount(1)
    await master.locator('.gm-corner-button').click()
    await expect(pad(master).locator('.master-pin-dots span')).toHaveCount(4)
    await typePin(master, '2468')
    const panel = master.locator('.gm-corner-panel')
    await expect(panel).toBeVisible()
    // Open, still nothing hidden on the page.
    await nothingSecret(master, rt.sent)
    await expect(row(master, 'Next turn')).toContainText('Now Wren, then Enemy 1')
    if (SHOTS) await master.screenshot({ path: `${SHOTS}/master-gm-corner-open.png` })

    // Uncover: a tap on room B's floor uncovers the room (the fog's own shapes), with Undo.
    const before = (await shapes(page, mapId)).length
    await row(master, 'Uncover').click()
    await expect(master.locator('.gm-corner-tool')).toContainText('Tap a room, or drag a circle')
    let p = await onMaster(master, [175, 175])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toContainText('The room is uncovered.')
    await expect.poll(async () => (await shapes(page, mapId)).length).toBeGreaterThan(before)
    expect((await shapes(page, mapId)).slice(before).every((s) => s.mode === 'reveal')).toBe(true)
    await toast(master).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await shapes(page, mapId)).length).toBe(before)
    // A tap in the rock between the rooms finds no room.
    p = await onMaster(master, [350, 525])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toContainText(/Drag a circle instead|No room there/)
    expect((await shapes(page, mapId)).length).toBe(before)
    // A circle dragged out: one round shape, with Undo.
    await dragOn(master, [350, 525], [350, 600])
    await expect(toast(master)).toContainText('The circle is uncovered.')
    await expect.poll(async () => (await shapes(page, mapId)).length).toBe(before + 1)
    await toast(master).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await shapes(page, mapId)).length).toBe(before)
    // Room B uncovered for good, then Cover again on it, and its Undo.
    p = await onMaster(master, [175, 175])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toContainText('The room is uncovered.')
    const opened = (await shapes(page, mapId)).length
    await master.locator('.gm-corner-tool').getByRole('button', { name: 'Done' }).click()
    await row(master, 'Cover again').click()
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toContainText('The room is covered again.')
    await expect.poll(async () => (await shapes(page, mapId)).slice(opened).map((s) => s.mode)).toContainEqual('hide')
    await toast(master).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await shapes(page, mapId)).length).toBe(opened)
    await master.locator('.gm-corner-tool').getByRole('button', { name: 'Done' }).click()

    // Open, a drag goes anywhere, as the GM's own does: Wren from room A to room B, through the rock.
    await master.locator('.gm-corner-button').click()
    await expect(panel).toHaveCount(0)
    await dragOn(master, [595, 105], [175, 105])
    await expect.poll(async () => (await pinRow(page, 'test-t-wren')).position).toEqual([175, 105])
    await expect(note(master)).toHaveCount(0)

    // Reveal tokens here: a tap by the lich brings out the lich alone (never the trapdoor pin beside it, nor
    // the far one), named as players now get it; its Undo stays past the usual 8 seconds, until the next tap.
    await master.locator('.gm-corner-button').click()
    await row(master, 'Reveal tokens here').click()
    p = await onMaster(master, [525, 245])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toHaveText(/^Secret Lich appeared\.\s*Undo$/)
    expect((await pinRow(page, 'test-t-lich')).visibility).toBe('players')
    expect((await pinRow(page, 'test-trapdoor')).visibility).toBe('gm')
    expect((await pinRow(page, 'test-t-far')).visibility).toBe('gm')
    await expect(master.locator('.map-token')).toHaveCount(2)
    await master.waitForTimeout(9000)
    await expect(toast(master).getByRole('button', { name: 'Undo' })).toBeVisible()
    await toast(master).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await pinRow(page, 'test-t-lich')).visibility).toBe('gm')
    await expect(master.locator('.map-token')).toHaveCount(1)
    // (taken back from the note: the dock's Undo is back to Wren's move)
    await expect(dock(master, 'Undo')).toHaveAttribute('title', 'Take back the last move made at this screen')
    // Nothing hidden by an empty spot.
    p = await onMaster(master, [595, 315])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toHaveText('Nothing hidden here.')
    await master.locator('.gm-corner-tool').getByRole('button', { name: 'Done' }).click()

    // Reveal pins here: the same tap brings out the trapdoor alone; the next tap on the map lets the note go,
    // and the dock's Undo still takes it back while the corner is open.
    await row(master, 'Reveal pins here').click()
    p = await onMaster(master, [525, 245])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toHaveText(/^Trapdoor Secret appeared\.\s*Undo$/)
    expect((await pinRow(page, 'test-trapdoor')).visibility).toBe('players')
    expect((await pinRow(page, 'test-t-lich')).visibility).toBe('gm')
    await master.locator('.gm-corner-tool').getByRole('button', { name: 'Done' }).click()
    // (the panel folded away, so the tap is on the map)
    await master.locator('.gm-corner-button').click()
    p = await onMaster(master, [595, 315])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toHaveCount(0)
    await expect(dock(master, 'Undo')).toHaveAttribute('title', 'Take back the last reveal')
    await dock(master, 'Undo').click()
    await expect.poll(async () => (await pinRow(page, 'test-trapdoor')).visibility).toBe('gm')
    await expect(dock(master, 'Undo')).toHaveAttribute('title', 'Take back the last move made at this screen')
    expect((await pinRow(page, 'test-t-wren')).position).toEqual([175, 105])
    // An empty spot says the same for pins.
    await master.locator('.gm-corner-button').click()
    await row(master, 'Reveal pins here').click()
    p = await onMaster(master, [595, 315])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toHaveText('Nothing hidden here.')
    await expect(toast(master).getByRole('button')).toHaveCount(0)
    await master.locator('.gm-corner-tool').getByRole('button', { name: 'Done' }).click()

    // Hold still: the GM's own switch, with a note.
    const hold = master.locator('.gm-corner-panel').getByRole('switch', { name: /^Hold still/ })
    await expect(hold).toHaveAttribute('aria-checked', 'false')
    await hold.click()
    await expect(hold).toHaveAttribute('aria-checked', 'true')
    await expect(toast(master)).toContainText('Hold still is on')
    await expect.poll(async () => ((await getRecord(page, 'worlds', wid))!.gmScreen as { tokenRules?: object }).tokenRules).toEqual({ hold: true })
    await hold.click()
    await expect(hold).toHaveAttribute('aria-checked', 'false')
    await expect.poll(async () => ((await getRecord(page, 'worlds', wid))!.gmScreen as { tokenRules?: { hold?: boolean } }).tokenRules?.hold).toBeFalsy()

    // Next turn: the fight moves on, in the session itself, and the card follows.
    await row(master, 'Next turn').click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', 'test-fight'))!.lectern as { combat: { activeId: string } }).combat.activeId).toBe('c-bandit')
    await expect(master.locator('.master-card')).toContainText('Enemy 1’s turn · then Wren')
    await expect(row(master, 'Next turn')).toContainText('Now Enemy 1, then Wren')
    await row(master, 'Next turn').click()
    await expect(master.locator('.master-card')).toContainText('Wren’s turn · then Enemy 1')

    // Lock: a drag is a player's try again. Wren, in room B, stops at its edge (the rock beyond is still
    // covered, and a step into covered map always says so first, wall or no wall).
    await panel.getByRole('button', { name: 'Lock' }).click()
    await dragOn(master, [175, 105], [455, 105])
    await expect.poll(async () => (await pinRow(page, 'test-t-wren')).position).toEqual([245, 105])
    await expect(note(master)).toHaveText(STOP_WORDS.fog)

    // Leave the table screen: back to the Desk.
    await master.locator('.gm-corner-button').click()
    await typePin(master, '2468')
    await row(master, 'Leave the table screen').click()
    await master.waitForURL(/\/w\/[^/]+$/)
  } finally {
    await made?.context.close()
  }
})

test('at the table: no browser menu on a long press or right click, no pinch of the page; a note the app raises (a foe’s condition running out under its real name) never shows, not even after Leave; Next turn stays when whose turn it is can’t be named; a refused Undo leaves the list, and Undo keeps the last 10 moves', async ({ browser }) => {
  test.setTimeout(300_000)
  let made: Made | undefined
  try {
    // A fight on the foe's turn, the foe with a condition about to run out.
    const fight = FIGHT('test-wren', 'c-bandit')
    fight.combatants = fight.combatants.map((c) => (c.id === 'c-bandit' ? { ...c, conditions: ['Poisoned 1'] as never[] } : c))
    made = await gmShowing(browser, {
      name: 'Test minors',
      drawing: ROOMS,
      fog: { on: true, shapes: [{ id: 'test-room-a', mode: 'reveal', points: ROOM_A }] },
      pages: [VEX],
      pins: [{ id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' }],
      session: (wid) => ({ ...FIGHT_SESSION(wid), lectern: { sceneText: '', presentIds: [], rolls: [], timers: [], combat: fight } }),
    })
    const { page, wid } = made
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), masterPin: await makePin('8642') } })
    const { master, rt } = await openMaster(made)

    // The browser's own menu is turned away everywhere on the page, and nothing there takes a pinch or
    // picks words; only the map pans and zooms (by itself), and a panel that scrolls scrolls up and down.
    const menu = (sel: string) =>
      master.locator(sel).first().evaluate((e) => {
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
        e.dispatchEvent(ev)
        return ev.defaultPrevented
      })
    for (const sel of ['.master-dock', '.master-card', '.gm-corner-button', '.master-map .leaflet-container', '.master-map .map-token']) expect(await menu(sel), sel).toBe(true)
    const style = (sel: string) => master.locator(sel).first().evaluate((e) => ({ touch: getComputedStyle(e).touchAction, select: getComputedStyle(e).userSelect }))
    for (const sel of ['.master-screen', '.master-dock', '.master-dock-button', '.master-card', '.gm-corner-button']) expect(await style(sel), sel).toEqual({ touch: 'none', select: 'none' })

    // Next turn from the corner: the foe's Poisoned runs out, and the app's own note about it (with the
    // name only the GM knows) is never on this page...
    await master.locator('.gm-corner-button').click()
    await typePin(master, '8642')
    const panel = master.locator('.gm-corner-panel')
    await expect(panel).toBeVisible()
    expect(await style('.gm-corner-panel')).toEqual({ touch: 'pan-y', select: 'none' })
    expect(await style('.gm-corner-row')).toEqual({ touch: 'pan-y', select: 'none' })
    await expect(row(master, 'Next turn')).toContainText('Now Enemy 1, then Wren')
    await row(master, 'Next turn').click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', 'test-fight'))!.lectern as { combat: { activeId: string } }).combat.activeId).toBe('c-wren')
    await expect(master.locator('.master-card')).toContainText('Wren’s turn · then Enemy 1')
    await master.waitForTimeout(600)
    for (const t of ['run out', 'Poisoned', 'Vex']) expect((await allText(master)).toLowerCase(), t).not.toContain(t.toLowerCase())
    await nothingSecret(master, rt.sent)
    await panel.getByRole('button', { name: 'Lock' }).click()

    // Locked, on Wren's turn. Two moves, then Hold still: Undo is turned down, and leaves the list (it
    // doesn't stand in the way of the move before it), with the words a phone shows.
    await dragOn(master, [595, 105], [525, 105])
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([525, 105])
    await dragOn(master, [525, 105], [525, 175])
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([525, 175])
    const rules = async (tokenRules: object) => change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), tokenRules } })
    await rules({ hold: true })
    await master.waitForTimeout(300)
    await dock(master, 'Undo').click()
    await expect(note(master)).toHaveText(WHY_WORDS.hold)
    expect(await at(page, 'test-t-wren')).toEqual([525, 175])
    await expect(dock(master, 'Undo')).toBeEnabled()
    await rules({})
    await master.waitForTimeout(300)
    // (the move before it is what Undo takes back now: Wren goes back where she started)
    await dock(master, 'Undo').click()
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([595, 105])
    await expect(dock(master, 'Undo')).toBeDisabled()

    // Eleven moves, to and fro: Undo takes back the last 10, and no more.
    const spots: Point[] = [
      [595, 105],
      [525, 105],
    ]
    for (let i = 1; i <= 11; i++) {
      await dragOn(master, spots[(i + 1) % 2], spots[i % 2])
      await expect.poll(() => at(page, 'test-t-wren')).toEqual(spots[i % 2])
    }
    for (let i = 10; i >= 1; i--) {
      await expect(dock(master, 'Undo')).toBeEnabled()
      await dock(master, 'Undo').click()
      await expect.poll(() => at(page, 'test-t-wren')).toEqual(spots[i % 2])
    }
    await expect(dock(master, 'Undo')).toBeDisabled()
    expect(await at(page, 'test-t-wren')).toEqual([525, 105])

    // The one whose turn it is marked defeated: the turn order can't name the turn, and Next turn is still
    // offered, plainly; it moves the fight on to the next one standing.
    const down = FIGHT('test-wren', 'c-bandit')
    down.combatants[1] = { ...down.combatants[1], defeated: true } as (typeof down.combatants)[number]
    const session = (await getRecord(page, 'sessions', 'test-fight'))!
    await change(page, 'sessions', 'test-fight', { lectern: { ...(session.lectern as object), combat: down } })
    await expect(master.locator('.master-card-turn')).toHaveCount(0)
    await master.locator('.gm-corner-button').click()
    await typePin(master, '8642')
    await expect(row(master, 'Next turn')).toHaveText('Next turn')
    await row(master, 'Next turn').click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', 'test-fight'))!.lectern as { combat: { activeId: string } }).combat.activeId).toBe('c-wren')
    await expect(master.locator('.master-card')).toContainText('Wren’s turn')
    await expect(row(master, 'Next turn')).toContainText('Now Wren')

    // ... nor does it wait for the Desk: Leave, and no note from the table follows the GM there.
    await row(master, 'Leave the table screen').click()
    await master.waitForURL(/\/w\/[^/]+$/)
    // (the Desk drawn, the app's own notes with it; looked at once, not waited on: a note goes by itself)
    await expect(master.getByRole('heading', { name: /Test minors/i }).first()).toBeVisible()
    await master.waitForTimeout(1000)
    expect(await master.locator('.undo-toast').count()).toBe(0)
    // (Getting started's reveal step keeps its “Open <newest page>” button once done, and the newest page
    // here is the foe's own: that is the GM's Desk naming a page, not a note, so it is left out.)
    const text = await master.locator('body').evaluate((b) => {
      const copy = b.cloneNode(true) as HTMLElement
      copy.querySelector('#getting-started')?.remove()
      return copy.textContent ?? ''
    })
    expect(text).not.toMatch(/run out|Vex/)
  } finally {
    await made?.context.close()
  }
})

test('in Party’s view an out-of-sight foe is never on the master screen, and Reveal tokens here leaves it as it was and says what an empty spot says', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  try {
    // Wren above the wall, a foe below it that she can't see: the whole map uncovered, in Party's view.
    made = await gmShowing(browser, {
      name: 'Test sight',
      drawing: WALLED,
      fog: { on: true, uncover: 'party', shapes: [{ id: 'test-all', mode: 'reveal', points: [[0, 0], [0, 700], [700, 700], [700, 0]] }] },
      pins: [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-lurker', label: 'Enemy 2', position: [245, 105], token: { side: 'foe' }, color: '#e57373' },
      ],
    })
    const { page, wid, mapId } = made
    const unseen = async () => ((await getRecord(page, 'maps', mapId))!.fog as { unseen?: string[] }).unseen ?? []
    await expect.poll(unseen, { timeout: 20_000 }).toContain('test-t-lurker')
    expect((await pinRow(page, 'test-t-lurker')).visibility).toBe('gm')
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), masterPin: await makePin('2468') } })
    const { master, rt } = await openMaster(made)
    await expect(master.locator('.map-token')).toHaveCount(1)
    expect(await allText(master)).not.toContain('Enemy 2')
    await nothingSecret(master, rt.sent)
    await master.locator('.gm-corner-button').click()
    await typePin(master, '2468')
    await row(master, 'Reveal tokens here').click()
    const p = await onMaster(master, [245, 105])
    const asked = Date.now()
    await master.mouse.click(p.x, p.y)
    // The very words of an empty spot, and no Undo: the table can't tell a foe is there.
    await expect(toast(master)).toHaveText('Nothing hidden here.')
    expect(Date.now() - asked, 'answered no sooner than an empty spot is').toBeGreaterThanOrEqual(650)
    await expect(toast(master).getByRole('button')).toHaveCount(0)
    // Nothing was changed underneath: still out of sight by the rule (never "shown, out of sight" by a tap that did nothing).
    expect((await pinRow(page, 'test-t-lurker')).visibility).toBe('gm')
    expect(await unseen()).toContain('test-t-lurker')
    // An empty spot, for comparison (once the note before has gone): the same words, as late.
    await expect(toast(master)).toHaveCount(0, { timeout: 12_000 })
    const empty = await onMaster(master, [455, 455])
    const asked2 = Date.now()
    await master.mouse.click(empty.x, empty.y)
    await expect(toast(master)).toHaveText('Nothing hidden here.')
    expect(Date.now() - asked2).toBeGreaterThanOrEqual(650)
    await expect(toast(master).getByRole('button')).toHaveCount(0)
    expect((await pinRow(page, 'test-t-lurker')).visibility).toBe('gm')
    await expect(master.locator('.map-token')).toHaveCount(1)
    await nothingSecret(master, rt.sent)
    expect(await allText(master)).not.toContain('Enemy 2')
  } finally {
    await made?.context.close()
  }
})

/**
 * For addInitScript: every pin row a window's database holds after a write (put, add or a cursor's
 * update), noted when the write's transaction is done, in window.pinRows (id, position, visibility), so a
 * test sees each stored state however short-lived. Each window keeps its own.
 */
function recordPinRows() {
  const w = window as unknown as { pinRows: { id: unknown; position: unknown; visibility: unknown }[] }
  w.pinRows = []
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
        for (const v of made.values()) w.pinRows.push({ id: v.id, position: v.position, visibility: v.visibility })
      })
    }
    const v = value as Record<string, unknown>
    rows.set(v.id, JSON.parse(JSON.stringify(v)))
  }
  for (const name of ['put', 'add'] as const) {
    const was = IDBObjectStore.prototype[name]
    IDBObjectStore.prototype[name] = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      keep(this, value)
      return was.call(this, value, key)
    }
  }
  const update = IDBCursor.prototype.update
  IDBCursor.prototype.update = function (value: unknown) {
    if (this.source instanceof IDBObjectStore) keep(this.source, value)
    return update.call(this, value)
  }
}
const pinRows = (p: Page) => p.evaluate(() => (window as unknown as { pinRows: { id: string; position?: Point; visibility?: string }[] }).pinRows)

/** A battle map with one short wall, down picture x 350 from the top edge to y 490 (map y 210): open below it. */
const SHORT_WALL = { ...WALLED, shapes: [{ id: 'test-short', kind: 'line', style: 'wall', points: [[350, 0], [350, 490]], smooth: false }] }
const ALL_UNCOVERED = { id: 'test-all', mode: 'reveal', points: [[0, 0], [0, 700], [700, 700], [700, 0]] }

test('in Party’s view, locked: a foe dragged at the table behind a wall goes out of sight in that very write (never stored or sent shown there), and the GM dragging it back where Wren sees it shows it again in its write', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  try {
    // Wren left of the short wall, a foe below her that she sees (map units [y up from the bottom, x]).
    const FOE: Point = [105, 245]
    const BEHIND: Point = [105, 595]
    made = await gmShowing(browser, {
      name: 'Test sight table drag',
      drawing: SHORT_WALL,
      fog: { on: true, uncover: 'party', shapes: [ALL_UNCOVERED] },
      init: recordPinRows,
      pins: [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-foe', label: 'Enemy 1', position: FOE, token: { side: 'foe' }, color: '#e57373' },
      ],
    })
    const { page, hub, mapId } = made
    const unseen = async () => ((await getRecord(page, 'maps', mapId))!.fog as { unseen?: string[] }).unseen ?? []
    await expect.poll(() => made!.heard()?.map((p) => p.id).sort(), { timeout: 20_000 }).toEqual(['test-t-foe', 'test-t-wren'])
    const { master } = await openMaster(made)
    await expect(master.locator('.map-token')).toHaveCount(2)
    const lists = () => hub.everything().filter((x) => x.event === 'map' && x.topic === `realtime:table:${made!.wid}` && Array.isArray(x.payload.pins))
    const rowsOf = async (since: [number, number]) => [...(await pinRows(page)).slice(since[0]), ...(await pinRows(master)).slice(since[1])].filter((r) => r.id === 'test-t-foe')
    const mark = async (): Promise<[number, number]> => [(await pinRows(page)).length, (await pinRows(master)).length]

    // Locked, the table drags it under the wall's end and on behind it (the referee lets it: no wall in
    // the way); Wren can't see there: out of sight, in the same write as the move.
    let since = await mark()
    let from = lists().length
    await dragOn(master, FOE, BEHIND, [[105, 420]])
    await expect.poll(() => at(page, 'test-t-foe'), { timeout: 20_000 }).toEqual(BEHIND)
    expect((await pinRow(page, 'test-t-foe')).visibility).toBe('gm')
    expect(await unseen()).toEqual(['test-t-foe'])
    await expect(master.locator('.map-token')).toHaveCount(1)
    await master.waitForTimeout(1500)
    let rows = await rowsOf(since)
    expect(rows.length, 'the move was written').toBeGreaterThan(0)
    for (const r of rows) if (JSON.stringify(r.position) === JSON.stringify(BEHIND)) expect(r.visibility, 'never stored shown behind the wall').toBe('gm')
    for (const x of lists().slice(from)) expect((x.payload.pins as { id: string }[]).map((p) => p.id)).not.toContain('test-t-foe')

    // The table can't drag it back: the master screen draws only what players get. The GM drags it back
    // on the laptop to where Wren sees it: shown again, in the write of that drag (never stored hidden there).
    // (A taller window: with Play's tools, the Tokens bar and the notes above it, the foot of the map can
    // fall below a 860 px window where the fonts set the bars on more lines, and a drag there never lands.)
    // (In front, as a GM dragging is: a tab behind another hears of its map's new size only at the first press,
    // and the map was fitted again from under the token.)
    await page.bringToFront()
    await page.setViewportSize({ width: 1366, height: 1100 })
    await (await mapTool(page, 'Tokens')).click()
    since = await mark()
    from = lists().length
    // (Once the map has stopped moving: picking Tokens brings up Play and its bar, which can push the map down.)
    await expect(page.locator('.tokens-bar')).toBeVisible()
    let box = (await page.locator('.leaflet-image-layer').first().boundingBox())!
    await expect
      .poll(async () => {
        const now = (await page.locator('.leaflet-image-layer').first().boundingBox())!
        const same = Math.abs(now.x - box.x) < 1 && Math.abs(now.y - box.y) < 1 && Math.abs(now.width - box.width) < 1
        box = now
        return same
      }, { intervals: [300] })
      .toBe(true)
    const onLaptop = async ([y, x]: Point) => {
      return { x: box.x + (x / 700) * box.width, y: box.y + ((700 - y) / 700) * box.height }
    }
    const a = await onLaptop(BEHIND)
    const b = await onLaptop(FOE)
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 })
    await page.mouse.move(b.x, b.y, { steps: 5 })
    await page.mouse.up()
    await expect.poll(() => at(page, 'test-t-foe'), { timeout: 20_000 }).toEqual(FOE)
    expect((await pinRow(page, 'test-t-foe')).visibility).toBe('players')
    expect(await unseen()).toEqual([])
    await expect(master.locator('.map-token')).toHaveCount(2)
    rows = await rowsOf(since)
    for (const r of rows) if (JSON.stringify(r.position) === JSON.stringify(FOE)) expect(r.visibility, 'never stored hidden where Wren sees it').toBe('players')
    await expect.poll(() => (lists().at(-1)?.payload.pins as { id: string }[]).map((p) => p.id).sort()).toEqual(['test-t-foe', 'test-t-wren'])
  } finally {
    await made?.context.close()
  }
})

test('on a dark map in Party’s view a foe carrying a torch the GM hid: Reveal tokens here on the master screen and unticking Hidden on the laptop give the same answer (seen by the eyes’ clear line alone: in line, out; behind a wall, stays hidden)', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  try {
    // Wren above the wall in the dark (no light, no darkvision); Enemy 1 on her side, Enemy 2 below the
    // wall; both carry a torch and both are hidden by the GM.
    made = await gmShowing(browser, {
      name: 'Test sight carriers',
      drawing: WALLED,
      fog: { on: true, uncover: 'party', shapes: [ALL_UNCOVERED], light: { level: 'dark', lights: [], carried: { 'test-t-a': 'torch', 'test-t-b': 'torch' } } },
      pins: [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-a', label: 'Enemy 1', position: [595, 455], token: { side: 'foe' }, color: '#e57373', visibility: 'gm' },
        { id: 'test-t-b', label: 'Enemy 2', position: [245, 105], token: { side: 'foe' }, color: '#e57373', visibility: 'gm' },
      ],
    })
    const { page, wid, mapId } = made
    const fogNow = async () => (await getRecord(page, 'maps', mapId))!.fog as { unseen?: string[]; shapes: { id: string }[] }
    // (the first look done: Wren's own ground seen)
    await expect.poll(async () => (await fogNow()).shapes.some((s) => s.id.startsWith('seen:')), { timeout: 20_000 }).toBe(true)
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), masterPin: await makePin('2468') } })
    const { master } = await openMaster(made)
    await expect(master.locator('.map-token')).toHaveCount(1)
    await master.locator('.gm-corner-button').click()
    await typePin(master, '2468')
    await row(master, 'Reveal tokens here').click()

    // The master screen: Enemy 1 comes out (in a clear line from Wren, lit by its own torch) ...
    let p = await onMaster(master, [595, 455])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toHaveText(/^Enemy 1 appeared\.\s*Undo$/)
    expect((await pinRow(page, 'test-t-a')).visibility).toBe('players')
    expect((await fogNow()).unseen ?? []).toEqual([])
    await expect(master.locator('.map-token')).toHaveCount(2)
    // ... and Enemy 2, behind the wall, is left exactly as it was, with the words of an empty spot.
    p = await onMaster(master, [245, 105])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toHaveText('Nothing hidden here.')
    expect((await pinRow(page, 'test-t-b')).visibility).toBe('gm')
    expect((await fogNow()).unseen ?? []).toEqual([])
    await master.locator('.gm-corner-tool').getByRole('button', { name: 'Done' }).click()
    await master.locator('.gm-corner-panel').getByRole('button', { name: 'Lock' }).click()

    // The laptop: Hidden ticked on Enemy 1 and unticked again, then unticked on Enemy 2: the same answers.
    await (await mapTool(page, 'Tokens')).click()
    const card = page.locator('.token-card')
    const hidden = card.getByRole('checkbox', { name: 'Hidden from players' })
    const openCard = async (name: string) => {
      if (await card.isVisible()) await card.getByRole('button', { name: 'Close the token’s card' }).click()
      await page.locator('.token-row').filter({ hasText: name }).getByRole('button').first().click()
    }
    await openCard('Enemy 1')
    await hidden.click()
    await expect.poll(async () => (await pinRow(page, 'test-t-a')).visibility).toBe('gm')
    await expect(master.locator('.map-token')).toHaveCount(1)
    await hidden.click()
    await expect.poll(async () => (await pinRow(page, 'test-t-a')).visibility).toBe('players')
    expect((await fogNow()).unseen ?? []).toEqual([])
    await expect(master.locator('.map-token')).toHaveCount(2)
    await openCard('Enemy 2')
    await hidden.click()
    // (unticked, the rule decides: no clear line, so out of sight, by the rule now)
    await expect.poll(async () => (await fogNow()).unseen ?? []).toEqual(['test-t-b'])
    expect((await pinRow(page, 'test-t-b')).visibility).toBe('gm')
    await expect(card.locator('.token-out-of-sight')).toBeVisible()
    await master.waitForTimeout(1500)
    await expect(master.locator('.map-token')).toHaveCount(2)
    expect((await pinRow(page, 'test-t-a')).visibility).toBe('players')
  } finally {
    await made?.context.close()
  }
})

test('Reveal tokens here and Reveal pins here bring out hidden tokens and point pins near the spot only, each its own kind: never a region, a road, a realm, a Hex key note, a pin shown to one player or the party marker; one under the fog stays as it was', async ({ browser }) => {
  test.setTimeout(180_000)
  let made: Made | undefined
  try {
    // The left of the map uncovered (x up to 500); everything hidden sits round [455, 245], one hidden token under the fog at x 595.
    const square: Point[] = [
      [420, 210],
      [420, 280],
      [490, 280],
      [490, 210],
    ]
    made = await gmShowing(browser, {
      name: 'Test reveal kinds',
      drawing: WALLED,
      fog: LEFT(),
      pins: [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-lich', label: 'Secret Lich', position: [455, 245], token: { side: 'foe' }, visibility: 'gm', color: '#e57373' },
        { id: 'test-trapdoor', label: 'Trapdoor Secret', position: [465, 255], visibility: 'gm' },
        { id: 'test-region', label: 'Hidden Region', kind: 'region', points: square, visibility: 'gm' },
        { id: 'test-road', label: 'Hidden Road', kind: 'line', line: 'road', points: [[455, 175], [455, 315]], visibility: 'gm' },
        { id: 'test-realm', label: 'Hidden Realm', kind: 'region', line: 'border', points: square, visibility: 'gm' },
        { id: 'test-hexkey', label: '0304', position: [450, 240], visibility: 'gm', category: 'Hex key' },
        { id: 'test-for-sam', label: 'For Sam Only', position: [460, 250], visibility: 'gm', revealedTo: ['u-sam'] },
        { id: 'test-party', label: 'The party', position: [445, 235], visibility: 'gm', party: true },
        { id: 'test-t-fog', label: 'Fog Lurker', position: [455, 595], token: { side: 'foe' }, visibility: 'gm', color: '#e57373' },
      ],
    })
    const { page, wid } = made
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), masterPin: await makePin('2468') } })
    const { master } = await openMaster(made)
    await expect(master.locator('.map-token')).toHaveCount(1)
    await master.locator('.gm-corner-button').click()
    await typePin(master, '2468')
    await row(master, 'Reveal tokens here').click()
    let p = await onMaster(master, [455, 245])
    await master.mouse.click(p.x, p.y)
    // The hidden token alone; then, with Reveal pins here, the hidden point pin alone; nothing else.
    await expect(toast(master)).toHaveText(/^Secret Lich appeared\.\s*Undo$/)
    expect((await pinRow(page, 'test-t-lich')).visibility).toBe('players')
    expect((await pinRow(page, 'test-trapdoor')).visibility).toBe('gm')
    await master.locator('.gm-corner-tool').getByRole('button', { name: 'Done' }).click()
    await row(master, 'Reveal pins here').click()
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toHaveText(/^Trapdoor Secret appeared\.\s*Undo$/)
    expect((await pinRow(page, 'test-trapdoor')).visibility).toBe('players')
    for (const id of ['test-region', 'test-road', 'test-realm', 'test-hexkey', 'test-for-sam', 'test-party']) expect((await pinRow(page, id)).visibility, id).toBe('gm')
    expect((await pinRow(page, 'test-for-sam')).revealedTo).toEqual(['u-sam'])
    expect(await allText(master)).not.toMatch(/Hidden Region|Hidden Road|Hidden Realm|For Sam Only|0304/)
    await toast(master).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await pinRow(page, 'test-trapdoor')).visibility).toBe('gm')
    // (the lich's reveal is still on the dock's Undo)
    await dock(master, 'Undo').click()
    await expect.poll(async () => (await pinRow(page, 'test-t-lich')).visibility).toBe('gm')
    await master.locator('.gm-corner-tool').getByRole('button', { name: 'Done' }).click()
    await row(master, 'Reveal tokens here').click()
    // A hidden token under the fog: it would stay hidden, so nothing changes and it reads as an empty spot.
    await expect(toast(master)).toHaveCount(0, { timeout: 12_000 })
    p = await onMaster(master, [455, 595])
    await master.mouse.click(p.x, p.y)
    await expect(toast(master)).toHaveText('Nothing hidden here.')
    await expect(toast(master).getByRole('button')).toHaveCount(0)
    expect((await pinRow(page, 'test-t-fog')).visibility).toBe('gm')
  } finally {
    await made?.context.close()
  }
})

const lines = (p: Page) => p.locator('.master-map .leaflet-table-drawings-pane path.table-line')

test('its marks go out as the table’s (“Table”, its own Wipe mine); a player’s move, line and ruler show on it; Players can draw off turns Draw and Ruler off with a reason', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, {
      name: 'Test marks',
      drawing: WALLED,
      pins: [{ id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren', color: '#4fc3f7' }],
    })
    const { page, wid, mapId } = made
    const { master, rt } = await openMaster(made)
    await expect.poll(() => [...rt.joined]).toContain(`realtime:table:${wid}`)
    const sent = (event: string) => rt.sent.filter((x) => x.event === event)

    // Draw: a line, sent in the GM's room as the table's, drawn in stone grey.
    await dock(master, 'Draw').click()
    await expect(master.locator('.master-dock-options')).toBeVisible()
    await master.locator('.master-dock-options').getByRole('button', { name: /Marker/ }).click()
    await dragOn(master, [455, 175], [455, 455])
    await expect.poll(() => sent('draw').at(-1)?.payload).toMatchObject({ mapId, pen: 'marker', done: true, table: true, uid: GM.id })
    expect(new Set(sent('draw').map((x) => x.topic))).toEqual(new Set([`realtime:table:${wid}`]))
    await expect(lines(master)).toHaveCount(1)
    await expect(lines(master)).toHaveAttribute('stroke', TABLE_COLOUR)

    // A player's line and ruler, heard in the members' room, show on it too.
    made.hub.say(`members:${wid}`, 'draw', { id: 'test-sam-line', mapId, pen: 'marker', way: 'free', points: [[175, 100], [175, 600]], done: true, uid: 'u-sam' })
    await expect(lines(master)).toHaveCount(2)
    made.hub.say(`members:${wid}`, 'ruler', { mapId, points: [[105, 105], [105, 385]], uid: 'u-sam' })
    await expect(master.locator('.master-map .ruler-chip').filter({ hasText: 'Wren' })).toHaveText('Wren · 20 ft · 4 squares')

    // Its own ruler: everyone sees it, under "Table".
    await dock(master, 'Ruler').click()
    await dragOn(master, [595, 525], [385, 525], [], false)
    await expect(master.locator('.master-map .ruler-chip').filter({ hasText: 'Table' })).toHaveText('Table · 15 ft · 3 squares')
    await expect.poll(() => sent('ruler').find((x) => Array.isArray(x.payload.points))?.payload).toMatchObject({ mapId, table: true })
    await master.mouse.up()

    // Wipe mine takes only the table's own line, and says so in the GM's room as the table's.
    await dock(master, 'Draw').click()
    await master.locator('.master-dock-options').getByRole('button', { name: 'Wipe mine' }).click()
    await expect(lines(master)).toHaveCount(1)
    await expect.poll(() => sent('draw-wipe').at(-1)?.payload).toMatchObject({ mine: true, mapId, table: true })
    expect(sent('draw-wipe').at(-1)?.payload.all).toBeUndefined()

    // The GM's own "Wipe drawings" (from the GM's map) takes everyone's.
    made.hub.say(`table:${wid}`, 'draw-wipe', { all: true, mapId, uid: GM.id })
    await expect(lines(master)).toHaveCount(0)

    // A player's move (heard by both windows of the GM's device, judged by the one keeping the map live) shows at once.
    made.hub.say(`gm:${wid}`, 'token-move', { pin: 'test-t-wren', to: [595, 245], uid: 'u-sam', n: 'test-sam-1' })
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([595, 245])
    const wrenBox = async () => (await master.locator('.map-token').first().boundingBox())!
    const spot = await onMaster(master, [595, 245])
    await expect.poll(async () => Math.abs((await wrenBox()).x + (await wrenBox()).width / 2 - spot.x)).toBeLessThan(3)

    // Players can draw off: Draw and Ruler stay on the dock, off, and a tap says why; players' lines and the table's are off the screen.
    made.hub.say(`members:${wid}`, 'draw', { id: 'test-sam-line-2', mapId, pen: 'marker', way: 'free', points: [[175, 100], [175, 600]], done: true, uid: 'u-sam' })
    await expect(lines(master)).toHaveCount(1)
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), tokenRules: { noDraw: true } } })
    await expect(dock(master, 'Draw')).toHaveAttribute('aria-disabled', 'true')
    await expect(dock(master, 'Ruler')).toHaveAttribute('aria-disabled', 'true')
    await expect(dock(master, 'Move')).toHaveAttribute('aria-pressed', 'true')
    await expect(lines(master)).toHaveCount(0)
    // (Playwright takes aria-disabled for disabled; a finger doesn't)
    await dock(master, 'Draw').click({ force: true })
    await expect(note(master)).toHaveText('Your GM has switched drawing off.')
    await expect(dock(master, 'Draw')).toHaveAttribute('aria-pressed', 'false')
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), tokenRules: {} } })
    await expect(lines(master)).toHaveCount(1)
    await expect(dock(master, 'Draw')).not.toHaveAttribute('aria-disabled', 'true')
  } finally {
    await made?.context.close()
  }
})

/**
 * A player's phone, a device of its own (another browser), with Sam's copy of the world as the server
 * sends it (Wren hers, the map shown, its picture as players get it), offline from the cloud and with a
 * pretend live room of its own: `pass` hands it what the master screen's page said in the GM's room, as
 * the realtime server would.
 */
/** Sam's phone, a device of its own on the same realtime server: it hears what every GM page says in the rooms it joins. */
test('a world with no cloud: the master screen keeps its own lines when the GM draws on their map in another window, and shows the GM’s too', async ({ browser }) => {
  test.setTimeout(180_000)
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Test local')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = new URL(page.url()).pathname.match(/^\/w\/[^/]+/)![0]
    const wid = (await readAll<Row>(page, 'worlds'))[0].id
    await putRows(page, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: Date.now() }])
    await page.goto(`${w}/maps`)
    await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: 'Test local.png', mimeType: 'image/png', buffer: Buffer.from(await picture(page, 700, 700), 'base64') })
    await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
    await page.waitForURL(/\/maps\/[^/]+$/)
    const map = (await readAll<Row>(page, 'maps'))[0]
    await patchRecord(page, 'maps', map.id, { visibility: 'players' })
    await page.goto(`${w}/maps/${map.id}`)
    await (await mapTool(page, 'Show this map (live)')).click()
    const master = await context.newPage()
    await master.goto(w.replace(/^\/w\//, '/master/'))
    await expect(master.locator('.master-map .leaflet-image-layer')).toBeVisible({ timeout: 20_000 })
    const strokes = (p: Page, scope: string) => p.locator(`${scope} .leaflet-table-drawings-pane path.table-line`).evaluateAll((els) => els.map((e) => e.getAttribute('stroke')))
    // The table draws a marker line at the master screen: "Table", in stone grey.
    await dock(master, 'Draw').click()
    await master.locator('.master-dock-options').getByRole('button', { name: /Marker/ }).click()
    await dragOn(master, [455, 105], [455, 385])
    await expect.poll(() => strokes(master, '.master-map')).toEqual([TABLE_COLOUR])
    // The GM draws on their own map in the other window: the master screen shows it beside its own (each
    // window's marks are kept apart, though both are kept under the world's one key on this device).
    await (await mapTool(page, 'Draw')).click()
    await page.locator('.draw-bar').getByRole('button', { name: 'Marker' }).click()
    await drawn(page)
    const box = (await page.locator('.map-body .leaflet-image-layer').first().boundingBox())!
    const at = ([y, x]: Point) => ({ x: box.x + (x / 700) * box.width, y: box.y + ((700 - y) / 700) * box.height })
    await page.mouse.move(at([315, 105]).x, at([315, 105]).y)
    await page.mouse.down()
    await page.mouse.move(at([315, 245]).x, at([315, 245]).y, { steps: 6 })
    await page.mouse.move(at([315, 385]).x, at([315, 385]).y, { steps: 6 })
    await page.mouse.up()
    await expect.poll(async () => (await strokes(master, '.master-map')).sort()).toEqual([GM_COLOUR, TABLE_COLOUR].sort())
    // ... and its own line is still there a while later.
    await master.waitForTimeout(1000)
    expect((await strokes(master, '.master-map')).sort()).toEqual([GM_COLOUR, TABLE_COLOUR].sort())
  } finally {
    await context.close()
  }
})

async function phoneOf(browser: Browser, m: Made) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  const phone = await context.newPage()
  await offline(phone)
  const prt = await m.hub.join(phone, 'phone')
  await phone.goto('/')
  const world = (await getRecord(m.page, 'worlds', m.wid))! as Row & { name: string; showing: Row & { assetId: string } }
  const map = (await getRecord(m.page, 'maps', m.mapId))! as Row & { name: string; width: number; height: number; grid: object }
  const assetId = world.showing.assetId
  const asset = await m.page.evaluate(
    (id) =>
      new Promise<{ mime: string; createdAt: number; updatedAt?: number; png: string }>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const get = req.result.transaction('assets', 'readonly').objectStore('assets').get(id)
          get.onsuccess = () => {
            req.result.close()
            const a = get.result
            const r = new FileReader()
            r.onload = () => resolve({ mime: a.mime, createdAt: a.createdAt, updatedAt: a.updatedAt, png: String(r.result).replace(/^data:[^,]*,/, '') })
            r.readAsDataURL(a.blob)
          }
        }
      }),
    assetId,
  )
  const tail = `@m${m.wid.slice(0, 8)}`
  const copy = 'member-masterphone'
  const shared = { memberOf: m.wid, fetchedAt: Date.now(), me: 'u-sam', members: [{ userId: 'u-sam', name: 'Sam', role: 'player' }], claims: [{ entityId: `test-wren${tail}`, userId: 'u-sam', notes: '', approved: true }], notes: [], questions: [] }
  await putBack(phone, 'worlds', [[copy, { id: copy, name: world.name, description: '', system: 'System agnostic', createdAt: 1, updatedAt: 1, shared, showing: { ...world.showing, assetId: `${assetId}${tail}`, mapId: `${m.mapId}${tail}` } } as Row]])
  await putBack(phone, 'maps', [[`${m.mapId}${tail}`, { id: `${m.mapId}${tail}`, worldId: copy, name: map.name, imageId: `${assetId}${tail}`, width: map.width, height: map.height, visibility: 'players', grid: map.grid, createdAt: 1 } as Row]])
  await putBack(phone, 'entities', [[`test-wren${tail}`, { id: `test-wren${tail}`, worldId: copy, type: 'pc', name: 'Wren', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1 } as Row]])
  await phone.evaluate(
    async ({ id, worldId, a }) => {
      const blob = await (await fetch(`data:${a.mime};base64,${a.png}`)).blob()
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction('assets', 'readwrite')
          tx.objectStore('assets').put({ id, worldId, name: 'map.png', mime: a.mime, size: blob.size, blob, tags: [], visibility: 'players', createdAt: a.createdAt, ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}) })
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      })
    },
    { id: `${assetId}${tail}`, worldId: copy, a: asset },
  )
  await phone.goto(`/w/${copy}`)
  await expect(phone.locator('.live-map-layer .live-picture')).toBeVisible({ timeout: 20_000 })
  return { context, phone, prt }
}

/** Where a token is drawn on a screen, as a spot on its map ([y up from the bottom, x], map units), from the picture's box. */
async function tokenSpotOn(p: Page, scope: string, name: string): Promise<Point> {
  await drawn(p)
  const img = (await p.locator(`${scope} .leaflet-image-layer`).first().boundingBox())!
  const t = (await p.locator(`${scope} .map-token`).filter({ hasText: name }).first().boundingBox())!
  const [cx, cy] = [t.x + t.width / 2, t.y + t.height / 2]
  return [Math.round(700 - ((cy - img.y) / img.height) * 700), Math.round(((cx - img.x) / img.width) * 700)]
}
const near = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 12

test('a phone, a device of its own, sees a move, a line, a ruler and a ping made at the master screen, the marks as “Table”', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  let other: BrowserContext | undefined
  try {
    made = await gmShowing(browser, {
      name: 'Test phone',
      drawing: WALLED,
      pins: [{ id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' }],
    })
    const { page, wid } = made
    // Squares players get with the map (the drawing's own squares never reach them), so a phone can say how far a ruler goes.
    await patchRecord(page, 'maps', made.mapId, { grid: { size: 70, x: 0, y: 0, lines: false } })
    const { master, rt } = await openMaster(made)
    await expect.poll(() => [...rt.joined]).toContain(`realtime:table:${wid}`)
    const { context, phone } = await phoneOf(browser, made)
    other = context
    // The phone has the map as the GM's device last sent it (whichever of its windows keeps it live): Wren where she stands.
    await expect.poll(() => phone.locator('.live-map-layer .map-token').count(), { timeout: 20_000 }).toBe(1)
    expect(near(await tokenSpotOn(phone, '.live-map-layer', 'Wren'), [595, 105])).toBe(true)

    // Wren dragged two squares along at the master screen: the phone has her there.
    await dragOn(master, [595, 105], [595, 245])
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([595, 245])
    await expect
      .poll(async () => near(await tokenSpotOn(phone, '.live-map-layer', 'Wren'), [595, 245]))
      .toBe(true)

    // A line drawn at the master screen: the phone draws it in the table's grey.
    await dock(master, 'Draw').click()
    await master.locator('.master-dock-options').getByRole('button', { name: /Marker/ }).click()
    await dragOn(master, [455, 175], [455, 455])
    const phoneLines = phone.locator('.live-map-layer .leaflet-table-drawings-pane path.table-line')
    await expect
      .poll(() => phoneLines.count())
      .toBe(1)
    await expect(phoneLines).toHaveAttribute('stroke', TABLE_COLOUR)

    // A ruler held at the master screen: the phone says it is the table's, and how far.
    await dock(master, 'Ruler').click()
    await dragOn(master, [595, 525], [385, 525], [], false)
    await expect
      .poll(async () => (await phone.locator('.live-map-layer .ruler-chip').allInnerTexts()).join('|'))
      .toBe('Table · 15 ft · 3 squares')
    await expect(phone.locator('.live-map-layer path.table-ruler')).toHaveAttribute('stroke', TABLE_COLOUR)
    await master.mouse.up()

    // A ping: the phone shows it under “Table”.
    await dock(master, 'Ping').click()
    const p = await onMaster(master, [245, 245])
    await master.mouse.click(p.x, p.y)
    await expect
      .poll(async () => (await phone.locator('.live-map-layer .ping-name').allInnerTexts()).join('|'))
      .toBe('Table')
  } finally {
    await other?.close()
    await made?.context.close()
  }
})

/** What the GM's pages have said in the GM's room about keeping a map live (src/liveHost.ts), page by page. */
const hostWords = (m: Made) => m.hub.everything().filter((x) => x.event === 'live-host' && x.topic === `realtime:table:${m.wid}`)
const mapLists = (m: Made) => m.hub.everything().filter((x) => x.event === 'map' && x.topic === `realtime:table:${m.wid}` && Array.isArray(x.payload.pins))

test('one device keeps the shown map live: a claim is said once by the window doing the work; a later claim from another device steps it down, an older one has it say its own again, and a claim here after stepping down takes it back, once', async ({ browser }) => {
  test.setTimeout(180_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, { name: 'Test hand over', drawing: WALLED, fog: LEFT(), pins: [{ id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' }] })
    const m = made
    const { page, hub, wid, mapId } = m
    const key = `atlas.liveMapHost.${mapId}`
    const held = () => page.evaluate((k) => localStorage.getItem(k), key)
    const device = await page.evaluate(() => localStorage.getItem('atlas.deviceId'))
    expect(device).toBeTruthy()
    // Shown from the laptop: this device keeps it live, and its window said so, with when.
    await expect.poll(async () => Number(await held())).toBeGreaterThan(0)
    await expect.poll(() => hostWords(m).length).toBe(1)
    const first = hostWords(m)[0]
    expect(first.from).toBe('gm window')
    expect(first.payload).toEqual({ mapId, device, at: expect.any(Number) })

    // The master screen opens on it, on the same device: it claims the map (once the world has been
    // pulled), but the window already doing the work has nothing new to say, and only it sends the map.
    const { master } = await openMaster(m)
    await expect.poll(() => master.evaluate((id) => Number(localStorage.getItem(`atlas.liveClaim.${id}`)), mapId)).toBeGreaterThan(first.payload.at as number)
    await master.waitForTimeout(1500)
    expect(hostWords(m).length).toBe(1)
    const listsBefore = mapLists(m).length
    await change(page, 'pins', 'test-t-wren', { position: [595, 175] })
    await expect.poll(() => mapLists(m).length).toBeGreaterThan(listsBefore)
    expect(new Set(mapLists(m).map((x) => x.from))).toEqual(new Set(['gm window']))

    // Another device claims it, later than this one: this device steps down (both windows), and sends nothing.
    const later = Date.now() + 60_000
    expect(hub.say(`table:${wid}`, 'live-host', { mapId, device: 'test-another-device', at: later })).toBeGreaterThanOrEqual(2)
    await expect.poll(held).toBeNull()
    await page.waitForTimeout(1000)
    const quiet = mapLists(m).length
    await change(page, 'pins', 'test-t-wren', { position: [595, 245] })
    await page.waitForTimeout(3000)
    expect(mapLists(m).length, 'a device that stepped down sends nothing').toBe(quiet)
    expect(hostWords(m).length, 'hearing a claim says nothing').toBe(1)

    // The GM changes the fog on the laptop: this device takes the map back and says so once, with a
    // claim later than the one it heard (its clock is behind that device's), and only its working window sends.
    await (await mapTool(page, 'What players see')).click()
    await page.getByRole('button', { name: 'Cover all', exact: true }).click()
    await expect.poll(async () => Number(await held())).toBeGreaterThan(0)
    await expect.poll(() => hostWords(m).length).toBe(2)
    const back = hostWords(m)[1]
    expect(back.from).toBe('gm window')
    expect(back.payload.device).toBe(device)
    expect(back.payload.at as number).toBeGreaterThan(later)
    await expect.poll(() => mapLists(m).length, { timeout: 10_000 }).toBeGreaterThan(quiet)
    // More fog changes here: nothing more is said (it already keeps the map live).
    await page.getByRole('button', { name: 'Uncover all', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Uncover all' }).click()
    await expect.poll(async () => ((await getRecord(page, 'maps', mapId))!.fog as MapFog).shapes.length).toBe(1)
    await page.waitForTimeout(2500)
    expect(hostWords(m).length, 'no word for each change').toBe(2)

    // A device whose claim is older than this one's (it never heard it): this device keeps the map and
    // says its own claim once more, unchanged, so that device steps down; nothing after that.
    hub.say(`table:${wid}`, 'live-host', { mapId, device: 'test-third-device', at: 1000 })
    await expect.poll(() => hostWords(m).length).toBe(3)
    expect(hostWords(m)[2].payload).toEqual(back.payload)
    expect(Number(await held())).toBeGreaterThan(0)
    // A word about another map, or from this very device, changes nothing and brings no answer.
    hub.say(`table:${wid}`, 'live-host', { mapId: 'test-another-map', device: 'test-another-device', at: later + 10 })
    hub.say(`table:${wid}`, 'live-host', { mapId, device, at: later + 10 })
    await page.waitForTimeout(2500)
    expect(Number(await held())).toBeGreaterThan(0)
    expect(hostWords(m).length, 'no back and forth').toBe(3)
    await master.close()
  } finally {
    await made?.context.close()
  }
})

test('a device that hears another let the map go takes it over within 2 s and says so once (not when another claimed it first); one that hears nothing from the device keeping it for 20 s takes it over at the next try; no storm of words', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, { name: 'Test let go', drawing: WALLED, fog: LEFT(), pins: [{ id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' }] })
    const m = made
    const { page, hub, wid, mapId } = m
    const held = async () => Number(await page.evaluate((k) => localStorage.getItem(k), `atlas.liveMapHost.${mapId}`))
    const mine = () => hostWords(m).filter((x) => x.from === 'gm window')
    await expect.poll(() => mine().length).toBe(1)
    const stepDown = async (device: string) => {
      hub.say(`table:${wid}`, 'live-host', { mapId, device, at: Date.now() + 1000 })
      await expect.poll(held).toBe(0)
    }

    // Another device took it, then lets it go (its master screen closed): this one takes it back after a
    // random wait of up to 2 s, says so once, and sends players the map again.
    await stepDown('test-master-device')
    const lists = mapLists(m).length
    const asked = Date.now()
    hub.say(`table:${wid}`, 'live-host', { mapId, device: 'test-master-device', released: true })
    await expect.poll(held, { timeout: 5000 }).toBeGreaterThan(0)
    expect(Date.now() - asked).toBeLessThan(4000)
    await expect.poll(() => mine().length).toBe(2)
    await expect.poll(() => mapLists(m).length).toBeGreaterThan(lists)
    // Nothing more for 10 s: no word storm.
    await page.waitForTimeout(10_000)
    expect(mine().length, 'one word for the takeover').toBe(2)

    // Let go again, but another GM device claims it at once: this one stays standing by.
    await stepDown('test-master-device')
    hub.say(`table:${wid}`, 'live-host', { mapId, device: 'test-master-device', released: true })
    hub.say(`table:${wid}`, 'live-host', { mapId, device: 'test-laptop-two', at: Date.now() + 2000 })
    await page.waitForTimeout(4000)
    expect(await held(), 'another claimed it first').toBe(0)
    expect(mine().length).toBe(2)

    // The device keeping it goes quiet (asleep, or off the network). A try within 20 s of the last word
    // from it changes nothing; nor does one while that device is heard sending the map.
    const tryMove = (n: string) => expect(hub.say(`gm:${wid}`, 'token-move', { pin: 'test-t-wren', to: [595, 175], uid: 'u-sam', n })).toBeGreaterThan(0)
    tryMove('test-soon')
    await page.waitForTimeout(DEAD_GRACE + 1500)
    expect(await held(), 'too soon to say it is gone').toBe(0)
    for (let i = 0; i < 6; i++) {
      hub.say(`table:${wid}`, 'map', {})
      await page.waitForTimeout(4000)
    }
    tryMove('test-heard')
    await page.waitForTimeout(DEAD_GRACE + 1500)
    expect(await held(), 'it was heard sending the map').toBe(0)
    expect(mine().length).toBe(2)
    // 20 s with nothing from it: the next try has this device take the map over, and say so once.
    await page.waitForTimeout(HOST_QUIET + 1000)
    expect(await held()).toBe(0)
    tryMove('test-gone')
    await expect.poll(held, { timeout: DEAD_GRACE + 4000 }).toBeGreaterThan(0)
    await expect.poll(() => mine().length).toBe(3)
    await page.waitForTimeout(4000)
    expect(mine().length).toBe(3)
  } finally {
    await made?.context.close()
  }
})

/** Every write to the pins table any window of this browser makes from now on, as Dexie tells the others (counted in a page of its own). */
async function pinWrites(p: Page) {
  await p.evaluate(() => {
    const w = window as unknown as { testPinWrites: number }
    w.testPinWrites = 0
    const bc = new BroadcastChannel('x-storagemutated-1')
    bc.onmessage = (e) => {
      if (Object.keys(e.data ?? {}).some((k) => k.startsWith('idb://ttrpg-campaign-manager/pins/'))) w.testPinWrites++
    }
  })
  return () => p.evaluate(() => (window as unknown as { testPinWrites: number }).testPinWrites)
}

test('one device, two windows (the GM’s own and the master screen) on one realtime server: a player’s try reaches both, and one window answers it, writes it and sends one list of the map per change, with the same health word every time; the other takes over when it closes', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, {
      name: 'Test two windows',
      drawing: WALLED,
      fog: LEFT(),
      pages: [VEX],
      pins: [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-foe', label: 'Enemy 1', position: [525, 315], token: { side: 'foe', fighter: 'c-bandit' }, color: '#e57373' },
      ],
      session: FIGHT_SESSION,
    })
    const m = made
    const { page, hub, wid, w } = m
    // The GM goes live with the fight's session in their own window (as the Lectern's switch does), so
    // players are told of it, and the table screen follows the same one.
    await page.evaluate(({ w, s }) => sessionStorage.setItem(`codex.liveSession.${w}`, s), { w: wid, s: 'test-fight' })
    await page.reload()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    const { master, rt } = await openMaster(m)
    await expect(master.locator('.map-token').filter({ hasText: 'Enemy 1' })).toContainText('Bloodied')
    // Both windows hear the GM's inbox, as both are open on the world.
    await expect.poll(() => [m.gm.joined.has(`realtime:gm:${wid}`), rt.joined.has(`realtime:gm:${wid}`)]).toEqual([true, true])
    await master.waitForTimeout(1500)
    const health = (x: { payload: Record<string, unknown> }) => (x.payload.pins as { id: string; token?: { health?: string } }[]).find((p) => p.id === 'test-t-foe')?.token?.health
    const writes = await pinWrites(page)
    const listsFrom = mapLists(m).length
    const spotIn = (x: { payload: Record<string, unknown> }) => (x.payload.pins as { id: string; position?: Point }[]).find((p) => p.id === 'test-t-wren')?.position

    // A try that is turned down (Sam moving the foe): one answer, from one window, and nothing written.
    expect(hub.say(`gm:${wid}`, 'token-move', { pin: 'test-t-foe', to: [455, 315], uid: 'u-sam', n: 'test-no-1' })).toBe(2)
    await expect.poll(() => hub.everything().filter((x) => x.event === 'token-no' && x.payload.n === 'test-no-1').length).toBe(1)
    await master.waitForTimeout(2000)
    expect(hub.everything().filter((x) => x.event === 'token-no' && x.payload.n === 'test-no-1').length, 'one answer').toBe(1)
    expect(await writes(), 'nothing written').toBe(0)
    expect(await at(page, 'test-t-foe')).toEqual([525, 315])

    // Sam moves Wren on her turn: one write, and one list of the map with her there, from one window.
    expect(hub.say(`gm:${wid}`, 'token-move', { pin: 'test-t-wren', to: [595, 175], uid: 'u-sam', n: 'test-yes-1' })).toBe(2)
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([595, 175])
    await expect.poll(() => mapLists(m).slice(0).filter((x) => String(spotIn(x)) === '595,175').length).toBeGreaterThan(0)
    await master.waitForTimeout(2500)
    expect(await writes(), 'one write').toBe(1)
    const moved = mapLists(m).filter((x) => String(spotIn(x)) === '595,175')
    expect(moved.length, 'one list for the change').toBe(1)
    expect(hub.everything().filter((x) => (x.event === 'token-no' || x.event === 'token-stop') && String(x.payload.n).startsWith('test-')).map((x) => x.payload.n)).toEqual(['test-no-1'])

    // A move made at the master screen: written there, and sent at once by the window keeping the map live.
    await dragOn(master, [595, 175], [595, 245])
    await expect.poll(() => at(page, 'test-t-wren')).toEqual([595, 245])
    await expect.poll(() => mapLists(m).filter((x) => String(spotIn(x)) === '595,245').length).toBe(1)
    await master.waitForTimeout(2000)
    expect(mapLists(m).filter((x) => String(spotIn(x)) === '595,245').length, 'one list for the change').toBe(1)
    expect(await writes()).toBe(2)
    // Every list either window sent since names the foe's health the same way, as the master screen draws it.
    expect([...new Set(mapLists(m).slice(listsFrom).map(health))]).toEqual(['bloodied'])
    expect(new Set(mapLists(m).slice(listsFrom).map((x) => x.from)).size, 'one window sends').toBe(1)

    // The window that kept the map live closes: the other takes over (the Web Lock passes to it), and
    // a try is answered, written and sent once, with the same health word (the master screen follows
    // the session the table screen follows: the same fight).
    const sender = mapLists(m).at(-1)!.from
    const other = sender === 'gm window' ? master : page
    await (sender === 'gm window' ? page : master).close()
    await expect.poll(() => hub.inRoom(`gm:${wid}`)).toBe(1)
    // (the window taking over says this device's claim as it begins: the claim is the device's, unchanged)
    const otherName = sender === 'gm window' ? 'master window' : 'gm window'
    await expect.poll(() => hostWords(m).filter((x) => x.from === otherName).length, { timeout: 10_000 }).toBe(1)
    expect(hub.say(`gm:${wid}`, 'token-move', { pin: 'test-t-wren', to: [595, 315], uid: 'u-sam', n: 'test-yes-2' })).toBe(1)
    await expect.poll(() => at(other, 'test-t-wren'), { timeout: 15_000 }).toEqual([595, 315])
    await expect.poll(() => mapLists(m).filter((x) => String(spotIn(x)) === '595,315').length).toBe(1)
    const last = mapLists(m).filter((x) => String(spotIn(x)) === '595,315')[0]
    expect(last.from).not.toBe(sender)
    expect(health(last)).toBe('bloodied')
    await other.waitForTimeout(1500)
    expect(mapLists(m).filter((x) => String(spotIn(x)) === '595,315').length).toBe(1)
    void w
  } finally {
    await made?.context.close()
  }
})

test('the master screen opened late asks for the lines and shapes made before, and has them; only the window keeping the map live answers a catch-up, and a late phone gets the whole list from the master screen alone', async ({ browser }) => {
  test.setTimeout(240_000)
  let made: Made | undefined
  let other: BrowserContext | undefined
  try {
    made = await gmShowing(browser, { name: 'Test catch up', drawing: WALLED, pins: [{ id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' }] })
    const m = made
    const { page, hub, wid, mapId } = m
    await patchRecord(page, 'maps', mapId, { grid: { size: 70, x: 0, y: 0, lines: false } })
    // Sam draws a marker line and puts down a shape before the master screen opens: the GM's window has them.
    await expect.poll(() => hub.inRoom(`members:${wid}`)).toBeGreaterThan(0)
    hub.say(`members:${wid}`, 'draw', { id: 'test-sam-early', mapId, pen: 'marker', way: 'free', points: [[175, 100], [175, 600]], done: true, uid: 'u-sam' })
    hub.say(`members:${wid}`, 'shape', { id: 'test-sam-shape', mapId, kind: 'square', at: [350, 350], size: 140, label: '10 ft', who: 'Wren', uid: 'u-sam' })
    await expect(page.locator('.leaflet-table-drawings-pane path.table-line')).toHaveCount(1)
    await expect(page.locator('path.map-shape')).toHaveCount(1)

    // The master screen opens: it asks once, the GM's window (keeping the map live) answers, and both are on it.
    const { master } = await openMaster(m)
    await expect(lines(master)).toHaveCount(1)
    await expect(master.locator('.master-map path.map-shape')).toHaveCount(1)
    const asked = hub.everything().filter((x) => x.event === 'hello' && x.from === 'master window')
    expect(asked).toHaveLength(1)
    const req = asked[0].payload.req as string
    const answers = (r: string) => hub.everything().filter((x) => x.event === 'drawings' && (x.payload.reqs as string[] | undefined)?.includes(r))
    expect(answers(req).map((x) => x.from)).toEqual(['gm window'])

    // An app's hello while both windows are open: one answer, from the window keeping the map live.
    hub.say(`members:${wid}`, 'hello', { uid: 'u-sam', req: 'test-req-1' })
    await expect.poll(() => answers('test-req-1').length).toBe(1)
    await master.waitForTimeout(3500)
    expect(answers('test-req-1').map((x) => x.from)).toEqual(['gm window'])
    expect(hub.everything().filter((x) => x.event === 'shapes').every((x) => x.from === 'gm window')).toBe(true)

    // The GM's window closes: the master screen takes over, and a phone that opens now gets the whole
    // list from it (Sam's line from before it opened included) and the shape.
    await page.close()
    await expect.poll(() => hostWords(m).filter((x) => x.from === 'master window').length, { timeout: 10_000 }).toBe(1)
    const { context, phone } = await phoneOf(browser, { ...m, page: master })
    other = context
    await expect(phone.locator('.live-map-layer .leaflet-table-drawings-pane path.table-line')).toHaveCount(1, { timeout: 15_000 })
    const phoneAsked = hub.everything().filter((x) => x.event === 'hello' && x.from === 'phone').map((x) => x.payload.req as string)
    expect(phoneAsked.length).toBeGreaterThan(0)
    const toPhone = hub.everything().filter((x) => x.event === 'drawings' && (x.payload.reqs as string[] | undefined)?.some((r) => phoneAsked.includes(r)))
    expect(new Set(toPhone.map((x) => x.from))).toEqual(new Set(['master window']))
    expect(toPhone.flatMap((x) => (x.payload.lines as { id: string }[]).map((l) => l.id))).toContain('test-sam-early')
    const shapesToPhone = hub.everything().filter((x) => x.event === 'shapes' && x.from === 'master window')
    expect(shapesToPhone.length).toBeGreaterThan(0)
    expect(JSON.stringify(shapesToPhone.at(-1)!.payload)).toContain('test-sam-shape')
  } finally {
    await other?.close()
    await made?.context.close()
  }
})

type Box = { x: number; y: number; width: number; height: number }
const overlap = (a: Box, b: Box) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1

/** The master screen's own parts now on screen: each wholly inside the window, and none over another. */
async function laidOut(p: Page, parts: Record<string, string>, why: string) {
  const size = p.viewportSize()!
  const boxes: [string, Box][] = []
  for (const [name, sel] of Object.entries(parts)) {
    const l = p.locator(sel)
    if (!(await l.count())) continue
    const b = await l.first().boundingBox()
    if (!b) continue
    expect(b.x >= -0.5 && b.y >= -0.5 && b.x + b.width <= size.width + 0.5 && b.y + b.height <= size.height + 0.5, `${why}: ${name} inside the window (${JSON.stringify(b)})`).toBe(true)
    boxes.push([name, b])
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i][1], boxes[j][1]), `${why}: ${boxes[i][0]} over ${boxes[j][0]}`).toBe(false)
  return boxes.length
}

/**
 * The words that run past the edge of their own tile: for every tile (`tiles`) inside `within`, each run
 * of words in it is measured as it is drawn, line by line. None is the answer wanted.
 */
async function wordsOutside(p: Page, within: string, tiles: string) {
  return p.locator(within).first().evaluate((root, sel) => {
    const out: string[] = []
    for (const tile of root.querySelectorAll<HTMLElement>(sel)) {
      const box = tile.getBoundingClientRect()
      const walker = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(n)
        for (const r of range.getClientRects()) {
          if (r.width && (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5)) out.push(`“${n.textContent.trim()}” in “${tile.textContent?.trim().slice(0, 40)}”`)
        }
      }
    }
    return out
  }, tiles)
}

test('the dock goes to every edge by its grip and is remembered; nothing overlaps or is cut off on a TV, a laptop and a tablet either way up', async ({ browser }) => {
  test.setTimeout(300_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, {
      name: 'The Glass Barrow',
      drawing: WALLED,
      viewport: { width: 1600, height: 900 },
      pages: [VEX],
      pins: [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-bram', label: 'Bram', position: [595, 175], token: { side: 'pc' }, color: '#81c784' },
        { id: 'test-t-foe', label: 'Enemy 1', position: [315, 385], token: { side: 'foe', fighter: 'c-bandit' }, color: '#e57373' },
      ],
      session: FIGHT_SESSION,
    })
    const { page, wid } = made
    await change(page, 'worlds', wid, { gmScreen: { ...((await getRecord(page, 'worlds', wid))!.gmScreen as object), masterPin: await makePin('2468') } })
    const { master } = await openMaster(made)
    await expect(master.locator('.master-card')).toContainText('Wren’s turn · then Enemy 1')
    await expect(master.locator('.map-token').filter({ hasText: 'Enemy 1' })).toContainText('Bloodied')
    // The shot: a fight on, Wren mid-drag with her distance chip.
    if (SHOTS) {
      await dragOn(master, [595, 105], [455, 105], [[525, 105]], false)
      await master.screenshot({ path: `${SHOTS}/master-screen.png` })
      await master.mouse.up()
      await expect.poll(() => at(page, 'test-t-wren')).toEqual([455, 105])
    }

    // The grip, dragged to each edge: that edge lights up on the way, and the dock goes there.
    const wrap = master.locator('.master-dock-wrap')
    await expect(wrap).toHaveClass(/edge-bottom/)
    const { width: W, height: H } = master.viewportSize()!
    const targets: [string, number, number][] = [
      ['right', W - 8, H / 2],
      ['top', W / 2, 8],
      ['left', 8, H / 2],
      ['bottom', W / 2, H - 8],
    ]
    for (const [edge, x, y] of targets) {
      const g = (await master.locator('.master-dock-grip').boundingBox())!
      await master.mouse.move(g.x + g.width / 2, g.y + g.height / 2)
      await master.mouse.down()
      await master.mouse.move(x, y, { steps: 8 })
      await expect(master.locator(`.master-dock-aim.edge-${edge}`)).toBeVisible()
      await master.mouse.up()
      await expect(wrap).toHaveClass(new RegExp(`edge-${edge}`))
      await expect(master.locator('.master-dock-aim')).toHaveCount(0)
    }
    // A tap on the grip moves it round to the next edge; the GM button goes bottom left while the dock is on the right.
    await master.locator('.master-dock-grip').click()
    await expect(wrap).toHaveClass(/edge-right/)
    await expect(master.locator('.gm-corner')).toHaveClass(/at-bottom-left/)
    // Remembered on this device.
    await master.reload()
    await expect(master.locator('.master-map .leaflet-image-layer')).toBeVisible()
    await expect(master.locator('.master-dock-wrap')).toHaveClass(/edge-right/)
    expect(await master.evaluate(() => localStorage.getItem('atlas.masterDock'))).toBe('right')

    // Every size, every edge: the dock (with Draw's choices beside it), the card and the GM button, then the open corner's panel.
    const parts = { dock: '.master-dock', choices: '.master-dock-options', card: '.master-card', gm: '.gm-corner-button', panel: '.gm-corner-panel', tool: '.gm-corner-tool' }
    for (const [width, height] of [
      [1920, 1080],
      [1366, 768],
      [1024, 768],
      [768, 1024],
    ]) {
      await master.setViewportSize({ width, height })
      await dock(master, 'Draw').click()
      for (const edge of ['bottom', 'right', 'top', 'left']) {
        while (!(await master.locator('.master-dock-wrap').getAttribute('class'))!.includes(`edge-${edge}`)) await master.locator('.master-dock-grip').click()
        await drawn(master)
        expect(await laidOut(master, parts, `${width}×${height}, dock ${edge}, Draw`)).toBe(4)
        for (const b of await master.locator('.master-dock-button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(64)
      }
      await dock(master, 'Move').click()
      await master.locator('.gm-corner-button').click()
      await typePin(master, '2468')
      for (const edge of ['bottom', 'right', 'top', 'left']) {
        while (!(await master.locator('.master-dock-wrap').getAttribute('class'))!.includes(`edge-${edge}`)) await master.locator('.master-dock-grip').click()
        await drawn(master)
        expect(await laidOut(master, parts, `${width}×${height}, dock ${edge}, the corner open`)).toBe(4)
        expect(await wordsOutside(master, '.gm-corner-panel', '.gm-corner-row, header'), `${width}×${height}, dock ${edge}: words past the edge of their tile in the open corner`).toEqual([])
      }
      // A corner tool in use: its bar in place of the panel.
      await row(master, 'Reveal tokens here').click()
      for (const edge of ['bottom', 'right', 'top', 'left']) {
        while (!(await master.locator('.master-dock-wrap').getAttribute('class'))!.includes(`edge-${edge}`)) await master.locator('.master-dock-grip').click()
        await drawn(master)
        expect(await laidOut(master, parts, `${width}×${height}, dock ${edge}, a corner tool`)).toBe(4)
        expect(await wordsOutside(master, '.master-screen', '.gm-corner-tool'), `${width}×${height}, dock ${edge}: words past the edge of a corner tool’s bar`).toEqual([])
      }
      await master.locator('.gm-corner-tool').getByRole('button', { name: 'Done' }).click()
      await master.locator('.gm-corner-panel').getByRole('button', { name: 'Lock' }).click()
    }
    // On a phone, locked: every button on the screen with nothing over it, and whose turn it is said whole.
    await master.setViewportSize({ width: 390, height: 844 })
    for (const edge of ['bottom', 'top']) {
      while (!(await master.locator('.master-dock-wrap').getAttribute('class'))!.includes(`edge-${edge}`)) await master.locator('.master-dock-grip').click()
      await drawn(master)
      expect(await laidOut(master, { dock: '.master-dock', card: '.master-card', gm: '.gm-corner-button' }, `390×844, dock ${edge}`)).toBe(3)
      const cut = await master.locator('.master-card-turn, .master-card-turn *').evaluateAll((els) => els.filter((e) => e instanceof HTMLElement && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map((e) => e.textContent))
      expect(cut, `dock ${edge}`).toEqual([])
    }
  } finally {
    await made?.context.close()
  }
})

test('a player’s device at the master screen’s address gets one line, and a worldbuilding world offers no touchscreen and its address gets one line too; a GM’s world opens it from the one Table screen button with “Usable with a touchscreen” ticked, and from the Toolbox', async ({ browser }) => {
  test.setTimeout(180_000)
  let made: Made | undefined
  try {
    made = await gmShowing(browser, { name: 'Test offers', drawing: WALLED, pins: [{ id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' }] })
    const { page, w, context, wid } = made
    // One Table screen button while showing something, with the tick beside it; no second button.
    const banner = page.locator('.showing-banner')
    const button = banner.getByRole('link', { name: /table screen/i })
    await expect(button).toHaveCount(1)
    await expect(banner.getByRole('link', { name: /master screen/i })).toHaveCount(0)
    await expect(button).toHaveAttribute('href', w.replace(/^\/w\//, '/screen/'))
    await banner.getByRole('checkbox', { name: 'Usable with a touchscreen' }).check()
    await expect(button).toHaveAttribute('href', w.replace(/^\/w\//, '/master/'))
    await expect(button).toHaveAttribute('target', '_blank')
    // A click opens it in a window of its own, at its own address, which doesn't share this tab's live session.
    const [win] = await Promise.all([context.waitForEvent('page'), button.click()])
    await win.waitForURL(/\/master\//)
    expect(new URL(win.url()).pathname).toBe(w.replace(/^\/w\//, '/master/'))
    expect(await win.evaluate(() => window.opener)).toBeNull()
    expect(await win.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('codex.liveSession')))).toEqual([])
    await expect(win).toHaveTitle(/^Table screen · usable with a touchscreen · /)
    // Nothing on it turns the tick off or on (nobody at the table can).
    await expect(win.getByText('Usable with a touchscreen', { exact: true })).toHaveCount(0)
    await win.close()
    await expect(page).toHaveURL(new RegExp(`${w}/maps/`))
    await page.goto(`${w}/more`)
    const toolbox = page.locator('.toolbox-open[data-id="screen"]')
    await expect(page.locator('.toolbox-card[data-screen="screen"]')).toContainText('Table screen')
    await expect(toolbox).toHaveAttribute('href', w.replace(/^\/w\//, '/master/'))
    await expect(page.locator('[data-id="master"], .toolbox-card[data-screen="master"]')).toHaveCount(0)

    // A player's copy of a world on this device: one calm line, nothing else of the world.
    await putBack(page, 'worlds', [
      [
        'member-mastertest',
        { id: 'member-mastertest', name: 'Their world', createdAt: 1, updatedAt: 1, shared: { memberOf: 'feedc0de-3333-4333-8333-333333333333', fetchedAt: Date.now(), me: 'u-sam', members: [], claims: [], notes: [], questions: [] }, showing: { id: 's', kind: 'image', title: 'The Glass Barrow', assetId: 'x', mapId: 'y', live: true, at: Date.now() } } as Row,
      ],
    ])
    const other = await context.newPage()
    await other.goto('/master/member-mastertest')
    await expect(other.locator('.master-away')).toHaveText('The table screen with touch on opens from your GM’s own app.')
    await expect(other.locator('.master-map, .gm-corner-button, .master-dock, .leaflet-container')).toHaveCount(0)
    expect((await other.locator('body').innerText()).trim()).toBe('The table screen with touch on opens from your GM’s own app.')
    await putBack(page, 'worlds', [['member-mastertest', null]])

    // A worldbuilding world (no campaign), with the tick still on for this device: no Table screen in
    // the Toolbox, and no tick anywhere.
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Test setting')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const b = new URL(page.url()).pathname.match(/^\/w\/[^/]+/)![0]
    expect(b).not.toBe(w)
    await page.goto(`${b}/more`)
    await expect(page.getByRole('heading').first()).toBeVisible()
    await expect(page.getByText('Master screen', { exact: false })).toHaveCount(0)
    await expect(page.locator('[data-id="screen"], .toolbox-card[data-screen="screen"]')).toHaveCount(0)
    await expect(page.getByText('Usable with a touchscreen')).toHaveCount(0)
    // Its address typed in: the one line a player's device gets, in words of its own, never the screen.
    const typed = await context.newPage()
    await typed.goto(b.replace(/^\/w\//, '/master/'))
    await expect(typed.locator('.master-away')).toHaveText('The table screen with touch on is for a world with a game in it.')
    await typed.waitForTimeout(800)
    await expect(typed.locator('.master-screen, .master-map, .gm-corner-button, .master-dock, .leaflet-container')).toHaveCount(0)
    expect((await typed.locator('body').innerText()).trim()).toBe('The table screen with touch on is for a world with a game in it.')
    await typed.close()
    void wid
  } finally {
    await made?.context.close()
  }
})
