import { expect, mapSide, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'

/**
 * The GM's map toolbar on a laptop (src/mapToolbar.tsx), the owner's picks of 18 December. 11c:
 * “Build | Play” at its start shows one side's tools (Select and What players see on both), a tool of
 * the side left behind is put down while one on both stays, the side is kept on the device for the
 * world, a map shown live opens on Play, and a worldbuilding world has no switch. 12b: one “What
 * players see” in place of Fog and Light, a panel with Fog, How it lifts and Light (the long notes
 * behind More) whose fog tools still paint on the map, and the Tokens bar's one line on Uncovering
 * that opens it. (The phone's bar and sheet: tests/phone.spec.ts.)
 */

test.skip(({ device }) => device !== 'laptop', 'a phone has its own bar (tests/phone.spec.ts)')

const BUILD = ['Select', 'Pin', '⬠ Region', 'Line', 'Party', 'Edit map', 'What players see', 'Export or print ▾', 'Map settings', 'Layers', 'Time']
const PLAY = ['Select', 'Ruler', 'Trip', 'Draw', 'Tokens', 'Shapes', 'Show this map (live)', 'What players see']
const ALL = [...new Set([...BUILD, ...PLAY])]

/** The toolbar's buttons that show, by name, among the ones a side can have. */
async function showing(page: Page) {
  const out: string[] = []
  for (const name of ALL) if (await page.locator('.map-toolbar').getByRole('button', { name, exact: true }).or(page.locator('.map-toolbar').getByRole('link', { name, exact: true })).isVisible()) out.push(name)
  return out
}

const sideNow = (page: Page) => page.locator('.map-tools').getByRole('radiogroup', { name: 'Build or Play' }).locator('[aria-checked="true"]')

test('Build | Play: one side’s tools at a time, a tool of the other side put down, kept for the world on this device', async ({ page, world }) => {
  const url = `/w/${world.slug}/maps/${world.map('Cinderford').id}`
  await open(page, url)
  // A map nobody is shown starts on Build (the first time on this device).
  await expect(sideNow(page)).toHaveText('Build')
  await expect.poll(() => showing(page)).toEqual(ALL.filter((n) => BUILD.includes(n)))
  // The switch is the first thing on the toolbar.
  const first = page.locator('.map-tools > *').first()
  await expect(first).toHaveAttribute('aria-label', 'Build or Play')

  // Play: the tools for the table.
  await mapSide(page, 'Play')
  await expect.poll(() => showing(page)).toEqual(ALL.filter((n) => PLAY.includes(n)))

  // A tool of the side left behind is put down, its bar with it.
  await page.locator('.map-tools').getByRole('button', { name: 'Ruler', exact: true }).click()
  await expect(page.locator('.measure-bar')).toBeVisible()
  await mapSide(page, 'Build')
  await expect(page.locator('.measure-bar')).toHaveCount(0)
  await expect(page.locator('.map-tools').getByRole('button', { name: 'Select', exact: true })).toHaveClass(/\bon\b/)
  // Region's clicks and Finish go in a strip over the map, which says how to finish, and the map doesn't move (MAPSBUILD-8)
  const mapTop = async () => (await page.locator('.leaflet-map').boundingBox())!.y
  const before = await mapTop()
  await page.locator('.map-tools').getByRole('button', { name: '⬠ Region', exact: true }).click()
  await expect(page.locator('.map-mark-strip').getByRole('button', { name: 'Finish region' })).toBeVisible()
  await expect(page.locator('.map-mark-strip')).toContainText('Click each corner, then Finish region.')
  expect(await mapTop()).toBe(before)
  await mapSide(page, 'Play')
  await expect(page.getByRole('button', { name: 'Finish region' })).toHaveCount(0)
  // What players see is on both sides, and stays open across the switch.
  await page.locator('.map-tools').getByRole('button', { name: 'What players see', exact: true }).click()
  await expect(page.locator('.players-see')).toBeVisible()
  await mapSide(page, 'Build')
  await expect(page.locator('.players-see')).toBeVisible()
  await mapSide(page, 'Play')
  await expect(page.locator('.players-see')).toBeVisible()
  // Map settings and the layers close on the way to Play.
  await mapSide(page, 'Build')
  await page.locator('.map-quick').getByRole('button', { name: 'Map settings', exact: true }).click()
  await expect(page.locator('.map-panel.settings')).toBeVisible()
  await mapSide(page, 'Play')
  await expect(page.locator('.map-panel.settings')).toHaveCount(0)

  // Kept on this device for the world: Play again on the next visit.
  await open(page, url)
  await expect(sideNow(page)).toHaveText('Play')
  // A tool of the other side picked another way (a page's “Put it on the map” picks Pin) brings its side up.
  const place = world.page('Sabe Hallows')
  await open(page, `${url}?place=${place.id}`)
  await expect(sideNow(page)).toHaveText('Build')
  await expect(page.locator('.place-bar')).toBeVisible()
  await page.locator('.place-bar').getByRole('button', { name: 'Cancel' }).click()
  // ...for now only: the side kept is still Play.
  await open(page, url)
  await expect(sideNow(page)).toHaveText('Play')
  await mapSide(page, 'Build')
})

test('Build | Play: a map being shown to players opens on Play, whatever side was kept', async ({ page, world }) => {
  const map = world.map('Cinderford')
  const url = `/w/${world.slug}/maps/${map.id}`
  await open(page, url)
  const was = await getRecord(page, 'worlds', world.id)
  try {
    await expect(sideNow(page)).toHaveText('Build')
    await mapSide(page, 'Play')
    await page.locator('.map-tools').getByRole('button', { name: 'Show this map (live)', exact: true }).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    await mapSide(page, 'Build')
    await open(page, url)
    await expect(page.locator('.map-live-chip')).toBeVisible()
    await expect(sideNow(page)).toHaveText('Play')
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('a worldbuilding world’s map has no Build | Play, and What readers see has the fog alone', async ({ page, world }) => {
  const url = `/w/${world.slug}/maps/${world.map('Cinderford').id}`
  await open(page, url)
  const was = await patchRecord(page, 'worlds', world.id, { hideGame: true })
  try {
    await open(page, url)
    await expect(page.locator('.map-tools').getByRole('button', { name: 'Pin', exact: true })).toBeVisible()
    await expect(page.locator('.map-tools').getByRole('radiogroup', { name: 'Build or Play' })).toHaveCount(0)
    await expect(page.locator('.map-tools').getByRole('button', { name: 'Ruler', exact: true })).toBeVisible()
    for (const name of ['Fog', 'Light', 'What players see']) await expect(page.locator('.map-tools').getByRole('button', { name, exact: true })).toHaveCount(0)
    await page.locator('.map-tools').getByRole('button', { name: 'What readers see', exact: true }).click()
    await expect(page.locator('.players-see h2')).toContainText('What readers see')
    await expect(page.locator('.players-see .see-part > h3')).toHaveText([/^Fog/])
    await expect(page.locator('.players-see').getByText('Readers see only what you uncover')).toBeVisible()
    await expect(page.locator('.players-see .see-more')).toHaveCount(0)
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('What players see: Fog, How it lifts and Light in one panel, the fog tools painting on the map; the Tokens bar says how it lifts and opens it', async ({ page, world }) => {
  const map = world.map('Cinderford')
  const url = `/w/${world.slug}/maps/${map.id}`
  await open(page, url)
  const was = await getRecord(page, 'maps', map.id)
  try {
    const tools = page.locator('.map-tools')
    for (const name of ['Fog', 'Light']) await expect(tools.getByRole('button', { name: new RegExp(`^${name}`) })).toHaveCount(0)
    await tools.getByRole('button', { name: 'What players see', exact: true }).click()
    await expect(tools.getByRole('button', { name: 'What players see', exact: true })).toHaveAttribute('aria-pressed', 'true')
    const panel = page.locator('.players-see')
    await expect(panel.locator('h2')).toContainText('What players see')
    await expect(panel.locator('.see-part > h3')).toHaveText([/^As players see it/, /^Fog/, /^How it lifts/, /^Light/])
    // Each part with its own help tip.
    await expect(panel.locator('.see-part > h3 .help')).toHaveCount(4)
    await expect(panel.getByRole('radiogroup', { name: 'Uncovering' }).getByRole('radio')).toHaveText(['By hand', 'Party’s view', 'Each their own'])
    await expect(panel.getByRole('radiogroup', { name: 'How dark it is' }).getByRole('radio')).toHaveCount(3)
    // The long notes wait behind More.
    const more = panel.locator('.see-more')
    await expect(more.locator('summary')).toHaveText('More: walls, doors and lights drawn on the map')
    await expect(more.getByText(/light reaches all round|Walls, closed doors/)).toBeHidden()
    await more.locator('summary').click()
    await expect(more.getByText(/light reaches all round|Walls, closed doors/)).toBeVisible()

    // The fog: on, then a circle clicked on the map is uncovered with the panel open.
    await panel.getByRole('checkbox', { name: 'Players see only what you uncover' }).click()
    await expect(panel.getByRole('checkbox', { name: 'Players see only what you uncover' })).toBeChecked()
    await expect.poll(async () => ((await getRecord(page, 'maps', map.id)) as { fog?: { on: boolean } }).fog?.on).toBe(true)
    await panel.getByRole('button', { name: /Circle/ }).click()
    // A spot with no pin on it (a pin takes the click), among the houses west of the market.
    const box = (await page.locator('.leaflet-image-layer').first().boundingBox())!
    await page.mouse.click(box.x + box.width * 0.12, box.y + box.height * 0.62)
    await expect.poll(async () => ((await getRecord(page, 'maps', map.id)) as { fog?: { shapes: unknown[] } }).fog?.shapes.length).toBe(1)
    await expect(panel.getByRole('button', { name: /Undo/ })).toBeEnabled()
    // Light: Dim brings the lights' controls.
    await panel.getByRole('radio', { name: /Dim/ }).click()
    await expect(panel.getByRole('button', { name: 'Put down a light' })).toBeVisible()
    await expect(panel.getByRole('combobox', { name: 'Kind of light to put down' })).toBeVisible()

    // The Tokens bar: one line saying which is on, its link opening the panel.
    await mapSide(page, 'Play')
    await tools.getByRole('button', { name: 'Tokens', exact: true }).click()
    // (under More in the Tokens panel: the bar above the map is one row)
    const tokensMore = page.locator('.tokens-panel .tokens-more')
    if ((await tokensMore.getAttribute('open')) === null) await tokensMore.locator('summary').click()
    const line = tokensMore.locator('.tokens-uncovering')
    await expect(line).toContainText('Uncovering By hand')
    await expect(tokensMore.getByRole('radiogroup', { name: 'Uncovering' })).toHaveCount(0)
    await expect(panel).toHaveCount(0)
    await line.getByRole('button', { name: 'Change it in What players see' }).click()
    await expect(panel.getByRole('radiogroup', { name: 'Uncovering' })).toBeVisible()
    await expect(page.locator('.tokens-bar')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Close' }).click()
    await expect(panel).toHaveCount(0)
    await mapSide(page, 'Build')
  } finally {
    await putBack(page, 'maps', [[map.id, was]])
  }
})

test('the map stays where it is when a pin’s panel opens or a token is clicked, a token’s card opens with Hidden in reach, and Layers is lit only while its panel shows', async ({ page, world }) => {
  const picture = async () => (await page.locator('.leaflet-image-layer').first().boundingBox())!
  // A pin put down (MAPSBUILD-2): its panel takes the map's edge, and the map doesn't move under the pointer.
  const ash = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${ash.id}`)
  // The rows over the map fill in as each thing is read, and each new one takes a little of the map: “The party
  // at…” (it waits for the sessions and the pages) and “Up to…” (for the other maps' pins) come last, and with
  // both the buttons go on a second row. Measured before they had come, the map had moved by half that row, or
  // the whole of it, whatever was opened after.
  await expect(page.locator('.map-toolbar').getByRole('link', { name: /^Up to/ }).or(page.locator('.map-toolbar').getByText(/Up to: /)).first()).toBeVisible()
  await expect(page.locator('.map-quick .where-we-are')).toBeVisible()
  await expect(page.locator('.map-quick').getByRole('button', { name: 'Time', exact: true })).toBeVisible()
  await expect(page.locator('.map-legend')).toBeVisible()
  const before = await picture()
  await mapSide(page, 'Build')
  await page.locator('.map-tools').getByRole('button', { name: 'Pin', exact: true }).click()
  const box = (await page.locator('.leaflet-map').boundingBox())!
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.5)
  await page.getByRole('dialog', { name: 'What is here?' }).getByRole('button', { name: 'Close' }).click()
  await page.locator('.map-quick').getByRole('button', { name: 'Map settings', exact: true }).click()
  await page.waitForTimeout(400)
  const after = await picture()
  expect(Math.abs(after.x - before.x)).toBeLessThan(2)
  expect(Math.abs(after.y - before.y)).toBeLessThan(2)

  // Layers, then Map settings: Layers goes out; pressed again it brings its panel back (MAPSBUILD-11).
  const layers = page.locator('button.layers-toggle')
  await layers.click()
  await expect(layers).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.map-quick').getByRole('button', { name: 'Map settings', exact: true }).click()
  await expect(layers).toHaveAttribute('aria-pressed', 'false')
  await layers.click()
  await expect(layers).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.map-panel')).not.toHaveClass(/settings/)

  // A token clicked on the map (MAPSPLAY-7): the map stays put, and its card opens with Hidden on screen (MAPSPLAY-6).
  const barrow = world.map('The Glass Barrow')
  await open(page, `/w/${world.slug}/maps/${barrow.id}`)
  await mapSide(page, 'Play')
  await page.locator('.map-tools').getByRole('button', { name: 'Tokens', exact: true }).click()
  await expect(page.locator('.map-token').filter({ hasText: 'Borrin' }).first()).toBeVisible()
  await expect(page.locator('.tokens-bar')).toBeVisible()
  const open1 = await picture()
  await page.locator('.map-token').filter({ hasText: 'Borrin' }).first().click()
  await expect(page.locator('.token-card')).toBeVisible()
  await page.waitForTimeout(500)
  const open2 = await picture()
  expect(Math.abs(open2.x - open1.x)).toBeLessThan(2)
  expect(Math.abs(open2.y - open1.y)).toBeLessThan(2)
  const hidden = (await page.locator('.token-card').getByLabel('Hidden from players').boundingBox())!
  expect(hidden.y + hidden.height).toBeLessThan(page.viewportSize()!.height)
})

test('a map shown live: the window never scrolls and the banner keeps its place; As players see it draws the players’ map with nothing sent, and a GM-only map has nothing to show', async ({ page, world }) => {
  const barrow = world.map('The Glass Barrow')
  const url = `/w/${world.slug}/maps/${barrow.id}`
  await open(page, url)
  const was = await getRecord(page, 'worlds', world.id)
  // (The Glass Barrow starts GM only: revealed for this part, put back after.)
  const mapWas = await patchRecord(page, 'maps', barrow.id, { visibility: 'players' })
  try {
    await open(page, url)
    await mapSide(page, 'Play')
    await page.locator('.map-tools').getByRole('button', { name: 'Show this map (live)', exact: true }).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    const banner = page.locator('.showing-banner')
    await expect(banner).toBeVisible()
    // Tokens open, a token's card open: the window itself doesn't scroll (MAPSPLAY-11), the banner stays on screen.
    await page.locator('.map-tools').getByRole('button', { name: 'Tokens', exact: true }).click()
    await page.locator('.map-token').filter({ hasText: 'Borrin' }).first().click()
    await expect(page.locator('.token-card')).toBeVisible()
    await page.mouse.wheel(0, 2000)
    await page.waitForTimeout(300)
    const scroll = await page.evaluate(() => ({ y: window.scrollY, h: document.scrollingElement!.scrollHeight, inner: window.innerHeight }))
    expect(scroll.y).toBe(0)
    expect(scroll.h).toBeLessThanOrEqual(scroll.inner + 1)
    const b = (await banner.boundingBox())!
    expect(b.y).toBeGreaterThanOrEqual(0)
    const map = (await page.locator('.map-body').boundingBox())!
    expect(map.y + map.height).toBeLessThanOrEqual(scroll.inner + 1)

    // As players see it (MAPSPLAY-10): the players' map over the GM's own, then back.
    await page.locator('.map-tools').getByRole('button', { name: 'What players see', exact: true }).click()
    const sw = page.locator('.players-see').getByRole('switch', { name: 'As players see it' })
    await expect(sw).toBeEnabled()
    await sw.click()
    const look = page.locator('.as-players')
    await expect(look).toBeVisible()
    await expect(look.locator('.live-map-wrap')).toBeVisible()
    await expect(look).toContainText('Nothing is sent.')
    await look.getByRole('button', { name: 'Back to your map' }).click()
    await expect(look).toHaveCount(0)
    await expect(sw).toHaveAttribute('aria-checked', 'false')
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
    await putBack(page, 'maps', [[barrow.id, mapWas]])
  }

  // A GM-only map: the switch can't be turned on, and says why.
  await open(page, url)
  await mapSide(page, 'Play')
  await page.locator('.map-tools').getByRole('button', { name: 'What players see', exact: true }).click()
  await expect(page.locator('.players-see').getByRole('switch', { name: 'As players see it' })).toBeDisabled()
  await expect(page.locator('.players-see')).toContainText('This map is GM only')
})
