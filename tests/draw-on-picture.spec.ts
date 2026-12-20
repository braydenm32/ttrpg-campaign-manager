import { expect, open, test, type Page } from './fixtures'
import { putBack } from './lib/records'
import type { World } from './lib/world'
import { cleanDrawing, drawingOn, likelyScene } from '../src/mapDrawing'

/**
 * Drawing on an uploaded map (item 37), on a laptop.
 *
 * Without a browser: the picture under a drawing is only ever a plain file id (a drawing can come
 * from someone else's backup), and a picture starts as a battle map on its own squares when it has
 * them, with no grid or border of the drawing's own.
 *
 * In the app: an uploaded picture opens in the map builder ("Draw on it"), with no land or ground
 * brushes; the map's picture is drawn again with the upload underneath, and the upload itself stays
 * as it was, apart. A label ticked GM only makes a players' copy without it. "Take the drawing off"
 * gives the map its picture back, and Undo puts the drawing back.
 */

test.skip(({ device }) => device !== 'laptop', 'drawing a map is laptop work')

type Point = [number, number]
interface Row {
  id: string
  name: string
  imageId: string
  playerImageId?: string
  grid?: { size: number; x: number; y: number; lines: boolean }
  drawing?: { scene?: string; grid?: string; gridSize?: number; underlay?: { imageId: string }; shapes: { id: string; kind: string; text?: string; gm?: boolean }[] }
}

const GREEN: [number, number, number] = [42, 127, 98]

test.describe('without a browser', () => {
  test('the picture under a drawing is a plain file id, and a picture starts on its own squares', () => {
    const ok = cleanDrawing({ shapes: [], underlay: { imageId: 'a1b2c3d4-0000-4000-8000-000000000001', extra: 'x' } })!
    expect(ok.underlay).toEqual({ imageId: 'a1b2c3d4-0000-4000-8000-000000000001' })
    for (const bad of [{ imageId: 'asset:../../x' }, { imageId: 7 }, 'abc', null, []]) expect(cleanDrawing({ shapes: [], underlay: bad })!.underlay).toBeUndefined()

    expect(likelyScene({ grid: { size: 50 } })).toBe('battle')
    expect(likelyScene({})).toBe('world')
    const battle = drawingOn({ imageId: 'pic', grid: { size: 50 } }, 'battle')
    expect(battle).toMatchObject({ scene: 'battle', grid: 'none', gridSize: 50, frame: false, underlay: { imageId: 'pic' } })
    expect(drawingOn({ imageId: 'pic' }, 'world')).toMatchObject({ grid: 'none', frame: false, look: 'parchment', underlay: { imageId: 'pic' } })
  })
})

function mapNamed(page: Page, name: string) {
  return page.evaluate(
    (name) =>
      new Promise<Row | undefined>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const all = idb.transaction('maps', 'readonly').objectStore('maps').getAll()
          all.onsuccess = () => {
            idb.close()
            resolve((all.result as Row[]).find((m) => m.name === name))
          }
        }
      }),
    name,
  )
}

/** A file's size, or undefined when it isn't on the device. */
function fileSize(page: Page, id: string) {
  return page.evaluate(
    (id) =>
      new Promise<number | undefined>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const get = idb.transaction('assets', 'readonly').objectStore('assets').get(id)
          get.onsuccess = () => {
            idb.close()
            resolve((get.result as { blob: Blob } | undefined)?.blob.size)
          }
        }
      }),
    id,
  )
}

/** The average colour of a part of a file's picture (x, y, w, h as shares of its size). */
function colourOf(page: Page, id: string, part: [number, number, number, number]) {
  return page.evaluate(
    ({ id, part }) =>
      new Promise<[number, number, number]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const get = idb.transaction('assets', 'readonly').objectStore('assets').get(id)
          get.onerror = () => reject(get.error)
          get.onsuccess = async () => {
            idb.close()
            const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
            const c = document.createElement('canvas')
            c.width = c.height = 40
            const ctx = c.getContext('2d')!
            ctx.drawImage(bmp, bmp.width * part[0], bmp.height * part[1], bmp.width * part[2], bmp.height * part[3], 0, 0, 40, 40)
            const d = ctx.getImageData(0, 0, 40, 40).data
            const sum = [0, 0, 0]
            for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k]
            resolve(sum.map((v) => Math.round(v / (d.length / 4))) as [number, number, number])
          }
        }
      }),
    { id, part },
  )
}
const close = (a: number[], b: number[], by = 12) => a.every((v, i) => Math.abs(v - b[i]) <= by)

/** A plain green picture w × h made in the page, as PNG bytes. */
async function picture(page: Page, w: number, h: number) {
  const b64 = await page.evaluate(
    ([w, h, c]) => {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`
      ctx.fillRect(0, 0, w, h)
      return canvas.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    },
    [w, h, GREEN] as const,
  )
  return Buffer.from(b64, 'base64')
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
const tool = (page: Page, name: string) => page.locator('.builder-tools button', { hasText: name })
const panel = (page: Page) => page.locator('.builder-panel')
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` })
}

async function removeMap(page: Page, name: string, also: string[]) {
  const m = await mapNamed(page, name)
  if (!m) return
  await putBack(page, 'maps', [[m.id, null]])
  await putBack(page, 'assets', [m.imageId, m.playerImageId, m.drawing?.underlay?.imageId, ...also].filter(Boolean).map((id) => [id as string, null]))
}

