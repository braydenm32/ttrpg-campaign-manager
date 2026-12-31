import { expect, here, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import { hiddenLayers, layersOf, NO_LAYER } from '../src/mapLayerList'
import { isRealm, lineLook, linePath, realmNameSpot, realmPath, smooth } from '../src/mapLineKinds'
import { readPin } from '../src/cloud/livePins'
import type { Pin } from '../src/db'

/**
 * Roads, realms and layers on a map (src/mapLines.tsx, src/mapLayers.tsx), on a laptop.
 *
 * Without a browser: a line is drawn as a flowing curve through its bends (a wall straight), a
 * map's layers come in the GM's order with the rest by name and "No layer" last, a layer of GM-only
 * things is marked, and the address says which layers are hidden (an old `only=` link still works).
 *
 * In the example world: the Ash Road is a line on the Ashenreach map that opens its page and says
 * how long it is; the Line tool draws a new line that starts GM only on a layer named for its kind,
 * its kind can be changed and its bends reshaped; a region can be drawn as a realm; the row above
 * the map hides and shows layers and the address remembers it; the GM's panel renames a layer, makes
 * one start hidden and removes one with Undo. In the player view a GM-only line and its layer never
 * show, and a revealed line linked to a GM-only page offers no way to that page and never names it.
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share
 * the world.
 */

test.skip(({ device }) => device !== 'laptop', 'drawing on a map is the same on a phone (the map screen itself is checked by screens.spec.ts)')

const pin = (over: Partial<Pin>): Pin => ({ id: 'p', worldId: 'w', mapId: 'm', label: 'A pin', kind: 'point', position: [1, 1], color: '#e0b354', visibility: 'players', note: '', ...over })

test('a line flows through its bends, a wall runs straight, and a realm is a region drawn as a border', () => {
  const bends: [number, number][] = [[0, 0], [10, 10], [20, 0], [30, 10]]
  const curve = smooth(bends)
  expect(curve.length).toBeGreaterThan(bends.length * 4)
  // it starts and ends where the line does, and passes through every bend
  expect(curve[0]).toEqual(bends[0])
  expect(curve.at(-1)).toEqual(bends.at(-1))
  for (const b of bends) expect(curve.some((p) => Math.hypot(p[0] - b[0], p[1] - b[1]) < 1e-9)).toBe(true)
  // two points are a straight line; a closed outline comes back round to its start
  expect(smooth([[0, 0], [5, 5]])).toEqual([[0, 0], [5, 5]])
  const ring = smooth(bends, true)
  expect(ring.length).toBe(bends.length * 8)
  expect(linePath({ points: bends, line: 'wall' })).toEqual(bends)
  expect(linePath({ points: bends, line: 'river' }).length).toBe(curve.length)
  // a realm's border: the flowing curve every old realm has, or straight between its corners when that is chosen (JOURNEYS-24)
  expect(realmPath({ points: bends })).toEqual(ring)
  expect(realmPath({ points: bends, straight: false })).toEqual(ring)
  expect(realmPath({ points: bends, straight: true })).toEqual(bends)
  const square: [number, number][] = [[0, 0], [0, 100], [100, 100], [100, 0]]
  expect(Math.max(...realmPath({ points: square }).map((q) => q[0]))).toBeGreaterThan(105)
  expect(Math.max(...realmPath({ points: square, straight: true }).map((q) => q[0]))).toBe(100)
  expect(realmNameSpot(square, 'The Reach', [], 1, true)).toEqual([50, 50])
  // …sent to a shown map as a yes and nothing else
  const sent = { id: 'r', label: 'The Reach', kind: 'region', line: 'border', points: square, color: '#e0b354' }
  expect(readPin({ ...sent, straight: true })?.straight).toBe(true)
  expect(readPin(sent)?.straight).toBeUndefined()
  expect(readPin({ ...sent, straight: 'a secret' })?.straight).toBeUndefined()
  // a kind the app doesn't know is drawn as a road, not as nothing
  expect(lineLook('motorway').kind).toBe('road')
  expect(isRealm(pin({ kind: 'region', line: 'border' }))).toBe(true)
  expect(isRealm(pin({ kind: 'region' }))).toBe(false)
  expect(isRealm(pin({ kind: 'line', line: 'border' }))).toBe(false)
})

test('layers: the GM’s order first, the rest by name, “No layer” last; the address says which are hidden', () => {
  const pins = [
    pin({ id: '1', category: 'Roads' }),
    pin({ id: '2', category: ' Roads ' }),
    pin({ id: '3', category: 'Cult hideouts', visibility: 'gm' }),
    pin({ id: '4', category: 'Danger' }),
    pin({ id: '5' }),
  ]
  const rows = layersOf(pins, [{ name: 'Realms' }, { name: 'Roads', off: true }])
  expect(rows.map((r) => `${r.name}:${r.count}`)).toEqual(['Realms:0', 'Roads:2', 'Cult hideouts:1', 'Danger:1', `${NO_LAYER}:1`])
  expect(rows.find((r) => r.name === 'Cult hideouts')?.secret).toBe(true)
  expect(rows.find((r) => r.name === 'Roads')?.secret).toBe(false)
  // a map whose pins are on no layer has no layers at all (so no row above it)
  expect(layersOf([pin({})])).toEqual([])
  // what a player is handed never includes a GM-only pin, so its layer isn't in their list
  expect(layersOf(pins.filter((p) => p.visibility === 'players')).map((r) => r.name)).not.toContain('Cult hideouts')

  const q = (s: string) => new URLSearchParams(s)
  expect([...hiddenLayers(q(''), rows)]).toEqual(['Roads'])
  expect([...hiddenLayers(q('hide='), rows)]).toEqual([])
  expect([...hiddenLayers(q('hide=Danger|Realms'), rows)].sort()).toEqual(['Danger', 'Realms'])
  // an old link from when the row showed only the kinds tapped
  expect([...hiddenLayers(q('only=Danger'), rows)].sort()).toEqual([NO_LAYER, 'Cult hideouts', 'Realms', 'Roads'].sort())
})

type PinRow = Row & Partial<Pin>

/** Every pin of a map, read straight from the database. */
function pinsOf(page: Page, mapId: string) {
  return page.evaluate(async (mapId) => {
    const req = indexedDB.open('ttrpg-campaign-manager')
    const idb: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const all: { mapId: string }[] = await new Promise((r) => {
      const g = idb.transaction('pins').objectStore('pins').getAll()
      g.onsuccess = () => r(g.result)
    })
    idb.close()
    return all.filter((p) => p.mapId === mapId)
  }, mapId) as Promise<PinRow[]>
}

/**
 * Adds a point to the line or region being drawn: clicks the map at a spot given as fractions of its
 * size, and if a pin was in the way (a pin takes the click), tries again a little lower.
 */
async function clickMap(page: Page, fx: number, fy: number) {
  const box = (await page.locator('.leaflet-map').boundingBox())!
  const count = page.locator('.map-mark-strip .muted', { hasText: /^\d+ points$/ })
  const had = Number.parseInt((await count.textContent()) ?? '0')
  for (let i = 0; i < 6; i++) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * (fy + i * 0.025))
    await page.waitForTimeout(200)
    if (Number.parseInt((await count.textContent()) ?? '0') > had) return
  }
  throw new Error(`No point was added near ${fx}, ${fy}`)
}

