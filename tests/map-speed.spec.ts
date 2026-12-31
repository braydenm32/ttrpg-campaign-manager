import { expect, open, test, type Page } from './fixtures'
import { putBack } from './lib/records'
import type { World } from './lib/world'
import { canvasMost } from '../src/canvasMost'

/**
 * Big maps stay quick (the owner's "Faster drawing on huge maps"), on a laptop. Measured on the map below,
 * before the mend and after: the longest stop for a stroke 2,900 ms and 130; ten pieces all there 2,000 to
 * 3,900 ms after the last press and 30; the longest frame meanwhile 2,350 ms and 40. The limits lie well
 * above the after (a busy machine took two or three times as long) and well below the before.
 *
 * On a battle map of 2,800 by 2,100 with 48 rooms and 2,000 pieces, put straight in the database: a stroke
 * of the ground brush stays in sight until the map is drawn with it, and the screen never stands still for
 * long meanwhile; ten pieces placed one after another are each on the map soon after the last press; and
 * what was drawn in parts is the same picture as the whole map drawn afresh.
 *
 * And, on small maps: a browser that can't save WebP never saves a mark only the GM sees in the picture of
 * a drawing without it; and a canvas is never larger than an iPhone allows.
 */
test.skip(({ device }) => device !== 'laptop', 'measured on a laptop')

type Point = [number, number]
const ID = 'test-speed-map'

/** The map, the same every time. */
function bigMap(worldId: string, pieces: number) {
  let s = 12345
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32
  const g = 70
  const rooms: unknown[] = []
  const shapes: unknown[] = []
  const kinds = ['dg-bones', 'dg-rubble', 'dg-pillar', 'dg-rug', 'dg-bookshelf', 'bm-crate', 'bm-barrel', 'bm-table']
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 8; c++) {
      const [x, y] = [c * 5 * g, r * 5 * g]
      rooms.push({ id: `r${r}-${c}`, mode: 'dig', shape: 'rect', points: [[x + g, y + g], [x + 4 * g, y + 4 * g]] })
      if (c < 7) rooms.push({ id: `p${r}-${c}`, mode: 'dig', shape: 'corridor', size: g, points: [[x + 4 * g, y + 2.5 * g], [x + 6 * g, y + 2.5 * g]] })
    }
  for (let i = 0; i < pieces; i++) {
    const [c, r] = [Math.floor(rnd() * 8), Math.floor(rnd() * 6)]
    shapes.push({ id: `d${i}`, kind: 'asset', asset: kinds[i % kinds.length], at: [Math.round((c * 5 + 1.3 + rnd() * 2.4) * g), Math.round((r * 5 + 1.3 + rnd() * 2.4) * g)], size: 30 + (i % 30), seed: i + 1, variant: i % 8, turn: (i * 37) % 360 })
  }
  const ground = Array.from({ length: 12 }, (_, i) => ({ id: `g${i}`, ground: ['dirt', 'mud', 'water', 'boards'][i % 4], size: 150, points: [[rnd() * 2700, rnd() * 2000], [rnd() * 2700, rnd() * 2000]] }))
  const drawing = { background: 'stone', grid: 'square', gridSize: g, shapes, style: 'classic', look: 'colour', biome: 'temperate', scene: 'battle', seed: 777, groundBase: 'floor', ground, rooms, outside: 'rock', frame: false, shadows: true }
  return { id: ID, worldId, name: 'Test big map', imageId: `${ID}-img`, width: 2800, height: 2100, visibility: 'gm', drawing, createdAt: 1 }
}

/** Puts the map (with a plain grey picture) in the database. */
async function put(page: Page, world: World, pieces: number) {
  await open(page, `/w/${world.slug}/maps`)
  await page.evaluate(
    async (map) => {
      const db = await new Promise<IDBDatabase>((r, j) => {
        const q = indexedDB.open('ttrpg-campaign-manager')
        q.onsuccess = () => r(q.result)
        q.onerror = () => j(q.error)
      })
      const c = document.createElement('canvas')
      c.width = map.width
      c.height = map.height
      c.getContext('2d')!.fillStyle = '#999'
      c.getContext('2d')!.fillRect(0, 0, c.width, c.height)
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
      const tx = db.transaction(['maps', 'assets'], 'readwrite')
      tx.objectStore('maps').put(map)
      tx.objectStore('assets').put({ id: map.imageId, worldId: map.worldId, name: map.name, mime: 'image/png', size: blob.size, blob, tags: ['map'], visibility: 'gm', createdAt: 1, updatedAt: 1 })
      await new Promise((r, j) => {
        tx.oncomplete = r
        tx.onerror = () => j(tx.error)
      })
      db.close()
    },
    bigMap(world.id, pieces),
  )
  // its picture is only grey, so the builder draws it as it opens
  await page.evaluate((id) => localStorage.setItem(`mapBuilder.pictureBehind.${id}`, '1'), ID)
}
async function clear(page: Page) {
  await putBack(page, 'maps', [[ID, null]])
  await putBack(page, 'assets', [[`${ID}-img`, null]])
}
const saved = (page: Page) => expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 40_000 })
/** Opens the builder, its picture drawn and saved. */
async function draw(page: Page, world: World) {
  await open(page, `/w/${world.slug}/maps/${ID}/draw`)
  await expect(page.locator('svg.builder-canvas')).toBeVisible()
  await expect.poll(() => page.evaluate((id) => localStorage.getItem(`mapBuilder.pictureBehind.${id}`), ID), { timeout: 60_000 }).toBeNull()
  await saved(page)
}
const onScreen = (page: Page, [x, y]: Point) =>
  page.locator('svg.builder-canvas').evaluate(
    (svg: SVGSVGElement, [x, y]) => {
      const p = svg.createSVGPoint()
      p.x = x
      p.y = y
      const at = p.matrixTransform(svg.getScreenCTM()!)
      return { x: at.x, y: at.y }
    },
    [x, y] as Point,
  )
