import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { putRows } from './lib/cloud'
import { allHere, comeBack, device, edit, here, pagedCloud, putAll, stateFor, type PagedCloud, type Sent } from './lib/pagedCloud'
import { stableStringify } from '../src/cloud/mergeParts'
import { letGo, noteSend, answered, markOf, stranger, type Agreed } from '../src/cloud/ownSends'

/**
 * What a device makes of what comes down when it has little to go by, or a lot comes at once (review-menders):
 * a world opened on a second device or by a co-GM, one last synced by an older version of the app, the same page
 * twice in one pull, a hit with pictures behind it, a fight far behind its character's page, and what is asked
 * once more before a send.
 */

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'laptop', 'sync doesn’t depend on the screen: once is enough')
  test.setTimeout(180_000)
})

type Data = Record<string, unknown>
const now = Date.now() - 600_000
let n = 0
/** Each test its own world. */
const newWorld = () => `5f0e2f7a-1111-4222-8333-9444555580${String(++n).padStart(2, '0')}`
const sent = (table_name: string, data: Data): Sent => ({ table_name, id: data.id as string, data })
const world = (id: string, more: Data = {}) => ({ id, name: 'Inbox world', description: '', system: 'D&D 5e (2024)', createdAt: now, updatedAt: now, ...more })
const npc = (W: string, id: string, more: Data = {}) => ({ id, worldId: W, type: 'npc', name: `ZZ ${id}`, summary: 'old', body: '', gmNotes: '', visibility: 'gm', tags: [], aliases: [], relations: [], fields: [], createdAt: now, updatedAt: now, ...more })
const varra = (W: string, hp: number, updatedAt = now) => npc(W, 'varra', { type: 'pc', name: 'ZZ Varra', fields: [{ key: 'HP', value: `${hp} / 20` }], updatedAt })
const fight = (W: string, goblin: number, hero: number, more: Data = {}) => ({
  id: 's1', worldId: W, campaignId: 'c', number: 1, title: 'Mill', date: '', notes: '', recap: '', recordings: [], entityIds: [], visibility: 'gm', createdAt: now, startedAt: now,
  lectern: { sceneText: '', presentIds: [], rolls: [], combat: { round: 1, activeId: 'g', combatants: [{ id: 'g', name: 'ZZ Goblin', init: 9, hp: goblin, maxHp: 12, side: 'foe', conditions: [] }, { id: 'v', name: 'ZZ Varra', init: 5, hp: hero, maxHp: 20, side: 'pc', entityId: 'varra', conditions: [] }] } },
  ...more,
})
const campaign = (W: string) => ({ id: 'c', worldId: W, name: 'The Long Night', status: 'active', visibility: 'gm', description: '', createdAt: now })
const asset = (W: string, i: number) => ({ id: `00000000-0000-4000-9000-${String(i).padStart(12, '0')}`, worldId: W, name: `p${i}.png`, mime: 'image/png', size: 6000, tags: [], visibility: 'gm', createdAt: now, updatedAt: now })
const hps = async (page: Page) => {
  const s = await here<{ lectern: { combat: { combatants: { hp: number }[] } } }>(page, 'sessions', 's1')
  const p = await here<{ fields: { value: string }[] }>(page, 'entities', 'varra')
  return [...(s?.lectern.combat.combatants.map((c) => c.hp) ?? []), p?.fields[0].value]
}

