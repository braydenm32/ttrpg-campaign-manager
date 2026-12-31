import { expect, test } from './fixtures'
import { colours, fileOn, forget, givenOf, HOME, key, layerRow, listIn, MAP, MAP_URL, notes, openLayers, paintedSince, paler, playersGet, roof, ROOF, seed, sharedCloud, show, sync, twoDevices, device, UNDER, WORLD } from './lib/twoGms'
import { getRecord } from './lib/records'

/**
 * Pictures laid over a map on two GM devices (or a GM's and a co-GM's) that didn't hear each other: the list of
 * layers is merged, a picture can't be, so the picture players get is painted again from the merged list, on any
 * screen, before it is sent (src/pictureSettle.ts). Players must never get back a layer that is GM only now, nor
 * the room under a roof that is shown.
 */

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'laptop', 'no screen of its own')
  test.setTimeout(240_000)
})

const grid = { size: 50, feet: 5, x: 0, y: 0, lines: false }
const everywhere = { id: 'all', mode: 'reveal', points: [[0, 60], [0, 600], [450, 600], [450, 60]] }
const hero = { id: 'pin-hero', worldId: WORLD, kind: 'point', mapId: MAP, position: [225, 300], label: 'Wren', visibility: 'players', createdAt: 1, token: { shape: 'pawn', side: 'pc' } }
const ways: [string, Parameters<typeof seed>[2]][] = [
  ['with no fog', {}],
  ['under fog', { map: { fog: { on: true, shapes: [everywhere] } } }],
  ['in Party’s view', { map: { grid, fog: { on: true, shapes: [], uncover: 'party', sees: 30 } }, pins: [hero] }],
]
for (const [way, extra] of ways)
  test(`a layer made GM only on one device stays out of what players get when the other, away meanwhile, comes back with its own picture, ${way}`, async ({ browser }) => {
    const { shared, a, b } = await twoDevices(browser, [roof(), key()], extra)
    const start = (await playersGet(a.page, shared))!
    expect(start.key, 'the key is on it to begin with').toBeGreaterThan(2)
    expect(start.roof).toBeGreaterThan(8)
    if (way !== 'with no fog') expect(start.dark, 'the fog is on it').toBeGreaterThan(2)
    b.line.up = false
    await show(a, 'Key', false)
    await sync([a], 2)
    expect((await playersGet(a.page, shared))!.key).toBe(0)
    await paler(b, 'Roof')
    await a.page.goto(HOME)
    await b.page.goto(HOME)
    // B comes back, showing no map, with a picture that still has the key on it.
    const from = shared.sent.length
    b.line.up = true
    await sync([b, a], 2)
    expect(listIn(shared)).toEqual(['Roof shown 0.95', 'Key GM only'])
    const now = (await playersGet(a.page, shared))!
    expect(now.key).toBe(0)
    expect(now.roof).toBeGreaterThan(8)
    expect(now.room).toBe(0)
    // Not one picture with the key on it was ever sent, not even for a moment.
    const sent = paintedSince(shared, from)
    expect(sent.length).toBeGreaterThan(0)
    for (const f of sent) expect((await colours(a.page, f))!.key).toBe(0)
    // …and it is settled: neither device paints or sends again.
    const calm = shared.sent.length
    await sync([a, b], 2)
    expect(shared.sent.length).toBe(calm)
    expect([...(await notes(a)), ...(await notes(b))]).toEqual([])
    await a.context.close()
    await b.context.close()
  })

test('a picture waiting its turn to be sent isn’t, when the GM hides a layer on it meanwhile: the one painted since goes', async ({ browser }) => {
  const shared = sharedCloud()
  const a = await device(browser, shared)
  await seed(a.page, [roof(), key()], { map: { fog: { on: true, shapes: [everywhere] } } })
  await openLayers(a.page)
  await a.page.waitForTimeout(2500)
  await sync([a], 2)
  // Two pictures go up for players, the fogged one and the one under it: the first is kept on its way…
  let started = () => {}
  let letGo = () => {}
  const onItsWay = new Promise<void>((r) => (started = r))
  const release = new Promise<void>((r) => (letGo = r))
  shared.hold = () => (started(), release)
  await paler(a, 'Roof')
  await onItsWay
  await show(a, 'Key', false)
  await a.page.waitForTimeout(1500)
  const from = shared.sent.length
  letGo()
  await sync([a], 2)
  const after = paintedSince(shared, from + 1)
  expect(after.length).toBeGreaterThan(0)
  for (const f of after) expect((await colours(a.page, f))!.key).toBe(0)
  expect((await playersGet(a.page, shared))!.key).toBe(0)
  await a.context.close()
})

