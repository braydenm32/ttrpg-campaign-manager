import type { Browser, BrowserContext, Page, Route, WebSocketRoute } from '@playwright/test'
import { expect, open, test, type Device } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { CLOUD_ID, ME, memberPayload, memberServer, MEMBER_WORLD } from './lib/member'
import { getRecord } from './lib/records'
import { PORT } from './lib/server'
import { cloudLimit, heldNotes } from '../src/cloud/cloudLimits'
import { MODELS, claudeCost, addUsage, noUsage } from '../src/ai/claude'

/**
 * The app's side of the server changes of 31 December 2026, each against a server that has the change
 * and against one that hasn't (the app then does what it did before). The server's own side is
 * supabase/tests (gms_hear_changes, cloud_limits, world_places, cogm_links_run_out, portraits_make_room,
 * invite_check, newest_claudes). Laptop only; the join screen's sizes are looked at in small.spec.ts.
 *  - a GM's app hears of changes on a private room, and settings say a few seconds only then (S1);
 *  - what the cloud has no room for stays here with a note, and the rest still syncs (S3);
 *  - a deleted world's place that isn't yours is said in words (S7);
 *  - a co-GM link shows its last day, and says when it has run out (S8);
 *  - a player's old portraits go when a new one is in, one taken off goes, a full world says so (S11);
 *  - an invite opened signed out names its world, or says at once that it's dead (S13);
 *  - the players' Archivist offers the newest Claudes where the server takes them (S14);
 *  - a room the server refuses is not asked for again and again, and a player taken out of a world
 *    leaves the live table at once (G9, G14), and one whose world leaves the cloud is told so (LIVE-7).
 */

test.skip(({ device }) => device !== 'laptop', 'laptop only')
test.describe.configure({ timeout: 120_000 })

async function freshContext(browser: Browser, device: Device) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: device === 'phone' ? { width: 390, height: 844 } : { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

const NO_FUNCTION = { status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function in the schema cache' }) }
const SAYS_NO = 'Unauthorized: You do not have permissions to read from this Channel topic'

/**
 * A pretend realtime server that lets the app into the rooms `lets` allows and refuses the rest in the
 * real one's words. `joins` lists every time a room was asked for, `in` the rooms the app is in now.
 */
async function rooms(page: Page | BrowserContext, lets: (topic: string) => boolean) {
  const joins: { topic: string; config: Record<string, unknown> }[] = []
  const inside = new Set<string>()
  const sent: { topic: string; event: string; payload: Record<string, unknown> }[] = []
  let socket: WebSocketRoute | undefined
  await page.routeWebSocket(/supabase\.co\/realtime/, (ws) => {
    socket = ws
    ws.onMessage((m) => {
      if (typeof m !== 'string') {
        const [, joinRef, ref, topicLength, eventLength, metaLength] = m
        let at = 7 + joinRef + ref
        const take = (n: number) => m.subarray(at, (at += n)).toString('utf8')
        const topic = take(topicLength).replace(/^realtime:/, '')
        const event = take(eventLength)
        at += metaLength
        sent.push({ topic, event, payload: JSON.parse(m.subarray(at).toString('utf8') || '{}') })
        return
      }
      const [joinRef, ref, full, event, payload] = JSON.parse(m) as [string | null, string | null, string, string, { config?: Record<string, unknown> }]
      const topic = full.replace(/^realtime:/, '')
      let reply: object = { status: 'ok', response: {} }
      if (event === 'phx_join') {
        const config = payload.config ?? {}
        joins.push({ topic, config })
        const wants = (config.postgres_changes as object[] | undefined) ?? []
        if (!lets(topic)) reply = { status: 'error', response: { reason: `${SAYS_NO}: ${topic}` } }
        else {
          inside.add(topic)
          reply = { status: 'ok', response: { postgres_changes: wants.map((w, i) => ({ id: i + 1, ...w })) } }
        }
      }
      if (event === 'phx_leave') inside.delete(topic)
      if (ref !== null) ws.send(JSON.stringify([joinRef, ref, full, 'phx_reply', reply]))
    })
  })
  const send = (topic: string, event: string, payload: object) => socket!.send(JSON.stringify([null, null, `realtime:${topic}`, event, payload]))
  return {
    joins,
    inside,
    sent,
    asked: (topic: string) => joins.filter((j) => j.topic === topic).length,
    say: (topic: string, event: string, payload: object) => send(topic, 'broadcast', { type: 'broadcast', event, payload }),
    /** A row changed on another device, as Supabase passes it on. */
    changed: (topic: string, row: Record<string, unknown>) =>
      send(topic, 'postgres_changes', { ids: [1], data: { schema: 'public', table: 'records', type: 'UPDATE', commit_timestamp: '2026-12-31T00:00:00Z', columns: [], record: row, old_record: {}, errors: null } }),
  }
}

const cloud = (more: Record<string, unknown> = {}) =>
  ({ worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [], links: { share_token: null, invite_token: null }, gm_invites: [], ...more }) as unknown as CloudState

/** A GM signed in with one synced world of their own. Gives its address and id. */
async function gmWorld(context: BrowserContext, state: CloudState, name = 'The Lantern Road', synced = true) {
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel(/Running a game in it/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  const at = new URL(page.url()).pathname.split('/').slice(0, 3).join('/')
  const row = await page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction('worlds').objectStore('worlds').getAll()
          get.onsuccess = () => (req.result.close(), resolve(get.result[0]))
        }
      }),
  )
  state.worldId = row.id as string
  if (synced) await putRows(page, 'worlds', [{ ...row, cloud: { enabled: true } }])
  return { page, at, id: row.id as string, row }
}

