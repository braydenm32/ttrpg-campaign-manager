import { expect, mapTool, open, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'

/**
 * Moving a pin, a token or the party's marker without dragging it (src/mapMove.tsx, question 25, A11Y-3), on
 * a laptop and a phone: Move on its card, then a press where it goes; and with a keyboard the arrow keys, then
 * Enter. Nothing is written until it is put down, Escape leaves it where it was, Undo puts it back, and the
 * arrow keys still move the map when nothing is picked. (That a foe moved this way goes out of sight as a
 * drag's does: sight-answers.spec.ts. A player moving their own token, through the GM's app: token-moves.spec.ts.)
 */

type Point = [number, number]
const MAP = 'test-move-map'
const SHOTS = process.env.SHOTS_DIR ?? 'test-results'

/** A map of its own over the Cinderford picture, squares of 70, with a pin, a foe's token and the party's marker on it. */
async function ownMap(page: Page, world: World) {
  await open(page, `/w/${world.slug}/maps`)
  const like = world.map('Cinderford') as unknown as Row
  const row = (await getRecord(page, 'maps', like.id))!
  const now = Date.now()
  await putBack(page, 'maps', [[MAP, { ...row, id: MAP, name: 'Test move', slug: undefined, drawing: undefined, fog: undefined, light: undefined, hexes: undefined, numbers: undefined, visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true }, createdAt: now } as Row]])
  const w = row.width as number
  const h = row.height as number
  // (the middle of a square: they are counted from the picture's top left)
  const mid: Point = [h - (Math.floor(h / 140) * 70 + 35), Math.floor(w / 140) * 70 + 35]
  const pin = (id: string, position: Point, more: object = {}) => ({ id, worldId: world.id, mapId: MAP, kind: 'point', label: '', color: '#e5a53a', visibility: 'players', note: '', position, ...more }) as Row
  const rows = [
    pin('test-move-pin', mid, { label: 'The Test Well' }),
    pin('test-move-token', [mid[0] - 140, mid[1]], { label: 'Bandit', color: '#e57373', token: { side: 'foe' } }),
  ]
  await putBack(page, 'pins', rows.map((r) => [r.id, r]))
  await open(page, `/w/${world.slug}/maps/${MAP}`)
  await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
  await page.waitForTimeout(600)
  return { w, h, mid, remove: async () => {
    await putBack(page, 'pins', rows.map((r) => [r.id, null]))
    await putBack(page, 'maps', [[MAP, null]])
  } }
}
const at = async (page: Page, id: string) => (await getRecord(page, 'pins', id))!.position as Point

/** Where a spot on the map ([up from the bottom, across]) is on the screen. */
async function onScreen(page: Page, m: { w: number; h: number }, [y, x]: Point) {
  const box = (await page.locator('.leaflet-image-layer').first().boundingBox())!
  return { x: box.x + (x / m.w) * box.width, y: box.y + ((m.h - y) / m.h) * box.height }
}

