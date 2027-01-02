import { expect, open, test, type Page } from './fixtures'
import { putBack } from './lib/records'
import type { World } from './lib/world'
import { cleanDrawing } from '../src/mapDrawing'
import { canDrop, closeRing, dropBend, halfway, moveBend, openRing, shownBends } from '../src/bendSums'

/**
 * Drawing better maps (the owner's question 24), in the map builder.
 *
 * A secret room the players found keeps its wall, with the door in it, on the picture and for light and
 * tokens, and a room still secret leaves no trace on theirs (MAPSBUILD-21). Shape, beside the brush, fills an
 * outline drawn in one go or corner by corner, on a phone too, so an island has no lake in it (MAPSBUILD-32).
 * A road or river is bent after it is drawn by dragging a dot, by tapping one and using the arrows over the
 * map, and by the keyboard alone; and world maps have a bridge, a cave, a lake, an inn and a mine to place, every
 * version of each drawing without an error (MAPSBUILD-33).
 *
 * Each test makes its own map and deletes it afterwards (straight in the database).
 */

type Point = [number, number]
interface Thing {
  id: string
  kind: string
  asset?: string
  style?: string
  points?: Point[]
  at?: Point
}
interface Drawn {
  id: string
  name: string
  width: number
  height: number
  imageId: string
  playerImageId?: string
  drawing: {
    rooms?: { id: string; points: Point[]; gm?: boolean; found?: string }[]
    land?: { id: string; mode: string; size: number; points: Point[]; fill?: boolean }[]
    shapes: Thing[]
  }
}

function mapNamed(page: Page, name: string) {
  return page.evaluate(
    (name) =>
      new Promise<Drawn | undefined>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction('maps', 'readonly').objectStore('maps').getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve((all.result as Drawn[]).find((m) => m.name === name))
          }
        }
      }),
    name,
  )
}
async function removeMap(page: Page, name: string) {
  const m = await mapNamed(page, name)
  if (!m) return
  await putBack(page, 'maps', [[m.id, null]])
  await putBack(page, 'assets', [m.imageId, m.playerImageId].filter(Boolean).map((id) => [id as string, null]))
}
async function newMap(page: Page, world: World, name: string, kind: RegExp) {
  await open(page, `/w/${world.slug}/maps`)
  await page.getByRole('button', { name: /Draw a new map/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByRole('radio', { name: kind }).click()
  await dialog.getByRole('button', { name: 'Small', exact: true }).click()
  await dialog.getByRole('button', { name: 'Start drawing' }).click()
  await page.waitForURL(/\/draw$/)
  await expect(page.locator('svg.builder-canvas')).toBeVisible()
}
function onScreen(page: Page, [x, y]: Point) {
  return page.locator('svg.builder-canvas').evaluate((svg: SVGSVGElement, [x, y]) => {
    const pt = svg.createSVGPoint()
    pt.x = x
    pt.y = y
    const s = pt.matrixTransform(svg.getScreenCTM()!)
    return { x: s.x, y: s.y }
  }, [x, y] as Point)
}
async function clickMap(page: Page, p: Point) {
  const s = await onScreen(page, p)
  await page.mouse.click(s.x, s.y)
}
async function dragMap(page: Page, ...way: Point[]) {
  const [first, ...rest] = await Promise.all(way.map((p) => onScreen(page, p)))
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  for (const s of rest) await page.mouse.move(s.x, s.y, { steps: 8 })
  await page.mouse.up()
}
const tool = (page: Page, name: string) => page.locator('.builder-tools button', { hasText: name })
const panel = (page: Page) => page.locator('.builder-panel')
/** The map's record once everything drawn is saved. */
async function savedMap(page: Page, name: string) {
  await page.waitForTimeout(900)
  await expect(page.locator('.builder-bar')).toContainText('Saved', { timeout: 20_000 })
  return (await mapNamed(page, name))!
}
/** How light a saved picture is at each spot (0 black, 255 white), the darkest of a few pixels about it. */
function lightAt(page: Page, imageId: string, spots: Point[]) {
  return page.evaluate(
    ([imageId, spots]) =>
      new Promise<number[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const get = req.result.transaction('assets', 'readonly').objectStore('assets').get(imageId as string)
          get.onsuccess = async () => {
            req.result.close()
            const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
            const c = new OffscreenCanvas(bmp.width, bmp.height)
            const ctx = c.getContext('2d')!
            ctx.drawImage(bmp, 0, 0)
            resolve(
              (spots as Point[]).map(([x, y]) => {
                const d = ctx.getImageData(Math.round(x) - 2, Math.round(y) - 2, 5, 5).data
                let least = 255
                for (let i = 0; i < d.length; i += 4) least = Math.min(least, (d[i] + d[i + 1] + d[i + 2]) / 3)
                return least
              }),
            )
          }
        }
      }),
    [imageId, spots] as [string, Point[]],
  )
}
/** Every pixel of a saved picture, as one number to compare. */
function pictureSum(page: Page, imageId: string) {
  return page.evaluate(
    (imageId) =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const get = req.result.transaction('assets', 'readonly').objectStore('assets').get(imageId)
          get.onsuccess = async () => {
            req.result.close()
            const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
            const c = new OffscreenCanvas(bmp.width, bmp.height)
            const ctx = c.getContext('2d')!
            ctx.drawImage(bmp, 0, 0)
            const hash = await crypto.subtle.digest('SHA-256', ctx.getImageData(0, 0, bmp.width, bmp.height).data)
            resolve([...new Uint8Array(hash)].map((b) => b.toString(16)).join(''))
          }
        }
      }),
    imageId,
  )
}