test.describe('sums (no browser)', () => {
  test('a limit is known by the server’s hint, and said with what it held back', () => {
    expect(cloudLimit({ code: 'P0001', message: 'x', hint: 'row-too-big' })).toBe('row-too-big')
    expect(cloudLimit({ code: 'P0001', message: 'x', hint: 'world-full' })).toBe('world-full')
    expect(cloudLimit({ code: '23514', message: 'violates check constraint', hint: null })).toBeUndefined()
    expect(cloudLimit(undefined)).toBeUndefined()
    expect(heldNotes('W', undefined)).toEqual([])
    const one = heldNotes('W', new Map([['a', { label: 'Atlas', why: 'row-too-big' }]]))
    expect(one).toHaveLength(1)
    expect(one[0]).toContain('“Atlas” is too big for the cloud')
    const both = heldNotes('W', new Map([['a', { label: 'Atlas', why: 'row-too-big' }], ['b', { label: 'B', why: 'world-full' }], ['c', { label: 'C', why: 'world-full' }]]))
    expect(both).toHaveLength(2)
    expect(both[1]).toContain('2 new things stay on this device only')
  })

  test('Haiku’s two prices, and the 5.6 models at their own', () => {
    expect(claudeCost('claude-haiku-5-5', 100_000, 0)).toBeCloseTo(0.01, 6)
    expect(claudeCost('claude-haiku-5-5', 100_001, 0)).toBeCloseTo(0.05, 5)
    const u = addUsage(noUsage(), 'claude-haiku-5-5', { model: 'claude-haiku-5-5', usage: { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 200_000 } })
    expect(u.usd).toBeCloseTo((1000 * 0.5 + 1000 * 2.5 + 200_000 * 0.05) / 1e6, 9)
    for (const [now, was] of [['claude-opus-5-6', 'claude-opus-5-5'], ['claude-sonnet-5-6', 'claude-sonnet-5-5']] as const) expect({ ...MODELS[now], name: '' }).toEqual({ ...MODELS[was], name: '' })
  })
})

