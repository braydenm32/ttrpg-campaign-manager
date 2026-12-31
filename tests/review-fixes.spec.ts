import type { Browser } from '@playwright/test'
import { expect, go, here, open, test, type Page, mapTool } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'
import type { World } from './lib/world'

/**
 * Fixes from the review of 2 December 2026, each checked the way it went wrong (laptop only):
 *  - a file whose upload fails once is tried again on the next sync, rather than taken as sent
 *    (a pretend cloud);
 *  - with the curtain down, Undo on "Reveal and show" takes the reveal back too, so opening the
 *    curtain leaves the page GM only; and Undo after the curtain opened hides it again;
 *  - a microphone that stops while recording is said at once, and Stop & save still saves what
 *    was recorded;
 *  - a joined player can send downtime when the GM didn't note who was at the last session.
 * Each test puts back what it changed.
 */

const toast = (page: Page) => page.locator('.undo-toast')
type Held = { reveal: string[]; showing?: { title: string } | null; handouts: { kind: string; entityId?: string }[] }
type W = { showing?: { title: string } | null; handouts?: { kind: string; entityId?: string }[]; screen?: { curtain?: boolean }; gmScreen?: { held?: Held } }
const worldOf = async (page: Page, id: string) => (await getRecord(page, 'worlds', id)) as unknown as W

/** A fresh browser profile at a laptop's size, refusing anything but the test server. */
async function freshContext(browser: Browser) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

const emptyCloud = (): CloudState => ({ worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] })

test('a file whose upload fails is tried again on the next sync, and its note goes once it’s up (a pretend cloud)', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser)
  try {
    const state = emptyCloud()
    await fakeCloud(context, state)
    // Uploads fail, as when the connection drops half way, until the connection is back. (A sync
    // can follow the first by itself, so it fails until then too.)
    const uploads: string[] = []
    let connected = false
    await context.route(/\/storage\/v1\/object\/assets\//, async (route) => {
      const method = route.request().method()
      if (method !== 'POST' && method !== 'PUT') return route.fallback()
      uploads.push(route.request().url())
      if (connected) return route.fallback()
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ statusCode: '500', error: 'Internal Server Error', message: 'The connection was reset' }) })
    })
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Lantern Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const worldRow = await page.evaluate(
      () =>
        new Promise<Record<string, unknown>>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const get = req.result.transaction('worlds').objectStore('worlds').getAll()
            get.onsuccess = () => resolve(get.result[0])
          }
        }),
    )
    state.worldId = worldRow.id as string
    // A picture made on this device, then sync switched on.
    await page.evaluate(
      (worldId) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onerror = () => reject(req.error)
          req.onsuccess = () => {
            const idb = req.result
            const blob = new Blob(['a sketch of the harbour'], { type: 'image/png' })
            const tx = idb.transaction('assets', 'readwrite')
            tx.objectStore('assets').put({ id: crypto.randomUUID(), worldId, name: 'Harbour sketch', mime: 'image/png', size: blob.size, blob, tags: [], visibility: 'gm', createdAt: Date.now() })
            tx.oncomplete = () => {
              idb.close()
              resolve()
            }
            tx.onerror = () => reject(tx.error)
          }
        }),
      state.worldId,
    )
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    const w = here(page).split('?')[0]
    await open(page, `${w}/settings?tab=players`)

    // The first sync can't upload it, and says so by name.
    const note = page.locator('.notice', { hasText: 'couldn’t upload' })
    await expect(note).toContainText('Harbour sketch')
    await expect(page.locator('.sync-badge')).toHaveText('⚠️ Synced, with a note')
    expect(uploads.length).toBeGreaterThanOrEqual(1)

    // The next one tries it again (it used to count as sent and never go up), and the note goes.
    connected = true
    const tried = uploads.length
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect.poll(() => uploads.length).toBeGreaterThan(tried)
    await expect(page.locator('.sync-badge')).toHaveText('☁️ Synced')
    await expect(note).toHaveCount(0)

    // Once it's up, later syncs leave it be.
    const sent = uploads.length
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect(page.getByText(/Last synced/)).toBeVisible()
    await page.waitForTimeout(1500)
    expect(uploads).toHaveLength(sent)
  } finally {
    await context.close()
  }
})

test('with the curtain down, Undo on “Reveal and show” takes the reveal back too, and after the curtain opened it hides the page again', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const secret = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'gm' && !e.template && !(e as { revealedTo?: string[] }).revealedTo?.length)!
  const address = `${w}/p/${world.pageSlugs.get(secret.id)}`
  await open(page, w)
  const was = await patchRecord(page, 'worlds', world.id, { screen: { curtain: true }, showing: null, spread: null })
  const before = await getRecord(page, 'entities', secret.id)
  const curtainDown = async () => (await worldOf(page, world.id)).screen?.curtain ?? false
  const pageShown = (x: W) => !!x.handouts?.some((h) => h.kind === 'page' && h.entityId === secret.id) || x.showing?.title === secret.name
  const revealAndShow = async () => {
    await page.locator('.page-strip .vis-control').click()
    await page.getByRole('dialog').getByRole('button', { name: /Reveal and show on their screens/ }).click()
    await expect(toast(page)).toContainText('waits behind the curtain')
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.held?.reveal ?? []).toContain(secret.id)
    expect((await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')
  }
  try {
    await open(page, address)
    const banner = page.locator('.showing-banner')
    await expect(banner).toContainText('The curtain is down')
    const control = page.locator('.page-strip .vis-control')
    await expect(control).toContainText('GM only')

    // Undo while it waits: out of the waiting list, so opening the curtain reveals nothing.
    await revealAndShow()
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.held?.reveal ?? []).not.toContain(secret.id)
    const held = (await worldOf(page, world.id)).gmScreen?.held
    expect(held?.showing ?? null).toBeNull()
    expect(held?.handouts.some((h) => h.kind === 'page' && h.entityId === secret.id)).toBeFalsy()
    await banner.getByRole('button', { name: 'Open the curtain' }).click()
    await expect.poll(curtainDown).toBe(false)
    expect((await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')
    expect(pageShown(await worldOf(page, world.id))).toBe(false)
    await expect(control).toContainText('GM only')

    // Undo once the curtain has opened: the page is hidden again and comes off players' screens.
    await putBack(page, 'worlds', [[world.id, { ...(await getRecord(page, 'worlds', world.id))!, screen: { curtain: true } }]])
    await open(page, address)
    await expect(banner).toContainText('The curtain is down')
    await revealAndShow()
    await banner.getByRole('button', { name: 'Open the curtain' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.visibility).toBe('players')
    expect((await worldOf(page, world.id)).showing?.title).toBe(secret.name)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')
    expect(pageShown(await worldOf(page, world.id))).toBe(false)
    await expect(control).toContainText('GM only')
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
    await putBack(page, 'entities', [[secret.id, before]])
  }
})

test('a microphone that stops while recording is said at once, and Stop & save still saves what was recorded', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  // A pretend microphone (a quiet tone) the test can unplug.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext()
      const tone = ctx.createOscillator()
      const out = ctx.createMediaStreamDestination()
      tone.connect(out)
      tone.start()
      ;(window as unknown as { mic: MediaStream }).mic = out.stream
      return out.stream
    }
  })
  await open(page, w)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const had = (session.recordings as { assetId: string }[]).map((r) => r.assetId)
  try {
    await open(page, `${w}/s/${s1.id}?tab=notes`)
    const panel = page.locator('#recording')
    await panel.getByRole('button', { name: /Start recording/ }).click()
    const stop = panel.getByRole('button', { name: /Stop & save/ })
    await expect(stop).toBeVisible()
    await expect(panel.locator('.recording-trouble')).toHaveCount(0)
    await page.waitForTimeout(1500)

    // Unplugged: the browser ends the microphone's track, and the app says so straight away.
    await page.evaluate(() => {
      const track = (window as unknown as { mic: MediaStream }).mic.getAudioTracks()[0]
      track.stop()
      track.dispatchEvent(new Event('ended'))
    })
    const trouble = panel.locator('.recording-trouble')
    await expect(trouble).toContainText('The microphone stopped at')
    await expect(trouble).toContainText('nothing since then is recorded')
    await expect(trouble.getByRole('button', { name: 'Save and record again' })).toBeVisible()

    // Stop & save doesn't hang: what was recorded is on the session.
    await stop.click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1.id))?.recordings as unknown[]).length, { timeout: 15_000 }).toBe(had.length + 1)
    await expect(panel.getByRole('button', { name: /Start recording/ })).toBeVisible()
    await expect(trouble).toHaveCount(0)
  } finally {
    const after = ((await getRecord(page, 'sessions', s1.id))?.recordings ?? []) as { assetId: string }[]
    await putBack(page, 'assets', after.filter((r) => !had.includes(r.assetId)).map((r) => [r.assetId, null] as [string, null]))
    await putBack(page, 'sessions', [[s1.id, session]])
    await removeRecordingPieces(page, s1.id)
  }
})

