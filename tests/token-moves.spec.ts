import type { BrowserContext, Page } from '@playwright/test'
import { expect, open, test } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'
import type { MapFog, Pin } from '../src/db'
import { moversOf, playersOf } from '../src/mapTokens.ts'
import { fightPlayersSee, judgeMove, listenLimit, MOVE_WHYS, readMove, readNo, readRules, rulesOut, WHY_WORDS, type MoveCase } from '../src/tokenMoves'

/**
 * Players moving their own tokens on a map shown to them (src/tokenMoves.ts), and the map going full
 * screen on a player's own device (src/showing.tsx LiveMapLayer, src/liveMapPlay.tsx), on a laptop.
 *
 * Without a browser: the referee's judging, reason by reason (the map shown and the token players get,
 * the sender among the token's players as the GM's device works them out, never from the try or the
 * pin, Hold still, the turn rule, inside the picture, not under the fog), the snap to the middle of a
 * square, what a try, a "no" and the rules may hold when they arrive, how often one sender is heard,
 * and who may move a token (an approved claim on a player character, nothing kept on the pin).
 *
 * In the app, the GM's side (a pretend cloud says who plays whom; pretend live rooms): Show players
 * sends who may move each player character's token (and the rules), never keeping it on the pin; a
 * try heard in the GM's inbox moves the token to the middle of its square, and every other try is
 * answered in the GM's room with a fixed word; the switches in the Tokens bar; at most ten tries a
 * second from one sender; no full-screen map on the GM's own device.
 *
 * In the app, a player's side (a joined player's copy, pretend live rooms): the shown map opens full
 * screen over where they were, their own token (white outline) drags, waits faint, turns solid when the
 * GM's app says so, springs back with a note when turned down or unanswered, Undo asks to put it back;
 * Hold still and the turn rule stop the drag with a note; the turn chip; Back, the button to go back to
 * it, a new showing opening it again, a banner instead while they're typing, and closing when the GM
 * stops showing. Each test puts back what it changed (the GM's test has a browser profile of its own).
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

// ---------- without a browser ----------

type Point = [number, number]
// A 700 × 700 map with squares of 70; only the left part (x below 500) is uncovered.
const FOG = { on: true, shapes: [{ id: 'f', mode: 'reveal', points: [[0, 0], [0, 500], [700, 500], [700, 0]] }] } as unknown as MapFog
const MAP = { id: 'm', visibility: 'players' as const, width: 700, height: 700, grid: { size: 70, x: 0, y: 0, lines: true }, fog: FOG }
const token = (id: string, side: 'pc' | 'ally' | 'foe', position: Point, more: Partial<Pin> = {}) =>
  ({ id, mapId: 'm', kind: 'point', position, visibility: 'players', token: { side }, ...more }) as Pin
const WREN = token('t-wren', 'pc', [595, 105], { entityId: 'wren' })
const FOE = token('t-foe', 'foe', [105, 245], { entityId: 'wren', token: { side: 'foe', movers: ['u-sam'] } as Pin['token'] })
const PLAYERS = new Map([
  ['wren', ['u-sam']],
  ['bram', ['u-sam']],
  ['isolde', ['u-ash']],
])
const base = (more: Partial<MoveCase> = {}): MoveCase => ({
  map: MAP,
  pin: WREN,
  forPlayers: new Set(['t-wren', 't-foe']),
  players: PLAYERS,
  members: new Set(['u-sam', 'u-ash']),
  rules: undefined,
  move: { uid: 'u-sam', to: [400, 300] },
  ...more,
})
const why = (c: MoveCase) => {
  const v = judgeMove(c)
  return v.ok ? 'ok' : v.why
}

test('the referee moves a token to the middle of a square, and only for one of its players', () => {
  expect(judgeMove(base())).toEqual({ ok: true, at: [385, 315] })
  expect(judgeMove(base({ move: { uid: 'u-sam', to: [100, 100] } }))).toEqual({ ok: true, at: [105, 105] })
  // 1. The map shown (to this player, when it's shown to some only), players can see it, and a token on it players get now.
  expect(why(base({ map: undefined }))).toBe('not-shown')
  expect(why(base({ map: { ...MAP, visibility: 'gm' } }))).toBe('not-shown')
  expect(why(base({ shownTo: ['u-ash'] }))).toBe('not-shown')
  expect(why(base({ shownTo: ['u-sam'] }))).toBe('ok')
  expect(why(base({ pin: undefined }))).toBe('gone')
  expect(why(base({ pin: { ...WREN, mapId: 'other' } }))).toBe('gone')
  expect(why(base({ pin: { ...WREN, token: undefined } }))).toBe('gone')
  expect(why(base({ forPlayers: new Set(['t-foe']) }))).toBe('gone')
  expect(why(base({ pin: { ...WREN, visibility: 'gm' } }))).toBe('gone')
  expect(why(base({ pin: { ...WREN, position: [595, 600] } }))).toBe('gone')
  // 2. One of its players, as this device works them out, and a member of the world.
  expect(why(base({ move: { uid: 'u-ash', to: [400, 300] } }))).toBe('not-yours')
  expect(why(base({ members: new Set(['u-ash']) }))).toBe('not-yours')
  expect(why(base({ players: new Map() }))).toBe('not-yours')
  // Who may move a token is never read from the pin: an early test build's list on a foe counts for nothing.
  expect(why(base({ pin: FOE, move: { uid: 'u-sam', to: [100, 100] } }))).toBe('not-yours')
  // 3. Hold still.
  expect(why(base({ rules: { hold: true } }))).toBe('hold')
  // 4. In a fight, only on a turn of a character the sender plays (with or without a token), unless the GM turned that off.
  const fight = (activeId?: string) => ({
    activeId,
    combatants: [
      { id: 'c-foe', name: 'Bandit', init: 18, side: 'foe' as const, conditions: [] },
      { id: 'c-wren', name: 'Wren', init: 15, side: 'pc' as const, conditions: [], entityId: 'wren' },
      { id: 'c-bram', name: 'Bram', init: 12, side: 'pc' as const, conditions: [], entityId: 'bram' },
      { id: 'c-isolde', name: 'Isolde', init: 9, side: 'pc' as const, conditions: [], entityId: 'isolde' },
    ],
  })
  expect(why(base({ fight: fight('c-foe') }))).toBe('turn')
  expect(why(base({ fight: fight('c-isolde') }))).toBe('turn')
  expect(why(base({ fight: fight('c-wren') }))).toBe('ok')
  expect(why(base({ fight: fight('c-bram') }))).toBe('ok')
  expect(why(base({ fight: fight(undefined) }))).toBe('ok')
  expect(why(base({ fight: fight('c-foe'), rules: { anyTurn: true } }))).toBe('ok')
  // Hold still comes first.
  expect(why(base({ fight: fight('c-wren'), rules: { hold: true } }))).toBe('hold')
  // 5. Inside the picture.
  expect(why(base({ move: { uid: 'u-sam', to: [-1, 100] } }))).toBe('outside')
  expect(why(base({ move: { uid: 'u-sam', to: [100, 701] } }))).toBe('outside')
  expect(why(base({ move: { uid: 'u-sam', to: [Number.NaN, 100] } }))).toBe('outside')
  // 6. Not under the fog, where it stands once snapped (x 499 is the square whose middle is 525).
  expect(why(base({ move: { uid: 'u-sam', to: [300, 600] } }))).toBe('fog')
  expect(why(base({ move: { uid: 'u-sam', to: [300, 499] } }))).toBe('fog')
  expect(why(base({ map: { ...MAP, fog: { ...FOG, on: false } }, move: { uid: 'u-sam', to: [300, 600] } }))).toBe('ok')
  // Every reason has its sentence, and so has a try that never got an answer.
  for (const w of [...MOVE_WHYS, 'no-answer', 'other'] as const) expect(WHY_WORDS[w]).toMatch(/^[A-Z].+\.$/)
  expect(WHY_WORDS.fog).toBe('You can’t go where the map is still covered.')
  expect(WHY_WORDS.turn).toBe('It isn’t your turn.')
  expect(WHY_WORDS['no-answer']).toBe('That didn’t reach your GM. Their map may not be open right now.')
})

test('the turn rule is judged only on the fight players are told about', () => {
  const combatants = [
    { id: 'c-foe', name: 'Bandit', init: 18, side: 'foe', conditions: [] },
    { id: 'c-wren', name: 'Wren', init: 12, side: 'pc', conditions: [], entityId: 'wren' },
  ]
  const world = { id: 'w' }
  const session = (more: object = {}, combat: object = {}) => ({ worldId: 'w', lectern: { sceneText: '', presentIds: [], rolls: [], timers: [], combat: { round: 1, activeId: 'c-foe', combatants, ...combat }, ...more } }) as unknown as Parameters<typeof fightPlayersSee>[0]
  // The live session's fight, on the foe's turn: not Wren's to move.
  const fight = fightPlayersSee(session(), world)
  expect(fight?.activeId).toBe('c-foe')
  expect(why(base({ fight }))).toBe('turn')
  // Players are told of no fight: no live session, its Lectern shares nothing, the curtain is down,
  // another world's session, a fight not started, or no one left standing. Then a move is a move.
  for (const none of [
    fightPlayersSee(undefined, world),
    fightPlayersSee(session({ share: { off: true } }), world),
    fightPlayersSee(session(), { id: 'w', screen: { curtain: true } } as Parameters<typeof fightPlayersSee>[1]),
    fightPlayersSee(session(), { id: 'other' }),
    fightPlayersSee(session({}, { activeId: undefined }), world),
    fightPlayersSee(session({}, { combatants: combatants.map((c) => ({ ...c, defeated: true })) }), world),
  ]) {
    expect(none).toBeUndefined()
    expect(why(base({ fight: none }))).toBe('ok')
  }
  // (hiding names or conditions still tells them of the fight)
  expect(fightPlayersSee(session({ share: { hideNames: true } }), world)?.activeId).toBe('c-foe')
})

test('a try, a “no” and the rules are read field by field, and one sender is heard at most ten times a second', () => {
  const ok = { pin: 't-wren', to: [400, 300], uid: 'u-sam', n: 'n1' }
  // Anything else in the message is left behind (it can't say who may move the token).
  expect(readMove({ ...ok, movers: ['u-ash'], why: 'x' })).toEqual(ok)
  for (const bad of [null, 'move', { ...ok, to: [1] }, { ...ok, to: ['1', 2] }, { ...ok, to: [Infinity, 1] }, { ...ok, to: [1e9, 1] }, { ...ok, pin: 'x'.repeat(81) }, { ...ok, uid: 'x'.repeat(65) }, { ...ok, n: undefined }, { ...ok, uid: 42 }])
    expect(readMove(bad), JSON.stringify(bad)).toBeUndefined()
  expect(readNo({ n: 'n1', why: 'fog' })).toEqual({ n: 'n1', why: 'fog' })
  expect(readNo({ n: 'n1', why: '<b>Ha</b>' })).toEqual({ n: 'n1', why: 'other' })
  expect(readNo({ why: 'fog' })).toBeUndefined()
  expect(readRules({ hold: true, turns: 'yes', extra: 1 })).toEqual({ hold: true })
  expect(readRules({ turns: true })).toEqual({ turns: true })
  expect(readRules(undefined)).toBeUndefined()
  expect(readRules([true])).toBeUndefined()
  // "In a fight, only on their own turn" starts on; Hold still starts off.
  expect(rulesOut(undefined)).toEqual({ turns: true })
  expect(rulesOut({ hold: true, anyTurn: true })).toEqual({ hold: true })
  const hear = listenLimit(10, 40, 1000)
  expect(Array.from({ length: 15 }, () => hear('u-sam', 1000)).filter(Boolean)).toHaveLength(10)
  expect(hear('u-ash', 1000)).toBe(true)
  expect(hear('u-sam', 2001)).toBe(true)
  const all = listenLimit(10, 12, 1000)
  expect(Array.from({ length: 15 }, (_, i) => all(`u-${i}`, 5)).filter(Boolean)).toHaveLength(12)
})

test('who may move a token: the players of a player character, by an approved claim, never anything kept on the pin', () => {
  const players = playersOf([
    { entityId: 'wren', userId: 'u-sam' },
    { entityId: 'wren', userId: 'u-sam' },
    { entityId: 'bram', userId: 'u-ash', pending: true },
    { entityId: 'isolde', userId: 'u-jo', approved: false },
    { entityId: 'tamsin', userId: 'u-kit', approved: true },
  ])
  expect([...players]).toEqual([
    ['wren', ['u-sam']],
    ['tamsin', ['u-kit']],
  ])
  expect(moversOf(WREN, players)).toEqual(['u-sam'])
  expect(moversOf({ ...WREN, entityId: undefined }, players)).toEqual([])
  expect(moversOf(FOE, players)).toEqual([])
  expect(moversOf({ ...WREN, entityId: 'bram' }, players)).toEqual([])
  expect(moversOf(WREN, undefined)).toEqual([])
})

// ---------- in the app: the GM's side ----------

type Sent = { id: string; label: string; position?: Point; token?: { side: string; movers?: string[] } }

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

test('the GM’s app is the referee: a player’s try moves their own token, any other try gets a fixed word back', async ({ browser }) => {
  test.setTimeout(180_000)
  let context: BrowserContext | undefined
  try {
    context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
    await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const page = await context.newPage()
    const gm = await fakeRealtime(page)
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Test token moves')
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = new URL(page.url()).pathname.match(/^\/w\/[^/]+/)![0]
    const worldRow = (await readAll<Row>(page, 'worlds'))[0]
    const wid = worldRow.id
    state.worldId = wid
    const now = Date.now()
    const wren = { id: 'test-wren', worldId: wid, type: 'pc', name: 'Wren', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'HP', value: '21' }], createdAt: now, updatedAt: now }
    // Isolde: a player character still GM only, that Ash will play (claimed once the map is up).
    const isolde = { ...wren, id: 'test-isolde', name: 'Isolde', visibility: 'gm', fields: [] }
    await putRows(page, 'entities', [wren, isolde])
    // A campaign, so the game tools (Tokens among them) are there.
    await putRows(page, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    // Sam plays Wren (approved); Ash has joined too, and plays no one here.
    state.world_members.push(
      { world_id: wid, user_id: 'u-sam', display_name: 'Sam', role: 'player', created_at: '2026-12-01T10:00:00Z' },
      { world_id: wid, user_id: 'u-ash', display_name: 'Ash', role: 'player', created_at: '2026-12-01T10:00:00Z' },
    )
    state.character_claims.push({ world_id: wid, entity_id: wren.id, user_id: 'u-sam', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' })

    // A 700 × 700 battle map with squares of 70, players can see it, and two tokens on it.
    await open(page, `${w}/maps`)
    await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: 'Test barrow.png', mimeType: 'image/png', buffer: Buffer.from(await picture(page, 700, 700), 'base64') })
    await page.waitForURL(/\/maps\/[^/]+$/)
    const map = (await readAll<Row & { name: string }>(page, 'maps')).find((m) => m.name === 'Test barrow')!
    await patchRecord(page, 'maps', map.id, { visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true } })
    const pin = (id: string, label: string, position: Point, token: object, more: object = {}) => ({ id, worldId: wid, mapId: map.id, label, kind: 'point', position, color: '#4fc3f7', visibility: 'players', note: '', token, ...more })
    await putRows(page, 'pins', [
      pin('test-t-wren', 'Wren', [595, 105], { side: 'pc' }, { entityId: wren.id }),
      // A foe that an early test build marked as Sam's to move: that counts for nothing.
      pin('test-t-foe', 'Enemy 1', [105, 595], { side: 'foe', movers: ['u-sam'] }, { color: '#e57373' }),
      // (a character whose page is GM only is "Ally 1" on its pin, as playersName writes it: the pin reaches strangers too)
      pin('test-t-isolde', 'Ally 1', [595, 385], { side: 'pc' }, { entityId: isolde.id, color: '#81c784' }),
    ])
    await open(page, `${w}/maps/${map.id}`)
    await page.locator('.map-tools').getByRole('button', { name: 'Show players' }).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()

    // Show players: who may move each token goes out with it (Sam, for Wren alone), and the rules.
    const lastMap = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}`).at(-1)?.payload
    const sentPins = () => (lastMap()?.pins as Sent[] | undefined)?.map((x) => [x.label, x.token?.movers ?? null, x.position]).sort()
    await expect.poll(sentPins, { timeout: 20_000 }).toEqual([
      ['Ally 1', null, [595, 385]],
      ['Enemy 1', null, [105, 595]],
      ['Wren', ['u-sam'], [595, 105]],
    ])
    expect(lastMap()?.rules).toEqual({ turns: true })

    // Ash's claim on Isolde is approved while the map is up; the GM shows it again: who plays whom is
    // asked again, so Ash may move her token, and the members' live link names her (never her pin).
    state.character_claims.push({ world_id: wid, entity_id: isolde.id, user_id: 'u-ash', player_notes: '', approved: true, claimed_at: '2026-12-01T11:00:00Z' })
    const shown = (await getRecord(page, 'worlds', wid))!.showing as Row
    await patchRecord(page, 'worlds', wid, { showing: { ...shown, id: 'test-shown-again' } })
    await page.evaluate((id) => {
      const bc = new BroadcastChannel('x-storagemutated-1')
      bc.postMessage({ 'idb://ttrpg-campaign-manager/worlds/': { from: id, to: id, d: 1, l: null, r: null } })
      bc.close()
    }, wid)
    await expect.poll(sentPins, { timeout: 20_000 }).toEqual([
      ['Enemy 1', null, [105, 595]],
      ['Isolde', ['u-ash'], [595, 385]],
      ['Wren', ['u-sam'], [595, 105]],
    ])
    // (her page is GM only: no page id goes with her)
    expect((lastMap()?.pins as (Sent & { entityId?: string })[]).find((x) => x.id === 'test-t-isolde')?.entityId).toBeUndefined()
    expect((await getRecord(page, 'pins', 'test-t-isolde'))!.label).toBe('Ally 1')
    // ... and is never kept on the pin.
    expect((await getRecord(page, 'pins', 'test-t-wren'))!.token).toEqual({ side: 'pc' })
    // No full-screen map on the GM's own device.
    await expect(page.locator('.live-map-layer')).toHaveCount(0)

    await expect.poll(() => [...gm.joined]).toContain(`realtime:gm:${wid}`)
    const tryMove = (n: string, pinId: string, to: Point, uid = 'u-sam', more: object = {}) => gm.say(`gm:${wid}`, 'token-move', { pin: pinId, to, uid, n, ...more })
    const noes = () => gm.sent.filter((x) => x.event === 'token-no').map((x) => [x.topic, x.payload.n, x.payload.why])
    const answered = async (n: string, word: string) => expect.poll(() => noes().filter((x) => x[1] === n)).toEqual([[`realtime:table:${wid}`, n, word]])
    const at = async (id: string) => (await getRecord(page, 'pins', id))!.position

    // Sam moves Wren: to the middle of the square, and the live pins carry it at once.
    await tryMove('t1', 'test-t-wren', [400, 300])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 315])
    await expect.poll(sentPins).toContainEqual(['Wren', ['u-sam'], [385, 315]])
    // No note on the GM's screen for a player's move.
    await expect(page.locator('.undo-toast').filter({ hasText: /moved/ })).toHaveCount(0)

    // Anyone else's try gets one of the fixed words back, in the GM's room only, and moves nothing.
    await tryMove('t2', 'test-t-wren', [100, 100], 'u-ash')
    await answered('t2', 'not-yours')
    // Saying who may move it in the try changes nothing either.
    await tryMove('t3', 'test-t-wren', [100, 100], 'u-ash', { movers: ['u-ash'] })
    await answered('t3', 'not-yours')
    // The foe's old list on the pin counts for nothing.
    await tryMove('t4', 'test-t-foe', [300, 300])
    await answered('t4', 'not-yours')
    await tryMove('t5', 'test-t-wren', [-10, 300])
    await answered('t5', 'outside')
    await tryMove('t6', 'no-such-token', [100, 100])
    await answered('t6', 'gone')
    // Only the left part uncovered: not into the fog.
    const fogged = await patchRecord(page, 'maps', map.id, { fog: { on: true, shapes: [{ id: 'test-fog', mode: 'reveal', points: [[0, 0], [0, 500], [700, 500], [700, 0]] }] } })
    await tryMove('t7', 'test-t-wren', [300, 600])
    await answered('t7', 'fog')
    expect(await at('test-t-wren')).toEqual([385, 315])
    expect(JSON.stringify(gm.sent.filter((x) => x.event === 'token-no').map((x) => x.payload))).not.toMatch(/u-ash|u-sam|movers/)

    // The switches in the Tokens bar: Hold still (off to start with) and "only on their own turn" (on).
    await page.locator('.map-tools').getByRole('button', { name: 'Tokens' }).click()
    const hold = page.locator('.tokens-bar').getByRole('switch', { name: 'Hold still' })
    const turns = page.locator('.tokens-bar').getByRole('switch', { name: 'In a fight, only on their own turn' })
    await expect(hold).toHaveAttribute('aria-checked', 'false')
    await expect(turns).toHaveAttribute('aria-checked', 'true')
    await hold.click()
    await expect(hold).toHaveAttribute('aria-checked', 'true')
    expect(((await getRecord(page, 'worlds', wid))!.gmScreen as { tokenRules?: object }).tokenRules).toEqual({ hold: true })
    await expect.poll(() => lastMap()?.rules).toEqual({ hold: true, turns: true })
    await tryMove('t8', 'test-t-wren', [400, 100])
    await answered('t8', 'hold')
    await hold.click()
    await expect.poll(() => lastMap()?.rules).toEqual({ turns: true })

    // A fight in the session the GM is live with, on the foe's turn.
    const campaignId = 'test-campaign'
    const fight = (activeId: string) => ({
      round: 1,
      activeId,
      combatants: [
        { id: 'c-foe', name: 'Bandit', init: 18, side: 'foe', conditions: [] },
        { id: 'c-wren', name: 'Wren', init: 12, side: 'pc', conditions: [], entityId: wren.id },
      ],
    })
    const session = { id: 'test-fight', worldId: wid, campaignId, number: 99, title: 'Test fight', date: '', notes: '', recap: '', visibility: 'gm', entityIds: [], recordings: [], startedAt: now, lectern: { sceneText: '', presentIds: [], rolls: [], timers: [], combat: fight('c-foe') } }
    await putRows(page, 'sessions', [session])
    // Not live yet (only in hand): players are told of no fight, so it isn't anyone's turn for them.
    await tryMove('t9a', 'test-t-wren', [400, 100])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 105])
    await page.evaluate(([w, s]) => sessionStorage.setItem(`codex.liveSession.${w}`, s), [wid, session.id])
    await tryMove('t9', 'test-t-wren', [400, 300])
    await answered('t9', 'turn')
    // The Lectern sharing nothing, or the curtain down: no fight for players, so no turn rule either.
    await putRows(page, 'sessions', [{ ...session, lectern: { ...session.lectern, share: { off: true } } }])
    await tryMove('t9b', 'test-t-wren', [400, 300])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 315])
    await putRows(page, 'sessions', [session])
    const curtainUp = await patchRecord(page, 'worlds', wid, { screen: { curtain: true } })
    await tryMove('t9c', 'test-t-wren', [100, 100])
    await expect.poll(() => at('test-t-wren')).toEqual([105, 105])
    await putBack(page, 'worlds', [[wid, curtainUp]])
    await tryMove('t9d', 'test-t-wren', [400, 300])
    await answered('t9d', 'turn')
    // Off: any time.
    await turns.click()
    await expect(turns).toHaveAttribute('aria-checked', 'false')
    expect(((await getRecord(page, 'worlds', wid))!.gmScreen as { tokenRules?: object }).tokenRules).toEqual({ anyTurn: true })
    await expect.poll(() => lastMap()?.rules).toEqual({})
    await tryMove('t10', 'test-t-wren', [400, 100])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 105])
    // On again, and Wren's turn.
    await turns.click()
    await putRows(page, 'sessions', [{ ...session, lectern: { ...session.lectern, combat: fight('c-wren') } }])
    await tryMove('t11', 'test-t-wren', [400, 300])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 315])
    expect(noes().filter((x) => ['t1', 't9a', 't9b', 't9c', 't10', 't11'].includes(String(x[1])))).toEqual([])

    // Made-up senders are dropped before they count: forty-five of them don't stop Sam's next try, and get no answer.
    await page.waitForTimeout(1100)
    for (let i = 0; i < 45; i++) await tryMove(`x${i}`, 'test-t-wren', [100, 100], `u-made-up-${i}`)
    await tryMove('t12', 'test-t-wren', [100, 300])
    await expect.poll(() => at('test-t-wren')).toEqual([105, 315])
    expect(noes().filter((x) => String(x[1]).startsWith('x'))).toEqual([])

    // Fifteen tries at once from one sender: ten are heard.
    await page.waitForTimeout(1100)
    for (let i = 0; i < 15; i++) await tryMove(`r${i}`, 'test-t-wren', [100, 100], 'u-ash')
    await expect.poll(() => noes().filter((x) => String(x[1]).startsWith('r')).length).toBe(10)
    await page.waitForTimeout(800)
    expect(noes().filter((x) => String(x[1]).startsWith('r'))).toHaveLength(10)
    await putBack(page, 'maps', [[map.id, { ...fogged }]])
  } finally {
    await context?.close()
  }
})

// ---------- in the app: a player's side ----------

const CLOUD = 'feedc0de-2222-4222-8222-222222222222'
const TAIL = '@mfeedc0de'
const COPY = 'member-tokenmoves'
const SHOW = (id: string) => ({ id, kind: 'image', title: 'The Glass Barrow', assetId: `tm-picture${TAIL}`, mapId: `tm-map${TAIL}`, live: true, at: Date.now() })

/** A joined player's copy of a world with a battle map up: Sam plays Wren. */
async function makeCopy(page: Page, base: Row) {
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
  await putBack(page, 'worlds', [[COPY, { ...rest, id: COPY, shared, showing: SHOW('test-show-1'), handouts: [SHOW('test-show-1')] } as Row]])
  await putBack(page, 'maps', [[`tm-map${TAIL}`, { id: `tm-map${TAIL}`, worldId: COPY, name: 'The Glass Barrow', imageId: `tm-picture${TAIL}`, width: 700, height: 700, visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true }, createdAt: now }]])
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
    await putBack(page, 'maps', [[`tm-map${TAIL}`, null]])
    await putBack(page, 'entities', [[`tm-wren${TAIL}`, null]])
    await putBack(page, 'assets', [[`tm-picture${TAIL}`, null]])
  }
}

