import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'

/**
 * The hexcrawl (item 40b), on a laptop:
 *  - Map settings › Hexes puts numbered hexes over a map, and “Start exploring” under it turns the Hexes tool on;
 *  - the Hexes tool picks a hex, sets its ground (kept in gmScreen, never on the map), adds its key
 *    note (a GM-only pin on the hex) and moves the party in: the marker goes there, the hex and the six
 *    around it are uncovered, it is marked explored, the clock moves on by the ground's time and the
 *    encounter table is rolled, and one Undo takes all of it back;
 *  - players see the lines and numbers and the explored hex, never the ground's colours;
 *  - on a map with no party marker but the characters' own tokens, the tokens move into the hex instead.
 * Each test puts back what it changed.
 */

test.use({ actionTimeout: 15_000 })
test.skip(({ device }) => device !== 'laptop', 'the same on a phone (the map screen itself is checked by screens.spec.ts)')

const MAP = 'Vael Ardith'
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` })
}

/** A spot on the map picture (fractions from its top left) that has nothing but the map under it. */
async function clearSpot(page: Page, from = 0.3) {
  // Once the map stands still: closing a pin's card slides the map back to where it was (about a third of a
  // second), and a spot picked on the way has a pin under it by the time it is clicked.
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let last = ''
        let since = performance.now()
        const look = () => {
          const r = document.querySelector('.leaflet-container .leaflet-image-layer')?.getBoundingClientRect()
          const now = r ? `${r.left} ${r.top} ${r.width}` : ''
          if (now !== last || !r) {
            last = now
            since = performance.now()
          }
          if (performance.now() - since > 300) done()
          else requestAnimationFrame(look)
        }
        look()
      }),
  )
  const at = await page.evaluate((from) => {
    const img = document.querySelector<HTMLElement>('.leaflet-container .leaflet-image-layer')!
    const r = img.getBoundingClientRect()
    const box = document.querySelector<HTMLElement>('.leaflet-container')!.getBoundingClientRect()
    for (let fy = 0.3; fy < 0.75; fy += 0.05)
      for (let fx = from; fx < 0.8; fx += 0.05) {
        const x = Math.min(box.right - 20, Math.max(box.left + 20, r.left + fx * r.width))
        const y = Math.min(box.bottom - 20, Math.max(box.top + 20, r.top + fy * r.height))
        const top = document.elementFromPoint(x, y)
        if (top && top.closest('.leaflet-container') && !top.closest('.leaflet-marker-pane, .leaflet-tooltip-pane, .leaflet-control, .leaflet-overlay-pane svg path')) return { x, y }
      }
    return null
  }, from)
  if (!at) throw new Error('No clear spot on the map')
  return at
}

const mapPins = (page: Page, mapId: string) =>
  page.evaluate(
    (mapId) =>
      new Promise<Row[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction('pins', 'readonly').objectStore('pins').getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve((all.result as Row[]).filter((p) => p.mapId === mapId))
          }
        }
      }),
    mapId,
  )

type Crawl = { terrain?: Record<string, string>; tableId?: string; chance?: number }
const crawlOf = async (page: Page, worldId: string, mapId: string) => ((await getRecord(page, 'worlds', worldId)) as { gmScreen?: { hexcrawl?: Record<string, Crawl> } }).gmScreen?.hexcrawl?.[mapId]
const clockSecs = async (page: Page, worldId: string) => ((await getRecord(page, 'worlds', worldId)) as { gmScreen?: { gameClock?: { secs: number } } }).gmScreen?.gameClock?.secs
type MapRow = Row & { hexes?: { explored?: string[] }; fog?: { on: boolean; shapes: unknown[] } }

test('hexes go on a map; the GM sets a hex’s ground and key note and moves the party in, with one Undo; players see the hexes but not the ground', async ({ page, world }) => {
  test.setTimeout(150_000)
  const map = world.map(MAP)
  const w = `/w/${world.slug}`
  await open(page, w)
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  const wasMap = (await getRecord(page, 'maps', map.id))!
  const pinsBefore = new Set((await mapPins(page, map.id)).map((p) => p.id))
  try {
    // Fog on, nothing uncovered yet, so the step's uncovering can be counted.
    await putBack(page, 'maps', [[map.id, { ...wasMap, fog: { on: true, shapes: [] } }]])
    await open(page, `${w}/maps/${map.id}`)
    await page.getByRole('button', { name: 'Map settings' }).click()
    await page.getByRole('checkbox', { name: /Hexes \(a hexcrawl\)/ }).click()
    await expect.poll(async () => typeof ((await getRecord(page, 'maps', map.id)) as MapRow).hexes).toBe('object')
    await expect(page.locator('.hex-lines .hex-number').first()).toBeAttached()
    expect(await page.locator('.hex-lines .hex-number').count()).toBeGreaterThan(100)

    // “Start exploring”, right under the tick (the owner's 18a), closes Map settings and turns the Hexes tool on: tap a hex.
    await page.locator('.map-panel').getByRole('button', { name: 'Start exploring' }).click()
    await expect(page.locator('.map-panel')).toHaveCount(0)
    await expect(page.locator('.hex-bar')).toContainText('Tap a hex.')
    const spot = await clearSpot(page)
    await page.mouse.click(spot.x, spot.y)
    const name = page.locator('.hex-bar .hex-name')
    await expect(name).toHaveText(/^Hex \d{4}$/)
    const first = (await name.textContent())!.slice(4)
    await expect(page.locator('.hex-bar')).toContainText('Under the fog')
    await expect(page.locator('.hex-lines .hex-picked')).toHaveCount(1)

    // Its ground is the GM's own: on the world's GM screen, never on the map.
    await page.locator('.hex-bar').getByRole('combobox', { name: 'The ground in this hex' }).selectOption('forest')
    await expect.poll(async () => (await crawlOf(page, world.id, map.id))?.terrain?.[first]).toBe('forest')
    expect(JSON.stringify(((await getRecord(page, 'maps', map.id)) as MapRow).hexes)).not.toContain('forest')

    // Its key note: a GM-only pin on the hex, on the layer "Hex key".
    await page.locator('.hex-bar').getByRole('button', { name: 'Add a key note' }).click()
    await expect.poll(async () => (await mapPins(page, map.id)).find((p) => p.label === first && p.category === 'Hex key')?.visibility).toBe('gm')

    // The encounter table, rolled every time (1 in 1).
    await page.locator('.hex-bar').getByRole('button', { name: 'Hexcrawl settings' }).click()
    await page.locator('.hex-bar').getByRole('combobox', { name: 'Encounter table' }).selectOption({ label: 'Ashenreach Encounters' })
    await expect.poll(async () => (await crawlOf(page, world.id, map.id))?.tableId).toBeTruthy()
    const chance = page.locator('.hex-bar').getByRole('spinbutton', { name: 'Encounter chance, 1 in' })
    await chance.fill('1')
    await chance.blur()
    await expect.poll(async () => (await crawlOf(page, world.id, map.id))?.chance).toBe(1)

    // The party starts here: no time passes, the hex and the six around it are uncovered, it's explored.
    await page.locator('.hex-bar').getByRole('button', { name: 'Move the party here' }).click()
    await expect(page.locator('.undo-toast').filter({ hasText: `The party is in hex ${first} (forest).` }).first()).toBeVisible()
    await expect.poll(async () => (await mapPins(page, map.id)).filter((p) => p.party).length).toBe(1)
    await expect.poll(async () => ((await getRecord(page, 'maps', map.id)) as MapRow).fog?.shapes.length).toBe(7)
    expect(((await getRecord(page, 'maps', map.id)) as MapRow).hexes?.explored).toEqual([first])
    await expect(page.locator('.hex-bar')).toContainText('Uncovered')
    await expect(page.locator('.hex-bar').getByRole('button', { name: 'The party is here' })).toBeDisabled()
    const secsBefore = await clockSecs(page, world.id)
    const todayBefore = JSON.stringify(((await getRecord(page, 'worlds', world.id)) as { calendar?: { today?: unknown } }).calendar?.today)

    // A few hexes on: the clock moves on, an encounter is rolled; Undo takes it all back.
    // (the key note's editor is closed first, so the map has its room back)
    await page.locator('.map-panel').getByRole('button', { name: 'Close' }).first().click()
    await expect(page.locator('.map-panel')).toHaveCount(0)
    const far = await clearSpot(page, 0.6)
    await page.mouse.click(far.x, far.y)
    await expect(name).not.toHaveText(`Hex ${first}`)
    const second = (await name.textContent())!.slice(4)
    const partyWas = JSON.stringify((await mapPins(page, map.id)).find((p) => p.party)?.position)
    const shapesWas = ((await getRecord(page, 'maps', map.id)) as MapRow).fog!.shapes.length
    await page.locator('.hex-bar').getByRole('button', { name: 'Move the party here' }).click()
    const note = page.locator('.undo-toast').filter({ hasText: `The party is in hex ${second}.` }).first()
    await expect(note).toBeVisible()
    await expect(note).toContainText(/hours? passed over \d+ hexes\. (Midnight passed: it’s now [^.]+\. )?Encounter: /)
    await expect(page.locator('.hex-bar .hex-met')).toContainText('Encounter:')
    await shot(page, 'hexcrawl-1-party-moved')
    await expect.poll(async () => await clockSecs(page, world.id)).not.toBe(secsBefore)
    expect(((await getRecord(page, 'maps', map.id)) as MapRow).hexes?.explored).toEqual([first, second])
    expect(((await getRecord(page, 'maps', map.id)) as MapRow).fog!.shapes.length).toBeGreaterThan(shapesWas)
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => JSON.stringify((await mapPins(page, map.id)).find((p) => p.party)?.position)).toBe(partyWas)
    await expect.poll(async () => ((await getRecord(page, 'maps', map.id)) as MapRow).fog?.shapes.length).toBe(shapesWas)
    expect(((await getRecord(page, 'maps', map.id)) as MapRow).hexes?.explored).toEqual([first])
    await expect.poll(async () => await clockSecs(page, world.id)).toBe(secsBefore ?? 8 * 3600)
    // (the date too, when the step went past midnight)
    await expect.poll(async () => JSON.stringify(((await getRecord(page, 'worlds', world.id)) as { calendar?: { today?: unknown } }).calendar?.today)).toBe(todayBefore)

    // The ground's colours are the GM's, on asking.
    await page.locator('.hex-bar').getByRole('checkbox', { name: /Show the ground’s colours/ }).click()
    await expect(page.locator('.hex-lines .hex-tint')).toHaveCount(1)
    await shot(page, 'hexcrawl-2-ground-colours')

    // A player: the hexes and the explored hex, no colours, no Hexes tool.
    // (players get a fogged map once its fogged picture is made, a moment after the fog changes)
    await expect.poll(async () => !!((await getRecord(page, 'maps', map.id)) as MapRow & { fog?: { imageId?: string } }).fog?.imageId, { timeout: 20_000 }).toBe(true)
    await setView(page, world, 'player')
    await open(page, `${w}/maps/${map.id}`)
    await expect(page.locator('.hex-lines .hex-number').first()).toBeAttached()
    await expect(page.locator('.hex-lines .hex-explored')).toHaveCount(1)
    await expect(page.locator('.hex-lines .hex-tint')).toHaveCount(0)
    await shot(page, 'hexcrawl-3-players')
    await expect(page.locator('.map-tools').getByRole('button', { name: 'Hexes' })).toHaveCount(0)
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'pins', (await mapPins(page, map.id)).filter((p) => !pinsBefore.has(p.id)).map((p) => [p.id, null]))
    await putBack(page, 'maps', [[map.id, wasMap]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('with no party marker but the characters’ own tokens, “Move the party here” moves every token into the hex, with one Undo', async ({ page, world }) => {
  test.setTimeout(90_000)
  const map = world.map(MAP)
  const w = `/w/${world.slug}`
  await open(page, w)
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  const wasMap = (await getRecord(page, 'maps', map.id))! as MapRow & { width: number; height: number }
  const pinsBefore = new Set((await mapPins(page, map.id)).map((p) => p.id))
  const pcs = world.dump.entities.filter((e) => e.type === 'pc' && e.template !== true).slice(0, 2)
  // Two characters on their own tokens, near the left edge (the hex picked below is further right).
  const spots: [number, number][] = [
    [wasMap.height * 0.5, wasMap.width * 0.12],
    [wasMap.height * 0.42, wasMap.width * 0.14],
  ]
  const tokenAt = async () => (await mapPins(page, map.id)).filter((p) => String(p.id).startsWith('test-hex-token-')).map((p) => JSON.stringify(p.position))
  try {
    expect(pcs).toHaveLength(2)
    expect((await mapPins(page, map.id)).some((p) => p.party)).toBe(false)
    await putBack(page, 'maps', [[map.id, { ...wasMap, hexes: { size: 40, x: 40, y: 35, lines: true, numbers: true } }]])
    await putBack(
      page,
      'pins',
      pcs.map((pc, i) => [`test-hex-token-${i}`, { id: `test-hex-token-${i}`, worldId: world.id, mapId: map.id, label: pc.name, kind: 'point', position: spots[i], color: '#4fc3f7', visibility: 'players', note: '', entityId: pc.id, token: { side: 'pc' } }]),
    )
    await open(page, `${w}/maps/${map.id}`)
    await page.locator('.map-tools').getByRole('button', { name: 'Hexes' }).click()
    const spot = await clearSpot(page, 0.55)
    await page.mouse.click(spot.x, spot.y)
    const name = page.locator('.hex-bar .hex-name')
    await expect(name).toHaveText(/^Hex \d{4}$/)
    const hex = (await name.textContent())!.slice(4)
    await page.locator('.hex-bar').getByRole('button', { name: 'Move the party here' }).click()
    const note = page.locator('.undo-toast').filter({ hasText: `The party is in hex ${hex}` }).first()
    await expect(note).toBeVisible()
    // Both tokens stand in that hex (on its middle, fanned out on screen only), and no marker is made.
    await expect.poll(async () => new Set(await tokenAt()).size).toBe(1)
    expect(await tokenAt()).not.toContain(JSON.stringify(spots[0]))
    expect((await mapPins(page, map.id)).some((p) => p.party)).toBe(false)
    expect(((await getRecord(page, 'maps', map.id)) as MapRow).hexes?.explored).toContain(hex)
    await expect(page.locator('.hex-bar').getByRole('button', { name: 'The party is here' })).toBeDisabled()
    // One Undo puts them back where each stood.
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(tokenAt).toEqual(spots.map((s) => JSON.stringify(s)))
    expect(((await getRecord(page, 'maps', map.id)) as MapRow).hexes?.explored ?? []).not.toContain(hex)
  } finally {
    await putBack(page, 'pins', (await mapPins(page, map.id)).filter((p) => !pinsBefore.has(p.id)).map((p) => [p.id, null]))
    await putBack(page, 'maps', [[map.id, wasMap]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})