const real = (W: string) => world(W, { name: 'The Lantern Road', description: 'A road of lamps.', coins: [{ name: 'lamp', value: 1 }], gmScreen: { pages: ['e1'], rolls: [], hooks: { e1: [{ id: 'h1', text: 'the real villain' }] } } })
/** The world here has everything the cloud's row has, and one more change to it goes up onto it, not over it. */
async function wholeWorld(page: Page, cloud: PagedCloud, W: string) {
  await expect.poll(async () => (await here(page, 'worlds', W))?.description, { timeout: 30_000 }).toBe('A road of lamps.')
  for (let i = 0; i < 2; i++) (await comeBack(page), await page.waitForTimeout(1200))
  const { cloud: _c, ...mine } = (await here(page, 'worlds', W))!
  expect(mine).toMatchObject(real(W))
  await edit(page, 'worlds', W, { pinnedIds: ['e1'] })
  await comeBack(page)
  await expect.poll(() => cloud.data('worlds', W)?.pinnedIds, { timeout: 30_000 }).toEqual(['e1'])
  const { updatedAt: _u, ...rest } = real(W)
  expect(cloud.data('worlds', W)).toMatchObject(rest)
}

test('a world opened on a second device gets its own row too: description, system, coins and the GM’s things, and a change there keeps them (B1)', async ({ browser }) => {
  const W = newWorld()
  const cloud = pagedCloud()
  cloud.take([sent('worlds', real(W)), sent('entities', npc(W, 'e1'))], now)
  const b = await device(browser, cloud, stateFor(W))
  await b.page.getByRole('button', { name: /Open on this device/ }).click()
  await wholeWorld(b.page, cloud, W)
  await b.context.close()
})

test('a co-GM who joins gets the world’s own row, and their first change does not blank it for everyone (B1)', async ({ browser }) => {
  const W = newWorld()
  const cloud = pagedCloud()
  cloud.take([sent('worlds', real(W)), sent('entities', npc(W, 'e1'))], now)
  const b = await device(
    browser,
    cloud,
    stateFor(W, { links: { owner: '00000000-0000-4000-8000-0000000000bb' }, world_members: [{ world_id: W, user_id: '00000000-0000-4000-8000-0000000000aa', role: 'gm', display_name: 'Sam' }], rpc: { join_world: () => ({ body: W }) } }),
  )
  await b.page.goto('/join/a-link?as=gm')
  await b.page.getByLabel('What should the table call you?').fill('Sam')
  await b.page.getByRole('button', { name: 'Join as co-GM' }).click()
  await wholeWorld(b.page, cloud, W)
  await b.context.close()
})

test('the line drops as a world is opened on a second device, and the empty one is changed: the change goes onto the real world, not the blank over it', async ({ browser }) => {
  const W = newWorld()
  const cloud = pagedCloud()
  cloud.take([sent('worlds', real(W)), sent('entities', npc(W, 'e1'))], now)
  const b = await device(browser, cloud, stateFor(W))
  b.line.beforeGet = () => 'cut'
  await b.page.getByRole('button', { name: /Open on this device/ }).click()
  await expect.poll(async () => !!(await here(b.page, 'worlds', W)), { timeout: 30_000 }).toBe(true)
  await expect(b.page.getByRole('button', { name: 'Downloading…' })).toHaveCount(0, { timeout: 60_000 })
  const blank = (await here(b.page, 'worlds', W))!
  await edit(b.page, 'worlds', W, { pinnedIds: ['x'], gmScreen: { ...(blank.gmScreen as object), pages: ['e2'] } })
  b.line.beforeGet = undefined
  await comeBack(b.page)
  await expect.poll(() => cloud.data('worlds', W)?.pinnedIds, { timeout: 40_000 }).toEqual(['x'])
  for (const w of [cloud.data('worlds', W), await here(b.page, 'worlds', W)]) {
    expect(w).toMatchObject({ description: 'A road of lamps.', coins: [{ name: 'lamp', value: 1 }], gmScreen: { hooks: { e1: [{ id: 'h1', text: 'the real villain' }] } } })
    expect((w!.gmScreen as { pages: string[] }).pages.toSorted()).toEqual(['e1', 'e2'])
  }
  await b.context.close()
})