/** Pieces of a recording saved as it went (src/recordingStore.ts), in case one was left behind. */
function removeRecordingPieces(page: Page, sessionId: string) {
  return page.evaluate(
    (sessionId) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction('recordingChunks', 'readwrite')
          const cursor = tx.objectStore('recordingChunks').openCursor()
          cursor.onsuccess = () => {
            const c = cursor.result
            if (!c) return
            if ((c.value as { sessionId: string }).sessionId === sessionId) c.delete()
            c.continue()
          }
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    sessionId,
  )
}

test('a joined player can send downtime when the GM didn’t note who was at the last session (a pretend cloud)', async ({ browser, world }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser)
  try {
    await fakeCloud(context, emptyCloud())
    const page = await context.newPage()
    await offline(page)
    await page.goto('/')
    await expect(page.getByRole('button', { name: /New world/ })).toBeVisible()
    const copy = await makePlayerCopy(page, world, 'member')
    // The last session, as the server sends it: who was there is always a list, empty when the GM didn't say.
    const { campaign, session } = playedSession(world, copy.id)
    await putRows(page, 'campaigns', [campaign])
    await putRows(page, 'sessions', [{ ...session, present: [] }])
    await open(page, `/w/${copy.id}?tab=journal`)
    const card = page.locator('#downtime')
    await expect(card.getByRole('button', { name: 'Send to my GM' })).toBeVisible()
    await expect(card).not.toContainText('wasn’t at the last session')

    // When the GM did note who was there, a character who wasn't has no downtime to send.
    await putRows(page, 'sessions', [{ ...session, present: ['someone-else'] }])
    await open(page, `/w/${copy.id}?tab=journal`)
    await expect(card).toContainText('wasn’t at the last session')
    await expect(card.getByRole('button', { name: 'Send to my GM' })).toHaveCount(0)
  } finally {
    await context.close()
  }
})

/** The example's first campaign and session as a joined player's copy has them, with a recap. */
function playedSession(world: World, copyId: string) {
  const c = world.dump.campaigns[0] as unknown as Row
  const s = world.session(1) as unknown as Row
  const campaign: Row = { ...c, id: `${c.id}@mtestcop`, worldId: copyId, visibility: 'players' }
  const session: Row = { ...s, id: `${s.id}@mtestcop`, worldId: copyId, campaignId: campaign.id, visibility: 'players', recap: 'The party crossed the river at dusk.' }
  return { campaign, session }
}

/** Makes a world in a fresh profile signed in to a pretend cloud, and gives back its row and address. */
async function cloudWorld(page: Page, state: CloudState) {
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill('The Lantern Road')
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  const worldRow = await page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction('worlds').objectStore('worlds').getAll()
          get.onsuccess = () => resolve(get.result[0])
        }
      }),
  )
  state.worldId = worldRow.id as string
  return { worldRow, w: here(page).split('?')[0] }
}

/** Every row of one table in the page's database. */
function allRows(page: Page, table: string) {
  return page.evaluate(
    (table) =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction(table).objectStore(table).getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve(all.result as Record<string, unknown>[])
          }
        }
      }),
    table,
  )
}

test('the same thing changed on two devices keeps this one’s version, and the other in Recently deleted with a note (a pretend cloud)', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser)
  try {
    const state = emptyCloud()
    await fakeCloud(context, state)
    // Once the campaign is in the cloud, another device's version of it comes back on every pull.
    let theirs: Record<string, unknown> | undefined
    await context.route(/\/rest\/v1\/records/, async (route) => {
      if (route.request().method() !== 'GET' || !theirs) return route.fallback()
      const row = { table_name: 'campaigns', id: theirs.id, data: theirs, deleted: false, updated_at: new Date(Date.now() + 60_000).toISOString() }
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': '0-0/1' }, body: JSON.stringify([row]) })
    })
    const page = await context.newPage()
    const { worldRow, w } = await cloudWorld(page, state)
    const campaign = { id: crypto.randomUUID(), worldId: state.worldId, name: 'The Long Road', description: 'The plan, as it was', system: '', status: 'active', createdAt: Date.now() }
    await putRows(page, 'campaigns', [campaign])
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    await open(page, `${w}/settings?tab=players`)
    await expect(page.getByText(/Last synced/)).toBeVisible()

    // This device and another one both change the plan.
    await putRows(page, 'campaigns', [{ ...campaign, description: 'The plan, as written on this laptop', updatedAt: Date.now() }])
    theirs = { ...campaign, description: 'The plan, as written on the phone', updatedAt: Date.now() + 1000 }
    await page.getByRole('button', { name: 'Sync now' }).click()

    // This device's version stays; the phone's is kept in Recently deleted, and the note says so.
    await expect(page.locator('.notice', { hasText: 'changed here and on another device' })).toContainText('The campaign “The Long Road” (description)')
    await expect(page.locator('.sync-badge')).toHaveText('⚠️ Synced, with a note')
    const [mine] = await allRows(page, 'campaigns')
    expect(mine.description).toBe('The plan, as written on this laptop')
    const bin = (await allRows(page, 'bin')).filter((b) => b.kind === 'conflict')
    expect(bin).toHaveLength(1)
    expect((bin[0].rows as { table: string; rows: { description: string }[] }[])[0]).toMatchObject({ table: 'campaigns', rows: [{ description: 'The plan, as written on the phone' }] })
  } finally {
    await context.close()
  }
})

