import type { Browser, Page, Request } from '@playwright/test'
import { expect, test, type Device } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { PORT } from './lib/server'

/**
 * An earlier picture of a map hidden, or taken off the map, on one device while the other is out of reach and
 * changes its date: once both have synced it is still hidden, in the pretend cloud and on both devices. (Its pin
 * was deleted once, and in sync a change wins over a deletion, so players got it back by themselves.)
 */

type Row = { table_name: string; id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string }

/** The one cloud both devices talk to: rows kept as sent, given back by when they came. */
function cloud() {
  const rows = new Map<string, Row>()
  let clock = Date.now()
  return {
    rows,
    take(sent: Omit<Row, 'updated_at'>[]) {
      clock += 5
      for (const r of [sent].flat()) rows.set(`${r.table_name}:${r.id}`, { ...r, deleted: !!r.deleted, updated_at: new Date(clock).toISOString() })
    },
    since: (at: string) => [...rows.values()].filter((r) => r.updated_at >= at).sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.table_name.localeCompare(b.table_name) || a.id.localeCompare(b.id)),
  }
}

async function device(browser: Browser, kind: Device, shared: ReturnType<typeof cloud>, state: CloudState) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: kind === 'phone' ? { width: 390, height: 844 } : { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  await context.route(/\/storage\/v1\//, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"Key":"x"}' }))
  await fakeCloud(context, state)
  await context.route(/\/storage\/v1\//, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"Key":"x"}' }))
  const line = { up: true }
  await context.route(/\/rest\/v1\/records/, (route) => {
    if (!line.up) return route.abort()
    const req: Request = route.request()
    if (req.method() === 'POST') {
      shared.take(req.postDataJSON() as Omit<Row, 'updated_at'>[])
      return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' })
    }
    const at = new URL(req.url()).searchParams.get('updated_at')?.replace(/^gte\./, '') ?? ''
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(shared.since(new Date(at || 0).toISOString())) })
  })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('button', { name: /New world/ })).toBeVisible()
  return { context, page, line }
}

/** Asks for a sync now, as the app does when it comes back to the front. */
const comeBack = (page: Page) => page.evaluate(() => (window.dispatchEvent(new Event('online')), document.dispatchEvent(new Event('visibilitychange'))))


const row = (page: Page, table: string, id: string) => page.evaluate(([t, id]) => new Promise<Record<string, unknown> | undefined>((ok) => {
  const r = indexedDB.open('ttrpg-campaign-manager')
  r.onsuccess = () => { const g = r.result.transaction(t).objectStore(t).get(id); g.onsuccess = () => { r.result.close(); ok(g.result) } }
}), [table, id] as const)
for (const how of ['hidden', 'taken off the map'] as const)
  test(`an earlier picture ${how} on one device stays hidden when the other, out of reach, changes its date`, async ({ browser, device: kind }) => {
  test.skip(kind !== 'laptop', 'laptop')
  test.setTimeout(180_000)
  const shared = cloud()
  const worldId = '5f0e2f7a-1111-4222-8333-944455556777'
  const state: CloudState = { worldId, world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  const now = Date.now()
  const pic = '5f0e2f7a-1111-4222-8333-94445555a001', own = '5f0e2f7a-1111-4222-8333-94445555a002', age = '5f0e2f7a-1111-4222-8333-94445555b001'
  const world = { id: worldId, name: 'Two Pictures', description: '', system: 'D&D 5e (2024)', createdAt: now, updatedAt: now, cloud: { enabled: true }, gmScreen: { pages: [], rolls: [], mapAges: { m1: [{ id: age, until: { year: 100 }, imageId: pic }] } } }
  const map = { id: 'm1', worldId, name: 'Vale', imageId: own, width: 64, height: 64, visibility: 'players', createdAt: now }
  const pin = { id: age, worldId, mapId: 'm1', label: '', kind: 'point', color: '#000000', visibility: 'players', note: `![](asset:${pic})`, picture: true, since: { year: 101 }, until: { year: 100 } }
  const a = await device(browser, kind, shared, state), b = await device(browser, kind, shared, state)
  try {
    for (const { page } of [a, b]) {
      await page.evaluate(([worldId, ids]) => new Promise<void>((ok) => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d')!.fillRect(0, 0, 64, 64)
        c.toBlob((blob) => { const r = indexedDB.open('ttrpg-campaign-manager'); r.onsuccess = () => { const t = r.result.transaction('assets', 'readwrite'); for (const id of ids as string[]) t.objectStore('assets').put({ id, worldId, name: id, mime: 'image/png', size: blob!.size, tags: [], visibility: 'gm', createdAt: 1, updatedAt: 1, blob }); t.oncomplete = () => { r.result.close(); ok() } } }, 'image/png') }), [worldId, [pic, own]] as const)
      await putRows(page, 'worlds', [world]); await putRows(page, 'maps', [map]); await putRows(page, 'pins', [pin])
      await page.goto(`/w/${worldId}/maps/m1`)
      await page.getByRole('button', { name: 'Map settings' }).click()
      await expect(page.locator('.map-age .vis-control')).toContainText(/can see|Public/i)
      await expect.poll(() => shared.rows.has(`pins:${age}`), { timeout: 30_000 }).toBe(true)
      await page.waitForTimeout(2500)
    }
    a.line.up = b.line.up = false
    if (how === 'hidden') {
      await a.page.locator('.map-age .vis-control').click()
      await expect(a.page.locator('.map-age .vis-control')).toContainText('Private')
    } else {
      await a.page.getByRole('button', { name: /^Remove the picture up to/ }).click()
      await expect(a.page.locator('.map-age')).toHaveCount(0)
    }
    const y = b.page.getByLabel('The map looked like this up to: year'); await y.fill('120'); await y.blur()
    await expect.poll(async () => JSON.stringify((await row(b.page, 'pins', age))?.until)).toContain('120')
    a.line.up = true
    await expect.poll(async () => (await comeBack(a.page), shared.rows.get(`pins:${age}`)?.data?.visibility), { timeout: 60_000, intervals: [2000] }).toBe('gm')
    b.line.up = true
    // Both have heard each other: the new date has come across, and nothing is shown.
    await expect.poll(async () => (await comeBack(b.page), await comeBack(a.page), JSON.stringify((await row(a.page, 'pins', age))?.until)), { timeout: 60_000, intervals: [2000] }).toContain('120')
    for (let i = 0; i < 3; i++) {
      await comeBack(b.page)
      await b.page.waitForTimeout(1500)
      await comeBack(a.page)
      await a.page.waitForTimeout(1500)
    }
    expect(shared.rows.get(`pins:${age}`)?.data?.visibility).toBe('gm')
    for (const { page } of [a, b]) expect((await row(page, 'pins', age))?.visibility).toBe('gm')
  } finally { await a.context.close(); await b.context.close() }
})
