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
  await page.getByLabel(game ? /Running a game in it/ : /Just building it for now/).check()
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

test('“What’s this world for?” starts with neither answer, and Create world waits for one (the owner’s answer 5a)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Undecided World')
    const building = page.getByLabel(/Just building it for now/)
    const game = page.getByLabel(/Running a game in it/)
    await expect(building).not.toBeChecked()
    await expect(game).not.toBeChecked()
    const create = page.getByRole('button', { name: 'Create world' })
    await expect(create).toBeDisabled()
    await expect(page.getByText('Pick one of the two answers above to create the world.')).toBeVisible()
    // Enter in the name box doesn't make it either.
    await page.getByLabel('Name').press('Enter')
    await expect(page.getByRole('dialog', { name: 'New world' })).toBeVisible()
    await game.check()
    await expect(create).toBeEnabled()
    await expect(page.getByText('Pick one of the two answers above to create the world.')).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('the campaign box cancelled: the address forgets it, the Desk asks with a full-size Start a campaign, and before the first session the table tools say Plan a session first', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    // A small laptop (1366 × 657): the button must be there without scrolling.
    if (device !== 'phone') await page.setViewportSize({ width: 1366, height: 657 })
    const w = await newWorld(page, 'Put Off World', true)
    expect(new URL(page.url()).search).toBe('?campaign=1')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    // Cancel clears ?campaign=1, so a reload doesn't open the box again (challenge-facts-c).
    await expect.poll(() => new URL(page.url()).search).toBe('')
    await page.reload()
    await expect(page.locator('.world-so-far')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const start = page.getByRole('button', { name: 'Start a campaign', exact: true })
    await expect(start).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Start a campaign in this world' })).toHaveCount(0)
    await start.click()
    await page.getByRole('dialog').getByLabel('Name').fill('The Long Road')
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click()
    await page.waitForURL(/\/c\//)

    // A campaign and no session yet: the table tools are still in the Toolbox and in search, saying what to do first.
    await open(page, `${w}/more`)
    const dice = page.locator('.more-item[data-id="dice"]')
    await expect(dice).toContainText('Plan a session first')
    await expect(dice).toHaveAttribute('href', `${w}/session`)
    for (const id of ['initiative', 'sceneart', 'speaking', 'cards']) await expect(page.locator(`.more-item[data-id="${id}"]`)).toContainText('Plan a session first')
    await page.keyboard.press('Control+k')
    const box = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
    await box.fill('initiative')
    const hit = page.getByRole('dialog', { name: 'Search' }).getByRole('button', { name: /^Initiative Plan a session first$/ })
    await expect(hit).toBeVisible()
    await expect(hit).toContainText('Plan a session first')
    await hit.click()
    await expect.poll(() => here(page)).toBe(`${w}/session`)
  } finally {
    await context.close()
  }
})

test('a world made “Just building it for now” isn’t nagged: the quiet line at the foot, no table tools, and no Party button on its maps', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    const w = await newWorld(page, 'Quiet Building World')
    await expect(page.locator('.world-so-far')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start a campaign in this world' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start a campaign', exact: true })).toHaveCount(0)
    // The Toolbox keeps its game tools out of sight here (no “Plan a session first”).
    await open(page, `${w}/more`)
    await expect(page.locator('.more-item[data-id="dice"]')).toHaveCount(0)
    await expect(page.getByText('Plan a session first')).toHaveCount(0)
    // A map: no Party button among its tools (a `hidden` mark used to lose to the button's own style, MAP-4).
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 700
      c.height = 500
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#6b5a45'
      ctx.fillRect(0, 0, 700, 500)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    })
    await open(page, `${w}/maps`)
    await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: 'Vale.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await page.waitForURL(/\/maps\/[^/]+$/)
    await expect(page.locator('.map-tools button', { hasText: 'Region' })).toBeVisible()
    await expect(page.locator('.map-tools button', { hasText: /^\s*Party\s*$/ })).toHaveCount(0)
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