test('a GM’s app hears of a change elsewhere on a private room, and settings say a few seconds (S1)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state = cloud()
    await fakeCloud(context, state)
    const live = await rooms(context, () => true)
    let pulls = 0
    await context.route('**/rest/v1/records?*', (route) => (route.request().method() === 'GET' && pulls++, route.fallback()))
    const { page, at, id } = await gmWorld(context, state)
    await open(page, `${at}/settings?tab=players`)
    const sync = page.locator('#settings-sync')
    await expect(sync).toContainText('shows here within a few seconds')
    const room = `records:${id}`
    expect(live.joins.find((j) => j.topic === room)?.config.private).toBe(true)
    await page.waitForTimeout(1500)
    const before = pulls
    live.changed(room, { world_id: id, table_name: 'entities', id: 'from-elsewhere', data: { id: 'from-elsewhere', worldId: id, name: 'New' }, deleted: false })
    await expect.poll(() => pulls, { timeout: 8000 }).toBeGreaterThan(before)
  } finally {
    await context.close()
  }
})

test('refused that room (the server before the change), it asks once, says about five minutes, and syncs as before (S1)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state = cloud()
    await fakeCloud(context, state)
    const live = await rooms(context, (t) => !t.startsWith('records:'))
    const { page, at, id } = await gmWorld(context, state)
    await open(page, `${at}/settings?tab=players`)
    const sync = page.locator('#settings-sync')
    await expect(sync).toContainText('Sync is on.')
    await expect(sync).toContainText('within about five minutes')
    await expect.poll(() => live.asked(`records:${id}`)).toBeGreaterThan(0)
    const asked = live.asked(`records:${id}`)
    await page.getByRole('button', { name: 'Sync now' }).click()
    await page.waitForTimeout(12_000)
    expect(live.asked(`records:${id}`)).toBe(asked)
    await expect(sync).not.toContainText('a few seconds')
    await expect(sync).toContainText('Last synced')
  } finally {
    await context.close()
  }
})

/** Answers uploads as a server with the cloud's limits does, and keeps what got in. */
async function limited(context: BrowserContext, refuse: (rows: { id: string; table_name: string; data: { name?: string } | null; deleted: boolean }[]) => { message: string; hint: string } | undefined) {
  const kept = new Map<string, unknown>()
  let posts = 0
  await context.route('**/rest/v1/records?*', (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    posts++
    const rows = [route.request().postDataJSON()].flat()
    const no = refuse(rows)
    if (no) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', details: null, ...no }) })
    for (const r of rows) kept.set(`${r.table_name}:${r.id}`, r)
    return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' })
  })
  return { kept, posts: () => posts }
}

const pageRow = (worldId: string, id: string, name: string) => ({ id, worldId, type: 'lore', name, summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: 1, updatedAt: 1 })

