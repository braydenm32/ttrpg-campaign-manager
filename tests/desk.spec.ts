import type { Browser, BrowserContext } from '@playwright/test'
import { expect, here, open, test, type Device, type Page } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { getRecord, patchRecord, putBack } from './lib/records'
import { PORT } from './lib/server'

/**
 * The GM's Desk (Today and Inbox) and the worlds shelf, on a laptop and a phone: the strip's main
 * button matches the stage of the session in hand; "Needs you" lists the Inbox's items with the
 * same number as the badges; the Inbox answers in place, with Undo on what reaches a player; the
 * pictures-and-maps note is a small chip in the top bar; and the shelf has one New world button.
 *
 * The Inbox needs players, so one test makes a small world of its own in a fresh browser profile
 * and talks to a pretend cloud (tests/lib/cloud.ts). SHOTS_DIR=<folder> saves screenshots of it.
 */

const strip = (page: Page) => page.locator('.desk-strip')
const needs = (page: Page) => page.locator('.needs-you')
const toast = (page: Page) => page.locator('.undo-toast')

/** A fresh browser profile at the test's screen size, refusing anything but the test server. */
async function freshContext(browser: Browser, device: Device) {
  const phone = device === 'phone'
  const context = await browser.newContext({
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 },
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}),
  })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

async function shot(page: Page, name: string) {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true })
}

test('“Needs you” says when session recordings are only on this device, and Later waits', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const before = await getRecord(page, 'sessions', s1.id)
  try {
    await expect(needs(page)).not.toContainText('only on this device')
    await putBack(page, 'assets', [['rec-test-1', { id: 'rec-test-1', worldId: world.id, name: 'Session 1.webm', mime: 'audio/webm', size: 4_000_000, tags: ['recording'], visibility: 'gm', createdAt: 1 }]])
    await patchRecord(page, 'sessions', s1.id, { recordings: [{ assetId: 'rec-test-1', startedAt: Date.now(), bookmarks: [] }] })
    await open(page, w)
    const line = needs(page).locator('li.need').filter({ hasText: 'only on this device' })
    await expect(line).toContainText('1 recording is only on this device')
    await expect(line.getByRole('button', { name: 'Back up' })).toBeVisible()
    await line.getByRole('button', { name: 'Later' }).click()
    await expect(needs(page)).not.toContainText('only on this device')
    await open(page, w)
    await expect(needs(page)).not.toContainText('only on this device')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
    await putBack(page, 'assets', [['rec-test-1', null]])
    await page.evaluate((id) => localStorage.removeItem(`codex.backup.audioSnooze.${id}`), world.id)
  }
})