test('the GM’s own things changed on two devices are merged each kind on its own: both stay, with no note (a pretend cloud)', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser)
  try {
    const state = emptyCloud()
    await fakeCloud(context, state)
    // Once the world is in the cloud, another device's version of it comes back on every pull.
    let theirs: Record<string, unknown> | undefined
    await context.route(/\/rest\/v1\/records/, async (route) => {
      if (route.request().method() !== 'GET' || !theirs) return route.fallback()
      const row = { table_name: 'worlds', id: theirs.id, data: theirs, deleted: false, updated_at: new Date(Date.now() + 60_000).toISOString() }
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'content-range': '0-0/1' }, body: JSON.stringify([row]) })
    })
    const page = await context.newPage()
    const { worldRow, w } = await cloudWorld(page, state)
    const gm = { pages: ['p1'], rolls: [], tools: ['m:generators'], storyNotes: { ch1: { session: 's1' } } }
    await putRows(page, 'worlds', [{ ...worldRow, gmScreen: gm, cloud: { enabled: true } }])
    await open(page, `${w}/settings?tab=players`)
    await expect(page.getByText(/Last synced/)).toBeVisible()

    // A star on this laptop; a secret want and a bookmark on the phone.
    const [synced] = await allRows(page, 'worlds')
    await putRows(page, 'worlds', [{ ...synced, gmScreen: { ...gm, tools: ['m:generators', 't:dress'] }, updatedAt: Date.now() }])
    const { cloud: _cloud, shared: _shared, ...asSent } = synced
    theirs = { ...asSent, gmScreen: { ...gm, pages: ['p1', 'p2'], hooks: { pc1: [{ id: 'h1', text: 'Owes the guild', at: 1 }] } }, updatedAt: Date.now() + 1000 }
    await page.getByRole('button', { name: 'Sync now' }).click()

    await expect
      .poll(async () => ((await allRows(page, 'worlds'))[0].gmScreen as { hooks?: unknown }).hooks)
      .toEqual({ pc1: [{ id: 'h1', text: 'Owes the guild', at: 1 }] })
    const [mine] = await allRows(page, 'worlds')
    expect(mine.gmScreen).toMatchObject({ pages: ['p1', 'p2'], tools: ['m:generators', 't:dress'], storyNotes: { ch1: { session: 's1' } } })
    expect((await allRows(page, 'bin')).filter((b) => b.kind === 'conflict')).toHaveLength(0)
    await expect(page.locator('.notice', { hasText: 'changed here and on another device' })).toHaveCount(0)

    // The same piece changed on both: this device's stays, the other's goes to Recently deleted, and the note says which.
    const [now] = await allRows(page, 'worlds')
    await putRows(page, 'worlds', [{ ...now, gmScreen: { ...(now.gmScreen as object), storyNotes: { ch1: { session: 's2' } } }, updatedAt: Date.now() }])
    const { cloud: _c2, shared: _s2, ...sentNow } = now
    theirs = { ...sentNow, gmScreen: { ...(now.gmScreen as object), storyNotes: { ch1: { session: 's3' } } }, updatedAt: Date.now() + 2000 }
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect(page.locator('.notice', { hasText: 'changed here and on another device' })).toContainText('(GM-only things)')
    expect(((await allRows(page, 'worlds'))[0].gmScreen as { storyNotes: unknown }).storyNotes).toEqual({ ch1: { session: 's2' } })
  } finally {
    await context.close()
  }
})

test('a world whose sync another account turned on says it isn’t syncing, never “Synced” (a pretend cloud)', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser)
  try {
    const state = emptyCloud()
    await fakeCloud(context, state)
    const page = await context.newPage()
    const { worldRow, w } = await cloudWorld(page, state)
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true, by: '00000000-0000-4000-8000-0000000000bb' } }])
    await open(page, w)
    const badge = page.locator('.sync-badge')
    await expect(badge).toHaveText('⚠️ Not syncing: another account')
    // (no ground of its own: on Parchment its pale words stood on a button's cream)
    await expect(badge).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await badge.click()
    await expect.poll(() => here(page)).toBe(`${w}/settings?tab=players`)
    await expect(page.getByText(/turned on here by a different account/)).toBeVisible()
  } finally {
    await context.close()
  }
})

test('trying saved versions of a map one after another keeps every one of them', async ({ page, world }) => {
  const map = world.map('Cinderford')
  const w = `/w/${world.slug}`
  await open(page, w)
  const drawing = (await getRecord(page, 'maps', map.id))!.drawing as Record<string, unknown>
  // Ten versions kept while drawing, a day apart, each a little different.
  const versions = Array.from({ length: 10 }, (_, i) => ({ id: `test-v${i}`, mapId: map.id, worldId: world.id, at: Date.now() - (10 - i) * 86_400_000, drawing: { ...drawing, seed: 1000 + i }, piecePins: [] }))
  await putRows(page, 'mapVersions', versions)
  const ids = async () => (await allRows(page, 'mapVersions')).filter((v) => v.mapId === map.id).map((v) => v.id as string)
  const before = await getRecord(page, 'maps', map.id)
  try {
    await open(page, `${w}/maps/${map.id}/draw`)
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: /Versions/ }).first().click()
      await page.locator('.map-version-list li').nth(4 + i).getByRole('button', { name: 'Restore' }).click()
      await expect(page.locator('.undo-toast')).toContainText('Restored the version')
    }
    // The oldest ones, never restored, are all still there.
    const kept = await ids()
    for (const v of versions) expect(kept).toContain(v.id)
  } finally {
    await putBack(page, 'mapVersions', (await ids()).map((id) => [id, null] as [string, null]))
    await putBack(page, 'maps', [[map.id, before]])
  }
})

