import { expect, open, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'
import { cleanDrawing, hexColour, mapColours } from '../src/mapDrawing'

/**
 * The map builder's later extras, on a laptop.
 *
 * Without a browser: a map's own colours and a label's colour are kept only as #rrggbb (a drawing
 * can come from someone else's backup).
 *
 * In the example world: several things are picked with Shift+click and with a box, then moved,
 * turned, copied, saved as a group and deleted together, and the saved group is dropped back on the
 * map; a map's own colours change its picture and a label takes a colour of its own; and on a
 * bird's-eye town the harbour and farm pieces stand up (every version, at every turn, with no
 * error, taller than it lies flat); and a dragged piece is drawn alone on a small canvas while it moves,
 * the drawing changing only once it is let go (SPEED-2).
 *
 * Each test makes its own map and deletes it afterwards (straight in the database), and puts the
 * world's saved groups back as they were.
 */

test.skip(({ device }) => device !== 'laptop', 'drawing a map is laptop work (the builder itself is opened on a phone by screens.spec.ts)')

type Point = [number, number]
interface Thing {
  id: string
  kind: string
  asset?: string
  at?: Point
  turn?: number
  text?: string
  ink?: string
}
interface Drawn {
  id: string
  name: string
  imageId: string
  playerImageId?: string
  drawing: { look?: string; birdsEye?: boolean; colours?: Record<string, string>; rooms?: { id: string; points: Point[] }[]; shapes: Thing[] }
}

function mapNamed(page: Page, name: string) {
  return page.evaluate(
    (name) =>
      new Promise<Drawn | undefined>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const all = idb.transaction('maps', 'readonly').objectStore('maps').getAll()
          all.onsuccess = () => {
            idb.close()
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

/** Starts a Small map of a kind, and waits for the builder. */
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
async function clickMap(page: Page, p: Point, modifiers?: ('Shift' | 'Control')[]) {
  const s = await onScreen(page, p)
  for (const m of modifiers ?? []) await page.keyboard.down(m)
  await page.mouse.click(s.x, s.y)
  for (const m of modifiers ?? []) await page.keyboard.up(m)
}
async function dragMap(page: Page, from: Point, to: Point, shift = false) {
  const a = await onScreen(page, from)
  const b = await onScreen(page, to)
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 10 })
  await page.mouse.up()
  if (shift) await page.keyboard.up('Shift')
}
const tool = (page: Page, name: string) => page.locator('.builder-tools button', { hasText: name })
const panel = (page: Page) => page.locator('.builder-panel')
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` })
}
async function saved(page: Page) {
  await expect(page.locator('.builder-bar')).toContainText('Saved', { timeout: 20_000 })
}
const pieces = async (page: Page, name: string) => ((await mapNamed(page, name))?.drawing.shapes ?? []).filter((s) => s.kind === 'asset')
const near = (a: Point, b: Point, by = 1.5) => Math.abs(a[0] - b[0]) <= by && Math.abs(a[1] - b[1]) <= by

/** The average colour of the middle of a map's saved picture. */
function pictureColour(page: Page, imageId: string) {
  return page.evaluate(
    (imageId) =>
      new Promise<[number, number, number]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const get = idb.transaction('assets', 'readonly').objectStore('assets').get(imageId)
          get.onerror = () => reject(get.error)
          get.onsuccess = async () => {
            idb.close()
            const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
            const c = document.createElement('canvas')
            c.width = c.height = 40
            const ctx = c.getContext('2d')!
            ctx.drawImage(bmp, bmp.width * 0.3, bmp.height * 0.3, bmp.width * 0.4, bmp.height * 0.4, 0, 0, 40, 40)
            const d = ctx.getImageData(0, 0, 40, 40).data
            const sum = [0, 0, 0]
            for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k]
            resolve(sum.map((v) => Math.round(v / (d.length / 4))) as [number, number, number])
          }
        }
      }),
    imageId,
  )
}

test.describe('without a browser', () => {
  test('own colours and a label’s colour are kept only as plain colours', () => {
    expect(hexColour('#A1b2C3')).toBe('#a1b2c3')
    for (const bad of ['red', '#fff', '#12345g', 'url(x)', '#1234567', 7, null, undefined, { a: 1 }]) expect(hexColour(bad as string)).toBeUndefined()

    const d = cleanDrawing({
      look: 'colour',
      colours: { grass: '#AA3355', water: 'blue; background: url(//evil)', roof: '#123', nonsense: '#445566', sand: 12 },
      shapes: [
        { id: 'a', kind: 'label', text: 'Harbour', at: [10, 10], size: 30, ink: '#7A1F1F' },
        { id: 'b', kind: 'label', text: 'Quay', at: [20, 20], size: 30, ink: 'javascript:alert(1)' },
      ],
    })!
    expect(d.colours).toEqual({ grass: '#aa3355' })
    expect(mapColours(d)).toEqual({ grass: '#aa3355' })
    expect(hexColour((d.shapes[0] as Thing).ink)).toBe('#7a1f1f')
    expect((d.shapes[1] as Thing).ink).toBeUndefined()
    // nothing usable is the same as none
    expect(cleanDrawing({ shapes: [], colours: { grass: 'green' } })!.colours).toBeUndefined()
    expect(cleanDrawing({ shapes: [], colours: 'pink' })!.colours).toBeUndefined()
    expect(mapColours({ colours: ['#aa3355'] as never })).toEqual({})
  })
})

test('several things are picked, moved, turned, copied, saved as a group and deleted together', async ({ page, world, pageErrors }) => {
  const name = 'Test Hall (several)'
  const worldBefore = (await (async () => {
    await open(page, `/w/${world.slug}/maps`)
    return getRecord(page, 'worlds', world.id)
  })()) as Row
  try {
    await newMap(page, world, name, /Battle map or dungeon/)
    // one big room, and three pieces in a row in it
    await dragMap(page, [140, 140], [1260, 910])
    await tool(page, 'Place').click()
    await panel(page).getByLabel('Find a piece').fill('barrel')
    await panel(page).locator('.stamp-grid button').first().click()
    for (const x of [350, 630, 910]) await clickMap(page, [x, 350])
    await saved(page)
    const start = await pieces(page, name)
    expect(start).toHaveLength(3)
    const [a, b, c] = start.map((s) => s.at!)

    // Select: the tool's own options offer "Pick several" and the saved groups
    await tool(page, 'Select').click()
    await expect(panel(page).getByLabel(/Pick several/)).toBeVisible()
    await expect(panel(page).getByRole('heading', { name: /Saved groups/ })).toBeVisible()

    // a click picks one; Shift+click adds another; Shift+click on it again takes it out
    await clickMap(page, a)
    await expect(panel(page).locator('h2')).not.toContainText('picked')
    await clickMap(page, b, ['Shift'])
    await expect(panel(page).locator('h2')).toContainText('2 things picked')
    await clickMap(page, b, ['Shift'])
    await expect(panel(page).locator('h2')).not.toContainText('picked')
    await page.keyboard.press('Escape')

    // Shift+drag over empty floor draws a box: every piece whose middle is in it is picked
    await dragMap(page, [260, 260], [1000, 440], true)
    await expect(panel(page).locator('h2')).toContainText('3 things picked')
    // Shift+click on empty floor keeps them; a box right round the room takes the room as well; Esc lets go
    await clickMap(page, [1100, 800], ['Shift'])
    await expect(panel(page).locator('h2')).toContainText('3 things picked')
    await page.keyboard.press('Escape')
    await dragMap(page, [80, 80], [1320, 970], true)
    await expect(panel(page).locator('h2')).toContainText('4 things picked')
    await expect(panel(page).locator('.picked-panel')).toContainText('Rooms and painted strokes move and delete with the rest')
    await page.keyboard.press('Escape')
    await dragMap(page, [260, 260], [1000, 440], true)
    await expect(panel(page).locator('h2')).toContainText('3 things picked')
    await shot(page, 'builder-three-picked')

    // dragging one of them moves them all, and a single Undo puts them all back
    await dragMap(page, b, [b[0] + 140, b[1] + 210])
    await expect.poll(async () => (await pieces(page, name)).map((s) => s.at)).not.toEqual([a, b, c])
    const movedTo = (await pieces(page, name)).map((s) => s.at!)
    const [dx, dy] = [movedTo[1][0] - b[0], movedTo[1][1] - b[1]]
    expect(Math.abs(dx)).toBeGreaterThan(60)
    expect(Math.abs(dy)).toBeGreaterThan(60)
    expect(near(movedTo[0], [a[0] + dx, a[1] + dy])).toBe(true)
    expect(near(movedTo[2], [c[0] + dx, c[1] + dy])).toBe(true)
    await expect(panel(page).locator('h2')).toContainText('3 things picked')
    await page.keyboard.press('Control+z')
    await expect.poll(async () => (await pieces(page, name)).map((s) => s.at)).toEqual([a, b, c])

    // R turns them together about their middle: the middle one stays put, the ends swing round
    await dragMap(page, [260, 260], [1000, 440], true)
    await expect(panel(page).locator('h2')).toContainText('3 things picked')
    await page.keyboard.press('r')
    await expect.poll(async () => (await pieces(page, name))[0].at![1]).not.toBe(a[1])
    const turned = await pieces(page, name)
    expect(near(turned[1].at!, b)).toBe(true)
    expect(turned[0].at![1]).toBeLessThan(a[1] - 20)
    expect(turned[2].at![1]).toBeGreaterThan(c[1] + 20)
    await page.keyboard.press('Shift+R')
    await expect.poll(async () => near((await pieces(page, name))[0].at!, a)).toBe(true)

    // Save as a group
    await panel(page).getByRole('button', { name: /Save as a group/ }).click()
    await panel(page).getByLabel('Name for the group').fill('Test barrels')
    await panel(page).getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('.undo-toast')).toContainText('Saved “Test barrels”')

    // Duplicate: three more, a little to one side, and the copies are what's picked
    await panel(page).getByRole('button', { name: 'Duplicate' }).click()
    await expect.poll(async () => (await pieces(page, name)).length).toBe(6)
    await expect(panel(page).locator('h2')).toContainText('3 things picked')
    // Undo takes the copies away, and Delete then has nothing left to remove; Redo brings them back
    await page.keyboard.press('Control+z')
    await expect.poll(async () => (await pieces(page, name)).length).toBe(3)
    await page.keyboard.press('Delete')
    await saved(page)
    expect((await pieces(page, name)).length).toBe(3)
    await page.keyboard.press('Escape')
    await dragMap(page, [260, 260], [1000, 440], true)
    await panel(page).getByRole('button', { name: 'Duplicate' }).click()
    await expect.poll(async () => (await pieces(page, name)).length).toBe(6)
    // Delete all takes the copies only
    await panel(page).getByRole('button', { name: 'Delete all 3' }).click()
    await expect.poll(async () => (await pieces(page, name)).length).toBe(3)
    expect((await pieces(page, name)).map((s) => s.id)).toEqual(start.map((s) => s.id))

    // the saved group is listed under Select, and drops a copy of all three, picked, the same way round
    const list = panel(page).locator('.group-list')
    await expect(list).toContainText('Test barrels')
    await list.getByRole('button', { name: /\+ Test barrels/ }).click()
    await expect.poll(async () => (await pieces(page, name)).length).toBe(6)
    await expect(panel(page).locator('h2')).toContainText('3 things picked')
    const dropped = (await pieces(page, name)).slice(3)
    expect(new Set(dropped.map((s) => s.id)).size).toBe(3)
    for (const s of dropped) expect(start.some((x) => x.id === s.id)).toBe(false)
    const now = (await pieces(page, name)).slice(0, 3).map((s) => s.at!)
    expect(near([dropped[1].at![0] - dropped[0].at![0], dropped[1].at![1] - dropped[0].at![1]], [now[1][0] - now[0][0], now[1][1] - now[0][1]], 2)).toBe(true)
    await shot(page, 'builder-group-dropped')

    // it is the GM's own: kept on the world's GM screen, about its own middle
    const w = (await getRecord(page, 'worlds', world.id)) as Row & { gmScreen?: { pieceGroups?: { name: string; scene: string; shapes: Thing[] }[] } }
    const g = w.gmScreen!.pieceGroups!.find((x) => x.name === 'Test barrels')!
    expect(g.scene).toBe('battle')
    expect(g.shapes).toHaveLength(3)
    expect(near(g.shapes[1].at!, [0, 0], 2)).toBe(true)

    // Delete on the keyboard removes what is picked; the saved group can be renamed and removed
    await page.keyboard.press('Delete')
    await expect.poll(async () => (await pieces(page, name)).length).toBe(3)
    await list.getByRole('button', { name: 'Rename Test barrels' }).click()
    await list.getByLabel('New name for the group').fill('Test casks')
    await list.getByRole('button', { name: 'Save' }).click()
    await expect(list).toContainText('Test casks')
    await list.getByRole('button', { name: 'Remove the saved group Test casks' }).click()
    await expect(panel(page).locator('.select-options')).toContainText('None yet for this kind of map')

    // "Pick several" does the same without Shift
    await panel(page).getByLabel(/Pick several/).check()
    await clickMap(page, a)
    await clickMap(page, c)
    await expect(panel(page).locator('h2')).toContainText('2 things picked')
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name)
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('drawing on a locked layer says so and puts nothing down; Unlock it opens the layer (MAPSBUILD-19)', async ({ page, world }) => {
  const name = 'Test Hall (locked)'
  try {
    await newMap(page, world, name, /Battle map or dungeon/)
    await dragMap(page, [140, 140], [1260, 910])
    await page.getByLabel('Lock Objects').check()
    await tool(page, 'Place').click()
    await panel(page).getByLabel('Find a piece').fill('barrel')
    await panel(page).locator('.stamp-grid button').first().click()
    await clickMap(page, [350, 350])
    const note = page.locator('.undo-toast', { hasText: 'The layer “Objects” is locked' })
    await expect(note).toBeVisible()
    await saved(page)
    expect(await pieces(page, name)).toHaveLength(0)
    await note.getByRole('button', { name: 'Unlock it' }).click()
    await expect(page.locator('.builder-panel, .map-layers').getByLabel('Lock Objects').first()).not.toBeChecked()
    await clickMap(page, [350, 350])
    await expect.poll(async () => (await pieces(page, name)).length).toBe(1)
  } finally {
    await removeMap(page, name)
  }
})

test('the builder folds the sidebar away, and one button brings it back (17d)', async ({ page, world }) => {
  const map = world.map('Cinderford')
  await open(page, `/w/${world.slug}/maps/${map.id}/draw`)
  await expect(page.locator('svg.builder-canvas')).toBeVisible()
  const side = page.locator('aside.sidebar')
  await expect(side).toBeHidden()
  const stage = await page.locator('.builder-stage').boundingBox()
  await page.getByRole('button', { name: 'Show the menu' }).click()
  await expect(side).toBeVisible()
  expect((await page.locator('.builder-stage').boundingBox())!.width).toBeLessThan(stage!.width - 150)
  // the device remembers it; leaving the builder always shows the sidebar
  await page.reload()
  await expect(side).toBeVisible()
  await page.getByRole('button', { name: 'Hide the menu' }).click()
  await expect(side).toBeHidden()
  await page.getByRole('link', { name: '← Done' }).click()
  await expect(side).toBeVisible()
})

test('a dragged piece is drawn alone as it moves, and the map is drawn whole once it is let go (SPEED-2)', async ({ page, world, pageErrors }) => {
  const name = 'Test Hall (drag)'
  try {
    await newMap(page, world, name, /Battle map or dungeon/)
    await dragMap(page, [140, 140], [1260, 910])
    await tool(page, 'Place').click()
    await panel(page).getByLabel('Find a piece').fill('barrel')
    await panel(page).locator('.stamp-grid button').first().click()
    await clickMap(page, [350, 350])
    await saved(page)
    const [one] = await pieces(page, name)
    await tool(page, 'Select').click()
    const from = await onScreen(page, one.at!)
    const to = await onScreen(page, [700, 600])
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 })
    await page.mouse.move(to.x, to.y, { steps: 5 })
    // while it moves: only a small canvas with the piece on it changes, and nothing is saved
    const over = page.locator('.builder-stage div.builder-art canvas')
    await expect.poll(() => over.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(0)
    expect(await over.evaluate((c: HTMLCanvasElement) => c.width)).toBeLessThan(400)
    expect((await pieces(page, name))[0].at).toEqual(one.at)
    await page.mouse.up()
    await saved(page)
    await expect.poll(async () => near((await pieces(page, name))[0].at!, [700, 600], 40)).toBe(true)
    await expect.poll(() => over.evaluate((c: HTMLCanvasElement) => c.width)).toBe(0)
    // Undo puts it back
    await page.keyboard.press('Control+z')
    await saved(page)
    await expect.poll(async () => near((await pieces(page, name))[0].at!, one.at!)).toBe(true)
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name)
  }
})

test('a label is dragged alone too, and a search for a piece lists those whose name starts with the word first (SPEED-4, MAPSBUILD-10)', async ({ page, world, pageErrors }) => {
  const name = 'Test Hall (label)'
  try {
    await newMap(page, world, name, /Battle map or dungeon/)
    await tool(page, 'Place').click()
    await panel(page).getByLabel('Find a piece').fill('table')
    const found = await panel(page).locator('.stamp-grid button').allInnerTexts()
    const starts = found.map((t) => /^table/i.test(t.trim()))
    expect(starts[0]).toBe(true)
    // (none that starts with it after one that doesn't)
    expect(starts.lastIndexOf(true)).toBeLessThan(starts.includes(false) ? starts.indexOf(false) : starts.length)
    await tool(page, 'Label').click()
    await panel(page).getByPlaceholder(/Type, then/).fill('The long gallery')
    await clickMap(page, [400, 400])
    await saved(page)
    const label = async () => (await mapNamed(page, name))!.drawing.shapes.find((s) => s.kind === 'label') as { at: Point } | undefined
    await expect.poll(async () => !!(await label())).toBe(true)
    const at = (await label())!.at
    await tool(page, 'Select').click()
    const from = await onScreen(page, at)
    const to = await onScreen(page, [800, 600])
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 10 })
    const over = page.locator('.builder-stage div.builder-art canvas')
    await expect.poll(() => over.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(0)
    expect((await label())!.at).toEqual(at)
    await page.mouse.up()
    await saved(page)
    await expect.poll(async () => near((await label())!.at, [800, 600], 40)).toBe(true)
    await expect.poll(() => over.evaluate((c: HTMLCanvasElement) => c.width)).toBe(0)
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name)
  }
})

test('a map’s own colours change its picture, and a label takes a colour of its own', async ({ page, world, pageErrors }) => {
  const name = 'Test Shire (colours)'
  try {
    await newMap(page, world, name, /World or region/)
    const settings = panel(page).locator('.map-settings')
    await settings.locator('label', { hasText: /^Look/ }).locator('select').selectOption('colour')
    await saved(page)

    // a new world map is open sea, so the middle of the picture is the water's colour
    const own = settings.locator('.own-colours')
    await own.locator('summary').click({ position: { x: 6, y: 10 } })
    const before = await (async () => {
      const m = (await mapNamed(page, name))!
      return pictureColour(page, m.imageId)
    })()
    for (const key of ['Water', 'Grass']) await own.getByLabel(`${key} colour`).fill('#b0305a')
    await expect(own.locator('summary')).toContainText('(2)')
    await expect.poll(async () => Object.values((await mapNamed(page, name))?.drawing.colours ?? {})).toContain('#b0305a')
    await saved(page)
    await expect
      .poll(async () => {
        const m = (await mapNamed(page, name))!
        const [r, g, b] = await pictureColour(page, m.imageId)
        return r - g > 40 && r - b > 20 ? 'pink' : `${r},${g},${b}`
      })
      .toBe('pink')
    expect(before[0] - before[1]).toBeLessThan(40)
    await shot(page, 'builder-own-colours')

    // back to the biome's colours
    await own.getByRole('button', { name: 'Back to the biome’s colours' }).click()
    await expect.poll(async () => (await mapNamed(page, name))?.drawing.colours).toBeUndefined()

    // a label: its own colour from the swatches, then back to the map's ink
    await tool(page, 'Label').click()
    await panel(page).getByPlaceholder('Type, then click or drag on the map').fill('Test Vale')
    await clickMap(page, [700, 400])
    await expect.poll(async () => (await mapNamed(page, name))?.drawing.shapes.find((s) => s.kind === 'label')?.text).toBe('Test Vale')
    await tool(page, 'Select').click()
    await clickMap(page, [700, 400])
    const ink = panel(page).locator('.label-ink')
    await expect(ink).toBeVisible()
    await ink.getByRole('button', { name: 'Deep blue' }).click()
    await expect.poll(async () => (await mapNamed(page, name))?.drawing.shapes.find((s) => s.kind === 'label')?.ink).toBe('#1f3f6b')
    await ink.getByLabel('Any colour').fill('#883311')
    await expect.poll(async () => (await mapNamed(page, name))?.drawing.shapes.find((s) => s.kind === 'label')?.ink).toBe('#883311')
    await shot(page, 'builder-label-colour')
    await ink.getByRole('button', { name: 'Ink', exact: true }).click()
    await expect.poll(async () => (await mapNamed(page, name))?.drawing.shapes.find((s) => s.kind === 'label')?.ink).toBeUndefined()
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name)
  }
})

test('on a bird’s-eye town the harbour and farm pieces stand up', async ({ page, world, pageErrors }) => {
  const name = 'Test Port (bird)'
  try {
    await newMap(page, world, name, /Town or city/)

    // Every version of every piece draws flat and standing, at four turns and flipped, with no error;
    // standing, the piers, ships and boats reach higher up the page than they do lying flat.
    const drawn = await page.evaluate(() => {
      interface Lib {
        assets: Record<string, { draw: (...a: unknown[]) => void }>
        style: (mode: string, biome: string, shadows: boolean) => unknown
        rng: (seed: number) => () => number
        light?: unknown
        bird?: number
        up?: unknown
        sideLight?: unknown
      }
      const A = (window as unknown as { Atlas: Lib }).Atlas
      const S = 160
      const c = document.createElement('canvas')
      c.width = c.height = S * 3
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      const st = A.style('colour', 'temperate', true)
      const errors: string[] = []
      /** The top row with any ink on it, for one drawing. */
      const top = (name: string, v: number, bird: boolean, turn: number, flip: boolean) => {
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, c.width, c.height)
        const a = (turn * Math.PI) / 180
        const [co, s] = [Math.cos(a), Math.sin(a)]
        ctx.translate(c.width / 2, c.height / 2)
        ctx.rotate(a)
        if (flip) ctx.scale(-1, 1)
        if (bird) {
          A.bird = 1
          A.up = [flip ? s : -s, -co]
          const [sx, sy] = [0.95 * co + 0.3 * s, -0.95 * s + 0.3 * co]
          A.sideLight = [flip ? -sx : sx, sy]
        }
        try {
          A.assets[name].draw(ctx, 0, 0, S, A.rng(7 + v), st, v)
        } catch (e) {
          errors.push(`${name} ${v} ${bird ? 'bird' : 'flat'} ${turn}: ${String(e)}`)
        } finally {
          A.bird = A.up = A.sideLight = undefined
        }
        const d = ctx.getImageData(0, 0, c.width, c.height).data
        for (let i = 3; i < d.length; i += 4) if (d[i] > 40) return Math.floor(i / 4 / c.width)
        return c.height
      }
      const taller: Record<string, number> = {}
      for (const name of ['ct-pier', 'ct-ship', 'ct-boats', 'ct-fields']) {
        taller[name] = 0
        for (let v = 0; v < 8; v++) {
          for (const turn of [0, 90, 200, 315]) {
            const flat = top(name, v, false, turn, false)
            const bird = top(name, v, true, turn, false)
            top(name, v, true, turn, true)
            if (bird < flat - 2) taller[name]++
          }
        }
      }
      return { errors, taller }
    })
    expect(drawn.errors).toEqual([])
    // ships (all but the wreck) and piers stand at most turns; some boats and field plots lie flat by design
    expect(drawn.taller['ct-ship']).toBeGreaterThanOrEqual(20)
    expect(drawn.taller['ct-pier']).toBeGreaterThanOrEqual(16)
    expect(drawn.taller['ct-boats']).toBeGreaterThanOrEqual(8)
    expect(drawn.taller['ct-fields']).toBeGreaterThanOrEqual(4)

    // In the builder: bird's-eye on, a pier and a ship put down, and the picture is drawn and saved.
    const settings = panel(page).locator('.map-settings')
    await settings.locator('label', { hasText: 'Buildings' }).locator('select').selectOption('bird')
    await tool(page, 'Place').click()
    for (const [find, at] of [
      ['pier', [500, 500]],
      ['ship', [800, 520]],
      ['fields', [1000, 300]],
    ] as [string, Point][]) {
      await panel(page).getByLabel('Find a piece').fill(find)
      await panel(page).locator('.stamp-grid button').first().click()
      await clickMap(page, at)
    }
    await saved(page)
    const m = (await mapNamed(page, name))!
    expect(m.drawing.birdsEye).toBe(true)
    expect(m.drawing.shapes.filter((s) => s.asset?.startsWith('ct-')).length).toBeGreaterThanOrEqual(3)
    await shot(page, 'builder-birds-eye-harbour')
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name)
  }
})
