import { expect, open, test, type Page } from './fixtures'
import { fakeRealtime } from './lib/realtime'
import { patchRecord, putBack } from './lib/records'
import type { World } from './lib/world'

/**
 * Battle maps (round 6), on a laptop:
 *  - a Dungeondraft (.dd2vtt) file uploads as a map with its squares set (the ruler counts them) and
 *    its walls and doors kept inside the fog, which never reaches players; the fog's Room tool then
 *    uncovers one room up to its walls and its door, and says so when the walls don't close a spot in;
 *  - Squares on an uploaded picture: a first guess, "Squares across", "Mark one square" (two corners
 *    on the map), nudging, and the lines drawn over the picture;
 *  - spell shapes: the GM's go out in the GM's room, snapped to the squares and sized in feet; a
 *    player's arrives from the members' room, only its sender can clear it, a phone that says hello
 *    gets every shape still up, the table screen draws them, Clear all clears them, and a shape on a
 *    GM-only map goes nowhere. The live rooms are pretend (lib/realtime.ts).
 * Each test makes its own map and deletes it afterwards (straight in the database).
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type Point = [number, number]
interface MapRow {
  id: string
  name: string
  imageId: string
  width: number
  height: number
  grid?: { size: number; x: number; y: number; lines: boolean; feet?: number }
  fog?: { on: boolean; imageId?: string; shapes: { id: string; mode: string; points: Point[] }[]; walls?: Point[][] }
}

/** The map called name, read in the page. */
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

/** Deletes the map called name and its pictures. */
async function removeMap(page: Page, name: string) {
  const m = await mapNamed(page, name)
  if (!m) return
  await page.evaluate(
    ({ id, assets }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(['maps', 'assets'], 'readwrite')
          tx.objectStore('maps').delete(id)
          for (const a of assets) tx.objectStore('assets').delete(a)
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    { id: m.id, assets: [m.imageId, m.fog?.imageId].filter(Boolean) as string[] },
  )
}

/** A plain picture w × h made in the page, as PNG bytes (base64). */
function picture(page: Page, w: number, h: number) {
  return page.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#6b5a45'
      ctx.fillRect(0, 0, w, h)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    },
    [w, h],
  )
}

/** Where a picture point (x right, y down, in the picture's pixels) is on the screen. */
async function onScreen(page: Page, map: { width: number; height: number }, [x, y]: Point) {
  const box = (await page.locator('.leaflet-image-layer').first().boundingBox())!
  return { x: box.x + (x / map.width) * box.width, y: box.y + (y / map.height) * box.height }
}
async function clickPicture(page: Page, map: { width: number; height: number }, p: Point) {
  const s = await onScreen(page, map, p)
  await page.mouse.click(s.x, s.y)
}

async function uploadMap(page: Page, world: World, file: { name: string; mimeType: string; buffer: Buffer }) {
  await open(page, `/w/${world.slug}/maps`)
  await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles(file)
  await page.waitForURL(/\/maps\/[^/]+$/)
  await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
}