test('the example’s Ash Road is a line: it opens its page and says how long it is', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  const road = (world.dump.pins as unknown as PinRow[]).find((p) => p.mapId === map.id && p.kind === 'line')!
  expect(road, 'a line on the Ashenreach map').toBeTruthy()
  expect(road.label).toBe('The Ash Road')
  await open(page, `/w/${world.slug}/maps/${map.id}?pin=${road.id}`)
  const panel = page.locator('.map-panel')
  await expect(panel.getByRole('heading', { name: 'The Ash Road' })).toBeVisible()
  await expect(panel.locator('.pin-tags')).toContainText('Road')
  await expect(panel.locator('.pin-run')).toContainText(/miles, about .* on foot/)
  await expect(panel.getByRole('link', { name: 'Open page' })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Edit line' })).toBeVisible()
  // its layer has a chip in the row above the map
  await expect(page.getByRole('navigation', { name: 'Layers' }).getByRole('button', { name: /Roads/ })).toHaveAttribute('aria-pressed', 'true')
})

test('a linked piece shows its name with Names on unless the picture writes it, and is edited as a place (17e)', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  const hill = (world.dump.pins as unknown as PinRow[]).find((p) => p.mapId === map.id && p.pieceId && p.entityId === world.page('Lantern Hill').id)!
  expect(hill, 'Lantern Hill is a linked piece').toBeTruthy()
  await open(page, `/w/${world.slug}/maps/${map.id}?pin=${hill.id}`)
  const names = page.locator('.leaflet-tooltip.pin-name')
  // Lantern Hill has no name in the picture; Fort Mercy's is painted there, so it isn't written again
  await expect(names.filter({ hasText: 'Lantern Hill' })).toHaveCount(1)
  await expect(names.filter({ hasText: 'Fort Mercy' })).toHaveCount(0)
  await expect(page.locator('.map-panel').getByRole('button', { name: 'Edit this place' })).toBeVisible()
})