test('a roof shown on one device stays over its room when the other, away meanwhile, comes back with a picture without it', async ({ browser }) => {
  const { shared, a, b } = await twoDevices(browser, [roof(false), key()])
  b.line.up = false
  await show(a, 'Roof', true)
  await sync([a], 2)
  expect((await playersGet(a.page, shared))!.room).toBe(0)
  await paler(b, 'Key')
  await a.page.goto(HOME)
  await b.page.goto(HOME)
  const from = shared.sent.length
  b.line.up = true
  await sync([b, a], 2)
  expect(listIn(shared)).toEqual(['Roof shown', 'Key shown 0.95'])
  const now = (await playersGet(a.page, shared))!
  expect([now.room, now.roof > 8, now.key > 2]).toEqual([0, true, true])
  for (const f of paintedSince(shared, from)) expect((await colours(a.page, f))!.room, 'the room was never sent').toBe(0)
  await a.context.close()
  await b.context.close()
})

test('two devices that come back at the same moment, and write over each other, agree: the layer made GM only stays so, and nothing goes back and forth', async ({ browser }) => {
  const { shared, a, b } = await twoDevices(browser, [roof(), key()])
  await openLayers(a.page)
  await openLayers(b.page)
  a.line.up = b.line.up = false
  await show(a, 'Key', false)
  await paler(b, 'Roof')
  a.line.up = b.line.up = true
  const from = shared.sent.length
  for (let i = 0; i < 4; i++) await Promise.all([sync([a]), sync([b])])
  await sync([a, b])
  // (Whichever sent last wrote over the other: how pale the roof is can be lost, who sees the key can't.)
  expect(listIn(shared)).toEqual([expect.stringMatching(/^Roof shown/), 'Key GM only'])
  const now = (await playersGet(a.page, shared))!
  expect([now.key, now.room, now.roof > 8]).toEqual([0, 0, true])
  const sends = paintedSince(shared, from).length
  expect(sends).toBeLessThanOrEqual(4)
  const calm = shared.sent.length
  for (let i = 0; i < 3; i++) await Promise.all([sync([a]), sync([b])])
  expect(shared.sent.length, 'nothing goes back and forth').toBe(calm)
  // Both devices have the same picture, and it is the one in the cloud.
  const id = givenOf((await getRecord(a.page, 'maps', MAP)) as never)!
  const [onA, onB] = [await fileOn(a.page, id), await fileOn(b.page, id)]
  expect(onA!.b64 === onB!.b64 && onA!.b64 === shared.files.get(id)!.b64).toBe(true)
  await a.context.close()
  await b.context.close()
})

test('a device without a shown layer’s file sends players a plain dark picture, never one it can’t vouch for, says so, and the device that has the file puts it right', async ({ browser }) => {
  const shared = sharedCloud()
  shared.refuse.add(ROOF)
  const a = await device(browser, shared)
  const b = await device(browser, shared)
  await seed(a.page, [roof(), key()])
  await a.page.goto(MAP_URL)
  await a.page.waitForTimeout(3000)
  await sync([a], 2)
  await a.page.goto(HOME)
  // B has the same world, but the cloud never got the roof's picture, so it never reached B.
  await seed(b.page, [roof(), key()], { map: { playerImageId: givenOf((await getRecord(a.page, 'maps', MAP)) as never) } })
  await forget(b.page, ROOF)
  await b.page.goto(HOME)
  await sync([b], 2)
  expect((await playersGet(a.page, shared))!.key).toBeGreaterThan(2)
  expect(await notes(b), 'nothing is wrong yet').toEqual([])
  a.line.up = false
  const from = shared.sent.length
  await show(b, 'Key', false)
  await sync([b], 2)
  expect(await playersGet(b.page, shared)).toEqual({ map: 0, room: 0, roof: 0, key: 0, dark: 100 })
  for (const f of paintedSince(shared, from)) expect((await colours(b.page, f))!.dark).toBe(100)
  const said = (await notes(b)).join('\n')
  expect(said).toContain('Players get a plain dark picture instead of the map “The Mill” for now.')
  expect(said).toContain('“Roof”')
  // A, on another screen, has the roof: it paints the map again, without the key, and B's note goes by itself.
  a.line.up = true
  await sync([a, b], 2)
  const now = (await playersGet(a.page, shared))!
  expect([now.key, now.room, now.roof > 8]).toEqual([0, 0, true])
  await expect(b.page.locator('.save-warning')).toHaveCount(0)
  await a.context.close()
  await b.context.close()
})

