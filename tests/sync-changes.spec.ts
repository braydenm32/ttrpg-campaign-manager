import type { Browser, Request } from '@playwright/test'
import { expect, test, type Device, type Page } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { KEPT, refuseKeptBlobs } from './lib/keptBlobs'
import { PORT } from './lib/server'
import { changeCollector } from '../src/cloud/changes'

/**
 * Sync reads only what changed (src/cloud/changes.ts, src/cloud/sync.ts): an ordinary sync after an
 * edit reads and compares only the rows the database says were saved, whether this tab saved them or
 * another one did, and sends deletes; it reads every row the first time after the app opens, when
 * "Sync now" is pressed, and whenever it can't tell exactly what changed. A save no tab heard of is
 * found by the next sync that reads everything, and a reveal held back while its Undo note is up goes
 * with the ordinary sync after the note has gone. With a pretend cloud (tests/lib/cloud.ts).
 */

const DB = 'ttrpg-campaign-manager'
const TABLES = ['worlds', 'entities', 'pins'] as const
const one = (id: string) => ({ from: id, to: id, d: 1, l: null, r: null })

test.describe('which rows changed (no browser)', () => {
  test('single rows are noted by table; indexes, other tables and other databases are not', () => {
    const c = changeCollector(DB, TABLES)
    c.note({
      [`idb://${DB}/entities/`]: { from: 'b', to: 'b', d: 2, l: one('a'), r: null },
      [`idb://${DB}/entities/:dels`]: one('a'),
      [`idb://${DB}/entities/worldId`]: one('w1'),
      [`idb://${DB}/history/`]: one('h1'),
      [`idb://${DB}/pins/`]: { d: 0 },
      [`idb://another/entities/`]: one('x'),
    })
    const got = c.take()
    expect(got.all).toBe(false)
    expect([...got.rows.keys()]).toEqual(['entities'])
    expect([...got.rows.get('entities')!].sort()).toEqual(['a', 'b'])
    // Taken: the next look starts from nothing.
    const next = c.take()
    expect(next.all).toBe(false)
    expect(next.rows.size).toBe(0)
  })

  test('anything it can’t name row by row means reading everything', () => {
    const range = changeCollector(DB, TABLES)
    range.note({ [`idb://${DB}/pins/`]: { from: 'a', to: 'm', d: 1 } })
    expect(range.take().all).toBe(true)
    // A tab back from the browser's back-forward memory: Dexie says "all".
    const woke = changeCollector(DB, TABLES)
    woke.note({ all: { from: -Infinity, to: [[]], d: 1 } })
    expect(woke.take().all).toBe(true)
    // Not keys at all (a table cleared: from the smallest key to the largest).
    const cleared = changeCollector(DB, TABLES)
    cleared.note({ [`idb://${DB}/worlds/`]: { from: -Infinity, to: [[]], d: 1 } })
    expect(cleared.take().all).toBe(true)
    // Very many rows at once.
    const many = changeCollector(DB, TABLES)
    for (let i = 0; i < 500; i++) many.note({ [`idb://${DB}/entities/`]: one(`p${i}`) })
    const got = many.take()
    expect(got.all).toBe(true)
    expect(got.rows.size).toBe(0)
    // And asked for by sync itself (after a problem).
    const asked = changeCollector(DB, TABLES)
    asked.note({ [`idb://${DB}/entities/`]: one('a') })
    asked.everything()
    expect(asked.take()).toEqual({ all: true, rows: new Map() })
  })
})

