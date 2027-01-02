import type { Browser } from '@playwright/test'
import { expect, go, here, open, setView, test, type Device, type Page } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { getRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'

/**
 * Everything under More, on a laptop and a phone: the More page lists only what the viewer can
 * open; World settings' tabs are steps in Back; each quick remove on these screens comes back with
 * Undo; showing or giving something to players says first what they'll see; and turning off a
 * link or sync says what stops working before it happens (with a pretend cloud, tests/lib/cloud.ts).
 * Each test puts back what it changed. SHOTS_DIR=<folder> saves screenshots of these screens.
 */

const toast = (page: Page) => page.locator('.undo-toast')
const undo = (page: Page) => toast(page).locator('.undo-button')

/**
 * Show players › Spreads › “+ New spread” (on the Show players screen): several at once lives in that one tab (it was also a
 * block of its own under it, PLAY-5). On a laptop the choices start open beside the TV; on a phone, behind
 * “Show something…”.
 */
async function newSpread(page: Page) {
  const something = page.getByRole('button', { name: /^Show something/ })
  if (await something.isVisible()) await something.click()
  await page.getByRole('tab', { name: 'Spreads' }).click()
  await expect(page.getByRole('heading', { name: /Several at once/ })).toHaveCount(0)
  await page.getByRole('button', { name: '+ New spread' }).click()
}

async function shot(page: Page, name: string) {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true })
}

/** The GM tools, by their names on the More page (a tile, or a card that is the screen). */
const GM_TOOLS = ['Music', 'Old corkboards', 'Files', 'World settings']
/** The screens on the Worldbuilding kit's card as links (24a). */
const KIT_SCREENS = ['generators', 'lookup', 'archivist']
/** Moved off the More page into World settings (search still finds them: search.spec.ts). World settings is the one way into settings there. */
const SEARCH_ONLY = ['templates', 'import', 'deleted', 'print', 'players', 'backups']

test.describe('the More page (the GM’s Toolbox)', () => {
  test('the GM’s Toolbox: the starred few, a card per screen with its tools as links, the screens on their own, counts, where each tool lives, and stars (3c, 4a)', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}/more`)
    for (const g of ['Starred', 'Every screen', 'On their own']) await expect(page.getByRole('heading', { name: g, exact: true })).toBeVisible()
    // The More groups are the data now, not headings.
    for (const g of ['At the table', 'Worldbuilding kit', 'Keeping the world', 'At the Lectern']) await expect(page.getByRole('heading', { name: g, exact: true })).toHaveCount(0)
    // Below the starred few, each screen once: a card (Generators, World settings) or a tile on its own.
    const listed = page.locator('.more-group:not(.toolbox-starred)')
    const named = (t: string) => listed.locator('.more-item b, .toolbox-card-head > b').filter({ hasText: new RegExp(`^${t}$`) })
    for (const t of GM_TOOLS) await expect(named(t), t).toHaveCount(1)
    // Generators, Look it up and the Archivist are links on the Worldbuilding kit's card, once (24a), and no card of their own.
    const kit = page.locator('.toolbox-card[data-screen="kit"]')
    await expect(kit.locator('.toolbox-card-head > b')).toHaveText('Worldbuilding kit')
    await expect(kit.locator('.toolbox-open')).toHaveCount(0)
    for (const id of KIT_SCREENS) {
      await expect(kit.locator(`.toolbox-link a[data-id="${id}"]`), id).toHaveCount(1)
      await expect(listed.locator(`[data-id="${id}"]`), id).toHaveCount(1)
    }
    for (const id of ['generators', 'lookup']) await expect(page.locator(`.toolbox-card[data-screen="${id}"]`)).toHaveCount(0)
    for (const id of SEARCH_ONLY) await expect(page.locator(`main [data-id="${id}"]`)).toHaveCount(0)
    // The players' scratchpad needs players: not offered in a world without sync.
    await expect(page.getByRole('link', { name: /scratchpad/i })).toHaveCount(0)
    // Counts where they help: the corkboard, the files with their size, the GM's own tables on Generators' card.
    await expect(listed.locator('.more-item[data-id="boards"] .more-count')).toHaveText('1')
    await expect(listed.locator('.more-item[data-id="assets"] .more-count')).toHaveText(/^\d+ · [\d.]+ (KB|MB|GB)$/)
    await expect(kit.locator('.toolbox-link:has(a[data-id="generators"]) .more-count')).toHaveText(/^\d+$/)
    // A card opens its screen, or its list where a screen needs picking first.
    const mapCard = page.locator('.toolbox-card[data-screen="map"]')
    await expect(mapCard.locator('.toolbox-open')).toHaveText('Open Maps')
    await expect(mapCard.locator('.toolbox-open')).toHaveAttribute('href', `/w/${world.slug}/maps`)
    await expect(page.locator('.toolbox-card[data-screen="lectern"] .toolbox-open')).toHaveAttribute('href', /\/lectern$/)
    // A tool inside another screen is a link on that screen's card, and says exactly where it is when pointed at.
    // On a laptop a map's tools are buttons along its top; on a phone they wait behind “All tools” (MAP-6).
    const hexes = mapCard.locator('a[data-id="hexcrawl"]')
    await expect(hexes).toHaveAttribute('title', device === 'phone' ? 'In Maps (open a map › All tools › Map settings › Hexes)' : 'In Maps (open a map › Build › Map settings › Hexes)')
    await expect(page.locator('main a[title*="Tools ›"]')).toHaveCount(0)
    for (const [screen, id] of [['lectern', 'cards'], ['page', 'pagehistory'], ['kit', 'arms'], ['kit', 'dress'], ['kit', 'beastlore'], ['kit', 'familykind'], ['kit', 'tavernmenu'], ['settings', 'sheets'], ['lists', 'pagetable'], ['stories', 'margin'], ['date', 'calendar'], ['handouts', 'showhandouts'], ['screen', 'gmcorner'], ['session', 'keepsake']])
      await expect(page.locator(`.toolbox-card[data-screen="${screen}"] a[data-id="${id}"]`), id).toHaveCount(1)
    // “Find a tool” narrows the cards and their links.
    const find = page.getByRole('searchbox', { name: 'Find a tool' })
    const links = page.locator('.toolbox-link a')
    await find.fill('scene art')
    await expect(links).toHaveCount(1)
    await expect(links).toContainText('Scene art')
    await expect(page.locator('.toolbox-card')).toHaveCount(1)
    await expect(page.locator('.toolbox-card')).toContainText('The Lectern')
    await expect(page.locator('.toolbox-starred, .more-item')).toHaveCount(0)
    // A keyboard's own apostrophe finds the curly one, and a space finds a hyphen.
    await find.fill('who\'s speaking')
    await expect(links).toHaveCount(1)
    await expect(links).toContainText('Who’s speaking')
    await expect(links).toHaveAttribute('title', /Show players \(tap a face/)
    await find.fill('coat of arms maker')
    await expect(page.locator('main a[data-id="arms"]')).toHaveCount(1)
    // A screen on its own is found as a tile.
    await find.fill('map packs')
    await expect(page.locator('.more-item[data-id="packs"]')).toHaveCount(1)
    await expect(page.locator('.toolbox-card')).toHaveCount(0)
    await find.fill('zzzz')
    await expect(page.getByText('No tool matches “zzzz”')).toBeVisible()
    await find.fill('')
    // A star keeps a tool in the sidebar (a laptop's), and it stays starred.
    await page.getByRole('button', { name: 'Star Hexcrawl' }).click()
    await expect(page.getByRole('button', { name: 'Unstar Hexcrawl' }).first()).toBeVisible()
    await expect(page.locator('.toolbox-starred [data-id="hexcrawl"]')).toHaveCount(1)
    if (device !== 'phone') await expect(page.getByRole('navigation', { name: 'Starred tools' }).getByRole('link', { name: 'Hexcrawl' })).toBeVisible()
    await page.getByRole('button', { name: 'Unstar Hexcrawl' }).first().click()
    await expect(page.locator('.toolbox-starred [data-id="hexcrawl"]')).toHaveCount(0)
    // A screen on the kit has its star too (Generators is starred to begin with).
    await expect(kit.getByRole('button', { name: 'Unstar Generators and tables' })).toBeVisible()
    // A phone has World settings, Viewing as and Tips in one row at the top, above Find a tool (4a); a laptop has them in its sidebar.
    const top = page.locator('.toolbox-top')
    if (device === 'phone') {
      await expect(top.getByRole('link', { name: 'World settings' })).toHaveAttribute('href', `/w/${world.slug}/settings`)
      await expect(top.getByRole('button', { name: 'GM', exact: true })).toBeVisible()
      await expect(top.getByRole('switch', { name: 'Tips' })).toBeVisible()
      expect((await top.boundingBox())!.y).toBeLessThan((await find.boundingBox())!.y)
      await expect(page.locator('.more-foot')).toHaveCount(0)
    } else await expect(top).toBeHidden()
    await shot(page, `more-gm-${device}`)
  })

  test('every tile opens a real screen, never “Not found” (DIR-1)', async ({ page, world, device }) => {
    test.skip(device === 'phone', 'the same addresses as on a laptop')
    test.setTimeout(300_000)
    await open(page, `/w/${world.slug}/more`)
    // (Once the sessions are read: before that the Lectern's tools all go to where a session is planned.)
    await expect(page.locator('.toolbox-card[data-screen="lectern"] .toolbox-open')).toHaveAttribute('href', /\/lectern$/)
    const hrefs = await page.locator('main :is(a.more-item, .toolbox-link a, a.toolbox-open):not([target])').evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')!))])
    // (Many tiles share an address: fifteen map tools open the list of maps.)
    expect(hrefs.length).toBeGreaterThan(40)
    for (const href of hrefs) {
      await go(page, href)
      await expect(page.locator('main'), href).not.toContainText(/nothing at this address|doesn’t exist|isn’t here|Something went wrong/)
    }
  })

  test('a tile low on a scrolled Toolbox lands on the part of Generators it names (MAKE-3)', async ({ page, world }) => {
    for (const [id, part] of [['tavernmenu', 'menu'], ['dungeon', 'sites']]) {
      await open(page, `/w/${world.slug}/more`)
      const tile = page.locator(`main a[data-id="${id}"]`).last()
      await tile.scrollIntoViewIfNeeded()
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500)
      await tile.click()
      await expect.poll(() => here(page)).toBe(`/w/${world.slug}/generators?at=${part}`)
      // Once the page has settled (it jumps twice), the part is at the top of the window.
      await page.waitForTimeout(600)
      const top = await page.locator(`#${part}`).evaluate((el) => el.getBoundingClientRect().top)
      expect(top, part).toBeGreaterThanOrEqual(0)
      expect(top, part).toBeLessThan(300)
    }
    // A tile that names no part opens its screen at the top, not as far down as the Toolbox was.
    await open(page, `/w/${world.slug}/more`)
    // (Generators' card, its Open button, below the starred tile.)
    const tile = page.locator('main a[data-id="generators"]').last()
    await tile.scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500)
    await tile.click()
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}/generators`)
    await page.waitForTimeout(600)
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(50)
  })

  test('a player’s lists no GM tool, and is no tab of The World while it has nothing (18h)', async ({ page, world, device }) => {
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/more`)
    // Relationships went under People and Date and time under Timeline: nothing is left, so no page and no tab, and an old address opens the first screen (question 29).
    await expect.poll(() => here(page)).toBe(`/w/${world.slug}`)
    await expect(page.locator('.more-item')).toHaveCount(0)
    await open(page, `/w/${world.slug}/timeline`)
    await expect(page.locator('main').getByRole('link', { name: 'Date and time' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'The World', exact: true }).getByRole('link', { name: 'Timeline', exact: true })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'The World', exact: true }).getByRole('link', { name: 'More', exact: true })).toHaveCount(0)
    // 34a/b/c: nothing that is a World tab, in the sidebar or on the Common Room repeats here (search still finds them).
    for (const id of ['rules', 'screen', 'lookup', 'everything', 'timeline']) await expect(page.locator(`.more-item[data-id="${id}"]`)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'At the table' })).toHaveCount(0)
    for (const t of GM_TOOLS) await expect(page.locator('.more-item', { has: page.locator('b', { hasText: new RegExp(`^${t}$`) }) })).toHaveCount(0)
    await expect(page.locator('.more-count:not(.more-item[data-id="handouts"] .more-count)')).toHaveCount(0)
  })
})

