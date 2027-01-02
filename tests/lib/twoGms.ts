import type { Browser, Page } from '@playwright/test'
import { expect } from '../fixtures'
import { fakeCloud, putRows, type CloudState } from './cloud'
import { serverTime, toMicros } from './sendRecords'
import { PORT } from './server'

/**
 * Two GM devices and one pretend cloud between them that keeps rows and files, for a map with pictures laid over it
 * (tests/two-gm-pictures.spec.ts). Four plain colours say what a picture has on it: the map is green with a blue
 * room, the roof over the room is red, the GM's key is pink.
 */

type Data = Record<string, unknown>
interface Row {
  table_name: string
  id: string
  data: Data
  deleted: boolean
  updated_at: string
}
interface Sent {
  id: string
  b64: string
  type: string
}
type Colour = [number, number, number]

export const WORLD = '5f0e2f7a-1111-4222-8333-944455556677'
export const MAP = '5f0e2f7a-aaaa-4222-8333-000000000001'
export const [OWN, ROOF, KEY, UNDER] = [1, 2, 3, 4].map((n) => `5f0e2f7a-bbbb-4222-8333-00000000000${n}`)
export const HOME = `/w/${WORLD}`
export const MAP_URL = `${HOME}/maps/${MAP}`
const [GREEN, BLUE, RED, PINK]: Colour[] = [
  [42, 127, 98],
  [20, 40, 220],
  [200, 40, 30],
  [240, 20, 200],
]

export function sharedCloud() {
  const rows = new Map<string, Row>()
  const files = new Map<string, Sent>()
  let clock = Date.now()
  return {
    rows,
    files,
    /** Every file as it was sent, in order. */
    sent: [] as Sent[],
    /** Files (by id) this cloud takes from nobody. */
    refuse: new Set<string>(),
    /** Set to keep the next file waiting on its way up: called when it starts, and it goes on when the promise is kept. */
    hold: undefined as undefined | (() => Promise<void>),
    take(sent: Omit<Row, 'updated_at'>[]) {
      clock += 5
      const updated_at = serverTime(clock)
      for (const r of sent) rows.set(`${r.table_name}:${r.id}`, { ...r, deleted: !!r.deleted, updated_at })
    },
    since: (at: string) => [...rows.values()].filter((r) => r.updated_at >= at).sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.table_name.localeCompare(b.table_name) || a.id.localeCompare(b.id)),
  }
}
export type Shared = ReturnType<typeof sharedCloud>

/** `port`: where its app comes from (an older build of it, say). `guarded`: whether the server holds back lifted pictures that no longer go with their map. */
export async function device(browser: Browser, shared: Shared, { port = PORT, guarded = true }: { port?: number; guarded?: boolean } = {}) {
  const context = await browser.newContext({ baseURL: `http://localhost:${port}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${port}`, (route) => route.abort())
  const state: CloudState = { worldId: WORLD, world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [], ...(guarded ? {} : { rpc: { lifts_guarded: () => ({ status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.lifts_guarded without parameters in the schema cache' } }) } }) }
  await fakeCloud(context, state)
  const line = {
    up: true,
    /** Called once, as this device takes its last look at the cloud before it sends (the rows it asks for by id). */
    beforeLook: undefined as undefined | (() => Promise<void> | void),
  }
  await context.exposeFunction('cloudPut', async (path: string, b64: string, type: string) => {
    if (!line.up) return 'offline'
    const id = path.split('/').pop()!
    if (shared.refuse.has(id)) return 'refused'
    const wait = shared.hold
    shared.hold = undefined
    await wait?.()
    const file = { id, b64, type }
    shared.files.set(id, file)
    shared.sent.push(file)
    return 'kept'
  })
  await context.exposeFunction('cloudGet', (path: string) => (line.up ? (shared.files.get(path.split('/').pop()!) ?? null) : null))
  await context.addInitScript(() => {
    const w = window as unknown as { cloudPut(path: string, b64: string, type: string): Promise<string>; cloudGet(path: string): Promise<{ b64: string; type: string } | null> }
    const real = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const file = url.match(/\/storage\/v1\/object\/(?:authenticated\/|public\/)?assets\/([^?]+)/)
      if (!file) return real(input, init)
      if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
        const f = await w.cloudGet(file[1])
        return f ? new Response(Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)), { headers: { 'content-type': f.type } }) : new Response('{"message":"no"}', { status: 404 })
      }
      const body = init?.body instanceof FormData ? [...init.body.values()].find((v) => v instanceof Blob) : (init?.body as Blob)
      const bytes = new Uint8Array(await new Response(body).arrayBuffer())
      let text = ''
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
      const out = await w.cloudPut(file[1], btoa(text), (body as Blob | undefined)?.type || 'image/webp')
      if (out === 'offline') throw new TypeError('offline')
      return out === 'kept' ? new Response(JSON.stringify({ Key: file[1], Id: 'x' }), { headers: { 'content-type': 'application/json' } }) : new Response('{"statusCode":"403","error":"Unauthorized","message":"no"}', { status: 403, headers: { 'content-type': 'application/json' } })
    }
  })
  await context.route(/\/rest\/v1\/records/, async (route) => {
    if (!line.up) return route.abort()
    const req = route.request()
    if (req.method() === 'POST') {
      const body = req.postDataJSON()
      shared.take(Array.isArray(body) ? body : [body])
      return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' })
    }
    const q = new URL(req.url()).searchParams
    if (q.get('id')?.startsWith('in.') && line.beforeLook) {
      const now = line.beforeLook
      line.beforeLook = undefined
      await now()
    }
    const at = q.get('updated_at')?.replace(/^gte\./, '')
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(shared.since(at ? toMicros(at) : '')) })
  })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('button', { name: /New world/ })).toBeVisible()
  return { context, page, line }
}
export type Device = Awaited<ReturnType<typeof device>>