/** A fresh browser profile at the test's screen size, refusing anything but the test server. */
async function freshContext(browser: Browser, device: Device) {
  const context = await browser.newContext({
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    viewport: device === 'phone' ? { width: 390, height: 844 } : { width: 1366, height: 860 },
  })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

type Sent = { table_name: string; id: string; data: Record<string, unknown> | null; deleted: boolean }

/** What the last sync read: rows compared, and worlds read whole (the sync badge keeps it for tests). */
async function looked(page: Page) {
  const v = await page.locator('.sync-badge').getAttribute('data-looked')
  const [rows, whole] = (v ?? '').split(' ').map(Number)
  return { rows, whole }
}

/**
 * That the last sync read only the rows just changed (`rows` of them), not the whole world. A pull
 * that brought something writes the world's own sync bookkeeping, and the next ordinary sync reads
 * the world row too (found unchanged): on a busy machine that can be this one, so one more is allowed.
 */
async function readOnly(page: Page, rows: number) {
  await expect
    .poll(async () => {
      const l = await looked(page)
      return l.whole === 0 && l.rows >= rows && l.rows <= rows + 1
    })
    .toBe(true)
}

/** Says a row was saved, as Dexie in another tab of the app says it. */
function heardFromAnotherTab(page: Page, table: string, id: string, deleted = false) {
  return page.evaluate(
    ({ db, table, id, deleted }) => {
      const one = { from: id, to: id, d: 1, l: null, r: null }
      const bc = new BroadcastChannel('x-storagemutated-1')
      bc.postMessage({ [`idb://${db}/${table}/`]: one, ...(deleted ? { [`idb://${db}/${table}/:dels`]: one } : {}) })
      bc.close()
    },
    { db: DB, table, id, deleted },
  )
}

function deleteRow(page: Page, table: string, id: string) {
  return page.evaluate(
    ({ db, table, id }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open(db)
        req.onsuccess = () => {
          const tx = req.result.transaction(table, 'readwrite')
          tx.objectStore(table).delete(id)
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    { db: DB, table, id },
  )
}

test('an ordinary sync reads only what changed, in this tab or another; Sync now reads everything (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the sync badge is in the sidebar; the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const sent: Sent[] = []
    context.on('request', (r: Request) => {
      if (r.method() === 'POST' && r.url().includes('/rest/v1/records')) sent.push(...(r.postDataJSON() as Sent[]))
    })
    const page = await context.newPage()
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Lantern Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = new URL(page.url()).pathname.split('/').slice(0, 3).join('/')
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
    const worldId = (state.worldId = worldRow.id as string)
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    // A few pages already there, so reading everything and reading one row look different.
    const now = Date.now()
    const page0 = { worldId, type: 'npc', visibility: 'gm', summary: '', body: '', gmNotes: '', tags: [], fields: [], createdAt: now, updatedAt: now }
    await putRows(page, 'entities', ['Ferryman', 'Miller', 'Reeve'].map((name, i) => ({ ...page0, id: `sync-changes-${i}`, name })))

    // Opening the app: the first sync reads every row of the world.
    await page.goto(`${w}/settings?tab=world`)
    const badge = page.locator('.sync-badge')
    await expect(badge).toHaveText(/Synced/, { timeout: 20_000 })
    await expect.poll(async () => (await looked(page)).whole).toBe(1)
    const everything = (await looked(page)).rows
    expect(everything).toBe(4)
    expect(sent.some((r) => r.table_name === 'worlds' && r.id === worldId)).toBe(true)

    // An edit here: the next sync reads that one row and sends it.
    sent.length = 0
    await page.getByLabel('Name').first().fill('The Lantern Road, retold')
    await page.getByLabel('Name').first().blur()
    await expect.poll(() => sent.some((r) => r.table_name === 'worlds' && r.data?.name === 'The Lantern Road, retold'), { timeout: 15_000 }).toBe(true)
    await expect(badge).toHaveText(/Synced/)
    await readOnly(page, 1)

    // A page saved by another tab of the app: heard of, read, and sent.
    sent.length = 0
    const person = { ...page0, id: 'sync-changes-person', name: 'Wenna of the Ford' }
    await putRows(page, 'entities', [person])
    await heardFromAnotherTab(page, 'entities', person.id)
    await expect.poll(() => sent.some((r) => r.id === person.id && !r.deleted), { timeout: 15_000 }).toBe(true)
    await readOnly(page, 1)

    // Deleted in another tab: the cloud is told, though there is no row left to read.
    sent.length = 0
    await deleteRow(page, 'entities', person.id)
    await heardFromAnotherTab(page, 'entities', person.id, true)
    await expect.poll(() => sent.find((r) => r.id === person.id)?.deleted, { timeout: 15_000 }).toBe(true)
    await readOnly(page, 0)

    // A save no tab heard of (written behind the app's back): an ordinary sync doesn't see it...
    sent.length = 0
    const quiet = { ...person, id: 'sync-changes-unheard', name: 'Old Tamsin' }
    await putRows(page, 'entities', [quiet])
    await page.getByLabel('Name').first().fill('The Lantern Road')
    await page.getByLabel('Name').first().blur()
    await expect.poll(() => sent.some((r) => r.table_name === 'worlds' && r.data?.name === 'The Lantern Road'), { timeout: 15_000 }).toBe(true)
    await readOnly(page, 1)
    expect(sent.some((r) => r.id === quiet.id)).toBe(false)
    // ...and Sync now, which reads everything, sends it.
    await badge.click()
    await expect.poll(() => sent.some((r) => r.id === quiet.id), { timeout: 15_000 }).toBe(true)
    await expect.poll(() => looked(page)).toEqual({ rows: 5, whole: 1 })

    // A page made public with an Undo note up waits for the note to go (so Undo takes it back before
    // any player sees it), then goes up with the next ordinary sync.
    await page.goto(`${w}/npcs?view=table`)
    await expect.poll(async () => (await looked(page)).whole, { timeout: 20_000 }).toBe(1)
    sent.length = 0
    await page.getByRole('checkbox', { name: 'Tick Ferryman' }).check()
    // A world with no campaign yet says "public" for what players and readers see.
    await page.getByRole('group', { name: 'The ticked pages' }).getByRole('button', { name: 'Make public' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Make them public' }).click()
    const note = page.locator('.undo-toast')
    await expect(note).toContainText('made public')
    const revealed = () => sent.some((r) => r.id === 'sync-changes-0' && r.data?.visibility === 'players')
    await page.waitForTimeout(4500)
    if (await note.isVisible()) expect(revealed(), 'sent while Undo was still on screen').toBe(false)
    await expect(note).toHaveCount(0, { timeout: 30_000 })
    await expect.poll(revealed, { timeout: 15_000 }).toBe(true)
    await readOnly(page, 1)

    // “Keep notes until I close them” (question 25, A11Y-4): the note and its Undo stay, but players wait on them half
    // a minute at most, then it goes up. Undo pressed after that is a change of its own, and takes it back for them too.
    await page.evaluate(() => localStorage.setItem('notes.stay', 'on'))
    await page.goto(`${w}/npcs?view=table`)
    await expect.poll(async () => (await looked(page)).whole, { timeout: 20_000 }).toBe(1)
    sent.length = 0
    await page.getByRole('checkbox', { name: 'Tick Miller' }).check()
    await page.getByRole('group', { name: 'The ticked pages' }).getByRole('button', { name: 'Make public' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Make them public' }).click()
    await expect(note).toContainText('made public')
    const miller = (visibility: string) => sent.some((r) => r.id === 'sync-changes-1' && r.data?.visibility === visibility)
    await page.waitForTimeout(16_000)
    await expect(note).toBeVisible()
    expect(miller('players'), 'sent while it could still be taken back unseen').toBe(false)
    await expect.poll(() => miller('players'), { timeout: 30_000 }).toBe(true)
    await expect(note).toBeVisible()
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect(note).toHaveCount(0)
    await expect.poll(() => miller('gm'), { timeout: 15_000 }).toBe(true)
  } finally {
    await context.close()
  }
})

/** A new world on a signed-in device, sync on, with a pretend cloud that answers a pull with `served`. */
async function syncedWorld(context: Awaited<ReturnType<typeof freshContext>>, cloudWorlds?: () => unknown[]) {
  const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  await fakeCloud(context, state)
  const served: Record<string, unknown>[] = []
  await context.route(/\/rest\/v1\/records/, (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(served) }) : route.fallback(),
  )
  if (cloudWorlds)
    await context.route(/\/rest\/v1\/cloud_worlds/, (route) =>
      route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cloudWorlds()) }) : route.fallback(),
    )
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill('The Lantern Road')
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  const w = new URL(page.url()).pathname.split('/').slice(0, 3).join('/')
  const worldRow = await page.evaluate(
    () =>
      new Promise<Record<string, unknown>>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction('worlds').objectStore('worlds').getAll()
          get.onsuccess = () => {
            req.result.close()
            resolve(get.result[0])
          }
        }
      }),
  )
  const worldId = (state.worldId = worldRow.id as string)
  return { page, w, worldId, worldRow, served }
}

