import type { Browser } from '@playwright/test'
import { expect, test } from './fixtures'
import { comeBack, device, edit, here, pagedCloud, putAll, stateFor, type Sent } from './lib/pagedCloud'

/**
 * The look and the send in one step (send_records on the server, src/cloud/sendTogether.ts): another device sends in
 * the moment between this device's last look at the cloud and its own send. With a server that can do it, both changes
 * stay, at once and without the other device's help. With one that can't (the live one, until the owner says yes),
 * everything is as it was. The server's own side is tested in supabase/tests/send_records.sql.
 */

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'laptop', 'sync doesn’t depend on the screen: once is enough')
  test.setTimeout(150_000)
})

type Data = Record<string, unknown>
const now = Date.now() - 600_000
let n = 0
const sent = (table_name: string, data: Data): Sent => ({ table_name, id: data.id as string, data })
const world = (W: string, more: Data = {}) => ({ id: W, name: 'Inbox world', description: '', system: 'D&D 5e (2024)', createdAt: now, updatedAt: now, partyCoin: [{ name: 'gp', amount: 10 }], ...more })
const page = (W: string, id: string, more: Data = {}) => ({ id, worldId: W, type: 'npc', name: `ZZ ${id}`, summary: 'old', body: 'old', gmNotes: '', visibility: 'gm', tags: [], aliases: [], relations: [], fields: [], createdAt: now, updatedAt: now, ...more })
const varra = (W: string, hp: number, updatedAt = now) => page(W, 'varra', { type: 'pc', name: 'ZZ Varra', fields: [{ key: 'HP', value: `${hp} / 20` }], updatedAt })
/** A character in no fight. */
const mira = (W: string, hp: number, updatedAt = now) => ({ ...varra(W, hp, updatedAt), id: 'mira', name: 'ZZ Mira' })
const lectern = (goblin: number, hero: number) => ({
  sceneText: '', presentIds: [], rolls: [],
  combat: { round: 1, activeId: 'g', combatants: [{ id: 'g', name: 'ZZ Goblin', init: 9, hp: goblin, maxHp: 12, side: 'foe', conditions: [] }, { id: 'v', name: 'ZZ Varra', init: 5, hp: hero, maxHp: 20, side: 'pc', entityId: 'varra', conditions: [] }] },
})
const fight = (W: string, goblin: number, hero: number, more: Data = {}) => ({
  id: 's1', worldId: W, campaignId: 'c', number: 1, title: 'Mill', date: '', notes: '', recap: '', recordings: [], entityIds: [], visibility: 'gm', createdAt: now, startedAt: now, lectern: lectern(goblin, hero), ...more,
})
const campaign = (W: string) => ({ id: 'c', worldId: W, name: 'The Long Night', status: 'active', visibility: 'gm', description: '', createdAt: now })

/** A device with this world open and wholly in step with the cloud. `together`: the cloud has send_records. */
async function inStep(browser: Browser, together: boolean) {
  const W = `5f0e2f7a-1111-4222-8333-9444555590${String(++n).padStart(2, '0')}`
  const cloud = pagedCloud()
  cloud.together = together
  cloud.take([sent('worlds', world(W)), sent('campaigns', campaign(W)), sent('entities', page(W, 'olen')), sent('entities', varra(W, 20)), sent('entities', mira(W, 20)), sent('sessions', fight(W, 12, 20))], now)
  const b = await device(browser, cloud, stateFor(W))
  await b.page.getByRole('button', { name: /Open on this device/ }).click()
  await expect.poll(async () => ((await here(b.page, 'worlds', W))?.cloud as { sentWhole?: boolean } | undefined)?.sentWhole, { timeout: 40_000 }).toBe(true)
  await expect.poll(async () => !!(await here(b.page, 'sessions', 's1')), { timeout: 30_000 }).toBe(true)
  const { line } = b
  return {
    W,
    cloud,
    line,
    device: b.page,
    /** Changes a row here; just before that send lands, another device's rows do. */
    async crossing(table: string, id: string, mine: Data, theirs: () => Sent[]) {
      line.beforeSend = () => {
        line.beforeSend = undefined
        cloud.take(theirs())
      }
      await edit(b.page, table, id, mine)
      await comeBack(b.page)
      await expect.poll(() => line.beforeSend, { timeout: 30_000 }).toBeUndefined()
    },
    /** What the cloud and this device have of a row, once it is this. */
    async both(table: string, id: string, want: Data) {
      await expect.poll(() => cloud.data(table, id), { timeout: 30_000 }).toMatchObject(want)
      await expect.poll(() => here(b.page, table, id), { timeout: 30_000 }).toMatchObject(want)
    },
    hp: () => {
      const s = cloud.data('sessions', 's1') as unknown as { lectern: { combat: { combatants: { hp: number }[] } } }
      const p = cloud.data('entities', 'varra') as unknown as { fields: { value: string }[] }
      return [...s.lectern.combat.combatants.map((c) => c.hp), p.fields[0].value]
    },
    close: () => b.context.close(),
  }
}