test('a drawing from a file keeps only a real “found” and a real “fill”', ({ device }) => {
  test.skip(device !== 'laptop', 'no browser needed')
  const pts = [[0, 0], [10, 10]]
  const d = cleanDrawing({
    shapes: [],
    rooms: [
      { id: 'a', mode: 'dig', shape: 'rect', points: pts, found: 'door' },
      { id: 'b', mode: 'dig', shape: 'rect', points: pts, found: { html: '<img>' } },
    ],
    land: [
      { id: 'c', mode: 'land', size: 10, points: pts, fill: true },
      { id: 'd', mode: 'land', size: 10, points: pts, fill: 'yes' },
    ],
  })!
  expect(d.rooms!.map((r) => r.found)).toEqual(['door', undefined])
  expect(d.land!.map((l) => l.fill)).toEqual([true, undefined])
})

test('a secret room the players found keeps its wall, and one still secret leaves no trace on theirs', async ({ page, world, device, pageErrors }) => {
  test.skip(device !== 'laptop', 'drawing rooms is laptop work')
  const name = 'Test Cellar (found)'
  try {
    await newMap(page, world, name, /Battle map or dungeon/)
    await tool(page, 'Rooms').click()
    await dragMap(page, [280, 280], [630, 630])
    await panel(page).getByLabel(/a secret room/).check()
    // two secret rooms, one on each side of the hall
    await dragMap(page, [630, 350], [910, 560])
    await dragMap(page, [70, 350], [280, 560])
    await tool(page, 'Place').click()
    await panel(page).getByLabel('Find a piece').fill('secret door')
    await panel(page).locator('.stamp-grid button').first().click()
    await clickMap(page, [630, 455])

    // the players find the one on the right
    await tool(page, 'Select').click()
    await clickMap(page, [630, 455])
    await panel(page).getByRole('button', { name: /Players found it/ }).click()
    let m = await savedMap(page, name)
    const [, right, left] = m.drawing.rooms!
    const door = m.drawing.shapes.find((s) => s.asset === 'dg-door')!
    expect(right.gm).toBeUndefined()
    expect(right.found).toBe(door.id)
    expect(left).toMatchObject({ gm: true })
    expect(left.found).toBeUndefined()

    // their picture has the wall between, above and below the door, and floor on either side of it
    const [above, below, hall, room] = await lightAt(page, m.playerImageId!, [[630, 385], [630, 525], [560, 400], [700, 400]])
    expect(Math.max(above, below)).toBeLessThan(80)
    expect(Math.min(hall, room)).toBeGreaterThan(120)
    // the room still secret has left no trace: take it away altogether and the picture is the same, dot for dot
    const theirs = await pictureSum(page, m.playerImageId!)
    await clickMap(page, [175, 350])
    await expect(panel(page).getByLabel(/a secret room/)).toBeChecked()
    await panel(page).getByRole('button', { name: 'Delete' }).click()
    m = await savedMap(page, name)
    expect(m.drawing.rooms).toHaveLength(2)
    expect(await pictureSum(page, m.playerImageId ?? m.imageId)).toBe(theirs)

    // light and tokens stop at the wall too: it is in the file for virtual tabletops, with the door
    await page.getByRole('button', { name: 'Export' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: /dd2vtt/ }).or(dialog.getByRole('radio', { name: /dd2vtt/ })).click()
    const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download', exact: true }).click()])
    const { readFile } = await import('node:fs/promises')
    const vtt = JSON.parse(await readFile((await file.path())!, 'utf8')) as { line_of_sight: { x: number; y: number }[][]; portals: { position: { x: number; y: number } }[] }
    const onWall = vtt.line_of_sight.filter((l) => l.every((q) => Math.abs(q.x - 9) < 0.1))
    expect(onWall.length).toBeGreaterThanOrEqual(2)
    expect(vtt.portals.map((p) => [Math.round(p.position.x * 2) / 2, Math.round(p.position.y * 2) / 2])).toEqual([[9, 6.5]])
    await expect(dialog).toBeHidden()

    // “Its own wall” unticked, the room joins the hall; Undo puts the wall back
    await clickMap(page, [770, 350])
    await panel(page).getByLabel(/Its own wall/).uncheck()
    m = await savedMap(page, name)
    expect(m.drawing.rooms![1].found).toBeUndefined()
    expect((await lightAt(page, m.imageId, [[630, 385]]))[0]).toBeGreaterThan(80)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    m = await savedMap(page, name)
    expect(m.drawing.rooms![1].found).toBe(door.id)
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name)
  }
})

