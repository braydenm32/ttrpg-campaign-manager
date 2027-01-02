import type { Browser, Page, Request } from '@playwright/test'
import { expect, test, type Device } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { NOT_THERE, sendRecords, serverTime, toMicros, type SentTogether } from './lib/sendRecords'
import { PORT } from './lib/server'

/**
 * The GM's laptop and phone (or a GM and a co-GM) running one fight, for real: two browsers, each with its
 * own copy of the world, and one pretend cloud between them that keeps what it is sent (the owner's question
 * 19, DATASAFE-7). While neither hears the other, one hits the goblin and passes the turn, the other hits the
 * orc and the goblin and puts a condition on; once both have synced, both show all of it. The sums are in
 * merge-lectern.spec.ts, and a thousand nights on three devices in three-devices.spec.ts.
 *
 * Then a character in the fight, whose hit points are on their page too, and a bad line: an answer that never
 * comes back, and two sends that cross. Every hit counts once, on the fight and on the page, on both devices.
 */

type Row = { table_name: string; id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string }

/** The one cloud both devices talk to: rows kept as sent, given back by when they came. */
function cloud() {
  const rows = new Map<string, Row>()
  let clock = Date.now()
  return {
    rows,
    /** Whether this cloud looks and writes in one step (tests/lib/sendRecords.ts): the live one doesn't yet. */
    together: false,
    take(sent: Omit<Row, 'updated_at'>[]) {
      clock += 5
      const updated_at = serverTime(clock)
      for (const r of sent) rows.set(`${r.table_name}:${r.id}`, { ...r, deleted: !!r.deleted, updated_at })
    },
    since: (at: string) => [...rows.values()].filter((r) => r.updated_at >= at).sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.table_name.localeCompare(b.table_name) || a.id.localeCompare(b.id)),
  }
}

async function device(browser: Browser, kind: Device, shared: ReturnType<typeof cloud>, state: CloudState) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: kind === 'phone' ? { width: 390, height: 844 } : { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  await fakeCloud(context, state)
  // `lose`: the next send arrives but its answer doesn't, and the line is down after it. `before`: what happens just before the next send lands.
  const line = { up: true, lose: false, before: undefined as undefined | (() => Promise<void>), posts: 0 }
  await context.route(/\/rest\/v1\/records/, async (route) => {
    if (!line.up) return route.abort()
    const req: Request = route.request()
    if (req.method() === 'POST') {
      const before = line.before
      line.before = undefined
      if (before) await before()
      shared.take(req.postDataJSON() as Omit<Row, 'updated_at'>[])
      line.posts++
      if (line.lose) {
        line.lose = line.up = false
        return route.abort()
      }
      return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' })
    }
    const at = new URL(req.url()).searchParams.get('updated_at')?.replace(/^gte\./, '') ?? ''
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(shared.since(at ? toMicros(at) : '')) })
  })
  await context.route(/\/rest\/v1\/rpc\/send_records/, async (route) => {
    if (!line.up) return route.abort()
    if (!shared.together) return route.fulfill(NOT_THERE)
    const { sent } = route.request().postDataJSON() as { sent: SentTogether[] }
    // (asking whether it is there, with nothing in it)
    if (!sent.length) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sendRecords(shared.rows, shared.take, [])) })
    const before = line.before
    line.before = undefined
    if (before) await before()
    const answer = sendRecords(shared.rows, shared.take, sent)
    line.posts++
    if (line.lose) {
      line.lose = line.up = false
      return route.abort()
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) })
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

// ---------- a character, and a bad line ----------

const WORLD = '5f0e2f7a-1111-4222-8333-944455556667'
const hit = (page: Page, who: string, n: number) => page.getByRole('button', { name: `Damage ZZ ${who} by ${n}` }).click()

const rowOf = (page: Page, table: string, id: string) =>
  page.evaluate(
    ([table, id]) =>
      new Promise<Record<string, unknown>>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction(table).objectStore(table).get(id)
          get.onsuccess = () => {
            req.result.close()
            resolve(get.result)
          }
        }
      }),
    [table, id],
  )
