import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, mapTool, open, test } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, type Row } from './lib/records'
import { PORT } from './lib/server'
import type { Combatant, FogShape, LecternState, Pin, Showing, World as WorldRow } from '../src/db'
import { frameFor, seenIn, type Box } from '../src/seenGround'

/**
 * The owner's answers on maps before publishing (questions 6, 7 and 8 of the December 2026 audit), on a
 * laptop unless a test makes a window of its own size:
 *
 *  - 7.1a a map goes back where it was when a pin's card closes, and “Whole map” brings all of it into view;
 *  - 7.2a a map's reveal offers the pins of pages players can already read, and never one of a GM-only
 *    page or one whose words name such a page (a planted name, looked for in everything that is sent);
 *  - 7.3a “Show something…” has a Maps tab: the live map first, the plain picture second;
 *  - 7.4a the note about something shown has “Copy a link”, and no card opens;
 *  - 7.5a Party's view with nobody on the map says so, with a button that puts the party down;
 *  - 8.1a a fight starts before everyone has a number, with a line saying who has none; numbers that come
 *    in before the first Next put the marker back at the top, and later ones leave it;
 *  - 8.2a End fight takes the fallen foes off the map (a character who is down stays), with one Undo, and a
 *    hidden foe's name never goes out on the way there or back;
 *  - 8.3a the GM's own drag of a token has Undo;
 *  - 8.5a “Fill the screen with what's uncovered”: the frame goes by the picture players get, so ground
 *    that is uncovered but dark never moves it;
 *  - 6.1a, 6.2a the map builder's sheet on an upright tablet and a phone, folding when a piece is picked;
 *  - 6.3a a live map on a phone: one slim line, no gap, and the tools down the side when it is turned.
 *
 * Each test in the app makes a world of its own in a browser of its own, so nothing is left behind.
 */

test.skip(({ device }) => device !== 'laptop', 'each test makes its own window, phones and tablets too')

type XY = [number, number]
const W = 1400
const H = 700
/** A picture point (x right, y down) as the map keeps it. */
const pt = ([x, y]: XY): XY => [H - y, x]
const SECRET = 'Zorbleck'

const readAll = <T,>(page: Page, table: string) =>
  page.evaluate(
    (table) =>
      new Promise<unknown[]>((ok, no) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => no(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction(table, 'readonly').objectStore(table).getAll()
          all.onsuccess = () => {
            req.result.close()
            ok(all.result)
          }
        }
      }),
    table,
  ) as Promise<T[]>

const parchment = (p: Page) =>
  p.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const x = c.getContext('2d')!
      x.fillStyle = '#c8b48c'
      x.fillRect(0, 0, w, h)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    },
    [W, H],
  )

const LAPTOP = { viewport: { width: 1366, height: 860 } }
const touch = (width: number, height: number, isMobile = true) => ({ viewport: { width, height }, hasTouch: true, isMobile, deviceScaleFactor: 1 })

