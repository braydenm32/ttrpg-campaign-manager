import { readdirSync, readFileSync } from 'node:fs'
import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, open, test, mapTool } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { makePlayerCopy } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'
import type { World } from './lib/world'
import type { MapFog, MapLight, Pin, WorldMap } from '../src/db'
import { carriedLooksOf, colourOf, LIGHT_COLOURS, lightForSight, lightName, lookOf, withCarriedLook } from '../src/lightColour'
import { allLights, carriedTo, flameOver, lightKey, lightOf, litAt, wavering, type Segment } from '../src/mapLight'
import { darkFeetOf, darkvisionOf, eyeAt, sightOf } from '../src/mapSight'
import { inputsKey } from '../src/sightNow'

/**
 * Coloured light, flicker and seeing in the dark without colour (the owner's un-parked ideas), on a laptop.
 *
 * Without a browser: a light's name says its colour, a colour or a flicker from anywhere is read with
 * care, neither changes what is seen or has it worked out again, the players' picture is asked for again
 * for a colour and never for a flicker, and the wavering edge only ever darkens.
 *
 * In the app: the colour is painted on players' picture and Undo brings the very same picture back; a
 * flicker writes nothing, sends nothing and stands still where the device asks for less motion; ground
 * seen only in the dark has no colour; and what the GM keeps (a light's own name, how far a foe sees in
 * the dark) is in nothing players are sent.
 */

test.skip(({ device }) => device !== 'laptop', 'the light tools are GM work at the table')

type XY = [number, number]
const H = 700
/** A picture point as a map point [y up, x]. */
const pt = ([x, y]: XY): XY => [H - y, x]
const token = (id: string, side: 'pc' | 'ally' | 'foe', at: XY, more: Partial<Pin> = {}) => ({ id, kind: 'point', position: pt(at), visibility: 'players', token: { side }, ...more }) as Pin & { position: XY }

