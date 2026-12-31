import type { Browser } from '@playwright/test'
import { expect, open, test, type Device, type Page } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { getRecord } from './lib/records'
import { PORT } from './lib/server'

/**
 * The front page and moving in (question 22 of the look at everything, 28 December 2026), on a
 * laptop and a phone: worlds waiting in the account come first; an address nothing answers to says
 * so; each book has a ⋯ to rename, back up or delete the world; the starter worlds stand in two
 * columns; a new world's box ends on Cancel and Create world; and a password can be looked at.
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

const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const world = (id: string, name: string, more: object = {}) => ({ id, name, system: 'D&D 5e (2024)', description: '', createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000, ...more })
const note = (page: Page) => page.locator('.undo-toast')

test('a world waiting in the account comes before the shelf, and before the examples (LIVE-9)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state: CloudState = { worldId: '11111111-1111-4111-8111-111111111111', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const page = await context.newPage()
    await page.goto('/')
    const waiting = page.locator('.waiting-worlds')
    await expect(waiting.getByRole('heading', { name: 'In your cloud, not on this device' })).toBeVisible()
    await expect(waiting).toContainText('Inbox world')
    await expect(waiting.getByRole('button', { name: 'Open on this device' })).toBeVisible()
    // First of everything with a heading: the shelf, the note about it and the examples come after.
    expect((await page.locator('main h2, .home h2').allInnerTexts())[0]).toMatch(/In your cloud/i)
    // With one waiting, nobody is told how to turn sync on elsewhere.
    await expect(page.getByText('Made a world on another device?')).toHaveCount(0)
    expect(await wide(page)).toBeLessThanOrEqual(1)
  } finally {
    await context.close()
  }
})

test('an empty shelf has no heading over nothing, and says how a world comes over from another device (FIRSTRUN-31, JOURNEYS-28)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await expect(page.getByText('Made a world on another device? There, turn on sync for it')).toBeVisible()
    await expect(page.getByRole('heading', { name: /Your worlds/ })).toHaveCount(0)
    await putRows(page, 'worlds', [world('front-one', 'Combe')])
    await page.reload()
    await expect(page.getByRole('heading', { name: /Your worlds/ })).toBeVisible()
    // A world with no campaign names no game system.
    await expect(page.locator('.book', { hasText: 'Combe' })).toContainText('Worldbuilding')
    await expect(page.locator('.book', { hasText: 'Combe' })).not.toContainText('D&D')
  } finally {
    await context.close()
  }
})

test('an address nothing answers to says so, on the front page and on a table screen’s address (FIRSTRUN-14)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await expect(page.getByText('There’s nothing at that address')).toHaveCount(0)
    await page.goto('/wurld/combe')
    await expect(page.getByText('There’s nothing at that address. It may have been mistyped')).toBeVisible()
    expect(await wide(page)).toBeLessThanOrEqual(1)
    for (const lost of ['/screen/nope', '/master/nope']) {
      await page.goto(lost)
      await page.getByRole('link', { name: 'Go to your worlds' }).click()
      await expect(page).toHaveURL(/\/$/)
    }
  } finally {
    await context.close()
  }
})

test('each book’s ⋯ renames the world with Undo, backs it up, and deletes it with the same question as World settings (FIRSTRUN-31)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    // (said once the app has opened its own database, so the test never makes one first)
    await expect(page.getByText('Made a world on another device?')).toBeVisible()
    await putRows(page, 'worlds', [
      world('front-one', 'Combe'),
      world('front-two', 'Another World'),
      world('front-theirs', 'Someone Else’s', { shared: { token: 'x', updatedAt: 1 } }),
    ])
    await page.reload()
    const place = (name: string) => page.locator('.book-place', { hasText: name })
    // A world someone else runs has no ⋯: it isn't yours to rename.
    await expect(place('Another World').getByRole('button', { name: 'More' })).toBeVisible()
    await expect(place('Someone Else’s')).toHaveCount(1)
    await expect(place('Someone Else’s').getByRole('button', { name: 'More' })).toHaveCount(0)
    const more = place('Combe').getByRole('button', { name: 'More' })
    await expect(more).toHaveAccessibleDescription('Combe')

    // Rename, by the keyboard: the menu opens on its first line, and focus comes back to the ⋯.
    await more.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menuitem', { name: 'Rename…' })).toBeVisible()
    await page.getByRole('menuitem', { name: 'Rename…' }).press('Enter')
    const box = page.getByRole('dialog', { name: 'Rename “Combe”' })
    await expect(box.getByLabel('Name')).toBeFocused()
    await box.getByLabel('Name').fill('Combe Regis')
    await page.keyboard.press('Enter')
    await expect(box).toHaveCount(0)
    await expect(place('Combe Regis')).toBeVisible()
    await expect(place('Combe Regis').getByRole('button', { name: 'More' })).toBeFocused()
    expect((await getRecord(page, 'worlds', 'front-one')).name).toBe('Combe Regis')
    await note(page).getByRole('button', { name: 'Undo' }).click()
    await expect(place('Combe Regis')).toHaveCount(0)
    expect((await getRecord(page, 'worlds', 'front-one')).name).toBe('Combe')

    // Back up: the file, under the world's name.
    await place('Combe').getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: 'Back up…' }).click()
    const saved = page.waitForEvent('download')
    await page.getByRole('dialog').locator('button.primary').click()
    expect((await saved).suggestedFilename()).toMatch(/combe/i)

    // Delete: nothing goes until the name is typed.
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await place('Combe').getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: 'Delete…' }).click()
    const sure = page.getByRole('dialog')
    await expect(sure).toContainText('Combe')
    const yes = sure.getByRole('button', { name: /^Delete/ })
    await expect(yes).toBeDisabled()
    await sure.getByRole('textbox').fill('Combe')
    await yes.click()
    await expect(place('Combe')).toHaveCount(0)
    await expect(place('Another World')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('the starter worlds stand in two columns, and the new world’s box ends on Cancel and Create world (FIRSTRUN-23, 29)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    const foot = page.locator('.new-world-foot')
    await expect(foot.getByRole('button')).toHaveText(['Cancel', 'Create world'])
    await foot.getByRole('button', { name: 'Cancel' }).click()
    await expect(foot).toHaveCount(0)
    await page.getByRole('button', { name: /starter world/i }).first().click()
    const cards = page.locator('.kit-choices .kit-choice')
    await expect(cards.first()).toBeVisible()
    const at = await cards.evaluateAll((all) => all.slice(0, 2).map((c) => ({ x: Math.round(c.getBoundingClientRect().x), y: Math.round(c.getBoundingClientRect().y) })))
    // Side by side on a laptop; on a phone there is room for one.
    if (device === 'laptop') expect(at[1].y).toBe(at[0].y)
    else expect(at[1].x).toBe(at[0].x)
    expect(await wide(page)).toBeLessThanOrEqual(1)
  } finally {
    await context.close()
  }
})

test('a password can be looked at while it is typed, and is dots again when asked (FIRSTRUN-35)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await open(page, '/')
    await page.getByRole('button', { name: /^Sign in/ }).first().click()
    const box = page.getByLabel('Password', { exact: true })
    await box.fill('lantern-and-oak-7')
    await expect(box).toHaveAttribute('type', 'password')
    const eye = page.getByRole('button', { name: 'Show password' })
    await expect(eye).toHaveAttribute('aria-pressed', 'false')
    // Reached by Tab, straight after the box, and pressing it never sends the form.
    await box.focus()
    await page.keyboard.press('Tab')
    await expect(eye).toBeFocused()
    await page.keyboard.press('Space')
    await expect(box).toHaveAttribute('type', 'text')
    await expect(box).toHaveValue('lantern-and-oak-7')
    await expect(eye).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Space')
    await expect(box).toHaveAttribute('type', 'password')
    if (device === 'phone') {
      const r = (await eye.boundingBox())!
      expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(44)
    }
  } finally {
    await context.close()
  }
})
