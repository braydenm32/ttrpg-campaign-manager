import type { Browser, BrowserContext, Page, Route } from '@playwright/test'
import { expect, go, here, open, test } from './fixtures'
import { fakeCloud, GM, putRows, type CloudState } from './lib/cloud'
import { png } from './lib/png'
import { PORT } from './lib/server'

/**
 * Cloud space per account (supabase/migrations/20261215000000_storage_limits.sql, src/cloud/storageSpace.ts),
 * with a pretend cloud (laptop only):
 *  - a full account's new file isn't even tried: it stays on the device, the sync note names it and
 *    says why, the syncs after an edit still read only what changed, and it goes up once there's room;
 *  - a file the cloud refuses because the account has just filled up is named as waiting for room
 *    (a co-GM's note says it's the world owner's space), not as an upload that failed;
 *  - Your account shows how much is used, of how much, and says when it's full; a cloud that can't say
 *    shows nothing;
 *  - a map pack's new pieces wait on the device when the space is full (the packs page says so), and
 *    go up once there's room.
 */

const MB = 1024 * 1024

/** A fresh browser profile at a laptop's size, refusing anything but the test server. */
async function freshContext(browser: Browser) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

const emptyCloud = (): CloudState => ({ worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] })
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

/** What the last sync read: rows compared, and worlds read whole (the sync badge keeps it for tests). */
async function looked(page: Page) {
  const v = await page.locator('.sync-badge').getAttribute('data-looked')
  const [rows, whole] = (v ?? '').split(' ').map(Number)
  return { rows, whole }
}

/**
 * A new world with a picture made on this device, then sync switched on, open at its Players and
 * sharing settings. `space` is what the cloud says of the owner's space each time it's asked;
 * `upload` answers each upload (nothing: it goes in).
 */
async function worldWithPicture(context: BrowserContext, space: () => unknown, upload?: (route: Route) => Promise<void>) {
  const state = emptyCloud()
  await fakeCloud(context, state)
  const asked: string[] = []
  await context.route('**/rest/v1/rpc/world_storage', (route) => {
    asked.push(String((route.request().postDataJSON() as { wid?: string })?.wid))
    return json(route, space())
  })
  const uploads: string[] = []
  await context.route(/\/storage\/v1\/object\/assets\//, async (route) => {
    const method = route.request().method()
    if (method !== 'POST' && method !== 'PUT') return route.fallback()
    uploads.push(route.request().url())
    return upload ? upload(route) : route.fallback()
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
  return { page, state, asked, uploads, w }
}

test('a full account’s new file stays on this device, the note says why, and it goes up once there’s room (a pretend cloud)', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser)
  try {
    let space: unknown = { used: 301 * MB, limit: 300 * MB, mine: true }
    const { page, state, asked, uploads, w } = await worldWithPicture(context, () => space)

    // Not even tried: one question to the cloud, no upload, and the note names it and says why.
    const note = page.locator('.notice', { hasText: 'cloud space is full' })
    await expect(note).toContainText('“The Lantern Road”: your 300 MB of cloud space is full, so a new file stays on this device for now: Harbour sketch.')
    await expect(note).toContainText('Everything else still syncs')
    await expect(page.locator('.notice', { hasText: 'couldn’t upload' })).toHaveCount(0)
    await expect(page.locator('.sync-badge')).toHaveText('⚠️ Synced, with a note')
    expect(uploads).toEqual([])
    expect(asked).toContain(state.worldId)

    // An edit is synced as usual, reading only what changed (a file waiting for room doesn't make
    // every sync read the whole world), and the note stays.
    const before = asked.length
    await go(page, `${w}/settings?tab=world`)
    await page.getByLabel('Name').first().fill('The Lantern Road, retold')
    await page.getByLabel('Name').first().blur()
    await expect
      .poll(async () => {
        const l = await looked(page)
        return l.whole === 0 && l.rows >= 1 && l.rows <= 2
      })
      .toBe(true)
    await go(page, `${w}/settings?tab=players`)
    await expect(note).toBeVisible()
    expect(asked.length).toBe(before)
    expect(uploads).toEqual([])

    // Room again (a file deleted elsewhere, say): the next whole read sends it, and the note goes.
    space = { used: 120 * MB, limit: 300 * MB, mine: true }
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect.poll(() => uploads.length).toBe(1)
    await expect(page.locator('.sync-badge')).toHaveText('☁️ Synced')
    await expect(note).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('a file the cloud refuses as the owner’s space fills up is said to wait for room, not to have failed (a pretend cloud)', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser)
  try {
    // A co-GM's upload: there's room when asked, but the cloud refuses it (someone else filled the
    // space meanwhile), and asked again it's full.
    let full = false
    const { page, uploads } = await worldWithPicture(
      context,
      () => ({ used: full ? 300 * MB : 299 * MB, limit: 300 * MB, mine: false }),
      async (route) => {
        full = true
        await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }) })
      },
    )
    const note = page.locator('.notice', { hasText: 'cloud space is full' })
    await expect(note).toContainText('the world owner’s 300 MB of cloud space is full, so a new file stays on this device for now: Harbour sketch.')
    await expect(page.locator('.notice', { hasText: 'couldn’t upload' })).toHaveCount(0)
    expect(uploads).toHaveLength(1)
    // Later syncs don't keep trying it while the space is full.
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect(page.getByText(/Last synced/)).toBeVisible()
    await page.waitForTimeout(1000)
    expect(uploads).toHaveLength(1)
    await expect(note).toBeVisible()
  } finally {
    await context.close()
  }
})