test.describe('without a browser', () => {
  const plain: MapLight = { level: 'dark', lights: [{ id: 'a', kind: 'torch', at: [300, 300], bright: 100, dim: 100 }], party: { kind: 'lantern', bright: 50, dim: 50 }, carried: { p: 'candle' } }
  const looks: MapLight = {
    ...plain,
    lights: [{ ...plain.lights[0], colour: 'forge', flicker: true }],
    party: { ...plain.party!, colour: '#8844cc', flicker: true },
    carriedLook: { p: { colour: 'moon', flicker: true } },
  }
  const map = (light: MapLight) => ({ id: 'm', worldId: 'w', name: 'm', imageId: 'i', width: 700, height: H, visibility: 'players', createdAt: 1, grid: { size: 70, x: 0, y: 0, lines: true }, fog: { on: true, shapes: [], uncover: 'party', light } }) as WorldMap

  test('a light’s name says its colour in words; a colour or flicker that makes no sense is plain and steady', () => {
    expect(lightName('Torch', {})).toBe('Torch')
    expect(lightName('Torch', { colour: 'forge' })).toBe('Torch, forge red')
    expect(lightName('Campfire', { colour: 'green', flicker: true })).toBe('Campfire, sickly green, flickering')
    expect(lightName('Torch', { colour: '#8844cc' })).toBe('Torch, purple')
    expect(lightName('Torch', { colour: '#ffffff' })).toBe('Torch, white')
    for (const bad of [undefined, null, 4, '', 'plain', 'toString', '__proto__', 'red;background:url(x)', '#12345', '#1234567', 'url(#a)']) expect(colourOf(bad), String(bad)).toBeUndefined()
    expect(colourOf('#AABBCC')).toBe('#aabbcc')
    expect(lookOf({ colour: 'nope', flicker: 'yes' })).toEqual({})
    expect(lookOf(null)).toEqual({})
  })

  test('what a carried light looks like: only for tokens still on the map, read with care, and it comes along when a backup gives the pins new ids', () => {
    expect([...carriedLooksOf({ carriedLook: { a: { colour: 'moon' }, b: {}, c: null, d: { flicker: true } } as never })]).toEqual([['a', { colour: 'moon' }], ['d', { flicker: true }]])
    for (const bad of [undefined, null, [], 'x', 7]) expect(carriedLooksOf({ carriedLook: bad as never }).size).toBe(0)
    const alive = (id: string) => id !== 'gone'
    expect(withCarriedLook({ carriedLook: { a: { colour: 'moon' }, gone: { flicker: true } } }, 'b', { colour: 'forge' }, alive)).toEqual({ a: { colour: 'moon' }, b: { colour: 'forge' } })
    expect(withCarriedLook({ carriedLook: { a: { colour: 'moon' } } }, 'a', {}, alive)).toBeUndefined()
    expect(carriedTo(looks, (id) => `new-${id}`)).toMatchObject({ carried: { 'new-p': 'candle' }, carriedLook: { 'new-p': { colour: 'moon', flicker: true } } })
  })

  test('neither a colour nor a flicker changes what is seen, or has it worked out again', () => {
    expect(lightForSight(plain)).toEqual(plain)
    expect(JSON.stringify(lightForSight(plain))).toBe(JSON.stringify(plain))
    expect(lightForSight(looks)).toEqual(plain)
    const pins = [token('w', 'pc', [100, 100]), token('p', 'ally', [500, 500]), { ...token('party', 'pc', [400, 200]), token: undefined, party: true } as Pin]
    const feet = new Map([['w', 60]])
    expect(inputsKey(map(looks), pins, feet)).toBe(inputsKey(map(plain), pins, feet))
    // the same reach, point for point
    const reach = (light: MapLight) => allLights({ height: H }, light, [300, 500]).map(({ x, y, bright, dim }) => ({ x, y, bright, dim }))
    expect(reach(looks)).toEqual(reach(plain))
    const walls: Segment[] = [[350, 0, 350, 700]]
    const a = litAt(allLights({ height: H }, plain, [300, 500]), walls)
    const b = litAt(allLights({ height: H }, looks, [300, 500]), walls)
    for (let x = 5; x < 700; x += 15) for (let y = 5; y < 700; y += 15) if (a(x, y) !== b(x, y)) throw new Error(`(${x}, ${y}) differs`)
  })

  test('players’ picture is made again for a colour, never for a flicker, and a map with neither keeps the picture it has', () => {
    const key = (light: MapLight) => lightKey(light, [300, 500], 'walls')
    const steady = (l: MapLight): MapLight => ({ ...l, lights: l.lights.map(({ flicker: _f, ...x }) => x), party: { ...l.party!, flicker: undefined } })
    // (the key the version before made for this light, worked out as it did)
    const text = JSON.stringify(['dark', [[[300, 300], 100, 100]], [50, 50, [300, 500]], 'walls'])
    let h = 0
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0
    expect(key(plain)).toBe(`L${h}`)
    expect(key({ ...plain, lights: plain.lights.map((l) => ({ ...l, flicker: true as const })) })).toBe(key(plain))
    expect(key(looks)).not.toBe(key(plain))
    expect(key(steady(looks))).toBe(key(looks))
  })

  test('the wavering edge only ever darkens lit ground: never lighter than the painted dark, never darker than the moment it shows, and nothing round a steady light', () => {
    const two = [{ x: 1, y: 1, bright: 10, dim: 10 }, { x: 5, y: 5, bright: 10, dim: 10, flicker: true as const }]
    for (let lean = 0; lean < 3; lean++) {
      const [still, flame] = wavering(two, lean)
      expect(still).toBe(two[0])
      // drawn in and leaning, still inside the reach it had
      expect(flame.waver!.k * 20 + Math.hypot(flame.waver!.dx, flame.waver!.dy)).toBeLessThanOrEqual(20)
      expect(flame).toMatchObject({ x: 5, y: 5, bright: 10, dim: 10 })
    }
    for (const strength of [1, 0.55])
      for (const [was, now] of [[0, 0], [0, 128], [128, 0], [128, 255], [255, 255], [255, 0], [40, 90]]) {
        const over = new Uint8ClampedArray([9, 9, 9, now])
        flameOver(new Uint8ClampedArray([9, 9, 9, was]), over, strength)
        const light = (a: number) => 1 - (a / 255) * strength
        if (now <= was) expect(over[3], `${was} to ${now}`).toBe(0)
        // all three laid at full come to the moment and no darker (to the nearest of 255 steps each)
        else expect(Math.abs(light(was) * (1 - over[3] / 255) ** 3 - light(now)), `${was} to ${now}`).toBeLessThan(0.012)
      }
  })

  test('how far a page says someone sees in the dark: a Darkvision detail first, else the number after “darkvision” in Senses; and a character with none sees none of the ground another one does', () => {
    const page = (...fields: [string, string][]) => ({ fields: fields.map(([key, value]) => ({ key, value })) })
    expect(darkvisionOf(page(['Senses', 'blindsight 10 ft., darkvision 120 ft., passive Perception 14']))).toBe(120)
    expect(darkvisionOf(page(['Senses', 'darkvision, low-light vision']))).toBeUndefined()
    expect(darkvisionOf(page(['Senses', 'passive Perception 14']))).toBeUndefined()
    expect(darkvisionOf(page(['Senses', 'darkvision 120 ft.'], ['Darkvision', '60 ft.']))).toBe(60)
    expect(darkFeetOf({ foe: 0 }, 'foe', page(['Senses', 'darkvision 60 ft.']))).toBe(0)
    // Two characters on one dark map, a wall between them and part of the room: each by their own eyes.
    const walls: Segment[] = [[400, -100, 400, 800]]
    const none = () => false
    const elf = sightOf([eyeAt(token('elf', 'pc', [200, 350]), H, 150)], walls, 1000, none)
    const human = sightOf([eyeAt(token('human', 'pc', [250, 350]), H, 0)], walls, 1000, none)
    expect([elf(300, 350), elf(200, 220), elf(200, 180), elf(420, 350)]).toEqual([true, true, false, false])
    expect([human(300, 350), human(200, 350)]).toEqual([false, false])
  })
})