test('a world whose notes hold no copy (as an older version left them): what changed elsewhere is taken, what changed here is merged, and nothing goes over the cloud (B1)', async ({ browser }) => {
  const W = newWorld()
  const cloud = pagedCloud()
  const was: [string, Data][] = [
    ['worlds', world(W)],
    ['campaigns', campaign(W)],
    ['entities', varra(W, 20)],
    ['entities', npc(W, 'plain')],
    ['entities', npc(W, 'both')],
    ['entities', npc(W, 'same')],
    ['entities', npc(W, 'odd')],
    ['maps', { id: 'm', worldId: W, name: 'Map', imageId: 'none', width: 10, height: 10, visibility: 'gm', createdAt: now }],
    ['pins', { id: 'pin', worldId: W, mapId: 'm', x: 1, y: 1, kind: 'point', label: 'old', note: '', visibility: 'gm' }],
    ['sessions', fight(W, 12, 20)],
    ['boards', { id: 'bd', worldId: W, name: 'Board', cards: [], strings: [], createdAt: now, updatedAt: now }],
    ['sounds', { id: 'so', worldId: W, name: 'Rain', url: '', createdAt: now }],
    ['reputation', { id: 'r', worldId: W, of: 'party', reach: 1, lean: 0, notes: [], history: [] }],
  ]
  // Changed on another device since.
  const t = now + 300_000
  const elsewhere: Record<string, Data> = {
    [W]: { description: 'Theirs.', updatedAt: t }, c: { description: 'Theirs.' }, plain: { summary: 'Theirs.', updatedAt: t }, both: { body: 'Theirs.', updatedAt: t }, same: { summary: 'Theirs.', updatedAt: t }, odd: { summary: 'Theirs.', updatedAt: t },
    m: { name: 'Theirs' }, pin: { label: 'Theirs' }, bd: { name: 'Theirs' }, so: { name: 'Theirs' }, r: { reach: 2 },
  }
  cloud.take(was.map(([table, d]) => sent(table, d.id === 'varra' ? varra(W, 15, t) : d.id === 's1' ? fight(W, 7, 15) : { ...d, ...elsewhere[d.id as string] })), t)
  const b = await device(browser, cloud, stateFor(W))
  // Changed here since: two pages, one of them in the same place as there, and the one whose note nobody can read.
  const mine: Record<string, Data> = { both: { summary: 'Mine.' }, same: { summary: 'Mine.' }, odd: { summary: 'Mine.' }, [W]: { cloud: { enabled: true, lastPulledAt: new Date(now + 1000).toISOString(), pullVersion: 2, transcriptRows: true }, pinnedIds: ['plain'] } }
  await b.page.waitForTimeout(1000)
  await putAll(b.page, [
    ...was.map(([table, d]): [string, Data] => ['syncMeta', { key: `${table}:${d.id}`, worldId: W, hash: d.id === 'odd' ? 'a sum of some other kind' : stableStringify(d) }]),
    ...was.map(([table, d]): [string, Data] => [table, { ...d, ...mine[d.id as string] }]),
  ])
  await b.page.reload()
  await comeBack(b.page)
  await expect.poll(async () => (await here(b.page, 'entities', 'plain'))?.summary, { timeout: 40_000 }).toBe('Theirs.')
  await expect.poll(() => cloud.data('worlds', W)?.pinnedIds, { timeout: 40_000 }).toEqual(['plain'])
  for (let i = 0; i < 2; i++) (await comeBack(b.page), await b.page.waitForTimeout(1500))
  // The same here and in the cloud: theirs, with what was changed here.
  const all = [(table: string, id: string) => here(b.page, table, id), async (table: string, id: string) => cloud.data(table, id)]
  for (const get of all) {
    expect(await get('worlds', W)).toMatchObject({ description: 'Theirs.', pinnedIds: ['plain'] })
    for (const [table, id] of [['campaigns', 'c'], ['maps', 'm'], ['pins', 'pin'], ['boards', 'bd'], ['sounds', 'so'], ['reputation', 'r']]) expect(await get(table, id), table).toMatchObject(elsewhere[id])
    expect(await get('entities', 'both')).toMatchObject({ summary: 'Mine.', body: 'Theirs.' })
    expect(await get('entities', 'same')).toMatchObject({ summary: 'Mine.' })
    expect(await get('entities', 'odd')).toMatchObject({ summary: 'Mine.' })
  }
  expect(await hps(b.page)).toEqual([7, 15, '15 / 20'])
  // Only what was changed here was sent.
  expect([...new Set(b.line.sent.map((r) => r.id))].toSorted()).toEqual([W, 'both', 'odd', 'same'].toSorted())
  // The other version of the two that couldn't be put together is kept, once, and the GM is told.
  const kept = (await allHere<{ entityId: string; reason: string; entity: { summary: string } }>(b.page, 'history')).filter((h) => h.reason === 'conflict').map((h) => [h.entityId, h.entity.summary])
  expect(kept.toSorted()).toEqual([['odd', 'Theirs.'], ['same', 'Theirs.']])
  await expect(b.page.locator('.save-warning')).toContainText(/“ZZ same”|“ZZ odd”/)
  await b.context.close()
})