test('a Dungeondraft file comes in with its squares, and the fog Room tool follows its walls and door', async ({ page, world }) => {
  const NAME = 'Test crypt from Dungeondraft'
  try {
    // 15 × 10 squares of 70 px. Two rooms side by side, squares 1 to 5 and 5 to 9 across, 1 to 5 down;
    // the left one's right wall has a doorway (squares 2.5 to 3.5) with a closed door in it.
    const pt = (x: number, y: number) => ({ x, y })
    const file = {
      format: 0.3,
      resolution: { map_origin: pt(0, 0), map_size: pt(15, 10), pixels_per_grid: 70 },
      line_of_sight: [
        [pt(5, 2.5), pt(5, 1), pt(1, 1), pt(1, 5), pt(5, 5), pt(5, 3.5)],
        [pt(5, 1), pt(9, 1), pt(9, 5), pt(5, 5)],
      ],
      objects_line_of_sight: [],
      portals: [{ position: pt(5, 3), bounds: [pt(5, 2.5), pt(5, 3.5)], rotation: 1.5708, closed: true, freestanding: false }],
      lights: [],
      environment: { baked_lighting: false, ambient_light: 'ffffffff' },
      image: await picture(page, 1050, 700),
    }
    await uploadMap(page, world, { name: `${NAME}.dd2vtt`, mimeType: 'application/octet-stream', buffer: Buffer.from(JSON.stringify(file)) })
    await expect(page.getByRole('heading', { name: NAME })).toBeVisible()
    const m = (await mapNamed(page, NAME))!
    expect([m.width, m.height]).toEqual([1050, 700])
    expect(m.grid).toMatchObject({ size: 70, x: 0, y: 0, lines: false })
    // The walls (and the door) are kept in the fog, which player_view never sends; the fog itself is still off.
    expect(m.fog?.on).toBe(false)
    expect(m.fog?.walls).toHaveLength(3)
    expect((m as unknown as Record<string, unknown>).walls).toBeUndefined()

    // The ruler counts squares: four squares across is 20 ft.
    await page.getByRole('button', { name: 'Ruler' }).click()
    await clickPicture(page, m, [105, 455])
    await clickPicture(page, m, [385, 455])
    await expect(page.locator('.measure-bar')).toContainText('20 ft')
    await expect(page.locator('.measure-bar')).toContainText('(4 squares)')
    await page.getByRole('button', { name: 'Ruler' }).click()

    // Fog on: Room uncovers the left room only, up to its walls and the closed door.
    await page.getByRole('button', { name: /^Fog/ }).click()
    await page.getByLabel('Players see only what you uncover').click()
    await expect(page.getByLabel('Players see only what you uncover')).toBeChecked()
    await page.getByRole('button', { name: 'Room' }).click()
    await clickPicture(page, m, [210, 210])
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.shapes.length ?? 0).toBeGreaterThan(0)
    const shapes = (await mapNamed(page, NAME))!.fog!.shapes
    expect(shapes.every((s) => s.mode === 'reveal')).toBe(true)
    const xs = shapes.flatMap((s) => s.points.map(([, x]) => x))
    const ys = shapes.flatMap((s) => s.points.map(([lat]) => 700 - lat))
    // Inside 70 to 350 both ways, give or take the edge that reaches under the walls.
    expect(Math.min(...xs)).toBeGreaterThan(50)
    expect(Math.max(...xs)).toBeLessThan(370)
    expect(Math.min(...ys)).toBeGreaterThan(50)
    expect(Math.max(...ys)).toBeLessThan(370)
    expect(Math.max(...xs)).toBeGreaterThan(330)

    // Outside the rooms, nothing closes the spot in: it says so and adds nothing.
    await clickPicture(page, m, [700, 560])
    await expect(page.locator('.fog-bar')).toContainText('The walls don’t close that spot in')
    expect((await mapNamed(page, NAME))!.fog!.shapes).toHaveLength(shapes.length)

    // Remove fog keeps the walls, so Room works again when fog goes back on.
    page.once('dialog', (d) => void d.accept())
    await page.getByRole('button', { name: 'Remove fog' }).click()
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.on).toBe(false)
    expect((await mapNamed(page, NAME))!.fog!.walls).toHaveLength(3)
  } finally {
    await removeMap(page, NAME)
  }
})