// ---------- in the app ----------

/** A battle map drawn here, 10 × 10 squares of 70 px (5 ft): a wall across picture y 280 with a shut door in it, and a short wall down x 350. */
const ROOMS = {
  background: 'stone',
  grid: 'square',
  gridSize: 70,
  scene: 'battle',
  style: 'classic',
  outside: 'ground',
  groundBase: 'stone',
  ground: [],
  shapes: [
    { id: 'test-wall-across', kind: 'line', style: 'wall', points: [[0, 280], [700, 280]], smooth: false },
    { id: 'test-wall-down', kind: 'line', style: 'wall', points: [[350, 280], [350, 490]], smooth: false },
    { id: 'test-door', kind: 'asset', asset: 'dg-door', variant: 0, at: [175, 280], size: 70, seed: 1, turn: 0 },
  ],
}


/** A plain picture w × h with squares drawn on, made in the page, as a PNG. */
const plainPicture = (p: Page, w: number, h: number) =>
  p.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#b8a888'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#3a3026'
      for (let x = 0; x <= w; x += 70) ctx.strokeRect(x, 0, 70, h)
      for (let y = 0; y <= h; y += 70) ctx.strokeRect(0, y, w, 70)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    },
    [w, h],
  )

/** Everything in a store of the app's database, read in the page. */
const readAll = <T,>(p: Page, store: string) =>
  p.evaluate(
    (store) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction(store, 'readonly').objectStore(store).getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve(all.result)
          }
        }
      }),
    store,
  ) as Promise<T[]>

/** Everything the page has sent in its live rooms, as text. */
const said = (gm: { sent: { event: string; payload: unknown }[] }) => JSON.stringify(gm.sent)

/** What the GM hides here: a light's own name (kept from a file or another program) and its id, a foe's page, and its number. */
const SECRETS = ['XSECRETX', 'tokenDark', 'carriedLook', 'flicker', '"forge"', '"moon"', '#8844cc', 'darkvision', '7777']