test('two devices changed the same thing: the note stays until it is closed, through later syncs and a reload, and closing it is remembered (DATASAFE-1)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync and the same note on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, w, worldId, worldRow, served } = await syncedWorld(context)
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    const now = Date.now()
    const miller = { id: 'sync-clash-miller', worldId, type: 'npc', name: 'ZZ Miller of the Ford', visibility: 'gm', summary: 'As first written.', body: '', gmNotes: '', tags: [], fields: [], createdAt: now, updatedAt: now }
    await putRows(page, 'entities', [miller])
    await page.goto(`${w}/settings?tab=world`)
    const badge = page.locator('.sync-badge')
    await expect(badge).toHaveText(/Synced/, { timeout: 20_000 })
    await expect.poll(async () => (await looked(page)).whole).toBe(1)

    // Changed on another device, and here, in the same box, before either heard of the other.
    served.push({ table_name: 'entities', id: miller.id, data: { ...miller, summary: 'Changed on the phone.', updatedAt: now + 5 }, deleted: false, updated_at: new Date(Date.now() + 60_000).toISOString() })
    await putRows(page, 'entities', [{ ...miller, summary: 'Changed on the laptop.', updatedAt: now + 9 }])
    await heardFromAnotherTab(page, 'entities', miller.id)

    const note = page.locator('.save-warning')
    await expect(note).toContainText('ZZ Miller of the Ford', { timeout: 20_000 })
    await expect(note).toContainText('changed here and on another device')
    await expect(note).toContainText('History')
    // This device's words were kept.
    expect(
      await page.evaluate(
        (id) =>
          new Promise<string>((resolve) => {
            const req = indexedDB.open('ttrpg-campaign-manager')
            req.onsuccess = () => {
              const get = req.result.transaction('entities').objectStore('entities').get(id)
              get.onsuccess = () => {
                req.result.close()
                resolve(get.result.summary)
              }
            }
          }),
        miller.id,
      ),
    ).toBe('Changed on the laptop.')
    // The other device has nothing more to say: the syncs that follow are uneventful, and used to wipe the note in half a second.
    served.length = 0
    await badge.click()
    await expect(badge).toHaveText('☁️ Synced', { timeout: 20_000 })
    await page.waitForTimeout(2500)
    await expect(badge).toHaveText('☁️ Synced')
    await expect(note).toContainText('changed here and on another device')
    // A reload before anyone read it: still there. Closed: gone for good.
    await page.reload()
    await expect(note).toContainText('ZZ Miller of the Ford', { timeout: 20_000 })
    await note.getByRole('button', { name: 'Close' }).click()
    await expect(note).toHaveCount(0)
    await page.reload()
    await expect(badge).toHaveText(/Synced/, { timeout: 20_000 })
    await page.waitForTimeout(1000)
    await expect(note).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('a file renamed on another device keeps the picture this one has, and one deleted there goes in Recently deleted with it (src/keptFiles.ts)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  // As strict as Safari: a picture read from the device can't be put back as it was.
  await refuseKeptBlobs(context)
  try {
    const { page, w, worldId, worldRow, served } = await syncedWorld(context)
    const refused: string[] = []
    page.on('console', (m) => m.text().startsWith(KEPT) && refused.push(m.text()))
    const file = { id: 'sync-kept-file', worldId, name: 'As uploaded.png', mime: 'image/png', size: 5000, tags: [], visibility: 'gm', createdAt: 1 }
    await page.evaluate(
      ({ db, file }) =>
        new Promise<void>((ok, no) => {
          const req = indexedDB.open(db)
          req.onsuccess = () => {
            const tx = req.result.transaction('assets', 'readwrite')
            tx.objectStore('assets').put({ ...file, blob: new Blob([new Uint8Array(5000).fill(7)], { type: 'image/png' }) })
            tx.oncomplete = () => (req.result.close(), ok())
            tx.onerror = () => no(tx.error)
          }
        }),
      { db: DB, file },
    )
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    await page.goto(`${w}/settings?tab=world`)
    const badge = page.locator('.sync-badge')
    await expect(badge).toHaveText(/Synced/, { timeout: 20_000 })
    await expect.poll(async () => (await looked(page)).whole).toBe(1)

    /** The file's name and its bytes: where it lives, or (`bin`) where a deleted one is kept. */
    const kept = (bin = false) =>
      page.evaluate(
        ({ db, id, bin }) =>
          new Promise<string>((ok) => {
            const req = indexedDB.open(db)
            req.onsuccess = () => {
              const get = req.result.transaction(bin ? 'bin' : 'assets').objectStore(bin ? 'bin' : 'assets').getAll()
              get.onsuccess = async () => {
                req.result.close()
                const all = bin ? (get.result as { rows: { table: string; rows: { id: string }[] }[] }[]).flatMap((b) => b.rows.filter((r) => r.table === 'assets').flatMap((r) => r.rows)) : (get.result as { id: string }[])
                const row = all.find((a) => a.id === id) as { name: string; blob: Blob } | undefined
                if (!row) return ok('gone')
                const bytes = new Uint8Array(await row.blob.arrayBuffer())
                ok(`${row.name}: ${bytes.filter((b) => b === 7).length} of ${row.blob.type}`)
              }
            }
          }),
        { db: DB, id: file.id, bin },
      )
    const later = (n: number) => new Date(Date.now() + n * 60_000).toISOString()
    for (const [i, name] of ['Renamed there.png', 'And again.png'].entries()) {
      served.splice(0, served.length, { table_name: 'assets', id: file.id, data: { ...file, name }, deleted: false, updated_at: later(i + 1) })
      await badge.click()
      await expect.poll(() => kept(), { timeout: 20_000 }).toBe(`${name}: 5000 of image/png`)
    }
    served.splice(0, served.length, { table_name: 'assets', id: file.id, data: null, deleted: true, updated_at: later(3) })
    await badge.click()
    await expect.poll(() => kept(), { timeout: 20_000 }).toBe('gone')
    await expect.poll(() => kept(true)).toBe('And again.png: 5000 of image/png')
    expect(refused).toEqual([])
  } finally {
    await context.close()
  }
})