test('World settings: cards on a phone and a list on a laptop, each section a step in Back, and old addresses open their own part', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  const phone = device === 'phone'
  await open(page, `${w}/settings`)
  await shot(page, `settings-cards-${device}`)
  const card = (name: string) => page.locator('.settings-cards .more-item', { has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) })
  const listed = (name: string) => page.locator('.settings-nav .settings-nav-item', { hasText: new RegExp(`^${name}$`) })
  const NAMES = ['Features', 'The world', 'Sheets and pages', 'Players and sharing', 'Account', 'This device', 'Data and backups', 'Advanced', 'About']
  // A phone opens on the cards; a laptop on Features, beside the list of sections.
  for (const name of NAMES) await expect(phone ? card(name) : listed(name)).toHaveCount(1)
  if (!phone) await expect(page.getByRole('heading', { level: 1, name: /Features/ })).toBeVisible()
  const pick = (name: string) => (phone ? card(name) : listed(name)).click()
  const back = () => (phone ? page.getByRole('link', { name: '‹ World settings' }).click() : page.goBack())
  await pick('The world')
  await expect.poll(() => here(page)).toBe(`${w}/settings?tab=world`)
  await expect(page.getByRole('heading', { level: 1, name: /The world/ })).toBeVisible()
  // The cover pictures wait behind one button.
  await expect(page.locator('.cover-thumbs')).toHaveCount(0)
  await page.getByRole('button', { name: 'Change picture…' }).click()
  await expect(page.locator('.cover-thumbs')).toBeVisible()
  await shot(page, `settings-world-${device}`)
  await page.goBack()
  await expect.poll(() => here(page)).toBe(`${w}/settings`)
  await pick('Players and sharing')
  await expect.poll(() => here(page)).toBe(`${w}/settings?tab=players`)
  // Before signing in, it says how invites work.
  await expect(page.locator('.how-sharing')).toContainText('Invite your players')
  await shot(page, `settings-players-${device}`)
  await back()
  await pick('This device')
  await expect.poll(() => here(page)).toBe(`${w}/settings?tab=device`)
  await shot(page, `settings-device-${device}`)
  await page.goBack()
  await pick('Data and backups')
  await expect.poll(() => here(page)).toBe(`${w}/settings?tab=data`)
  await expect(page.locator('#settings-backup')).toContainText(/No backup downloaded from this device yet|Last backup from this device/)
  await shot(page, `settings-data-${device}`)
  await page.goBack()
  await pick('Account')
  await expect.poll(() => here(page)).toBe(`${w}/settings?tab=account`)
  // Signed out: one line and the way to sign in.
  await expect(page.locator('#settings-account').getByRole('button', { name: 'Sign in or create an account' })).toBeVisible()
  await page.goBack()
  await pick('Features')
  await expect.poll(() => here(page)).toBe(`${w}/settings?tab=features`)
  await expect(page.locator('#settings-game').getByRole('switch', { name: 'Game tools' })).toBeVisible()
  await shot(page, `settings-features-${device}`)

  // Old addresses: a part opens the screen that has it, and the calendar is on Date and time now.
  await open(page, `${w}/settings?at=templates`)
  await expect(page.getByRole('heading', { level: 1, name: /Sheets and pages/ })).toBeVisible()
  await open(page, `${w}/settings?at=oneshot`)
  await expect(page.getByRole('heading', { level: 1, name: /Advanced/ })).toBeVisible()
  await expect(page.locator('#settings-oneshot')).toBeVisible()
  // Hide AI tools (search's "Go to") lands on the AI line of Features.
  await open(page, `${w}/settings?at=ai`)
  await expect(page.getByRole('heading', { level: 1, name: /Features/ })).toBeVisible()
  await expect(page.locator('#settings-ai')).toBeInViewport()
  await open(page, `${w}/settings?at=calendar`)
  await expect.poll(() => here(page)).toBe(`${w}/date?calendar=edit`)
  await expect(page.locator('#settings-calendar')).toBeVisible()

  // Recently deleted (found by search now, not on the More page) opens Data and backups at the bin.
  await open(page, `${w}/settings?tab=data&at=deleted`)
  await expect(page.getByRole('heading', { name: /Recently deleted/ })).toBeInViewport()
})