test('Squares on an uploaded picture: a guess, squares across, marking one, nudging and the lines', async ({ page, world }) => {
  const NAME = 'Test squares picture'
  try {
    const png = Buffer.from(await picture(page, 1400, 1050), 'base64')
    await uploadMap(page, world, { name: `${NAME}.png`, mimeType: 'image/png', buffer: png })
    await expect(page.locator('.grid-lines')).toHaveCount(0)
    await page.getByRole('button', { name: 'Map settings' }).click()
    const panel = page.locator('.map-panel')
    // (the box follows the saved map, a moment later)
    await panel.getByLabel('Squares (a battle map)').click()
    await expect(panel.getByLabel('Squares (a battle map)')).toBeChecked()
    // 70 px divides the picture evenly, so that's the first guess: 20 across.
    await expect(panel.getByLabel('Squares across')).toHaveValue('20')
    await expect.poll(async () => (await mapNamed(page, NAME))?.grid).toMatchObject({ size: 70, x: 0, y: 0, lines: true })
    // With squares, the map's scale is theirs: no "how far across" box.
    await expect(panel.getByLabel('How far across')).toHaveCount(0)
    await expect(page.locator('.grid-lines path')).toHaveCount(1)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/squares.png` })

    await panel.getByLabel('Squares across').fill('10')
    await panel.getByLabel('Squares across').press('Enter')
    await expect.poll(async () => (await mapNamed(page, NAME))?.grid?.size).toBe(140)

    // Mark one square: two opposite corners on the picture (a 70 px square starting 35 px in).
    await panel.getByRole('button', { name: 'Mark one square' }).click()
    await expect(page.locator('.measure-bar')).toContainText('click one corner of a square')
    const m = (await mapNamed(page, NAME))!
    await clickPicture(page, m, [245, 315])
    await clickPicture(page, m, [315, 385])
    await expect.poll(async () => (await mapNamed(page, NAME))?.grid?.size ?? 0).toBeGreaterThan(66)
    const g = (await mapNamed(page, NAME))!.grid!
    expect(g.size).toBeLessThan(74)
    // 245 is 3½ squares in: the lines start half a square (about 35 px) in.
    expect(Math.abs(g.x - 35) < 4 || Math.abs(g.x - 35 - g.size) < 4).toBe(true)
    await expect(page.getByText(/Squares lined up: about 20 across/)).toBeVisible()

    // Nudging moves the lines a pixel.
    await page.getByRole('button', { name: 'Map settings' }).click()
    await panel.getByRole('button', { name: 'Move the lines right' }).click()
    await expect.poll(async () => (await mapNamed(page, NAME))?.grid?.x).toBeCloseTo((g.x + 1) % g.size, 1)
    await panel.getByLabel('Show the lines (players see them too)').click()
    await expect(page.locator('.grid-lines')).toHaveCount(0)

    // Untick Squares: gone, with Undo.
    await panel.getByLabel('Squares (a battle map)').click()
    await expect.poll(async () => (await mapNamed(page, NAME))?.grid).toBeUndefined()
    await page.getByRole('button', { name: 'Undo' }).last().click()
    await expect.poll(async () => (await mapNamed(page, NAME))?.grid?.size).toBeCloseTo(g.size, 1)
  } finally {
    await removeMap(page, NAME)
  }
})

test('spell shapes go to everyone looking at the map, until cleared, and never from a GM-only map', async ({ page, world }) => {
  const NAME = 'Test shapes battle map'
  const gm = await fakeRealtime(page)
  await open(page, '/')
  const wasWorld = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  const tv = await page.context().newPage()
  try {
    const png = Buffer.from(await picture(page, 1050, 700), 'base64')
    await uploadMap(page, world, { name: `${NAME}.png`, mimeType: 'image/png', buffer: png })
    const m = (await mapNamed(page, NAME))!
    await patchRecord(page, 'maps', m.id, { visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true } })
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
    await expect.poll(() => [...gm.joined]).toContain(`realtime:table:${world.id}`)
    const shapesSent = () => gm.sent.filter((x) => x.event === 'shape')

    // The GM's fireball: a 20 ft circle (4 squares), its middle on the corner nearest the click.
    await page.locator('.map-tools').getByRole('button', { name: 'Shapes' }).click()
    const bar = page.locator('.shapes-bar')
    await expect(bar.getByLabel('Size in feet')).toHaveValue('20')
    await clickPicture(page, m, [214, 204])
    await expect(page.locator('path.map-shape')).toHaveCount(1)
    await expect.poll(() => shapesSent().length).toBe(1)
    expect(shapesSent()[0].topic).toBe(`realtime:table:${world.id}`)
    expect(shapesSent()[0].payload).toMatchObject({ mapId: m.id, kind: 'circle', at: [490, 210], size: 280, label: '20 ft', who: 'GM' })

    // A cone: where it starts, then the way it points.
    await bar.getByRole('button', { name: /Cone/ }).click()
    await clickPicture(page, m, [352, 348])
    await expect(bar).toContainText('Now click the way it points')
    await clickPicture(page, m, [560, 350])
    await expect.poll(() => shapesSent().length).toBe(2)
    expect(shapesSent()[1].payload).toMatchObject({ kind: 'cone', at: [350, 350], size: 210, label: '15 ft' })
    expect(shapesSent()[1].payload.to).toBeTruthy()

    // A player's shape arrives from the members' room, under their name.
    const members = `members:${world.id}`
    gm.say(members, 'shape', { id: 'p-shape', mapId: m.id, kind: 'square', at: [350, 525], size: 140, label: '10 ft', who: 'Wren', uid: 'u-wren' })
    await expect(bar).toContainText('Wren’s 10 ft square')
    await expect(page.locator('path.map-shape')).toHaveCount(3)

    // A phone that opens says hello, and gets every shape still up (the player's with whose it is).
    const before = gm.sent.length
    gm.say(members, 'hello', { uid: 'u-ash' })
    await expect.poll(() => gm.sent.slice(before).filter((x) => x.event === 'shapes').length).toBeGreaterThan(0)
    const up = gm.sent.slice(before).find((x) => x.event === 'shapes')!
    expect(up.topic).toBe(`realtime:table:${world.id}`)
    const listed = up.payload.shapes as { id: string; by?: { uid?: string } }[]
    expect(listed).toHaveLength(3)
    expect(listed.find((x) => x.id === 'p-shape')?.by?.uid).toBe('u-wren')

    // Only the player who placed it can clear it.
    gm.say(members, 'shape-clear', { ids: ['p-shape'], uid: 'u-ash' })
    gm.say(members, 'shape-clear', { ids: [], mapId: m.id, uid: 'u-ash' })
    await page.waitForTimeout(300)
    await expect(page.locator('path.map-shape')).toHaveCount(3)
    gm.say(members, 'shape-clear', { ids: ['p-shape'], uid: 'u-wren' })
    await expect(bar).not.toContainText('Wren’s')
    await expect(page.locator('path.map-shape')).toHaveCount(2)

    // On the table screen (a window of its own), once the map is up.
    await page.locator('.map-tools').getByRole('button', { name: 'Show players' }).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    await open(tv, `/screen/${world.slug}`)
    await expect(tv.locator('.live-map .live-picture')).toBeVisible()
    await expect(tv.locator('.live-map path.map-shape')).toHaveCount(2)
    await expect(tv.locator('.live-map .grid-lines')).toHaveCount(1)

    // Clear all: gone here, from the room and from the table screen.
    await bar.getByRole('button', { name: 'Clear all' }).click()
    await expect(page.locator('path.map-shape')).toHaveCount(0)
    await expect.poll(() => gm.sent.filter((x) => x.event === 'shape-clear' && x.payload.mapId === m.id).length).toBe(1)
    await expect(tv.locator('.live-map path.map-shape')).toHaveCount(0)

    // On a GM-only map a shape stays on the GM's screen: nothing is sent.
    await patchRecord(page, 'maps', m.id, { visibility: 'gm' })
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await page.locator('.map-tools').getByRole('button', { name: 'Shapes' }).click()
    await expect(bar).toContainText('This map is GM only')
    const sentBefore = shapesSent().length
    await clickPicture(page, m, [700, 420])
    await expect(page.locator('path.map-shape')).toHaveCount(1)
    await page.waitForTimeout(300)
    expect(shapesSent()).toHaveLength(sentBefore)
  } finally {
    await tv.close()
    await putBack(page, 'worlds', [[world.id, wasWorld]])
    await removeMap(page, NAME)
    await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('mapShapes.')).forEach((k) => sessionStorage.removeItem(k)))
  }
})