test('a printed map writes the names the map shows, for the copy picked, and Names or a key on a map with numbers (17a, 17g)', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  const w = `/w/${world.slug}`
  const base = { worldId: world.id, mapId: map.id, note: '', color: '#3a6fd8' }
  const square: [number, number][] = [[200, 1250], [200, 1450], [400, 1450], [400, 1250]]
  const made: PinRow[] = [
    { ...base, id: 'test-print-well', label: 'Test Old Well', kind: 'point', position: [600, 300], visibility: 'players' },
    { ...base, id: 'test-print-cave', label: 'Test Hidden Cave', kind: 'point', position: [620, 340], visibility: 'gm' },
    { ...base, id: 'test-print-march', label: 'Test March', kind: 'region', line: 'border', points: square, visibility: 'players' },
    { ...base, id: 'test-print-pact', label: 'Test Secret Pact', kind: 'region', line: 'border', points: square.map(([y, x]) => [y + 300, x] as [number, number]), visibility: 'gm' },
  ]
  await open(page, w)
  await putBack(page, 'pins', made.map((p) => [p.id as string, p]))
  const names = page.locator('.print-map-names')
  try {
    // your copy: every name the map shows, but not one the picture already writes (Fort Mercy)
    await open(page, `${w}/print/m/${map.id}`)
    await expect(page.getByRole('button', { name: 'Your copy' })).toHaveAttribute('aria-pressed', 'true')
    await expect(names).toContainText('Test Old Well')
    await expect(names).toContainText('Test Hidden Cave')
    await expect(names).toContainText('Lantern Hill')
    await expect(names).toContainText('TEST MARCH')
    await expect(names).toContainText('TEST SECRET PACT')
    await expect(names.locator('text', { hasText: /^Fort Mercy$/ })).toHaveCount(0)
    // the players' copy: only what players get
    await page.getByRole('button', { name: 'Players’ copy' }).click()
    await expect(names).toContainText('Test Old Well')
    await expect(names).toContainText('TEST MARCH')
    await expect(names).not.toContainText('Test Hidden Cave')
    await expect(names).not.toContainText('SECRET PACT')
    // with numbers on, the key is first and Names is the other choice; realms keep their names either way
    const was = (await getRecord(page, 'maps', map.id))!
    await putBack(page, 'maps', [[map.id, { ...was, numbers: true }]])
    try {
      await open(page, `${w}/print/m/${map.id}?copy=players`)
      await expect(page.getByRole('button', { name: 'Numbers with a key' })).toHaveAttribute('aria-pressed', 'true')
      await expect(names).toContainText('TEST MARCH')
      await expect(names).not.toContainText('Test Old Well')
      await page.getByRole('button', { name: 'Names', exact: true }).click()
      await expect(names).toContainText('Test Old Well')
      expect(page.url()).toContain('copy=players')
    } finally {
      await putBack(page, 'maps', [[map.id, was]])
    }
    // Export or print asks for the copy in the same words and order as Export's own box
    await open(page, `${w}/maps/${map.id}`)
    await page.locator('.map-tools').getByRole('button', { name: /Export or print/ }).click()
    const links = page.locator('.map-out-menu').getByRole('menuitem')
    await expect(links.nth(0)).toContainText('Players’ copy')
    await expect(links.nth(1)).toContainText('Your copy')
  } finally {
    await putBack(page, 'pins', made.map((p) => [p.id as string, null]))
  }
})