test('a page too big for the cloud stays here with a note, and everything else goes up (S3)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state = cloud()
    await fakeCloud(context, state)
    await rooms(context, () => true)
    const up = await limited(context, (rows) => (rows.some((r) => r.data?.name === 'The Giant Page') ? { message: 'It is too big for the cloud, which keeps up to 2 MB of writing for each page, map or session. Split it in two, or make it shorter.', hint: 'row-too-big' } : undefined))
    const { page, at, id } = await gmWorld(context, state)
    await putRows(page, 'entities', [pageRow(id, 'p-a', 'Before'), pageRow(id, 'p-b', 'The Giant Page'), pageRow(id, 'p-c', 'After')])
    await open(page, `${at}/settings?tab=players`)
    const note = page.locator('#settings-sync .notice', { hasText: 'too big for the cloud' })
    await expect(note).toContainText('The Giant Page')
    await expect(note).toContainText('Everything else still syncs')
    await expect(page.locator('#settings-sync')).toContainText('Last synced')
    expect(up.kept.has('entities:p-a')).toBe(true)
    expect(up.kept.has('entities:p-c')).toBe(true)
    expect(up.kept.has('entities:p-b')).toBe(false)
    // Made shorter (another name stands in for that here), it goes, and the note with it.
    await putRows(page, 'entities', [{ ...pageRow(id, 'p-b', 'The Smaller Page'), updatedAt: 2 }])
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect.poll(() => up.kept.has('entities:p-b')).toBe(true)
    await expect(note).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('a full world: new things wait here, changes and deletes still go, without a request for each (S3)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state = cloud()
    await fakeCloud(context, state)
    await rooms(context, () => true)
    let full = false
    const seen = new Set<string>()
    const up = await limited(context, (rows) => {
      if (full && rows.some((r) => !seen.has(r.id))) return { message: 'This world has reached the most the cloud keeps for one world: 50,000 things (pages, pins, files and so on). Delete some you no longer need, then sync again.', hint: 'world-full' }
      rows.forEach((r) => seen.add(r.id))
    })
    const { page, at, id } = await gmWorld(context, state)
    await putRows(page, 'entities', [pageRow(id, 'p-old', 'An old page')])
    await open(page, `${at}/settings?tab=players`)
    await expect.poll(() => up.kept.has('entities:p-old')).toBe(true)
    full = true
    const posts = up.posts()
    await putRows(page, 'entities', [{ ...pageRow(id, 'p-old', 'An old page, changed'), updatedAt: 2 }, ...Array.from({ length: 60 }, (_, i) => pageRow(id, `p-new-${i}`, `New page ${i}`))])
    await page.getByRole('button', { name: 'Sync now' }).click()
    const note = page.locator('#settings-sync .notice', { hasText: 'reached the most the cloud keeps' })
    await expect(note).toContainText('60 new things stay on this device only')
    await expect.poll(() => JSON.stringify(up.kept.get('entities:p-old'))).toContain('changed')
    expect(up.posts() - posts).toBeLessThan(12)
    // Room again: they go up at the next whole look.
    full = false
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect.poll(() => up.kept.has('entities:p-new-59')).toBe(true)
    await expect(note).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('a world whose place in the cloud is someone else’s says so, and stays on this device (S7)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state = cloud()
    await fakeCloud(context, state)
    await rooms(context, () => true)
    const WHY = 'This world’s place in the cloud belongs to the account that first put it there, so only that account can upload it again. Ask them to, or keep working on this device.'
    await context.route('**/rest/v1/cloud_worlds?*', (route) => (route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': '*/0' }, body: (route.request().headers().accept ?? '').includes('object') ? 'null' : '[]' }) : route.fallback()))
    await context.route('**/rest/v1/cloud_worlds', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: WHY, details: null, hint: 'place-kept' }) }) : route.fallback()))
    const { page, at, id } = await gmWorld(context, state, 'The Lantern Road', false)
    await open(page, `${at}/settings?tab=players`)
    await page.getByRole('button', { name: 'Turn on sync for this world' }).click()
    await expect(page.locator('#settings-sync .error')).toHaveText(WHY)
    await expect(page.getByRole('button', { name: 'Turn on sync for this world' })).toBeEnabled()
    expect((await getRecord(page, 'worlds', id))?.cloud).toBeUndefined()
  } finally {
    await context.close()
  }
})

test('a co-GM link shows its last day; one that ran out says so and is replaced; without dates it reads as before (S8)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state = cloud()
    await fakeCloud(context, state)
    await rooms(context, () => true)
    const { page, at, id } = await gmWorld(context, state)
    const invite = (expires_at?: string) => {
      state.gm_invites!.splice(0, 1, { world_id: id, token: 'co-gm-token-0123456789abcdef', created_at: '2026-12-31T00:00:00Z', ...(expires_at ? { expires_at } : {}) })
    }
    const settings = page.locator('#settings-sync')
    invite()
    await open(page, `${at}/settings?tab=players`)
    await expect(page.getByRole('button', { name: 'Copy co-GM link' })).toBeVisible()
    await expect(settings).not.toContainText('It works until')
    const day = new Date(Date.now() + 5 * 86_400_000)
    invite(day.toISOString())
    await open(page, `${at}/settings?tab=players`)
    const words = await page.evaluate((t) => new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), day.getTime())
    await expect(settings).toContainText(`It works until ${words}`)
    invite(new Date(Date.now() - 60_000).toISOString())
    await open(page, `${at}/settings?tab=players`)
    await expect(settings).toContainText('The co-GM link you made ran out on')
    await expect(page.getByRole('button', { name: 'Copy co-GM link' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Make a new co-GM link' }).click()
    await expect.poll(() => state.writes).toContain('POST gm_invites')
  } finally {
    await context.close()
  }
})

