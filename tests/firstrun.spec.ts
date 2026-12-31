import type { Browser } from '@playwright/test'
import { expect, here, open, setView, test, type Device, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import { PORT } from './lib/server'
import { leaveFirstGame } from './lib/firstGame'

/**
 * The first run and the things that follow the campaign, on a laptop and a phone: the front page's
 * big button opens Vael Ardith at its Start here tour (Meridew is the second choice);
 * Getting started stays after the first campaign and goes when hidden or when all its steps are
 * done (the last ticks once the Toolbox has been opened; More brings it back, or says they're done), and never starts by itself in the example; Look
 * it up follows the game of the campaign on the Desk; a paused campaign is off the Desk, the Session
 * area and the players' next session until Carry on, except while a session of it is being played;
 * Planning turns Active by itself; and the date in the top bar opens Date and time, with nothing
 * GM-only for a player.
 */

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

const toast = (page: Page) => page.locator('.undo-toast')

/** Forgets what Getting started remembers about a world on this device (tests in one worker share the profile). */
const forgetFirstSteps = (page: Page, worldId: string) =>
  page.evaluate((id) => ['hidden', 'started', 'skipped', 'imported', 'toolbox', 'toolboxLooked', 'grand'].forEach((k) => localStorage.removeItem(`gettingStarted.${k}.${id}`)), worldId)

test('the big button on an empty shelf opens Vael Ardith at its Start here tour; Meridew is the second choice', async ({ browser, device }) => {
  test.setTimeout(150_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    const big = page.locator('.welcome-actions .primary')
    await expect(big).toContainText('Open the example, Vael Ardith')
    // One way to make a world on an empty shelf, and the other examples left to their books (FIRSTRUN-9).
    await expect(page.getByRole('button', { name: /New world/ })).toHaveCount(1)
    await expect(page.getByRole('button', { name: /as a world only/ })).toHaveCount(0)
    await expect(page.locator('.welcome-sample')).toContainText('Meridew')
    // On the shelf too, Vael Ardith comes first and Meridew says it is the small setting.
    const books = page.locator('.shelf.examples .book-example')
    await expect(books.first()).toContainText('Vael Ardith')
    await expect(books.nth(1)).toContainText('A small setting')
    await expect(books).toHaveCount(2)
    await big.click()
    await page.waitForURL(/\/w\/[^/]+\/p\/[^/]+/, { timeout: 120_000 })
    await expect(page.getByRole('heading', { name: 'Start Here', level: 1 })).toBeVisible()
    // Its maps and pictures carry on arriving, counted in the top bar.
    await expect(page.locator('.topbar .loading-chip')).toBeVisible({ timeout: 30_000 })
    // Maps meanwhile says they are on their way, never that the example has none (SPEED-4).
    await open(page, `${here(page).replace(/\/p\/.*$/, '')}/maps`)
    if (await page.locator('.topbar .loading-chip').isVisible()) await expect(page.locator('.still-arriving')).toContainText('still being drawn')
    await expect(page.locator('main .empty')).toHaveCount(0)
    // Back on the shelf, the example is there once: its book opens the copy already on this device.
    await page.goto('/')
    await expect(page.locator('.welcome')).toHaveCount(0)
    await expect(page.locator('.shelf.examples').getByRole('button', { name: /Vael Ardith/ })).toHaveCount(1)
    // Opened, it keeps its place first and its line, and says when it was made (FIRSTRUN-9, SAFETY-12).
    await expect(page.locator('.shelf.examples .book').first()).toContainText('The full example, with a Start here tour')
    await expect(page.locator('.shelf.examples .book').first()).toContainText('Made today')
    const count = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const r = indexedDB.open('ttrpg-campaign-manager')
          r.onsuccess = () => {
            const q = r.result.transaction('worlds').objectStore('worlds').getAll()
            q.onsuccess = () => (r.result.close(), resolve(q.result.filter((w: { example?: number }) => w.example).length))
          }
        }),
    )
    expect(count).toBe(1)
  } finally {
    await context.close()
  }
})