test('a page changed, and another deleted, on the laptop while a long pull is being read come down twice: the later one counts (S1)', async ({ browser }) => {
  const W = newWorld()
  const cloud = pagedCloud()
  const id = (i: number) => `e${String(i).padStart(4, '0')}`
  cloud.take([sent('worlds', world(W))], now)
  // Fifty sessions first, so the pages fall in hundreds that run on from one answer of the cloud into the next.
  for (let i = 0; i < 50; i++) cloud.take([sent('sessions', { ...fight(W, 1, 1), id: `t${i}`, lectern: undefined, startedAt: undefined })], now + 1)
  for (let i = 0; i < 481; i++) cloud.take([sent('entities', npc(W, id(i), i === 445 ? { type: 'pc' } : {}))], now + 10 + i)
  const b = await device(browser, cloud, stateFor(W))
  let done = false
  b.line.beforeGet = (q) => {
    if (!q.get('or') || done) return
    done = true
    cloud.take([sent('entities', npc(W, id(440), { summary: 'NEW' })), { table_name: 'entities', id: id(441), data: null, deleted: true }, sent('entities', npc(W, id(445), { summary: 'NEW' }))])
  }
  await b.page.getByRole('button', { name: /Open on this device/ }).click()
  await expect.poll(async () => !!(await here(b.page, 'entities', id(480))), { timeout: 60_000 }).toBe(true)
  for (let i = 0; i < 2; i++) (await comeBack(b.page), await b.page.waitForTimeout(1500))
  expect(done).toBe(true)
  for (const i of [440, 445]) expect([(await here(b.page, 'entities', id(i)))?.summary, cloud.data('entities', id(i))?.summary]).toEqual(['NEW', 'NEW'])
  expect(await here(b.page, 'entities', id(441))).toBeUndefined()
  expect(cloud.data('entities', id(441))).toBeNull()
  expect(b.line.sent).toEqual([])
  await b.context.close()
})

/** A second device in the fight, everything agreed with the cloud. */
async function atTheTable(browser: Parameters<typeof device>[0], W: string, more: Sent[] = []) {
  const cloud = pagedCloud()
  cloud.take([sent('worlds', world(W)), sent('campaigns', campaign(W)), sent('entities', varra(W, 20)), sent('sessions', fight(W, 12, 20)), ...more], now)
  const b = await device(browser, cloud, stateFor(W))
  await b.page.getByRole('button', { name: /Open on this device/ }).click()
  await expect.poll(async () => (await here(b.page, 'entities', 'varra')) && !!(await here(b.page, 'sessions', 's1')), { timeout: 60_000 }).toBe(true)
  const lectern = async () => {
    await b.page.goto(`/w/${W}/s/s1/lectern`)
    await expect(b.page.getByRole('button', { name: 'Damage ZZ Goblin by 1' })).toBeVisible({ timeout: 40_000 })
  }
  return { ...b, cloud, lectern }
}