test('taking a player out tells their app, in the room only GMs can speak in (G14)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state = cloud({ links: { share_token: null, invite_token: 'invite-token-0123456789abcdef' } })
    await fakeCloud(context, state)
    const live = await rooms(context, () => true)
    const { page, at, id } = await gmWorld(context, state)
    state.world_members.push({ world_id: id, user_id: ME, role: 'player', display_name: 'Sam', created_at: '2026-01-01T00:00:00Z' })
    await open(page, `${at}/settings?tab=players`)
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Remove Sam' }).click()
    await expect.poll(() => state.writes).toContain('DELETE world_members')
    await expect.poll(() => live.sent.filter((s) => s.event === 'left')).toEqual([{ topic: `table:${id}`, event: 'left', payload: { uid: ME } }])
  } finally {
    await context.close()
  }
})

const hero = { id: 'pc1', type: 'pc', name: 'Varra Quill', summary: 'A thief', fields: [{ key: 'HP', value: '9 / 12' }] }

test('a player taken out of the world leaves the live table at once, and only they do (G14)', async ({ page }) => {
  const live = await rooms(page, () => true)
  const server = await memberServer(page, false)
  let mine = true
  server.answers.member_world = () => ({ body: mine ? memberPayload([hero], 'pc1') : null })
  await open(page, `/w/${CLOUD_ID}?tab=me`)
  await expect(page.locator('.room-me')).toContainText('Varra Quill', { timeout: 30_000 })
  await expect.poll(() => live.inside.has(`table:${CLOUD_ID}`) && live.inside.has(`members:${CLOUD_ID}`)).toBe(true)
  // Somebody else was taken out: this app stays, and asks for nothing.
  const asks = () => server.asked.filter((a) => a.what === 'member_world').length
  const before = asks()
  live.say(`table:${CLOUD_ID}`, 'left', { uid: 'someone-else' })
  await page.waitForTimeout(1500)
  expect(asks()).toBe(before)
  // The word alone is no proof: a player who is still in stays in.
  live.say(`table:${CLOUD_ID}`, 'left', { uid: ME })
  await expect.poll(asks).toBeGreaterThan(before)
  await expect(page.locator('.room-me')).toContainText('Varra Quill')
  expect(live.inside.has(`table:${CLOUD_ID}`)).toBe(true)
  // Now really out.
  mine = false
  live.say(`table:${CLOUD_ID}`, 'left', { uid: ME })
  await expect(page.getByText('You’re no longer a player in this world')).toBeVisible()
  await expect.poll(() => [...live.inside], { timeout: 5000 }).toEqual([])
  expect(await getRecord(page, 'worlds', MEMBER_WORLD)).toBeUndefined()
  // And it doesn't knock again.
  const knocks = live.joins.length
  await page.waitForTimeout(8000)
  expect(live.joins.length).toBe(knocks)
})

