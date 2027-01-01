import { expect, mapTool, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import { readDatabase } from './lib/world'

/**
 * The small improvements to maps (question 23, group 12), on a laptop's browser at each size it needs: a map
 * opens the same way every time on a tablet, whoever looks (whole; only a phone held upright fills its box, and
 * not for a very wide picture); it stays where it is as a tool's bar comes and goes; Escape closes a pin's card
 * and Enter ends a region; a map dark from edge to edge says a word to players, without telling what is under
 * the fog; and a file that isn't a picture is refused before a name is asked for. (A locked layer in the builder:
 * map-builder-extras.spec.ts. The ruler and a player's drawing tools: table-marks.spec.ts.)
 */

test.skip(({ device }) => device !== 'laptop', 'each test sets its own size')

const picture = (page: Page) => page.locator('.leaflet-image-layer').first()

/** Where the picture lies in its box, once it has stopped moving. */
async function lies(page: Page) {
  await expect(picture(page)).toBeVisible()
  const read = () =>
    page.evaluate(() => {
      const r = document.querySelector('.leaflet-image-layer')!.getBoundingClientRect()
      const b = document.querySelector('.leaflet-container')!.getBoundingClientRect()
      return { wide: Math.round(r.width), high: Math.round(r.height), top: Math.round(r.top), left: Math.round(r.left), whole: r.left >= b.left - 2 && r.right <= b.right + 2 && r.top >= b.top - 2 && r.bottom <= b.bottom + 2 }
    })
  let last = await read()
  for (let same = 0; same < 4; ) {
    await page.waitForTimeout(150)
    const now = await read()
    same = JSON.stringify(now) === JSON.stringify(last) ? same + 1 : 0
    last = now
  }
  return last
}
const forget = (page: Page) => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('atlas.mapView.')).forEach((k) => sessionStorage.removeItem(k)))

for (const view of ['gm', 'player'] as const)
  test(`on a tablet a map opens whole, the same every time (${view})`, async ({ page, world }) => {
    test.setTimeout(150_000)
    await setView(page, world, view)
    for (const size of [{ width: 820, height: 1180 }, { width: 768, height: 1024 }, { width: 1180, height: 820 }]) {
      await page.setViewportSize(size)
      await open(page, `/w/${world.slug}/maps/${world.map('The Ashenreach').id}`)
      await forget(page)
      const seen = []
      for (let i = 0; i < 4; i++) {
        await page.reload()
        seen.push(await lies(page))
        // (now as a new visit, now coming back to it in the same tab)
        if (i === 1) await forget(page)
      }
      expect(seen[0].whole, `${size.width} wide: ${JSON.stringify(seen[0])}`).toBe(true)
      for (const s of seen) expect(s, `${size.width} wide`).toEqual(seen[0])
    }
  })

test('on a phone held upright a map fills its box, but a very wide picture opens whole (MAPSBUILD-26)', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  expect((await lies(page)).whole).toBe(false)
  const { height } = (await getRecord(page, 'maps', map.id)) as unknown as { height: number }
  const before = await patchRecord(page, 'maps', map.id, { width: height * 3 })
  try {
    await forget(page)
    await open(page, `/w/${world.slug}/maps/${map.id}`)
    expect((await lies(page)).whole).toBe(true)
  } finally {
    await putBack(page, 'maps', [[map.id, before]])
  }
})

test('the map stays where it is as a tool’s bar comes and goes (MAPSPLAY-26)', async ({ page, world }) => {
  for (const size of [{ width: 820, height: 1180 }, { width: 1366, height: 860 }]) {
    await page.setViewportSize(size)
    await open(page, `/w/${world.slug}/maps/${world.map('The Glass Barrow').id}`)
    await mapTool(page, 'Ruler')
    const top = (await lies(page)).top
    for (const name of ['Shapes', 'Ruler', 'Draw', 'Shapes']) {
      await (await mapTool(page, name)).click()
      expect(Math.abs((await lies(page)).top - top), `${name} taken at ${size.width}`).toBeLessThanOrEqual(2)
      await page.keyboard.press('Escape')
      expect(Math.abs((await lies(page)).top - top), `${name} put down at ${size.width}`).toBeLessThanOrEqual(2)
    }
  }
})