/** The goblin's and the character's hit points in the fight (with temporary ones), and the character's page. */
async function told(page: Page) {
  const s = (await rowOf(page, 'sessions', 'two-s')) as { lectern: { combat: { combatants: { hp: number; tempHp?: number }[] } } }
  const e = (await rowOf(page, 'entities', 'two-pc')) as { fields: { value: string }[] }
  const [goblin, varra] = s.lectern.combat.combatants.map((c) => `${c.hp}${c.tempHp ? `+${c.tempHp}` : ''}`)
  return { goblin, varra, page: e.fields[0].value }
}

async function table(browser: Browser, kind: Device, tempHp = 0, together = false) {
  const shared = cloud()
  shared.together = together
  const state: CloudState = { worldId: WORLD, world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  const now = Date.now()
  const world = { id: WORLD, name: 'The Lantern Road', description: '', system: 'D&D 5e (2024)', createdAt: now, updatedAt: now, cloud: { enabled: true } }
  const campaign = { id: 'two-c', worldId: WORLD, name: 'The Long Night', status: 'active', visibility: 'gm', description: '', createdAt: now }
  const pc = { id: 'two-pc', worldId: WORLD, type: 'pc', name: 'ZZ Varra', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], aliases: [], relations: [], fields: [{ key: 'HP', value: '20 / 20' }], createdAt: now, updatedAt: now }
  const session = {
    id: 'two-s', worldId: WORLD, campaignId: 'two-c', number: 1, title: 'The Mill', date: '', notes: '', recap: '', recordings: [], entityIds: [], visibility: 'gm', createdAt: now, startedAt: now,
    lectern: {
      sceneText: '', presentIds: [], rolls: [],
      combat: { round: 1, activeId: 'zg', combatants: [{ id: 'zg', name: 'ZZ Goblin', init: 20, hp: 12, maxHp: 12, side: 'foe', conditions: [] }, { id: 'zp', name: 'ZZ Varra', init: 15, hp: 20, maxHp: 20, side: 'pc', entityId: 'two-pc', conditions: [], ...(tempHp ? { tempHp } : {}) }] },
    },
  }
  const a = await device(browser, kind, shared, state)
  const b = await device(browser, kind, shared, state)
  for (const { page } of [a, b]) {
    await putRows(page, 'worlds', [world])
    await putRows(page, 'campaigns', [campaign])
    await putRows(page, 'entities', [pc])
    await putRows(page, 'sessions', [session])
    await page.goto(`/w/${WORLD}/s/two-s/lectern`)
    await expect(page.getByRole('button', { name: 'Damage ZZ Varra by 1' })).toBeVisible({ timeout: 20_000 })
    await expect.poll(() => shared.rows.has('sessions:two-s') && shared.rows.has('entities:two-pc'), { timeout: 20_000 }).toBe(true)
    await page.waitForTimeout(1500)
  }
  const inCloud = () => (shared.rows.get('sessions:two-s')!.data as { lectern: { combat: { combatants: { hp: number }[] } } }).lectern.combat.combatants.map((c) => c.hp)
  /** Both sync until both say this, and go on saying it. */
  const end = async (want: Awaited<ReturnType<typeof told>>) => {
    const all = async () => {
      for (const { page } of [b, a]) await comeBack(page)
      return [await told(a.page), await told(b.page)]
    }
    await expect.poll(all, { timeout: 40_000, intervals: [1500] }).toEqual([want, want])
    for (let i = 0; i < 2; i++) (await a.page.waitForTimeout(1500), await all())
    for (const { page } of [a, b]) {
      expect(await told(page)).toEqual(want)
      await expect(page.locator('.save-warning')).toHaveCount(0)
    }
    await a.context.close()
    await b.context.close()
  }
  return { a, b, shared, inCloud, end }
}