const click = async (page: Page, at: Point) => {
  const p = await onScreen(page, at)
  await page.mouse.click(p.x, p.y)
}
const tool = (page: Page, name: string) => page.locator('.builder-tools').getByRole('button', { name, exact: true }).click()
const piece = async (page: Page, words: string) => {
  await page.locator('.builder-panel').getByLabel('Find a piece').fill(words)
  await page.locator('.builder-panel .stamp-grid button').first().click()
}
/** Starts watching how long each frame takes; gives back the longest since. */
const watchFrames = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __longest: number; __watching?: boolean }
    w.__longest = 0
    if (w.__watching) return
    w.__watching = true
    let last = performance.now()
    const tick = () => {
      const now = performance.now()
      w.__longest = Math.max(w.__longest, now - last)
      last = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
const longest = (page: Page) => page.evaluate(() => Math.round((window as unknown as { __longest: number }).__longest))
/** Keeps the picture on the canvas as it is now, to hold a later one against. */
const keep = (page: Page) =>
  page.locator('canvas.builder-art').evaluate((c: HTMLCanvasElement) => {
    ;(window as unknown as { __kept: Uint8ClampedArray }).__kept = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
  })
/** How many dots differ from the kept picture. */
const differs = (page: Page) =>
  page.locator('canvas.builder-art').evaluate((c: HTMLCanvasElement) => {
    const was = (window as unknown as { __kept: Uint8ClampedArray }).__kept
    const now = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < now.length; i += 4) if (was[i] !== now[i] || was[i + 1] !== now[i + 1] || was[i + 2] !== now[i + 2]) n++
    return n
  })

test('on a map of two thousand pieces a stroke stays in sight, pieces land at once, and parts are dot for dot the whole', async ({ page, world, pageErrors }) => {
  test.setTimeout(180_000)
  await put(page, world, 2000)
  try {
    await draw(page, world)
    await tool(page, 'Ground')
    // (the map is drawn once behind the scenes as the first tool is picked up)
    await page.waitForTimeout(6000)
    await watchFrames(page)
    const [a, b] = [await onScreen(page, [400, 700]), await onScreen(page, [1500, 760])]
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move(b.x, b.y, { steps: 20 })
    await page.mouse.up()
    // the stroke doesn't vanish while the map is being drawn with it, and goes once it has been
    await expect(page.locator('.builder-canvas .waiting path')).toHaveCount(1)
    await expect(page.locator('.builder-canvas .waiting')).toHaveCount(0, { timeout: 40_000 })
    const stroke = await longest(page)
    console.log(`the longest the screen stood still for a stroke: ${stroke} ms`)
    expect(stroke).toBeLessThan(STROKE)
    await saved(page)

    await tool(page, 'Place')
    await piece(page, 'pillar')
    await watchFrames(page)
    await keep(page)
    const spots = Array.from({ length: 10 }, (_, i): Point => [300 + i * 220, 350 + (i % 5) * 330])
    for (const at of spots) await click(page, at)
    const t0 = Date.now()
    // (each is there: the picture where it was put has changed)
    await expect
      .poll(
        () =>
          page.locator('canvas.builder-art').evaluate((c: HTMLCanvasElement, spots) => {
            const was = (window as unknown as { __kept: Uint8ClampedArray }).__kept
            return spots.filter(([x, y]) => {
              const now = c.getContext('2d')!.getImageData(x - 15, y - 15, 30, 30).data
              return now.some((v, i) => v !== was[((y - 15 + Math.floor(i / 120)) * c.width + x - 15) * 4 + (i % 120)])
            }).length
          }, spots),
        { intervals: [50], timeout: PLACED },
      )
      .toBe(10)
    console.log(`ten pieces were all there ${Date.now() - t0} ms after the last press; the longest frame ${await longest(page)} ms`)
    expect(await longest(page)).toBeLessThan(PLACE_FRAME)
    await saved(page)

    // drawn in parts so far; a layer hidden and shown again draws all of it afresh
    await keep(page)
    const labels = page.getByRole('checkbox', { name: 'Show Labels' })
    await labels.uncheck()
    await saved(page)
    await labels.check()
    await saved(page)
    // (a handful of dots may round the other way when the drawing pauses in another place)
    expect(await differs(page)).toBeLessThan(60)
    expect(pageErrors).toEqual([])
  } finally {
    await clear(page)
  }
})