test('the Line tool draws a line that starts GM only on its kind’s layer; its kind changes and its bends reshape', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = new Set((await pinsOf(page, map.id)).map((p) => p.id))
  let made: PinRow | undefined
  try {
    await page.getByRole('button', { name: 'Line', exact: true }).click()
    const finish = page.getByRole('button', { name: 'Finish line' })
    await expect(finish).toBeDisabled()
    await clickMap(page, 0.4, 0.1)
    await clickMap(page, 0.5, 0.18)
    await clickMap(page, 0.6, 0.1)
    await expect(finish).toBeEnabled()
    await finish.click()
    // “What is this?” comes first (tests/map-extras.spec.ts); this line stays unlinked
    await page.getByRole('dialog', { name: 'What is this?' }).getByRole('button', { name: 'Leave it unlinked' }).click()
    const editor = page.locator('.pin-editor')
    await expect(editor.getByRole('heading', { name: 'Edit line' })).toBeVisible()
    await expect.poll(async () => (await pinsOf(page, map.id)).filter((p) => !before.has(p.id)).length).toBe(1)
    made = (await pinsOf(page, map.id)).find((p) => !before.has(p.id))!
    expect(made).toMatchObject({ kind: 'line', line: 'road', label: 'New road', visibility: 'gm', category: 'Roads' })
    expect(made.points).toHaveLength(3)
    expect(made.entityId).toBeUndefined()

    // Another kind: the name, colour and layer it started with follow, since nothing was changed by hand.
    await editor.getByRole('button', { name: 'River', exact: true }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', made!.id))?.line).toBe('river')
    expect(await getRecord(page, 'pins', made.id)).toMatchObject({ label: 'New river', category: 'Rivers', color: lineLook('river').colour })

    // Reshape: a dot on each bend and one between each two; a small dot adds a bend, and Put it back undoes it.
    await editor.getByRole('button', { name: 'Reshape' }).click()
    await expect(page.locator('.shape-bend:not(.add)')).toHaveCount(3)
    await expect(page.locator('.shape-bend.add')).toHaveCount(2)
    await page.locator('.shape-bend.add').first().click({ force: true })
    await expect.poll(async () => ((await getRecord(page, 'pins', made!.id))?.points as unknown[]).length).toBe(4)
    await expect(page.locator('.shape-bend:not(.add)')).toHaveCount(4)
    await editor.getByRole('button', { name: 'Put it back' }).click()
    await expect.poll(async () => ((await getRecord(page, 'pins', made!.id))?.points as unknown[]).length).toBe(3)
    await editor.getByRole('button', { name: 'Done reshaping' }).click()
    await expect(page.locator('.shape-bend')).toHaveCount(0)

    // Its review before revealing says the layer's name goes with it.
    await expect(editor.getByRole('combobox', { name: 'Layer', exact: true })).toHaveValue('Rivers')
    await editor.locator('.vis-control').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('The line and its name')
    await expect(dialog).toContainText('“Rivers”')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect((await getRecord(page, 'pins', made.id))?.visibility).toBe('gm')
  } finally {
    const now = await pinsOf(page, map.id)
    await putBack(page, 'pins', now.filter((p) => !before.has(p.id)).map((p) => [p.id, null]))
  }
})