test('Getting started stays after the first campaign, goes when hidden, and More brings it back', async ({ browser, device }) => {
  test.setTimeout(90_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('First Steps World')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = here(page).split('?')[0]
    const start = page.locator('.getting-started')
    await expect(start).toBeVisible()
    await expect(start).toContainText('0 of 8 done')
    // It leads with one step, people and places in a worldbuilding world; bringing notes in waits at the foot (FIRSTRUN-16).
    await expect(start.locator('.getting-started-next')).toHaveAttribute('data-step', 'pages')
    await expect(start.locator('li[data-step]').last()).toHaveAttribute('data-step', 'import')
    // A world with no campaign is a worldbuilding world: no Session area, and the first steps are about the world.
    await expect(start.locator('[data-step="campaign"]')).toHaveCount(0)
    await expect(page.locator(device === 'phone' ? '.bottom-bar' : '.areas').getByRole('link', { name: /Session/ })).toHaveCount(0)
    // "Start from an export…" lands here with the importer open and in view, not somewhere below the fold.
    await open(page, `${w}?import=1`)
    await expect(page.locator('#getting-started-import')).toBeInViewport()
    await open(page, w)
    await page.getByRole('button', { name: 'Start a campaign in this world' }).click()
    await page.getByRole('dialog').getByLabel('Name').fill('The Long Road')
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
    await page.waitForURL(/\/c\//)
    await open(page, w)
    // Still there, with the campaign ticked.
    await expect(start).toBeVisible()
    await expect(start.locator('[data-step="campaign"]')).toHaveAttribute('data-done', 'yes')
    // A game world now: the party is the step to do next, then the first session (FIRSTRUN-6).
    await expect(start).toContainText('1 of 9 done')
    await expect(start.locator('.getting-started-next')).toHaveAttribute('data-step', 'party')
    await start.locator('.getting-started-next').getByRole('button', { name: 'Add player characters' }).click()
    await start.locator('form.add-party textarea').fill('Brannoc\nIsolde')
    await start.locator('form.add-party').getByRole('button', { name: /Add player characters/ }).click()
    await expect(start.locator('.getting-started-next')).toHaveAttribute('data-step', 'session')
    await expect(start.locator('[data-step="party"]')).toHaveAttribute('data-done', 'yes')
    await start.locator('.getting-started-next').getByRole('button', { name: 'Plan session #1' }).click()
    await page.waitForURL(/\/s\/[^/?]+\?tab=prep/)
    await open(page, w)
    await expect(start.locator('[data-step="session"]')).toHaveAttribute('data-done', 'yes')
    // (The party starts visible to players, so the reveal step is ticked too.)
    await expect(start).toContainText('4 of 9 done')
    await start.getByText('All the steps').click()
    // An optional step can be skipped.
    await start.locator('[data-step="invite"]').getByRole('button', { name: 'Skip' }).click()
    await expect(start.locator('[data-step="invite"]')).toHaveAttribute('data-done', 'yes')
    // The last step opens the Toolbox (More on a phone), and ticks once it has been opened.
    const toolbox = start.locator('[data-step="toolbox"]')
    await expect(toolbox).toHaveAttribute('data-done', 'no')
    await toolbox.getByRole('link', { name: device === 'phone' ? 'Open More' : 'Open the Toolbox' }).click()
    await expect(page).toHaveURL(/\/more$/)
    await open(page, w)
    await expect(toolbox).toHaveAttribute('data-done', 'yes')
    await expect(start).toContainText('6 of 9 done')
    await start.getByRole('button', { name: 'Hide' }).click()
    await expect(start).toHaveCount(0)
    await open(page, w)
    await expect(start).toHaveCount(0)
    // Toolbox › Getting started (on a phone, More › Getting started) brings it back.
    await open(page, `${w}/more`)
    await page.locator('main').getByRole('link', { name: /Getting started/ }).click()
    await expect(start).toBeVisible()
    await expect(page).not.toHaveURL(/start=1/)
    // It comes into view, wherever it sits on the Desk.
    await expect(start).toBeInViewport()
  } finally {
    await context.close()
  }
})

test('the example world doesn’t show Getting started on its Desk, however often it’s opened', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  await forgetFirstSteps(page, world.id)
  try {
    // While a world's pages are still being read it looks empty: that must not count as "new".
    for (let visit = 0; visit < 3; visit++) {
      await open(page, w)
      await expect(page.locator('.desk-strip')).toBeVisible()
      await expect(page.locator('.recently-opened, .needs-you').first()).toBeVisible()
      await expect(page.locator('.getting-started')).toHaveCount(0)
      await open(page, `${w}/more`)
    }
    expect(await page.evaluate((id) => localStorage.getItem(`gettingStarted.started.${id}`), world.id)).toBeNull()
  } finally {
    await forgetFirstSteps(page, world.id)
  }
})

