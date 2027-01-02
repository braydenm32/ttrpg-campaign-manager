import { expect, here, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack } from './lib/records'

/**
 * Scrolling and moving around on a phone (src/phone.css, src/phoneFrame.ts): the top bar slides away
 * while you scroll down and comes back when you scroll up; the map builder takes the whole screen
 * (tools along the bottom, the tool's options in a sheet, the rest under ⋯); a map always fits the
 * screen, with its tools along its foot (src/mapPhoneTools.tsx); no box scrolls up and down inside the scrolling page; lists of pages are slim.
 */
test.beforeEach(({ device }) => test.skip(device !== 'phone', 'phone only'))

/** Scrolls the page by a few small steps, the way a finger does, and lets the bar catch up. */
async function scrollBy(page: Page, dy: number) {
  for (let i = 0; i < 4; i++) {
    await page.evaluate((d) => window.scrollBy(0, d), dy / 4)
    await page.waitForTimeout(60)
  }
  await page.waitForTimeout(400)
}

/** Boxes inside the screen that scroll up and down on their own (a scroll inside the scroll). */
const innerScrollers = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#main-content *')]
      .filter((el) => {
        const cs = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 4
      })
      .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`),
  )

test('the top bar slides away while scrolling down a page and comes back on scrolling up', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/s/${world.session(1).id}?tab=prep`)
  const bar = page.locator('.topbar')
  await expect(bar).toBeInViewport()
  await scrollBy(page, 900)
  await expect(page.locator('body')).toHaveClass(/bar-tucked/)
  await expect.poll(async () => (await bar.boundingBox())!.y + (await bar.boundingBox())!.height).toBeLessThanOrEqual(1)
  // The jump buttons move up into its place; the bottom bar stays.
  await expect.poll(async () => (await page.locator('.jump-row.phone-only').boundingBox())!.y).toBeLessThan(10)
  await expect(page.getByRole('navigation', { name: 'Areas' })).toBeInViewport()
  await scrollBy(page, -80)
  await expect(page.locator('body')).not.toHaveClass(/bar-tucked/)
  await expect.poll(async () => (await bar.boundingBox())!.y).toBeGreaterThanOrEqual(0)
  // Another screen starts with the bar in sight.
  await scrollBy(page, 900)
  await expect(page.locator('body')).toHaveClass(/bar-tucked/)
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Atlas' }).click()
  await expect.poll(() => here(page)).toBe(`${w}/maps`)
  await expect(page.locator('body')).not.toHaveClass(/bar-tucked/)
})

test('a page’s row of parts keeps its “?” in sight at the end, and fades only when a part runs in under it', async ({ page, world }) => {
  await setView(page, world, 'gm')
  for (const name of ['The Drowned Man', 'Ferrow Gant']) {
    await open(page, `/w/${world.slug}/p/${world.pageSlug(name)}`)
    const row = page.locator('.jump-row').first()
    await row.waitFor()
    await expect(async () => {
      const got = await row.evaluate((el) => {
        const help = el.querySelector(':scope > .help')!.getBoundingClientRect()
        const last = el.querySelector(':scope > .help')!.previousElementSibling!.getBoundingClientRect()
        const mark = document.elementFromPoint((help.left + help.right) / 2, (help.top + help.bottom) / 2)
        return { sight: help.right <= innerWidth + 1, top: !!mark?.closest('.help'), under: last.right - help.left > 8, fades: el.dataset.cut?.includes('right') ?? false }
      })
      expect(got).toMatchObject({ sight: true, top: true, fades: got.under })
    }, name).toPass({ timeout: 8000 })
  }
})

