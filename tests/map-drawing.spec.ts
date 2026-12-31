import { expect, open, test, type Page } from './fixtures'
import { getRecord, putBack } from './lib/records'
import type { World } from './lib/world'
import { cleanDrawing } from '../src/mapDrawing'

/**
 * Drawing better maps (the owner's question 24), in the map builder.
 *
 * A secret room the players found keeps its wall, with the door in it, on the picture and for light and
 * tokens, and a room still secret leaves no trace on theirs (MAPSBUILD-21).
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