test('Getting started, brought back in a world that is under way: hand-made pages don’t tick “Bring them in”, and it goes when all nine are done', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  await forgetFirstSteps(page, world.id)
  try {
    const start = page.locator('.getting-started')
    await open(page, `${w}?start=1`)
    await expect(start).toBeVisible()
    await expect(start).toBeInViewport()
    // The example has a campaign, a party, sessions, people and places, maps and revealed pages: six done.
    await expect(start).toContainText('6 of 9 done')
    const bringIn = start.locator('[data-step="import"]')
    // Its pages were never imported, so that step is still open, and says so honestly.
    await expect(bringIn).toHaveAttribute('data-done', 'no')
    await bringIn.getByRole('button', { name: 'Skip' }).click()
    await expect(bringIn).toHaveAttribute('data-done', 'yes')
    // The importer is still one press away after the step is ticked.
    await expect(bringIn.getByRole('button', { name: 'Import notes' })).toBeVisible()
    await start.locator('[data-step="invite"]').getByRole('button', { name: 'Skip' }).click()
    await expect(start).toContainText('8 of 9 done')
    // The last one ticks once the Toolbox has been opened, from the step or from anywhere else.
    await open(page, `${w}/more`)
    await open(page, w)
    // All eight ticked: the card goes by itself, and stays gone.
    await expect(page.locator('.needs-you')).toBeVisible()
    await expect(start).toHaveCount(0)
    await open(page, w)
    await expect(page.locator('.needs-you')).toBeVisible()
    await expect(start).toHaveCount(0)
    // Asked for again, there's nothing to show, and it says so.
    await open(page, `${w}?start=1`)
    await expect(toast(page)).toContainText('All nine first steps are done')
    await expect(start).toHaveCount(0)
  } finally {
    await forgetFirstSteps(page, world.id)
  }
})

test('Getting started doesn’t come back for the Toolbox step in a world that had finished the other steps', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  await forgetFirstSteps(page, world.id)
  try {
    // As a world left by the version before: the card started, its two optional steps skipped, the Toolbox step unknown.
    await page.evaluate((id) => {
      localStorage.setItem(`gettingStarted.started.${id}`, '1')
      localStorage.setItem(`gettingStarted.skipped.${id}`, 'import,invite')
    }, world.id)
    await open(page, w)
    await expect(page.locator('.needs-you')).toBeVisible()
    await expect(page.locator('.getting-started')).toHaveCount(0)
    await expect.poll(() => page.evaluate((id) => localStorage.getItem(`gettingStarted.toolbox.${id}`), world.id)).toBe('1')
  } finally {
    await forgetFirstSteps(page, world.id)
  }
})

test('Look it up follows the game of the campaign on the Desk', async ({ page, world }) => {
  const campaignId = world.dump.campaigns[0].id
  await open(page, `/w/${world.slug}/lookup`)
  const before = await patchRecord(page, 'campaigns', campaignId, { system: 'Daggerheart' })
  try {
    await open(page, `/w/${world.slug}/lookup`)
    await expect(page.getByRole('combobox', { name: 'Game' })).toHaveValue('Daggerheart')
    // Another game for a while, then back to the campaign's.
    await page.getByRole('combobox', { name: 'Game' }).selectOption('Pathfinder 2e')
    await page.getByRole('button', { name: 'Back to Daggerheart' }).click()
    await expect(page.getByRole('combobox', { name: 'Game' })).toHaveValue('Daggerheart')
  } finally {
    await putBack(page, 'campaigns', [[campaignId, before]])
  }
})

test('a paused campaign is off the Desk and the Session area, and Carry on brings it back', async ({ page, world }) => {
  const campaign = world.dump.campaigns[0]
  const w = `/w/${world.slug}`
  await open(page, w)
  const before = await getRecord(page, 'campaigns', campaign.id)
  try {
    await expect(page.locator('.desk-strip .primary')).toHaveAttribute('data-next', /play|prep|continue/)
    await open(page, `${w}/c/${campaign.id}`)
    await page.locator('.campaign-settings summary').click()
    await page.getByRole('combobox', { name: 'Status' }).selectOption('paused')
    await expect(toast(page)).toContainText('is paused')
    await open(page, w)
    await expect(page.locator('.desk-strip')).toContainText('No campaign being run')
    await expect(page.locator('.paused-campaigns')).toContainText(campaign.name)
    await open(page, `${w}/session`)
    await expect(page.locator('main')).toContainText('paused or finished')
    await open(page, w)
    await page.locator('.paused-campaigns').getByRole('button', { name: 'Carry on' }).click()
    await expect(toast(page)).toContainText('back on the Desk')
    await expect(page.locator('.desk-strip .primary')).toHaveAttribute('data-next', /play|prep|continue/)
    await expect(page.locator('.paused-campaigns')).toHaveCount(0)
  } finally {
    await putBack(page, 'campaigns', [[campaign.id, before]])
  }
})