test('with a keyboard: the arrow keys carry a pin and a token, Enter puts it down, Escape leaves it, Undo puts it back; with nothing picked they move the map', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'a phone has no arrow keys')
  test.setTimeout(120_000)
  const m = await ownMap(page, world)
  try {
    const bar = page.locator('.carry-bar')
    const pin = page.locator('[data-moves="test-move-pin"]')
    // A pin under the focus, not opened: the arrows take it up straight away, and nothing is written yet.
    await pin.focus()
    await page.keyboard.press('ArrowRight')
    await expect(bar).toContainText('Moving The Test Well')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowUp')
    expect(await at(page, 'test-move-pin')).toEqual(m.mid)
    await page.keyboard.press('Escape')
    await expect(bar).toHaveCount(0)
    expect(await at(page, 'test-move-pin')).toEqual(m.mid)
    // (the focus is back on the pin, so the arrows go on from there)
    await expect(pin).toBeFocused()
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
    await page.screenshot({ path: `${SHOTS}/move-pin-keys.png` })
    await page.keyboard.press('Enter')
    await expect(bar).toHaveCount(0)
    await expect.poll(async () => (await at(page, 'test-move-pin'))[1]).toBeGreaterThan(m.mid[1] + 1)
    expect((await at(page, 'test-move-pin'))[0]).toBeCloseTo(m.mid[0], 6)
    await page.locator('.undo-toast').filter({ hasText: '“The Test Well” moved.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => at(page, 'test-move-pin')).toEqual(m.mid)

    // Nothing picked and the focus on the map: the arrows move the map, as they always did.
    await page.keyboard.press('Escape')
    const map = page.locator('.leaflet-container').first()
    await map.focus()
    const before = (await page.locator('.leaflet-image-layer').first().boundingBox())!.x
    await page.keyboard.press('ArrowRight')
    await expect.poll(async () => (await page.locator('.leaflet-image-layer').first().boundingBox())!.x).toBeLessThan(before)
    await expect(bar).toHaveCount(0)

    // A token goes a square at a time, and says how far.
    await (await mapTool(page, 'Tokens')).click()
    const token = page.locator('[data-moves="test-move-token"]')
    await token.focus()
    for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowDown')
    await expect(bar).toContainText('Moving Bandit')
    await expect(bar.getByRole('status')).toContainText('15 ft')
    expect(await at(page, 'test-move-token')).toEqual([m.mid[0] - 140, m.mid[1]])
    await page.screenshot({ path: `${SHOTS}/move-token-keys.png` })
    await page.keyboard.press('Enter')
    await expect.poll(() => at(page, 'test-move-token')).toEqual([m.mid[0] - 210, m.mid[1] - 140])
    await page.locator('.undo-toast').filter({ hasText: '“Bandit” moved.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => at(page, 'test-move-token')).toEqual([m.mid[0] - 140, m.mid[1]])
  } finally {
    await m.remove()
  }
})

test('Move on a pin’s card, then a press where it goes; Cancel leaves it where it was', async ({ page, world, device }) => {
  test.setTimeout(120_000)
  const m = await ownMap(page, world)
  try {
    const bar = page.locator('.carry-bar')
    const press = async (p: Point) => {
      const s = await onScreen(page, m, p)
      if (device === 'phone') await page.touchscreen.tap(s.x, s.y)
      else await page.mouse.click(s.x, s.y)
    }
    await page.locator('[data-moves="test-move-pin"]').click()
    const move = page.getByRole('button', { name: 'Move', exact: true })
    await expect(move).toBeVisible()
    await page.screenshot({ path: `${SHOTS}/move-card-${device}.png` })
    await move.click()
    await expect(bar).toContainText(device === 'phone' ? 'Tap where it goes' : 'Click where it goes')
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${SHOTS}/move-bar-${device}.png` })
    // The bar's buttons are a fingertip tall, and it lies inside the screen.
    const box = (await bar.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(device === 'phone' ? 390 : 1366)
    if (device === 'phone') expect((await bar.getByRole('button', { name: 'Cancel' }).boundingBox())!.height).toBeGreaterThanOrEqual(43.5)
    await bar.getByRole('button', { name: 'Cancel' }).click()
    await expect(bar).toHaveCount(0)
    expect(await at(page, 'test-move-pin')).toEqual(m.mid)

    await move.click()
    const to: Point = [m.mid[0] + 150, m.mid[1] - 120]
    await press(to)
    await expect(bar).toHaveCount(0)
    await expect.poll(async () => Math.hypot((await at(page, 'test-move-pin'))[0] - to[0], (await at(page, 'test-move-pin'))[1] - to[1])).toBeLessThan(8)
    // No new pin was made by the press, and the same card is open.
    await expect(page.locator('.leaflet-marker-icon [class*="map-pin"]')).toHaveCount(1)
    await page.locator('.undo-toast').filter({ hasText: 'moved.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => at(page, 'test-move-pin')).toEqual(m.mid)
  } finally {
    await m.remove()
  }
})

test.describe('as a player', () => {
  test.use({ view: 'player' })
  test('the GM’s view as a player has no Move, and the arrow keys take nothing up', async ({ page, world, device }) => {
    const m = await ownMap(page, world)
    try {
      await page.locator('[data-moves="test-move-pin"]').click()
      await expect(page.getByRole('button', { name: 'Move', exact: true })).toHaveCount(0)
      if (device !== 'phone') {
        await page.locator('[data-moves="test-move-pin"]').focus()
        await page.keyboard.press('ArrowRight')
      }
      await expect(page.locator('.carry-bar')).toHaveCount(0)
      expect(await at(page, 'test-move-pin')).toEqual(m.mid)
    } finally {
      await m.remove()
    }
  })
})
