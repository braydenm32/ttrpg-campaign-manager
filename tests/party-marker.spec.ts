import { expect, open, setView, test, type Page, mapTool } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'

/**
 * The party marker and pins shown to one player (items 19 and 20), on a laptop:
 *  - the GM presses Party and clicks the map: one marker goes down (Players see it), a second click
 *    moves it rather than adding another, and its own panel can make it GM only or take it off;
 *  - a player sees it as "You are here", on the map and on the players' screen (the TV);
 *  - a GM-only pin shown to one player never reaches the player view for everyone, and a pin the
 *    server marked as one player's own (secretForYou, on that player's device) never goes on the
 *    players' screen, which the whole table sees.
 * The server's side of it is supabase/tests/pin_reveals.sql. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone (the map screen itself is checked by screens.spec.ts)')

const MAP = 'Vael Ardith'

/** A spot on the map picture (fractions from its top left) that has nothing but the map under it. */
async function clearSpot(page: Page) {
  const at = await page.evaluate(() => {
    const img = document.querySelector<HTMLElement>('.leaflet-container .leaflet-image-layer')!
    const r = img.getBoundingClientRect()
    const box = document.querySelector<HTMLElement>('.leaflet-container')!.getBoundingClientRect()
    for (let fy = 0.3; fy < 0.75; fy += 0.05)
      for (let fx = 0.3; fx < 0.75; fx += 0.05) {
        const x = Math.min(box.right - 20, Math.max(box.left + 20, r.left + fx * r.width))
        const y = Math.min(box.bottom - 20, Math.max(box.top + 20, r.top + fy * r.height))
        const top = document.elementFromPoint(x, y)
        if (top && top.closest('.leaflet-container') && !top.closest('.leaflet-marker-pane, .leaflet-tooltip-pane, .leaflet-control, .leaflet-overlay-pane svg path')) return { x, y }
      }
    return null
  })
  if (!at) throw new Error('No clear spot on the map')
  return at
}

const partyPins = (page: Page, mapId: string) =>
  page.evaluate(
    (mapId) =>
      new Promise<Row[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction('pins', 'readonly').objectStore('pins').getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve((all.result as Row[]).filter((p) => p.mapId === mapId && p.party))
          }
        }
      }),
    mapId,
  )