test('starting a scene with the curtain down keeps its reveal and its picture behind the curtain until it opens, and Undo takes them back', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const secret = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'gm' && !e.template && !(e as { revealedTo?: string[] }).revealedTo?.length)!
  await open(page, w)
  const before = await getRecord(page, 'sessions', s1.id)
  const pageBefore = await getRecord(page, 'entities', secret.id)
  const worldBefore = await patchRecord(page, 'worlds', world.id, { screen: { curtain: true }, showing: null, spread: null })
  type Prep = { scenes: Record<string, unknown>[] }
  const prep = before!.prep as Prep
  await patchRecord(page, 'sessions', s1.id, {
    startedAt: undefined,
    prep: { ...prep, scenes: prep.scenes.map((x, i) => (i === 0 ? { ...x, done: false, encounterId: undefined, layoutId: undefined, revealIds: [secret.id], show: { kind: 'page', entityId: secret.id } } : x)) },
  })
  const held = async () => (await worldOf(page, world.id)).gmScreen?.held
  const showingPage = async () => ((await getRecord(page, 'worlds', world.id)) as { showing?: { entityId?: string } | null }).showing?.entityId ?? null
  const start = async () => {
    await scene.getByRole('button', { name: 'First scene' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('revealed when it opens')
    await dialog.getByRole('button', { name: 'Start the scene' }).click()
    await expect(toast(page)).toContainText('waits behind the curtain')
    await expect.poll(async () => (await held())?.reveal ?? []).toContain(secret.id)
    expect((await held())?.showing?.title).toBe(secret.name)
    // Nothing reaches players yet: the page is still GM only, and nothing new is on their screens.
    expect((await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')
    expect(await showingPage()).toBeNull()
  }
  const scene = page.locator('#lectern-scene')
  try {
    await open(page, `${w}/s/${s1.id}/lectern`)
    await start()
    // Undo while it waits: out of what's waiting, so opening the curtain reveals nothing.
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await held())?.reveal ?? []).not.toContain(secret.id)
    expect((await held())?.showing ?? null).toBeNull()

    // Started again, then the curtain opens: now it's revealed and up.
    await start()
    // On a laptop's Lectern the banner above the page is left out (SESSION-2): the Show players panel has the curtain.
    await page.locator('#lectern-show').getByRole('button', { name: 'Open the curtain' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.visibility).toBe('players')
    expect(await showingPage()).toBe(secret.id)
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
    await putBack(page, 'entities', [[secret.id, pageBefore]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('the TV never shows a hidden page’s name from a shown page’s summary, nor a shown map picture once secrets go on it', async ({ page, world }) => {
  const shown = world.playerPages.find((e) => e.type === 'npc')!
  const secret = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'gm' && !e.template)!
  const cinderford = world.map('Cinderford')
  await open(page, `/w/${world.slug}`)
  const pageWas = await patchRecord(page, 'entities', shown.id, { summary: `Ferryman; takes his orders from [[${secret.name}|an old woman across the river]].` })
  const worldWas = await patchRecord(page, 'worlds', world.id, { screen: {}, spread: null, showing: { id: 'review-show', at: Date.now(), kind: 'page', title: shown.name, entityId: shown.id } })
  const mapWas = await getRecord(page, 'maps', cinderford.id)
  const show = page.locator('.screen-show')
  try {
    await open(page, `/screen/${world.slug}`)
    await expect(show).toContainText('takes his orders from an old woman across the river.')
    await expect(show).not.toContainText(secret.name)

    // The map's own picture is up; then the GM puts something secret on it, with no players' copy made yet.
    await patchRecord(page, 'worlds', world.id, { showing: { id: 'review-map', at: Date.now(), kind: 'image', title: 'Cinderford', assetId: (cinderford as unknown as { imageId: string }).imageId } })
    await expect(show.locator('img')).toBeVisible()
    // (Written straight to the database, so the page is opened again to read it; the builder's own save shows at once.)
    await patchRecord(page, 'maps', cinderford.id, { fog: { on: true } })
    await open(page, `/screen/${world.slug}`)
    await expect(show).toContainText('Cinderford')
    await expect(show.locator('img')).toHaveCount(0)
    await expect(show).toContainText('isn’t on the table screen')
  } finally {
    await putBack(page, 'maps', [[cinderford.id, mapWas]])
    await putBack(page, 'worlds', [[world.id, worldWas]])
    await putBack(page, 'entities', [[shown.id, pageWas]])
  }
})

test('a roll shown from a GM-only table goes up as “A roll”, never under the table’s name', async ({ page, world }) => {
  const table = world.page('Sleeper Dreams')
  expect(table.visibility).toBe('gm')
  await open(page, `/w/${world.slug}`)
  const before = (await getRecord(page, 'entities', table.id))!
  const worldWas = await patchRecord(page, 'worlds', world.id, { screen: {}, showing: null, spread: null })
  try {
    await patchRecord(page, 'entities', table.id, { tableDie: undefined, tableOnce: undefined, entries: ['A quiet night.'] })
    await open(page, `/w/${world.slug}/p/${table.id}`)
    const roller = page.locator('.table-roller')
    await roller.getByRole('button', { name: 'Roll on Sleeper Dreams' }).click()
    await roller.locator('.table-result').first().getByRole('button', { name: /Show this result/ }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as W).showing?.title).toBe('A roll')
    const w = (await getRecord(page, 'worlds', world.id)) as { handouts?: { title: string }[] }
    expect(w.handouts?.some((h) => h.title.includes('Sleeper'))).toBeFalsy()
  } finally {
    await putBack(page, 'entities', [[table.id, before]])
    await putBack(page, 'worlds', [[world.id, worldWas]])
  }
})

test('starting a scene whose fight is already in the turn order doesn’t add it again', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const before = (await getRecord(page, 'sessions', s1.id))!
  type Prep = { scenes: Record<string, unknown>[]; encounters: unknown[] }
  type Lect = { combat: { combatants: { name: string }[] } }
  const prep = before.prep as Prep
  await patchRecord(page, 'sessions', s1.id, {
    startedAt: undefined,
    prep: {
      ...prep,
      encounters: [...prep.encounters, { id: 'twice-fight', name: 'Twice fight', notes: '', foes: [{ id: 'f1', name: 'ZZGoblin', count: 2, side: 'foe' }] }],
      scenes: prep.scenes.map((x, i) => (i === 0 ? { ...x, done: false, encounterId: 'twice-fight', revealIds: [], show: undefined, layoutId: undefined } : x)),
    },
    // A look ahead with "Fight it" while preparing put it in already.
    lectern: { ...(before.lectern as object), combat: { round: 0, combatants: [{ id: 'g1', name: 'ZZGoblin', side: 'foe', conditions: [] }, { id: 'g2', name: 'ZZGoblin 2', side: 'foe', conditions: [] }] } },
  })
  try {
    await open(page, `${w}/s/${s1.id}/lectern`)
    await page.locator('#lectern-scene').getByRole('button', { name: 'First scene' }).click()
    await expect(toast(page)).toContainText('already in the turn order')
    const goblins = async () => ((await getRecord(page, 'sessions', s1.id))!.lectern as Lect).combat.combatants.filter((c) => c.name.startsWith('ZZGoblin')).length
    expect(await goblins()).toBe(2)
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('with last week’s session never marked played, the playing bar follows tonight’s', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const s2 = world.session(2)
  await open(page, w)
  const one = await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now() - 7 * 86400000, playedAt: undefined })
  const two = await patchRecord(page, 'sessions', s2.id, { startedAt: Date.now(), playedAt: undefined })
  try {
    await open(page, `${w}/p/${world.pageSlug('Dannic Rook')}`)
    const bar = page.getByRole('region', { name: 'Playing bar' })
    await expect(bar.getByRole('link', { name: 'Back to Play' })).toHaveAttribute('href', new RegExp(`/s/${s2.id}/lectern`))
  } finally {
    await putBack(page, 'sessions', [
      [s1.id, one],
      [s2.id, two],
    ])
  }
})

test('a day on the road says what it revealed, and “Undo last day” hides it again', async ({ page, world }) => {
  type CalDate = { year: number; month: number; day: number }
  const w = `/w/${world.slug}`
  const s2 = world.session(2)
  await open(page, w)
  const before = (await getRecord(page, 'worlds', world.id)) as Row & { calendar: { today: CalDate }; gmScreen?: Record<string, unknown> }
  const today = before.calendar.today
  const t = today.year * 360 + today.month * 30 + today.day
  const tomorrow = { year: Math.floor(t / 360), month: Math.floor((t % 360) / 30), day: (t % 30) + 1 }
  const secret = world.dump.entities.find((e) => e.visibility === 'gm' && !e.template && e.type !== 'event')!
  const pageWas = await getRecord(page, 'entities', secret.id)
  const session = (await getRecord(page, 'sessions', s2.id))!
  await patchRecord(page, 'worlds', world.id, { gmScreen: { pages: [], rolls: [], ...before.gmScreen, revealOn: { [secret.id]: tomorrow } } })
  await patchRecord(page, 'sessions', s2.id, { lectern: { ...(session.lectern as object), journey: { to: 'ZZFar town', distance: 100, unit: 'miles', pace: 'foot', travelled: 0, days: [] } } })
  try {
    await open(page, `${w}/s/${s2.id}/lectern#lectern-journey`)
    await page.getByRole('button', { name: 'Next day on the road' }).click()
    await expect(toast(page)).toContainText(`Players can now see ${secret.name}`)
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.visibility).toBe('players')
    await page.getByRole('button', { name: 'Undo last day' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', secret.id))?.visibility).toBe('gm')
    expect(((await getRecord(page, 'worlds', world.id)) as typeof before).calendar.today).toEqual(today)
  } finally {
    await putBack(page, 'sessions', [[s2.id, session]])
    await putBack(page, 'entities', [[secret.id, pageWas]])
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a fight carried on to a session not started yet stays off the TV, and its Prepare says it’s waiting', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  const sessions = await Promise.all(world.dump.sessions.map(async (s) => [s.id, await getRecord(page, 'sessions', s.id)] as [string, Row | undefined]))
  const s2 = world.session(2)
  const fight = { round: 3, activeId: 'w-1', combatants: [{ id: 'w-1', name: 'ZZBandit', init: 12, side: 'foe', conditions: [] }] }
  try {
    // Nothing else under way; #2 has the fight that went on from #1, and hasn't started.
    for (const [id, row] of sessions) if (row?.startedAt && !row.playedAt) await patchRecord(page, 'sessions', id, { startedAt: undefined })
    const before = (await getRecord(page, 'sessions', s2.id))!
    await patchRecord(page, 'sessions', s2.id, { startedAt: undefined, playedAt: undefined, lectern: { ...(before.lectern as object), combat: fight } })
    await open(page, `/screen/${world.slug}`)
    await expect(page.locator('.players-screen')).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(page.locator('.screen-table')).toHaveCount(0)
    await expect(page.locator('.players-screen')).not.toContainText('ZZBandit')

    await open(page, `${w}/s/${s2.id}?tab=prep`)
    await expect(page.getByText('A fight is already waiting at the Lectern (round 3): 1 still in it.')).toBeVisible()
  } finally {
    await putBack(page, 'sessions', sessions)
  }
})

test('damage and healing from a token’s card on the map, with Undo', async ({ page, world }) => {
  const s1 = world.session(1)
  const cinderford = world.map('Cinderford')
  await open(page, `/w/${world.slug}`)
  const was = (await getRecord(page, 'sessions', s1.id))!
  // (standing on the map the old way: opening it turns them into tokens)
  const spot = (y: number) => ({ spot: { mapId: cinderford.id, at: [y, 100] } })
  const fight = {
    round: 1,
    activeId: 'm-gob',
    combatants: [
      { id: 'm-gob', name: 'ZZGoblin', init: 12, hp: 7, maxHp: 7, side: 'foe', conditions: [], ...spot(100) },
      { id: 'm-ogre', name: 'ZZOgre', init: 8, side: 'foe', conditions: [], ...spot(200) },
      { id: 'm-buff', name: 'ZZBuffed', init: 6, hp: 10, maxHp: 7, side: 'foe', conditions: [], ...spot(300) },
    ],
  }
  await patchRecord(page, 'sessions', s1.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...(was.lectern as object), combat: fight } })
  await page.evaluate(({ w, s }) => sessionStorage.setItem(`codex.liveSession.${w}`, s), { w: world.id, s: s1.id })
  const hpOf = async () => ((await getRecord(page, 'sessions', s1.id))!.lectern as { combat: { combatants: { id: string; hp?: number }[] } }).combat.combatants.find((c) => c.id === 'm-gob')?.hp
  try {
    await open(page, `/w/${world.slug}/maps/${cinderford.id}`)
    await expect(page.locator('.map-token')).toHaveCount(3)
    await (await mapTool(page, 'Tokens')).click()
    const panel = page.locator('.tokens-panel')
    const card = (name: string) => panel.locator('.token-row').filter({ hasText: name }).getByRole('button').click()
    await card('ZZGoblin')
    const box = panel.getByRole('group', { name: 'Hit points of ZZGoblin' })
    await expect(box).toContainText('HP 7 / 7')
    await box.getByRole('textbox', { name: 'Damage or healing for ZZGoblin' }).fill('5')
    await box.getByRole('button', { name: 'Damage' }).click()
    await expect.poll(hpOf).toBe(2)
    await expect(box).toContainText('HP 2 / 7')
    await box.getByRole('textbox', { name: 'Damage or healing for ZZGoblin' }).fill('1')
    await box.getByRole('button', { name: 'Heal' }).click()
    await expect.poll(hpOf).toBe(3)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(hpOf).toBe(2)
    // One whose hit points are kept on paper: nothing to change here, and it says so.
    await card('ZZOgre')
    await expect(panel.locator('.token-card')).toContainText('ZZOgre’s hit points aren’t kept here.')
    // Healing one already over their most never takes hit points away.
    await card('ZZBuffed')
    const buffed = panel.getByRole('group', { name: 'Hit points of ZZBuffed' })
    await buffed.getByRole('textbox', { name: 'Damage or healing for ZZBuffed' }).fill('1')
    await buffed.getByRole('button', { name: 'Heal' }).click()
    await expect(buffed).toContainText('HP 10 / 7')
    const buffedHp = async () => ((await getRecord(page, 'sessions', s1.id))!.lectern as { combat: { combatants: { id: string; hp?: number }[] } }).combat.combatants.find((c) => c.id === 'm-buff')?.hp
    expect(await buffedHp()).toBe(10)
  } finally {
    await page.evaluate((w) => sessionStorage.removeItem(`codex.liveSession.${w}`), world.id)
    await putBack(page, 'sessions', [[s1.id, was]])
    await removeTokens(page, cinderford.id)
  }
})

/** Takes every token off a map (straight in the database). */
async function removeTokens(page: Page, mapId: string) {
  await page.evaluate(
    (mapId) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction('pins', 'readwrite')
          const pins = tx.objectStore('pins')
          const all = pins.getAll()
          all.onsuccess = () => {
            for (const p of all.result as { id: string; mapId: string; token?: object }[]) if (p.mapId === mapId && p.token) pins.delete(p.id)
          }
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    mapId,
  )
}

test('a player’s note that couldn’t be sent is kept on the phone, and goes once the connection is back', async ({ page, world }) => {
  await offline(page)
  let up = false
  const sent: { body: string }[] = []
  await page.route('**/rest/v1/rpc/save_player_note', async (route) => {
    if (!up) return route.abort()
    sent.push(route.request().postDataJSON())
    await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' })
  })
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  try {
    await open(page, `/w/${copy.id}/scratchpad`)
    const box = page.getByPlaceholder('Anything you want to remember…')
    await box.fill('The innkeeper lied about the key.')
    // Off to another screen with no connection, and back: the words are still there, and it says why.
    await go(page, `/w/${copy.id}?tab=party`)
    await go(page, `/w/${copy.id}/scratchpad`)
    await expect(box).toHaveValue('The innkeeper lied about the key.')
    await expect(page.locator('.note-meta').first()).toContainText('kept on this device')
    // The connection comes back: it goes.
    up = true
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect.poll(() => sent.map((x) => x.body)).toContain('The innkeeper lied about the key.')
    await expect(page.locator('.note-meta').first()).toContainText('Saved')
  } finally {
    await copy.remove()
  }
})

test('renaming one of two pages with the same name leaves [[links]] to that name alone, and says so', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  const base = (await getRecord(page, 'entities', world.page('Sabe Hallows').id))!
  const now = Date.now()
  const row = (id: string, name: string, body = '') => ({ ...base, id, name, body, gmNotes: '', summary: '', aliases: undefined, fields: [], relations: [], createdAt: now, updatedAt: now })
  const east = row('e0000000-0000-4000-8000-0000000ea575', 'ZZGate Guard')
  const west = row('e0000000-0000-4000-8000-0000000e5700', 'ZZGate Guard')
  const linker = row('e0000000-0000-4000-8000-0000000111ce', 'ZZGuard Linker', 'Ask the [[ZZGate Guard]] about the toll.')
  await putBack(page, 'entities', [east, west, linker].map((r) => [r.id, r as Row] as [string, Row]))
  const said: string[] = []
  page.on('dialog', (d) => {
    said.push(d.message())
    void d.dismiss()
  })
  try {
    await open(page, `${w}/p/${east.id}?edit=1`)
    await page.getByLabel(/^Name of this/).fill('ZZCaptain Hale')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', east.id))?.name).toBe('ZZCaptain Hale')
    expect((await getRecord(page, 'entities', linker.id))?.body).toBe('Ask the [[ZZGate Guard]] about the toll.')
    // Said in a note that stays until it is closed, never in the browser's box.
    await expect(page.locator('.save-warning')).toContainText('were left as they are')
    expect(said).toEqual([])
  } finally {
    await putBack(page, 'entities', [east, west, linker].map((r) => [r.id, null] as [string, null]))
  }
})

test('renaming a page is followed in “The story so far”, a session’s highlights and its plan; a GM-only page’s new name is never written where players read (CODE-3)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  const base = (await getRecord(page, 'entities', world.page('Sabe Hallows').id))!
  const s1 = world.session(1)
  const sessionWas = (await getRecord(page, 'sessions', s1.id))!
  const campaignId = sessionWas.campaignId as string
  const campaignWas = (await getRecord(page, 'campaigns', campaignId))!
  const now = Date.now()
  const row = (id: string, name: string, visibility: string) => ({ ...base, id, name, visibility, body: '', gmNotes: '', summary: '', aliases: undefined, revealedTo: undefined, fields: [], relations: [], createdAt: now, updatedAt: now })
  const inn = row('e0000000-0000-4000-8000-00000c0de301', 'ZZFerry Inn', 'players')
  const agent = row('e0000000-0000-4000-8000-00000c0de302', 'ZZQuiet Agent', 'gm')
  await putBack(page, 'entities', [inn, agent].map((r) => [r.id, r as Row] as [string, Row]))
  await putBack(page, 'campaigns', [[campaignId, { ...campaignWas, visibility: undefined, storySoFar: 'They slept at the [[ZZFerry Inn]] and met the [[ZZQuiet Agent]].' }]])
  const prep = (sessionWas.prep ?? { strongStart: '', scenes: [], clues: [], encounters: [] }) as { scenes: unknown[]; clues: unknown[]; encounters: unknown[] }
  await putBack(page, 'sessions', [
    [
      s1.id,
      {
        ...sessionWas,
        highlights: [{ id: 'zz-h1', kind: 'moment', text: 'The toast at the [[ZZFerry Inn]].' }],
        prep: {
          ...prep,
          scenes: [...prep.scenes, { id: 'zz-sc', text: 'Back to the [[ZZFerry Inn]]', done: false, readAloud: 'The [[ZZFerry Inn]] is dark.' }],
          clues: [...prep.clues, { id: 'zz-cl', text: 'The cellar of the [[ZZFerry Inn]]', done: false }],
          encounters: [...prep.encounters, { id: 'zz-en', name: 'Cellar rats', notes: 'Under the [[ZZFerry Inn]].', foes: [] }],
        },
      },
    ],
  ])
  const story = async () => (await getRecord(page, 'campaigns', campaignId))?.storySoFar as string
  try {
    // A page players can see: every one of these follows the new name.
    await open(page, `${w}/p/${inn.id}?edit=1`)
    await page.getByLabel(/^Name of this/).fill('ZZBridge Inn')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(story).toBe('They slept at the [[ZZBridge Inn]] and met the [[ZZQuiet Agent]].')
    const s = (await getRecord(page, 'sessions', s1.id))! as unknown as { highlights: { text: string }[]; prep: { scenes: { id: string; text: string; readAloud?: string }[]; clues: { id: string; text: string }[]; encounters: { id: string; notes: string }[] } }
    expect(s.highlights[0].text).toBe('The toast at the [[ZZBridge Inn]].')
    expect(s.prep.scenes.find((x) => x.id === 'zz-sc')).toMatchObject({ text: 'Back to the [[ZZBridge Inn]]', readAloud: 'The [[ZZBridge Inn]] is dark.' })
    expect(s.prep.clues.find((x) => x.id === 'zz-cl')!.text).toBe('The cellar of the [[ZZBridge Inn]]')
    expect(s.prep.encounters.find((x) => x.id === 'zz-en')!.notes).toBe('Under the [[ZZBridge Inn]].')

    // A GM-only page: its new name is a secret, so the story players read keeps the old one (which still finds the page), and the GM is told.
    await open(page, `${w}/p/${agent.id}?edit=1`)
    await page.getByLabel(/^Name of this/).fill('ZZSECRETNAME Vane')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', agent.id))?.name).toBe('ZZSECRETNAME Vane')
    await expect(page.locator('.save-warning')).toContainText('still say')
    expect(await story()).toBe('They slept at the [[ZZBridge Inn]] and met the [[ZZQuiet Agent]].')
    expect(JSON.stringify(await getRecord(page, 'campaigns', campaignId))).not.toContain('ZZSECRETNAME')
    expect((await getRecord(page, 'entities', agent.id))?.aliases).toEqual(['ZZQuiet Agent'])
  } finally {
    await putBack(page, 'entities', [inn, agent].map((r) => [r.id, null] as [string, null]))
    await putBack(page, 'campaigns', [[campaignId, campaignWas]])
    await putBack(page, 'sessions', [[s1.id, sessionWas]])
  }
})

test('a token’s side, colour and name from a backup or another device never become part of the map’s page', async ({ page, world }) => {
  const s1 = world.session(1)
  const cinderford = world.map('Cinderford')
  await open(page, `/w/${world.slug}`)
  const was = (await getRecord(page, 'sessions', s1.id))!
  // A combatant standing on the map the old way, with an odd side: its token is a foe like any other.
  const fight = { round: 1, activeId: 'x-1', combatants: [{ id: 'x-1', name: 'ZZOdd', init: 12, side: 'foe"><b class="zz-injected">x</b><i x="', conditions: [], spot: { mapId: cinderford.id, at: [100, 100] } }] }
  await patchRecord(page, 'sessions', s1.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...(was.lectern as object), combat: fight } })
  await page.evaluate(({ w, s }) => sessionStorage.setItem(`codex.liveSession.${w}`, s), { w: world.id, s: s1.id })
  // And a token synced in with an odd side, colour and name.
  const odd = { id: 'zz-odd-token', worldId: world.id, mapId: cinderford.id, label: 'ZZ<b class="zz-injected">x</b>', kind: 'point', position: [200, 200], color: 'red;background:url(x)"><b class="zz-injected">', visibility: 'players', note: '', token: { side: '"><b class="zz-injected">' } }
  await putBack(page, 'pins', [[odd.id, odd]])
  try {
    await open(page, `/w/${world.slug}/maps/${cinderford.id}`)
    await expect(page.locator('.map-token')).toHaveCount(2)
    await expect(page.locator('.map-token.side-foe')).toHaveCount(2)
    await expect(page.locator('.zz-injected')).toHaveCount(0)
    await expect(page.locator('.map-token-name').filter({ hasText: 'ZZ<b' })).toHaveCount(1)
  } finally {
    await page.evaluate((w) => sessionStorage.removeItem(`codex.liveSession.${w}`), world.id)
    await putBack(page, 'sessions', [[s1.id, was]])
    await removeTokens(page, cinderford.id)
  }
})

