import { expect, open, test, type Page, mapTool } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { allLights, inside, lightOf, lightShape, litAt, pixelsPerFoot, type Segment } from '../src/mapLight'

/**
 * Light on maps (item 35), on a laptop.
 *
 * Without a browser: lights are as long as the rules say on the map's squares, and a wall stops one.
 *
 * In the app: a map made Dark gets the fog with everything uncovered (players saw it all before), and
 * players' picture is dark except where a torch reaches; a wall stops the torch's light; the party's
 * light goes with the party marker; Daylight takes the dark and that fog away again, and Undo puts
 * it back. The lights themselves stay in the fog, which never reaches players. A door of a Dungeondraft
 * map opened with a click on its badge lets the light through on players' picture, made again; Undo
 * shuts it, and the picture is made again dark beyond it.
 */

test.skip(({ device }) => device !== 'laptop', 'the light tools are GM work at the table')

test.describe('without a browser', () => {
  test('lights by the rules, on the map’s squares, and walls stop them', () => {
    const map = { width: 1400, height: 1400, grid: { size: 70, x: 0, y: 0, lines: false } }
    expect(pixelsPerFoot(map)).toBe(14)
    expect(lightOf('torch', [700, 700], map, 't')).toMatchObject({ bright: 280, dim: 280 })
    expect(pixelsPerFoot({ width: 2000, height: 1000 })).toBe(10)
    // a light at the GM's spot [y up, x] is drawn at picture (x, height − y)
    const [l] = allLights({ height: 1400 }, { level: 'dark', lights: [lightOf('torch', [1000, 300], map, 't')] }, undefined)
    expect([l.x, l.y]).toEqual([300, 400])
    // a wall at x = 900 stops light going right
    const shape = lightShape(700, 700, 560, [[900, 0, 900, 1400]])
    expect(Math.max(...shape.map(([x]) => x))).toBeLessThanOrEqual(900.01)
    expect(Math.min(...shape.map(([x]) => x))).toBeLessThan(150)
  })

  test('S3: a wall above, below, left or right of a light stops it: nothing behind it is lit, and what is in front still is', () => {
    // The reviewer's case: a light at (0, 0) reaching 300, one wall from (−50, −100) to (50, −100).
    const wall: Segment = [-50, -100, 50, -100]
    // (every point that is wrong, said at the end: one look per point would take too long)
    const wrong: string[] = []
    // (the light's shape, and litAt, which paints and counts by it: both must say the same)
    const lightAt = (at: [number, number], walls: Segment[]) => {
      const shape = lightShape(at[0], at[1], 300, walls)
      const counted = litAt([{ x: at[0], y: at[1], bright: 150, dim: 150 }], walls)
      return (x: number, y: number) => {
        const a = inside(shape, x, y)
        if (counted(x, y) !== a) wrong.push(`litAt disagrees at (${x}, ${y})`)
        return a
      }
    }
    const reviewer = lightAt([0, 0], [wall])
    expect(reviewer(0, -150)).toBe(false)
    expect(reviewer(-60, -200)).toBe(false)
    expect(reviewer(0, -50)).toBe(true)
    expect(reviewer(0, 150)).toBe(true)
    // The same wall turned to every side of the light, and the light away from the picture's corner:
    // every point in the wall's shadow is dark, every point the light reaches unshadowed is lit.
    const turn = ([x, y]: [number, number], k: number): [number, number] => (k === 0 ? [x, y] : k === 1 ? [-y, x] : k === 2 ? [-x, -y] : [y, -x])
    for (const at of [[0, 0], [700, 700]] as [number, number][]) {
      for (let k = 0; k < 4; k++) {
        const [ax, ay] = turn([-50, -100], k)
        const [bx, by] = turn([50, -100], k)
        const w: Segment = [at[0] + ax, at[1] + ay, at[0] + bx, at[1] + by]
        const lit = lightAt(at, [w])
        for (let sx = -290; sx <= 290; sx += 10)
          for (let sy = -290; sy <= 290; sy += 10) {
            if (Math.hypot(sx, sy) > 295) continue
            // (in the frame of the wall above: behind it is above y = −100 and within the lines from the light through its ends)
            const [ux, uy] = turn([sx, sy], (4 - k) % 4)
            const shadowed = uy < -101 && Math.abs(ux) < (-uy / 100) * 50 - 1
            const clear = uy > -99 || Math.abs(ux) > (-uy / 100) * 50 + 1
            const x = at[0] + sx
            const y = at[1] + sy
            if (shadowed && lit(x, y)) wrong.push(`(${sx}, ${sy}) behind a wall on side ${k} of the light at (${at}) is lit`)
            else if (clear && !lit(x, y)) wrong.push(`(${sx}, ${sy}) in front of a wall on side ${k} of the light at (${at}) is dark`)
          }
      }
    }
    expect(wrong).toEqual([])
  })

  test('M2: a light’s shape is worked out once for the same light and walls, whoever asks (the same walls in another list too), again when either changes, and only the last 64 are kept', () => {
    const walls: Segment[] = [[900, 0, 900, 1400]]
    const a = lightShape(700, 700, 560, walls)
    expect(lightShape(700, 700, 560, walls)).toBe(a)
    // (the same walls read again into a new list: the same shape)
    expect(lightShape(700, 700, 560, walls.map((w) => [...w] as Segment))).toBe(a)
    // (litAt, which the sight and the doors use, goes by the very same shapes)
    expect(litAt([{ x: 700, y: 700, bright: 280, dim: 280 }], walls)(950, 700)).toBe(false)
    const moved = lightShape(770, 700, 560, walls)
    expect(moved).not.toBe(a)
    const walled = lightShape(700, 700, 560, [[800, 0, 800, 1400]])
    expect(walled).not.toBe(a)
    expect(Math.max(...walled.map(([x]) => x))).toBeLessThanOrEqual(800.01)
    // 64 other lights later, the first is worked out again (and comes out the same)
    for (let i = 0; i < 64; i++) lightShape(i, 0, 100, walls)
    const again = lightShape(700, 700, 560, walls)
    expect(again).not.toBe(a)
    expect(again).toEqual(a)
  })
})