test('a world taken out of the cloud says so on a player’s open app; a phone that wasn’t listening is told both things it may be (LIVE-7)', async ({ page }) => {
  const live = await rooms(page, () => true)
  const server = await memberServer(page, false)
  let there = true
  server.answers.member_world = () => ({ body: there ? memberPayload([hero], 'pc1') : null })
  await open(page, `/w/${CLOUD_ID}?tab=me`)
  await expect(page.locator('.room-me')).toContainText('Varra Quill', { timeout: 30_000 })
  await expect.poll(() => live.inside.has(`table:${CLOUD_ID}`)).toBe(true)
  const asks = () => server.asked.filter((a) => a.what === 'member_world').length
  // The word alone is no proof: a world the server still sends stays open, and nothing is said.
  let before = asks()
  live.say(`table:${CLOUD_ID}`, 'world-gone', {})
  await expect.poll(asks).toBeGreaterThan(before)
  await expect(page.locator('.room-me')).toContainText('Varra Quill')
  // A player saying it, in the room players may speak in, isn't even a reason to ask.
  before = asks()
  live.say(`members:${CLOUD_ID}`, 'world-gone', {})
  await page.waitForTimeout(1000)
  expect(asks()).toBe(before)
  there = false
  live.say(`table:${CLOUD_ID}`, 'world-gone', {})
  await expect(page.getByText('Your GM has taken this world out of the cloud')).toBeVisible()
  expect(await getRecord(page, 'worlds', MEMBER_WORLD)).toBeUndefined()
  await expect(page.getByRole('button', { name: 'Go to your worlds' })).toBeVisible()
  // Opened again in this tab it says the same.
  await page.reload()
  await expect(page.getByText('Your GM has taken this world out of the cloud')).toBeVisible()
  // A phone that was away heard nothing, so it can't know which it was.
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
  await expect(page.getByText('Your GM took it out of the cloud, or you’re no longer one of its players')).toBeVisible()
})

test('deleting the cloud copy tells the players’ open apps, once it is gone (LIVE-7)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state = cloud()
    await fakeCloud(context, state)
    const live = await rooms(context, () => true)
    const { page, at, id } = await gmWorld(context, state)
    await open(page, `${at}/settings?tab=players`)
    await page.getByRole('button', { name: 'Delete cloud copy' }).click()
    const ask = page.getByRole('dialog')
    await ask.getByRole('textbox').fill('The Lantern Road')
    await ask.getByRole('button', { name: 'Delete cloud copy' }).click()
    await expect.poll(() => state.writes).toContain('DELETE cloud_worlds')
    await expect.poll(() => live.sent.filter((s) => s.event === 'world-gone')).toEqual([{ topic: `table:${id}`, event: 'world-gone', payload: {} }])
  } finally {
    await context.close()
  }
})