export interface Layer {
  id: string
  name: string
  imageId: string
  players?: true
  lift?: true
  opacity?: number
}
export const roof = (shown = true): Layer => ({ id: 'l-roof', name: 'Roof', imageId: ROOF, ...(shown ? { players: true } : {}) })
export const key = (shown = true): Layer => ({ id: 'l-key', name: 'Key', imageId: KEY, ...(shown ? { players: true } : {}) })

/** Puts the world on a device: one map players can open, with these layers over it. */
export async function seed(page: Page, layers: Layer[], { map = {}, pins = [], world = {}, synced = true }: { map?: object; pins?: object[]; world?: object; synced?: boolean } = {}) {
  await putRows(page, 'worlds', [{ id: WORLD, name: 'The Lantern Road', description: '', createdAt: 1, updatedAt: 1, ...(synced ? { cloud: { enabled: true } } : {}), gmScreen: { pages: [], rolls: [], pictureLayers: { [MAP]: layers } }, ...world }])
  await putRows(page, 'campaigns', [{ id: 'two-c', worldId: WORLD, name: 'The Long Night', status: 'active', visibility: 'gm', description: '', createdAt: 1 }])
  await putRows(page, 'maps', [{ id: MAP, worldId: WORLD, name: 'The Mill', imageId: OWN, width: 600, height: 450, visibility: 'players', createdAt: 1, ...map }])
  if (pins.length) await putRows(page, 'pins', pins as { id: string }[])
  await page.evaluate(
    async ({ WORLD, files, GREEN, BLUE, RED, PINK }) => {
      const make = (...boxes: [number[], number, number, number, number][]) => {
        const c = document.createElement('canvas')
        ;[c.width, c.height] = [600, 450]
        const g = c.getContext('2d')!
        for (const [rgb, x, y, w, h] of boxes) {
          g.fillStyle = `rgb(${rgb.join()})`
          g.fillRect(x, y, w, h)
        }
        return new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
      }
      const ground = () => make([GREEN, 0, 0, 600, 450], [BLUE, 240, 180, 120, 90])
      const blobs = [await ground(), await make([RED, 210, 150, 180, 150]), await make([PINK, 450, 330, 120, 90]), await ground()]
      const db = await new Promise<IDBDatabase>((r) => {
        const q = indexedDB.open('ttrpg-campaign-manager')
        q.onsuccess = () => r(q.result)
      })
      const tx = db.transaction('assets', 'readwrite')
      blobs.forEach((blob, i) => {
        tx.objectStore('assets').put({ id: files[i], worldId: WORLD, name: `${['map', 'roof', 'key', 'under'][i]}.png`, mime: 'image/png', size: blob.size, blob, tags: i === 1 || i === 2 ? ['map', 'layer'] : ['map'], visibility: 'gm', createdAt: 1, updatedAt: 1 })
      })
      await new Promise((r) => (tx.oncomplete = r))
      db.close()
    },
    { WORLD, files: [OWN, ROOF, KEY, UNDER], GREEN, BLUE, RED, PINK },
  )
}

/** How much of a picture is each colour, in per cent (`dark`: the fog's own colour, as good as black). */
export async function colours(page: Page, file: { b64: string; type: string } | undefined) {
  if (!file) return undefined
  return page.evaluate(
    async ({ file, all }) => {
      const b = await createImageBitmap(new Blob([Uint8Array.from(atob(file.b64), (c) => c.charCodeAt(0))], { type: file.type }))
      const c = document.createElement('canvas')
      ;[c.width, c.height] = [b.width, b.height]
      const g = c.getContext('2d')!
      g.drawImage(b, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data
      const share = ([red, green, blue]: number[]) => {
        let n = 0
        for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - red) < 40 && Math.abs(d[i + 1] - green) < 40 && Math.abs(d[i + 2] - blue) < 40) n++
        return Math.round((n / (d.length / 4)) * 1000) / 10
      }
      const [map, room, roof, key, dark] = all.map(share)
      return { map, room, roof, key, dark }
    },
    { file, all: [GREEN, BLUE, RED, PINK, [13, 13, 18]] },
  )
}
/** The file as it is on a device. */
export const fileOn = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((r) => {
      const q = indexedDB.open('ttrpg-campaign-manager')
      q.onsuccess = () => r(q.result)
    })
    const a = await new Promise<{ blob: Blob } | undefined>((r) => {
      const q = db.transaction('assets').objectStore('assets').get(id)
      q.onsuccess = () => r(q.result)
    })
    db.close()
    if (!a) return undefined
    const bytes = new Uint8Array(await a.blob.arrayBuffer())
    let text = ''
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return { b64: btoa(text), type: a.blob.type }
  }, id)
