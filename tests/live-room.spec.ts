import type { Page } from '@playwright/test'
import { expect, open, test } from './fixtures'
import { fakeCloud, type CloudState } from './lib/cloud'
import { CLOUD_ID, memberPayload, memberServer, MEMBER_WORLD } from './lib/member'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack } from './lib/records'
import { PORT } from './lib/server'

/**
 * A joined player around a game night, on a laptop and a phone, with a pretend server and a pretend live
 * channel (nothing leaves the machine): the first Now (Welcome, their character, the dates), the red hand in
 * a phone's top bar and hiding it, the bar on every other screen, “See the map” on “Your turn!”; and what the
 * GM shows reaching players at once, with nothing said about it on the way. The GM's side of the X-card (an
 * old tap is a quiet line, not the alert) is here too. SHOTS_DIR=<folder> saves pictures.
 */

const pc = { id: 'pc1', type: 'pc', name: 'Varra Quill', campaignId: 'c1', summary: 'Half-elf ranger', fields: [{ key: 'HP', value: '9 / 12' }] }
const npc = { id: 'n1', type: 'npc', name: 'Old Wick', summary: 'Keeps the lamp.' }
const XCARD = { safety: { xcard: true, lines: [], veils: [], notes: '' } }

async function shot(page: Page, name: string) {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` })
}

/** The GM's app says a session is being played. */
const playing = (more: Record<string, unknown> = {}) => ({ session: { id: 's-2', number: 2, title: 'The Drowned Bell', campaignId: 'c1' }, scene: { name: 'The ford' }, sentAt: Date.now(), ...more })

/** Takes the joined copy, and what this device kept about it, off the device. */
async function clear(page: Page) {
  await page.goto('/')
  await page.evaluate(
    (id) =>
      new Promise<void>((done) => {
        for (const k of Object.keys(localStorage)) if (k.includes(id) || /codex\.room|atlas\.(redHand|welcome)/.test(k)) localStorage.removeItem(k)
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = () => {
          const db = r.result
          const t = db.transaction(['worlds', 'entities', 'campaigns', 'sessions', 'maps', 'pins', 'assets'], 'readwrite')
          t.objectStore('worlds').delete(id)
          for (const s of ['entities', 'campaigns', 'sessions', 'maps', 'pins', 'assets']) {
            const all = t.objectStore(s).getAll()
            all.onsuccess = () => all.result.filter((x: { worldId: string }) => x.worldId === id).forEach((x: { id: string }) => t.objectStore(s).delete(x.id))
          }
          t.oncomplete = () => (db.close(), done())
        }
      }),
    MEMBER_WORLD,
  )
  await signOut(page)
}

/** The next test in this browser starts signed out (each page's own script signs Sam in as it opens). */
const signOut = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).forEach((k) => localStorage.removeItem(k)))

test('a new player’s Now: Welcome, then their character, then the dates, with “choose your character” said once; the X-card below the welcome (questions 5 and 7)', async ({ page, device }) => {
  const server = await memberServer(page)
  await fakeRealtime(page)
  const at = new Date(Date.now() + 5 * 86_400_000).toISOString()
  const payload = memberPayload([pc, npc], undefined, XCARD)
  Object.assign(payload.campaigns[0], { schedule: [{ id: 'd1', at: at.slice(0, 16), utc: at }] })
  server.answers.member_world = () => ({ body: payload })
  try {
    await open(page, `/w/${CLOUD_ID}`)
    await expect(page.getByRole('heading', { level: 1, name: /Welcome/ })).toBeVisible({ timeout: 30_000 })
    const main = page.locator('main')
    await expect(main.getByText('Which character are you playing?')).toHaveCount(1)
    await expect(main.getByText(/choose your character/i)).toHaveCount(0)
    const top = async (l: ReturnType<Page['locator']>) => (await l.first().boundingBox())!.y
    const welcome = await top(page.getByRole('region', { name: /Welcome to/ }))
    const you = await top(main.getByRole('heading', { level: 2, name: /^You/ }))
    const when = await top(page.locator('#when'))
    expect(welcome).toBeLessThan(you)
    expect(you).toBeLessThan(when)
    if (device === 'phone') {
      const x = await top(page.locator('.room-head-xcard .xcard-button'))
      expect(x).toBeGreaterThan(welcome)
      expect(x).toBeLessThan(you)
    }
    await shot(page, `room-new-${device}`)
  } finally {
    await clear(page)
  }
})

test('during a game: “Playing now” first; every other screen has the way to the table; a phone’s red hand sends the same nameless tap, can be hidden, and comes back from the Common Room (questions 7 and 8)', async ({ page, device }) => {
  const server = await memberServer(page)
  const rt = await fakeRealtime(page)
  const taps: string[] = []
  await page.route(/\/realtime\/v1\/api\/broadcast/, (r) => (taps.push(r.request().postData() ?? ''), r.fulfill({ status: 202, contentType: 'application/json', body: '{}' })))
  server.answers.member_world = () => ({ body: memberPayload([pc, npc], 'pc1', XCARD) })
  const room = `table:${CLOUD_ID}`
  const live = async () => {
    await expect.poll(() => rt.joined.has(`realtime:${room}`)).toBe(true)
    rt.say(room, 'table', playing())
  }
  const hand = page.getByRole('button', { name: 'X-card: something isn’t OK' })
  try {
    await open(page, `/w/${CLOUD_ID}`)
    await expect(page.getByRole('heading', { level: 1, name: /Welcome/ })).toBeVisible({ timeout: 30_000 })
    // Between games there is no hand: the X-card stands in the Common Room.
    await expect(hand).toHaveCount(0)
    await live()
    await expect(page.getByRole('heading', { level: 1, name: /Playing now/ })).toBeVisible()
    await expect(page.locator('.live-now-bar')).toHaveCount(0)
    const table = (await page.locator('main').getByText('Session 2: The Drowned Bell').first().boundingBox())!.y
    // The table screen is for a TV or a laptop: no button for it on a phone (question 29).
    await expect(page.locator('.room-live').getByRole('link', { name: 'Table screen' })).toHaveCount(device === 'phone' ? 0 : 1)
    expect(table).toBeLessThan((await page.getByRole('region', { name: /Welcome to/ }).boundingBox())!.y)

    await page.goto(`/w/${CLOUD_ID}/p/n1`)
    rt.joined.clear()
    await live()
    const bar = page.locator('.live-now-bar')
    await expect(bar).toContainText('Session 2 is being played.')
    await shot(page, `room-bar-${device}`)
    if (device === 'phone') {
      await hand.click()
      const box = page.getByRole('group', { name: 'X-card' })
      // Opening the box tells nobody anything.
      expect(server.asked.filter((a) => a.what === 'tap_xcard')).toEqual([])
      await shot(page, 'room-hand-phone')
      // Their turn comes up while the box is open: every part of the X-card can still be pressed.
      rt.say(room, 'table', playing({ combat: { round: 1, turnId: 't1', order: [{ id: 't1', name: 'Varra Quill', side: 'pc', entityId: 'pc1' }] } }))
      await expect(page.locator('.table-prompts .your-turn')).toBeVisible()
      const covered = await box.locator('button').evaluateAll((all) =>
        all.flatMap((b) => {
          const r = b.getBoundingClientRect()
          return [[0.5, 0.5], [0.05, 0.2], [0.95, 0.2], [0.05, 0.8], [0.95, 0.8]].filter(([x, y]) => !b.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))).map(() => b.textContent)
        }),
      )
      expect(covered).toEqual([])
      // (the fight over: “Your turn!” goes)
      rt.say(room, 'table', playing())
      await expect(page.locator('.table-prompts .your-turn')).toHaveCount(0)
      await box.getByRole('button', { name: 'X-card' }).click()
      await expect.poll(() => server.asked.filter((a) => a.what === 'tap_xcard').map((a) => a.body)).toEqual([{ wid: CLOUD_ID }])
      // Whatever went on the live channel about it names nobody: no user, no character, no name.
      const said = JSON.stringify([taps, rt.sent.filter((m) => m.topic.includes('safety:'))])
      for (const word of ['Sam', 'Varra', 'pc1', '0000000000b2', 'sam@']) expect(said).not.toContain(word)

      const before = server.asked.length
      await box.getByRole('button', { name: 'Hide this hand' }).click()
      await expect(hand).toHaveCount(0)
      await expect(page.locator('.undo-toast')).toContainText('The X-card is still on Now in the Common Room, where you can bring the hand back.')
      // Hidden on this phone, and nobody is told so.
      expect(server.asked.slice(before).map((a) => a.what)).toEqual([])
      expect(JSON.stringify([taps, rt.sent])).not.toMatch(/hidden|redHand/i)
    } else await expect(hand).toHaveCount(0)
    await bar.getByRole('link', { name: /Go to the table/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: /Playing now/ })).toBeVisible()
    await expect(bar).toHaveCount(0)
    if (device === 'phone') {
      await expect(hand).toHaveCount(0)
      await page.getByRole('button', { name: 'Show the red hand again during games' }).click()
      await expect(hand).toBeVisible()
    }
  } finally {
    await clear(page)
  }
})

test('what the GM shows arrives at once when the GM’s own room says so, not when another player says it (question 8)', async ({ page }) => {
  const server = await memberServer(page)
  const rt = await fakeRealtime(page)
  let showing: Record<string, unknown> | undefined
  server.answers.member_world = () => ({ body: memberPayload([pc, npc], 'pc1', { ...XCARD, ...(showing ? { showing } : {}) }) })
  const fetches = () => server.asked.filter((a) => a.what === 'member_world').length
  try {
    await open(page, `/w/${CLOUD_ID}`)
    await expect(page.getByRole('heading', { level: 1, name: /Welcome/ })).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => rt.joined.has(`realtime:table:${CLOUD_ID}`) && rt.joined.has(`realtime:members:${CLOUD_ID}`)).toBe(true)
    await page.waitForTimeout(2500)
    const before = fetches()
    showing = { id: 'show-1', kind: 'text', title: 'A letter in red wax', text: 'Come alone.', at: Date.now() }
    // Said in the room players can speak in: it waits its turn, as ever.
    rt.say(`members:${CLOUD_ID}`, 'shown', { push: 'p-0' })
    // Odd things in the GM's room do no harm.
    await page.waitForTimeout(2500)
    expect(fetches()).toBe(before)
    rt.say(`table:${CLOUD_ID}`, 'shown', { push: 'p-1' })
    await expect(page.getByText('A letter in red wax').first()).toBeVisible({ timeout: 6000 })
    expect(fetches()).toBe(before + 1)
    // The members' room follows with the same push: nothing more to fetch. The same one twice neither.
    rt.say(`members:${CLOUD_ID}`, 'changed', { push: 'p-1' })
    rt.say(`table:${CLOUD_ID}`, 'shown', { push: 'p-1' })
    await page.waitForTimeout(2500)
    expect(fetches()).toBe(before + 1)
    // Many turned quickly are one or two fetches, whatever is sent as an id.
    for (const push of ['p-2', 'p-3', 'p-4', { odd: 1 }, null, 'x'.repeat(5000)]) rt.say(`table:${CLOUD_ID}`, 'shown', { push })
    await page.waitForTimeout(4000)
    expect(fetches()).toBeLessThanOrEqual(before + 3)
  } finally {
    await clear(page)
  }
})

test('a player can’t pass for the app itself in the room they may speak in: whatever is said there, the world is fetched once in 30 seconds at most (S1)', async ({ page, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  const server = await memberServer(page)
  const rt = await fakeRealtime(page)
  server.answers.member_world = () => ({ body: memberPayload([pc, npc], 'pc1', XCARD) })
  const fetches = () => server.asked.filter((a) => a.what === 'member_world').length
  const members = `members:${CLOUD_ID}`
  try {
    await open(page, `/w/${CLOUD_ID}`)
    await expect(page.getByRole('heading', { level: 1, name: /Welcome/ })).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => rt.joined.has(`realtime:${members}`)).toBe(true)
    await page.waitForTimeout(2500)
    const before = fetches()
    // The names the app gives its own news of the room, which are never sent by anyone.
    for (let i = 0; i < 12; i++) {
      rt.say(members, 'refused', { was: true })
      rt.say(members, 'joined', {})
      await page.waitForTimeout(250)
    }
    expect(fetches()).toBe(before)
    // Everything else a player could say, mixed in with them: one fetch at most, when its turn comes.
    for (let i = 0; i < 12; i++) {
      for (const [event, payload] of [['changed', {}], ['changed', { push: `p-${i}` }], ['refused', { was: true }], ['shown', { push: `s-${i}` }], ['left', { uid: '00000000-0000-4000-8000-0000000000b2' }], ['downtime', {}], ['hello', { uid: 'x', req: 'y' }]] as const) rt.say(members, event, payload)
      await page.waitForTimeout(250)
    }
    expect(fetches()).toBeLessThanOrEqual(before + 1)
  } finally {
    await clear(page)
  }
})

test('“Your turn!” with a map up has See the map (question 8)', async ({ page }) => {
  const server = await memberServer(page)
  const rt = await fakeRealtime(page)
  const showing = { id: 'show-m', kind: 'image', live: true, title: 'The ford at night', assetId: 'a1', mapId: 'm1', at: Date.now() }
  const payload = memberPayload([pc, npc], 'pc1', { ...XCARD, showing })
  server.answers.member_world = () => ({ body: payload })
  try {
    await open(page, `/w/${CLOUD_ID}?tab=me`)
    await expect(page.locator('.room-me')).toContainText('Varra Quill', { timeout: 30_000 })
    // (Put away first, as a player looking something up has.)
    const back = page.locator('.live-map-layer').getByRole('button', { name: 'Back' })
    if (await back.count()) await back.click()
    await expect.poll(() => rt.joined.has(`realtime:table:${CLOUD_ID}`)).toBe(true)
    rt.say(`table:${CLOUD_ID}`, 'table', playing({ combat: { round: 1, turnId: 't1', order: [{ id: 't1', name: 'Varra Quill', side: 'pc', entityId: 'pc1' }, { id: 't2', name: 'Enemy 1', side: 'foe' }] } }))
    await page.getByRole('button', { name: 'See the map' }).click()
    await expect(page.getByRole('dialog', { name: 'Map: The ford at night' })).toBeVisible()
    await shot(page, 'room-seemap')
  } finally {
    await clear(page)
  }
})

test('for the GM an old X-card tap is a quiet line that says when, and a fresh one the alert (question 7)', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  const server = await memberServer(page)
  await fakeRealtime(page)
  const minutes = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
  let taps = [{ at: minutes(16) }, { at: minutes(48) }]
  server.answers['GET xcard_taps'] = () => ({ body: taps })
  await open(page, '/')
  const was = await getRecord(page, 'worlds', world.id)
  try {
    await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true }, safety: { xcard: true, lines: [], veils: [], notes: '' } })
    await page.evaluate((id) => localStorage.removeItem(`codex.xcard.seen.${id}`), world.id)
    await open(page, `/w/${world.slug}`)
    const quiet = page.locator('.xcard-earlier')
    await expect(quiet).toContainText('The X-card was tapped while this app wasn’t open:')
    await expect(page.getByText(/Someone tapped the X-card/)).toHaveCount(0)
    await shot(page, 'room-xcard-earlier')
    await quiet.getByRole('button', { name: 'OK' }).click()
    await expect(quiet).toHaveCount(0)
    taps = [{ at: minutes(1) }]
    await open(page, `/w/${world.slug}`)
    await expect(page.getByText(/Someone tapped the X-card at/)).toBeVisible()
  } finally {
    await page.goto('/')
    await putBack(page, 'worlds', [[world.id, was!]])
    await signOut(page)
  }
})

test('the GM’s app says that something new is shown in its own room, with an id and nothing else: a secret written in it is in no message (question 8)', async ({ browser, device }) => {
  test.skip(device !== 'laptop', 'the same on a phone')
  const SECRET = 'ZANZIBAR-SEVEN'
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block' })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  try {
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const page = await context.newPage()
    const rt = await fakeRealtime(page)
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Lantern Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = new URL(page.url()).pathname.split('/').slice(0, 3).join('/')
    const id = await page.evaluate(
      () =>
        new Promise<string>((done) => {
          const r = indexedDB.open('ttrpg-campaign-manager')
          r.onsuccess = () => {
            const q = r.result.transaction('worlds').objectStore('worlds').getAllKeys()
            q.onsuccess = () => (r.result.close(), done(String(q.result[0])))
          }
        }),
    )
    state.worldId = id
    await patchRecord(page, 'worlds', id, { cloud: { enabled: true } })
    await page.goto(`${w}/settings?tab=world`)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/, { timeout: 40_000 })
    const shown = () => rt.sent.filter((m) => m.event === 'shown')
    // Nothing is up: nothing is said.
    expect(shown()).toEqual([])
    await patchRecord(page, 'worlds', id, { showing: { id: 'show-1', kind: 'text', title: SECRET, text: `${SECRET} at the ford`, at: Date.now() }, updatedAt: Date.now() })
    await page.goto(`${w}/settings?tab=world`)
    await expect.poll(() => shown().length, { timeout: 40_000 }).toBe(1)
    expect(shown()[0].topic).toBe(`realtime:table:${id}`)
    expect(shown()[0].payload).toEqual({ push: expect.any(String) })
    // The members' room hears it after, with the same id.
    await expect.poll(() => rt.sent.filter((m) => m.topic === `realtime:members:${id}` && m.event === 'changed').map((m) => m.payload)).toContainEqual(shown()[0].payload)
    expect(JSON.stringify(rt.sent)).not.toContain(SECRET)
    // Any other change to the world is only the ordinary word.
    await patchRecord(page, 'worlds', id, { description: 'A road by night', updatedAt: Date.now() })
    await page.goto(`${w}/settings?tab=world`)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/, { timeout: 40_000 })
    await page.waitForTimeout(3000)
    expect(shown()).toHaveLength(1)
  } finally {
    await context.close()
  }
})