test('rooms the server refuses are left alone, not asked for every few seconds, and again when that may have changed (G9)', async ({ page }) => {
  let allowed = false
  const live = await rooms(page, () => allowed)
  const server = await memberServer(page, false)
  server.answers.member_world = () => ({ body: memberPayload([hero], 'pc1') })
  await open(page, `/w/${CLOUD_ID}?tab=me`)
  await expect(page.locator('.room-me')).toContainText('Varra Quill', { timeout: 30_000 })
  const table = `table:${CLOUD_ID}`
  await expect.poll(() => live.asked(table)).toBe(1)
  // It gets one more try after ten seconds, and the next only a minute later (it was one every few seconds).
  await page.waitForTimeout(35_000)
  for (const topic of new Set(live.joins.map((j) => j.topic))) expect(live.asked(topic), topic).toBeLessThanOrEqual(2)
  // A minute on, the app comes back to the front: worth asking once more, and this time it's let in.
  allowed = true
  await page.evaluate(() => {
    const real = Date.now.bind(Date)
    Date.now = () => real() + 61_000
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => live.inside.has(table)).toBe(true)
  expect(live.asked(table)).toBeLessThanOrEqual(3)
})

/** The box a player changes their own character in. */
async function editMine(page: Page) {
  await open(page, `/w/${CLOUD_ID}/p/varra-quill`)
  await page.getByRole('button', { name: /Edit my character/ }).first().click()
  return page.getByRole('dialog')
}
/** A tiny picture to send. */
const PICTURE = { name: 'me.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }

test('a new portrait takes the old one’s place, the server’s old ones are deleted, and it can be taken off (S11)', async ({ page }) => {
  const server = await memberServer(page)
  const OLD = `portrait-${ME}-11111111-0000-4000-8000-000000000001`
  let now: string | undefined = OLD
  const tidy: string[] = []
  server.answers.member_world = () => ({ body: { ...memberPayload([{ ...hero, imageId: now }], 'pc1'), assets: now ? [{ id: now, worldId: CLOUD_ID, name: 'Varra (portrait).jpg', mime: 'image/jpeg', size: 10, tags: [], createdAt: 1, updatedAt: 1 }] : [] } })
  server.answers.set_my_portrait = (b) => {
    tidy.push(now!)
    now = (b as { file: string }).file
    return { body: null }
  }
  server.answers.take_off_my_portrait = () => {
    tidy.push(now!)
    now = undefined
    return { body: true }
  }
  server.answers.tidy_my_portraits = () => ({ body: tidy.splice(0) })
  await page.route('**/storage/v1/object/assets/**', (route) => (route.request().method() === 'POST' ? route.fulfill({ json: { Id: 'x', Key: 'x' } }) : route.fallback()))
  const removed = () => server.asked.filter((a) => a.what.startsWith('DELETE') && a.what.includes('/storage/')).map((a) => (a.body as { prefixes: string[] }).prefixes)
  const box = await editMine(page)
  await box.getByLabel('Picture of Varra Quill').setInputFiles(PICTURE)
  await expect(box).toContainText('Your GM and the table see it now')
  await expect.poll(removed).toEqual([[`${CLOUD_ID}/${OLD}`]])
  const sent = now!
  expect(sent).not.toBe(OLD)
  await box.getByRole('button', { name: 'Take it off' }).click()
  await expect(box).toContainText('Taken off, and deleted from the cloud')
  await expect.poll(removed).toEqual([[`${CLOUD_ID}/${OLD}`], [`${CLOUD_ID}/${sent}`]])
  await expect(box.getByRole('button', { name: 'Take it off' })).toHaveCount(0)
})

test('a portrait named by a tag, not the account number, is still theirs to take off (S11 beside LIVE-8)', async ({ browser, device }) => {
  // A browser of its own: the shared one may still hold the copy from the test before.
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    const server = await memberServer(page)
    const TAG = '5f0c0000-0000-4000-8000-0000000000aa'
    server.answers.member_world = () => ({ body: memberPayload([{ ...hero, imageId: `portrait-${TAG}-11111111-0000-4000-8000-000000000002` }], 'pc1') })
    server.answers.my_portrait_tag = () => ({ body: TAG })
    const box = await editMine(page)
    await expect(box.getByRole('button', { name: 'Take it off' })).toBeVisible()
  } finally {
    await context.close()
  }
})

test('a portrait refused because the GM’s space is full says so; a server without the new rules works as before (S11)', async ({ page }) => {
  const server = await memberServer(page)
  const GMS = 'a1000000-0000-4000-8000-000000000003'
  server.answers.member_world = () => ({ body: memberPayload([{ ...hero, imageId: GMS }], 'pc1') })
  let refuse = true
  await page.route('**/storage/v1/object/assets/**', (route) =>
    route.request().method() === 'POST' ? (refuse ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }) }) : route.fulfill({ status: 200, contentType: 'application/json', body: '{"Id":"x","Key":"x"}' })) : route.fallback(),
  )
  server.answers.tidy_my_portraits = () => ({ body: [] })
  server.answers.portrait_room = () => ({ body: 'full' })
  const box = await editMine(page)
  // The GM's own choice of picture isn't the player's to take off.
  await expect(box.getByLabel('Picture of Varra Quill')).toBeAttached()
  await expect(box.getByRole('button', { name: 'Take it off' })).toHaveCount(0)
  await box.getByLabel('Picture of Varra Quill').setInputFiles(PICTURE)
  await expect(box.getByRole('alert')).toContainText('The GM’s cloud space is full')
  server.answers.portrait_room = () => ({ body: 'many' })
  await box.getByLabel('Picture of Varra Quill').setInputFiles(PICTURE)
  await expect(box.getByRole('alert')).toContainText('as many pictures in this world as a player may keep')
  // The server as it was: no tidying, no reason to give, and an upload that goes through is all it takes.
  const gone = () => ({ status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } })
  Object.assign(server.answers, { tidy_my_portraits: gone, portrait_room: gone })
  refuse = false
  await box.getByLabel('Picture of Varra Quill').setInputFiles(PICTURE)
  await expect(box).toContainText('Your GM and the table see it now')
  expect(server.asked.some((a) => a.what.startsWith('DELETE'))).toBe(false)
})

