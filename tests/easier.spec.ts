import { test as plain, type BrowserContext, type Page } from '@playwright/test'
import { expect, open, test } from './fixtures'
import { fakeCloud, GM, type CloudState } from './lib/cloud'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { PORT } from './lib/server'

/**
 * The switches that make the app easier to use, kept on the device (src/deviceChoices.ts, question 25), on a laptop and
 * a phone: Text size (chosen in World settings and in a reader's own look, kept, put on before the first draw and by an
 * old #/ address too), notes that stay until they are closed, Alt+U to reach one, and the Lectern's single-letter keys
 * off. And in the account box, Sign out on every device (LIVE-2): what it asks of the server, what it says, and that a
 * server that says no leaves the person signed in. (Every screen at Larger: text-size.spec.ts. What a note that stays
 * holds back from players: sync-changes.spec.ts.)
 */

const forget = (page: Page) => page.evaluate(() => ['text.size', 'notes.stay', 'lectern.keys', 'lectern.view', 'codex.help'].forEach((k) => localStorage.removeItem(k)))
const rootSize = (page: Page) => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))

test('Text size is chosen beside the look, grows every word, is kept on the device, and Normal is as it was', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/settings?tab=device`)
  try {
    const normal = await rootSize(page)
    const box = page.getByRole('radiogroup', { name: /Text size/ })
    await expect(box.getByRole('radio', { name: 'Normal' })).toBeChecked()
    await box.getByRole('radio', { name: 'Larger' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-text', 'larger')
    expect((await rootSize(page)) / normal).toBeCloseTo(1.4, 1)
    // The arrow keys move the choice, as in any set of choices.
    await page.keyboard.press('ArrowLeft')
    await expect(box.getByRole('radio', { name: 'Large', exact: true })).toBeChecked()
    await expect(box.getByRole('radio', { name: 'Large', exact: true })).toBeFocused()
    expect((await rootSize(page)) / normal).toBeCloseTo(1.2, 1)
    // Kept, and there before the app has drawn anything (public/look.js), at an old # address too.
    await page.goto(`/#/w/${world.slug}/npcs`, { waitUntil: 'commit' })
    await page.waitForFunction(() => document.documentElement.dataset.text === 'large')
    await expect(page.locator('.app-shell main h1')).toBeVisible()
    expect((await rootSize(page)) / normal).toBeCloseTo(1.2, 1)
    await open(page, `/w/${world.slug}/settings?tab=device`)
    await box.getByRole('radio', { name: 'Normal' }).click()
    await expect(page.locator('html')).not.toHaveAttribute('data-text', /./)
    expect(await rootSize(page)).toBe(normal)
  } finally {
    await forget(page)
  }
})

test('a note goes by itself, or stays until it is closed where that is asked; Alt+U goes to it', async ({ page, world, device }) => {
  test.setTimeout(90_000)
  const note = page.locator('.undo-toast')
  // (a small thing with a note and an Undo of its own)
  const hideTips = async () => {
    const tip = page.locator('.help[data-topic="dateAndTime"]').first()
    await tip.getByRole('button', { name: 'What’s this?' }).click()
    await tip.getByRole('button', { name: 'Hide all tips' }).click()
    await expect(note).toBeVisible()
    await page.mouse.move(300, 300)
  }
  try {
    await open(page, `/w/${world.slug}/date`)
    await hideTips()
    await expect(note).toHaveCount(0, { timeout: 30_000 })
    await page.evaluate(() => localStorage.removeItem('codex.help'))

    await open(page, `/w/${world.slug}/settings?tab=device`)
    const tick = page.getByRole('checkbox', { name: 'Keep notes until I close them' })
    await expect(tick).not.toBeChecked()
    await tick.check()
    await page.evaluate(() => localStorage.removeItem('codex.help'))
    await open(page, `/w/${world.slug}/date`)
    await hideTips()
    await page.waitForTimeout(22_000)
    await expect(note).toBeVisible()
    if (device !== 'phone') {
      // One press from anywhere, though the note stands at the end of the page; not while typing, where Alt+U writes ü on a Mac.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.keyboard.press('Alt+u')
      await expect(note.getByRole('button', { name: 'Undo' })).toBeFocused()
      await page.keyboard.press('Tab')
      await expect(note.getByRole('button', { name: 'Close' })).toBeFocused()
    }
    await note.getByRole('button', { name: 'Close' }).click()
    await expect(note).toHaveCount(0)
  } finally {
    await forget(page)
  }
})