test('a layer made GM only on one device and renamed on the other is GM only on both, and the note says so in plain words', async ({ browser }) => {
  const { shared, a, b } = await twoDevices(browser, [roof(), key()])
  b.line.up = false
  await show(a, 'Key', false)
  await sync([a], 2)
  await openLayers(b.page)
  const box = b.page.getByLabel('Name of the picture “Key”')
  await box.fill('Cellar key')
  await box.blur()
  await b.page.waitForTimeout(800)
  await b.page.goto(HOME)
  b.line.up = true
  await sync([b, a], 2)
  expect(listIn(shared)).toEqual(['Roof shown', 'Cellar key GM only'])
  expect((await playersGet(a.page, shared))!.key).toBe(0)
  const said = await notes(b)
  expect(said.join('\n')).toContain('“The Lantern Road”: the picture layer “Cellar key” on the map “The Mill” was changed on two devices at the same time. It is GM only again, so players don’t see it.')
  expect(said).toHaveLength(1)
  await a.context.close()
  await b.context.close()
})

test('a piece made GM only in the builder, on a device without a shown layer’s file, is off players’ picture at once: they get plain dark, not the old one, and the note says what to do', async ({ browser }) => {
  const a = await device(browser, sharedCloud())
  const drawing = { background: 'stone', grid: 'none', gridSize: 50, shapes: [{ id: 'sec', kind: 'asset', asset: 'bm-table', at: [300, 60], size: 90, seed: 3, variant: 0, turn: 0 }], style: 'classic', look: 'colour', biome: 'temperate', scene: 'battle', seed: 7, frame: false, underlay: { imageId: UNDER } }
  await seed(a.page, [roof()], { map: { drawing }, synced: false })
  await a.page.evaluate((id) => localStorage.setItem(`mapBuilder.pictureBehind.${id}`, '1'), MAP)
  // The players' picture is painted as the world opens, with the roof on it.
  await a.page.goto(HOME)
  const theirs = async () => colours(a.page, await fileOn(a.page, givenOf((await getRecord(a.page, 'maps', MAP)) as never)!))
  await expect.poll(async () => (await theirs())?.roof).toBeGreaterThan(8)
  await forget(a.page, ROOF)
  await a.page.goto(`${MAP_URL}/draw`)
  await a.page.locator('[data-id="sec"]').click({ force: true })
  await a.page.getByLabel(/GM only/).first().click()
  await expect(a.page.locator('.save-warning')).toContainText('Players get a plain dark picture instead of the map “The Mill” for now.')
  await expect(a.page.locator('.save-warning')).toContainText('under Layers')
  await expect.poll(theirs).toEqual({ map: 0, room: 0, roof: 0, key: 0, dark: 100 })
  // What the note says to do works: the layer off, players have the map again, without the piece.
  await show(a, 'Roof', false)
  await expect(a.page.locator('.save-warning')).toHaveCount(0)
  await expect.poll(async () => (await theirs())?.map).toBeGreaterThan(80)
  await a.context.close()
})

test('a map up in the handouts keeps its place when its last shown layer is taken off, and again with Undo; the picture with the layer on it is gone', async ({ browser }) => {
  const a = await device(browser, sharedCloud())
  await seed(a.page, [roof(false), key()], { synced: false })
  await openLayers(a.page)
  await expect.poll(async () => ((await getRecord(a.page, 'maps', MAP)) as { playerImageId?: string }).playerImageId).toBeTruthy()
  const painted = ((await getRecord(a.page, 'maps', MAP)) as { playerImageId: string }).playerImageId
  const [w] = [(await getRecord(a.page, 'worlds', WORLD)) as { handouts?: unknown[] }]
  expect(w.handouts ?? []).toEqual([])
  await a.page.goto(HOME)
  await seed(a.page, [roof(false), key()], { synced: false, map: { playerImageId: painted }, world: { handouts: [{ id: 'h1', kind: 'image', title: 'The Mill', assetId: painted, at: 1 }], sceneArt: { assetId: painted, at: 1 } } })
  await a.page.goto(MAP_URL)
  await show(a, 'Key', false)
  const handout = async () => ((await getRecord(a.page, 'worlds', WORLD)) as { handouts: { assetId: string }[] }).handouts[0].assetId
  const given = async () => givenOf((await getRecord(a.page, 'maps', MAP)) as never)
  await expect.poll(async () => (await handout()) === (await given())).toBe(true)
  expect(await fileOn(a.page, painted), 'a layer that is GM only again is in no picture kept').toBeUndefined()
  expect((await colours(a.page, await fileOn(a.page, await handout())))!.key).toBe(0)
  await a.page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await colours(a.page, await fileOn(a.page, await handout())))?.key).toBeGreaterThan(2)
  expect(await handout()).toBe(await given())
  await expect(layerRow(a.page, 'Key').locator('.vis-control')).not.toHaveClass(/gm/)
  await a.context.close()
})