test('a hit does not wait for the pictures that came with it, and closing the app before the last one keeps it (S2)', async ({ browser }) => {
  const W = newWorld()
  const { page, context, cloud, line } = await atTheTable(browser, W)
  await page.waitForTimeout(2500)
  let go: () => void = () => {}
  const never = new Promise<void>((r) => (go = r))
  line.beforeFile = () => (line.files > 2 ? never : Promise.resolve())
  // The pictures come before the hit in the cloud's order.
  cloud.take([1, 2, 3, 4].map((i) => sent('assets', asset(W, i))))
  cloud.take([sent('entities', npc(W, 'late')), sent('entities', varra(W, 15, Date.now())), sent('sessions', fight(W, 7, 15))])
  await comeBack(page)
  await expect.poll(() => hps(page), { timeout: 30_000 }).toEqual([7, 15, '15 / 20'])
  expect(await here(page, 'entities', 'late')).toBeTruthy()
  await expect.poll(() => line.files, { timeout: 30_000 }).toBe(3)
  expect((await allHere(page, 'assets')).length).toBe(2)
  // Closed there, and opened again: the hit is still there, and the rest of the pictures come.
  line.beforeFile = undefined
  await page.reload()
  go()
  expect(await hps(page)).toEqual([7, 15, '15 / 20'])
  await expect.poll(async () => (await allHere(page, 'assets')).length, { timeout: 40_000 }).toBe(4)
  expect(line.sent).toEqual([])
  await context.close()
})

test('a character’s page that comes down long before their fight waits for it: only the fight says that this device’s hit is in both already', async ({ browser }) => {
  const W = newWorld()
  const { page, context, cloud, line, lectern } = await atTheTable(browser, W)
  await lectern()
  await page.waitForTimeout(2000)
  // The cloud takes the hit, and the answer is lost.
  line.lose = true
  await page.getByRole('button', { name: 'Damage ZZ Varra by 5' }).click()
  await expect.poll(() => line.up, { timeout: 40_000 }).toBe(false)
  const { sends } = cloud.data('sessions', 's1') as { sends: Data }
  // Another device hits once more, and between the page and the fight come more than five hundred others.
  const at = Date.now()
  cloud.take([sent('entities', varra(W, 14, at))], at)
  for (let i = 0; i < 520; i++) cloud.take([sent('entities', npc(W, `x${String(i).padStart(3, '0')}`))], at + 1 + i)
  cloud.take([sent('sessions', fight(W, 12, 14, { sends: { ...sends, other: at } }))], at + 600)
  line.up = true
  await comeBack(page)
  await expect.poll(async () => !!(await here(page, 'entities', 'x519')), { timeout: 60_000 }).toBe(true)
  await comeBack(page)
  await page.waitForTimeout(4000)
  expect(await hps(page)).toEqual([12, 14, '14 / 20'])
  expect(cloud.data('entities', 'varra')).toMatchObject({ fields: [{ value: '14 / 20' }] })
  await context.close()
})

test('another device sends a page between this one’s pull and its send: it is looked at once more, and both changes stay', async ({ browser }) => {
  const W = newWorld()
  const { page, context, cloud, line } = await atTheTable(browser, W, [sent('entities', npc(W, 'olen'))])
  await page.waitForTimeout(3000)
  let looked = 0
  line.beforeGet = (q) => {
    if (q.get('id')?.startsWith('in.') && !looked++) cloud.take([sent('entities', npc(W, 'olen', { body: 'Theirs.', updatedAt: Date.now() }))])
  }
  await edit(page, 'entities', 'olen', { summary: 'mine' })
  await comeBack(page)
  await expect.poll(() => cloud.data('entities', 'olen'), { timeout: 40_000 }).toMatchObject({ summary: 'mine', body: 'Theirs.' })
  expect(line.sent.filter((r) => r.id === 'olen').every((r) => (r.data as Data).body === 'Theirs.')).toBe(true)
  await context.close()
})