test('a server without it: asked once, and then everything is sent as it always was, with nothing said', async ({ browser }) => {
  const t = await inStep(browser, false)
  // The moment is still open there: what is sent in it goes over the other device's, as today.
  await t.crossing('entities', 'olen', { summary: 'mine' }, () => [sent('entities', page(t.W, 'olen', { body: 'theirs', updatedAt: Date.now() }))])
  await t.both('entities', 'olen', { summary: 'mine', body: 'old' })
  // Found out with a tiny question, before the last look: no row goes twice, and nothing comes between that look and the send.
  expect(t.line.log).toEqual(['is it there', 'look', 'the ordinary way 1'])
  await edit(t.device, 'worlds', t.W, { description: 'A road.' })
  await edit(t.device, 'sessions', 's1', { lectern: lectern(7, 20) })
  await comeBack(t.device)
  await t.both('worlds', t.W, { description: 'A road.' })
  await expect.poll(t.hp).toEqual([7, 20, '20 / 20'])
  // And a change that came before the last look is merged by that, as today.
  let looked = 0
  t.line.beforeGet = (q) => {
    if (q.get('id')?.startsWith('in.') && !looked++) t.cloud.take([sent('entities', { ...t.cloud.data('entities', 'olen')!, body: 'theirs', updatedAt: Date.now() })])
  }
  await edit(t.device, 'entities', 'olen', { summary: 'mine again' })
  await comeBack(t.device)
  await t.both('entities', 'olen', { summary: 'mine again', body: 'theirs' })
  expect(t.line.log.filter((l) => l === 'is it there')).toHaveLength(1)
  expect(t.line.log.filter((l) => l.startsWith('in one step'))).toEqual([])
  await expect(t.device.locator('.save-warning')).toHaveCount(0)
  await t.close()
})

test('the function taken away in the middle of play: the same rows go the ordinary way, and no later one is tried with it', async ({ browser }) => {
  const t = await inStep(browser, true)
  await edit(t.device, 'entities', 'olen', { summary: 'one' })
  await comeBack(t.device)
  await t.both('entities', 'olen', { summary: 'one' })
  expect(t.line.log).toEqual(['is it there', 'look', 'in one step 1'])
  t.cloud.together = false
  await edit(t.device, 'entities', 'varra', { fields: [{ key: 'HP', value: '15 / 20' }], updatedAt: Date.now() })
  await edit(t.device, 'sessions', 's1', { lectern: lectern(7, 15) })
  await comeBack(t.device)
  await expect.poll(t.hp, { timeout: 30_000 }).toEqual([7, 15, '15 / 20'])
  expect(t.line.log.slice(3)).toEqual(['look', 'in one step 2', 'the ordinary way 2'])
  await edit(t.device, 'entities', 'olen', { summary: 'two' })
  await comeBack(t.device)
  await t.both('entities', 'olen', { summary: 'two' })
  expect(t.line.log.slice(6)).toEqual(['look', 'the ordinary way 1'])
  await expect(t.device.locator('.save-warning')).toHaveCount(0)
  await t.close()
})