async function upload(page: Page, world: World, name: string) {
  await open(page, `/w/${world.slug}/maps`)
  await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${name}.png`, mimeType: 'image/png', buffer: await picture(page, 1400, 1050) })
  await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
  await page.waitForURL(/\/maps\/[^/]+$/)
  await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
}

test('an uploaded map is drawn on with the picture underneath; a GM-only label stays off the players’ copy; the drawing comes off and back', async ({ page, world, pageErrors }) => {
  const name = 'Test drawn-on picture'
  let upload1 = ''
  try {
    await upload(page, world, name)
    const before = (await mapNamed(page, name))!
    upload1 = before.imageId
    const size = (await fileSize(page, upload1))!
    expect(before.drawing).toBeUndefined()

    // Draw on it: pick the battle map pieces, and the builder opens with no Ground brush
    await page.getByRole('button', { name: /Draw on it/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Draw on this map' })
    await dialog.getByRole('radio', { name: /Battle map or dungeon/ }).click()
    await shot(page, 'draw-on-picture-dialog')
    await dialog.getByRole('button', { name: 'Start drawing' }).click()
    await page.waitForURL(/\/draw$/)
    await expect(page.locator('svg.builder-canvas')).toBeVisible()
    await expect(tool(page, 'Place')).toBeVisible()
    await expect(tool(page, 'Rooms')).toBeVisible()
    await expect(tool(page, 'Ground')).toHaveCount(0)

    // the map keeps its picture (drawn again from now on); a copy of the upload, a file of its own, goes under the drawing
    const drawn = (await mapNamed(page, name))!
    const under = drawn.drawing!.underlay!.imageId
    expect(drawn.imageId).toBe(upload1)
    expect(under).not.toBe(upload1)
    expect(await fileSize(page, under)).toBe(size)
    expect(drawn.drawing).toMatchObject({ scene: 'battle', grid: 'none', gridSize: 70 })
    // a battle map has squares: the picture had none, so the builder's are its own now (no lines over it)
    expect(drawn.grid).toEqual({ size: 70, x: 0, y: 0, lines: false })

    // a label in a corner: the picture is drawn again, still green in the middle (the upload underneath)
    await tool(page, 'Label').click()
    await panel(page).getByPlaceholder('Type, then click or drag on the map').fill('Test Gate')
    await clickMap(page, [300, 200])
    await expect.poll(async () => (await mapNamed(page, name))?.drawing?.shapes.find((s) => s.kind === 'label')?.text).toBe('Test Gate')
    await expect(page.locator('.builder-bar')).toContainText('Saved', { timeout: 20_000 })
    expect(close(await colourOf(page, drawn.imageId, [0.45, 0.45, 0.1, 0.1]), GREEN)).toBe(true)
    // the copy under the drawing is untouched
    expect(await fileSize(page, under)).toBe(size)

    // GM only: the players get a copy of their own, without the label (green where it was)
    await tool(page, 'Select').click()
    await clickMap(page, [300, 200])
    await panel(page).getByLabel(/GM only: players don’t see it/).check()
    await expect.poll(async () => (await mapNamed(page, name))?.playerImageId, { timeout: 20_000 }).toBeTruthy()
    const secret = (await mapNamed(page, name))!
    await expect.poll(async () => close(await colourOf(page, secret.playerImageId!, [0.17, 0.15, 0.09, 0.07]), GREEN, 6)).toBe(true)
    expect(close(await colourOf(page, secret.imageId, [0.17, 0.15, 0.09, 0.07]), GREEN, 6)).toBe(false)
    await shot(page, 'draw-on-picture-builder')

    // Done, then Map settings › Take the drawing off: the upload is the map's picture again; Undo puts the drawing back
    await page.getByRole('link', { name: /Done/ }).or(page.getByRole('button', { name: /Done/ })).first().click()
    await page.waitForURL(/\/maps\/[^/]+$/)
    await page.getByRole('button', { name: 'Map settings' }).click()
    await page.getByRole('button', { name: 'Take the drawing off' }).click()
    await expect.poll(async () => (await mapNamed(page, name))?.drawing).toBeUndefined()
    const off = (await mapNamed(page, name))!
    expect(off.imageId).toBe(upload1)
    expect(off.playerImageId).toBeUndefined()
    expect(await fileSize(page, upload1)).toBe(size)
    expect(await fileSize(page, under)).toBeUndefined()
    expect(await fileSize(page, secret.playerImageId!)).toBeUndefined()
    await page.locator('.undo-toast').filter({ hasText: 'The drawing is off' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await mapNamed(page, name))?.drawing?.underlay?.imageId).toBe(under)
    const back = (await mapNamed(page, name))!
    expect(back.imageId).toBe(upload1)
    expect(back.playerImageId).toBe(secret.playerImageId)
    expect(await fileSize(page, under)).toBe(size)
    expect(await fileSize(page, secret.playerImageId!)).toBeGreaterThan(0)
    expect(close(await colourOf(page, upload1, [0.17, 0.15, 0.09, 0.07]), GREEN, 6)).toBe(false)
    expect(pageErrors).toEqual([])
  } finally {
    await removeMap(page, name, [upload1])
  }
})