test('the backup line keeps its words readable: its buttons never sit over them', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  const before = await getRecord(page, 'worlds', world.id)
  try {
    // A world made long ago with no backup from this device: the backup is due.
    await patchRecord(page, 'worlds', world.id, { createdAt: 1 })
    await open(page, w)
    const line = needs(page).locator('li.need').filter({ hasText: 'backed up' })
    await expect(line.getByRole('button', { name: 'Back up now' })).toBeVisible()
    const words = (await line.locator('.need-text').boundingBox())!
    for (const name of ['Back up now', 'Later']) {
      const b = (await line.getByRole('button', { name }).boundingBox())!
      const over = b.x < words.x + words.width && words.x < b.x + b.width && b.y < words.y + words.height && words.y < b.y + b.height
      expect(over, `${name} sits over the words`).toBe(false)
    }
    // The words get most of the line's width, not a narrow column beside the buttons.
    const row = (await line.boundingBox())!
    expect(words.width).toBeGreaterThan(row.width * (device === 'phone' ? 0.6 : 0.4))
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('the strip’s main button follows the stage of the session in hand', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const before = await (async () => {
    await open(page, w)
    return getRecord(page, 'sessions', s1.id)
  })()
  try {
    // The example's first session has a plan: Preparing, and the main button starts playing.
    await expect(strip(page).locator('[data-stage]')).toHaveAttribute('data-stage', 'preparing')
    await expect(strip(page).locator('.primary')).toHaveAttribute('data-next', 'play')
    await expect(strip(page).locator('.primary')).toContainText('Start playing')
    // It opens the box with the two ticks; nothing starts until the box's own button is pressed.
    await strip(page).locator('.primary').click()
    await expect(page.getByRole('dialog', { name: /^Start playing #1/ })).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    expect((await getRecord(page, 'sessions', s1.id))?.startedAt ?? null).toBeNull()
    await expect(strip(page).getByRole('link', { name: 'Continue prep' })).toBeVisible()

    // Started at the table: Playing, and the main button goes back to the table, with Wrap up beside it (question 23).
    await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now() })
    await open(page, w)
    await expect(strip(page).locator('[data-stage]')).toHaveAttribute('data-stage', 'playing')
    await expect(strip(page).locator('.primary')).toHaveAttribute('data-next', 'continue')
    await expect(strip(page).locator('.primary')).toHaveAttribute('href', new RegExp(`/s/${s1.id}/lectern$`))
    await expect(strip(page).getByRole('button', { name: 'Start playing' })).toHaveCount(0)
    await strip(page).locator('[data-next="wrap"]').click()
    await expect.poll(() => here(page)).toBe(`${w}/s/${s1.id}?end=1`)

    // Nothing written yet: Planned, and the main button starts the prep; "Needs you" says so too.
    await putBack(page, 'sessions', [[s1.id, { ...before!, notes: '', happened: '', prep: undefined, startedAt: undefined }]])
    await open(page, w)
    await expect(strip(page).locator('[data-stage]')).toHaveAttribute('data-stage', 'planned')
    await expect(strip(page).locator('.primary')).toHaveAttribute('data-next', 'prep')
    await expect(needs(page)).toContainText('Nothing planned for #1 yet')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('Needs you: one action each, the same count as the badge, and a date set in place', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const before = await getRecord(page, 'sessions', s1.id)
  try {
    const section = needs(page)
    await expect(section.getByRole('heading', { name: /Needs you before #1/ })).toBeVisible()
    // Without players nothing comes from them: no inbox lines and no badge, and it says why.
    await expect(section).toHaveAttribute('data-inbox-total', '0')
    await expect(section.locator('[data-inbox-item]')).toHaveCount(0)
    await expect(page.locator('.areas .area .count, .bottom-bar i')).toHaveCount(0)
    await expect(section).toContainText('Nobody invited yet')
    // Pressing quests are listed here, and only here on the Desk.
    const pressing = world.dump.entities.filter((e) => {
      const t = e as typeof e & { threadUrgency?: string; questStatus?: string }
      return t.type === 'quest' && t.threadUrgency === 'high' && ['open', 'active'].includes(t.questStatus ?? 'open')
    })
    expect(pressing.length).toBeGreaterThan(0)
    for (const t of pressing) await expect(section.getByText(t.name)).toHaveCount(1)
    for (const row of await section.locator('.need').all()) expect(await row.locator('.need-action').count()).toBeLessThanOrEqual(1)

    // "No play date" gets one in place, with Undo; the date you play is said apart from the date in the world (CAMPAIGN-13).
    await section.getByRole('button', { name: 'Set the play date' }).click()
    const day = new Date(Date.now() + 7 * 86_400_000)
    const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    await section.getByLabel('Date of #1').fill(iso)
    await expect(toast(page)).toContainText('#1 is on')
    await expect(section).not.toContainText('has no play date yet')
    await expect(strip(page)).not.toContainText('no play date set')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(section).toContainText('has no play date yet')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('the Desk is short, its one date is the top bar’s, and every old card has a home', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  // No second date on the cover (17b): the top bar's date opens Date and time, with the same buttons.
  await expect(page.locator('.world-cover .world-today')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '+1 day' })).toHaveCount(0)
  // Some date is always in words: on a laptop the top bar's, and where that is only an icon (a phone)
  // the cover's own line, with no buttons.
  const date = ((await page.locator('.topbar a.world-date').getAttribute('aria-label')) ?? '').replace('Date and time: ', '')
  expect(date).toMatch(/\d/)
  if (device === 'phone') {
    await expect(page.locator('.topbar a.world-date .world-date-text')).toBeHidden()
    await expect(page.locator('.world-cover .world-cover-date')).toBeVisible()
    await expect(page.locator('.world-cover .world-cover-date')).toHaveText(date)
  } else {
    await expect(page.locator('.topbar a.world-date .world-date-text')).toHaveText(date)
    await expect(page.locator('.world-cover .world-cover-date')).toBeHidden()
  }
  await page.locator('.topbar a.world-date').click()
  await expect.poll(() => new URL(page.url()).pathname).toBe(`/w/${world.slug}/date`)
  for (const name of ['−1 day', '+1 day', /^\+1 (week|tenday)$/, '+1 month']) await expect(page.locator('.date-today').getByRole('button', { name })).toBeVisible()
  await open(page, `/w/${world.slug}`)
  // The old Dashboard's cards: the numbers lead to the quests and sessions; Next sessions plans a new session (SESSION-13).
  for (const name of [/open quests?/, /sessions? to play/, /pages?$/, /maps?$/]) await expect(page.locator('.desk-statline').getByRole('link', { name })).toBeVisible()
  await expect(page.locator('.coming-up').getByRole('button', { name: 'New session' })).toBeVisible()
  await expect(page.locator('.coming-up').getByRole('button', { name: 'Campaign', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New page' })).toBeVisible()
  if (device === 'laptop') expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(1500)
})

test('long session, campaign and character names wrap on the Desk, which never goes sideways (FRAME-5); “The Lantern” is Lantern on the party card (FRAME-30)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const word = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerk'
  const pcs = world.dump.entities.filter((e) => e.worldId === world.id && e.type === 'pc').slice(0, 2)
  const was: [string, [string, Awaited<ReturnType<typeof patchRecord>>][]][] = [['sessions', []], ['campaigns', []], ['entities', []]]
  try {
    for (const s of world.dump.sessions.filter((s) => s.worldId === world.id)) was[0][1].push([s.id, await patchRecord(page, 'sessions', s.id, { title: device === 'phone' ? word : 'The long night in the drowned library beneath the shattered lighthouse' })])
    for (const c of world.dump.campaigns) was[1][1].push([c.id, await patchRecord(page, 'campaigns', c.id, { name: word })])
    was[2][1].push([pcs[0].id, await patchRecord(page, 'entities', pcs[0].id, { name: 'The Lantern' })], [pcs[1].id, await patchRecord(page, 'entities', pcs[1].id, { name: word })])
    for (const width of device === 'phone' ? [390, 360] : [820, 1366]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/w/${world.id}`)
      await expect(page.locator('.desk-party')).toBeVisible()
      await expect(page.locator('.desk-pc b').filter({ hasText: /^Lantern$/ })).toHaveCount(1)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `at ${width}` }).toBeLessThanOrEqual(1)
    }
  } finally {
    for (const [table, rows] of was) await putBack(page, table, rows)
  }
})

test('the Desk’s New page ends with More kinds of page…, as the sidebar’s New does (8a; a phone has only this New)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  await page.getByRole('button', { name: 'New page' }).click()
  const more = page.getByRole('menuitem', { name: /More kinds of page/ })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.new-page-menu').getByRole('menuitem', { name: /Beast/ })).toBeVisible()
  await expect(page.locator('.new-page-menu').getByRole('menuitem', { name: /Family/ })).toBeVisible()
  // Make your own… goes to Kinds of page; nothing was added on the way.
  await page.locator('.new-page-menu').getByRole('menuitem', { name: /Make your own/ }).click()
  await expect.poll(() => new URL(page.url()).search).toContain('tab=sheets')
  expect(((await getRecord(page, 'worlds', world.id)) as { customTypes?: unknown[] }).customTypes ?? []).toEqual(world.world.customTypes ?? [])
})

test('the shelf has one New world button, and your worlds apart from the examples', async ({ page }) => {
  await open(page, '/')
  await expect(page.getByRole('button', { name: /New world/ })).toHaveCount(1)
  await expect(page.getByRole('heading', { name: /Your worlds/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Examples to explore' })).toBeVisible()
  // The example the tests opened sits with the examples, not with your own worlds.
  await expect(page.locator('.shelf.examples').getByRole('button', { name: /Vael Ardith/ })).toBeVisible()
  await expect(page.locator('.shelf:not(.examples)').getByRole('button', { name: /Vael Ardith/ })).toHaveCount(0)
  // What the app does is still there underneath.
  await expect(page.getByRole('heading', { name: 'What the Warded Atlas does' })).toBeVisible()
})

test('pictures still arriving show as a small chip in the top bar', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /Vael Ardith/ }).first().click()
    await page.waitForURL(/\/w\/[^/]+/, { timeout: 90_000 })
    const chip = page.locator('.topbar .loading-chip')
    await expect(chip).toBeVisible({ timeout: 30_000 })
    const box = (await chip.boundingBox())!
    expect(box.height).toBeLessThanOrEqual(48)
    expect(box.width).toBeLessThan(device === 'phone' ? 60 : 260)
    // The long note is gone from the page itself; pressing the chip says it in full.
    await expect(page.locator('main .player-banner', { hasText: 'maps and pictures' })).toHaveCount(0)
    await chip.getByRole('button').click()
    await expect(chip.locator('.loading-chip-note')).toContainText('Look around meanwhile')
  } finally {
    await context.close()
  }
})

test.describe('with players (a pretend cloud)', () => {
  test.describe.configure({ timeout: 120_000 })
  let context: BrowserContext
  test.afterEach(async () => context?.close())

  test('Needs you, the badges and the Inbox agree; answers happen in place, with Undo', async ({ browser, device }) => {
    context = await freshContext(browser, device)
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Lantern Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)

    // A world with sync on, one player character, two players and one of each thing they can send.
    const worldRow = await page.evaluate(
      () =>
        new Promise<Record<string, unknown>>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const get = req.result.transaction('worlds').objectStore('worlds').getAll()
            get.onsuccess = () => resolve(get.result[0])
          }
        }),
    )
    const wid = worldRow.id as string
    state.worldId = wid
    const now = Date.now()
    const pc = { id: 'pc-varra', worldId: wid, type: 'pc', name: 'Varra Nine-Knuckles', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'AC', value: '16' }, { key: 'HP', value: '12' }], createdAt: now, updatedAt: now }
    await putRows(page, 'entities', [pc])
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    const sam = '00000000-0000-4000-8000-000000000001'
    const alex = '00000000-0000-4000-8000-000000000002'
    state.world_members.push(
      { world_id: wid, user_id: sam, display_name: 'Sam', role: 'player', created_at: '2026-10-01T10:00:00Z' },
      { world_id: wid, user_id: alex, display_name: 'Alex', role: 'player', created_at: '2026-10-01T10:00:00Z' },
    )
    state.player_questions.push({ id: 'q1', world_id: wid, entity_id: '', user_id: sam, body: 'Can my character read the old temple script?', answer: null, answered_at: null, created_at: '2026-10-20T19:00:00Z' })
    state.downtime_actions.push({ id: 'd1', world_id: wid, user_id: alex, character: 'Varra', body: 'Varra spends the week at the forge, mending her shield.', answer: null, answered_at: null, created_at: '2026-10-21T19:00:00Z' })
    state.character_claims.push({ world_id: wid, entity_id: pc.id, user_id: alex, player_notes: '', approved: false, claimed_at: '2026-10-22T19:00:00Z' })
    state.character_requests.push({ id: 'r1', world_id: wid, user_id: sam, sheet: { name: 'Ilka Fen', summary: 'A river guide who owes the wrong people', fields: [], playerBody: '', portrait: `portrait-${sam}-11111111-1111-4111-8111-111111111111` }, status: 'pending', gm_note: '', created_at: '2026-10-23T19:00:00Z' })

    const w = here(page)
    await open(page, w)
    const badge = device === 'phone' ? page.locator('.bottom-bar a', { hasText: 'Desk' }).locator('i') : page.locator('.areas .area', { hasText: 'Desk' }).locator('.count')
    const tabCount = page.locator(':is(.area-tabs, .area-subtabs) a:visible', { hasText: 'Inbox' }).locator('.count')
    await expect(badge).toHaveText('4')
    await expect(tabCount).toHaveText('4')
    await expect(needs(page)).toHaveAttribute('data-inbox-total', '4')
    await expect(needs(page).locator('[data-inbox-item]')).toHaveCount(4)
    // Listed on the Desk already, so no banner on top of it.
    await expect(page.locator('.claim-requests')).toHaveCount(0)
    await shot(page, `today-with-players-${device}`)

    // The Inbox: the same four, oldest first, each answered in place.
    await page.locator(':is(.area-tabs, .area-subtabs) a:visible', { hasText: 'Inbox' }).click()
    const items = page.locator('.inbox-list .inbox-item')
    await expect(items).toHaveCount(4)
    expect(await items.evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')))).toEqual(['question', 'downtime', 'claim', 'character'])
    await shot(page, `inbox-with-players-${device}`)

    await items.first().getByRole('textbox').fill('A little: enough to know it’s a warning.')
    await items.first().getByRole('button', { name: 'Send answer' }).click()
    await expect(items).toHaveCount(3)
    expect(state.writes).toContain('PATCH player_questions')
    await expect(tabCount).toHaveText('3')
    await expect(badge).toHaveText('3')
    await expect(page.locator('.inbox-answered > summary')).toHaveText('Answered (1)')

    // Turning down a claim waits out its Undo: nothing reaches the server until the note goes.
    const claim = page.locator('.inbox-item[data-kind="claim"]')
    await claim.getByRole('button', { name: 'Decline' }).click()
    await expect(claim).toHaveCount(0)
    await expect(tabCount).toHaveText('2')
    await expect(toast(page)).toContainText('Turned down Alex’s request to play Varra Nine-Knuckles')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(claim).toHaveCount(1)
    await expect(tabCount).toHaveText('3')
    expect(state.writes).not.toContain('RPC release_character')

    // Deleting downtime: gone at once, and on the server once the note is closed.
    await page.locator('.inbox-item[data-kind="downtime"]').getByRole('button', { name: 'Delete' }).click()
    await expect(page.locator('.inbox-item[data-kind="downtime"]')).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Close' }).click()
    await expect.poll(() => state.writes).toContain('DELETE downtime_actions')
    await expect(tabCount).toHaveText('2')

    // Approve from the Desk itself, the same count everywhere after.
    await page.locator(device === 'phone' ? '.bottom-bar' : '.areas').getByRole('link', { name: /Desk/ }).click()
    await needs(page).getByRole('button', { name: 'Approve' }).click()
    await expect(toast(page)).toContainText('Alex now plays Varra Nine-Knuckles')
    await toast(page).getByRole('button', { name: 'Close' }).click()
    await expect.poll(() => state.writes).toContain('PATCH character_claims')
    await expect(needs(page).locator('[data-inbox-item]')).toHaveCount(1)
    await expect(badge).toHaveText('1')
    await expect(tabCount).toHaveText('1')

    // The new character came with a picture: the GM sees it, and on a yes it is the new page's picture.
    await needs(page).getByRole('button', { name: 'Read it' }).click()
    const review = page.locator('.review-character')
    await expect(review.getByRole('img', { name: 'Picture of Ilka Fen' })).toHaveCount(1)
    await review.getByRole('button', { name: '✓ Approve and make the page' }).click()
    const imageOf = (name: string) =>
      page.evaluate(
        (name) =>
          new Promise<unknown>((resolve) => {
            const req = indexedDB.open('ttrpg-campaign-manager')
            req.onsuccess = () => {
              const get = req.result.transaction('entities').objectStore('entities').getAll()
              get.onsuccess = () => resolve((get.result as { name: string; imageId?: string }[]).find((e) => e.name === name)?.imageId)
            }
          }),
        name,
      )
    await expect.poll(() => imageOf('Ilka Fen')).toBe(`portrait-${sam}-11111111-1111-4111-8111-111111111111`)
  })

  test('without players the Inbox explains what arrives there', async ({ browser, device }) => {
    context = await freshContext(browser, device)
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Quiet World')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    await open(page, `${here(page)}/questions`)
    const empty = page.locator('.inbox-empty')
    await expect(empty).toContainText('Your players write to you here')
    await expect(empty).toContainText('turn on cloud sync')
    await expect(empty.getByRole('link', { name: 'Players and sharing' })).toBeVisible()
    await shot(page, `inbox-empty-${device}`)
    // A brand-new world gets first steps on Today, which can be put away.
    await page.locator(':is(.area-tabs, .area-subtabs) a:visible', { hasText: 'Today' }).click()
    const start = page.locator('.getting-started')
    await expect(start).toBeVisible()
    await shot(page, `today-new-world-${device}`)
    await start.getByRole('button', { name: 'Hide' }).click()
    await expect(start).toHaveCount(0)
  })
})

test('Needs you asks for the last played session’s recap, and keeps pressing quests to three', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const before = await getRecord(page, 'sessions', s1.id)
  // Two more pressing quests, copied from one that is already there, so there are more than three.
  const thread = world.dump.entities.find((e) => {
    const t = e as typeof e & { threadUrgency?: string; questStatus?: string }
    return e.type === 'quest' && t.threadUrgency === 'high' && (t.questStatus ?? 'open') === 'open'
  })!
  const copies = [1, 2].map((n) => ({ ...(thread as unknown as Record<string, unknown>), id: `test-pressing-${n}`, name: `Extra pressing ${n}` }))
  await putBack(page, 'entities', copies.map((c) => [c.id as string, c as never]))
  try {
    await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now() - 1000, playedAt: Date.now(), recap: '', visibility: 'gm' })
    await open(page, w)
    const section = needs(page)

    // Three pressing quests, then “and N more” that goes to Quests, and none of it in the red number.
    await expect(section.locator('.need-chip.bad')).toHaveCount(3)
    await expect(section.getByText(/…and \d+ more pressing/)).toBeVisible()
    await expect(section.getByRole('link', { name: 'Quests' })).toBeVisible()
    await expect(section.locator('.count.alert')).toHaveText(String(await section.locator('.need:not(.quiet):not(.bad)').count()))

    // No recap yet: “Write it” goes to the recap box.
    const row = section.locator('.need', { hasText: 'Recap' })
    await expect(row).toContainText('Players have no recap of #1')
    await expect(row.getByRole('link', { name: 'Write it' })).toHaveAttribute('href', new RegExp(`/s/${s1.id}\\?tab=recap`))

    // A recap that is still GM only: “Reveal to players…” opens the session's “Players will see” review first, with Undo after.
    await patchRecord(page, 'sessions', s1.id, { recap: 'The company mustered.' })
    await open(page, w)
    await section.getByRole('link', { name: 'Reveal to players…' }).click()
    await expect(page).toHaveURL(new RegExp(`/s/${s1.id}\\?tab=recap&show=1`))
    const review = page.locator('#recap').getByRole('group', { name: 'What players will see' })
    await expect(review).toBeVisible()
    expect((await getRecord(page, 'sessions', s1.id))?.visibility).toBe('gm')
    await review.getByRole('button', { name: 'Reveal to players', exact: true }).click()
    await expect(toast(page)).toContainText('Players can read #1 now')
    await expect.poll(async () => (await getRecord(page, 'sessions', s1.id))?.visibility).toBe('players')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'sessions', s1.id))?.visibility).toBe('gm')
    await open(page, w)
    await expect(section.locator('.need', { hasText: 'still GM only' })).toBeVisible()
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
    await putBack(page, 'entities', copies.map((c) => [c.id as string, null]))
  }
})