test('an answer that says nothing about it (the server waking up): sent the ordinary way, and asked again before the next', async ({ browser }) => {
  const t = await inStep(browser, true)
  let bad = true
  await t.device.context().route(/\/rest\/v1\/rpc\/send_records/, (r) => (bad ? r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.' }) }) : r.fallback()))
  await edit(t.device, 'entities', 'olen', { summary: 'one' })
  await comeBack(t.device)
  await t.both('entities', 'olen', { summary: 'one' })
  expect(t.line.log).toEqual(['look', 'the ordinary way 1'])
  bad = false
  await edit(t.device, 'entities', 'olen', { summary: 'two' })
  await comeBack(t.device)
  await t.both('entities', 'olen', { summary: 'two' })
  expect(t.line.log.slice(2)).toEqual(['is it there', 'look', 'in one step 1'])
  await t.close()
})

test('a page’s text sent by another device in that moment stays, beside what was changed here', async ({ browser }) => {
  const t = await inStep(browser, true)
  await t.crossing('entities', 'olen', { summary: 'mine' }, () => [sent('entities', page(t.W, 'olen', { body: 'theirs', updatedAt: Date.now() }))])
  await t.both('entities', 'olen', { summary: 'mine', body: 'theirs' })
  await expect(t.device.locator('.save-warning')).toHaveCount(0)
  // The same words changed on both: this device's stand, the other's are in the page's history, and the GM is told. As after any pull.
  await t.crossing('entities', 'olen', { body: 'mine too' }, () => [sent('entities', { ...t.cloud.data('entities', 'olen')!, body: 'theirs too', updatedAt: Date.now() })])
  await t.both('entities', 'olen', { body: 'mine too' })
  await expect(t.device.locator('.save-warning')).toContainText('ZZ olen')
  await t.close()
})

test('a world’s coins changed by another device in that moment stay', async ({ browser }) => {
  const t = await inStep(browser, true)
  await t.crossing('worlds', t.W, { description: 'A road.' }, () => [sent('worlds', world(t.W, { partyCoin: [{ name: 'gp', amount: 250 }], updatedAt: Date.now() }))])
  await t.both('worlds', t.W, { description: 'A road.', partyCoin: [{ name: 'gp', amount: 250 }] })
  await expect(t.device.locator('.save-warning')).toHaveCount(0)
  await t.close()
})

test('a character in no fight, hurt on both devices in that moment: both count, and nobody is asked to check', async ({ browser }) => {
  const t = await inStep(browser, true)
  await t.crossing('entities', 'mira', { fields: [{ key: 'HP', value: '19 / 20' }] }, () => [sent('entities', mira(t.W, 15, Date.now()))])
  await t.both('entities', 'mira', { fields: [{ key: 'HP', value: '14 / 20' }] })
  await expect(t.device.locator('.save-warning')).toHaveCount(0)
  await t.close()
})

test('a fight hit by another device in that moment: every hit counts once, in the cloud at once, and a character’s page never goes up without its fight', async ({ browser }) => {
  const t = await inStep(browser, true)
  const other = () => [sent('sessions', fight(t.W, 7, 15, { sends: { 'the-other-one': Date.now() } })), sent('entities', varra(t.W, 15, Date.now()))]
  // Both hit both: 5 there and 1 here.
  await edit(t.device, 'entities', 'varra', { fields: [{ key: 'HP', value: '19 / 20' }] })
  await t.crossing('sessions', 's1', { lectern: lectern(11, 19) }, other)
  await expect.poll(t.hp, { timeout: 30_000 }).toEqual([6, 14, '14 / 20'])
  // A player on their phone changes the page alone: the page comes back, the fight waited for it, and both go up right.
  await edit(t.device, 'entities', 'varra', { fields: [{ key: 'HP', value: '13 / 20' }] })
  const before = t.line.sent.length
  await t.crossing('sessions', 's1', { lectern: lectern(6, 13) }, () => [sent('entities', { ...t.cloud.data('entities', 'varra')!, fields: [{ key: 'HP', value: '12 / 20' }], updatedAt: Date.now() })])
  await expect.poll(t.hp, { timeout: 30_000 }).toEqual([6, 11, '11 / 20'])
  expect(t.line.sent.slice(before).filter((r) => r.id === 'varra' || r.id === 's1').every((r) => (r as unknown as { together?: boolean }).together)).toBe(true)
  for (let i = 0; i < 2; i++) (await comeBack(t.device), await t.device.waitForTimeout(1500))
  expect(t.hp()).toEqual([6, 11, '11 / 20'])
  await expect(t.device.locator('.save-warning')).toHaveCount(0)
  await t.close()
})

test('the answer is lost after another device’s change was merged in that moment: nothing counts twice', async ({ browser }) => {
  const t = await inStep(browser, true)
  let sends = 0
  t.line.beforeSend = () => {
    if (++sends === 1) t.cloud.take([sent('sessions', fight(t.W, 7, 20, { sends: { 'the-other-one': Date.now() } }))])
    // The second send is the merged one: it arrives, and its answer doesn't.
    else if (sends === 2) t.line.lose = true
  }
  await edit(t.device, 'sessions', 's1', { lectern: lectern(11, 20) })
  await comeBack(t.device)
  await expect.poll(() => t.line.up, { timeout: 30_000 }).toBe(false)
  expect(t.hp()).toEqual([6, 20, '20 / 20'])
  t.line.beforeSend = undefined
  t.line.up = true
  for (let i = 0; i < 2; i++) (await comeBack(t.device), await t.device.waitForTimeout(1500))
  await expect.poll(t.hp, { timeout: 30_000 }).toEqual([6, 20, '20 / 20'])
  const s = await here<{ lectern: { combat: { combatants: { hp: number }[] } } }>(t.device, 'sessions', 's1')
  expect(s?.lectern.combat.combatants[0].hp).toBe(6)
  await t.close()
})

test('the browser sends the same request twice, and another device hits in between: every hit counts once', async ({ browser }) => {
  const t = await inStep(browser, true)
  // The first copy is in. The other device has heard it (the mark is still on the session), and hits the goblin for 5 and Varra for 5.
  t.line.between = () => {
    const s = structuredClone(t.cloud.data('sessions', 's1')) as Data & { sends: Record<string, number>; lectern: { combat: { combatants: { hp: number }[] } } }
    for (const c of s.lectern.combat.combatants) c.hp -= 5
    t.cloud.take([sent('sessions', { ...s, sends: { ...s.sends, 'the-other-one': Date.now() } }), sent('entities', varra(t.W, s.lectern.combat.combatants[1].hp, Date.now()))])
  }
  await edit(t.device, 'entities', 'varra', { fields: [{ key: 'HP', value: '19 / 20' }], updatedAt: Date.now() })
  await edit(t.device, 'sessions', 's1', { lectern: lectern(11, 19) })
  await comeBack(t.device)
  await expect.poll(() => t.line.between, { timeout: 30_000 }).toBeUndefined()
  for (let i = 0; i < 2; i++) (await comeBack(t.device), await t.device.waitForTimeout(1500))
  await expect.poll(t.hp, { timeout: 30_000 }).toEqual([6, 14, '14 / 20'])
  const s = await here<{ lectern: { combat: { combatants: { hp: number }[] } } }>(t.device, 'sessions', 's1')
  expect(s?.lectern.combat.combatants.map((c) => c.hp)).toEqual([6, 14])
  // The same, but it is a player on their phone who changes Varra's page alone in between: the fight is there as it was sent.
  t.line.between = () => t.cloud.take([sent('entities', { ...t.cloud.data('entities', 'varra')!, fields: [{ key: 'HP', value: '10 / 20' }], updatedAt: Date.now() })])
  await edit(t.device, 'entities', 'varra', { fields: [{ key: 'HP', value: '12 / 20' }], updatedAt: Date.now() })
  await edit(t.device, 'sessions', 's1', { lectern: lectern(6, 12) })
  await comeBack(t.device)
  await expect.poll(() => t.line.between, { timeout: 30_000 }).toBeUndefined()
  for (let i = 0; i < 2; i++) (await comeBack(t.device), await t.device.waitForTimeout(1500))
  await expect.poll(t.hp, { timeout: 30_000 }).toEqual([6, 10, '10 / 20'])
  await expect(t.device.locator('.save-warning')).toHaveCount(0)
  await t.close()
})

test('a page made or deleted by another device in that moment', async ({ browser }) => {
  const t = await inStep(browser, true)
  // Deleted there, changed here: it goes up again, as after any pull.
  await t.crossing('entities', 'olen', { summary: 'mine' }, () => [{ table_name: 'entities', id: 'olen', data: null, deleted: true }])
  await t.both('entities', 'olen', { summary: 'mine' })
  // The same new page on both (a file brought in on both, say): this device's stands, the other's is kept and told of.
  t.line.beforeSend = () => {
    t.line.beforeSend = undefined
    t.cloud.take([sent('entities', page(t.W, 'twin', { body: 'theirs' }))])
  }
  await putAll(t.device, [['entities', page(t.W, 'twin', { body: 'mine', updatedAt: Date.now() })]])
  await comeBack(t.device)
  await t.both('entities', 'twin', { body: 'mine' })
  expect(t.line.beforeSend).toBeUndefined()
  await expect(t.device.locator('.save-warning')).toContainText('ZZ twin')
  await t.close()
})

test('one row that keeps moving is sent three times at most, and goes with a later sync; what was sent beside it is in', async ({ browser }) => {
  const t = await inStep(browser, true)
  let sends = 0
  let busy = true
  t.line.beforeSend = () => {
    sends++
    if (busy) t.cloud.take([sent('entities', { ...t.cloud.data('entities', 'olen')!, body: `theirs ${sends}`, updatedAt: Date.now() })])
  }
  await edit(t.device, 'worlds', t.W, { description: 'A road.' })
  await edit(t.device, 'entities', 'olen', { summary: 'mine' })
  await comeBack(t.device)
  await expect.poll(() => sends, { timeout: 30_000 }).toBe(3)
  await expect.poll(() => t.cloud.data('worlds', t.W)?.description).toBe('A road.')
  expect(t.cloud.data('entities', 'olen')).toMatchObject({ summary: 'old', body: 'theirs 3' })
  busy = false
  // By itself: nobody presses anything.
  await t.both('entities', 'olen', { summary: 'mine', body: 'theirs 3' })
  expect(sends).toBe(4)
  await t.close()
})

test('what the cloud refuses is refused the same way: the thing too big stays here, the rest goes', async ({ browser }) => {
  const t = await inStep(browser, true)
  t.cloud.refuse = (rows) => (rows.some((r) => String(r.data?.body ?? '').length > 5000) ? { status: 400, body: { code: 'P0001', details: null, hint: 'row-too-big', message: 'It is too big for the cloud.' } } : undefined)
  await edit(t.device, 'worlds', t.W, { description: 'A road.' })
  await edit(t.device, 'entities', 'olen', { body: 'x'.repeat(6000) })
  await comeBack(t.device)
  await expect.poll(() => t.cloud.data('worlds', t.W)?.description, { timeout: 30_000 }).toBe('A road.')
  await t.device.waitForTimeout(1000)
  expect(t.cloud.data('entities', 'olen')?.body).toBe('old')
  await edit(t.device, 'entities', 'olen', { body: 'short' })
  await comeBack(t.device)
  await t.both('entities', 'olen', { body: 'short' })
  await t.close()
})

test('a world’s first sync goes the ordinary way: the person was asked whether to send over the cloud', async ({ browser }) => {
  const W = '5f0e2f7a-1111-4222-8333-944455559099'
  const cloud = pagedCloud()
  cloud.together = true
  cloud.take([sent('worlds', world(W)), sent('entities', page(W, 'olen', { body: 'in the cloud' }))], now)
  const b = await device(browser, cloud, stateFor(W))
  // (the app has made its database by then)
  await expect(b.page.getByRole('button', { name: /Open on this device/ })).toBeVisible({ timeout: 40_000 })
  await putAll(b.page, [['entities', page(W, 'olen', { body: 'here' })], ['worlds', world(W, { cloud: { enabled: true } })]])
  await b.page.reload()
  await comeBack(b.page)
  await expect.poll(() => cloud.data('entities', 'olen')?.body, { timeout: 40_000 }).toBe('here')
  expect(b.line.log.filter((l) => !l.startsWith('the ordinary way'))).toEqual([])
  await expect.poll(async () => ((await here(b.page, 'worlds', W))?.cloud as { sentWhole?: boolean } | undefined)?.sentWhole, { timeout: 30_000 }).toBe(true)
  await edit(b.page, 'entities', 'olen', { body: 'here again' })
  await comeBack(b.page)
  await expect.poll(() => cloud.data('entities', 'olen')?.body, { timeout: 30_000 }).toBe('here again')
  expect(b.line.log.slice(-3)).toEqual(['is it there', 'look', 'in one step 1'])
  await b.context.close()
})