interface MapRow {
  id: string
  name: string
  imageId: string
  fog?: { on: boolean; imageId?: string; shapes: { id: string }[]; light?: { level: string; lights: unknown[]; fogForLight?: boolean; party?: { kind: string } } }
}

function mapNamed(page: Page, name: string) {
  return page.evaluate(
    (name) =>
      new Promise<MapRow | undefined>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const all = idb.transaction('maps', 'readonly').objectStore('maps').getAll()
          all.onsuccess = () => {
            idb.close()
            resolve((all.result as MapRow[]).find((m) => m.name === name))
          }
        }
      }),
    name,
  )
}

/** How bright a spot of a file's picture is (0 to 255), at picture pixel (x, y) of a w-wide map. */
function brightness(page: Page, id: string, w: number, [x, y]: [number, number]) {
  return page.evaluate(
    ({ id, w, x, y }) =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const get = idb.transaction('assets', 'readonly').objectStore('assets').get(id)
          get.onerror = () => reject(get.error)
          get.onsuccess = async () => {
            idb.close()
            const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
            const k = bmp.width / w
            const c = document.createElement('canvas')
            c.width = c.height = 1
            const ctx = c.getContext('2d')!
            ctx.drawImage(bmp, (x - 5) * k, (y - 5) * k, 10 * k, 10 * k, 0, 0, 1, 1)
            const d = ctx.getImageData(0, 0, 1, 1).data
            resolve(Math.round((d[0] + d[1] + d[2]) / 3))
          }
        }
      }),
    { id, w, x, y },
  )
}

function pinsOn(page: Page, mapId: string) {
  return page.evaluate(
    (mapId) =>
      new Promise<{ id: string; party?: boolean }[]>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const all = req.result.transaction('pins', 'readonly').objectStore('pins').getAll()
          all.onsuccess = () => resolve((all.result as { id: string; mapId: string; party?: boolean }[]).filter((p) => p.mapId === mapId))
        }
      }),
    mapId,
  )
}

async function whitePicture(page: Page, w: number, h: number) {
  const b64 = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    },
    [w, h] as const,
  )
  return Buffer.from(b64, 'base64')
}