test('a character hit on both devices, and the same 5 on a foe: every hit counts, on the fight and on the page', async ({ browser, device: kind }) => {
  test.skip(kind !== 'laptop', 'once is enough')
  test.setTimeout(180_000)
  const { a, b, inCloud, end } = await table(browser, kind)
  a.line.up = b.line.up = false
  await hit(a.page, 'Varra', 5)
  await hit(a.page, 'Goblin', 5)
  await hit(b.page, 'Varra', 1)
  await hit(b.page, 'Varra', 1)
  await hit(b.page, 'Varra', 1)
  await hit(b.page, 'Goblin', 5)
  await expect.poll(async () => (await told(b.page)).goblin).toBe('7')
  a.line.up = true
  await comeBack(a.page)
  await expect.poll(inCloud, { timeout: 30_000 }).toEqual([7, 15])
  b.line.up = true
  await end({ goblin: '2', varra: '12', page: '12 / 20' })
})

for (const together of [false, true])
  test(`the cloud took the hit and the answer was lost: the next hit does not count the first again, even once another device has hit too${together ? ' (a cloud that looks and writes in one step)' : ''}`, async ({ browser, device: kind }) => {
    test.skip(kind !== 'laptop', 'once is enough')
    test.setTimeout(180_000)
    const { a, b, inCloud, end } = await table(browser, kind, 0, together)
    a.line.lose = true
    await hit(a.page, 'Goblin', 5)
    await hit(a.page, 'Varra', 5)
    await expect.poll(inCloud, { timeout: 30_000 }).toEqual([7, 15])
    await expect.poll(() => a.line.up).toBe(false)
    await hit(a.page, 'Goblin', 1)
    await hit(a.page, 'Varra', 1)
    // The other device has the first hits by now, and hits both as well.
    await expect.poll(async () => (await comeBack(b.page), (await told(b.page)).varra), { timeout: 30_000, intervals: [1500] }).toBe('15')
    await hit(b.page, 'Goblin', 1)
    await hit(b.page, 'Varra', 5)
    await expect.poll(inCloud, { timeout: 30_000 }).toEqual([6, 10])
    a.line.up = true
    await end({ goblin: '5', varra: '9', page: '9 / 20' })
  })

test('one device sends in the moment between the other’s last look and its send: the hit it went over is put back', async ({ browser, device: kind }) => {
  test.skip(kind !== 'laptop', 'once is enough')
  test.setTimeout(180_000)
  const { a, b, inCloud, end } = await table(browser, kind)
  b.line.before = async () => {
    await hit(a.page, 'Goblin', 5)
    await expect.poll(inCloud, { timeout: 20_000 }).toEqual([7, 20])
  }
  await hit(b.page, 'Goblin', 1)
  await expect.poll(inCloud, { timeout: 30_000 }).toEqual([11, 20])
  await end({ goblin: '6', varra: '20', page: '20 / 20' })
})

test('the same with a cloud that looks and writes in one step: both hits are in it at once, though the device that hit first never comes back', async ({ browser, device: kind }) => {
  test.skip(kind !== 'laptop', 'once is enough')
  test.setTimeout(180_000)
  const { a, b, shared, inCloud } = await table(browser, kind, 0, true)
  b.line.before = async () => {
    await hit(a.page, 'Varra', 5)
    await hit(a.page, 'Goblin', 5)
    await expect.poll(inCloud, { timeout: 20_000 }).toEqual([7, 15])
    a.line.up = false
  }
  await hit(b.page, 'Varra', 1)
  await hit(b.page, 'Goblin', 1)
  await expect.poll(inCloud, { timeout: 30_000 }).toEqual([6, 14])
  expect((shared.rows.get('entities:two-pc')!.data as { fields: { value: string }[] }).fields[0].value).toBe('14 / 20')
  await expect.poll(() => told(b.page)).toEqual({ goblin: '6', varra: '14', page: '14 / 20' })
  await expect(b.page.locator('.save-warning')).toHaveCount(0)
  await a.context.close()
  await b.context.close()
})