test('a backup with an odd page (a number for a name, a word for its tags) still opens', async ({ page }) => {
  const W = crypto.randomUUID()
  const [odd, fine] = [crypto.randomUUID(), crypto.randomUUID()]
  const now = Date.now()
  const pageOf = (id: string, extra: Record<string, unknown>) => ({ id, worldId: W, type: 'npc', name: 'Fine page', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now, ...extra })
  const backup = {
    format: 'campaign-codex-world',
    version: 1,
    exportedAt: new Date().toISOString(),
    world: { id: W, name: 'ZZOdd backup', description: '', system: 'System agnostic', createdAt: now, updatedAt: now },
    campaigns: [],
    entities: [pageOf(odd, { name: 1234, tags: 'smugglers', body: 42, fields: { a: 1 } }), pageOf(fine, {})],
    maps: [],
    pins: [],
    sessions: [],
    assets: [],
  }
  const worlds = async () => (await page.evaluate(() => new Promise<string[]>((resolve) => {
    const req = indexedDB.open('ttrpg-campaign-manager')
    req.onsuccess = () => {
      const all = req.result.transaction('worlds').objectStore('worlds').getAll()
      all.onsuccess = () => resolve((all.result as { id: string; name: string }[]).filter((w) => w.name === 'ZZOdd backup').map((w) => w.id))
    }
  })))
  await open(page, '/')
  let made: string[] = []
  try {
    await page.locator('input[type=file]').first().setInputFiles({ name: 'odd.codex.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await expect.poll(async () => (made = await worlds()).length).toBe(1)
    await open(page, `/w/${made[0]}`)
    await expect(page.locator('.topbar')).toBeVisible()
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
    await open(page, `/w/${made[0]}/npcs`)
    await expect(page.getByText('1234').first()).toBeVisible()
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
  } finally {
    const ents = await page.evaluate((w) => new Promise<string[]>((resolve) => {
      const req = indexedDB.open('ttrpg-campaign-manager')
      req.onsuccess = () => {
        const all = req.result.transaction('entities').objectStore('entities').getAll()
        all.onsuccess = () => resolve((all.result as { id: string; worldId: string }[]).filter((e) => w.includes(e.worldId)).map((e) => e.id))
      }
    }), made)
    await putBack(page, 'entities', ents.map((id) => [id, null] as [string, null]))
    await putBack(page, 'worlds', made.map((id) => [id, null] as [string, null]))
  }
})

test('a pasted recap’s “new” page whose name is already a page adds to that page, and a name twice makes one page', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  const sabe = world.page('Sabe Hallows')
  await open(page, `${w}/s/${s1.id}?tab=notes`)
  const before = await getRecord(page, 'sessions', s1.id)
  const sabeWas = await getRecord(page, 'entities', sabe.id)
  const named = (names: string[]) =>
    page.evaluate(
      ({ wid, names }) =>
        new Promise<{ id: string; name: string }[]>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const all = req.result.transaction('entities').objectStore('entities').getAll()
            all.onsuccess = () => resolve((all.result as { id: string; name: string; worldId: string; template?: boolean }[]).filter((e) => e.worldId === wid && !e.template && names.includes(e.name.trim().toLowerCase())))
          }
        }),
      { wid: world.id, names: names.map((n) => n.toLowerCase()) },
    )
  let made: string[] = []
  try {
    await page.getByRole('button', { name: 'Paste a reply' }).click()
    await page.getByPlaceholder('Paste the reply here').fill(
      [
        '## GM summary',
        '- They met Sabe again.',
        '',
        '## Player recap',
        'You met Sabe again.',
        '',
        '## World updates',
        '```json',
        '[{"kind":"new","type":"npc","name":"Sabe Hallows","summary":"ZZAI2 met again at the ford"},{"kind":"new","type":"npc","name":"ZZBrand New","summary":"a"},{"kind":"new","type":"npc","name":"zzbrand new","summary":"b"}]',
        '```',
      ].join('\n'),
    )
    await page.getByRole('button', { name: 'Check the draft' }).click()
    const review = page.locator('.world-updates')
    await expect(review).toContainText('Already a page:')
    await review.getByRole('button', { name: /^Add \d+ change/ }).click()
    await expect(review).toContainText(/change(s)? made to the world/)
    const found = await named(['Sabe Hallows', 'ZZBrand New'])
    made = found.filter((e) => e.id !== sabe.id).map((e) => e.id)
    expect(found.filter((e) => e.name.toLowerCase() === 'sabe hallows')).toHaveLength(1)
    expect(made).toHaveLength(1)
  } finally {
    await putBack(page, 'entities', [...made.map((id) => [id, null] as [string, null]), [sabe.id, sabeWas as Row]])
    if (before) await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('Back after Next gives a fighter back the rounds counted off their conditions, and Undo on Defeated or ✕ gives them their turn back', async ({ page, world }) => {
  const s1 = world.session(1)
  const w = `/w/${world.slug}`
  await open(page, w)
  const was = (await getRecord(page, 'sessions', s1.id))!
  const f = (id: string, name: string, init: number, conditions: string[] = []) => ({ id, name, init, side: 'foe', conditions })
  const fight = { round: 1, activeId: 'zA', combatants: [f('zA', 'ZZAlpha', 20, ['Burning 2']), f('zB', 'ZZBravo', 15), f('zC', 'ZZCharlie', 10)] }
  await patchRecord(page, 'sessions', s1.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...(was.lectern as object), combat: fight } })
  type Fight = { round: number; activeId?: string; combatants: { id: string; conditions: string[]; defeated?: boolean }[] }
  const now = async () => ((await getRecord(page, 'sessions', s1.id))!.lectern as { combat: Fight }).combat
  try {
    await open(page, `${w}/s/${s1.id}/lectern`)
    const panel = page.locator('#lectern-initiative')
    await panel.getByRole('button', { name: 'Next turn ▶' }).click()
    await expect.poll(async () => (await now()).combatants[0].conditions).toEqual(['Burning 1'])
    await panel.getByRole('button', { name: /Back/ }).first().click()
    await expect.poll(async () => { const c = await now(); return [c.activeId, c.combatants[0].conditions] }).toEqual(['zA', ['Burning 2']])

    // Defeated on the fighter whose turn it is, then Undo: the turn is theirs again.
    const alpha = panel.locator('.combatant', { hasText: 'ZZAlpha' })
    await alpha.getByRole('button', { name: /ZZAlpha/ }).first().click()
    await alpha.getByRole('button', { name: 'Defeated' }).click()
    await expect.poll(async () => (await now()).activeId).toBe('zB')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => { const c = await now(); return [c.activeId, c.round, !!c.combatants[0].defeated] }).toEqual(['zA', 1, false])

    // ✕ on the last fighter on their turn moves the round on; Undo moves it back.
    await patchRecord(page, 'sessions', s1.id, { lectern: { ...(was.lectern as object), combat: { ...fight, activeId: 'zC' } } })
    await open(page, `${w}/s/${s1.id}/lectern`)
    const charlie = panel.locator('.combatant', { hasText: 'ZZCharlie' })
    await charlie.getByRole('button', { name: /ZZCharlie/ }).first().click()
    await charlie.getByRole('button', { name: 'Remove ZZCharlie' }).click()
    await expect.poll(async () => { const c = await now(); return [c.activeId, c.round] }).toEqual(['zA', 2])
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => { const c = await now(); return [c.activeId, c.round, c.combatants.length] }).toEqual(['zC', 1, 3])
  } finally {
    await putBack(page, 'sessions', [[s1.id, was]])
  }
})