test('a region can be drawn as a realm, with its name across it, and goes on the Realms layer', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = new Set((await pinsOf(page, map.id)).map((p) => p.id))
  try {
    await page.getByRole('button', { name: /Region/ }).click()
    await clickMap(page, 0.25, 0.75)
    await clickMap(page, 0.4, 0.7)
    await clickMap(page, 0.4, 0.9)
    await clickMap(page, 0.25, 0.9)
    await page.getByRole('button', { name: 'Finish region' }).click()
    await page.getByRole('dialog', { name: 'What is this?' }).getByRole('button', { name: 'Leave it unlinked' }).click()
    const editor = page.locator('.pin-editor')
    await expect(editor.getByRole('heading', { name: 'Edit region' })).toBeVisible()
    await editor.getByLabel('Draw it as a realm').click()
    await expect(editor.getByRole('heading', { name: 'Edit realm' })).toBeVisible()
    const made = (await pinsOf(page, map.id)).find((p) => !before.has(p.id))!
    expect(await getRecord(page, 'pins', made.id)).toMatchObject({ kind: 'region', line: 'border', label: 'New realm', category: 'Realms', visibility: 'gm' })
    await expect(page.locator('.leaflet-tooltip.realm-name')).toContainText('New realm')
    await expect(page.locator('path.realm-pin')).toHaveCount(1)
    // its border starts straight, from corner to corner, and can be the old flowing curve
    const corners = () => page.locator('path.realm-pin').evaluate((el) => (el.getAttribute('d')!.match(/[ML]/g) ?? []).length)
    const border = editor.getByRole('group', { name: 'Border' })
    await expect(border.getByRole('button', { name: 'Straight' })).toHaveAttribute('aria-pressed', 'true')
    expect(await corners()).toBeLessThanOrEqual(5)
    await border.getByRole('button', { name: 'Curved' }).click()
    await expect.poll(corners).toBeGreaterThan(20)
    expect((await getRecord(page, 'pins', made.id))?.straight).toBe(false)
    // the arrow keys move the bend in focus, and two quick presses both count
    await editor.getByRole('button', { name: 'Reshape' }).click()
    const at = async () => ((await getRecord(page, 'pins', made.id))!.points as [number, number][])[0]
    const was = await at()
    const bend = page.getByRole('button', { name: 'Bend 1', exact: true })
    await bend.focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(async () => (await at())[1]).toBeGreaterThan(was[1])
    const step = (await at())[1] - was[1]
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect.poll(async () => Math.round(((await at())[1] - was[1]) / step)).toBe(3)
    await editor.getByRole('button', { name: 'Done reshaping' }).click()
    // and back to a plain region: a realm again, it has the border it had
    await editor.getByLabel('Draw it as a realm').click()
    await expect(editor.getByRole('heading', { name: 'Edit region' })).toBeVisible()
    await editor.getByLabel('Draw it as a realm').click()
    await expect(border.getByRole('button', { name: 'Curved' })).toHaveAttribute('aria-pressed', 'true')
    await editor.getByLabel('Draw it as a realm').click()
    await expect(editor.getByRole('heading', { name: 'Edit region' })).toBeVisible()
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.line).toBeUndefined()
  } finally {
    const now = await pinsOf(page, map.id)
    await putBack(page, 'pins', now.filter((p) => !before.has(p.id)).map((p) => [p.id, null]))
  }
})

