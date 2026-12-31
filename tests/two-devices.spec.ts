import type { Browser, Page, Request } from '@playwright/test'
import { expect, test, type Device } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { PORT } from './lib/server'

/**
 * The GM's laptop and phone (or a GM and a co-GM) running one fight, for real: two browsers, each with its
 * own copy of the world, and one pretend cloud between them that keeps what it is sent (the owner's question
 * 19, DATASAFE-7). While neither hears the other, one hits the goblin and passes the turn, the other hits the
 * orc and the goblin and puts a condition on; once both have synced, both show all of it. The sums are in
 * merge-lectern.spec.ts.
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
      for (const r of sent) rows.set(`${r.table_name}:${r.id}`, { ...r, deleted: !!r.deleted, updated_at: new Date(clock).toISOString() })
    },
    since: (at: string) => [...rows.values()].filter((r) => r.updated_at >= at).sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.table_name.localeCompare(b.table_name) || a.id.localeCompare(b.id)),
  }
}

async function device(browser: Browser, kind: Device, shared: ReturnType<typeof cloud>, state: CloudState) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: kind === 'phone' ? { width: 390, height: 844 } : { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  await fakeCloud(context, state)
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

const fightOf = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      new Promise<{ activeId?: string; round: number; combatants: { id: string; hp: number; conditions: string[] }[] }>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction('sessions').objectStore('sessions').get(id)
          get.onsuccess = () => {
            req.result.close()
            resolve(get.result.lectern.combat)
          }
        }
      }),
    id,
  )

test('two devices run one fight without hearing each other: both keep every hit, the condition and the turn (a pretend cloud)', async ({ browser, device: kind }) => {
  test.skip(kind === 'tablet', 'a laptop with a laptop, and a phone with a phone, are enough')
  test.setTimeout(180_000)
  const shared = cloud()
  const worldId = '5f0e2f7a-1111-4222-8333-944455556666'
  const state: CloudState = { worldId, world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  const now = Date.now()
  const f = (id: string, name: string, init: number, hp: number) => ({ id, name, init, hp, maxHp: hp, side: 'foe', conditions: [] })
  const world = { id: worldId, name: 'The Lantern Road', description: '', system: 'D&D 5e (2024)', createdAt: now, updatedAt: now, cloud: { enabled: true } }
  const campaign = { id: 'two-c', worldId, name: 'The Long Night', status: 'active', visibility: 'gm', description: '', createdAt: now }
  const session = {
    id: 'two-s', worldId, campaignId: 'two-c', number: 1, title: 'The Mill', date: '', notes: '', recap: '', recordings: [], entityIds: [], visibility: 'gm', createdAt: now, startedAt: now,
    lectern: { sceneText: '', presentIds: [], rolls: [], combat: { round: 1, activeId: 'zg', combatants: [f('zg', 'ZZ Goblin', 20, 12), f('zo', 'ZZ Orc', 15, 15), f('zw', 'ZZ Wolf', 5, 11)] } },
  }
  const a = await device(browser, kind, shared, state)
  const b = await device(browser, kind, shared, state)
  try {
    for (const { page } of [a, b]) {
      await putRows(page, 'worlds', [world])
      await putRows(page, 'campaigns', [campaign])
      await putRows(page, 'sessions', [session])
      await page.goto(`/w/${worldId}/s/two-s/lectern`)
      await expect(page.getByRole('button', { name: 'Damage ZZ Orc by 1' })).toBeVisible({ timeout: 20_000 })
      await expect.poll(() => shared.rows.has('sessions:two-s'), { timeout: 20_000 }).toBe(true)
      // Agreed with the cloud before the lines go down.
      await page.waitForTimeout(1500)
    }
    a.line.up = b.line.up = false
    await a.page.getByRole('button', { name: 'Damage ZZ Goblin by 5' }).click()
    await a.page.getByRole('button', { name: 'Next turn ▶' }).click()
    await b.page.getByRole('button', { name: 'Damage ZZ Orc by 5' }).click()
    await b.page.getByRole('button', { name: 'Damage ZZ Goblin by 1' }).click()
    await b.page.getByRole('button', { name: /ZZ Wolf/ }).first().click()
    await b.page.getByRole('combobox', { name: 'Add a condition to ZZ Wolf' }).selectOption('Prone')
    await expect.poll(async () => (await fightOf(b.page, 'two-s')).combatants[2].conditions).toEqual(['Prone'])
    await expect.poll(async () => (await fightOf(a.page, 'two-s')).activeId).toBe('zo')

    a.line.up = true
    await comeBack(a.page)
    await expect.poll(() => JSON.stringify(shared.rows.get('sessions:two-s')?.data), { timeout: 30_000 }).toContain('"activeId":"zo"')
    b.line.up = true
    await comeBack(b.page)
    const all = { turn: 'zo', hp: [6, 10, 11], wolf: ['Prone'] }
    const seen = async (page: Page) => {
      const c = await fightOf(page, 'two-s')
      return { turn: c.activeId, hp: c.combatants.map((x) => x.hp), wolf: c.combatants[2].conditions }
    }
    await expect.poll(() => seen(b.page), { timeout: 30_000 }).toEqual(all)
    await expect.poll(() => JSON.stringify(shared.rows.get('sessions:two-s')?.data), { timeout: 30_000 }).toContain('Prone')
    await comeBack(a.page)
    await expect
      .poll(async () => (await comeBack(a.page), seen(a.page)), { timeout: 30_000, intervals: [2000] })
      .toEqual(all)
    // And nobody is told of a clash: nothing was lost.
    for (const { page } of [a, b]) await expect(page.locator('.save-warning')).toHaveCount(0)
  } finally {
    await a.context.close()
    await b.context.close()
  }
})