/** Takes a file off a device, as if it had never arrived. */
export const forget = (page: Page, id: string) =>
  page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((r) => {
      const q = indexedDB.open('ttrpg-campaign-manager')
      q.onsuccess = () => r(q.result)
    })
    await new Promise((r) => (db.transaction('assets', 'readwrite').objectStore('assets').delete(id).onsuccess = r))
    db.close()
  }, id)

interface MapRow {
  imageId: string
  playerImageId?: string
  fog?: { on?: boolean; imageId?: string }
}
/** Which picture players are given of a map, as the server picks it (player_view). */
export const givenOf = (m: MapRow) => (m.fog?.on ? m.fog.imageId : (m.playerImageId ?? m.imageId))
/** What players would get from the cloud of the map right now. */
export async function playersGet(page: Page, shared: Shared) {
  const id = givenOf(shared.rows.get(`maps:${MAP}`)!.data as unknown as MapRow)
  return colours(page, shared.files.get(id ?? ''))
}
/** The GM's list in the cloud: each layer, and who sees it. */
export const listIn = (shared: Shared) => {
  const g = shared.rows.get(`worlds:${WORLD}`)?.data.gmScreen as { pictureLayers?: Record<string, Layer[]> } | undefined
  return (g?.pictureLayers?.[MAP] ?? []).map((l) => `${l.name} ${l.players ? 'shown' : 'GM only'}${l.lift ? ' liftable' : ''}${l.opacity ? ` ${l.opacity}` : ''}`)
}
/** The painted pictures players could be given that were sent since a point in `shared.sent`. */
export const paintedSince = (shared: Shared, from: number) => shared.sent.slice(from).filter((f) => ![OWN, ROOF, KEY, UNDER].includes(f.id))

/** Lets a device sync, `times` over: as when it comes back to the front. */
export async function sync(devices: Device[], times = 1) {
  for (let i = 0; i < times; i++)
    for (const d of devices) {
      await d.page.evaluate(() => (window.dispatchEvent(new Event('online')), document.dispatchEvent(new Event('visibilitychange'))))
      await d.page.waitForTimeout(2500)
    }
}
/** The notes that stay on a device's screen. */
export const notes = (d: Device) => d.page.locator('.save-warning').allInnerTexts()

export const layerRow = (page: Page, name: string) => page.locator('.picture-layer').filter({ has: page.getByRole('checkbox', { name: `Show “${name}” on my map` }) })
export async function openLayers(page: Page) {
  if (!/\/maps\/[^/]+$/.test(page.url())) await page.goto(MAP_URL)
  if (await page.locator('.picture-layers').isVisible()) return
  await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
  const build = page.getByRole('button', { name: 'Build', exact: true })
  if (await build.count()) await build.first().click()
  await page.getByRole('button', { name: 'Layers', exact: true }).first().click()
  await expect(page.locator('.picture-layers')).toBeVisible()
}
/** Shows a layer to players, or makes it GM only, through its review. */
export async function show(d: Device, name: string, shown: boolean) {
  await openLayers(d.page)
  await layerRow(d.page, name).locator('.vis-control').click()
  await d.page.getByRole('dialog').getByRole('button', { name: shown ? 'Show it to players' : 'Take it off' }).click()
  await expect(layerRow(d.page, name).locator('.vis-control')).toHaveClass(shown ? /^(?!.*\bgm\b)/ : /gm/)
  await expect(d.page.getByRole('dialog')).toHaveCount(0)
}
/** Makes a layer players see a little paler. */
export async function paler(d: Device, name: string) {
  await openLayers(d.page)
  const s = layerRow(d.page, name).getByRole('slider')
  await s.focus()
  await s.press('ArrowLeft')
  await s.blur()
  await d.page.getByRole('dialog').getByRole('button', { name: 'Change it' }).click()
  await expect(d.page.getByRole('dialog')).toHaveCount(0)
  await d.page.waitForTimeout(1500)
}

/** Two devices with the same world, both in step with the cloud and neither showing the map. */
export async function twoDevices(browser: Browser, layers: Layer[], extra: Parameters<typeof seed>[2] = {}) {
  const shared = sharedCloud()
  const a = await device(browser, shared)
  const b = await device(browser, shared)
  for (const d of [a, b]) await seed(d.page, layers, extra)
  await a.page.goto(MAP_URL)
  await expect(a.page.locator('.leaflet-image-layer').first()).toBeVisible()
  await a.page.waitForTimeout(2500)
  await sync([a], 2)
  await a.page.goto(HOME)
  await b.page.goto(HOME)
  await sync([b, a, b])
  return { shared, a, b }
}