test('a session being played keeps a paused campaign on the Desk, and starting one carries the campaign on', async ({ page, world }) => {
  const campaign = world.dump.campaigns[0]
  const s1 = world.session(1)
  const w = `/w/${world.slug}`
  await open(page, w)
  const before = await getRecord(page, 'campaigns', campaign.id)
  const beforeS1 = await getRecord(page, 'sessions', s1.id)
  const status = async () => (await getRecord(page, 'campaigns', campaign.id))?.status
  try {
    // Paused while #1 is still being played: it stays in sight until it's wrapped up.
    await patchRecord(page, 'campaigns', campaign.id, { status: 'paused' })
    await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now() })
    await open(page, w)
    await expect(page.locator(`.desk-strip[data-session="${s1.id}"] .primary`)).toHaveAttribute('data-next', 'continue')
    // Paused with nothing being played, then "Start playing" from the session itself: the campaign is Active again.
    await putBack(page, 'sessions', [[s1.id, beforeS1]])
    await open(page, `${w}/s/${s1.id}?tab=prep`)
    await page.locator('.session-strip').getByRole('button', { name: 'Start playing' }).click()
    await page.getByRole('dialog', { name: /^Start playing #/ }).getByRole('button', { name: 'Start playing' }).click()
    await expect.poll(status).toBe('active')
    // Taking the start back puts the campaign back as it was.
    await toast(page).getByRole('button', { name: 'Not started after all' }).click()
    await expect.poll(status).toBe('paused')
  } finally {
    await putBack(page, 'sessions', [[s1.id, beforeS1]])
    await putBack(page, 'campaigns', [[campaign.id, before]])
  }
})

test('a campaign in Planning turns Active when a session is marked played, and Undo puts it back', async ({ page, world }) => {
  const campaign = world.dump.campaigns[0]
  const s1 = world.session(1)
  const s2 = world.session(2)
  const w = `/w/${world.slug}`
  await open(page, w)
  const before = await getRecord(page, 'campaigns', campaign.id)
  const beforeWorld = await getRecord(page, 'worlds', world.id)
  const beforeS1 = await getRecord(page, 'sessions', s1.id)
  const beforeS2 = await getRecord(page, 'sessions', s2.id)
  const status = async () => (await getRecord(page, 'campaigns', campaign.id))?.status
  try {
    await patchRecord(page, 'campaigns', campaign.id, { status: 'planning' })
    await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now() })
    await open(page, `${w}/s/${s1.id}?end=1`)
    await page.getByRole('button', { name: 'Mark as played' }).first().click()
    await expect(toast(page)).toContainText('#1 marked played')
    await expect.poll(status).toBe('active')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(status).toBe('planning')
  } finally {
    await putBack(page, 'sessions', [
      [s1.id, beforeS1],
      [s2.id, beforeS2],
    ])
    await putBack(page, 'campaigns', [[campaign.id, before]])
    await putBack(page, 'worlds', [[world.id, beforeWorld]])
  }
})