test('Escape closes a pin’s card, another tool closes it too, and Enter ends a region (MAPSBUILD-22)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/maps/${world.map('The Ashenreach').id}`)
  await lies(page)
  const card = page.locator('.map-panel')
  const pin = page.locator('.leaflet-marker-icon[aria-label*="Weeping Orchard"], .leaflet-marker-icon[title*="Weeping Orchard"]').first()
  await pin.click()
  await expect(card).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  await pin.click()
  await expect(card).toBeVisible()
  await (await mapTool(page, '⬠ Region')).click()
  await expect(card).toHaveCount(0)
  const box = (await picture(page).boundingBox())!
  const before = await page.locator('path.leaflet-interactive').count()
  for (const [x, y] of [[0.3, 0.75], [0.4, 0.75], [0.35, 0.85]]) await page.mouse.click(box.x + box.width * x, box.y + box.height * y)
  await expect(page.getByText('3 points')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByText('3 points')).toHaveCount(0)
  await expect.poll(() => page.locator('path.leaflet-interactive').count()).toBeGreaterThan(before)
  // (the region it made goes again)
  const known = new Set(world.dump.pins.map((p) => p.id))
  const made = (await readDatabase(page)).pins.filter((p) => !known.has(p.id))
  expect(made).toHaveLength(1)
  await putBack(page, 'pins', made.map((p): [string, null] => [p.id, null]))
})

test('a map covered from edge to edge says a word to players and nothing of what is under it; Cover works at once (MAPSPLAY-14, -26)', async ({ page, world }) => {
  test.setTimeout(120_000)
  const map = world.map('The Glass Barrow')
  const url = `/w/${world.slug}/maps/${map.id}`
  await open(page, url)
  const before = (await getRecord(page, 'maps', map.id))!
  const pins = (world.dump.pins as unknown as { id: string; mapId: string; label: string }[]).filter((p) => p.mapId === map.id && p.label)
  const secret = pins.find((p) => /Cold Captain/.test(p.label))!
  const pinWas = await patchRecord(page, 'pins', secret.id, { label: 'Quillfeather the hidden', visibility: 'players' })
  try {
    // (without Party's view, which this map has: what its characters see is uncovered again at once, and this is about a map all dark)
    await patchRecord(page, 'maps', map.id, { visibility: 'players', fog: { ...(before.fog as object), uncover: undefined } })
    await open(page, url)
    await (await mapTool(page, 'What players see')).click()
    const bar = page.locator('.fog-bar')
    await bar.getByRole('button', { name: 'Cover', exact: true }).click()
    await expect(bar.getByRole('button', { name: /Circle/ })).toHaveAttribute('aria-pressed', 'true')
    await bar.getByRole('button', { name: 'Cover all', exact: true }).click()
    await expect.poll(async () => ((await getRecord(page, 'maps', map.id)) as unknown as { fog: { shapes: unknown[] } }).fog.shapes.length).toBe(0)
    // (the players' picture is painted again a moment later)
    await expect.poll(async () => ((await getRecord(page, 'maps', map.id)) as unknown as { fog: { renderedFrom?: string } }).fog.renderedFrom, { timeout: 20_000 }).not.toBe((before.fog as { renderedFrom?: string })?.renderedFrom)
    await setView(page, world, 'player')
    await open(page, url)
    const word = page.getByText('Nothing to see here yet. The map opens up as you explore.')
    await expect(word).toBeVisible({ timeout: 15_000 })
    expect(await page.content()).not.toContain('Quillfeather')
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'pins', [[secret.id, pinWas]])
    await patchRecord(page, 'maps', map.id, { visibility: before.visibility, fog: { ...(before.fog as object), imageId: undefined, renderedFrom: undefined } })
    // (its GM's app paints the players' picture again as it was)
    await open(page, url)
  }
})

test('a file that is no picture is refused before a name is asked for (MAPSBUILD-27)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/maps`)
  await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
  await expect(page.getByText(/“notes\.pdf” wasn’t added/)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