/** The players' picture, once it has been made again since `after` (its version). */
async function playersPicture(page: Page, name: string, after = 0) {
  let id = ''
  await expect
    .poll(
      async () => {
        const m = await mapNamed(page, name)
        id = m?.fog?.on ? (m.fog.imageId ?? '') : ''
        if (!id) return false
        const a = (await getRecord(page, 'assets', id)) as (Row & { updatedAt?: number }) | undefined
        return (a?.updatedAt ?? 0) > after
      },
      { timeout: 20_000 },
    )
    .toBe(true)
  const a = (await getRecord(page, 'assets', id)) as Row & { updatedAt?: number }
  return { id, version: a.updatedAt ?? 0 }
}

test('a dark map: players see only what the lights reach, walls stop light, the party’s light goes with it, and daylight puts it back', async ({ page, world, pageErrors }) => {
  const NAME = 'Test dark crypt'
  let mapId = ''
  const files: string[] = []
  try {
    await open(page, `/w/${world.slug}/maps`)
    await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${NAME}.png`, mimeType: 'image/png', buffer: await whitePicture(page, 1400, 1400) })
    await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
    await page.waitForURL(/\/maps\/[^/]+$/)
    const m0 = (await mapNamed(page, NAME))!
    mapId = m0.id
    files.push(m0.imageId)
    // 70 px squares, and a wall from top to bottom at x = 900 (as a Dungeondraft map brings in)
    await patchRecord(page, 'maps', mapId, {
      grid: { size: 70, x: 0, y: 0, lines: false },
      fog: { on: false, shapes: [], walls: [[[0, 900], [1400, 900]]] },
    })
    await open(page, `/w/${world.slug}/maps/${mapId}`)
    await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()

    // Dark: the fog comes on with everything uncovered, and only for the lighting
    await (await mapTool(page, 'What players see')).click()
    const bar = page.locator('.light-bar')
    await bar.getByRole('radio', { name: /Dark/ }).click()
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.light?.level).toBe('dark')
    const dark = (await mapNamed(page, NAME))!
    expect(dark.fog).toMatchObject({ on: true, light: { fogForLight: true } })
    expect(dark.fog!.shapes.map((s) => s.id)).toEqual(['light:all'])

    // a torch in the middle: bright there, dark in the far corner, and dark past the wall where its dim light would reach
    await bar.getByLabel('Kind of light to put down').selectOption('torch')
    await bar.getByRole('button', { name: 'Put down a light' }).click()
    const box = (await page.locator('.leaflet-image-layer').first().boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.light?.lights.length).toBe(1)
    const first = await playersPicture(page, NAME)
    files.push(first.id)
    expect(await brightness(page, first.id, 1400, [650, 700])).toBeGreaterThan(220)
    expect(await brightness(page, first.id, 1400, [60, 60])).toBeLessThan(40)
    expect(await brightness(page, first.id, 1400, [1050, 700])).toBeLessThan(40)
    // the dim ring on the open side: half dark
    const dim = await brightness(page, first.id, 1400, [250, 700])
    expect(dim).toBeGreaterThan(80)
    expect(dim).toBeLessThan(180)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/map-light-gm.png` })

    // the party carries a lantern: put the party in the top left corner, and it's lit there
    await bar.getByRole('button', { name: 'Click the map…' }).click()
    await page.getByRole('button', { name: /^Party/ }).click()
    await page.mouse.click(box.x + box.width * 0.15, box.y + box.height * 0.15)
    await expect.poll(async () => (await pinsOn(page, mapId)).some((p) => p.party)).toBe(true)
    await bar.getByLabel(/The party carries/).selectOption('lantern')
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.light?.party?.kind).toBe('lantern')
    const second = await playersPicture(page, NAME, first.version)
    await expect.poll(async () => brightness(page, (await playersPicture(page, NAME, first.version)).id, 1400, [210, 210]), { timeout: 20_000 }).toBeGreaterThan(200)
    expect(second.id).toBe(first.id)

    // Daylight: the dark and the fog that came with it go; Undo puts them back
    await bar.getByRole('radio', { name: /Daylight/ }).click()
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.on).toBe(false)
    expect((await mapNamed(page, NAME))!.fog!.light!.level).toBe('day')
    await page.locator('.undo-toast').filter({ hasText: 'Daylight' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.light?.level).toBe('dark')
    expect((await mapNamed(page, NAME))!.fog!.on).toBe(true)
    expect(pageErrors).toEqual([])
  } finally {
    if (mapId) {
      await putBack(page, 'pins', (await pinsOn(page, mapId)).map((p) => [p.id, null]))
      await putBack(page, 'maps', [[mapId, null]])
      await putBack(page, 'assets', [...new Set(files)].map((id) => [id, null]))
    }
  }
})