test('bending: which points get a dot, what goes along with one that is moved, and rings that stay closed', ({ device }) => {
  test.skip(device !== 'laptop', 'no browser needed')
  // drawn by hand: a point every 5
  const hand: Point[] = Array.from({ length: 21 }, (_, i) => [i * 5, 0])
  expect(shownBends(hand, false, 25)).toEqual([0, 5, 10, 15, 20])
  // the one in hand always has a dot, and so has the end
  expect(shownBends(hand, false, 25, 7)).toContain(7)
  expect(shownBends(hand, false, 30)).toEqual([0, 6, 12, 20])
  // moved: its neighbours with dots stay, the points between follow by how near they are
  const moved = moveBend(hand, false, [0, 10, 20], 10, [50, 40])
  expect(moved[0]).toEqual([0, 0])
  expect(moved[5]).toEqual([25, 20])
  expect(moved[10]).toEqual([50, 40])
  expect(moved[15]).toEqual([75, 20])
  expect(moved[20]).toEqual([100, 0])
  // taken out: with the points round it, so the line runs from one neighbour to the other
  expect(dropBend(hand, false, [0, 5, 10, 15, 20], 10)).toEqual(hand.filter((_, i) => i <= 5 || i >= 15))
  expect(canDrop([0, 20], false)).toBe(false)
  expect(halfway([[0, 0], [10, 0]], 0, 1)).toEqual({ at: [5, 0], after: 0 })

  // a town wall that closes is a ring: its first corner is its last too, and moves as one
  const wall: Point[] = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]
  const { pts, ring } = openRing(wall)
  expect([pts.length, ring]).toEqual([4, true])
  const pulled = closeRing(moveBend(pts, ring, shownBends(pts, ring, 20), 0, [-20, -20]), ring)
  expect(pulled).toEqual([[-20, -20], [100, 0], [100, 100], [0, 100], [-20, -20]])
  expect(halfway(pts, 3, 0)).toEqual({ at: [0, 50], after: 3 })
  expect(canDrop([0, 1, 2], true)).toBe(false)
})