test('an invite opened signed out names its world, or says at once that it’s dead; without the server’s answer it reads as before (S13)', async ({ browser, device }) => {
  // A browser of its own: the shared one may still be signed in from another test.
  const context = await freshContext(browser, device)
  try {
    const page = await context.newPage()
    let reply: Parameters<Route['fulfill']>[0] = NO_FUNCTION
    const asked: string[] = []
    await page.route('**/rest/v1/rpc/**', (route) => {
      asked.push(route.request().url().split('/').pop()!)
      return route.fulfill(reply)
    })
    const says = (body: object) => (reply = { status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    await open(page, '/join/test-token-0123456789abcdef')
    await expect(page.getByRole('heading', { name: 'You’re invited to a world' })).toBeVisible()
    says({ works: true, world: 'Vael Ardith' })
    await open(page, '/join/test-token-0123456789abcdef')
    await expect(page.getByRole('heading', { name: 'You’re invited to Vael Ardith' })).toBeVisible()
    await open(page, '/join/test-token-0123456789abcdef?as=gm')
    await expect(page.getByRole('heading', { name: 'You’re invited to co-GM Vael Ardith' })).toBeVisible()
    says({ works: false })
    await open(page, '/join/test-token-0123456789abcdef')
    await expect(page.getByRole('heading', { name: 'This invite link doesn’t work any more' })).toBeVisible()
    await expect(page.getByRole('button', { name: /account/i })).toHaveCount(0)
    // A player's link can be used by the whole table, so “used” is never why it is dead; a co-GM's works once.
    await expect(page.locator('main, body').first()).toContainText('Ask your GM for a new one.')
    await expect(page.locator('body')).not.toContainText('been used')
    await open(page, '/join/test-token-0123456789abcdef?as=gm')
    await expect(page.locator('body')).toContainText('It has been used, turned off or replaced, or it ran out.')
    await open(page, '/join/test-token-0123456789abcdef')
    expect(new Set(asked)).toEqual(new Set(['invite_check']))
    // It isn't kept for later either: the front page doesn't send them back to a dead link.
    await page.getByRole('link', { name: 'Go to your worlds' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByText('doesn’t work any more')).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('which Claude answers players: the newest where the server takes them, the earlier two where it doesn’t (S14)', async ({ browser, device }) => {
  const context = await freshContext(browser, device)
  try {
    const state = cloud({ archivist_settings: [], ai_keys: [] })
    await fakeCloud(context, state)
    await rooms(context, () => true)
    let has = false
    await context.route('**/rest/v1/rpc/archivist_models', (route) => route.fulfill(has ? { status: 200, contentType: 'application/json', body: JSON.stringify(['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-from-later']) } : NO_FUNCTION))
    const { page, at, id } = await gmWorld(context, state)
    const list = page.getByLabel('Which Claude')
    const ids = () => list.locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value))
    await open(page, `${at}/settings?at=players-ask`)
    await expect(list).toHaveValue('claude-sonnet-5-5')
    expect(await ids()).toEqual(['claude-sonnet-5-5', 'claude-opus-5-5'])
    has = true
    await open(page, `${at}/settings?at=players-ask`)
    await expect(list).toHaveValue('claude-sonnet-5-6')
    expect(await ids()).toEqual(['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6'])
    await list.selectOption('claude-haiku-5-5')
    await expect(page.locator('#settings-players-ask')).toContainText('Saved.')
    // A world set to an earlier one keeps it, and sees it named as that.
    ;(state as unknown as { archivist_settings: object[] }).archivist_settings.push({ world_id: id, open: true, model: 'claude-opus-5-5', monthly_cap: 5, daily_per_player: 20 })
    await open(page, `${at}/settings?at=players-ask`)
    await expect(list).toHaveValue('claude-opus-5-5')
    await expect(list.locator('option').last()).toHaveText('Claude Opus 5.5 (an earlier one)')
  } finally {
    await context.close()
  }
})