test('the map builder takes the whole screen, with the tools at the bottom and the options in a sheet', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const map = world.map('Cinderford').id
  await open(page, `${w}/maps/${map}/draw`)
  await expect(page.locator('.topbar')).toBeHidden()
  await expect(page.getByRole('navigation', { name: 'Areas' })).toBeHidden()
  // Nothing to scroll: the map, its bar and its tools fit the screen.
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight)).toBeLessThanOrEqual(1)
  const tools = page.locator('.builder-tools > button')
  for (const tool of await tools.all()) await expect(tool).toBeInViewport({ ratio: 1 })
  const view = page.viewportSize()!
  expect((await page.locator('.builder-tools').boundingBox())!.y).toBeGreaterThan(view.height - 120)
  // The tool's options: one line until opened, then above the tools and scrolling inside themselves.
  const handle = page.locator('.sheet-handle')
  await page.getByRole('button', { name: 'Place', exact: true }).click()
  // (folded, it shows the piece in hand: its picture and its name)
  await expect(handle.locator('.sheet-piece canvas, .sheet-piece img').first()).toBeVisible()
  await expect(handle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByPlaceholder(/Find a piece/)).toBeHidden()
  await handle.click()
  await expect(handle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByPlaceholder(/Find a piece/)).toBeVisible()
  const sheet = (await page.locator('.builder-panel').boundingBox())!
  expect(sheet.y + sheet.height).toBeLessThanOrEqual((await page.locator('.builder-tools').boundingBox())!.y + 1)
  await handle.click()
  await expect(handle).toHaveAttribute('aria-expanded', 'false')
  // ⋯ holds zoom, Fit, Export, Versions and the layers; picking one closes it.
  const menu = page.getByRole('button', { name: /^More: zoom/ })
  await menu.click()
  await expect(menu).toHaveAttribute('aria-expanded', 'true')
  for (const name of ['Zoom in', 'Zoom out', 'Fit', 'Export', 'Versions', 'Layers and map settings']) await expect(page.locator('.builder-menu').getByRole('button', { name })).toBeVisible()
  await page.locator('.builder-menu').getByRole('button', { name: 'Layers and map settings' }).click()
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await expect(handle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('heading', { name: /Layers/ })).toBeInViewport()
  // Done goes back to the map, with the world's bars back.
  await page.getByRole('link', { name: '← Done' }).click()
  await expect.poll(() => here(page)).toBe(`${w}/maps/${map}`)
  await expect(page.locator('.topbar')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Areas' })).toBeVisible()
})

test('a map fits the screen, even with the Player view bar showing', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const map = world.map('Cinderford').id
  for (const view of ['gm', 'player'] as const) {
    await setView(page, world, view)
    await open(page, `${w}/maps/${map}`)
    await expect(page.locator('.leaflet-container')).toBeVisible()
    expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight)).toBeLessThanOrEqual(1)
    const m = (await page.locator('.leaflet-container').boundingBox())!
    const bar = (await page.getByRole('navigation', { name: 'Areas' }).boundingBox())!
    expect(m.y + m.height).toBeLessThanOrEqual(bar.y + 1)
    // Its name and buttons share one line, under the top bar.
    await expect(page.getByRole('heading', { name: 'Cinderford', level: 1 })).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Names' })).toBeInViewport()
  }
})