/** A new showing, saved as the GM's copy arriving would save it (and Dexie in another tab says so). */
async function showNow(page: Page, showing: Row | null) {
  await patchRecord(page, 'worlds', COPY, { showing })
  await page.evaluate((id) => {
    const one = { from: id, to: id, d: 1, l: null, r: null }
    const bc = new BroadcastChannel('x-storagemutated-1')
    bc.postMessage({ 'idb://ttrpg-campaign-manager/worlds/': one })
    bc.close()
  }, COPY)
}

/** Where a spot on the map ([y up from the bottom, x], map units) is on the screen. */
async function onScreen(page: Page, [y, x]: Point) {
  const box = (await page.locator('.live-map-layer .leaflet-image-layer').first().boundingBox())!
  return { x: box.x + (x / 700) * box.width, y: box.y + ((700 - y) / 700) * box.height }
}

async function drag(page: Page, from: Point, to: Point) {
  const a = await onScreen(page, from)
  const b = await onScreen(page, to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 })
  await page.mouse.move(b.x, b.y, { steps: 5 })
  await page.mouse.up()
}

test('on a player’s own device a shown map opens full screen, and they move their own token through the GM’s app', async ({ page, world }) => {
  test.setTimeout(150_000)
  await offline(page)
  const rt = await fakeRealtime(page)
  // A try goes to the GM's inbox over a plain web request: kept here, and taken (or not).
  const posted: { topic: string; event: string; payload: Record<string, unknown> }[] = []
  let take = true
  await page.route(/\/realtime\/v1\/api\/broadcast\//, async (r) => {
    const m = new URL(r.request().url()).pathname.match(/broadcast\/([^/]+)\/events\/([^/]+)$/)
    posted.push({ topic: decodeURIComponent(m?.[1] ?? ''), event: decodeURIComponent(m?.[2] ?? ''), payload: r.request().postDataJSON() })
    await r.fulfill({ status: take ? 202 : 500, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/')
  const remove = await makeCopy(page, world.world as Row)
  try {
    await open(page, `/w/${COPY}`)
    // Straight to the map, full screen: Back, its title as players know it, and Live.
    const layer = page.locator('.live-map-layer')
    await expect(layer).toBeVisible()
    // A box of its own for a screen reader, with the focus on Back.
    await expect(page.getByRole('dialog', { name: 'Map: The Glass Barrow' })).toBeVisible()
    await expect(layer.getByRole('heading', { name: 'The Glass Barrow' })).toBeVisible()
    await expect(layer.getByRole('button', { name: 'Back' })).toBeVisible()
    await expect(layer.getByRole('button', { name: 'Back' })).toBeFocused()
    await expect(layer.locator('.live-map-live')).toHaveText('Live')
    await expect(layer.locator('.live-picture')).toBeVisible()
    const box = (await layer.boundingBox())!
    expect(box.width).toBe(1366)
    expect(box.height).toBe(860)

    // The GM's app says what's on the map, and who may move what: Wren is Sam's.
    await expect.poll(() => [...rt.joined]).toContain(`realtime:table:${CLOUD}`)
    const pins = (wren: Point, rules: object = { turns: true }) =>
      rt.say(`table:${CLOUD}`, 'map', {
        asset: 'tm-picture',
        v: 1,
        rules,
        pins: [
          { id: 'tm-t-wren', label: 'Wren', kind: 'point', position: wren, color: '#4fc3f7', token: { side: 'pc', movers: ['u-sam'] }, entityId: 'tm-wren' },
          { id: 'tm-t-isolde', label: 'Isolde', kind: 'point', position: [595, 245], color: '#81c784', token: { side: 'pc', movers: ['u-ash'] } },
          { id: 'tm-t-foe', label: 'Enemy 1', kind: 'point', position: [105, 595], color: '#e57373', token: { side: 'foe' } },
        ],
      })
    pins([595, 105])
    await expect(layer.locator('.map-token')).toHaveCount(3)
    const mine = layer.locator('.map-token.mine')
    await expect(mine).toHaveCount(1)
    await expect(mine.locator('.map-token-name')).toHaveText('Wren')
    // Only their own token takes a drag.
    await expect(layer.locator('.leaflet-marker-draggable')).toHaveCount(1)
    // The strip: their character, the hit points from their own page, and Undo (nothing to undo yet).
    const strip = layer.locator('.play-strip')
    await expect(strip).toContainText('Wren')
    await expect(strip.locator('.you-hp')).toHaveText('21 of 27')
    const undo = strip.getByRole('button', { name: 'Undo' })
    await expect(undo).toBeDisabled()
    await expect(layer.locator('.turn-chip')).toHaveCount(0)

    // A drag: it stands there at once, faint, and the try goes to the GM's inbox, already in the middle of its square.
    const moves = () => posted.filter((x) => x.event === 'token-move')
    await drag(page, [595, 105], [385, 315])
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(1)
    await expect.poll(() => moves().length).toBe(1)
    expect(moves()[0]).toMatchObject({ topic: `gm:${CLOUD}`, payload: { pin: 'tm-t-wren', to: [385, 315], uid: 'u-sam' } })
    expect(Object.keys(moves()[0].payload).sort()).toEqual(['n', 'pin', 'to', 'uid'])
    // The GM's app moved it: solid again, and Undo can put it back.
    pins([385, 315])
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    await expect(undo).toBeEnabled()
    // Undo asks the same way, to where it stood before.
    await undo.click()
    await expect.poll(() => moves().length).toBe(2)
    expect(moves()[1].payload).toMatchObject({ pin: 'tm-t-wren', to: [595, 105], uid: 'u-sam' })
    pins([595, 105])
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    await expect(undo).toBeDisabled()

    // Turned down: back where it was, with the reason (only the GM's room is believed).
    await drag(page, [595, 105], [385, 595])
    await expect.poll(() => moves().length).toBe(3)
    const n3 = String(moves()[2].payload.n)
    rt.say(`members:${CLOUD}`, 'token-no', { n: n3, why: 'hold' })
    await page.waitForTimeout(400)
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(1)
    rt.say(`table:${CLOUD}`, 'token-no', { n: n3, why: 'fog' })
    await expect(layer.locator('.live-map-note')).toHaveText('You can’t go where the map is still covered.')
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    const back = await onScreen(page, [595, 105])
    const now = (await mine.boundingBox())!
    expect(Math.abs(now.x + now.width / 2 - back.x)).toBeLessThan(4)
    expect(Math.abs(now.y + now.height / 2 - back.y)).toBeLessThan(4)

    // No answer within a few seconds: back, and a note says so.
    await drag(page, [595, 105], [385, 105])
    await expect.poll(() => moves().length).toBe(4)
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(1)
    await expect(layer.locator('.live-map-note')).toHaveText('That didn’t reach your GM. Their map may not be open right now.', { timeout: 8000 })
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    // One that couldn't be sent at all goes back at once.
    take = false
    await drag(page, [595, 105], [385, 105])
    await expect(layer.locator('.live-map-note')).toHaveText('That didn’t reach your GM. Their map may not be open right now.')
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0, { timeout: 3000 })
    take = true

    // Hold still: their token doesn't drag, and the strip says why.
    pins([595, 105], { hold: true, turns: true })
    await expect(strip).toContainText('Your GM is holding tokens still.')
    await expect(layer.locator('.leaflet-marker-draggable')).toHaveCount(0)
    const tries = moves().length
    await drag(page, [595, 105], [385, 105])
    await page.waitForTimeout(500)
    expect(moves()).toHaveLength(tries)

    // A fight: the foe's turn (named as players know it), then Wren's, with Wren's conditions.
    pins([595, 105])
    const table = (turnId: string) =>
      rt.say(`table:${CLOUD}`, 'table', {
        session: { id: 's1', number: 3, title: 'Into the barrow', campaignId: '' },
        combat: {
          round: 2,
          turnId,
          order: [
            { id: 'c-foe', name: 'Enemy 1', side: 'foe', tokens: ['tm-t-foe'] },
            { id: 'c-wren', name: 'Wren Ashdown', side: 'pc', entityId: 'tm-wren', conditions: ['Poisoned'], tokens: ['tm-t-wren'] },
          ],
        },
        sentAt: Date.now(),
      })
    table('c-foe')
    await expect(layer.locator('.turn-chip')).toHaveText('Enemy 1’s turn')
    await expect(layer.locator('.turn-chip')).not.toHaveClass(/yours/)
    await expect(strip).toContainText('You can move on your turn.')
    await expect(strip.locator('.tag')).toHaveText('Poisoned')
    await expect(layer.locator('.leaflet-marker-draggable')).toHaveCount(0)
    table('c-wren')
    await expect(layer.locator('.turn-chip.yours')).toHaveText('Your turn, Wren')
    await expect(layer.locator('.leaflet-marker-draggable')).toHaveCount(1)
    await expect(strip).not.toContainText('You can move on your turn.')

    // Back: where they were, with a way back to the map while it's up; a reload doesn't bring it up again.
    await layer.getByRole('button', { name: 'Back' }).click()
    await expect(layer).toHaveCount(0)
    const reopen = page.locator('.showing-reopen')
    await expect(reopen).toHaveText(/Your GM is showing: The Glass Barrow/)
    await page.reload()
    await expect(reopen).toBeVisible()
    await expect(layer).toHaveCount(0)
    await reopen.click()
    await expect(layer).toBeVisible()
    await layer.getByRole('button', { name: 'Back' }).click()
    await expect(layer).toHaveCount(0)

    // Shown again (a new showing): straight back to it, and the focus goes back where it was when it closes.
    await page.locator('#main-content').focus()
    await showNow(page, SHOW('test-show-2'))
    await expect(layer).toBeVisible()
    await expect(layer.getByRole('button', { name: 'Back' })).toBeFocused()
    // A help tip pinned open: Escape closes the tip first, then the map. (The pins again: the reload forgot them.)
    pins([595, 105])
    await layer.locator('.play-strip .help-button').first().click()
    await expect(layer.locator('.help-bubble')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(layer.locator('.help-bubble')).toHaveCount(0)
    await expect(layer).toBeVisible()
    // Escape is Back too.
    await page.keyboard.press('Escape')
    await expect(layer).toHaveCount(0)
    await expect(page.locator('#main-content')).toBeFocused()

    // Typing when the next one arrives: a banner offers it instead of taking them away.
    await page.keyboard.press('Control+k')
    const search = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
    await expect(search).toBeFocused()
    await search.fill('Wren')
    await showNow(page, SHOW('test-show-3'))
    const banner = page.locator('.map-up-banner')
    await expect(banner).toContainText('Your GM put a map up.')
    await expect(layer).toHaveCount(0)
    await expect(search).toHaveValue('Wren')
    await page.keyboard.press('Escape')
    await banner.getByRole('button', { name: 'Open the map' }).click()
    await expect(layer).toBeVisible()
    await layer.getByRole('button', { name: 'Back' }).click()
    await expect(layer).toHaveCount(0)

    // Later: the banner goes for that showing, and the button brings the map back while it's up.
    await page.keyboard.press('Control+k')
    await search.fill('Wren')
    await showNow(page, SHOW('test-show-4'))
    await expect(banner).toContainText('Your GM put a map up.')
    await page.keyboard.press('Escape')
    await banner.getByRole('button', { name: 'Later' }).click()
    await expect(banner).toHaveCount(0)
    await expect(layer).toHaveCount(0)
    await reopen.click()
    await expect(layer).toBeVisible()

    // The GM stops showing: it closes by itself.
    await showNow(page, null)
    await expect(layer).toHaveCount(0)
    await expect(reopen).toHaveCount(0)
  } finally {
    await page.goto('/').catch(() => {})
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.includes('member-tokenmoves')) localStorage.removeItem(k)
    })
    await remove()
  }
})
