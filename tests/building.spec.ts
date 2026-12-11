import type { Browser } from '@playwright/test'
import { expect, here, open, test, type Device, type Page } from './fixtures'
import { PORT } from './lib/server'

/**
 * Worldbuilding worlds, on a laptop and a phone: a world with no campaign shows no game tools
 * (no Session area, no Campaign area, History stays, pages say Private and Public, an NPC is a
 * Person); starting a campaign brings the game back; "Hide game tools" in World settings tucks it
 * away again. And text boxes: the grip along the bottom edge drags a box taller, the height is
 * remembered, and "Write full screen" gives the box the whole window.
 */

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

const areas = (page: Page, device: Device) => page.locator(device === 'phone' ? '.bottom-bar' : '.areas')

async function newWorld(page: Page, name: string, game = false) {
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill(name)
  if (game) await page.getByLabel(/Running a game in it/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  return here(page).split('?')[0]
}

test('a world with no campaign is a worldbuilding world; a campaign brings the game back, and the switch hides it again', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    const w = await newWorld(page, 'Quiet Marches')
    // The menus: no Session or Campaign, and History is there (on a phone, the bar's Story is called History).
    await expect(areas(page, device).getByRole('link', { name: /Atlas/ })).toBeVisible()
    await expect(areas(page, device).getByRole('link', { name: /Session/ })).toHaveCount(0)
    await expect(areas(page, device).getByRole('link', { name: /Story/ })).toHaveCount(0)
    await expect(areas(page, device).getByRole('link', { name: 'History', exact: true })).toBeVisible()
    await expect(areas(page, device).getByRole('link', { name: 'Campaign', exact: true })).toHaveCount(0)
    // The Desk is about the world.
    await expect(page.locator('.world-so-far')).toBeVisible()
    await expect(page.locator('.needs-you')).toHaveCount(0)
    // A new person: "Person", not "NPC", and Private or Public, with nothing about players.
    await page.getByRole('button', { name: 'New page', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: /NPC/ })).toHaveCount(0)
    await expect(page.getByRole('menuitem', { name: /Quest/ })).toHaveCount(0)
    await page.getByRole('menuitem', { name: /Person/ }).click()
    const vis = page.locator('.vis-choice')
    await expect(vis.getByRole('button', { name: 'Private' })).toBeVisible()
    await expect(vis.getByRole('button', { name: 'Public' })).toBeVisible()
    await expect(page.locator('form.editor')).not.toContainText('GM only')
    await expect(page.locator('form.editor')).not.toContainText('GM notes')
    await expect(page.locator('form.editor')).toContainText('Private notes')
    await expect(page.locator('form.editor')).not.toContainText('Secret for')
    // The timeline is one history.
    await open(page, `${w}/timeline`)
    await expect(page.locator('main')).not.toContainText('campaign')

    // A campaign: the game is back, in its own words.
    await open(page, w)
    await page.getByRole('button', { name: 'Start a campaign in this world' }).click()
    await page.getByRole('dialog').getByLabel('Name').fill('The Long Road')
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
    await page.waitForURL(/\/c\//)
    await open(page, w)
    await expect(areas(page, device).getByRole('link', { name: 'Session', exact: true })).toBeVisible()
    await expect(areas(page, device).getByRole('link', { name: device === 'phone' ? 'Story' : 'Campaign', exact: true })).toBeVisible()
    await expect(page.locator('.world-so-far')).toHaveCount(0)
    await page.getByRole('button', { name: 'New page', exact: true }).click()
    await expect(page.getByRole('menuitem', { name: /NPC/ })).toBeVisible()
    await page.keyboard.press('Escape')

    // The switch in World settings › Features tucks the game away without deleting anything.
    await open(page, `${w}/settings?tab=features`)
    const box = page.locator('#settings-game').getByRole('switch', { name: 'Game tools' })
    await expect(box).toHaveAttribute('aria-checked', 'true')
    // The change is saved first and shows a moment later.
    await box.click()
    await expect(box).toHaveAttribute('aria-checked', 'false')
    await expect(areas(page, device).getByRole('link', { name: /Session/ })).toHaveCount(0)
    await open(page, w)
    await expect(page.locator('.world-so-far')).toBeVisible()
    await page.getByRole('button', { name: 'Show game tools' }).click()
    await expect(areas(page, device).getByRole('link', { name: 'Session', exact: true })).toBeVisible()
  } finally {
    await context.close()
  }
})

test('“Running a game in it” on the new-world form goes straight on to the first campaign', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await newWorld(page, 'Table World', true)
    await expect(page.getByRole('dialog').getByLabel('Name')).toBeVisible()
  } finally {
    await context.close()
  }
})

test('text boxes: the grip drags a box taller and remembers it, and Write full screen fills the window', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    const w = await newWorld(page, 'Tall Boxes')
    await page.getByRole('button', { name: 'New page', exact: true }).click()
    await page.getByRole('menuitem', { name: /Place/ }).click()
    const editor = page.locator('.text-editor').first()
    await editor.getByRole('button', { name: 'Markdown' }).click()
    const text = editor.locator('textarea')
    const grip = editor.locator('.grip')
    await grip.scrollIntoViewIfNeeded()
    const before = (await text.boundingBox())!.height
    // Dragged by hand: down 160, as a mouse or a finger would.
    await grip.dispatchEvent('pointerdown', { clientY: 300, pointerId: 1, bubbles: true })
    await grip.dispatchEvent('pointermove', { clientY: 460, pointerId: 1, bubbles: true })
    await grip.dispatchEvent('pointerup', { clientY: 460, pointerId: 1, bubbles: true })
    const after = (await text.boundingBox())!.height
    expect(Math.round(after - before)).toBe(160)
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('box.height.')).length)).toBe(1)
    // Double-click fits the text: an empty box goes back to a small one.
    await grip.dblclick()
    expect((await text.boundingBox())!.height).toBeLessThan(after)

    // Full screen and back.
    await editor.getByRole('button', { name: 'Write full screen' }).click()
    await expect(editor).toHaveClass(/full/)
    const size = page.viewportSize()!
    expect((await editor.boundingBox())!.height).toBeGreaterThan(size.height - 4)
    await page.keyboard.press('Escape')
    await expect(editor).not.toHaveClass(/full/)
    // The formatted editor has the grip too.
    await editor.getByRole('button', { name: 'Formatted' }).click()
    await expect(editor.locator('.pm-editor .grip')).toBeVisible()
    expect(w).toBeTruthy()
  } finally {
    await context.close()
  }
})