test('a map’s tools on a phone: five along the foot, All tools for the rest, and the picked tool in a sheet that leaves the map in view', async ({ page, world }) => {
  test.setTimeout(120_000)
  const w = `/w/${world.slug}`
  const url = `${w}/maps/${world.map('Cinderford').id}`
  await open(page, url)
  await page.evaluate(() => localStorage.removeItem('codex.mapBar.gm'))
  await open(page, url)
  const dock = page.getByRole('navigation', { name: 'Map tools' })
  const map = page.locator('.leaflet-container')
  try {
    // No old block of tools: the bar holds the usual five and All tools, under the map.
    await expect(page.locator('.map-tools')).toHaveCount(0)
    await expect(dock.locator('.map-tool .tool-word')).toHaveText(['Select', 'Tokens', 'Ruler', 'Pin', 'What players see', 'All tools'])
    const m = (await map.boundingBox())!
    expect((await dock.boundingBox())!.y).toBeGreaterThanOrEqual(m.y + m.height - 1)
    // The map keeps most of the screen.
    expect(m.height).toBeGreaterThan(844 * 0.55)

    // All tools: every tool in three groups; a tap picks one and the sheet goes.
    await dock.getByRole('button', { name: 'All tools' }).click()
    const all = page.getByRole('dialog', { name: 'All map tools' })
    await expect(all.locator('h3')).toHaveText(['At the table', 'Mark the map', 'This map'])
    for (const name of ['Ruler', 'Tokens', 'Region', 'Line', 'What players see', 'Time', 'Export or print', 'Map settings']) await expect(all.getByRole('button', { name, exact: true })).toBeVisible()
    // Fog and Light are one tool now (12b), listed once.
    await expect(all.getByRole('button', { name: 'What players see', exact: true })).toHaveCount(1)
    for (const name of ['Fog', 'Light']) await expect(all.getByRole('button', { name, exact: true })).toHaveCount(0)
    await all.getByRole('button', { name: 'Region', exact: true }).click()
    await expect(all).toHaveCount(0)
    // Its options in a sheet over the foot of the map: half of it at most, then folded to one line, then put away.
    const sheet = page.getByRole('region', { name: 'Region' })
    await expect(sheet.getByRole('button', { name: 'Finish region' })).toBeVisible()
    expect((await sheet.boundingBox())!.height).toBeLessThanOrEqual(m.height * 0.5)
    await sheet.getByRole('button', { name: /Fold Region/ }).click()
    await expect(sheet.getByRole('button', { name: 'Finish region' })).toBeHidden()
    expect((await sheet.boundingBox())!.height).toBeLessThan(80)
    await sheet.getByRole('button', { name: /Open Region/ }).click()
    await expect(sheet.getByRole('button', { name: 'Finish region' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Put Region away' }).click()
    await expect(sheet).toHaveCount(0)
    await expect(dock.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true')

    // Tokens: its switches and the party list share one sheet, the map still in view above it.
    await dock.getByRole('button', { name: 'Tokens' }).click()
    const tokens = page.getByRole('region', { name: 'Tokens' })
    // (the bar's one row, then the panel: “New tokens start hidden” is under its More)
    const more = tokens.locator('.tokens-more')
    if ((await more.getAttribute('open')) === null) await more.locator('summary').click()
    await expect(tokens.getByText('New tokens start hidden')).toBeVisible()
    await expect(tokens.locator('.token-list').first()).toBeAttached()
    expect((await tokens.boundingBox())!.y).toBeGreaterThan(m.y + m.height * 0.4)
    await tokens.getByRole('button', { name: 'Put Tokens away' }).click()

    // Holding a tool puts it on the bar (a full bar gives up its last place); “Change the bar” does it with a tap.
    await dock.getByRole('button', { name: 'All tools' }).click()
    const time = all.getByRole('button', { name: 'Time', exact: true })
    const b = (await time.boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(700)
    await page.mouse.up()
    await expect(dock.locator('.map-tool .tool-word')).toHaveText(['Select', 'Tokens', 'Ruler', 'Pin', 'Time', 'All tools'])
    // (the hold picked nothing)
    await expect(all).toBeVisible()
    await all.getByRole('button', { name: 'Change the bar' }).click()
    await all.getByRole('button', { name: 'Pin', exact: true }).click()
    await expect(dock.locator('.map-tool .tool-word')).toHaveText(['Select', 'Tokens', 'Ruler', 'Time', 'All tools'])
    // It is this device's choice: still there on the next visit.
    await open(page, url)
    await expect(dock.locator('.map-tool .tool-word')).toHaveText(['Select', 'Tokens', 'Ruler', 'Time', 'All tools'])
    await dock.getByRole('button', { name: 'All tools' }).click()
    await all.getByRole('button', { name: 'Put back the usual tools' }).click()
    await expect(dock.locator('.map-tool .tool-word')).toHaveText(['Select', 'Tokens', 'Ruler', 'Pin', 'What players see', 'All tools'])

    // Export and Print are one tile, and one box with the two copies and the file (question 29; All tools is still open).
    await all.getByRole('button', { name: 'Export or print' }).click()
    const out = page.getByRole('dialog', { name: 'Export or print' })
    await expect(out.getByRole('link', { name: /Players’ copy/ })).toBeVisible()
    await expect(out.getByRole('link', { name: /Your copy/ })).toBeVisible()
    await out.getByRole('button', { name: /Export a file/ }).click()
    await expect(page.getByRole('dialog', { name: 'Export map' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // What players see: the fog, how it lifts and the light in one sheet.
    await dock.getByRole('button', { name: 'What players see' }).click()
    const see = page.getByRole('region', { name: 'What players see' })
    await expect(see.locator('.see-part > h3')).toHaveText([/^As players see it/, /^Fog/, /^How it lifts/, /^Light/])
    await expect(see.getByRole('checkbox', { name: /Players see only what you uncover/ })).toBeVisible()
    await expect(see.getByRole('radiogroup', { name: 'Uncovering' })).toBeVisible()
    await expect(see.getByRole('radiogroup', { name: 'How dark it is' })).toBeVisible()
    await see.getByRole('button', { name: 'Put What players see away' }).click()
    await expect(see).toHaveCount(0)

    // A bar this device chose with Fog or Light on it gets What players see in their place, never a gap.
    await page.evaluate(() => localStorage.setItem('codex.mapBar.gm', JSON.stringify(['select', 'fog', 'measure', 'pin', 'tokens'])))
    await open(page, url)
    await expect(dock.locator('.map-tool .tool-word')).toHaveText(['Select', 'What players see', 'Ruler', 'Pin', 'Tokens', 'All tools'])
    await page.evaluate(() => localStorage.setItem('codex.mapBar.gm', JSON.stringify(['light', 'select', 'measure', 'fog'])))
    await open(page, url)
    await expect(dock.locator('.map-tool .tool-word')).toHaveText(['What players see', 'Select', 'Ruler', 'All tools'])
  } finally {
    await page.evaluate(() => localStorage.removeItem('codex.mapBar.gm'))
  }
  // A player gets their own few tools along the foot.
  await setView(page, world, 'player')
  await open(page, url)
  // …all of them there, so there is no All tools (question 29); the map's own tip stands by its name instead.
  await expect(dock.locator('.map-tool .tool-word')).toHaveText(['Ruler', 'Print'])
  await expect(page.locator('.map-title + .help')).toBeVisible()
  // A bar the device once chose can't hide one of them.
  await page.evaluate(() => localStorage.setItem('codex.mapBar.player', JSON.stringify(['measure'])))
  await open(page, url)
  await expect(dock.locator('.map-tool .tool-word')).toHaveText(['Ruler', 'Print'])
  await page.evaluate(() => localStorage.removeItem('codex.mapBar.player'))
  await setView(page, world, 'gm')
})

test('no box scrolls up and down inside the page', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  for (const url of [
    `${w}/s/${world.session(1).id}/lectern`,
    `${w}/p/${world.pageSlug('Cinderford')}?edit=1`,
    `${w}/settings`,
    `${w}/web`,
  ]) {
    await open(page, url)
    await page.waitForTimeout(500)
    expect(await innerScrollers(page), url).toEqual([])
  }
  // The relationship web lets a finger scroll the page past it.
  await expect(page.locator('.web-graph').first()).toHaveCSS('touch-action', 'pan-y')
  // The Lectern's notes show the newest lines, with the rest a tap away.
  await open(page, `${w}/s/${world.session(1).id}/lectern`)
  const all = page.getByRole('button', { name: 'Show all the notes' })
  if (await all.count()) {
    await all.click()
    await expect(page.getByRole('button', { name: 'Show only the newest' })).toBeVisible()
  }
})

test('lists of pages are slim cards: the name, two lines and any status', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/npcs`)
  const cards = page.locator('.entity-cards > .card')
  expect(await cards.count()).toBeGreaterThan(20)
  for (const card of (await cards.all()).slice(0, 10)) {
    expect((await card.boundingBox())!.height).toBeLessThan(150)
    await expect(card.locator('.tag:not([class*="status-"])').first()).toBeHidden()
  }
})

test('a row of jump buttons fades where it is cut, and not at its end (POLISH-10)', async ({ page, world, device }) => {
  test.skip(device !== 'phone', 'the row only runs off the edge on a phone')
  await open(page, `/w/${world.slug}/p/${world.pageSlug('Ford Street')}`)
  const row = page.locator('nav.page-jumps')
  await expect(row).toHaveAttribute('data-cut', 'right')
  await row.evaluate((el) => (el.scrollLeft = el.scrollWidth))
  await expect(row).toHaveAttribute('data-cut', 'left')
})

test('on a short window the jump row stops sticking under the top bar (POLISH-11)', async ({ page, world, device }) => {
  test.skip(device !== 'phone', 'a phone on its side')
  await page.setViewportSize({ width: 720, height: 450 })
  await open(page, `/w/${world.slug}/p/${world.pageSlug('Ford Street')}`)
  const row = page.locator('nav.page-jumps')
  await expect(row).toBeVisible()
  expect(await row.evaluate((el) => getComputedStyle(el).position)).toBe('static')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => row.evaluate((el) => getComputedStyle(el).position)).toBe('sticky')
})

test('the quest board stacks with In play above the hooks, and the top bar’s date button says the day, even 360 px wide (CAMPAIGN-2, CAMPAIGN-16)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/quests`)
  const top = async (stage: string) => (await page.locator('.thread-column', { has: page.getByRole('heading', { name: new RegExp(`^${stage}`) }) }).boundingBox())!.y
  expect(await top('In play')).toBeLessThan(await top('Hook'))
  // Each column folds after 8 cards, so the next one is close by.
  await expect(page.locator('.thread-column.status-open .thread-card')).toHaveCount(8)
  await page.setViewportSize({ width: 360, height: 780 })
  try {
    await open(page, w)
    const date = page.locator('.topbar a.world-date')
    const short = await date.locator('.world-date-short').getAttribute('data-short')
    expect(short).toMatch(/^\d+ \S/)
    const shown = await date.locator('.world-date-short').evaluate((el) => getComputedStyle(el, '::after').content)
    expect(shown).toBe(`"${short}"`)
    // The bar still fits: nothing in it runs past the window's edge.
    const right = await page.locator('.topbar > *:not(.area-tabs)').evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().right)))
    expect(right).toBeLessThanOrEqual(360)
    const box = (await date.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
  } finally {
    await page.setViewportSize({ width: 390, height: 844 })
  }
})

test('in the builder on a phone: all nine of a battle map’s tools are in reach, and a tap that places a town or a label leaves its question open (MAPSBUILD-2, 3, 5)', async ({ page, world }) => {
  test.setTimeout(120_000)
  const w = `/w/${world.slug}`
  await open(page, `${w}/maps/${world.map('The Glass Barrow').id}/draw`)
  const tools = page.locator('.builder-tools > button')
  await expect(tools).toHaveCount(9)
  for (const tool of await tools.all()) await expect(tool).toBeInViewport({ ratio: 1 })

  // A new world map, made and taken away again by hand.
  const name = 'Test Coast (taps)'
  await open(page, `${w}/maps`)
  await page.getByRole('button', { name: /Draw a new map/ }).click()
  const start = page.getByRole('dialog')
  await start.getByLabel('Name').fill(name)
  await start.getByRole('button', { name: 'Small', exact: true }).click()
  await start.getByRole('button', { name: 'Start drawing' }).click()
  await page.waitForURL(/\/draw$/)
  const id = page.url().split('/').at(-2)!
  try {
    const canvas = page.locator('svg.builder-canvas')
    await expect(canvas).toBeVisible()
    const box = (await canvas.boundingBox())!
    const ask = page.getByRole('dialog')
    await page.getByRole('button', { name: 'Label', exact: true }).click()
    // (over the whole height of the map, so the question's own buttons come up under the finger at some)
    for (const f of [0.42, 0.5, 0.58]) {
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * f)
      await page.waitForTimeout(700)
      await expect(ask).toHaveCount(1)
      await page.keyboard.press('Escape')
      await expect(ask).toHaveCount(0)
    }
    await page.getByRole('button', { name: 'Place', exact: true }).click()
    const handle = page.locator('.sheet-handle')
    await handle.click()
    await page.getByPlaceholder(/Find a piece/).fill('town')
    await page.locator('.builder-panel .stamp-grid button').first().click()
    if ((await handle.getAttribute('aria-expanded')) === 'true') await handle.click()
    for (const f of [0.42, 0.5, 0.58]) {
      await page.touchscreen.tap(box.x + box.width * f, box.y + box.height * f)
      await page.waitForTimeout(700)
      await expect(ask.getByRole('heading', { name: /What is here/ })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(ask).toHaveCount(0)
    }
  } finally {
    const map = await getRecord(page, 'maps', id)
    await putBack(page, 'maps', [[id, null]])
    await putBack(page, 'assets', [map?.imageId, map?.playerImageId].filter(Boolean).map((a) => [a as string, null]))
  }
})

/** How much wider than the screen the page is. */
const tooWide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test('a list as a table slides inside its own box: the page keeps the screen’s width and the bottom bar', async ({ page, world }) => {
  // People have details only the GM sees, whose hidden words once made the page as wide as the table.
  await open(page, `/w/${world.slug}/npcs?view=table`)
  const table = page.getByRole('region', { name: /as a table/ })
  await expect(table).toBeVisible()
  expect(await table.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(200)
  expect(await tooWide(page)).toBeLessThanOrEqual(0)
  await expect(page.locator('.bottom-bar')).toBeInViewport()
})

test('a sixty-letter word in a name, a tag, a detail, a relationship and a want never makes the page wider', async ({ page, world }) => {
  const word = 'Vharzhulgorathmendelbrixonquathistlemurkengrommashtarilvane'
  const now = Date.now()
  const id = 'long-words-pc'
  const other = world.page('Borrin Halt').id
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', [
    [id, { id, worldId: world.id, type: 'pc', name: word, summary: `The ${word} of old`, body: 'Words.', gmNotes: '', visibility: 'gm', tags: [word], fields: [{ key: word, value: word }], relations: [{ id: 'r1', to: other, kind: 'friend of', note: word }], hooks: [{ id: 'h1', text: word, known: true }], createdAt: now, updatedAt: now }],
  ])
  try {
    await open(page, `/w/${world.slug}/p/${id}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(word)
    expect(await tooWide(page), 'the page').toBeLessThanOrEqual(0)
    for (const part of ['.entity-head h1', '.facts dt', '.facts dd', '.entity-side .tag', '.relation-list li', '.wants-list li'])
      for (const b of await page.locator(part).all()) {
        const r = await b.boundingBox()
        if (r) expect(r.x + r.width, part).toBeLessThanOrEqual(391)
      }
    await open(page, `/w/${world.slug}/characters`)
    const card = page.locator('.entity-cards > .card', { hasText: word }).first()
    await expect(card).toBeVisible()
    expect(await tooWide(page), 'the list').toBeLessThanOrEqual(0)
    expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  } finally {
    await putBack(page, 'entities', [[id, null]])
  }
})

test('a shop’s stock fits the screen, with its buttons whole', async ({ page, world }) => {
  const shop = world.page("Hesk's Chandlery")
  await open(page, `/w/${world.slug}/p/${shop.id}`)
  const sold = page.getByRole('button', { name: 'Sold to the party' }).first()
  await sold.scrollIntoViewIfNeeded()
  expect(await tooWide(page)).toBeLessThanOrEqual(0)
  const b = (await sold.boundingBox())!
  expect(b.x + b.width).toBeLessThanOrEqual(390)
})

test('a random table’s name that takes two or three lines keeps clear of the words under it, and an age’s “+ Add here” stays beside its name', async ({ page, world }) => {
  const now = Date.now()
  const id = 'long-table-name'
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', [
    [id, { id, worldId: world.id, type: 'table', name: 'Names: Orcs, Dwarves, Vesh, Ravelers, Shellbacks, Iskavethi and all of the Far Peoples', summary: 'ZZ names for the company peoples.', body: '1. One\n2. Two', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now }],
  ])
  try {
    await open(page, `/w/${world.slug}/generators`)
    const line = page.locator('.gen-table-list li', { hasText: 'ZZ names for' })
    await line.scrollIntoViewIfNeeded()
    const gap = await line.evaluate((li) => {
      const words = (el: Element) => {
        const r = document.createRange()
        r.selectNodeContents(el)
        return r.getBoundingClientRect()
      }
      return { lines: Math.round(words(li.querySelector('a')!).height / 22), gap: words(li.querySelector('span')!).top - words(li.querySelector('a')!).bottom }
    })
    expect(gap.lines, 'the name takes more than one line').toBeGreaterThan(1)
    expect(gap.gap, 'the words under it start below its last line').toBeGreaterThanOrEqual(-1)

    await open(page, `/w/${world.slug}/timeline`)
    await page.getByRole('button', { name: 'List', exact: true }).click()
    const head = page.locator('.timeline-era .section-header').first()
    const words = (await head.locator('> div').boundingBox())!
    const add = (await head.getByRole('button', { name: '+ Add here' }).boundingBox())!
    expect(add.x, 'beside the words, not under them').toBeGreaterThanOrEqual(words.x + words.width)
    expect(add.y).toBeLessThan(words.y + words.height)
  } finally {
    await putBack(page, 'entities', [[id, null]])
  }
})