test('World settings on a laptop: the list stays beside the section, the switches work, and Find a setting narrows it', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'a phone keeps the cards (the test above)')
  const w = `/w/${world.slug}`
  const before = await (async () => (await open(page, `${w}/settings`), getRecord(page, 'worlds', world.id)))()
  try {
    const list = page.locator('.settings-nav')
    for (const g of ['This world', 'You', 'Keeping it safe']) await expect(list.locator('.settings-nav-heading', { hasText: new RegExp(`^${g}$`, 'i') })).toHaveCount(1)
    // Import and Recently deleted are listed under Data and backups; the calendar is a link to Date and time.
    await expect(list.locator('[data-id="import"]')).toHaveAttribute('href', `${w}/settings?tab=data&at=import`)
    await expect(list.locator('[data-id="deleted"]')).toHaveAttribute('href', `${w}/settings?tab=data&at=deleted`)
    await expect(list.locator('[data-id="calendar"]')).toHaveAttribute('href', `${w}/date?calendar=edit`)
    // Features opens first, lit in the list.
    await expect(list.locator('[data-id="features"]')).toHaveAttribute('aria-current', 'page')
    // AI tools off: the Archivist's line goes and the world says so; on again: back.
    const ai = page.getByRole('switch', { name: 'AI tools' })
    await expect(ai).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('[data-feature="archivist"]')).toBeVisible()
    await ai.click()
    await expect(ai).toHaveAttribute('aria-checked', 'false')
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))!.hideAi).toBe(true)
    await expect(page.locator('[data-feature="archivist"]')).toHaveCount(0)
    await ai.click()
    await expect(ai).toHaveAttribute('aria-checked', 'true')
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))!.hideAi).toBeUndefined()

    // Find a setting: the list narrows to the sections that have it, and the settings that match are listed.
    await page.getByRole('searchbox', { name: 'Find a setting' }).fill('discord')
    await expect(list.locator('[data-id="device"]')).toBeVisible()
    await expect(list.locator('[data-id="world"]')).toHaveCount(0)
    const found = list.locator('.settings-found [data-id="discord"]')
    await expect(found).toContainText('Discord posts')
    await found.click()
    await expect.poll(() => here(page)).toBe(`${w}/settings?tab=device&at=discord`)
    await expect(page.locator('#settings-discord')).toBeInViewport()
    // The list stays put while the section scrolls.
    await page.mouse.wheel(0, 1200)
    await expect(list).toBeInViewport()
    await page.getByRole('searchbox', { name: 'Find a setting' }).fill('zzzz')
    await expect(list.locator('.settings-found')).toContainText('Nothing matches')
    await shot(page, `settings-find-${device}`)
    // A hyphen typed is a space: “game-system” finds Game system.
    await page.getByRole('searchbox', { name: 'Find a setting' }).fill('game-system')
    await expect(list.locator('.settings-found [data-id="game-system"]')).toContainText('Game system')
    // The section's heading is called what search and the buttons call it.
    await page.getByRole('searchbox', { name: 'Find a setting' }).fill('kinds of page')
    await list.locator('.settings-found [data-id="kinds"]').click()
    await expect(page.locator('h3', { hasText: 'Kinds of page' })).toBeVisible()
    await expect(page.getByText('Your own page types')).toHaveCount(0)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test.describe('Undo on the More area’s quick removes', () => {
  test.beforeEach(({ device }) => test.skip(device === 'phone', 'the same on a phone'))

  test('a safety line comes back', async ({ page, world }) => {
    const before = await (async () => (await open(page, `/w/${world.slug}/safety`), getRecord(page, 'worlds', world.id)))()
    try {
      await page.getByPlaceholder('e.g. Harm to children').fill('Spiders, close up')
      await page.getByPlaceholder('e.g. Harm to children').press('Enter')
      const line = page.locator('.safety-list li', { hasText: 'Spiders, close up' })
      await expect(line).toBeVisible()
      await line.getByRole('button', { name: 'Remove Spiders, close up' }).click()
      await expect(line).toHaveCount(0)
      await expect(toast(page)).toContainText('Line “Spiders, close up” removed')
      await undo(page).click()
      await expect(line).toBeVisible()
    } finally {
      await putBack(page, 'worlds', [[world.id, before]])
    }
  })

  test('a world’s name emptied is kept, and the line under the box says so (FRAME-37)', async ({ page, world }) => {
    const before = await (async () => (await open(page, `/w/${world.slug}/settings?tab=world`), getRecord(page, 'worlds', world.id)))()
    try {
      const box = page.locator('#settings-name, main').getByLabel('Name', { exact: true }).first()
      await box.fill('')
      await expect(page.getByText(`it stays “${world.world.name}” until you type another`)).toBeVisible()
      await page.waitForTimeout(900)
      await box.blur()
      expect(((await getRecord(page, 'worlds', world.id)) as { name?: string }).name).toBe(world.world.name)
      await page.reload()
      await expect(page).toHaveTitle(new RegExp(world.world.name))
    } finally {
      await putBack(page, 'worlds', [[world.id, before]])
    }
  })

  test('a holiday, and a page type, come back', async ({ page, world }) => {
    const before = await (async () => (await open(page, `/w/${world.slug}/date?calendar=edit`), getRecord(page, 'worlds', world.id)))()
    try {
      const holidays = (before!.calendar as { holidays: { name: string }[] }).holidays
      const first = holidays[0].name
      await page.locator('summary', { hasText: 'Holidays' }).click()
      await page.getByRole('button', { name: `Remove ${first}`, exact: true }).click()
      await expect(page.locator('summary', { hasText: 'Holidays' })).toContainText(`(${holidays.length - 1})`)
      await expect(toast(page)).toContainText(`Holiday “${first}” removed`)
      await undo(page).click()
      await expect(page.locator('summary', { hasText: 'Holidays' })).toContainText(`(${holidays.length})`)
      expect(((await getRecord(page, 'worlds', world.id))!.calendar as { holidays: { name: string }[] }).holidays[0].name).toBe(first)

      await open(page, `/w/${world.slug}/settings?tab=sheets`)
      await page.getByPlaceholder('Name, e.g. Ship').fill('Airship')
      await page.getByRole('button', { name: '+ New kind' }).click()
      const remove = page.getByRole('button', { name: 'Remove the kind Airships' })
      await remove.click()
      await expect(remove).toHaveCount(0)
      await expect(toast(page)).toContainText('Kind of page “Airships” removed')
      await undo(page).click()
      await expect(remove).toBeVisible()
    } finally {
      await putBack(page, 'worlds', [[world.id, before]])
    }
  })

  test('another calendar, no calendar, and a removed month ask in the app’s dialog and come back whole with Undo', async ({ page, world }) => {
    const before = await (async () => (await open(page, `/w/${world.slug}/date?calendar=edit`), getRecord(page, 'worlds', world.id)))()
    const calendarNow = async () => JSON.stringify((await getRecord(page, 'worlds', world.id))!.calendar)
    const was = JSON.stringify(before!.calendar)
    const months = (before!.calendar as { months: { name: string }[] }).months
    const events = world.dump.entities.filter((e) => (e as { worldId?: string }).worldId === world.id && (e as { eventWhen?: unknown }).eventWhen).map((e) => e.id)
    const eventsBefore = await Promise.all(events.map((id) => getRecord(page, 'entities', id)))
    const which = page.getByLabel('Which calendar')
    const dialog = page.getByRole('dialog')
    try {
      // One heading called Calendar on the screen, the editor's own is what it does.
      await expect(page.getByRole('heading', { name: 'Set up the calendar' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(1)
      // Another calendar: the dialog says what goes; Cancel leaves it all alone.
      await which.selectOption({ label: 'Absalom Reckoning' })
      await expect(dialog).toContainText('Switch to Absalom Reckoning?')
      await expect(dialog).toContainText(`${months.length} months`)
      await expect(dialog).toContainText('today’s date')
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      expect(await calendarNow()).toBe(was)
      await expect(which).toHaveValue('custom')
      // Switched, then Undo: the calendar and today's date exactly as they were.
      await which.selectOption({ label: 'Absalom Reckoning' })
      await dialog.getByRole('button', { name: 'Switch calendar' }).click()
      await expect(toast(page)).toContainText('The calendar is now Absalom Reckoning')
      await expect.poll(calendarNow).not.toBe(was)
      await undo(page).click()
      await expect.poll(calendarNow).toBe(was)
      // Switched, then “My own calendar”: the hand-made one comes back, not a blank one.
      await which.selectOption({ label: 'Real-world months' })
      await dialog.getByRole('button', { name: 'Switch calendar' }).click()
      await expect.poll(calendarNow).toContain('January')
      await which.selectOption({ label: 'My own calendar' })
      await expect(dialog).toContainText('comes back as you last had it')
      await dialog.getByRole('button', { name: 'Switch calendar' }).click()
      await expect.poll(calendarNow).toBe(was)
      // No calendar, and Undo.
      await which.selectOption({ label: 'No calendar (dates are free text)' })
      await expect(dialog).toContainText('Stop using a calendar?')
      await dialog.getByRole('button', { name: 'Stop using it' }).click()
      await expect(toast(page)).toContainText('This world has no calendar now.')
      await undo(page).click()
      await expect.poll(calendarNow).toBe(was)
      // A removed month, and Undo: the calendar and every date it moved are back.
      await page.locator('summary', { hasText: 'Months and festivals' }).click()
      await page.getByRole('button', { name: 'Remove month 1', exact: true }).click()
      await expect(toast(page)).toContainText(`Month “${months[0].name}” removed.`)
      await expect.poll(calendarNow).not.toBe(was)
      await undo(page).click()
      await expect.poll(calendarNow).toBe(was)
      for (const [i, id] of events.entries()) {
        const e = await getRecord(page, 'entities', id)
        expect(JSON.stringify([e?.eventWhen, e?.eventEnd])).toBe(JSON.stringify([eventsBefore[i]?.eventWhen, eventsBefore[i]?.eventEnd]))
      }
    } finally {
      await putBack(page, 'worlds', [[world.id, before]])
      await putBack(page, 'entities', events.map((id, i) => [id, eventsBefore[i]]))
    }
  })

  test('a card taken off a corkboard, and a cut string, come back', async ({ page, world }) => {
    const id = world.dump.boards[0].id
    await open(page, `/w/${world.slug}/boards/${id}`)
    const before = await getRecord(page, 'boards', id)
    try {
      const cards = page.locator('.board-card')
      const strings = page.locator('.board-string')
      const n = await cards.count()
      const s = await strings.count()
      // Its tools show on hover.
      await cards.first().hover()
      await cards.first().getByRole('button', { name: 'Take off the board' }).click()
      await expect(cards).toHaveCount(n - 1)
      await expect(toast(page)).toContainText('taken off the board')
      await undo(page).click()
      await expect(cards).toHaveCount(n)
      await expect(strings).toHaveCount(s)

      await strings.first().locator('.hit').dispatchEvent('click')
      await page.getByRole('button', { name: 'Cut string' }).click()
      await expect(strings).toHaveCount(s - 1)
      await undo(page).click()
      await expect(strings).toHaveCount(s)
    } finally {
      await putBack(page, 'boards', [[id, before]])
    }
  })

  test('an AI key and the Syrinscape token come back', async ({ page, world }) => {
    await open(page, `/w/${world.slug}/settings?tab=device`)
    const key = page.getByPlaceholder('sk-ant-…')
    try {
      await key.fill('sk-ant-test-key')
      await key.locator('xpath=..').getByRole('button', { name: 'Remove' }).click()
      await expect(key).toHaveValue('')
      await expect(toast(page)).toContainText('the Archivist')
      await undo(page).click()
      await expect(key).toHaveValue('sk-ant-test-key')
    } finally {
      await key.fill('')
    }

    await open(page, `/w/${world.slug}/sounds`)
    await page.locator('summary', { hasText: 'Syrinscape' }).click()
    await page.getByPlaceholder('Syrinscape auth token').fill('test-token')
    await page.getByRole('button', { name: 'Save token' }).click()
    await page.getByRole('button', { name: 'Remove it' }).click()
    await expect(page.getByPlaceholder('Syrinscape auth token')).toBeVisible()
    await undo(page).click()
    await expect(page.getByText('Your Syrinscape token is saved on this device')).toBeVisible()
    await page.getByRole('button', { name: 'Remove it' }).click()
  })

  test('a soundset from the GM’s Syrinscape library plays its moods, here and at the Lectern', async ({ page, world }) => {
    // A pretend Syrinscape, answering the way the real one does (nothing leaves the machine).
    const sent: string[] = []
    await page.route('https://syrinscape.com/**', (route) => {
      const url = new URL(route.request().url())
      expect(url.searchParams.get('auth_token')).toBe('test-token')
      const reply = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
      if (route.request().method() === 'POST') {
        sent.push(url.pathname.replace('/online/frontend-api/', ''))
        return reply({})
      }
      if (url.pathname.endsWith('/soundsets/'))
        return reply([
          { id: 1, name: 'Location: Tavern', uuid: 'tavern-uuid', category: 'fantasy' },
          { id: 2, name: 'Shipboard', uuid: 'ship-uuid', category: 'sci-fi' },
        ])
      if (url.pathname.endsWith('/moods/') && url.searchParams.get('soundset__uuid') === 'tavern-uuid')
        return reply([
          { pk: 12, name: 'Quiet evening', order: 1, soundset_uuid: 'tavern-uuid' },
          { pk: 11, name: 'Bar fight', order: 2, soundset_uuid: 'tavern-uuid' },
        ])
      return route.fulfill({ status: 404, body: '' })
    })
    await open(page, `/w/${world.slug}/sounds`)
    await expect(page.getByText('Save your Syrinscape token below')).toBeVisible()
    await page.locator('summary', { hasText: 'Syrinscape' }).click()
    await page.getByPlaceholder('Syrinscape auth token').fill('test-token')
    await page.getByRole('button', { name: 'Save token' }).click()
    const picker = page.getByLabel('Syrinscape soundset', { exact: true })
    const moodButton = (name: string) => page.locator('.syrinscape-sets .sound-button button', { hasText: name })
    try {
      await expect(picker.locator('optgroup')).toHaveCount(2)
      await picker.selectOption({ label: 'Location: Tavern' })
      // Moods in Syrinscape's order.
      await expect(page.locator('.syrinscape-sets .sound-button')).toHaveText([/Quiet evening/, /Bar fight/])
      await moodButton('Quiet evening').click()
      await shot(page, 'soundboard-syrinscape-soundset')
      await expect.poll(() => sent).toEqual(['moods/12/play/'])
      await expect(moodButton('Quiet evening')).toContainText('■')
      // Starting another mood replaces the first, as it does in Syrinscape.
      await moodButton('Bar fight').click()
      await expect(moodButton('Bar fight')).toContainText('■')
      await expect(moodButton('Quiet evening')).not.toContainText('■')
      await moodButton('Bar fight').click()
      await expect.poll(() => sent).toEqual(['moods/12/play/', 'moods/11/play/', 'moods/11/stop/'])

      // Kept as buttons, grouped under the soundset; Undo takes them away again.
      await page.getByRole('button', { name: 'Keep these moods as buttons' }).click()
      const rows = page.locator('.sound-table tbody tr', { hasText: 'Syrinscape mood' }).filter({ has: page.locator('input[value="Location: Tavern"]') })
      await expect(rows).toHaveCount(2)
      await undo(page).click()
      await expect(rows).toHaveCount(0)

      // The soundset stays picked in this world, so it's ready at the Lectern.
      await open(page, `/w/${world.slug}/s/${world.session(1).id}/lectern`)
      await expect(page.getByLabel('Syrinscape soundset', { exact: true })).toHaveValue('tavern-uuid')
      await expect(moodButton('Bar fight')).toBeVisible()
      await page.locator('.lectern-panel, section', { has: moodButton('Bar fight') }).last().scrollIntoViewIfNeeded()
      await shot(page, 'lectern-syrinscape-soundset')
    } finally {
      await page.evaluate((id) => {
        localStorage.removeItem('codex.syrinscapeToken')
        localStorage.removeItem(`codex.syrinscapeSoundset.${id}`)
      }, world.id)
    }
  })
})

test.describe('before players see something', () => {
  // A click that can't happen fails with the reason instead of waiting out the whole test.
  test.use({ actionTimeout: 15_000 })

  test('“+ Upload” in Show something only gets a picture ready: it waits picked out until the GM taps it to show it', async ({ page, world }) => {
    await open(page, `/w/${world.slug}/handouts`)
    const before = await getRecord(page, 'worlds', world.id)
    const assetsBefore = new Set(
      await page.evaluate(
        () =>
          new Promise<string[]>((resolve) => {
            const req = indexedDB.open('ttrpg-campaign-manager')
            req.onsuccess = () => {
              const all = req.result.transaction('assets').objectStore('assets').getAllKeys()
              all.onsuccess = () => resolve(all.result as string[])
            }
          }),
      ),
    )
    try {
      const something = page.getByRole('button', { name: /^Show something/ })
      if (await something.isVisible()) await something.click()
      await page.getByRole('tab', { name: 'Pictures' }).click()
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
      await page.locator('.show-find input[type=file]').setInputFiles({ name: 'upload-test-handout.png', mimeType: 'image/png', buffer: png })
      const waiting = page.locator('.show-just-uploaded')
      await expect(waiting).toContainText(/Uploaded, and not shown yet\. (Click|Tap) it to show it to players\./)
      // Nothing went on players' screens.
      expect((await getRecord(page, 'worlds', world.id))?.showing).toEqual(before?.showing)
      await waiting.locator('.show-thumb').click()
      await expect.poll(async () => ((await getRecord(page, 'worlds', world.id))?.showing as { kind?: string } | undefined)?.kind).toBe('image')
      // Shown now, so the line that says it isn't has gone.
      await expect(waiting).not.toContainText('not shown yet')
    } finally {
      await putBack(page, 'worlds', [[world.id, before]])
      const now = await page.evaluate(
        () =>
          new Promise<string[]>((resolve) => {
            const req = indexedDB.open('ttrpg-campaign-manager')
            req.onsuccess = () => {
              const all = req.result.transaction('assets').objectStore('assets').getAllKeys()
              all.onsuccess = () => resolve(all.result as string[])
            }
          }),
      )
      await putBack(page, 'assets', now.filter((id) => !assetsBefore.has(id)).map((id) => [id, null]))
    }
  })

  test('a handout is revealed and shown only after saying what players will see, and Undo hides it again', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}/handouts`)
    const first = page.locator('.handout-list li', { has: page.getByRole('button', { name: 'Reveal and show…' }) }).first()
    const name = (await first.locator('strong').first().textContent())!.trim()
    const card = page.locator('.handout-list li', { has: page.locator('strong', { hasText: name }) }).first()
    const handout = world.dump.entities.find((e) => e.name === name)!
    const before = await getRecord(page, 'worlds', world.id)
    const pageBefore = await getRecord(page, 'entities', handout.id)
    try {
      await card.getByRole('button', { name: 'Reveal and show…' }).click()
      const review = card.locator('.players-review')
      await expect(review).toContainText('Players will see')
      await expect(review).toContainText(`the page “${name}”`)
      await shot(page, `handouts-review-${device}`)
      // Not yet: nothing happened.
      await review.getByRole('button', { name: 'Not yet' }).click()
      expect((await getRecord(page, 'entities', handout.id))!.visibility).toBe('gm')

      await card.getByRole('button', { name: 'Reveal and show…' }).click()
      await card.locator('.players-review').getByRole('button', { name: 'Reveal and show' }).click()
      await expect.poll(async () => (await getRecord(page, 'entities', handout.id))!.visibility).toBe('players')
      await expect(toast(page)).toContainText(`“${name}” is revealed`)
      await toast(page).getByRole('button', { name: 'Hide it again' }).click()
      await expect.poll(async () => (await getRecord(page, 'entities', handout.id))!.visibility).toBe('gm')
      const after = await getRecord(page, 'worlds', world.id)
      expect(after!.handouts ?? []).toEqual(before!.handouts ?? [])
      expect(after!.showing ?? null).toEqual(before!.showing ?? null)
      await shot(page, `handouts-${device}`)
    } finally {
      await putBack(page, 'worlds', [[world.id, before]])
      await putBack(page, 'entities', [[handout.id, pageBefore]])
    }
  })

  test('several handouts are arranged on the board, shown together after a review, laid out on the players’ screen, and Undo takes them back', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}/handouts`)
    // A GM-only page tagged "handout", to be revealed as the board is shown.
    const hidden = world.dump.entities.find((e) => e.visibility === 'gm' && e.tags.includes('handout') && !e.template)!
    const before = await getRecord(page, 'worlds', world.id)
    const pageBefore = await getRecord(page, 'entities', hidden.id)
    try {
      await newSpread(page)
      const board = page.getByRole('dialog', { name: 'Spreads: show several at once' })
      await expect(board.getByRole('status')).toContainText('Add pictures, pages or text')
      // Two pictures and a page not revealed yet.
      const thumbs = board.locator('.show-thumb.named')
      await thumbs.nth(0).click()
      await thumbs.nth(1).click()
      await board.getByRole('tab', { name: 'Pages' }).click()
      await board.getByLabel('Add a page').selectOption(hidden.id)
      const items = board.locator('.spread-stage .spread-item')
      await expect(items).toHaveCount(3)
      await expect(board.locator('.spread-lock')).toHaveCount(1)
      await expect(board.getByRole('status')).toContainText('Players can’t see this yet')
      // Nothing reaches players while arranging, but the board is kept (GM only) for later.
      await expect.poll(async () => ((await getRecord(page, 'worlds', world.id))!.gmScreen as { showBoards?: { items: unknown[] }[] })?.showBoards?.[0]?.items.length).toBe(3)
      expect((await getRecord(page, 'worlds', world.id))!.spread ?? null).toBeNull()
      // Dragging one moves it.
      const box = (await items.nth(0).boundingBox())!
      const left = await items.nth(0).evaluate((el) => (el as HTMLElement).style.left)
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 10, { steps: 4 })
      await page.mouse.up()
      await expect.poll(() => items.nth(0).evaluate((el) => (el as HTMLElement).style.left)).not.toBe(left)
      await shot(page, `show-several-board-${device}`)

      await board.getByRole('button', { name: 'Show all 3' }).click()
      const review = page.getByRole('dialog', { name: new RegExp(`Reveal “${hidden.name}” to players and show it`) })
      await expect(review).toContainText('Players will see')
      await review.getByRole('button', { name: 'Reveal and show' }).click()
      await expect.poll(async () => ((await getRecord(page, 'worlds', world.id))!.spread as { items: unknown[] } | null)?.items.length).toBe(3)
      expect((await getRecord(page, 'entities', hidden.id))!.visibility).toBe('players')
      await expect(board.getByRole('status')).toContainText('ready to show')
      await expect(board.getByRole('button', { name: 'Update the table screen' })).toBeDisabled()

      // The players' screen lays them out as arranged, with none of the page's GM notes.
      const tv = await page.context().newPage()
      await open(tv, `/screen/${world.slug}`)
      await expect(tv.locator('.spread-stage .spread-item')).toHaveCount(3)
      await expect(tv.locator('.spread-item.kind-page')).toContainText(hidden.name)
      if (hidden.gmNotes.trim()) await expect(tv.locator('body')).not.toContainText(hidden.gmNotes.trim().split('\n')[0].slice(0, 40))
      await shot(tv, `show-several-tv-${device}`)
      await tv.close()
      // Players' Common Room lists them one under another.
      const player = await page.context().newPage()
      await setView(player, world, 'player')
      await open(player, `/w/${world.slug}`)
      await expect(player.locator('.on-the-table .spread-list > li')).toHaveCount(3)
      await shot(player, `show-several-room-${device}`)
      await player.close()
      // The player view was remembered for this world on the device: back to the GM's.
      await page.evaluate((key) => localStorage.setItem(key, 'gm'), `viewMode.${world.id}`)

      await page.getByRole('button', { name: 'Undo (and hide again)' }).click()
      await expect.poll(async () => (await getRecord(page, 'entities', hidden.id))!.visibility).toBe('gm')
      const after = await getRecord(page, 'worlds', world.id)
      expect(after!.spread ?? null).toEqual(before!.spread ?? null)
      expect(after!.handouts ?? []).toEqual(before!.handouts ?? [])
    } finally {
      await putBack(page, 'worlds', [[world.id, before]])
      await putBack(page, 'entities', [[hidden.id, pageBefore]])
    }
  })

  test('named boards: made and named in prep, put up with one tap from Handouts, switched between, and deleted with Undo', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}/handouts`)
    const before = await getRecord(page, 'worlds', world.id)
    const boardsNow = async () => (((await getRecord(page, 'worlds', world.id))!.gmScreen as { showBoards?: { name: string; items: unknown[] }[] } | undefined)?.showBoards ?? [])
    try {
      await newSpread(page)
      const dialog = page.getByRole('dialog', { name: 'Spreads: show several at once' })
      const name = dialog.getByLabel('This spread’s name (GM only)')
      await expect(name).toHaveValue('Spread 1')
      await name.fill('Crime scene')
      await name.press('Enter')
      const thumbs = dialog.locator('.show-thumb.named')
      await thumbs.nth(0).click()
      await thumbs.nth(1).click()
      // A second board, with one picture.
      await dialog.getByRole('button', { name: 'New spread' }).click()
      await expect(name).toHaveValue('Spread 2')
      await name.fill('The letters')
      await name.press('Enter')
      await thumbs.nth(2).click()
      await expect(dialog.locator('.spread-stage .spread-item')).toHaveCount(1)
      // Back to the first: its two are still there.
      await dialog.locator('.board-tabs').getByRole('button', { name: /Crime scene/ }).click()
      await expect(dialog.locator('.spread-stage .spread-item')).toHaveCount(2)
      await expect.poll(async () => (await boardsNow()).map((b) => `${b.name}:${b.items.length}`)).toEqual(['Crime scene:2', 'The letters:1'])
      expect((await getRecord(page, 'worlds', world.id))!.spread ?? null).toBeNull()
      await shot(page, `show-boards-arrange-${device}`)
      await dialog.getByRole('button', { name: 'Close' }).click()

      // Both wait in Handouts; one tap puts a board up, as arranged.
      const ready = page.getByRole('list', { name: 'Spreads ready to show' })
      await expect(ready.locator('li')).toHaveCount(2)
      await shot(page, `show-boards-ready-${device}`)
      await ready.getByRole('button', { name: /The letters/ }).first().click()
      await expect.poll(async () => ((await getRecord(page, 'worlds', world.id))!.spread as { items: unknown[] } | null)?.items.length).toBe(1)
      await expect(ready.locator('li.on')).toContainText('The letters')
      // The "Showing players" banner pushes the page down, which can leave the pointer over a "?" with its tip open.
      await page.mouse.move(0, 0)
      await expect(page.locator('.help-bubble')).toHaveCount(0)
      await ready.getByRole('button', { name: /Crime scene/ }).first().click()
      await expect.poll(async () => ((await getRecord(page, 'worlds', world.id))!.spread as { items: unknown[] } | null)?.items.length).toBe(2)
      await expect(ready.locator('li.on')).toContainText('Crime scene')
      await page.mouse.move(0, 0)
      await expect(page.locator('.help-bubble')).toHaveCount(0)

      // Deleting a board has Undo.
      await ready.getByRole('button', { name: 'Arrange The letters' }).click()
      await expect(name).toHaveValue('The letters')
      await dialog.getByRole('button', { name: 'Delete' }).click()
      await expect(name).toHaveValue('Crime scene')
      await expect.poll(async () => (await boardsNow()).map((b) => b.name)).toEqual(['Crime scene'])
      await toast(page).getByRole('button', { name: /Undo/ }).click()
      await expect.poll(async () => (await boardsNow()).map((b) => b.name)).toEqual(['Crime scene', 'The letters'])
    } finally {
      await putBack(page, 'worlds', [[world.id, before]])
    }
  })

  test('Generators open on the world’s own tables; treasure is given after a review, and Undo takes it back', async ({ page, world, device }) => {
    await open(page, `/w/${world.slug}/generators`)
    const tables = await page.getByRole('heading', { name: /Your tables/ }).boundingBox()
    const roll = await page.getByRole('heading', { name: 'Roll something new' }).boundingBox()
    expect(tables!.y).toBeLessThan(roll!.y)
    await expect(page.locator('.table-roller')).toBeVisible()
    await shot(page, `generators-${device}`)
    test.skip(device === 'phone', 'the gift is the same on a phone')

    const before = await getRecord(page, 'worlds', world.id)
    const treasure = page.locator('.treasure-generator')
    const countTreasure = () =>
      page.evaluate(
        (wid) =>
          new Promise<number>((resolve) => {
            const req = indexedDB.open('ttrpg-campaign-manager')
            req.onsuccess = () => {
              const all = req.result.transaction('entities').objectStore('entities').getAll()
              all.onsuccess = () => resolve(all.result.filter((e: Row & { worldId: string; tags: string[] }) => e.worldId === wid && e.tags?.includes('treasure')).length)
            }
          }),
        world.id,
      )
    const had = await countTreasure()
    try {
      await treasure.getByRole('button', { name: 'Give to the party…' }).click()
      await expect(treasure.locator('.players-review')).toContainText('Players will see')
      await treasure.getByRole('button', { name: 'Give it to them' }).click()
      await expect(toast(page)).toContainText('players can see it now')
      await expect.poll(countTreasure).toBeGreaterThan(had)
      await undo(page).click()
      await expect.poll(countTreasure).toBe(had)
      await expect.poll(async () => (await getRecord(page, 'worlds', world.id))!.partyCoin).toEqual(before!.partyCoin)
    } finally {
      await putBack(page, 'worlds', [[world.id, before]])
    }
  })
})

test.describe('corkboards are retired', () => {
  test('an old board is kept: no New board, and “Copy into a page” writes its cards and strings into a GM-only page (Undo takes it back)', async ({ page, world }) => {
    const w = `/w/${world.slug}`
    await open(page, `${w}/boards`)
    await expect(page.getByRole('heading', { name: /Old corkboards/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /New board/ })).toHaveCount(0)
    await expect(page.getByText('Corkboards are retired').first()).toBeVisible()
    await page.getByRole('link', { name: /An old corkboard from before/ }).click()
    await expect(page.locator('.board-card')).toHaveCount(2)
    const before = await page.evaluate(() => location.pathname)
    await page.getByRole('button', { name: 'Copy into a page' }).click()
    await expect.poll(() => here(page)).toMatch(new RegExp(`^${w}/p/`))
    const body = page.locator('main')
    await expect(body).toContainText('Copied from the corkboard')
    await expect(body.getByRole('link', { name: 'Dannic Rook' }).first()).toBeVisible()
    await expect(body).toContainText('Who paid for the round?')
    await expect(body).toContainText('paid by?')
    const id = await page.evaluate(async () => {
      const req = indexedDB.open('ttrpg-campaign-manager')
      const idb: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
      const all: { id: string; name: string; visibility: string }[] = await new Promise((r) => {
        const g = idb.transaction('entities').objectStore('entities').getAll()
        g.onsuccess = () => r(g.result)
      })
      idb.close()
      return all.filter((e) => e.name === 'An old corkboard from before').map((e) => `${e.id} ${e.visibility}`)
    })
    expect(id).toHaveLength(1)
    expect(id[0].endsWith(' gm')).toBe(true)
    await undo(page).click()
    await expect.poll(async () => (await getRecord(page, 'entities', id[0].split(' ')[0])) ?? null).toBeNull()
    // The board itself is still there.
    await open(page, before)
    await expect(page.locator('.board-card')).toHaveCount(2)
  })

  test('the Chronicle is “What changed” in a session’s Wrap up, and its old address opens it', async ({ page, world }) => {
    const w = `/w/${world.slug}`
    const s = world.session(1)
    await open(page, w)
    const before = await getRecord(page, 'sessions', s.id)
    const pageId = world.page('Dannic Rook').id
    try {
      await putBack(page, 'sessions', [[s.id, { ...before!, ledger: [{ id: 'l1', text: 'Dannic Rook: drowned at the ford', entityId: pageId }] }]])
      await open(page, `${w}/chronicle`)
      await expect.poll(() => here(page)).toBe(`${w}/s/${s.id}?tab=notes&at=changed`)
      const part = page.locator('#changed')
      await expect(part.getByRole('heading', { name: /What changed/ })).toBeVisible()
      await expect(part.getByRole('link', { name: 'Dannic Rook: drowned at the ford' })).toBeVisible()
      // Story has no Chronicle tab any more.
      await open(page, `${w}/threads`)
      await expect(page.getByRole('link', { name: 'Chronicle', exact: true })).toHaveCount(0)
    } finally {
      await putBack(page, 'sessions', [[s.id, before]])
    }
  })
})

test.describe('screenshots of the rest', () => {
  test.skip(!process.env.SHOTS_DIR, 'only when saving screenshots')
  for (const [name, path] of [
    ['safety', 'safety'],
    ['files', 'assets'],
    ['sounds', 'sounds'],
    ['boards', 'boards'],
    ['corkboard', 'boards/{board}'],
    ['archivist', 'archivist'],
  ])
    test(name, async ({ page, world, device }) => {
      await open(page, `/w/${world.slug}/${path.replace('{board}', world.dump.boards[0].id)}`)
      await shot(page, `${name}-${device}`)
    })
})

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

test('turning off a link or sync first says what stops working (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const state: CloudState = {
      worldId: '',
      world_members: [],
      player_questions: [],
      downtime_actions: [],
      character_claims: [],
      character_requests: [],
      writes: [],
      links: { share_token: 'wiki-token', invite_token: 'invite-token' },
      gm_invites: [],
    }
    await fakeCloud(context, state)
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Lantern Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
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
    state.worldId = worldRow.id as string
    state.gm_invites!.push({ world_id: state.worldId, token: 'co-gm-token' })
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    const w = here(page).split('?')[0]
    await open(page, `${w}/settings?tab=players`)
    await expect(page.getByText('Sync is on.')).toBeVisible()

    // Each asks first in the app's own box, saying what stops working; Cancel (where the focus starts) changes nothing.
    const ask = page.locator('.modal[role=dialog]')
    for (const [button, title, words] of [
      ['Turn off link', 'Turn off the public wiki link?', 'can’t be undone'],
      ['Turn off invites', 'Turn off invites?', 'Players who already joined stay in'],
      ['Turn off co-GM link', 'Turn off the co-GM link?', 'can’t be undone'],
      ['Stop syncing on this device', 'Stop syncing this world on this device?', 'stop reaching the cloud'],
    ]) {
      await page.getByRole('button', { name: button, exact: true }).click()
      await expect(ask).toHaveAccessibleName(title)
      await expect(ask).toContainText(words)
      await ask.getByRole('button', { name: 'Cancel' }).click()
      await expect(ask).toHaveCount(0)
    }
    expect(state.writes.filter((x) => x.startsWith('DELETE gm_invites'))).toEqual([])
    expect(state.links).toMatchObject({ share_token: 'wiki-token', invite_token: 'invite-token' })
    await expect(page.getByText('Sync is on.')).toBeVisible()

    // Yes turns the invite link off. The focus starts on Cancel, so Enter alone changes nothing.
    await page.getByRole('button', { name: 'Turn off invites', exact: true }).click()
    await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await ask.getByRole('button', { name: 'Turn off invites' }).click()
    await expect.poll(() => state.links!.invite_token).toBeNull()
    await expect(page.getByRole('button', { name: 'Create invite link' })).toBeVisible()
  } finally {
    await context.close()
  }
})

test('a tab waiting its turn to sync says so, and goes ahead once the other tab has stopped (a pretend cloud)', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Lantern Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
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
    state.worldId = worldRow.id as string
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    const w = here(page).split('?')[0]
    await open(page, `${w}/settings?tab=players`)
    // With the turn free, it syncs by itself.
    await expect(page.getByText(/Last synced/)).toBeVisible()

    // Another tab of the app takes the turn and never gives it back, as a tab put to sleep half way
    // through a sync does. While its mark keeps moving it is still at work, so this tab waits and says so.
    const other = await context.newPage()
    await other.goto('/terms.html')
    await other.evaluate(
      () =>
        new Promise<void>((got) => {
          const mark = () => localStorage.setItem('atlas.syncTurn', String(Date.now()))
          mark()
          ;(window as unknown as { atWork: number }).atWork = window.setInterval(mark, 500)
          navigator.locks
            .request('atlas-sync', () => {
              got()
              return new Promise(() => {})
            })
            .catch(() => {})
        }),
    )
    const sent: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/rest/v1/records')) sent.push(r.method())
    })
    const waiting = page.getByText(/Waiting for another Warded Atlas tab on this device/)
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect(waiting).toBeVisible()
    if (device !== 'phone') await expect(page.locator('.sync-badge')).toHaveText(/Waiting for another tab/)
    // Longer than one more look at the mark: still waiting, and nothing has gone to the cloud.
    await page.waitForTimeout(7000)
    await expect(waiting).toBeVisible()
    expect(sent).toEqual([])

    // The other tab goes to sleep: its mark stops moving. This one goes ahead without it.
    await other.evaluate(() => {
      clearInterval((window as unknown as { atWork: number }).atWork)
      localStorage.setItem('atlas.syncTurn', String(Date.now() - 100_000))
    })
    await expect(page.getByText(/Last synced/)).toBeVisible({ timeout: 20_000 })
    await expect(waiting).toHaveCount(0)
    expect(sent.length).toBeGreaterThan(0)
    if (device !== 'phone') await expect(page.locator('.sync-badge')).toHaveText(/Synced/)

    // The other way round: this tab is half way through a slow sync when another tab takes the turn
    // from it. Its sync still finishes, and it isn't called a problem.
    await context.route(/\/rest\/v1\/records/, async (route) => {
      await new Promise((r) => setTimeout(r, 2500))
      await route.fallback()
    })
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect(page.getByText('Syncing now…')).toBeVisible()
    await other.evaluate(() => navigator.locks.request('atlas-sync', { steal: true }, () => {}))
    await expect(page.getByText('Syncing now…')).toBeVisible()
    await expect(page.getByText(/Last synced/)).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.notice', { hasText: /sync|cloud/i })).toHaveCount(0)
    if (device !== 'phone') await expect(page.locator('.sync-badge')).toHaveText(/^☁️ Synced$/)
  } finally {
    await context.close()
  }
})

test('the GM renames a player whose name came out as the invite link (a pretend cloud)', async ({ browser, device }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const state: CloudState = {
      worldId: '',
      world_members: [],
      player_questions: [],
      downtime_actions: [],
      character_claims: [],
      character_requests: [],
      writes: [],
      links: { share_token: null, invite_token: 'invite-token' },
      gm_invites: [],
    }
    await fakeCloud(context, state)
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Lantern Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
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
    state.worldId = worldRow.id as string
    state.world_members.push({ world_id: state.worldId, user_id: 'u-adrian', display_name: 'https://wardedatlas.com/join/FMzZUiSQvzm', role: 'player', created_at: '2026-11-01T00:00:00Z' })
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    const w = here(page).split('?')[0]
    await open(page, `${w}/settings?tab=players`)

    const row = page.locator('.player-list li', { hasText: 'FMzZUiSQvzm' })
    await expect(row).toContainText('This looks like their invite link')
    await row.getByRole('button', { name: 'Rename' }).click()
    // The box starts empty rather than holding the link.
    const box = page.getByLabel('New name')
    await expect(box).toHaveValue('')
    await box.fill('Adrian')
    await row.getByRole('button', { name: 'Save' }).click()
    await expect(page.locator('.player-list li', { hasText: 'Adrian' })).toBeVisible()
    await expect(page.getByText('This looks like their invite link')).toHaveCount(0)
    expect(state.writes).toContain('RPC rename_member')
    expect(state.world_members[0].display_name).toBe('Adrian')
    await shot(page, `rename-player-${device}`)
  } finally {
    await context.close()
  }
})

test('“Show players” names only the panel (23b): the GM’s Handouts screen is called Show players, with its list called Handouts; players keep Handouts; a page’s button says Show this page', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}/handouts`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^\s*Show players\s*\??\s*$/)
  await expect(page.locator('#handouts-show')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Handouts', exact: true })).toBeVisible()
  // The Toolbox's card for it, and the old word still finds it.
  await open(page, `/w/${world.slug}/more`)
  await expect(page.locator('.toolbox-card[data-screen="handouts"]')).toContainText('Show players')
  await page.getByRole('searchbox', { name: 'Find a tool' }).fill('handouts')
  await expect(page.locator('.toolbox-card[data-screen="handouts"]')).toBeVisible()
  // A page players can read puts up that page, and says so (on a phone the page's buttons are the same).
  const shown = world.dump.entities.find((e) => e.type === 'location' && e.visibility === 'players' && !e.template)!
  await open(page, `/w/${world.slug}/p/${shown.id}`)
  await expect(page.getByRole('button', { name: 'Show this page', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show players', exact: true })).toHaveCount(0)
  // Players' own list is still Handouts.
  await setView(page, world, 'player')
  await open(page, `/w/${world.slug}/handouts`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^\s*Handouts\s*\??\s*$/)
  await expect(page.locator('#handouts-show')).toHaveCount(0)
  await shot(page, `show-players-names-${device}`)
})

test('“New” in the Toolbox marks only a tool that came after this device first opened it, for two weeks (WORDS-8)', async ({ page, world }) => {
  // (The clock is the whole browser profile's, not this tab's: left fixed, every test after this one in the same browser reads the same moment for ever, and one that compares two times fails.)
  try {
    const w = `/w/${world.slug}`
    // A device opening the Toolbox for the first time: everything is new to it, so nothing says New.
    await open(page, `${w}/more`)
    await expect(page.locator('.tool-new')).toHaveCount(0)
    // …and neither later that day, the day after, nor to one whose clock says a tool comes only next week.
    await page.reload()
    await expect(page.locator('.toolbox-card').first()).toBeVisible()
    await expect(page.locator('.tool-new')).toHaveCount(0)
    for (const day of ['2026-12-03T09:00:00', '2026-12-31T00:30:00Z', '2027-01-01T09:00:00']) {
      await page.clock.setFixedTime(new Date(day))
      await page.evaluate(() => localStorage.removeItem('atlas.toolbox.new'))
      await page.reload()
      await expect(page.locator('.toolbox-card').first()).toBeVisible()
      await expect(page.locator('.tool-new'), day).toHaveCount(0)
    }
    // One that began on the day a tool came had it from the start too, whenever that day it was noted.
    await page.evaluate(() => localStorage.setItem('atlas.toolbox.new', JSON.stringify({ since: Date.parse('2026-12-31T10:00:00Z'), first: {} })))
    await page.reload()
    await expect(page.locator('.toolbox-card').first()).toBeVisible()
    await expect(page.locator('.tool-new')).toHaveCount(0)
    // A device that began before the tools of December came: they are New on it, for two weeks.
    await page.evaluate(() => localStorage.setItem('atlas.toolbox.new', JSON.stringify({ since: Date.parse('2026-11-01'), first: {} })))
    await page.reload()
    await expect(page.locator('.tool-new').first()).toBeVisible()
    const first = await page.evaluate(() => JSON.parse(localStorage.getItem('atlas.toolbox.new')!).first as Record<string, number>)
    expect(Object.keys(first).length).toBeGreaterThan(0)
    // Two weeks after this device first listed them, they are just tools.
    const long = Date.parse('2027-01-01') - 15 * 24 * 60 * 60 * 1000
    await page.evaluate((long) => {
      const v = JSON.parse(localStorage.getItem('atlas.toolbox.new')!)
      for (const k of Object.keys(v.first)) v.first[k] = long
      localStorage.setItem('atlas.toolbox.new', JSON.stringify(v))
    }, long)
    await page.reload()
    await expect(page.locator('.tool-new')).toHaveCount(0)
  } finally {
    await page.clock.setSystemTime(new Date())
  }
})