test('when that last look gets no answer nothing is sent, and it goes with the next try', async ({ browser }) => {
  const W = newWorld()
  const { page, context, cloud, line } = await atTheTable(browser, W, [sent('entities', npc(W, 'olen'))])
  await page.waitForTimeout(3000)
  let looked = 0
  line.beforeGet = (q) => (q.get('id')?.startsWith('in.') ? (looked++, 'cut') : undefined)
  await edit(page, 'entities', 'olen', { summary: 'mine' })
  await comeBack(page)
  await expect.poll(() => looked, { timeout: 40_000 }).toBeGreaterThan(0)
  await page.waitForTimeout(2000)
  expect(line.sent).toEqual([])
  line.beforeGet = undefined
  await comeBack(page)
  await expect.poll(() => cloud.data('entities', 'olen')?.summary, { timeout: 40_000 }).toBe('mine')
  await context.close()
})

test('two devices with one made-up name: the one that sees a number it never sent takes a new name, and its hit that never arrived is not taken for sent', async ({ browser }) => {
  const W = newWorld()
  const { page, context, cloud, line, lectern } = await atTheTable(browser, W)
  await page.evaluate(() => localStorage.setItem('atlas.syncDevice', 'twin'))
  await lectern()
  await page.waitForTimeout(2000)
  line.mute = true
  await page.getByRole('button', { name: 'Damage ZZ Goblin by 5' }).click()
  // Written down as sent, though it never came through.
  await expect.poll(async () => ((await here<{ own?: unknown[] }>(page, 'syncMeta', 'sessions:s1'))?.own ?? []).length, { timeout: 40_000 }).toBeGreaterThan(0)
  cloud.take([sent('sessions', fight(W, 11, 20, { sends: { twin: Date.now() + 1000 } }))])
  line.mute = false
  await comeBack(page)
  const goblin = () => (cloud.data('sessions', 's1') as ReturnType<typeof fight>).lectern.combat.combatants[0].hp
  await expect.poll(goblin, { timeout: 40_000 }).toBe(6)
  expect((await hps(page))[0]).toBe(6)
  const name = await page.evaluate(() => localStorage.getItem('atlas.syncDevice'))
  expect(name).not.toBe('twin')
  expect(Object.keys((cloud.data('sessions', 's1') as { sends: object }).sends).toSorted()).toEqual(['twin', name].toSorted())
  // Whether it had arrived can't be told: the lower stands, and the GM is asked to check.
  await expect(page.locator('.save-warning')).toContainText('ZZ Goblin')
  await context.close()
})

test('a session’s sync note lets go of what it sent ten minutes ago, and a mark an older version left on the session is taken off (S3)', async ({ browser }) => {
  // The sums: only what is in the cloud and old goes.
  const T = 1.8e12
  let meta: Agreed = { base: { id: 's', lectern: { a: 0 } } }
  for (let i = 1; i <= 3; i++) {
    const at = T + i * 1000
    const { metas, n } = noteSend([{ meta, sent: { id: 's', lectern: { a: i } }, hash: `h${i}` }], 'me', at)
    meta = i < 3 ? { ...metas[0], ...answered(metas[0], n, { id: 's', lectern: { a: i } }, markOf(metas[0], 'me', n), true, at) } : metas[0]
  }
  expect(meta.own).toHaveLength(3)
  expect(letGo(meta, T + 60_000)).toBe(meta)
  expect(letGo(meta, T + 700_000).own!.map((s) => s.hash)).toEqual(['h3'])
  expect(stranger(meta, 'me', { me: meta.own![2].n })).toBe(false)
  expect(stranger(meta, 'me', { me: meta.own![2].n + 1 })).toBe(true)

  const W = newWorld()
  const { page, context, line } = await atTheTable(browser, W)
  await page.waitForTimeout(3000)
  const old = Date.now() - 11 * 60_000
  const note = (await here<Agreed & { key: string; base: Data }>(page, 'syncMeta', 'sessions:s1'))!
  await putRows(page, 'syncMeta', [{ ...note, upto: old, own: [{ n: old, by: 'me', at: old, hash: 'h', base: note.base, sent: note.base }] }])
  await putRows(page, 'sessions', [{ ...(await here(page, 'sessions', 's1'))!, sends: { other: 1 } } as { id: string }])
  await comeBack(page)
  await expect.poll(async () => (await here<Agreed>(page, 'syncMeta', 'sessions:s1'))!.own, { timeout: 30_000 }).toBeUndefined()
  expect((await here<Agreed>(page, 'syncMeta', 'sessions:s1'))!.base).toEqual(note.base)
  await expect.poll(async () => 'sends' in (await here(page, 'sessions', 's1'))!, { timeout: 30_000 }).toBe(false)
  expect(line.sent).toEqual([])
  await context.close()
})