test('the Lectern’s single-letter keys can be switched off, in the settings or in their own list, and the list still opens', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'keys are for a keyboard')
  const lectern = `/w/${world.slug}/s/${world.session(1).id}/lectern`
  await open(page, lectern)
  await page.evaluate(() => localStorage.setItem('lectern.view', 'panels'))
  await open(page, lectern)
  const list = page.getByRole('dialog').filter({ hasText: 'Keyboard shortcuts' })
  try {
    await page.locator('body').click({ position: { x: 5, y: 400 } })
    await page.keyboard.press('?')
    await expect(list).toBeVisible()
    await list.getByRole('checkbox', { name: 'Single-letter keys at the Lectern' }).uncheck()
    await expect(list.locator('dl')).toHaveClass(/off/)
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/lectern-keys-off.png` })
    // (Escape puts the list away from its own tick, letters or no letters)
    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
    await page.locator('main h1').first().click()
    await page.keyboard.press('?')
    await page.waitForTimeout(400)
    await expect(list).toHaveCount(0)
    // In World settings › This device too, and on again there.
    await open(page, `/w/${world.slug}/settings?tab=device`)
    const tick = page.getByRole('checkbox', { name: 'Single-letter keys at the Lectern' })
    await expect(tick).not.toBeChecked()
    await tick.check()
    await open(page, lectern)
    await page.locator('body').click({ position: { x: 5, y: 400 } })
    await page.keyboard.press('?')
    await expect(list).toBeVisible()
  } finally {
    await forget(page)
  }
})

test('a reader finds Text size and the notes’ tick beside their own look, and no Lectern', async ({ page, world }) => {
  await open(page, '/')
  await offline(page)
  const copy = await makePlayerCopy(page, world, 'wiki')
  try {
    await open(page, `/w/${copy.id}`)
    const mine = page.locator('#own-look')
    await mine.scrollIntoViewIfNeeded()
    await mine.getByRole('radio', { name: 'Larger' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-text', 'larger')
    await expect(mine.getByRole('checkbox', { name: 'Keep notes until I close them' })).not.toBeChecked()
    await expect(page.getByText('Single-letter keys')).toHaveCount(0)
    await mine.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/reader-larger.png` })
  } finally {
    await forget(page)
    await copy.remove()
  }
})

// ---------- the account box, with a pretend cloud ----------

const cloud = (): CloudState => ({ worldId: crypto.randomUUID(), world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] })
async function signedIn(context: BrowserContext, page: Page, answer: { status: number; body: string }) {
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  await fakeCloud(context, cloud())
  const asked: string[] = []
  await context.route('**/auth/v1/logout**', (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('scope') ?? '')
    return route.fulfill({ ...answer, contentType: 'application/json' })
  })
  await page.goto(`http://localhost:${PORT}/`)
  await page.getByRole('button', { name: new RegExp(GM.email) }).click()
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible()
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/account-box.png` })
  await page.getByRole('button', { name: 'Sign out on every device…' }).click()
  return asked
}

plain('“Sign out on every device…” asks first, says it deletes nothing, and ends every sign-in of the account', async ({ page, context }) => {
  const asked = await signedIn(context, page, { status: 204, body: '' })
  const ask = page.getByRole('dialog', { name: 'Sign out on every device?' })
  await expect(ask).toContainText('Nothing is deleted')
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/account-everywhere.png` })
  await ask.getByRole('button', { name: 'Cancel' }).click()
  expect(asked).toEqual([])
  await page.getByRole('button', { name: 'Sign out on every device…' }).click()
  await ask.getByRole('button', { name: 'Sign out everywhere' }).click()
  const done = page.getByRole('dialog', { name: 'Signed out' })
  await expect(done).toContainText('You’re signed out on every device. Worlds saved on them are still there.')
  expect(asked).toEqual(['others', 'global'])
  await done.getByRole('button', { name: 'Close' }).last().click()
  await expect(page.getByRole('button', { name: new RegExp(GM.email) })).toHaveCount(0)
})

plain('when the server can’t end the sign-ins, it says so and this device stays signed in', async ({ page, context }) => {
  const asked = await signedIn(context, page, { status: 500, body: '{"message":"no"}' })
  await page.getByRole('button', { name: 'Sign out everywhere' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'You’re still signed in everywhere.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible()
  // (the others are asked first: Supabase would forget this device's own sign-in even on a no)
  expect([...new Set(asked)]).toEqual(['others'])
})