test('the GM puts the party on the map and moves it; players see “You are here”, on the map and on the players’ screen', async ({ page, world }) => {
  test.setTimeout(120_000)
  const map = world.map(MAP)
  const w = `/w/${world.slug}`
  await open(page, w)
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  try {
    await open(page, `${w}/maps/${map.id}`)
    await page.locator('.map-tools').getByRole('button', { name: 'Party' }).click()
    await expect(page.locator('.map-mark-strip')).toContainText('Click the map where the party is.')
    let spot = await clearSpot(page)
    await page.mouse.click(spot.x, spot.y)
    await expect.poll(async () => (await partyPins(page, map.id)).length).toBe(1)
    const [placed] = await partyPins(page, map.id)
    expect(placed).toMatchObject({ party: true, visibility: 'players', kind: 'point', label: 'The party' })
    await expect(page.locator('.leaflet-marker-icon .party-marker')).toHaveCount(1)
    await expect(page.locator('.where-we-are')).toContainText('The party')

    // A second click moves the same marker: still one.
    await page.locator('.map-tools').getByRole('button', { name: 'Party' }).click()
    await expect(page.locator('.map-mark-strip')).toContainText('Click where the party is now.')
    spot = { x: spot.x + 60, y: spot.y + 40 }
    await page.mouse.click(spot.x, spot.y)
    await expect.poll(async () => JSON.stringify((await partyPins(page, map.id))[0]?.position)).not.toBe(JSON.stringify(placed.position))
    expect(await partyPins(page, map.id)).toHaveLength(1)
    await expect(page.locator('.leaflet-marker-icon .party-marker')).toHaveCount(1)

    // Its own panel.
    await page.locator('.where-we-are').click()
    const panel = page.locator('.map-panel .party-panel')
    await expect(panel).toContainText('Where the party is on this map')
    await expect(panel.getByRole('checkbox', { name: 'Players see it' })).toBeChecked()
    // The note says what the tick did, not the opposite (CAMPAIGN-1's sixth place).
    await panel.getByRole('checkbox', { name: 'Players see it' }).click()
    await expect(page.locator('.undo-toast, .toast').last()).toContainText('GM only')
    await panel.getByRole('checkbox', { name: 'Players see it' }).click()
    await expect(page.locator('.undo-toast, .toast').last()).not.toContainText('GM only')
    await expect(panel.getByRole('checkbox', { name: 'Players see it' })).toBeChecked()

    // A player: "You are here", on the map and on the players' screen.
    await setView(page, world, 'player')
    await open(page, `${w}/maps/${map.id}`)
    await expect(page.locator('.leaflet-marker-icon[title="You are here"] .party-marker')).toHaveCount(1)
    await expect(page.locator('.where-we-are')).toContainText('You are here')
    await setView(page, world, 'gm')
    await open(page, `${w}/maps/${map.id}`)
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toContainText('On players’ screens')
    const tv = await page.context().newPage()
    try {
      await open(tv, `/screen/${world.slug}`)
      await expect(tv.locator('.live-map .party-marker')).toHaveCount(1)
    } finally {
      await tv.close()
    }

    // GM only, then off the map (Undo-able from Recently deleted).
    await open(page, `${w}/maps/${map.id}`)
    await page.locator('.where-we-are').click()
    await panel.getByRole('checkbox', { name: 'Players see it' }).click()
    await expect.poll(async () => (await partyPins(page, map.id))[0]?.visibility).toBe('gm')
    await setView(page, world, 'player')
    await open(page, `${w}/maps/${map.id}`)
    await expect(page.locator('.leaflet-container')).toBeVisible()
    await expect(page.locator('.party-marker')).toHaveCount(0)
    await setView(page, world, 'gm')
    await open(page, `${w}/maps/${map.id}`)
    await page.locator('.where-we-are').click()
    await panel.getByRole('button', { name: 'Take it off the map' }).click()
    await expect.poll(async () => (await partyPins(page, map.id)).length).toBe(0)
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'pins', (await partyPins(page, map.id)).map((p) => [p.id, null]))
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('a pin shown to one player stays out of the view for every player, and a player’s own pin stays off the players’ screen', async ({ page, world }) => {
  test.setTimeout(120_000)
  const map = world.map(MAP)
  const w = `/w/${world.slug}`
  const base = { worldId: world.id, mapId: map.id, kind: 'point', note: '', color: '#e0b354', position: [400, 500] }
  const whisper: Row = { ...base, id: 'test-one-whisper', label: 'Test whisper clue', visibility: 'gm', revealedTo: ['someone-else'] }
  // As the server sends a pin shown to this player alone (only ever on their own device).
  const own: Row = { ...base, id: 'test-one-own', label: 'Test own clue', visibility: 'players', secretForYou: true, position: [420, 520] }
  const open1: Row = { ...base, id: 'test-one-open', label: 'Test open clue', visibility: 'players', position: [440, 540] }
  await open(page, w)
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  await putBack(page, 'pins', [
    [whisper.id, whisper],
    [own.id, own],
    [open1.id, open1],
  ])
  try {
    // The GM sees it, with who it was shown to kept in its editor.
    await open(page, `${w}/maps/${map.id}?pin=${whisper.id}`)
    await expect(page.locator('.map-panel')).toContainText('Test whisper clue')
    await expect(page.locator('.map-panel .badge.reveal')).toContainText('Shown to 1 player')
    // Every player: not there.
    await setView(page, world, 'player')
    await open(page, `${w}/maps/${map.id}`)
    await expect(page.locator('.leaflet-marker-icon[title*="Test open clue"]')).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain('Test whisper clue')
    // A pin the server marked as one player's own says so on its panel.
    await open(page, `${w}/maps/${map.id}?pin=${own.id}`)
    await expect(page.locator('.map-panel .badge.for-you')).toContainText('Only you see this')
    // The players' screen: the open pin, never the whispered one or the player's own.
    await setView(page, world, 'gm')
    await open(page, `${w}/maps/${map.id}`)
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toContainText('On players’ screens')
    const tv = await page.context().newPage()
    try {
      await open(tv, `/screen/${world.slug}`)
      await expect(tv.locator('.live-map')).toContainText('Test open clue')
      const all = await tv.locator('.players-screen').innerHTML()
      expect(all).not.toContain('Test whisper clue')
      expect(all).not.toContain('Test own clue')
    } finally {
      await tv.close()
    }
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'pins', [
      [whisper.id, null],
      [own.id, null],
      [open1.id, null],
    ])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})