test('a first sync cut off between its pull and its send says nothing when it is carried on; a picture painted for players is no clash; a new page whose answer was lost and that changed elsewhere is', async ({ browser }) => {
  const W = newWorld()
  const cloud = pagedCloud()
  const map = (id: string, more: Data) => ({ id, worldId: W, name: 'The Mill', imageId: 'none', width: 10, height: 10, visibility: 'gm', createdAt: now, ...more })
  cloud.take([sent('worlds', world(W)), sent('maps', map('m1', { playerImageId: 'theirs' })), sent('maps', map('m2', { playerImageId: 'theirs', fog: { on: true, shapes: [], imageId: 'theirs' } })), sent('entities', npc(W, 'e1', { summary: 'Theirs.' }))], now)
  const b = await device(browser, cloud, stateFor(W))
  await b.page.waitForTimeout(1000)
  // Pulled once already, and nothing noted but one map, by a note nobody can read.
  await putAll(b.page, [
    ['worlds', world(W, { cloud: { enabled: true, lastPulledAt: new Date(now + 1000).toISOString(), pullVersion: 2, transcriptRows: true } })],
    ['maps', map('m1', { playerImageId: 'mine' })],
    ['maps', map('m2', { playerImageId: 'mine', fog: { on: true, shapes: [], imageId: 'mine' } })],
    ['syncMeta', { key: 'maps:m2', worldId: W, hash: 'a sum of some other kind' }],
    ['entities', npc(W, 'e1', { summary: 'Mine.' })],
  ])
  await b.page.reload()
  await comeBack(b.page)
  await expect.poll(() => ['m1', 'm2'].map((id) => cloud.data('maps', id)?.playerImageId), { timeout: 40_000 }).toEqual(['mine', 'mine'])
  await expect.poll(() => cloud.data('entities', 'e1')?.summary, { timeout: 40_000 }).toBe('Mine.')
  await b.page.waitForTimeout(1500)
  expect(await allHere(b.page, 'bin')).toEqual([])
  expect(await allHere(b.page, 'history')).toEqual([])
  await expect(b.page.locator('.save-warning')).toHaveCount(0)

  // Now a page made here: the cloud takes it, the answer is lost, and another device changes it.
  b.line.lose = true
  await putAll(b.page, [['entities', npc(W, 'fresh', { summary: 'Mine.' })]])
  await comeBack(b.page)
  await expect.poll(() => b.line.up, { timeout: 40_000 }).toBe(false)
  cloud.take([sent('entities', npc(W, 'fresh', { summary: 'Theirs.', updatedAt: Date.now() }))])
  // (The app closed meanwhile: that everything was sent once is remembered.)
  await b.page.reload()
  b.line.up = true
  await comeBack(b.page)
  await expect.poll(async () => (await allHere<{ entity: Data }>(b.page, 'history')).map((h) => [h.entity.id, h.entity.summary]), { timeout: 40_000 }).toEqual([['fresh', 'Theirs.']])
  await expect(b.page.locator('.save-warning')).toContainText('“ZZ fresh”')
  await b.context.close()
})