test('an empty turn order offers the session’s planned fights, so the Fight layout has them', async ({ page, world }) => {
  const s1 = world.session(1)
  const w = `/w/${world.slug}`
  await open(page, w)
  const was = (await getRecord(page, 'sessions', s1.id))!
  const planned = (was.prep as { encounters: { name: string; foes: unknown[] }[] }).encounters.filter((e) => e.foes.length)
  expect(planned.length).toBeGreaterThan(0)
  await patchRecord(page, 'sessions', s1.id, { playedAt: undefined, lectern: { ...(was.lectern as object), combat: { round: 0, combatants: [] } } })
  try {
    await open(page, `${w}/s/${s1.id}/lectern`)
    const panel = page.locator('#lectern-initiative')
    const offer = panel.locator('.planned-fights')
    await expect(offer).toContainText(planned[0].name)
    await offer.getByRole('button', { name: new RegExp(planned[0].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).click()
    await expect(panel.locator('.combatant').first()).toBeVisible()
    await expect(offer).toHaveCount(0)
  } finally {
    await putBack(page, 'sessions', [[s1.id, was]])
  }
})

test('a map drawn with a scale bar measures trips by it, with no scale set (the example’s own map)', async ({ page, world }) => {
  const map = world.map('Vael Ardith')
  const w = `/w/${world.slug}`
  type P = { mapId: string; label?: string; entityId?: string; position?: [number, number] }
  const pages = new Map(world.dump.entities.map((e) => [e.id, e]))
  const pins = (world.dump.pins as unknown as P[]).filter((p) => p.mapId === map.id && p.position && p.entityId && pages.get(p.entityId)?.visibility === 'players')
  const names = pins.map((p) => p.label || pages.get(p.entityId!)!.name).filter((n, i, all) => all.indexOf(n) === i && all.lastIndexOf(n) === i)
  expect(names.length).toBeGreaterThan(1)
  await open(page, w)
  expect((await getRecord(page, 'maps', map.id))?.scale).toBeUndefined()
  await open(page, `${w}/maps/${map.id}`)
  await (await mapTool(page, 'Trip')).click()
  const bar = page.locator('.trip-bar')
  const clear = bar.getByRole('button', { name: 'Clear' })
  if (await clear.isEnabled()) await clear.click()
  await page.locator(`.leaflet-marker-icon[title$="${names[0]}"]`).first().click({ force: true })
  await page.locator(`.leaflet-marker-icon[title$="${names[1]}"]`).first().click({ force: true })
  await expect(bar.locator('.measure-total')).toContainText('leagues')
  await expect(bar).toContainText(/About .*(day|week)/)
  await expect(bar).not.toContainText('scale first')
})

test('a note saved meanwhile on the player’s other device comes back as a clash, not overwritten (a pretend server)', async ({ page, world }) => {
  await offline(page)
  const sent: { body: string; based_on?: string | null }[] = []
  await page.route('**/rest/v1/rpc/save_player_note', async (route) => {
    sent.push(route.request().postDataJSON())
    const clash = sent.length === 1 ? { body: 'From my laptop: the key is under the mat.', updatedBy: 'u-sam', updatedAt: new Date().toISOString() } : null
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(clash) })
  })
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  try {
    await open(page, `/w/${copy.id}/scratchpad`)
    const box = page.getByPlaceholder('Anything you want to remember…')
    await box.fill('Buy rope.')
    await box.blur()
    await expect(page.getByRole('alert')).toContainText('You changed these notes on another device')
    expect(sent[0]).toMatchObject({ body: 'Buy rope.', based_on: '' })
    await page.getByRole('button', { name: 'Keep both' }).click()
    await expect.poll(() => sent.length).toBe(2)
    expect(sent[1]).toMatchObject({ body: 'From my laptop: the key is under the mat.\n\nBuy rope.', based_on: 'From my laptop: the key is under the mat.' })
  } finally {
    await copy.remove()
  }
})