const land = async (page: Page, name: string) => (await savedMap(page, name)).drawing.land ?? []
const line = async (page: Page, name: string) => (await savedMap(page, name)).drawing.shapes.find((s) => s.kind === 'line')!

test('Shape fills an outline, drawn in one go or corner by corner, so an island has no lake in it', async ({ page, world, device, pageErrors }) => {
  const name = `Test Isle (${device})`
  const phone = device !== 'laptop'
  const press = async (p: Point) => {
    const s = await onScreen(page, p)
    if (phone) await page.touchscreen.tap(s.x, s.y)
    else await page.mouse.click(s.x, s.y)
  }
  try {
    await newMap(page, world, name, /World or region/)
    if (phone) await page.locator('.sheet-handle').click()
    await panel(page).getByRole('button', { name: 'Shape', exact: true }).click()
    await expect(panel(page).getByText(/Brush size/)).toHaveCount(0)
    if (phone) await page.locator('.sheet-handle').click()
    const { width: W, height: H } = (await mapNamed(page, name))!
    const middle: Point = [W * 0.3, H * 0.5]

    // corner by corner: a strip over the map says how many, and fills it
    const strip = page.getByRole('group', { name: 'The shape you are drawing' })
    for (const p of [[0.55, 0.3], [0.85, 0.3], [0.85, 0.7], [0.2, 0.8]] as Point[]) await press([W * p[0], H * p[1]])
    await expect(strip).toContainText('4 corners')
    await strip.getByRole('button', { name: 'Take back a corner' }).click()
    await expect(strip).toContainText('3 corners')
    await strip.getByRole('button', { name: 'Fill it' }).click()
    await expect(strip).toHaveCount(0)
    let saved = await land(page, name)
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ mode: 'land', fill: true })
    expect(saved[0].points).toHaveLength(3)
    if (phone) return expect(pageErrors).toEqual([])

    // in one go: the whole of it is land, not a ring round a lake
    const ring = Array.from({ length: 25 }, (_, i) => [middle[0] + Math.cos((i / 24) * 2 * Math.PI) * W * 0.17, middle[1] + Math.sin((i / 24) * 2 * Math.PI) * H * 0.25] as Point)
    await panel(page).getByRole('combobox', { name: /^Look/ }).selectOption({ label: 'Coloured' })
    await dragMap(page, ...ring)
    saved = await land(page, name)
    expect(saved).toHaveLength(2)
    expect(saved[1].fill).toBe(true)
    const m = (await mapNamed(page, name))!
    const colours = await page.evaluate(
      ([id, spots]) =>
        new Promise<number[][]>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const get = req.result.transaction('assets', 'readonly').objectStore('assets').get(id as string)
            get.onsuccess = async () => {
              req.result.close()
              const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
              const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!
              ctx.drawImage(bmp, 0, 0)
              resolve((spots as Point[]).map(([x, y]) => [...ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]))
            }
          }
        }),
      [m.imageId, [middle, [W * 0.3, H * 0.08]]] as [string, Point[]],
    )
    // (green in the middle of the island, blue out at sea)
    expect(colours[0][1]).toBeGreaterThan(colours[0][2])
    expect(colours[1][2]).toBeGreaterThan(colours[1][0])

    // the first corner again closes a shape, Backspace takes a corner back, Esc drops it, and one Undo takes a filled shape away
    for (const p of [[0.6, 0.8], [0.7, 0.8], [0.7, 0.9], [0.6, 0.9]] as Point[]) await press([W * p[0], H * p[1]])
    await page.keyboard.press('Backspace')
    await expect(strip).toContainText('3 corners')
    await press([W * 0.6, H * 0.8])
    await expect.poll(async () => (await land(page, name)).length).toBe(3)
    await press([W * 0.1, H * 0.1])
    await expect(strip).toContainText('1 corner')
    await page.keyboard.press('Escape')
    await expect(strip).toHaveCount(0)
    await expect(tool(page, 'Land')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Control+z')
    await expect.poll(async () => (await land(page, name)).length).toBe(2)
    // picked by its edge, it says what it is
    await tool(page, 'Select').click()
    await press(ring[12])
    await expect(panel(page).locator('h2')).toHaveText('Land (a shape)')
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name)
  }
})