test('the GM’s Layers panel renames a layer, makes one start hidden, and removes one with Undo', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  const w = `/w/${world.slug}`
  await open(page, `${w}/maps/${map.id}`)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  const road = (await pinsOf(page, map.id)).find((p) => p.kind === 'line')!
  try {
    await page.getByRole('button', { name: 'Layers', exact: true }).click()
    const panel = page.locator('.map-layers')
    await expect(panel.getByRole('textbox', { name: 'Name of the layer “Roads”' })).toBeVisible()

    // a layer can be made before anything is on it
    await panel.getByRole('textbox', { name: 'New layer' }).fill('Trade routes')
    await panel.getByRole('button', { name: '+ Layer' }).click()
    await expect(panel.getByRole('textbox', { name: 'Name of the layer “Trade routes”' })).toBeVisible()
    const listed = async () => ((await getRecord(page, 'worlds', world.id))?.gmScreen as { mapLayers?: Record<string, { name: string; off?: boolean }[]> }).mapLayers?.[map.id]
    await expect.poll(async () => (await listed())?.map((l) => l.name)).toEqual(['Roads', 'Trade routes'])

    // renaming a layer renames it on everything that's on it
    const name = panel.getByRole('textbox', { name: 'Name of the layer “Roads”' })
    await name.fill('Roads and tracks')
    await name.blur()
    await expect.poll(async () => (await getRecord(page, 'pins', road.id))?.category).toBe('Roads and tracks')
    const bar = page.getByRole('navigation', { name: 'Layers' })
    await expect(bar.getByRole('button', { name: /Roads and tracks/ })).toBeVisible()

    // "Starts hidden": the map opens without it, until its chip is tapped
    await panel.locator('li', { has: page.getByRole('textbox', { name: 'Name of the layer “Roads and tracks”' }) }).getByLabel('Starts hidden').click()
    await expect.poll(async () => (await listed())?.find((l) => l.name === 'Roads and tracks')?.off).toBe(true)
    await open(page, `${w}/maps/${map.id}`)
    await expect(bar.getByRole('button', { name: /Roads and tracks/ })).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('path.line-pin')).toHaveCount(0)
    await bar.getByRole('button', { name: /Roads and tracks/ }).click()
    await expect(page.locator('path.line-pin')).toHaveCount(1)
    await expect.poll(() => here(page)).toContain('hide=')

    // removing a layer leaves its things on the map, and Undo puts the layer back on them
    await page.getByRole('button', { name: 'Layers', exact: true }).click()
    await panel.getByRole('button', { name: 'Remove the layer “Roads and tracks”' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', road.id))?.category).toBeUndefined()
    await expect(page.locator('.undo-toast')).toContainText('stays on the map')
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', road.id))?.category).toBe('Roads and tracks')
  } finally {
    await putBack(page, 'pins', [[road.id, road]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test.describe('as a player', () => {
  test('a GM-only line and its layer never show; a revealed line linked to a GM-only page gives no way to that page', async ({ page, world }) => {
    const map = world.map('The Ashenreach')
    const w = `/w/${world.slug}`
    const hiddenPage = world.dump.entities.find((e) => e.visibility === 'gm' && !e.template && !(e as { revealedTo?: string[] }).revealedTo?.length && e.name.length > 8)!
    const base = { worldId: world.id, mapId: map.id, kind: 'line', note: '', color: '#3a2f28' }
    const secret: PinRow = { ...base, id: 'test-line-secret', label: 'Smugglers’ run', line: 'trail', points: [[300, 200], [400, 300]], visibility: 'gm', category: 'Cult hideouts' }
    const shown: PinRow = { ...base, id: 'test-line-shown', label: 'The Old Causeway', line: 'road', points: [[500, 200], [560, 320], [620, 300]], visibility: 'players', category: 'Causeways', entityId: hiddenPage.id }
    await open(page, w)
    await putBack(page, 'pins', [
      [secret.id, secret],
      [shown.id, shown],
    ])
    try {
      // The GM sees both, the secret layer with its lock.
      await open(page, `${w}/maps/${map.id}`)
      const bar = page.getByRole('navigation', { name: 'Layers' })
      await expect(bar.getByRole('button', { name: /Cult hideouts/ })).toBeVisible()
      await expect(bar.getByRole('button', { name: /Causeways/ })).toBeVisible()
      await expect(page.locator('path.line-pin')).toHaveCount(3)

      // A player: the revealed line and the example's road, and nothing of the secret one, on screen or hidden in the page.
      await setView(page, world, 'player')
      await open(page, `${w}/maps/${map.id}?pin=${shown.id}`)
      await expect(page.locator('path.line-pin')).toHaveCount(2)
      await expect(bar.getByRole('button', { name: /Causeways/ })).toBeVisible()
      await expect(bar.getByRole('button', { name: /Cult hideouts/ })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Layers', exact: true })).toHaveCount(0)
      const panel = page.locator('.map-panel')
      await expect(panel.getByRole('heading', { name: 'The Old Causeway' })).toBeVisible()
      await expect(panel.getByRole('link', { name: 'Open page' })).toHaveCount(0)
      await expect(panel.getByRole('button', { name: /Edit/ })).toHaveCount(0)
      const all = await page.evaluate(() => document.documentElement.outerHTML)
      expect(all).not.toContain('Cult hideouts')
      expect(all).not.toContain('Smugglers')
      expect(all).not.toContain(hiddenPage.name)
      // The secret line can't be opened by its address either.
      await open(page, `${w}/maps/${map.id}?pin=${secret.id}`)
      await expect(page.locator('.map-panel')).toHaveCount(0)
      // Hiding a layer is the player's own choice, on their own screen.
      await bar.getByRole('button', { name: /Causeways/ }).click()
      await expect(page.locator('path.line-pin')).toHaveCount(1)
      // The printed player copy draws the lines players may see, and no other.
      await open(page, `${w}/print/m/${map.id}?copy=players`)
      await expect(page.locator('.print-map-lines g')).toHaveCount(2)
    } finally {
      await putBack(page, 'pins', [
        [secret.id, null],
        [shown.id, null],
      ])
    }
  })
})
