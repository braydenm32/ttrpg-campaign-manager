import { expect, open, test, type Page, mapTool } from './fixtures'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'

/**
 * Battle maps (round 6), on a laptop:
 *  - a Dungeondraft (.dd2vtt) file uploads as a map with its squares set (the ruler counts them) and
 *    its walls and doors kept inside the fog (the doors apart), which never reaches players; the fog's Room tool then
 *    uncovers one room up to its walls and its door, and says so when the walls don't close a spot in;
 *  - Squares on an uploaded picture: a first guess, "Squares across", "Mark one square" (two corners
 *    on the map), nudging, and the lines drawn over the picture;
 *  - spell shapes: the GM's go out in the GM's room, snapped to the squares and sized in feet; a
 *    player's arrives from the members' room, only its sender can clear it, a phone that says hello
 *    gets every shape still up, the table screen draws them, Clear all clears them, and a shape on a
 *    GM-only map goes nowhere. The live rooms are pretend (lib/realtime.ts);
 *  - tokens for the fight (src/mapTokens.ts): the GM puts the live session's combatants down tap
 *    after tap from the Tokens panel (each in the middle of a square, a foe from a GM-only page as
 *    "Enemy 1", the foes hidden until shown from their cards), drags one, starts the fight, and the
 *    gold ring follows the turn; the turn order players get says which token stands for each turn,
 *    never one under the fog, and the table screen draws them.
 * Each test makes its own map and deletes it afterwards, with its pins (straight in the database).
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
  fog?: { on: boolean; imageId?: string; shapes: { id: string; mode: string; points: Point[] }[]; walls?: Point[][]; portals?: Point[][] }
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

/** Deletes the map called name, its pictures and its pins. */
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
          const tx = idb.transaction(['maps', 'assets', 'pins'], 'readwrite')
          tx.objectStore('maps').delete(id)
          for (const a of assets) tx.objectStore('assets').delete(a)
          // (its pins and tokens with it)
          const pins = tx.objectStore('pins')
          const all = pins.getAll()
          all.onsuccess = () => {
            for (const p of all.result as { id: string; mapId: string }[]) if (p.mapId === id) pins.delete(p.id)
          }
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
  // the map's name is asked first, starting from the file's (JOURNEYS-17)
  await expect(page.getByRole('dialog').getByLabel('Map name')).toHaveValue(file.name.replace(/\.[^.]+$/, ''))
  await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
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
    // The walls, and apart from them the door (so it can be opened), are kept in the fog, which player_view never sends; the fog itself is still off.
    expect(m.fog?.on).toBe(false)
    expect(m.fog?.walls).toHaveLength(2)
    expect(m.fog?.portals).toEqual([
      [
        [525, 350],
        [455, 350],
      ],
    ])
    expect((m as unknown as Record<string, unknown>).walls).toBeUndefined()

    // The ruler counts squares: four squares across is 20 ft.
    await (await mapTool(page, 'Ruler')).click()
    await clickPicture(page, m, [105, 455])
    await clickPicture(page, m, [385, 455])
    await expect(page.locator('.measure-bar')).toContainText('20 ft')
    await expect(page.locator('.measure-bar')).toContainText('20 ft · 4 squares')
    await (await mapTool(page, 'Ruler')).click()

    // Fog on: Room uncovers the left room only, up to its walls and the closed door.
    await (await mapTool(page, 'What players see')).click()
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

    // Remove fog keeps the walls and the door, so Room works again when fog goes back on.
    await page.locator('.fog-bar').getByRole('button', { name: 'Remove fog' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Remove fog' }).click()
    await expect.poll(async () => (await mapNamed(page, NAME))?.fog?.on).toBe(false)
    expect((await mapNamed(page, NAME))!.fog!.walls).toHaveLength(2)
    expect((await mapNamed(page, NAME))!.fog!.portals).toHaveLength(1)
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
    await expect.poll(async () => (await mapNamed(page, NAME))?.grid).toMatchObject({ size: 70, x: 0, y: 0, lines: false })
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
    await expect(page.locator('.grid-lines:not(.lining-up)')).toHaveCount(0)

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
    await (await mapTool(page, 'Shapes')).click()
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
    await (await mapTool(page, 'Show this map (live)')).click()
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
    await (await mapTool(page, 'Shapes')).click()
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

test('a GM-only map shown live and then revealed to players takes its own name and id at once, so it can be drawn on', async ({ page, world }) => {
  const NAME = 'Test revealed live map'
  await fakeRealtime(page)
  await open(page, '/')
  const wasWorld = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  try {
    const png = Buffer.from(await picture(page, 700, 700), 'base64')
    await uploadMap(page, world, { name: `${NAME}.png`, mimeType: 'image/png', buffer: png })
    const m = (await mapNamed(page, NAME))!
    expect(m.visibility).toBe('gm')
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await (await mapTool(page, 'Show this map (live)')).click()
    // It's GM only: the app says so and offers to reveal it first; the picture alone is the other way (JOURNEYS-1).
    await page.getByRole('dialog', { name: /is GM only/ }).getByRole('button', { name: 'Show the picture only' }).click()
    const ask = page.getByRole('dialog', { name: 'Show this map?' })
    await expect(ask.getByRole('textbox')).toHaveValue('A map')
    await ask.getByRole('button', { name: 'Show this map (live)' }).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    const showing = async () => (await getRecord(page, 'worlds', world.id))?.showing as { mapId?: string; title?: string } | undefined
    // still GM only: no id and no name go out, and Draw waits
    await page.waitForTimeout(500)
    expect(await showing()).toMatchObject({ title: 'A map' })
    expect((await showing())?.mapId).toBeUndefined()
    await (await mapTool(page, 'Draw')).click()
    await expect(page.getByText('Drawings are for a map you’re showing players')).toBeVisible()
    // revealed while it is up: the showing follows at once
    // (written straight into the database, which the open page doesn't hear: so the page is opened again)
    await patchRecord(page, 'maps', m.id, { visibility: 'players' })
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await expect.poll(showing).toMatchObject({ mapId: m.id, title: NAME })
    await (await mapTool(page, 'Draw')).click()
    await expect(page.getByText('Drawings are for a map you’re showing players')).toHaveCount(0)
  } finally {
    await putBack(page, 'worlds', [[world.id, wasWorld]])
    await removeMap(page, NAME)
  }
})

test('tokens for the fight: put down tap after tap, dragged, a ring for whose turn it is, and only uncovered ones for players', async ({ page, world }) => {
  const NAME = 'Test fighters battle map'
  const gm = await fakeRealtime(page)
  const real = (e: { template?: boolean }) => e.template !== true
  const pc = world.dump.entities.find((e) => e.type === 'pc' && e.visibility === 'players' && real(e))!
  const secret = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'gm' && real(e))!
  const sessions = world.dump.sessions as unknown as (Row & { number: number; playedAt?: number; lectern?: object })[]
  const session = [...sessions].sort((a, b) => b.number - a.number).find((s) => !s.playedAt) ?? sessions[0]
  await open(page, '/')
  const wasWorld = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  const was = (await getRecord(page, 'sessions', session.id))!
  const tv = await page.context().newPage()
  try {
    const lectern = { sceneText: '', presentIds: [], rolls: [], timers: [], ...(was.lectern as object | undefined) }
    const fight = {
      round: 0,
      combatants: [
        { id: 'c-pc', name: pc.name, init: 18, side: 'pc', conditions: [], entityId: pc.id },
        { id: 'c-secret', name: secret.name, init: 15, side: 'foe', conditions: [], entityId: secret.id },
        { id: 'c-gob', name: 'Goblin', init: 9, side: 'foe', conditions: [] },
      ],
    }
    await patchRecord(page, 'sessions', session.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...lectern, combat: fight } })
    await page.evaluate(({ w, s }) => sessionStorage.setItem(`codex.liveSession.${w}`, s), { w: world.id, s: session.id })
    const png = Buffer.from(await picture(page, 1050, 700), 'base64')
    await uploadMap(page, world, { name: `${NAME}.png`, mimeType: 'image/png', buffer: png })
    const m = (await mapNamed(page, NAME))!
    await patchRecord(page, 'maps', m.id, { visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true } })
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()

    // The Tokens tool, zoomed out a step so the whole picture is in view beside its panel.
    await (await mapTool(page, 'Tokens')).click()
    const panel = page.locator('.tokens-panel')
    const bar = page.locator('.tokens-bar')
    const wide = async () => (await page.locator('.leaflet-image-layer').first().boundingBox())!.width
    const before = await wide()
    await page.locator('.leaflet-control-zoom-out').click()
    await expect.poll(wide).toBeLessThan(before * 0.7)
    await page.waitForTimeout(300)

    // Tonight's combatants: the first picked goes down where the map is clicked, and the next is picked for the next click.
    await panel.getByRole('button', { name: 'Add a token' }).click()
    const chips = panel.getByRole('group', { name: 'Combatants not on the map' })
    await chips.getByRole('button', { name: pc.name }).click()
    await clickPicture(page, m, [100, 100])
    await expect(chips.getByRole('button', { pressed: true })).toContainText(secret.name)
    await clickPicture(page, m, [330, 300])
    await expect(chips.getByRole('button', { pressed: true })).toContainText('Goblin')
    await clickPicture(page, m, [500, 90])
    await expect(page.locator('.map-token')).toHaveCount(3)
    await expect(chips).toHaveCount(0)
    type Token = { id: string; mapId: string; label: string; visibility: string; position: Point; token?: { fighter?: string } }
    const tokens = async () => {
      const all = await page.evaluate(
        () =>
          new Promise<unknown[]>((resolve, reject) => {
            const req = indexedDB.open('ttrpg-campaign-manager')
            req.onerror = () => reject(req.error)
            req.onsuccess = () => {
              const got = req.result.transaction('pins', 'readonly').objectStore('pins').getAll()
              got.onsuccess = () => {
                req.result.close()
                resolve(got.result)
              }
            }
          }),
      )
      return (all as Token[]).filter((p) => p.mapId === m.id && p.token)
    }
    const byFighter = async () => Object.fromEntries((await tokens()).map((t) => [t.token!.fighter, { label: t.label, at: t.position, visibility: t.visibility }]))
    // In the middle of the square clicked (map points count up from the bottom); the GM-only foe as "Enemy 1"; the foes start hidden.
    await expect.poll(byFighter).toEqual({
      'c-pc': { label: pc.name, at: [595, 105], visibility: 'players' },
      'c-secret': { label: 'Enemy 1', at: [385, 315], visibility: 'gm' },
      'c-gob': { label: 'Goblin', at: [595, 525], visibility: 'gm' },
    })
    // Where they stand is on the tokens now, never on the combatants.
    expect(JSON.stringify((await getRecord(page, 'sessions', session.id))!.lectern)).not.toContain('"spot"')

    // Drag the goblin two squares down: it lands in the middle of that square.
    const from = await onScreen(page, m, [525, 105])
    const to = await onScreen(page, m, [530, 250])
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 8 })
    await page.mouse.up()
    await expect.poll(async () => (await byFighter())['c-gob']?.at).toEqual([455, 525])

    // The two foes shown to players, from their cards.
    for (const name of [secret.name, 'Goblin']) {
      await panel.locator('.token-row').filter({ hasText: name }).getByRole('button').click()
      const box = panel.locator('.token-card').getByRole('checkbox', { name: 'Hidden from players' })
      await expect(box).toBeChecked()
      // (a click: the box follows the saved token a moment later)
      await box.click()
      await expect(box).not.toBeChecked()
    }
    await expect.poll(async () => (await tokens()).filter((t) => t.visibility === 'players').length).toBe(3)
    await expect(page.locator('.map-token.hidden')).toHaveCount(0)

    // No ring before the fight starts; then it goes round with the turns.
    await expect(page.locator('.map-token.active')).toHaveCount(0)
    await bar.getByRole('button', { name: 'Start the fight' }).click()
    await expect(page.locator('.map-token.active')).toHaveCount(1)
    // (a player character goes by their first name under the token)
    await expect(page.locator('.map-token.active .map-token-name')).toHaveText(pc.name.split(' ')[0])
    await bar.getByRole('button', { name: 'Next turn →' }).click()
    await expect(bar).toContainText(`${secret.name}’s turn`)
    await expect(page.locator('.map-token.active .map-token-name')).toHaveText(secret.name)

    // What players are sent: which token stands for each turn (the map is theirs to see), the GM-only foe as "Enemy 1".
    const ids = Object.fromEntries((await tokens()).map((t) => [t.token!.fighter, t.id]))
    const lastTable = () => gm.sent.filter((x) => x.event === 'table' && x.topic === `realtime:table:${world.id}`).at(-1)?.payload as { combat?: { order: { name: string; tokens?: string[]; spot?: object }[] } } | undefined
    await expect.poll(() => lastTable()?.combat?.order.map((t) => [t.name, t.tokens ?? null])).toEqual([
      [pc.name, [ids['c-pc']]],
      ['Enemy 1', [ids['c-secret']]],
      ['Goblin', [ids['c-gob']]],
    ])
    expect(JSON.stringify(lastTable())).not.toContain(secret.name)
    expect(JSON.stringify(lastTable())).not.toContain('"spot"')

    // The table screen draws them, ring and all.
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    await open(tv, `/screen/${world.slug}`)
    await expect(tv.locator('.live-map .map-token')).toHaveCount(3)
    await expect(tv.locator('.live-map .map-token.active .map-token-name')).toHaveText('Enemy 1')
    expect(await tv.locator('.players-screen').innerHTML()).not.toContain(secret.name)

    // Under the fog (only the left third uncovered), a token isn't sent, and the foe it stands for is
    // out of the turn order players get until they can see it (tests/turn-order-secrets.spec.ts).
    await patchRecord(page, 'maps', m.id, { fog: { on: true, shapes: [{ id: 'f1', mode: 'reveal', points: [[0, 0], [0, 250], [700, 250], [700, 0]] }] } })
    await open(page, `/w/${world.slug}/maps/${m.id}`)
    await expect.poll(() => lastTable()?.combat?.order.map((t) => [t.name, t.tokens ?? null])).toEqual([[pc.name, [ids['c-pc']]]])
    await open(tv, `/screen/${world.slug}`)
    await expect(tv.locator('.live-map .map-token')).toHaveCount(1)
    // The GM still sees all three.
    await expect(page.locator('.map-token')).toHaveCount(3)
  } finally {
    await tv.close()
    await page.evaluate((w) => sessionStorage.removeItem(`codex.liveSession.${w}`), world.id)
    await putBack(page, 'sessions', [[session.id, was]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
    await removeMap(page, NAME)
  }
})