test('temporary hit points on a character: 6 on one device and 7 on the other are 13', async ({ browser, device: kind }) => {
  test.skip(kind !== 'laptop', 'once is enough')
  test.setTimeout(180_000)
  const { a, b, inCloud, end } = await table(browser, kind, 5)
  a.line.up = b.line.up = false
  await hit(a.page, 'Varra', 5)
  await hit(a.page, 'Varra', 1)
  await hit(b.page, 'Varra', 5)
  await hit(b.page, 'Varra', 1)
  await hit(b.page, 'Varra', 1)
  await expect.poll(async () => (await told(b.page)).varra).toBe('18')
  a.line.up = true
  await comeBack(a.page)
  await expect.poll(inCloud, { timeout: 30_000 }).toEqual([12, 19])
  b.line.up = true
  await end({ goblin: '12', varra: '12', page: '12 / 20' })
})

test('another tab does the syncing while the Lectern is open: the character’s hits still count once', async ({ browser, device: kind }) => {
  test.skip(kind !== 'laptop', 'once is enough')
  test.setTimeout(180_000)
  const { a, b, inCloud, end } = await table(browser, kind)
  const other = await b.context.newPage()
  await other.goto(`/w/${WORLD}`)
  await expect(other.getByRole('heading', { name: 'The Lantern Road' }).first()).toBeVisible({ timeout: 20_000 })
  b.line.up = false
  await hit(b.page, 'Varra', 1)
  await hit(b.page, 'Varra', 1)
  await hit(a.page, 'Varra', 5)
  await expect.poll(inCloud, { timeout: 30_000 }).toEqual([12, 15])
  b.line.up = true
  await expect.poll(async () => (await comeBack(other), told(b.page)), { timeout: 40_000, intervals: [1500] }).toEqual({ goblin: '12', varra: '13', page: '13 / 20' })
  await other.close()
  await end({ goblin: '12', varra: '13', page: '13 / 20' })
})

test('a line from another device comes into the Lectern’s open What happened box, and the next key doesn’t write it over', async ({ browser, device: kind }) => {
  test.skip(kind !== 'laptop', 'once is enough')
  test.setTimeout(180_000)
  const { a, b, shared } = await table(browser, kind)
  try {
    // (These browsers open on Tonight: the box is one of Every panel's.)
    await a.page.evaluate(() => localStorage.setItem('lectern.view', 'panels'))
    await a.page.reload()
    await a.page.getByRole('button', { name: 'All', exact: true }).click()
    const panel = a.page.locator('#lectern-notes')
    await panel.getByRole('button', { name: 'Edit' }).click()
    const box = panel.getByRole('textbox', { name: 'What happened' })
    await box.pressSequentially('START END')
    const said = (page: Page) => rowOf(page, 'sessions', 'two-s').then((s) => s.happened as string | undefined)
    await expect.poll(() => (shared.rows.get('sessions:two-s')!.data as { happened?: string }).happened, { timeout: 20_000 }).toBe('START END')
    await expect.poll(async () => (await comeBack(b.page), said(b.page)), { timeout: 20_000, intervals: [1500] }).toBe('START END')
    await box.evaluate((el) => (el as HTMLTextAreaElement).setSelectionRange(6, 6))
    await b.page.getByRole('textbox', { name: /Quick note/i }).first().fill('The bridge fell.')
    await b.page.keyboard.press('Enter')
    await expect.poll(async () => (await comeBack(a.page), box.inputValue()), { timeout: 30_000, intervals: [1500] }).toContain('The bridge fell')
    await a.page.keyboard.type('middle ')
    await expect(box).toHaveValue(/^START middle END\n.*The bridge fell\.$/)
    await expect.poll(() => said(a.page)).toMatch(/^START middle END\n.*The bridge fell\.$/)
  } finally {
    await a.context.close()
    await b.context.close()
  }
})