test('where WebP can’t be saved, a GM-only mark never gets into the picture of a drawing without it', async ({ page, world, pageErrors }) => {
  // as Safari: asked for WebP it gives a PNG, and here the map's picture waits until the mark is on the map
  await page.addInitScript(() => {
    const at = window as unknown as { pictureAsked: number; pictureGo: boolean }
    at.pictureAsked = 0
    at.pictureGo = true
    const real = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (done, type, q) {
      if (type !== 'image/webp') return real.call(this, done, type, q)
      if (this.width < 1000) return real.call(this, done, 'image/png')
      at.pictureAsked++
      // copied as it is asked for, as a browser does, and handed over later
      real.call(this, (b) => {
        const give = () => (at.pictureGo ? done(b) : void setTimeout(give, 20))
        give()
      }, 'image/png')
    }
  })
  await put(page, world, 0)
  try {
    await draw(page, world)
    await tool(page, 'Place')
    await piece(page, 'pillar')
    await page.evaluate(() => void Object.assign(window, { pictureAsked: 0, pictureGo: false }))
    await click(page, [1000, 1000])
    // while its picture is being made, a mark only the GM sees
    await page.waitForFunction(() => (window as unknown as { pictureAsked: number }).pictureAsked > 0)
    await piece(page, 'danger')
    await click(page, [175, 175])
    await page.waitForTimeout(400)
    await page.evaluate(() => void ((window as unknown as { pictureGo: boolean }).pictureGo = true))
    const spot = await page.evaluate(
      async ({ ID }) => {
        const db = await new Promise<IDBDatabase>((r) => {
          const q = indexedDB.open('ttrpg-campaign-manager')
          q.onsuccess = () => r(q.result)
        })
        const get = <T,>(store: string, id: string) =>
          new Promise<T>((r) => {
            const q = db.transaction(store).objectStore(store).get(id)
            q.onsuccess = () => r(q.result as T)
          })
        try {
          for (let i = 0; i < 400; i++) {
            const m = await get<{ drawing: { shapes: unknown[] } }>('maps', ID)
            if (m.drawing.shapes.length) {
              const pic = await createImageBitmap((await get<{ blob: Blob }>('assets', `${ID}-img`)).blob)
              const c = document.createElement('canvas')
              c.width = c.height = 70
              const g = c.getContext('2d')!
              g.drawImage(pic, -140, -140)
              const d = g.getImageData(0, 0, 70, 70).data
              let red = 0
              for (let k = 0; k < d.length; k += 4) if (d[k] > d[k + 1] + 70 && d[k] > d[k + 2] + 70) red++
              return { shapes: m.drawing.shapes.length, red }
            }
            await new Promise((r) => setTimeout(r, 20))
          }
          return undefined
        } finally {
          db.close()
        }
      },
      { ID },
    )
    // saved with the pillar alone: nothing of the mark's red is in its picture
    expect(spot).toEqual({ shapes: 1, red: 0 })
    await expect(page.locator('canvas.builder-art')).toBeVisible()
    // (and the mark is there to be seen on the GM's own map, or this would prove nothing)
    expect(
      await page.locator('canvas.builder-art').evaluate((c: HTMLCanvasElement) => {
        const d = c.getContext('2d')!.getImageData(140, 140, 70, 70).data
        let red = 0
        for (let k = 0; k < d.length; k += 4) if (d[k] > d[k + 1] + 70 && d[k] > d[k + 2] + 70) red++
        return red
      }),
    ).toBeGreaterThan(20)
    await saved(page)
    expect(pageErrors).toEqual([])
  } finally {
    await clear(page)
  }
})

test('a canvas is never larger than the device allows', () => {
  expect(canvasMost({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', maxTouchPoints: 5 })).toBe(4096 * 4096)
  expect(canvasMost({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', maxTouchPoints: 5 })).toBe(4096 * 4096)
  expect(canvasMost({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', maxTouchPoints: 0 })).toBe(40_000_000)
})

/** The limits, in ms. */
const STROKE = 1000
const PLACED = 1500
// (40 ms at rest, 2,350 before the mend. 600 was passed by 9 ms in one run of five with 20 jobs waiting for 4 cores, so it is half of the old time.)
const PLACE_FRAME = 1200