test('players: a paused campaign has no next session and asks for no dates', async ({ page, world }) => {
  const campaign = world.dump.campaigns[0]
  const w = `/w/${world.slug}`
  await open(page, w)
  const before = await getRecord(page, 'campaigns', campaign.id)
  const soon = new Date(Date.now() + 3 * 86_400_000)
  const at = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}T19:00`
  await setView(page, world, 'player')
  try {
    // Booked and with a date poll open, then paused: players see neither.
    await patchRecord(page, 'campaigns', campaign.id, { status: 'paused', booked: { id: 'test-booked', at }, schedule: [{ id: 'test-date', at }] })
    await open(page, w)
    await expect(page.locator('.room-answers')).toContainText('Not set yet')
    await expect(page.locator('.room-when')).toHaveCount(0)
    // Carried on: the booked date is back.
    await patchRecord(page, 'campaigns', campaign.id, { status: 'active' })
    await open(page, w)
    await expect(page.locator('.room-answers')).toBeVisible()
    await expect(page.locator('.room-answers')).not.toContainText('Not set yet')
  } finally {
    await putBack(page, 'campaigns', [[campaign.id, before]])
    await setView(page, world, 'gm')
  }
})

test('the date in the top bar opens Date and time; a player sees no GM-only events there', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  // On a phone the date is a calendar button in the top bar.
  await page.locator('header.topbar a.world-date').click()
  await expect(page).toHaveURL(new RegExp(`${w}/date$`))
  await expect(page.getByRole('heading', { name: 'Date and time', level: 1 })).toBeVisible()
  await expect(page.locator('.date-today .world-today')).toBeVisible()
  await expect(page.getByRole('button', { name: '+1 day' })).toBeVisible()
  await expect(page.locator('.game-clock').getByRole('heading', { name: /Time of day/ })).toBeVisible()
  // The calendar itself is set up here: Edit calendar opens it, Done folds it away.
  await page.getByRole('button', { name: 'Edit calendar' }).click()
  await expect(page.locator('#settings-calendar')).toBeVisible()
  await page.locator('.page-header').getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('#settings-calendar')).toHaveCount(0)
  // "This month" follows the date: moved on a month, the grid shows the new month (Undo puts both back).
  const beforeWorld = await getRecord(page, 'worlds', world.id)
  try {
    const month = page.locator('.date-month .month-pick').getByRole('combobox', { name: 'Month' })
    const was = await month.inputValue()
    await expect(page.locator('.date-month .month-day.today')).toHaveCount(1)
    await page.getByRole('button', { name: '+1 month' }).click()
    await expect(month).not.toHaveValue(was)
    await expect(page.locator('.date-month .month-day.today')).toHaveCount(1)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(month).toHaveValue(was)
  } finally {
    await putBack(page, 'worlds', [[world.id, beforeWorld]])
  }
  // The GM's month has the sessions on their days.
  await open(page, `${w}/date`)
  await expect(page.locator('.date-month .month-item.session').first()).toBeVisible()
  // The old home of the time of day says where it went.
  await open(page, `${w}/clocks`)
  await page.locator('.clocks-moved').getByRole('link', { name: 'Date and time' }).click()
  await expect(page).toHaveURL(new RegExp(`${w}/date$`))

  // A player: the date and weather, no controls, no clock unless shown, and only events they can see.
  const hidden = world.dump.entities.filter((e) => e.type === 'event' && e.visibility === 'gm').map((e) => e.name)
  const hiddenSessions = world.dump.sessions.filter((x) => x.visibility !== 'players').map((x) => x.number)
  const shownSessions = world.dump.sessions.filter((x) => x.visibility === 'players').length
  await setView(page, world, 'player')
  try {
    await open(page, `${w}/date`)
    await expect(page.getByRole('heading', { name: 'Date and time', level: 1 })).toBeVisible()
    await expect(page.locator('.date-today .world-today')).toBeVisible()
    await expect(page.getByRole('button', { name: '+1 day' })).toHaveCount(0)
    await expect(page.locator('.game-clock')).toHaveCount(0)
    // The GM isn't showing the in-game time, so players get no clock at all.
    await expect(page.locator('.game-time-bar')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Edit calendar' })).toHaveCount(0)
    // Sessions the GM hasn't shown to players aren't on the month either.
    const chips = (await page.locator('.date-month .month-item.session').allInnerTexts()).map((t) => Number(t.replace(/\D/g, '')))
    for (const n of hiddenSessions) expect(chips).not.toContain(n)
    expect(chips.length).toBeLessThanOrEqual(shownSessions)
    const text = await page.locator('main').innerText()
    for (const name of hidden) expect(text).not.toContain(name)
    await expect(page.locator('header.topbar a.world-date')).toHaveAttribute('href', new RegExp(`${w}/date$`))
  } finally {
    await setView(page, world, 'gm')
  }
})

test('“Start from an export…” keeps “Running a game in it”: the first campaign is asked for, then the importer opens (FIRSTRUN-1)', async ({ browser, device }) => {
  test.setTimeout(90_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Imported Table')
    await page.getByLabel(/Running a game in it/).check()
    // On a phone the box's buttons stay in view at its foot (FIRSTRUN-2).
    const createButton = page.getByRole('button', { name: 'Create world' })
    await expect(createButton).toBeInViewport({ ratio: 1 })
    const box = (await page.getByRole('dialog').boundingBox())!
    const b = (await createButton.boundingBox())!
    expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height)
    await page.getByRole('button', { name: 'Start from an export…' }).click()
    await page.waitForURL(/\/w\/[^/]+\?import=1&campaign=1/)
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name').fill('The Imported Road')
    await dialog.getByRole('button', { name: 'Create' }).click()
    await page.waitForURL(/\/w\/[^/?]+\?import=1$/)
    // A world with a game: Session is there, and the importer is open.
    await expect(page.locator(device === 'phone' ? '.bottom-bar' : '.areas').getByRole('link', { name: 'Session', exact: true })).toBeVisible()
    await expect(page.locator('#getting-started-import')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('Getting started in a worldbuilding world points to Meridew, the example with no game (FIRSTRUN-5)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Quiet Lands')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    await page.locator('.getting-started').getByText('All the steps').click()
    const step = page.locator('.getting-started [data-step="example"]')
    await expect(step).toContainText('Meridew')
    await expect(step).not.toContainText('Vael Ardith')
    await expect(step.getByRole('button', { name: 'Open Meridew' })).toBeVisible()
  } finally {
    await context.close()
  }
})

test('the first minutes: the invite box from the first screen, a campaign box with a name and the games in order, lists that explain themselves, and a day-one word on keeping it safe (FIRSTRUN-10, 11, 13, SAFETY-3)', async ({ browser, device }) => {
  test.setTimeout(90_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    // The front page says where the work lives, and a player's way in is on the first screen (on a phone too).
    await expect(page.locator('.home-header')).toContainText('Saved in this browser on this device only')
    const jump = page.getByRole('button', { name: 'Paste your invite link' })
    await expect(jump).toBeInViewport()
    await jump.click()
    await expect(page.locator('#invite-link')).toBeFocused()
    await expect(page.locator('#invite-link')).toBeInViewport()

    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Testhold')
    await page.getByLabel(/Running a game in it/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await leaveFirstGame(page)
    const box = page.getByRole('dialog', { name: 'New campaign' })
    // A name to start from, one line on what a campaign is, and the game asked with none picked, the most played first.
    await expect(box.getByLabel('Name')).toHaveValue('The first campaign')
    await expect(box).toContainText('one group’s story in this world')
    const games = box.getByLabel('Which game?')
    await expect(games).toHaveValue('')
    const options = await games.locator('option').allTextContents()
    expect(options[1]).toBe('D&D 5e (2024)')
    expect(options.at(-1)).toBe('Other')
    await expect(box.getByRole('button', { name: 'Create' })).toBeEnabled()
    await box.getByRole('button', { name: 'Create' }).click()
    await page.waitForURL(/\/c\//)
    const w = here(page).replace(/\/c\/.*$/, '')

    // An empty list says what it holds, in its own words, with its first page inside the box.
    await open(page, `${w}/npcs`)
    const empty = page.locator('main .empty')
    await expect(empty).toContainText('No NPCs yet. Anyone the party may meet')
    await expect(empty.getByRole('button', { name: /New NPC/ })).toBeVisible()
    await expect(page.locator('main .page-header').getByRole('button', { name: /New NPC/ })).toHaveCount(0)

    // The Desk says on day one that the world lives only here, and Later puts it off until ten more pages.
    await open(page, w)
    const safe = page.locator('.keep-safe')
    await expect(safe).toContainText('This world is kept only in this browser, on this device.')
    await expect(safe.getByRole('button', { name: /Download a backup/ })).toBeVisible()
    await safe.getByRole('button', { name: 'Later' }).click()
    await expect(safe).toHaveCount(0)
    await open(page, w)
    await expect(page.locator('.getting-started')).toBeVisible()
    await expect(safe).toHaveCount(0)
    const worldId = await page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith('atlas.keepSafe.'))!.slice('atlas.keepSafe.'.length))
    await page.evaluate(
      (id) =>
        new Promise<void>((resolve) => {
          const r = indexedDB.open('ttrpg-campaign-manager')
          r.onsuccess = () => {
            const tx = r.result.transaction('entities', 'readwrite')
            for (let i = 0; i < 10; i++) tx.objectStore('entities').put({ id: `safe-${i}`, worldId: id, type: 'location', name: `Safe ${i}`, summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: Date.now(), updatedAt: Date.now() })
            tx.oncomplete = () => (r.result.close(), resolve())
          }
        }),
      worldId,
    )
    await open(page, w)
    await expect(safe).toContainText('10 pages so far, kept only in this browser')
    // A backup downloaded here and it says no more.
    await Promise.all([page.waitForEvent('download'), safe.getByRole('button', { name: /Download a backup/ }).click()])
    await expect(safe).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('a backup of a world still on the shelf can be put back over it, the world as it was kept until the GM is sure (SAFETY-12)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'The same on a phone; once is enough')
  test.setTimeout(90_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Restorehold')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = here(page).split('?')[0]
    await open(page, `${w}/settings?tab=data`)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download backup/ }).first().click()])
    const file = await download.path()
    await open(page, '/')
    const shelf = page.locator('.shelf').first()
    await expect(shelf.locator('.book', { hasText: 'Restorehold' })).toContainText('Made today')
    // Cancel writes nothing.
    await page.locator('input[type=file]').first().setInputFiles(file)
    const ask = page.getByRole('dialog', { name: 'Put it back over “Restorehold”, or keep both?' })
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await expect(shelf.locator('.book')).toHaveCount(1)
    // Over: the backup takes the name, the world as it was is kept beside it.
    await page.locator('input[type=file]').first().setInputFiles(file)
    await ask.getByRole('button', { name: 'Put it back over' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const note = page.locator('.restored-note')
    await expect(note).toContainText('The world as it was is still on your shelf as “Restorehold (before restoring)”')
    await open(page, '/')
    await expect(shelf.locator('.book')).toHaveCount(2)
    await expect(shelf.locator('.book', { hasText: 'Restorehold (before restoring)' })).toHaveCount(1)
    // Going back deletes the restored copy and gives the old one its name again.
    await shelf.locator('.book').filter({ hasNotText: 'before restoring' }).click()
    await note.getByRole('button', { name: 'Go back to the old one' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Go back to it' }).click()
    await expect(toast(page)).toContainText('Back to “Restorehold” as it was before the backup.')
    await open(page, '/')
    await expect(shelf.locator('.book')).toHaveCount(1)
    await expect(shelf.locator('.book')).toContainText('Restorehold')
    await expect(shelf.locator('.book')).not.toContainText('before restoring')
  } finally {
    await context.close()
  }
})

test('the same backup restored again asks about the world in use, never the copy kept “(before restoring)” (FIRSTRUN-3)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'The same on a phone; once is enough')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Twicehold')
    await page.getByLabel(/Just building it for now/).check()
    // A double-click on Create world makes one world (FIRSTRUN-4).
    await page.getByRole('button', { name: 'Create world' }).dblclick()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = here(page).split('?')[0]
    await open(page, '/')
    const books = page.locator('.shelf').first().locator('.book')
    await expect(books).toHaveCount(1)
    await open(page, `${w}/settings?tab=data`)
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Download backup/ }).first().click()])
    const file = await download.path()
    const ask = page.getByRole('dialog', { name: 'Put it back over “Twicehold”, or keep both?' })
    const names = async () => (await books.locator('b').allInnerTexts()).sort()
    const restore = async () => {
      await open(page, '/')
      await expect(books.first()).toBeVisible()
      await page.locator('input[type=file]').first().setInputFiles(file)
      await expect(ask).toContainText('renamed “Twicehold (before restoring)”')
      await ask.getByRole('button', { name: 'Put it back over' }).click()
      await page.waitForURL(/\/w\/[^/]+/)
      await open(page, '/')
    }
    await restore()
    await expect(books).toHaveCount(2)
    await restore()
    await expect(books).toHaveCount(3)
    await restore()
    await expect(books).toHaveCount(4)
    expect((await names()).map((n) => n.toLowerCase())).toEqual(['twicehold', 'twicehold (before restoring)', 'twicehold (before restoring) (2)', 'twicehold (before restoring) (3)'])
    // On another device: the first copy comes in without a word, the second asks about it.
    const other = await freshContext(browser, device)
    try {
      const there = await other.newPage()
      await there.goto('/')
      for (const again of [false, true]) {
        await open(there, '/')
        await there.locator('input[type=file]').first().setInputFiles(file)
        if (again) await there.getByRole('dialog', { name: 'Put it back over “Twicehold”, or keep both?' }).getByRole('button', { name: 'Cancel' }).click()
        else await there.waitForURL(/\/w\/[^/]+/)
      }
      await expect(there.locator('.shelf').first().locator('.book')).toHaveCount(1)
      // Not remembered (another browser's restore): the name is asked about instead.
      await there.evaluate(() => localStorage.removeItem('atlas.restores'))
      await there.locator('input[type=file]').first().setInputFiles(file)
      await expect(there.getByRole('dialog')).toContainText('is of a world called “Twicehold”, and a world of that name is on this device')
    } finally {
      await other.close()
    }
  } finally {
    await context.close()
  }
})

test('long names stay inside their books, and an import is told in whole words inside the screen (FIRSTRUN-6, 8, 11)', async ({ browser, device }) => {
  test.setTimeout(240_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    for (const name of ['Kjallarholmsvatnetshirewoodborough', 'The Very Long and Winding History of the Hollow Marches of the Eastern Reach and Its Many Lords']) {
      await open(page, '/')
      await page.getByRole('button', { name: /New world/ }).click()
      await page.getByLabel('Name').fill(name)
      await page.getByLabel(/Just building it for now/).check()
      await page.getByRole('button', { name: 'Create world' }).click()
      await page.waitForURL(/\/w\/[^/]+/)
    }
    await open(page, '/')
    const shelf = page.locator('.shelf').first()
    await expect(shelf.locator('.book')).toHaveCount(2)
    expect(await wide()).toBeLessThanOrEqual(1)
    const out = await shelf.locator('.book').evaluateAll((books) =>
      books.flatMap((b) => {
        const r = b.getBoundingClientRect()
        return [...b.children].filter((x) => { const c = x.getBoundingClientRect(); return c.right > r.right + 1 || c.bottom > r.bottom + 1 || x.scrollWidth > x.clientWidth + 1 }).map((x) => x.textContent)
      }),
    )
    expect(out).toEqual([])
    // An import that finds nothing names the app whose export it wanted, and a worldbuilding world hears no game words.
    // In a world with a short name: a long one in the top bar is another matter (FIRSTRUN-1).
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Combe')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/combe/)
    await open(page, '/w/combe/settings?tab=data')
    const kanka = page.locator('.import-sources > .row', { hasText: 'Kanka' }).locator('input[type=file]')
    await kanka.setInputFiles({ name: 'empty.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
    await expect(page.locator('#settings-import .error')).toHaveText('Couldn’t find any pages in those files. Check you picked the Kanka export.')
    await page.locator('.import-sources > .row', { hasText: 'Obsidian' }).locator('input[type=file]').first().setInputFiles({ name: 'Ada.md', mimeType: 'text/markdown', buffer: Buffer.from('---\ntype: npc\n---\nA guide.') })
    const card = page.locator('#settings-import .card').first()
    await expect(card).toContainText('Found 1 page from Markdown: 1 person.')
    await expect(card).toContainText('Everything comes in Private.')
    await expect(card).not.toContainText('GM only')
    expect(await wide()).toBeLessThanOrEqual(1)
    await card.getByRole('button', { name: 'Import 1 page' }).click()
    await expect(page.locator('#settings-import')).toContainText('✓ Added 1 page.')
  } finally {
    await context.close()
  }
})

test('a character brought in GM only is said to be hidden, not visible, in Getting started (JOURNEYS-18)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'The words are the same on a phone')
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Sheethold')
    await page.getByLabel(/Running a game in it/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await leaveFirstGame(page)
    const w = here(page).split('?')[0]
    await page.getByRole('dialog', { name: 'New campaign' }).getByRole('button', { name: 'Create', exact: true }).click()
    // The campaign's own page opens once it is saved. Loading another address before that would lose it, and
    // with no campaign the party's step asks for one instead of naming who is hidden.
    await page.waitForURL(/\/c\/[^/]+$/)
    await open(page, `${w}/settings?tab=data`)
    await page.getByRole('button', { name: 'Import character sheet' }).click()
    const dialog = page.getByRole('dialog', { name: 'Import a character sheet' })
    // A wrong file is answered where it can be seen, and points at the part by the name it has (FIRSTRUN-7, 27).
    await dialog.locator('input[type=file]').setInputFiles({ name: 'junk.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') })
    await expect(dialog.getByRole('alert')).toContainText('paste its text under “Any other sheet”')
    await expect(dialog.getByRole('alert')).toBeInViewport()
    await dialog.locator('input[type=file]').setInputFiles({
      name: 'wren.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ name: 'Sheet Wren', ancestry: 'Halfling', class: 'Thief', level: 2, title: 'Footpad', alignment: 'Neutral', stats: { STR: 8, DEX: 16, CON: 12, INT: 10, WIS: 11, CHA: 13 }, maxHitPoints: 7, armorClass: 14, gear: [], bonuses: [], goldRemaining: 0 })),
    })
    // It asks (question 5): unticked, so this one starts GM only.
    await dialog.getByRole('checkbox', { name: 'Can players see it?' }).uncheck()
    await page.getByRole('button', { name: 'Add the character' }).click()
    await expect(page.getByRole('heading', { name: 'Sheet Wren', level: 1 })).toBeVisible()
    await open(page, `${w}?start=1`)
    const step = page.locator('.getting-started [data-step="party"]')
    await expect(step).toContainText('Sheet Wren is still GM only, so no player can find or claim that one yet')
    await expect(step).not.toContainText('start visible')
  } finally {
    await context.close()
  }
})