test('Edit my character sends what the form started from, and a GM’s change meanwhile is said, not undone (a pretend server)', async ({ page, world }) => {
  await offline(page)
  const sent: { summary: string; fields: { key: string; value: string }[]; seen?: { summary: string; fields: unknown[] } }[] = []
  await page.route('**/rest/v1/rpc/member_world', (route) => route.abort())
  await page.route('**/rest/v1/rpc/edit_my_character', async (route) => {
    sent.push(route.request().postDataJSON())
    const answer = sent.length === 1 ? { ok: false, changed: ['fields'], now: { summary: 'ZZ the GM’s new summary', fields: [{ key: 'HP', value: '4/20' }], playerBody: '' } } : { ok: true }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) })
  })
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const mine = world.dump.entities.find((e) => e.visibility === 'players' && e.type === 'pc' && !(e as unknown as { template?: boolean }).template)!
  try {
    await open(page, `/w/${copy.id}/p/${mine.id}@mtestcop`)
    await page.getByRole('button', { name: 'Edit my character' }).click()
    const dialog = page.getByRole('dialog')
    const firstValue = dialog.locator('.field-row input').nth(1)
    await firstValue.fill('ZZ changed by the player')
    await dialog.getByRole('button', { name: /^Save/ }).click()
    await expect(dialog).toContainText('Your GM changed your character’s details a moment ago')
    expect(sent[0].seen?.summary).toBe(mine.summary)
    // The summary the player left alone now shows the GM's; saving again sends the GM's sheet as what it started from.
    await expect(dialog.getByPlaceholder('e.g. Half-elf bard with a stolen lute')).toHaveValue('ZZ the GM’s new summary')
    await dialog.getByRole('button', { name: /^Save/ }).click()
    await expect.poll(() => sent.length).toBe(2)
    expect(sent[1].seen).toMatchObject({ summary: 'ZZ the GM’s new summary', fields: [{ key: 'HP', value: '4/20' }] })
    expect(sent[1].summary).toBe('ZZ the GM’s new summary')
  } finally {
    await copy.remove()
  }
})