/** The GM's side: a new world with a pretend cloud and live rooms, a dark map with Wren (a character) and a foe on it, shown to players. */
async function gmMap(browser: Browser, name: string, light: MapLight, more: Partial<MapFog> = {}) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  await fakeCloud(context, state)
  const page = await context.newPage()
  const gm = await fakeRealtime(page)
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  const w = new URL(page.url()).pathname.match(/^\/w\/[^/]+/)![0]
  const worldRow = (await readAll<Row>(page, 'worlds'))[0]
  const wid = worldRow.id as string
  state.worldId = wid
  const now = Date.now()
  const pageRow = (x: Row) => ({ worldId: wid, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now, ...x })
  await putRows(page, 'entities', [
    pageRow({ id: 'test-wren', type: 'pc', name: 'Wren', fields: [{ key: 'Darkvision', value: '15 ft.' }] }),
    pageRow({ id: 'test-lurker', type: 'npc', name: 'XSECRETX Lurker', visibility: 'gm', fields: [{ key: 'Senses', value: 'darkvision 10 ft., XSECRETX' }] }),
  ])
  await putRows(page, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
  await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
  await open(page, `${w}/maps`)
  await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${name}.png`, mimeType: 'image/png', buffer: Buffer.from(await plainPicture(page, 700, 700), 'base64') })
  await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
  await page.waitForURL(/\/maps\/[^/]+$/)
  const mapId = (await readAll<Row & { name: string }>(page, 'maps')).find((m) => m.name === name)!.id as string
  const all = { id: 'light:all', mode: 'reveal', points: [[0, 0], [0, 700], [700, 700], [700, 0]] }
  await patchRecord(page, 'maps', mapId, { visibility: 'players', drawing: ROOMS, fog: { on: true, shapes: [all], light, ...more } })
  await putRows(page, 'pins', [
    { id: 'test-t-wren', label: 'Wren', position: pt([105, 455]), token: { side: 'pc' }, entityId: 'test-wren' },
    { id: 'test-t-foe', label: 'Shape', position: pt([245, 595]), token: { side: 'foe' }, entityId: 'test-lurker' },
  ].map((x) => ({ worldId: wid, mapId, kind: 'point', color: '#4fc3f7', visibility: 'players', note: '', ...x })))
  await open(page, `${w}/maps/${mapId}`)
  const fog = async () => (await getRecord(page, 'maps', mapId))!.fog as MapFog & { light: MapLight }
  /** The players' picture, once it has been made since `after`: which one it is, its version and its bytes' fingerprint. */
  const picture = async (after = 0) => {
    const row = async () => {
      const f = await fog()
      return f?.imageId && f.renderedFrom ? ((await getRecord(page, 'assets', f.imageId)) as (Row & { updatedAt?: number }) | undefined) : undefined
    }
    await expect.poll(async () => ((await row())?.updatedAt ?? 0) > after, { timeout: 30_000 }).toBe(true)
    const a = (await row())!
    return { id: a.id as string, version: a.updatedAt!, ...(await bytesOf(page, a.id as string)) }
  }
  return { context, page, gm, w, wid, mapId, fog, picture, state }
}

/** The fingerprint of a stored picture's bytes. */
const bytesOf = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      new Promise<{ hash: string }>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const get = req.result.transaction('assets', 'readonly').objectStore('assets').get(id)
          get.onsuccess = async () => {
            req.result.close()
            const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await (get.result as { blob: Blob }).blob.arrayBuffer()))
            resolve({ hash: [...d].map((b) => b.toString(16).padStart(2, '0')).join('') })
          }
        }
      }),
    id,
  )

/** The colour of a stored picture round picture pixel (x, y) of a 700-wide map, on average. */
const colourAt = (page: Page, id: string, [x, y]: XY) =>
  page.evaluate(
    ({ id, x, y }) =>
      new Promise<{ r: number; g: number; b: number; light: number }>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const get = req.result.transaction('assets', 'readonly').objectStore('assets').get(id)
          get.onsuccess = async () => {
            req.result.close()
            const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
            const k = bmp.width / 700
            const c = document.createElement('canvas')
            c.width = c.height = 16
            const ctx = c.getContext('2d')!
            ctx.drawImage(bmp, (x - 8) * k, (y - 8) * k, 16 * k, 16 * k, 0, 0, 16, 16)
            const d = ctx.getImageData(0, 0, 16, 16).data
            const sum = [0, 1, 2].map((o) => d.reduce((t, v, i) => (i % 4 === o ? t + v : t), 0) / 256)
            resolve({ r: sum[0], g: sum[1], b: sum[2], light: (sum[0] + sum[1] + sum[2]) / 3 })
          }
        }
      }),
    { id, x, y },
  )

/** A torch with 20 ft (280 px) of light round picture point (500, 420), with a name of its own nobody but the GM may read. */
const TORCH = { id: 'XSECRETX-lamp', name: 'XSECRETX lamp', kind: 'torch', at: pt([525, 455]), bright: 105, dim: 105 } as MapLight['lights'][number]
/** In the torch's bright light; in the room but out of any light; a corner no one is near. */
const LIT: XY = [525, 430]
const UNLIT: XY = [35, 665]

test('in the app: a light’s colour tints players’ picture, says so in words, and Undo brings the very same picture back; a flicker writes, sends and shows nothing to players, and stands still when asked', async ({ browser }) => {
  test.setTimeout(240_000)
  let context: BrowserContext | undefined
  try {
    const it = await gmMap(browser, 'Test coloured light', { level: 'dark', lights: [TORCH] })
    context = it.context
    const { page, gm, fog, picture, mapId } = it
    const first = await picture()
    const plainLit = await colourAt(page, first.id, LIT)
    const plainDark = await colourAt(page, first.id, UNLIT)
    expect(plainLit.light).toBeGreaterThan(100)
    expect(plainDark.light).toBeLessThan(25)
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()

    // Its colour, from the row under the light picked on the map.
    await (await mapTool(page, 'What players see')).click()
    const bar = page.locator('.light-bar')
    const mark = page.locator('.leaflet-marker-icon:has(.light-marker)')
    await expect(mark).toHaveAccessibleName(/^Torch/)
    await mark.click()
    await expect(bar).toContainText('Picked: Torch')
    const colour = bar.getByRole('combobox', { name: 'Colour of the picked light' })
    await expect(colour.locator('option')).toHaveText(['Plain', 'Warm', 'Candle', 'Moon', 'Sickly green', 'Arcane blue', 'Forge red', 'More: your own…'])
    await colour.selectOption('forge')
    // Kept with the light, in the fog, the rest of the light as it was.
    await expect.poll(async () => (await fog()).light.lights).toEqual([{ ...TORCH, colour: 'forge' }])
    await expect(bar).toContainText('Picked: Torch, forge red')
    await expect(mark).toHaveAccessibleName(/^Torch, forge red/)
    const red = await picture(first.version)
    const litRed = await colourAt(page, red.id, LIT)
    expect(litRed.r - litRed.b).toBeGreaterThan(plainLit.r - plainLit.b + 25)
    // Still readable, and the dark is as dark: the colour shows nothing the light alone didn't.
    expect(litRed.light).toBeGreaterThan(plainLit.light * 0.6)
    expect(litRed.light).toBeLessThanOrEqual(plainLit.light + 2)
    expect((await colourAt(page, red.id, UNLIT)).light).toBeLessThanOrEqual(plainDark.light + 1)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/light-colour-gm.png` })

    // Undo takes back only the colour (a flicker ticked since stays), and the picture is the very same as before.
    const flicker = bar.getByRole('checkbox', { name: 'Flicker: the picked light' })
    await expect(page.locator('.flame-edge')).toHaveCount(0)
    const undo = page.locator('.undo-toast').filter({ hasText: 'The torch is forge red now.' }).getByRole('button', { name: 'Undo' })
    await expect(undo).toBeVisible()
    await undo.click()
    await expect.poll(async () => (await fog()).light.lights).toEqual([TORCH])
    const back = await picture(red.version)
    expect(back.hash).toBe(first.hash)

    // A flicker: three soft edges over the GM's map; the picture, its key and the map's record stay, and nothing goes out.
    const nudges = () => gm.sent.filter((x) => x.event === 'changed').length
    const before = nudges()
    await flicker.click()
    await expect.poll(async () => (await fog()).light.lights).toEqual([{ ...TORCH, flicker: true }])
    await expect(bar).toContainText('Picked: Torch, flickering')
    await expect(page.locator('.flame-edge')).toHaveCount(3)
    // (the tick is saved to the GM's own cloud as any change is, with the usual empty "something changed" after it; then quiet)
    await expect.poll(nudges, { timeout: 20_000 }).toBeGreaterThan(before)
    await page.waitForTimeout(2500)
    const kept = JSON.stringify(await getRecord(page, 'maps', mapId))
    const sent = gm.sent.length
    const cloud = it.state.writes.length
    const faint = () => page.locator('.flame-edge').evaluateAll((all) => all.map((e) => getComputedStyle(e).opacity).join())
    const seen = new Set<string>()
    for (let i = 0; i < 12; i++) {
      seen.add(await faint())
      await page.waitForTimeout(250)
    }
    expect(seen.size, 'the edge wavers').toBeGreaterThan(3)
    expect(JSON.stringify(await getRecord(page, 'maps', mapId))).toBe(kept)
    expect((await picture()).version).toBe(back.version)
    expect(gm.sent.slice(sent).map((x) => JSON.stringify([x.event, x.payload]))).toEqual([])
    expect(it.state.writes.length).toBe(cloud)

    // Off on this device alone: nothing in the world changes. And still wherever the device asks for less motion.
    await bar.getByRole('checkbox', { name: 'Show flicker on this device' }).uncheck()
    await expect(page.locator('.flame-edge')).toHaveCount(0)
    expect(JSON.stringify(await getRecord(page, 'maps', mapId))).toBe(kept)
    expect(await page.evaluate(() => localStorage.getItem('maps.flicker'))).toBe('off')
    await bar.getByRole('checkbox', { name: 'Show flicker on this device' }).check()
    await expect(page.locator('.flame-edge')).toHaveCount(3)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(page.locator('.flame-edge')).toHaveCount(0)
    await expect(bar).toContainText('This device asks for less motion, so flames stand still on it.')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(page.locator('.flame-edge')).toHaveCount(3)

    // Two quick changes on one light both stay; a colour of the GM's own is kept as it is and named in words.
    await colour.selectOption('moon')
    await flicker.click()
    await expect.poll(async () => (await fog()).light.lights).toEqual([{ ...TORCH, colour: 'moon' }])
    await colour.selectOption('own')
    await bar.getByLabel('Your own colour for the picked light').evaluate((el: HTMLInputElement) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '#8844cc')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect.poll(async () => (await fog()).light.lights[0].colour).toBe('#8844cc')
    await expect(bar).toContainText('Picked: Torch, purple')

    // Nothing of it in what went out live.
    const out = said(gm)
    expect(out).toContain('test-t-wren')
    for (const s of SECRETS) expect(out, s).not.toContain(s)
  } finally {
    await context?.close()
  }
})