/** The GM's side in a browser of its own: a new world with a pretend cloud, one campaign, these pages, and a 1400 × 700 map with these pins. */
async function gmWorld(browser: Browser, name: string, opts: { pages?: Row[]; pins?: (Partial<Pin> & { id: string })[]; map?: object; window?: object; session?: Partial<LecternState>; to?: string } = {}) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', ...(opts.window ?? LAPTOP) })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  await context.addInitScript(() => {
    if (localStorage.getItem('lectern.view') === null) localStorage.setItem('lectern.view', 'panels')
    if (localStorage.getItem('lectern.layout') === null) localStorage.setItem('lectern.layout', 'all')
  })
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
  const wid = worldRow.id
  state.worldId = wid
  const now = Date.now()
  const base = { worldId: wid, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now }
  await putRows(page, 'entities', (opts.pages ?? []).map((x) => ({ ...base, ...x })))
  await putRows(page, 'campaigns', [{ id: 'ma-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
  await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
  if (opts.session)
    await putRows(page, 'sessions', [
      { id: 'ma-session', worldId: wid, campaignId: 'ma-campaign', number: 1, title: 'The bridge', date: '2026-12-01', notes: '', recap: '', entityIds: [], recordings: [], visibility: 'gm', startedAt: now, lectern: { sceneText: '', presentIds: [], rolls: [], combat: { round: 0, combatants: [] }, ...opts.session } },
    ])
  await open(page, `${w}/maps`)
  await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${name}.png`, mimeType: 'image/png', buffer: Buffer.from(await parchment(page), 'base64') })
  await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
  await page.waitForURL(/\/maps\/[^/]+$/)
  const map = (await readAll<Row & { name: string }>(page, 'maps')).find((m) => m.name === name)!
  await patchRecord(page, 'maps', map.id, { visibility: 'players', ...opts.map })
  await putRows(page, 'pins', (opts.pins ?? []).map((x) => ({ worldId: wid, mapId: map.id, kind: 'point', color: '#4fc3f7', visibility: 'players', note: '', label: '', ...x })))
  const path = `${w}/maps/${map.id}`
  await open(page, opts.to ? `${w}${opts.to}` : path)
  return { context, page, gm, wid, w, path, mapId: map.id }
}

/** Runs a test's own world and always closes its browser. */
async function inWorld(browser: Browser, name: string, opts: Parameters<typeof gmWorld>[2], run: (it: Awaited<ReturnType<typeof gmWorld>>) => Promise<void>) {
  let context: BrowserContext | undefined
  try {
    const it = await gmWorld(browser, name, opts)
    context = it.context
    await run(it)
  } finally {
    await context?.close()
  }
}

const picture = async (p: Page) => (await p.locator('.map-page .leaflet-image-layer').first().boundingBox())!
/** The map's picture once it has stopped moving (a drag glides on after the hand lets go). */
const settled = async (p: Page) => {
  for (let i = 0; i < 40; i++) {
    const a = await picture(p)
    await p.waitForTimeout(400)
    if (near(a, await picture(p), 0.5)) break
  }
  return picture(p)
}
const near = (a: { x: number; y: number; width: number }, b: { x: number; y: number; width: number }, by = 3) => Math.abs(a.x - b.x) <= by && Math.abs(a.y - b.y) <= by && Math.abs(a.width - b.width) <= by
const shutNote = async (p: Page) => {
  const x = p.locator('.undo-toast .undo-close')
  if (await x.isVisible()) await x.click()
}
const onMap = async (p: Page, [x, y]: XY) => {
  const b = await picture(p)
  return { x: b.x + (x / W) * b.width, y: b.y + (y / H) * b.height }
}

test('7.1a: the map goes back when a pin’s card closes, a map the GM moved meanwhile stays, and Whole map brings all of it into view', async ({ browser }) => {
  test.setTimeout(300_000)
  await inWorld(browser, 'Test goes back', { pins: [{ id: 'ma-east', label: 'East gate', position: pt([1370, 350]) }] }, async ({ page }) => {
    const start = await picture(page)
    await page.locator('.leaflet-control-zoom-in').click()
    await expect.poll(async () => (await picture(page)).width).toBeGreaterThan(start.width * 1.3)
    // (moved so the pin is just inside the right edge, where its card opens)
    const box = (await page.locator('.map-page .leaflet-container').boundingBox())!
    const mid = box.y + box.height / 2
    const pin = page.locator('.map-pin').first()
    const at = (await pin.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, mid)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + (box.x + box.width - 60 - at.x), mid, { steps: 6 })
    // (held still a moment, so the map doesn't glide on after the hand lets go)
    await page.waitForTimeout(400)
    await page.mouse.up()
    const before = await settled(page)
    await pin.click()
    await expect(page.locator('.pin-details, .map-panel').first()).toBeVisible()
    await expect.poll(async () => near(await picture(page), before)).toBe(false)
    await page.locator('.map-panel').getByRole('button', { name: 'Close' }).first().click()
    await expect.poll(async () => near(await picture(page), before), { timeout: 8000 }).toBe(true)
    // Moved by hand while the card is open: it stays where the GM put it.
    await pin.click()
    await expect.poll(async () => near(await picture(page), before)).toBe(false)
    await settled(page)
    await page.mouse.move(box.x + 300, mid)
    await page.mouse.down()
    await page.mouse.move(box.x + 380, mid + 60, { steps: 6 })
    // (held still a moment, so the map doesn't glide on after the hand lets go)
    await page.waitForTimeout(400)
    await page.mouse.up()
    const moved = await settled(page)
    await page.locator('.map-panel').getByRole('button', { name: 'Close' }).first().click()
    await page.waitForTimeout(900)
    expect(near(await picture(page), before)).toBe(false)
    expect((await picture(page)).width).toBe(moved.width)
    await page.getByRole('button', { name: 'Whole map' }).click()
    await expect.poll(async () => near(await picture(page), start, 6), { timeout: 8000 }).toBe(true)
  })
})

test('7.2a: revealing a map offers the pins of pages players can read, never one of a GM-only page or one that names it, with one Undo; the planted name never goes out', async ({ browser }) => {
  test.setTimeout(300_000)
  await inWorld(
    browser,
    'Test pins with it',
    {
      map: { visibility: 'gm' },
      pages: [
        { id: 'ma-inn', type: 'location', name: 'The Lantern Inn' },
        { id: 'ma-mill', type: 'location', name: 'The Old Mill' },
        { id: 'ma-secret', type: 'npc', name: SECRET, visibility: 'gm' },
      ],
      pins: [
        { id: 'ma-p-inn', entityId: 'ma-inn', position: pt([200, 200]), visibility: 'gm' },
        { id: 'ma-p-secret', entityId: 'ma-secret', position: pt([500, 200]), visibility: 'gm' },
        { id: 'ma-p-names', entityId: 'ma-mill', position: pt([800, 200]), visibility: 'gm', note: `${SECRET} sleeps in the loft.` },
        { id: 'ma-p-some', entityId: 'ma-mill', position: pt([900, 200]), visibility: 'gm', revealedTo: ['u-sam'] },
        // (its note goes out with it and may be a spoiler, so it has a tick of its own, off to start)
        { id: 'ma-p-noted', label: 'The mill race', entityId: 'ma-mill', position: pt([700, 300]), visibility: 'gm', note: 'The sluice is SPOILERJAMMED on purpose.' },
        { id: 'ma-p-gmnote', label: 'The mill yard', entityId: 'ma-mill', position: pt([650, 400]), visibility: 'gm', note: ':::gm\nHIDDENYARD\n:::' },
        { id: 'ma-p-bare', label: 'X', position: pt([1000, 200]), visibility: 'gm' },
      ],
    },
    async ({ page, gm, mapId, w }) => {
      const seen = async () => (await readAll<Pin>(page, 'pins')).filter((p) => p.visibility === 'players').map((p) => p.id).sort()
      await page.locator('.map-toolbar .vis-control').click()
      const ask = page.getByRole('dialog')
      const tick = ask.getByRole('checkbox', { name: 'Also show the 2 pins of pages players can already see' })
      const noted = ask.getByRole('checkbox', { name: /The mill race/ })
      await expect(tick).toBeChecked()
      await expect(ask.locator('.pins-with-map li')).toHaveText(['The mill yard', 'The Lantern Inn'])
      await expect(noted).not.toBeChecked()
      await expect(ask.locator('.pins-noted')).toContainText('“The sluice is SPOILERJAMMED on purpose.”')
      await expect(ask).not.toContainText('HIDDENYARD')
      await ask.getByRole('button', { name: /Reveal/ }).click()
      await expect.poll(async () => (await getRecord(page, 'maps', mapId))!.visibility).toBe('players')
      await expect.poll(seen).toEqual(['ma-p-gmnote', 'ma-p-inn'])
      await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
      await expect.poll(seen).toEqual([])
      expect((await getRecord(page, 'maps', mapId))!.visibility).toBe('gm')
      // Unticked, no pin goes.
      await page.locator('.map-toolbar .vis-control').click()
      await tick.uncheck()
      await ask.getByRole('button', { name: /Reveal/ }).click()
      await expect.poll(async () => (await getRecord(page, 'maps', mapId))!.visibility).toBe('players')
      expect(await seen()).toEqual([])
      // Ticked by itself, only the pin with the note goes, note and all.
      await patchRecord(page, 'maps', mapId, { visibility: 'gm' })
      await open(page, `${w}/maps/${mapId}`)
      await page.locator('.map-toolbar .vis-control').click()
      await tick.uncheck()
      await noted.check()
      await ask.getByRole('button', { name: /Reveal/ }).click()
      await expect.poll(seen).toEqual(['ma-p-noted'])
      await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
      await expect.poll(seen).toEqual([])
      // “Show this map (live)” on a GM-only map asks the same; what then goes to players' screens never has the planted name.
      await patchRecord(page, 'maps', mapId, { visibility: 'gm' })
      await open(page, `${w}/maps/${mapId}`)
      await (await mapTool(page, 'Show this map (live)')).click()
      await expect(tick).toBeChecked()
      await ask.getByRole('button', { name: 'Reveal the map and show it' }).click()
      const pins = () => gm.sent.filter((x) => x.event === 'map' && Array.isArray(x.payload.pins)).at(-1)?.payload.pins as { label: string }[] | undefined
      await expect.poll(() => pins()?.map((p) => p.label).sort(), { timeout: 20_000 }).toEqual(['The Lantern Inn', 'The mill yard'])
      await expect.poll(seen).toEqual(['ma-p-gmnote', 'ma-p-inn'])
      expect(JSON.stringify(gm.sent)).not.toMatch(new RegExp(`${SECRET}|SPOILERJAMMED|HIDDENYARD`))
    },
  )
})

test('7.3a and 7.4a: “Show something…” has the maps, live first and as a plain picture second; the note has Copy a link and no card opens', async ({ browser }) => {
  test.setTimeout(300_000)
  await inWorld(browser, 'Test show maps', { to: '/handouts' }, async ({ page, context, wid, mapId }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const showing = async () => ((await getRecord(page, 'worlds', wid)) as unknown as WorldRow).showing as Showing | null | undefined
    // (on its own screen what to show is open already)
    await page.getByRole('tab', { name: 'Maps' }).click()
    const row = page.locator('.show-map-row, .show-maps li').filter({ hasText: 'Test show maps' }).first()
    await row.getByRole('button', { name: /live$/ }).click()
    await expect.poll(async () => { const s = await showing(); return [s?.live, s?.mapId] }).toEqual([true, mapId])
    const note = page.locator('.undo-toast')
    await expect(note.getByRole('button', { name: 'Copy a link' })).toBeVisible()
    await expect(page.locator('.group-post')).toHaveCount(0)
    await note.getByRole('button', { name: 'Copy a link' }).click()
    await expect(note).toContainText('The link is copied')
    await expect(note.getByRole('button', { name: 'Undo' })).toBeVisible()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('http')
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => !!(await showing())).toBe(false)
    await page.getByRole('tab', { name: 'Maps' }).click()
    await row.getByRole('button', { name: /plain picture/ }).click()
    await expect.poll(async () => { const s = await showing(); return [s?.kind, !!s?.live] }).toEqual(['image', false])
  })
})

test('7.5a: Party’s view with nobody on the map says “Nobody to look through” and puts the party down', async ({ browser }) => {
  test.setTimeout(300_000)
  const fog = { on: true, shapes: [] as FogShape[], uncover: 'party' }
  await inWorld(browser, 'Test nobody', { map: { fog, grid: { size: 70, x: 0, y: 0 } }, pages: [{ id: 'ma-wren', type: 'pc', name: 'Wren' }, { id: 'ma-ash', type: 'pc', name: 'Ash' }] }, async ({ page, mapId }) => {
    await (await mapTool(page, 'What players see')).click()
    const party = page.getByRole('radio', { name: /Party’s view/ }).or(page.getByRole('button', { name: /^Party’s view/ })).first()
    if (!(await page.locator('.nobody-to-look').isVisible())) await party.click()
    const said = page.locator('.nobody-to-look')
    await expect(said).toContainText('Nobody to look through')
    await said.getByRole('button', { name: 'Put the party down' }).click()
    const at = await onMap(page, [700, 350])
    await page.mouse.click(at.x, at.y)
    await expect.poll(async () => (await readAll<Pin>(page, 'pins')).filter((p) => p.mapId === mapId && p.token).length).toBe(2)
    // Back in What players see, with nothing left to say.
    await expect(page.getByRole('heading', { name: 'What players see' })).toBeVisible()
    await expect(said).toHaveCount(0)
  })
})

const man = (id: string, name: string, side: Combatant['side'], more: Partial<Combatant> = {}): Combatant => ({ id, name, init: null, side, hp: 10, maxHp: 10, conditions: [], ...more })

test('8.1a: a fight starts before everyone has a number, says who has none, and until the first Next the marker goes to whoever is highest', async ({ browser }) => {
  test.setTimeout(300_000)
  const combatants = [man('c-gob', 'Goblin', 'foe'), man('c-wren', 'Wren', 'pc'), man('c-ash', 'Ash', 'pc', { init: 3 })]
  await inWorld(browser, 'Test no number', { session: { combat: { round: 0, combatants } }, to: '/s/ma-session/lectern' }, async ({ page }) => {
    const combat = async () => ((await getRecord(page, 'sessions', 'ma-session'))!.lectern as LecternState).combat
    const init = page.locator('#lectern-initiative')
    const line = init.locator('.no-number-line')
    await expect(init).toBeVisible()
    await expect(line).toHaveCount(0)
    await init.getByRole('button', { name: /Start combat/ }).click()
    await expect(line).toContainText('No number yet: Goblin and Wren.')
    expect((await combat()).activeId).toBe('c-ash')
    const box = (name: string) => init.locator('li, .combatant').filter({ hasText: name }).locator('input.init-box').first()
    await box('Wren').fill('17')
    await box('Wren').press('Tab')
    await expect.poll(async () => (await combat()).activeId).toBe('c-wren')
    await expect(line).toContainText('No number yet: Goblin.')
    await init.getByRole('button', { name: /Next turn/ }).click()
    await expect.poll(async () => (await combat()).activeId).toBe('c-ash')
    // After the first Next a late number joins the order and moves nobody's turn.
    await box('Goblin').fill('20')
    await box('Goblin').press('Tab')
    await expect(line).toHaveCount(0)
    expect(await combat()).toMatchObject({ activeId: 'c-ash', round: 1 })
    expect((await combat()).opening).toBeUndefined()
  })
})

test('8.1a on the map: the Tokens panel says who has no number, and that players can still move out of turn until the GM goes live', async ({ browser }) => {
  test.setTimeout(300_000)
  const combatants = [man('c-gob', 'Goblin', 'foe', { init: 12 }), man('c-wren', 'Wren', 'pc')]
  await inWorld(browser, 'Test loose', { session: { combat: { round: 1, activeId: 'c-gob', combatants } }, pins: [{ id: 'ma-t-gob', label: 'Goblin', position: pt([315, 315]), token: { side: 'foe', fighter: 'c-gob' } }] }, async ({ page, wid }) => {
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect.poll(async () => !!((await getRecord(page, 'worlds', wid)) as unknown as WorldRow).showing).toBe(true)
    await shutNote(page)
    await (await mapTool(page, 'Tokens')).click()
    const line = page.locator('.tokens-panel .no-number-line')
    await expect(line).toContainText('No number yet: Wren.')
    await expect(line).toContainText('they can still move out of turn')
    await page.evaluate(([w]) => sessionStorage.setItem(`codex.liveSession.${w}`, 'ma-session'), [wid])
    await page.reload()
    await (await mapTool(page, 'Tokens')).click()
    await expect(line).toContainText('No number yet: Wren.')
    await expect(line).not.toContainText('out of turn')
  })
})

test('8.2a: End fight takes the fallen foes off the map with one Undo; a character who is down stays, and a hidden foe’s name never goes out', async ({ browser }) => {
  test.setTimeout(150_000)
  const combatants = [
    man('c-wren', 'Wren', 'pc', { init: 18, hp: 0, entityId: 'ma-wren' }),
    man('c-a', 'Goblin', 'foe', { init: 12, hp: 0, defeated: true }),
    man('c-b', 'Goblin 2', 'foe', { init: 11 }),
    // (at 0 hit points but never marked defeated, and hidden: the one whose name a gap between the two writes would tell)
    man('c-z', SECRET, 'foe', { init: 9, hp: 0 }),
  ]
  const tok = (id: string, x: number, fighter: string, side: 'pc' | 'foe', more: Partial<Pin> = {}) => ({ id, position: pt([x, 315]), token: { side, fighter }, ...more })
  await inWorld(
    browser,
    'Test the fallen',
    {
      pages: [{ id: 'ma-wren', type: 'pc', name: 'Wren' }],
      session: { combat: { round: 3, activeId: 'c-b', combatants } },
      pins: [
        tok('ma-t-wren', 175, 'c-wren', 'pc', { label: 'Wren', entityId: 'ma-wren' }),
        tok('ma-t-a', 315, 'c-a', 'foe', { label: 'Goblin' }),
        tok('ma-t-b', 455, 'c-b', 'foe', { label: 'Goblin 2' }),
        tok('ma-t-z', 595, 'c-z', 'foe', { label: 'Enemy 1', visibility: 'gm' }),
      ],
    },
    async ({ page, gm, wid, w }) => {
      const tokens = async () => (await readAll<Pin>(page, 'pins')).map((p) => p.id).sort()
      const sent = () => (gm.sent.filter((x) => x.event === 'map' && Array.isArray(x.payload.pins)).at(-1)?.payload.pins as { id: string; token?: { health?: string } }[] | undefined)?.map((p) => `${p.id}:${p.token?.health ?? ''}`).sort()
      await page.evaluate(([w]) => sessionStorage.setItem(`codex.liveSession.${w}`, 'ma-session'), [wid])
      await page.reload()
      await (await mapTool(page, 'Show this map (live)')).click()
      await expect.poll(sent, { timeout: 20_000 }).toEqual(['ma-t-a:down', 'ma-t-b:unhurt', 'ma-t-wren:'])
      await open(page, `${w}/s/ma-session/lectern`)
      await page.locator('#lectern-initiative').getByRole('button', { name: 'End fight' }).click()
      await expect(page.locator('.undo-toast')).toContainText('The 2 fallen foes are off the map.')
      await expect.poll(tokens).toEqual(['ma-t-b', 'ma-t-wren'])
      await expect.poll(sent, { timeout: 20_000 }).toEqual(['ma-t-b:', 'ma-t-wren:'])
      await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
      await expect.poll(tokens).toEqual(['ma-t-a', 'ma-t-b', 'ma-t-wren', 'ma-t-z'])
      await expect.poll(async () => ((await getRecord(page, 'sessions', 'ma-session'))!.lectern as LecternState).combat.combatants.length).toBe(4)
      await expect.poll(sent, { timeout: 20_000 }).toEqual(['ma-t-a:down', 'ma-t-b:unhurt', 'ma-t-wren:'])
      expect(await readAll(page, 'bin')).toHaveLength(0)
      expect((await getRecord(page, 'pins', 'ma-t-z'))!.visibility).toBe('gm')
      // Not on the map, not in the turn order players get, at any point.
      expect(gm.sent.some((x) => x.event === 'table' || JSON.stringify(x.payload).includes('Goblin 2'))).toBe(true)
      expect(JSON.stringify(gm.sent)).not.toContain(SECRET)
    },
  )
})

test('8.3a: the GM’s own drag of a token has Undo; one moved again since stays where it is', async ({ browser }) => {
  test.setTimeout(300_000)
  await inWorld(browser, 'Test my drag', { map: { grid: { size: 70, x: 0, y: 0 } }, pins: [{ id: 'ma-t', label: 'Goblin', position: pt([315, 315]), token: { side: 'foe' } }] }, async ({ page }) => {
    const at = async () => (await getRecord(page, 'pins', 'ma-t'))!.position as XY
    const drag = async (a: XY, b: XY) => {
      const [p, q] = [await onMap(page, a), await onMap(page, b)]
      await page.mouse.move(p.x, p.y)
      await page.mouse.down()
      await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 5 })
      await page.mouse.move(q.x, q.y, { steps: 5 })
      await page.mouse.up()
    }
    await expect(page.locator('.map-token').first()).toBeVisible()
    await drag([315, 315], [595, 315])
    await expect.poll(at).toEqual(pt([595, 315]))
    await expect(page.locator('.undo-toast')).toContainText('“Goblin” moved.')
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(at).toEqual(pt([315, 315]))
    await drag([315, 315], [595, 315])
    await expect(page.locator('.undo-toast')).toContainText('“Goblin” moved.')
    await patchRecord(page, 'pins', 'ma-t', { position: pt([735, 315]) })
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await page.waitForTimeout(500)
    expect(await at()).toEqual(pt([735, 315]))
  })
})

test('8.5a, the sums (no browser): what is seen is only what the picture shows, never the cover or dark ground', () => {
  const w = 20
  const h = 10
  const px = new Uint8ClampedArray(w * h * 4)
  const paint = (x0: number, y0: number, x1: number, y1: number, [r, g, b]: number[]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.set([r, g, b, 255], (y * w + x) * 4)
  }
  paint(0, 0, w, h, [13, 13, 18])
  expect(seenIn(px, w, h)).toBeUndefined()
  // Uncovered but unlit ground is as dark as the cover: it doesn't count.
  paint(14, 6, 19, 9, [4, 5, 10])
  expect(seenIn(px, w, h)).toBeUndefined()
  paint(2, 1, 8, 3, [200, 180, 140])
  const seen: Box = [0.1, 0.1, 0.4, 0.3]
  expect(seenIn(px, w, h)).toEqual(seen)
  // The frame holds what's seen, never leaves the map, and takes in what is drawn on it.
  const f = frameFor(seen, [], 2)!
  expect(f[0] <= 0.1 && f[1] <= 0.1 && f[2] >= 0.4 && f[3] >= 0.3 && f.every((x) => x >= 0 && x <= 1)).toBe(true)
  expect(f[2]).toBeLessThan(0.7)
  expect(frameFor(seen, [[0.8, 0.5]], 2)![2]).toBeGreaterThanOrEqual(0.8)
  // It holds still while it suits, and is the whole map when all of it is seen, or none.
  expect(frameFor([0.12, 0.12, 0.38, 0.3], [], 2, f)).toBe(f)
  expect(frameFor(seen, [], 2, [0, 0, 1, 1])![2]).toBeLessThan(0.7)
  expect(frameFor([0, 0, 1, 1], [], 2)).toBeUndefined()
  expect(frameFor(undefined, [[0.5, 0.5]], 2)).toBeUndefined()
})

const room = (x0: number, y0: number, x1: number, y1: number): FogShape => ({ mode: 'reveal', points: ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[]).map(pt) }) as FogShape

test('8.5a: “Fill the screen with what’s uncovered” brings the table screen in on it, and a room uncovered in the dark moves nothing', async ({ browser }) => {
  test.setTimeout(150_000)
  const near = room(70, 70, 420, 280)
  // Dark, with one light in the near room: the far room, uncovered too, is black on players' screens.
  const fog = { on: true, shapes: [near], light: { level: 'dark', lights: [{ id: 'l1', kind: 'torch', at: pt([245, 175]), bright: 200, dim: 0 }] } }
  await inWorld(browser, 'Test fill it', { map: { fog, grid: { size: 70, x: 0, y: 0 } } }, async ({ page, context, wid, mapId, w }) => {
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect.poll(async () => !!((await getRecord(page, 'worlds', wid)) as unknown as WorldRow).showing).toBe(true)
    const tv = await context.newPage()
    await tv.setViewportSize({ width: 1280, height: 720 })
    await tv.goto(`/screen/${wid}`)
    const shown = tv.locator('.live-map .live-picture, .live-map .leaflet-image-layer').first()
    await expect(shown).toBeVisible({ timeout: 20_000 })
    const box = async () => (await shown.boundingBox())!
    const room_ = (await tv.locator('.live-map').first().boundingBox())!
    await expect.poll(async () => (await box()).width <= room_.width + 2).toBe(true)
    // The switch, on Show players.
    await open(page, `${w}/handouts`)
    await page.getByText('Layouts and what’s on the table screen').click()
    await page.getByRole('checkbox', { name: /Fill the screen with what’s uncovered/ }).click()
    await expect.poll(async () => (await box()).width, { timeout: 20_000 }).toBeGreaterThan(room_.width * 1.5)
    await tv.waitForTimeout(1500)
    const before = await box()
    // The lit room is in view.
    expect(before.x + (105 / W) * before.width).toBeGreaterThanOrEqual(room_.x - 1)
    expect(before.x + (385 / W) * before.width).toBeLessThanOrEqual(room_.x + room_.width + 1)
    // A far room uncovered with no light in it: the picture players get is made again, and the screen holds still.
    const version = async () => ((await getRecord(page, 'maps', mapId))!.fog as { renderedFrom?: string }).renderedFrom
    const was = await version()
    const now = (await getRecord(page, 'maps', mapId))!.fog as object
    await open(page, `${w}/maps/${mapId}`)
    await patchRecord(page, 'maps', mapId, { fog: { ...now, shapes: [near, room(980, 420, 1330, 630)] } })
    await page.reload()
    await expect.poll(version, { timeout: 20_000 }).not.toBe(was)
    await tv.reload()
    await expect(shown).toBeVisible({ timeout: 20_000 })
    await expect.poll(async () => Math.abs((await box()).width - before.width), { timeout: 20_000 }).toBeLessThan(3)
    await tv.waitForTimeout(1000)
    expect(Math.abs((await box()).x - before.x)).toBeLessThan(3)
  })
})

test('6.1a: on a tablet held upright the map builder’s options are a sheet at the foot, and the drawing has the width; sideways the panel stays beside it', async ({ browser }) => {
  test.setTimeout(300_000)
  await inWorld(browser, 'Test tablet', { window: touch(820, 1180, false), map: { drawing: undefined } }, async ({ page, path }) => {
    await drawIn(page, path)
    const stage = page.locator('.builder-stage')
    const size = (await stage.boundingBox())!
    expect(size.width).toBeGreaterThan(800)
    expect(size.height).toBeGreaterThan(750)
    await expect(page.locator('.builder-panel .sheet-handle')).toBeVisible()
    await page.locator('.builder-panel .sheet-handle').click()
    await expect(page.locator('.builder-panel h2, .builder-panel h3').first()).toBeVisible()
    await page.setViewportSize({ width: 1180, height: 820 })
    await expect(page.locator('.builder-panel .sheet-handle')).toBeHidden()
    const panel = (await page.locator('.builder-panel').boundingBox())!
    const beside = (await stage.boundingBox())!
    expect(panel.x).toBeGreaterThanOrEqual(beside.x + beside.width - 1)
  })
})

/** Opens the map builder on the map (a picture is drawn on, through its own question). */
async function drawIn(page: Page, path: string) {
  const id = path.split('/').at(-1)!
  await patchRecord(page, 'maps', id, { drawing: { background: 'stone', grid: 'square', gridSize: 70, scene: 'battle', style: 'classic', outside: 'ground', groundBase: 'stone', ground: [], shapes: [] } })
  await open(page, `${path}/draw`)
  await expect(page.locator('.builder-stage')).toBeVisible()
}

test('6.2a: on a phone the sheet folds when a piece is picked, its strip has the piece’s picture and name, and a long map name keeps the bar to one line', async ({ browser }) => {
  test.setTimeout(300_000)
  await inWorld(browser, 'Test phone builder', { window: touch(390, 844) }, async ({ page, path, mapId }) => {
    await patchRecord(page, 'maps', mapId, { name: 'The Glass Barrow under the Old Lantern Bridge of the Ninth Gate' })
    await drawIn(page, path)
    expect((await page.locator('.builder-bar').boundingBox())!.height).toBeLessThan(60)
    await page.locator('.builder-tools').getByRole('button', { name: 'Place' }).click()
    const strip = page.locator('.builder-panel .sheet-handle')
    await strip.click()
    await expect(strip).toHaveAttribute('aria-expanded', 'true')
    await page.getByRole('searchbox', { name: 'Find a piece' }).fill('table')
    const piece = page.locator('.stamp-grid button').first()
    const name = (await piece.innerText()).trim()
    await piece.click()
    await expect(strip).toHaveAttribute('aria-expanded', 'false')
    await expect(strip.locator('.sheet-piece')).toContainText(name)
    await expect(strip.locator('.sheet-piece :is(img, canvas, svg)').first()).toBeVisible()
    // Mixing, more pieces are to come: it stays open, and folded the strip counts them.
    await strip.click()
    await page.getByRole('checkbox', { name: /Mix several pieces/ }).check()
    await page.getByRole('searchbox', { name: 'Find a piece' }).fill('chair')
    await page.locator('.stamp-grid button[aria-pressed="false"]').first().click()
    await expect(strip).toHaveAttribute('aria-expanded', 'true')
    await strip.click()
    await expect(strip.locator('.sheet-piece')).toContainText(`${name} and 1 more`)
  })
})

test('6.3a: a live map on a phone has one slim line and no gap over the playing bar; on its side the tools go down the side; not live, the bars are as they were', async ({ browser }) => {
  test.setTimeout(300_000)
  const combatants = [man('c-gob', 'Goblin', 'foe', { init: 12 }), man('c-wren', 'Wren', 'pc', { init: 10 })]
  await inWorld(browser, 'Test live phone', { window: touch(390, 844), session: { combat: { round: 1, activeId: 'c-gob', combatants } }, map: { name: 'The Glass Barrow under the Old Lantern Bridge' } }, async ({ page, wid }) => {
    const map = page.locator('.map-page .leaflet-container')
    const names = page.locator('.map-quick .names-toggle')
    // Not live: Names and Layers stand where they did.
    await expect(names).toBeVisible()
    await expect(page.locator('.map-quick .layers-toggle')).toBeVisible()
    await page.getByRole('button', { name: 'All tools' }).click()
    await expect(page.locator('.map-all-tools').getByRole('button', { name: 'Names', exact: true })).toHaveCount(0)
    await page.locator('.map-all-tools').getByRole('button', { name: /Show this map/ }).click()
    const line = page.locator('.showing-banner.slim')
    await expect(line).toHaveText(/Live\s*Stop/)
    await shutNote(page)
    if (await page.locator('.map-all-tools').isVisible()) await page.locator('.map-all-tools .map-sheet-x').click()
    await expect(names).toHaveCount(0)
    expect((await line.boundingBox())!.height).toBeLessThan(50)
    const up = (await map.boundingBox())!
    expect(up.height).toBeGreaterThan(480)
    // No empty strip: the tools end where the playing bar begins.
    const dock = (await page.locator('.map-dock').boundingBox())!
    const bar = (await page.locator('.playing-dock').boundingBox())!
    expect(Math.abs(bar.y - (dock.y + dock.height))).toBeLessThan(2)
    // Names and Layers are in All tools now.
    await page.getByRole('button', { name: 'All tools' }).click()
    await expect(page.locator('.map-all-tools').getByRole('button', { name: 'Names', exact: true })).toBeVisible()
    await expect(page.locator('.map-all-tools').getByRole('button', { name: 'Layers', exact: true })).toBeVisible()
    await page.locator('.map-all-tools .map-sheet-x').click()
    for (const [width, height] of [[740, 360], [844, 390]]) {
      await page.setViewportSize({ width, height })
      await expect.poll(async () => (await map.boundingBox())!.height).toBeGreaterThan(height - 60)
      const side = (await page.locator('.map-dock').boundingBox())!
      const now = (await map.boundingBox())!
      expect(side.height).toBeGreaterThan(height - 5)
      expect(side.x).toBeGreaterThanOrEqual(now.x + now.width - 1)
      expect(now.width).toBeGreaterThan(width - 100)
      await page.locator('.map-dock').getByRole('button', { name: 'Tokens' }).click()
      const sheet = (await page.locator('.map-tool-sheet').boundingBox())!
      expect(sheet.x).toBeGreaterThan(width * 0.4)
      await page.locator('.map-tool-sheet .map-sheet-x').click()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true)
    }
    await line.getByRole('button', { name: 'Stop showing' }).click()
    await expect.poll(async () => !!((await getRecord(page, 'worlds', wid)) as unknown as WorldRow).showing).toBe(false)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(names).toBeVisible()
  })
})