test('the strip for a shape and the word that this is the players’ copy never lie over each other (questions 12 and 24)', async ({ page, world, device }) => {
  const name = `Test Strips (${device})`
  const phone = device !== 'laptop'
  const sheet = async () => {
    if (phone) await page.locator('.sheet-handle').click()
  }
  try {
    await newMap(page, world, name, /World or region/)
    const { width: W, height: H } = (await mapNamed(page, name))!
    await tool(page, 'Line').click()
    await dragMap(page, [W * 0.2, H * 0.3], [W * 0.5, H * 0.55])
    await tool(page, 'Select').click()
    await clickMap(page, [W * 0.35, H * 0.425])
    await sheet()
    await panel(page).getByRole('checkbox', { name: /GM only/ }).check()
    await panel(page).getByRole('checkbox', { name: /See the players’ copy/ }).check()
    const copy = page.locator('.builder-copy')
    await expect(copy).toBeVisible()
    await panel(page).getByRole('button', { name: 'Close', exact: true }).click()
    await tool(page, 'Land').click()
    if (!(await panel(page).getByRole('button', { name: 'Shape', exact: true }).isVisible())) await sheet()
    await panel(page).getByRole('button', { name: 'Shape', exact: true }).click()
    await sheet()
    for (const p of [[0.6, 0.4], [0.8, 0.4], [0.8, 0.6]] as Point[]) await clickMap(page, [W * p[0], H * p[1]])
    const strip = page.getByRole('group', { name: 'The shape you are drawing' })
    await expect(strip).toContainText('3 corners')
    const [a, b] = [(await strip.boundingBox())!, (await copy.boundingBox())!]
    expect(b.y).toBeGreaterThan(a.y + a.height)
    // (on a phone clear of the folded sheet too: its button can be pressed)
    await copy.getByRole('button', { name: 'Back to mine' }).click()
    await expect(copy).toHaveCount(0)
  } finally {
    await removeMap(page, name)
  }
})