test('Your account shows the cloud space used, and says when it’s full (a pretend cloud)', async ({ browser }) => {
  const context = await freshContext(browser)
  try {
    await fakeCloud(context, emptyCloud())
    let space: unknown = { used: 120 * MB, limit: 300 * MB }
    await context.route('**/rest/v1/rpc/my_storage', (route) => json(route, space))
    const page = await context.newPage()
    const account = page.getByRole('dialog', { name: 'Your account' })
    const openAccount = async () => {
      await page.goto('/')
      await page.getByRole('button', { name: new RegExp(GM.email) }).click()
      await expect(account).toBeVisible()
    }

    await openAccount()
    await expect(account.getByTestId('cloud-space-used')).toHaveText('120 MB of 300 MB')
    await expect(account.getByRole('progressbar', { name: 'Cloud space used' })).toHaveAttribute('value', String(120 * MB))
    await expect(account.getByText('Your cloud space is full')).toHaveCount(0)

    space = { used: 208.4 * MB, limit: null }
    await openAccount()
    await expect(account.getByTestId('cloud-space-used')).toHaveText('208 MB (no limit on your account)')
    await expect(account.getByRole('progressbar', { name: 'Cloud space used' })).toHaveCount(0)

    space = { used: 0, limit: 300 * MB }
    await openAccount()
    await expect(account.getByTestId('cloud-space-used')).toHaveText('0 MB of 300 MB')

    space = { used: 1.25 * MB, limit: 300 * MB }
    await openAccount()
    await expect(account.getByTestId('cloud-space-used')).toHaveText('1.3 MB of 300 MB')

    space = { used: 300.5 * MB, limit: 300 * MB }
    await openAccount()
    await expect(account.getByText('Your cloud space is full')).toBeVisible()

    // A cloud without the update (or a hiccup) says nothing, and nothing is shown.
    space = null
    await openAccount()
    await expect(account.getByText('Delete my account')).toBeVisible()
    await expect(account.getByText('Files in the cloud')).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('a map pack’s new pieces wait on this device while the cloud space is full, and go up once there’s room (a pretend cloud)', async ({ browser }) => {
  test.setTimeout(120_000)
  const context = await freshContext(browser)
  try {
    await fakeCloud(context, emptyCloud())
    let full = true
    await context.route('**/rest/v1/rpc/my_storage', (route) => json(route, { used: full ? 300 * MB : 10 * MB, limit: 300 * MB }))
    const uploads: string[] = []
    await context.route(/\/storage\/v1\/object\/map-packs\//, async (route) => {
      const method = route.request().method()
      if (method !== 'POST' && method !== 'PUT') return route.fallback()
      uploads.push(route.request().url())
      if (!full) return route.fallback()
      await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }) })
    })
    const sent: string[] = []
    await context.route('**/rest/v1/map_pack_pieces**', (route) => {
      if (route.request().method() === 'POST') sent.push(String((route.request().postDataJSON() as { id?: string })?.id))
      return route.fallback()
    })
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Lantern Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = here(page).split('?')[0].split('/').slice(0, 3).join('/')
    await open(page, `${w}/packs`)
    await page.locator('input[type=file]').first().setInputFiles([
      { name: 'tent.png', mimeType: 'image/png', buffer: png(64, 64, [180, 120, 60]) },
      { name: 'cart.png', mimeType: 'image/png', buffer: png(64, 64, [90, 70, 50]) },
    ])
    await page.getByLabel('Name of the new pack').fill('Camp (cloud space)')
    await page.getByRole('button', { name: 'Save the pack' }).click()

    // The first piece's pictures are refused and the space is full: the other piece isn't even tried
    // (each push tries only the first), neither goes up, and the page says so.
    const note = page.locator('.notice', { hasText: 'Your cloud space is full' })
    await expect(note).toContainText('2 new pieces stay on this device for now')
    expect(new Set(uploads.map((u) => u.split('/').slice(-2)[0])).size).toBe(1)
    expect(sent).toEqual([])

    // Room again: the next push (the page opened again) sends both, and the note goes.
    full = false
    await open(page, `${w}/packs`)
    await expect.poll(() => sent.length).toBe(2)
    await expect(note).toHaveCount(0)
  } finally {
    await context.close()
  }
})