test('a world that syncs on a device where nobody is signed in says so: in the menu, on the Desk and in World settings (DATASAFE-2)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the sync badge is in the sidebar; the same words on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, w, worldRow } = await syncedWorld(context)
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    await page.goto(`${w}/settings?tab=world`)
    const badge = page.locator('.sync-badge')
    await expect(badge).toHaveText(/Synced/, { timeout: 20_000 })
    // Signed out (here, or the sign-in ran out): from now on every page opens with no sign-in kept.
    await context.addInitScript(() => {
      for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token$/.test(k)) localStorage.removeItem(k)
    })
    await page.goto(w)
    await expect(badge).toHaveText('⚠️ Not syncing: sign in', { timeout: 20_000 })
    await expect(page.locator('.keep-safe')).toContainText('This world isn’t syncing. Sync is on for it, but you’re signed out on this device')
    await badge.click()
    await expect(page).toHaveURL(/settings\?tab=players/)
    await expect(page.locator('#settings-sync')).toContainText('Sync is on for this world, but you’re signed out on this device')
    await expect(page.locator('#settings-sync').getByRole('button', { name: 'Sign in or create an account' })).toBeVisible()
  } finally {
    await context.close()
  }
})

test('a world whose cloud copy is gone: a co-GM’s device is not offered “Upload it to the cloud again”, and the owner’s is asked first (LIVE-3)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same settings on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    // The cloud has no copy of any world: whatever this device asks, it is told there is none.
    const { page, w, worldRow } = await syncedWorld(context, () => [])
    const sentWorlds: string[] = []
    context.on('request', (r: Request) => {
      if (r.method() === 'POST' && r.url().includes('/rest/v1/cloud_worlds')) sentWorlds.push(r.url())
    })
    const gone = (mine: boolean | undefined) => putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true, gone: true, by: '00000000-0000-4000-8000-0000000000aa', mine } }])
    const section = page.locator('#settings-sync')
    const again = section.getByRole('button', { name: 'Upload it to the cloud again' })

    // A co-GM's device: the owner took the cloud copy away. Keeping it here is the only offer.
    await gone(false)
    await page.goto(`${w}/settings?tab=players`)
    await expect(section).toContainText('Only the world’s owner can put it in the cloud again')
    await expect(section.getByRole('button', { name: 'Keep it on this device only' })).toBeVisible()
    await expect(again).toHaveCount(0)

    // The owner's device: offered, and asked first. Cancel uploads nothing.
    await gone(true)
    await page.goto(`${w}/settings?tab=players`)
    await again.click()
    const ask = page.getByRole('dialog', { name: 'Upload this world to the cloud again?' })
    await expect(ask).toContainText('owned by the account signed in now')
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForTimeout(500)
    expect(sentWorlds).toEqual([])
    await expect(again).toBeVisible()

    // A device that never learned whose the copy was: the question says not to if you were its co-GM.
    await gone(undefined)
    await page.goto(`${w}/settings?tab=players`)
    await again.click()
    await expect(ask).toContainText('Only do this if the world is yours')
    await ask.getByRole('button', { name: 'Cancel' }).click()
    expect(sentWorlds).toEqual([])
  } finally {
    await context.close()
  }
})