test('in the app: the writing on a lit map stays readable, 4.5 to 1 or more, in every named colour, on a pale map and on a dark one', async ({ page, world }) => {
  test.setTimeout(240_000)
  // Where the example maps write a name inside a light's bright ring: [left, top, right, bottom] in picture pixels.
  const MAPS = [
    { name: 'Vael Ardith', names: { 'The Ashenreach': [905, 345, 1085, 368], 'to Qal Merrow': [178, 893, 258, 913], 'Bight of Cowl': [628, 917, 697, 933] } },
    { name: 'The Lip of the Rent', names: { 'the Rent': [1218, 678, 1330, 715] } },
  ] as const
  await open(page, `/w/${world.slug}`)
  const measured: string[] = []
  for (const { name, names } of MAPS) {
    const was = (await readAll<Row & { name: string; worldId: string; width: number; height: number; fog?: MapFog }>(page, 'maps')).find((m) => m.name === name && m.worldId === world.id)!
    const [w, h] = [was.width / 4, was.height / 2]
    let picture: string | undefined
    let before = 0
    try {
      for (const colour of [undefined, ...Object.keys(LIGHT_COLOURS)]) {
        const lights = [...Array(8)].map((_, i) => ({ id: `l${i}`, kind: 'torch', at: [was.height - h * (Math.floor(i / 4) + 0.5), w * ((i % 4) + 0.5)], bright: w * 0.3, dim: w * 0.24, ...(colour ? { colour } : {}) }))
        const whole = [[0, 0], [0, was.width], [was.height, was.width], [was.height, 0]]
        await patchRecord(page, 'maps', was.id, { fog: { on: true, imageId: picture, shapes: [{ id: 'light:all', mode: 'reveal', points: whole }], light: { level: 'dark', lights } } })
        await open(page, `/w/${world.slug}/maps/${was.id}`)
        const made = async () => {
          const id = ((await getRecord(page, 'maps', was.id)) as { fog?: MapFog } | undefined)?.fog?.imageId
          return id ? ((await getRecord(page, 'assets', id)) as (Row & { updatedAt?: number }) | undefined) : undefined
        }
        await expect.poll(async () => (await made())?.updatedAt ?? 0, { timeout: 30_000 }).toBeGreaterThan(before)
        const a = (await made())!
        picture = a.id
        before = a.updatedAt!
        // Each name: its ink (the darkest twenty-fifth of its box) on the ground round it, as WCAG counts contrast.
        const contrast = await page.evaluate(
          ({ id, names, W }) =>
            new Promise<Record<string, number>>((resolve) => {
              const req = indexedDB.open('ttrpg-campaign-manager')
              req.onsuccess = () => {
                const get = req.result.transaction('assets').objectStore('assets').get(id)
                get.onsuccess = async () => {
                  req.result.close()
                  const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
                  const k = bmp.width / W
                  const c = document.createElement('canvas')
                  c.width = bmp.width
                  c.height = bmp.height
                  const g = c.getContext('2d')!
                  g.drawImage(bmp, 0, 0)
                  const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
                  resolve(
                    Object.fromEntries(
                      Object.entries(names).map(([n, [x0, y0, x1, y1]]) => {
                        const d = g.getImageData(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k).data
                        const l: number[] = []
                        for (let i = 0; i < d.length; i += 4) l.push(0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]))
                        l.sort((a, b) => a - b)
                        return [n, (l[l.length >> 1] + 0.05) / (l[Math.floor(l.length * 0.04)] + 0.05)]
                      }),
                    ),
                  )
                }
              }
            }),
          { id: a.id, names: names as unknown as Record<string, number[]>, W: was.width },
        )
        for (const [n, c] of Object.entries(contrast)) {
          measured.push(`${n}, ${colour ?? 'plain'}: ${c.toFixed(2)}`)
          expect.soft(c, `“${n}” in ${colour ?? 'plain'} light`).toBeGreaterThanOrEqual(4.5)
        }
      }
    } finally {
      await open(page, '/')
      await putBack(page, 'maps', [[was.id, was]])
      if (picture && picture !== was.fog?.imageId) await putBack(page, 'assets', [[picture, null]])
    }
  }
  test.info().annotations.push({ type: 'measured', description: measured.join('; ') })
  if (process.env.SHOTS_DIR) console.log(measured.join('\n'))
})