test('a road is bent after it is drawn: by dragging a dot, by the arrows over the map, and by the keyboard alone', async ({ page, world, device, pageErrors }) => {
  const name = `Test Road (${device})`
  const phone = device !== 'laptop'
  try {
    await newMap(page, world, name, /World or region/)
    const { width: W, height: H } = (await mapNamed(page, name))!
    const way: Point[] = [[W * 0.2, H * 0.3], [W * 0.5, H * 0.55], [W * 0.8, H * 0.3]]
    await tool(page, 'Line').click()
    await dragMap(page, ...way)
    const drawn = (await line(page, name)).points!
    expect(drawn).toHaveLength(3)

    await tool(page, 'Select').click()
    await clickMap(page, way[1])
    const dots = page.locator('.bend-dot:not(.add)')
    await expect(dots).toHaveCount(3)
    const bend = (n: number, of = 3) => page.getByRole('button', { name: `Bend ${n} of ${of}`, exact: true })

    if (!phone) {
      // a dot dragged bends the line there and nowhere else; one Undo puts it back
      await dragMap(page, drawn[1], [W * 0.5, H * 0.75])
      let pts = (await line(page, name)).points!
      expect(pts[0]).toEqual(drawn[0])
      expect(pts[2]).toEqual(drawn[2])
      expect(Math.abs(pts[1][1] - H * 0.75)).toBeLessThan(4)
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      expect((await line(page, name)).points).toEqual(drawn)
      // a small dot adds a bend
      await page.getByRole('button', { name: 'Add a bend after bend 1' }).click()
      pts = (await line(page, name)).points!
      expect(pts).toHaveLength(4)
      await expect(bend(2, 4)).toBeFocused()
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await expect(dots).toHaveCount(0)

      // the keyboard alone: the line from the list under Select, its bends with Tab, the arrow keys, Delete
      await panel(page).getByText(/Lines to bend/).click()
      await panel(page).getByRole('button', { name: 'River 1' }).focus()
      await page.keyboard.press('Enter')
      await expect(bend(1, 4)).toBeFocused()
      const before = (await line(page, name)).points![0]
      for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
      const after = (await line(page, name)).points![0]
      expect(after[1]).toBeGreaterThan(before[1] + 10)
      expect(after[0]).toBeCloseTo(before[0], 3)
      // (three quick presses are one step of Undo)
      await page.keyboard.press('Control+z')
      expect((await line(page, name)).points![0]).toEqual(before)
      await bend(2, 4).focus()
      await page.keyboard.press('Delete')
      await expect(dots).toHaveCount(3)
      expect((await line(page, name)).points).toHaveLength(3)
      // two bends are the least: Delete on one of them leaves the line
      await page.keyboard.press('Delete')
      await expect(dots).toHaveCount(2)
      await page.keyboard.press('Delete')
      expect((await line(page, name)).points).toHaveLength(2)
      // on a locked layer it can't be bent
      await page.keyboard.press('Escape')
      await panel(page).getByLabel('Lock Rivers').check()
      await expect(dots).toHaveCount(0)
    } else {
      // a finger: a dot is tapped, and the arrows in the strip over the map move it
      const at = await onScreen(page, drawn[1])
      await page.touchscreen.tap(at.x, at.y)
      const strip = page.getByRole('group', { name: 'The bend in hand' })
      await expect(strip).toContainText('Bend 2 of 3')
      for (const b of await strip.getByRole('button').all()) {
        const box = (await b.boundingBox())!
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
      }
      await strip.getByRole('button', { name: 'Move it down' }).click()
      await strip.getByRole('button', { name: 'Move it down' }).click()
      expect((await line(page, name)).points![1][1]).toBeGreaterThan(drawn[1][1] + 10)
      await strip.getByRole('button', { name: 'Take it out' }).click()
      expect((await line(page, name)).points).toHaveLength(2)
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      expect((await line(page, name)).points).toHaveLength(3)
    }
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name)
  }
})

test('a world map has a bridge, a cave, a lake, an inn and a mine to place, in eight versions each', async ({ page, world, device, pageErrors }) => {
  test.skip(device !== 'laptop', 'the pieces are the same on a phone')
  const name = 'Test Places'
  try {
    await newMap(page, world, name, /World or region/)
    const { width: W, height: H } = (await mapNamed(page, name))!
    await tool(page, 'Place').click()
    for (const [i, [search, label, asset]] of [['bridge', 'Bridge', 'bridge'], ['cavern', 'Cave', 'cave'], ['pond', 'Lake', 'lake'], ['tavern', 'Inn', 'inn'], ['quarry', 'Mine', 'mine']].entries()) {
      await panel(page).getByLabel('Find a piece').fill(search)
      await panel(page).locator('.stamp-grid button', { hasText: new RegExp(`^${label}$`) }).click()
      // (each version is drawn under Version, so all eight have been drawn by now)
      await expect(panel(page).locator('.version-grid canvas')).toHaveCount(8)
      await clickMap(page, [W * (0.2 + i * 0.15), H * 0.5])
      // a place put down on a world map is asked about, as a town is
      await page.getByRole('dialog', { name: 'What is here?' }).getByRole('button', { name: 'Leave it unlinked' }).click()
      await expect.poll(async () => (await savedMap(page, name)).drawing.shapes.at(-1)?.asset).toBe(asset)
    }
    // they are on the picture: its middle row is inked where each stands
    const m = (await mapNamed(page, name))!
    const dark = await lightAt(page, m.imageId, [0, 1, 2, 3, 4].flatMap((i) => Array.from({ length: 30 }, (_, n) => [W * (0.2 + i * 0.15) - 30 + n * 2, H * 0.5 - 4] as Point)))
    for (let i = 0; i < 5; i++) expect(Math.min(...dark.slice(i * 30, i * 30 + 30)), `piece ${i + 1}`).toBeLessThan(140)
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name)
  }
})