test('on a dark map a door opened with a click lets the torch’s light through on players’ picture, and shut again stops it', async ({ page, world, pageErrors }) => {
  const NAME = 'Test dark doors'
  let mapId = ''
  const files: string[] = []
  try {
    await open(page, `/w/${world.slug}/maps`)
    await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${NAME}.png`, mimeType: 'image/png', buffer: await whitePicture(page, 1400, 1400) })
    await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
    await page.waitForURL(/\/maps\/[^/]+$/)
    const m0 = (await mapNamed(page, NAME))!
    mapId = m0.id
    files.push(m0.imageId)
    // A wall from top to bottom at x = 900 with a doorway from picture y 650 to 750 and its door, kept apart as a new import keeps it.
    await patchRecord(page, 'maps', mapId, {
      grid: { size: 70, x: 0, y: 0, lines: false },
      fog: {
        on: false,
        shapes: [],
        walls: [
          [[0, 900], [650, 900]],
          [[750, 900], [1400, 900]],
        ],
        portals: [[[750, 900], [650, 900]]],
      },
    })
    await open(page, `/w/${world.slug}/maps/${mapId}`)
    await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()

    // Dark, and a torch in the middle: past the shut door, where its dim light would reach, it's dark.
    await (await mapTool(page, 'What players see')).click()
    const bar = page.locator('.light-bar')
    await bar.getByRole('radio', { name: /Dark/ }).click()
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.light?.level).toBe('dark')
    await bar.getByLabel('Kind of light to put down').selectOption('torch')
    await bar.getByRole('button', { name: 'Put down a light' }).click()
    const box = (await page.locator('.leaflet-image-layer').first().boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.light?.lights.length).toBe(1)
    await bar.getByRole('button', { name: 'Click the map…' }).click()
    const first = await playersPicture(page, NAME)
    files.push(first.id)
    expect(await brightness(page, first.id, 1400, [500, 700])).toBeGreaterThan(80)
    expect(await brightness(page, first.id, 1400, [1000, 700])).toBeLessThan(40)

    // What players see says, under More, that doors open with a click; the door's badge opens it.
    await page.locator('.players-see .see-more > summary').click()
    await expect(page.locator('.players-see .see-more .doors-note')).toContainText('Click one to open or shut it.')
    const badge = page.locator('.leaflet-marker-icon:has(.door-badge)')
    await expect(badge).toHaveCount(1)
    await expect(badge).toHaveAttribute('title', 'Door: shut. Click to open.')
    await badge.click()
    await expect.poll(async () => ((await mapNamed(page, NAME))?.fog as { doors?: object } | undefined)?.doors).toEqual({ 0: 'open' })
    await expect(badge).toHaveAttribute('title', 'Door: open. Click to shut.')
    // (no light was put down by the click)
    expect((await mapNamed(page, NAME))!.fog!.light!.lights.length).toBe(1)
    // Players' picture is made again, with the light through the doorway.
    const second = await playersPicture(page, NAME, first.version)
    await expect.poll(async () => brightness(page, (await playersPicture(page, NAME, first.version)).id, 1400, [1000, 700]), { timeout: 20_000 }).toBeGreaterThan(60)
    expect(second.id).toBe(first.id)
    // (a door doesn't light up what the wall beside it hides)
    expect(await brightness(page, second.id, 1400, [1000, 400])).toBeLessThan(40)

    // Undo: shut again, made again, dark past it.
    await page.locator('.undo-toast').filter({ hasText: 'Door opened.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await mapNamed(page, NAME))?.fog as { doors?: object } | undefined)?.doors).toBeUndefined()
    const after = (await playersPicture(page, NAME, second.version)).version
    await expect.poll(async () => brightness(page, (await playersPicture(page, NAME, after - 1)).id, 1400, [1000, 700]), { timeout: 20_000 }).toBeLessThan(40)
    expect(pageErrors).toEqual([])
  } finally {
    if (mapId) {
      await putBack(page, 'maps', [[mapId, null]])
      await putBack(page, 'assets', [...new Set(files)].map((id) => [id, null]))
    }
  }
})