test('in the app: ground a character sees only in the dark is dim and has no colour, lit ground keeps its own; a foe’s number and its page stay with the GM, in every copy players get', async ({ browser }) => {
  test.setTimeout(240_000)
  let context: BrowserContext | undefined
  try {
    const it = await gmMap(browser, 'Test sees in the dark', { level: 'dark', lights: [{ ...TORCH, colour: 'moon', flicker: true }], carried: { 'test-t-foe': 'candle' }, carriedLook: { 'test-t-foe': { colour: '#8844cc', flicker: true } } })
    context = it.context
    const { page, gm, fog, picture, mapId, wid } = it
    await (await mapTool(page, 'What players see')).click()
    const panel = page.locator('.players-see')
    // Who sees in the dark, in the panel: from the sheet, and it says when it counts.
    const list = panel.locator('.dark-sight')
    await expect(list.locator('summary')).toContainText('Wren 15 ft')
    await list.locator('summary b').click()
    await expect(list).toContainText('It counts once How it lifts is on Party’s view or Each their own.')
    await panel.getByRole('radio', { name: 'Party’s view' }).click()
    await expect.poll(async () => (await fog()).uncover).toBe('party')
    await expect(list).not.toContainText('It counts once')
    // Typed in the panel: 20 ft (280 px) round Wren, kept with the GM's own things.
    const box = list.getByRole('spinbutton', { name: 'How far Wren sees in the dark, in feet (empty: not at all)' })
    await box.fill('20')
    await box.press('Enter')
    const dark = async () => ((await getRecord(page, 'worlds', wid)) as Row & { gmScreen?: { tokenDark?: Record<string, number> } }).gmScreen?.tokenDark
    await expect.poll(dark).toEqual({ 'test-t-wren': 20 })
    // (past the 10 ft the foe's own candle lights)
    const NEAR: XY = [140, 420]
    let p = await picture()
    await expect.poll(async () => (p = await picture()) && (await colourAt(page, p.id, NEAR)).light, { timeout: 30_000 }).toBeGreaterThan(40)
    const near = await colourAt(page, p.id, NEAR)
    expect(near.light).toBeLessThan(130)
    // (the ground is sand: without colour its red and blue are level; the plain map's are 48 apart)
    expect(Math.abs(near.r - near.b)).toBeLessThan(4)
    const lit = await colourAt(page, p.id, LIT)
    expect(Math.abs(lit.r - lit.b)).toBeGreaterThan(12)

    // A foe: its number starts from its page's Senses, for the GM alone, with a dashed line on the GM's map.
    await (await mapTool(page, 'Tokens')).click()
    await page.locator('.token-row').filter({ hasText: 'Shape' }).first().getByRole('button').click()
    const card = page.locator('.token-card')
    const feet = card.getByRole('spinbutton', { name: /Sees in the dark/ })
    await expect(feet).toHaveValue('10')
    await expect(card).toContainText('Only you know this.')
    const line = page.locator('path[stroke-dasharray="6 7"]')
    await expect(line).not.toHaveCount(0)
    const before = await line.first().getAttribute('d')
    const was = JSON.stringify((await fog()).shapes)
    await feet.fill('77')
    await feet.press('Enter')
    await expect.poll(dark).toEqual({ 'test-t-wren': 20, 'test-t-foe': 77 })
    await expect.poll(() => line.first().getAttribute('d')).not.toBe(before)
    // (a foe's eyes uncover nothing)
    await page.waitForTimeout(1500)
    expect(JSON.stringify((await fog()).shapes)).toBe(was)
    await page.locator('.undo-toast').filter({ hasText: '“Shape” sees 77 ft in the dark.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(dark).toEqual({ 'test-t-wren': 20 })
    // A number that can be looked for: 777 ft.
    await feet.fill('777')
    await feet.press('Enter')
    await expect.poll(dark).toEqual({ 'test-t-wren': 20, 'test-t-foe': 777 })
    await expect(card.getByRole('combobox', { name: 'Colour of the light this token carries' })).toHaveValue('own')

    // Shown live: nothing of the GM's in what goes out.
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    await expect.poll(() => said(gm)).toContain('test-t-wren')
    await page.waitForTimeout(1500)
    const nothingIn = (text: string, where: string) => {
      for (const s of [...SECRETS, '777']) expect(text.includes(s), `${s} in ${where}`).toBe(false)
    }
    // (times and random ids can hold any run of digits: the number is looked for as a value of its own)
    const out = gm.sent.filter((x) => x.event !== 'presence').map((x) => JSON.stringify(x.payload)).join()
    for (const s of SECRETS) expect(out.includes(s), `${s} in the live map`).toBe(false)
    expect(out).not.toMatch(/[:,[]777[,\]}]/)

    // The server's copy: player_view (its newest form) sends a map without its fog and a world without gmScreen, and pins whole.
    const newest = readdirSync('supabase/migrations')
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8'))
      .filter((s) => /create or replace function public\.player_view\(/.test(s))
      .at(-1)!
    expect(newest).toMatch(/\(data - 'drawing' - 'fog' - 'playerImageId'\)/)
    expect(newest).toMatch(/'world', \(select \(data[^)]*- 'gmScreen'/)
    const { drawing: _d, fog: _f, playerImageId: _p, ...map } = (await getRecord(page, 'maps', mapId))!
    nothingIn(JSON.stringify(map), 'the map as sent')
    nothingIn(JSON.stringify(await getRecord(page, 'pins', 'test-t-foe')).replace(/"entityId":"[^"]*"/, ''), 'the foe’s pin')
    const dump = { worlds: await readAll<Row>(page, 'worlds'), entities: await readAll<Row>(page, 'entities') }
    const copy = await makePlayerCopy(page, { dump } as unknown as World, 'member')
    try {
      const theirs = JSON.stringify([await getRecord(page, 'worlds', copy.id), (await readAll<Row>(page, 'entities')).filter((e) => e.worldId === copy.id)])
      expect(theirs).toContain('Wren')
      nothingIn(theirs.replaceAll('"Darkvision"', ''), 'a player’s copy')
    } finally {
      await copy.remove()
    }
  } finally {
    await context?.close()
  }
})

test('in the app: on the players’ screen and the table screen flames waver only over ground that is shown, and stop with the device’s switch', async ({ browser }) => {
  test.setTimeout(180_000)
  let context: BrowserContext | undefined
  try {
    // Uncovered left of x 525, right through the middle of the torch's light.
    const it = await gmMap(browser, 'Test table flames', { level: 'dark', lights: [{ ...TORCH, colour: 'forge', flicker: true }] }, { shapes: [{ id: 'half', mode: 'reveal', points: [[0, 0], [0, 525], [700, 525], [700, 0]] }] })
    context = it.context
    const { page, w, picture } = it
    await picture()
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    const slug = w.split('/').at(-1)
    for (const screen of ['screen', 'master']) {
      const table = await context.newPage()
      await fakeRealtime(table)
      await open(table, `/${screen}/${slug}`)
      await expect(table.locator('.flame-edge'), screen).toHaveCount(3, { timeout: 30_000 })
      // The strongest dark any of the three lays each side of the fog's edge.
      const [shown, covered] = await table.evaluate(async () => {
        const most = [0, 0]
        for (const img of document.querySelectorAll<HTMLImageElement>('.flame-edge')) {
          await img.decode()
          const c = document.createElement('canvas')
          c.width = img.naturalWidth
          c.height = img.naturalHeight
          const ctx = c.getContext('2d')!
          ctx.drawImage(img, 0, 0)
          const d = ctx.getImageData(0, 0, c.width, c.height).data
          for (let i = 3; i < d.length; i += 4) {
            const x = ((((i - 3) / 4) % c.width) / c.width) * 700
            if (x < 500) most[0] = Math.max(most[0], d[i])
            else if (x > 550) most[1] = Math.max(most[1], d[i])
          }
        }
        return most
      })
      expect(shown, screen).toBeGreaterThan(20)
      expect(covered, screen).toBe(0)
      await table.evaluate(() => localStorage.setItem('maps.flicker', 'off'))
      await open(table, `/${screen}/${slug}`)
      await expect(table.locator('.leaflet-image-layer').first()).toBeVisible()
      await table.waitForTimeout(1500)
      await expect(table.locator('.flame-edge'), screen).toHaveCount(0)
      await table.evaluate(() => localStorage.removeItem('maps.flicker'))
      await table.close()
    }
  } finally {
    await context?.close()
  }
})
