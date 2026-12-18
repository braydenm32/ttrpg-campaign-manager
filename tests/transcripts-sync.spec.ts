import type { Browser, BrowserContext, Page, Request } from '@playwright/test'
import { expect, test, type Device } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { getRecord, putBack } from './lib/records'
import { PORT } from './lib/server'
import { cleanTranscript, sessionWithoutTranscripts, transcriptRowOk, transcriptRows, transcriptsIn } from '../src/cloud/transcriptRows'

/**
 * A session's transcripts in the cloud are rows of their own (src/cloud/transcriptRows.ts,
 * supabase/migrations/20261214100000_transcripts.sql), while on the device each stays in its session:
 * the session goes up without them, a change to a session's notes doesn't send its transcript again,
 * a change to a transcript doesn't send its session, and one taken off goes up as deleted. Coming
 * down, a transcript finds its recording (even when it comes before its session), and a session
 * saved by an older version with its transcript inside keeps it and sends it up the new way. With a
 * pretend cloud (tests/lib/cloud.ts).
 */

const DB = 'ttrpg-campaign-manager'
const line = (start: number, text: string, speaker = 'A') => ({ start, end: start + 3, text, speaker })
const transcript = (...lines: ReturnType<typeof line>[]) => ({ engine: 'cloud', createdAt: 1765400000000, lines, speakers: { A: 'Brayden (GM)' } })

test.describe('transcripts as rows of their own (no browser)', () => {
  const session = {
    id: 's1',
    worldId: 'w1',
    notes: 'Plan',
    recordings: [
      { assetId: 'r1', startedAt: 1, bookmarks: [], transcript: transcript(line(0, 'Hello')) },
      { assetId: 'r2', startedAt: 2, bookmarks: [] },
    ],
  }
  test('a session goes up without its transcripts, and each transcript as a row with its own id', () => {
    const up = sessionWithoutTranscripts(session)
    expect(JSON.stringify(up)).not.toContain('Hello')
    expect(up.recordings).toEqual([
      { assetId: 'r1', startedAt: 1, bookmarks: [] },
      { assetId: 'r2', startedAt: 2, bookmarks: [] },
    ])
    // Nothing to take out: the same row, not a copy.
    expect(sessionWithoutTranscripts(up)).toBe(up)
    const rows = transcriptRows(session)
    expect(rows).toEqual([{ id: 's1/r1', data: { ...transcript(line(0, 'Hello')), id: 's1/r1', worldId: 'w1', sessionId: 's1', assetId: 'r1' } }])
    expect(transcriptRowOk('s1/r1', 'w1', rows[0].data)).toBe(true)
    // A row that says it is another session's, or another world's, is not taken.
    expect(transcriptRowOk('s1/r1', 'w2', rows[0].data)).toBe(false)
    expect(transcriptRowOk('s1/r9', 'w1', rows[0].data)).toBe(false)
    expect(transcriptRowOk('s1/r1', 'w1', { ...rows[0].data, sessionId: 's2' })).toBe(false)
  })
  test('a transcript that is fine comes out the same; a broken one is mended, never thrown on the floor', () => {
    const fine = transcript(line(0, 'Hello'))
    expect(cleanTranscript(fine)).toBe(fine)
    const broken = { engine: 'cloud', createdAt: 1, lines: [line(0, 'Kept'), { text: 7 }, null, 'words'], speakers: { A: 'Brayden', B: 12 } }
    expect(cleanTranscript(broken as never)).toEqual({ engine: 'cloud', createdAt: 1, lines: [line(0, 'Kept')], speakers: { A: 'Brayden' } })
    expect(cleanTranscript({ engine: 'device', createdAt: 1 } as never)).toEqual({ engine: 'device', createdAt: 1, lines: [] })
    expect(transcriptsIn({ recordings: [{ assetId: 'r1', transcript: 'nonsense' }, 'nothing', { assetId: 'r2', transcript: fine }] }).get('r2')).toBe(fine)
  })
})

type Sent = { table_name: string; id: string; data: Record<string, unknown> | null; deleted: boolean }

async function freshContext(browser: Browser, device: Device) {
  const context = await browser.newContext({
    baseURL: `http://localhost:${PORT}`,
    serviceWorkers: 'block',
    viewport: device === 'phone' ? { width: 390, height: 844 } : { width: 1366, height: 860 },
  })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  return context
}

/** A new world, synced with a pretend cloud that serves `served` when asked for rows. */
async function cloudWorld(context: BrowserContext) {
  const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  await fakeCloud(context, state)
  const served: Record<string, unknown>[] = []
  await context.route(/\/rest\/v1\/records/, (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(served) }) : route.fallback(),
  )
  const sent: Sent[] = []
  /** The same, one list per request. */
  const requests: Sent[][] = []
  /** Where each pull asked to start from (the cloud's updated_at), in order. */
  const pulledFrom: string[] = []
  context.on('request', (r: Request) => {
    if (r.method() === 'POST' && r.url().includes('/rest/v1/records')) {
      const rows = [r.postDataJSON() as Sent | Sent[]].flat()
      sent.push(...rows)
      requests.push(rows)
    }
    const from = r.method() === 'GET' && r.url().includes('/rest/v1/records') ? new URL(r.url()).searchParams.get('updated_at') : null
    if (from) pulledFrom.push(from)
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
    (db) =>
      new Promise<Record<string, unknown>>((resolve) => {
        const req = indexedDB.open(db)
        req.onsuccess = () => {
          const get = req.result.transaction('worlds').objectStore('worlds').getAll()
          get.onsuccess = () => {
            req.result.close()
            resolve(get.result[0])
          }
        }
      }),
    DB,
  )
  const worldId = (state.worldId = worldRow.id as string)
  await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
  return { page, sent, served, worldId, w, pulledFrom, requests }
}

const blankSession = (worldId: string, id: string, title: string, recordings: unknown[]) => ({
  id,
  worldId,
  campaignId: 'campaign-1',
  number: 1,
  title,
  date: '',
  notes: '',
  recap: '',
  visibility: 'gm',
  entityIds: [],
  recordings,
})

/** Says a row was saved, as Dexie in another tab of the app says it. */
function heardFromAnotherTab(page: Page, table: string, id: string) {
  return page.evaluate(
    ({ db, table, id }) => {
      const bc = new BroadcastChannel('x-storagemutated-1')
      bc.postMessage({ [`idb://${db}/${table}/`]: { from: id, to: id, d: 1, l: null, r: null } })
      bc.close()
    },
    { db: DB, table, id },
  )
}

test('a session goes up without its transcript, and each changes alone (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, sent, worldId, w } = await cloudWorld(context)
    const told = transcript(line(0, 'The ford is watched'), line(4, 'By whom?', 'B'))
    const session = blankSession(worldId, 'ses-ford', 'The Ford', [{ assetId: 'rec-ford', startedAt: 1, bookmarks: [], transcript: told }])
    await putRows(page, 'sessions', [session])

    // The first sync: the session without its transcript, and the transcript as a row of its own.
    await page.goto(`${w}/settings?tab=world`)
    const id = 'ses-ford/rec-ford'
    await expect.poll(() => sent.some((r) => r.id === id), { timeout: 20_000 }).toBe(true)
    const up = sent.find((r) => r.table_name === 'sessions' && r.id === session.id)!
    expect(up.data!.recordings).toEqual([{ assetId: 'rec-ford', startedAt: 1, bookmarks: [] }])
    const row = sent.find((r) => r.id === id)!
    expect(row.table_name).toBe('transcripts')
    expect(row.data).toEqual({ ...told, id, worldId, sessionId: session.id, assetId: 'rec-ford' })
    // On the device it stays in its session.
    expect(((await getRecord(page, 'sessions', session.id))!.recordings as { transcript?: unknown }[])[0].transcript).toEqual(told)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)

    // A change to the session's notes sends the session alone.
    sent.length = 0
    await putRows(page, 'sessions', [{ ...session, notes: 'Bring rope' }])
    await heardFromAnotherTab(page, 'sessions', session.id)
    await expect.poll(() => sent.some((r) => r.id === session.id && r.data?.notes === 'Bring rope'), { timeout: 15_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    expect(sent.filter((r) => r.table_name === 'transcripts')).toEqual([])

    // Naming a speaker sends the transcript alone.
    sent.length = 0
    const named = { ...told, speakers: { A: 'Brayden (GM)', B: 'Sam' } }
    await putRows(page, 'sessions', [{ ...session, notes: 'Bring rope', recordings: [{ ...session.recordings[0], transcript: named }] }])
    await heardFromAnotherTab(page, 'sessions', session.id)
    await expect.poll(() => sent.some((r) => r.id === id && (r.data?.speakers as Record<string, string>)?.B === 'Sam'), { timeout: 15_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    expect(sent.filter((r) => r.table_name === 'sessions')).toEqual([])

    // Taking the recording off the session: the transcript goes up as deleted.
    sent.length = 0
    await putRows(page, 'sessions', [{ ...session, notes: 'Bring rope', recordings: [] }])
    await heardFromAnotherTab(page, 'sessions', session.id)
    await expect.poll(() => sent.find((r) => r.id === id)?.deleted, { timeout: 15_000 }).toBe(true)
    expect(sent.find((r) => r.id === session.id)?.data?.recordings).toEqual([])
  } finally {
    await context.close()
  }
})

test('a transcript from the cloud finds its recording, and an older session with one inside keeps it (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, sent, served, worldId, w } = await cloudWorld(context)
    const at = '2026-12-10T00:00:00.000000+00:00'
    const said = transcript(line(0, 'We cross at dawn'))
    const theirs = transcript(line(0, 'Not this world'))
    const recordingOf = (s: string) => (async () => ((await getRecord(page, 'sessions', s))?.recordings as { assetId: string; transcript?: unknown }[] | undefined) ?? [])
    // Here already: a session whose recording has no transcript yet.
    await putRows(page, 'sessions', [blankSession(worldId, 'ses-here', 'Here', [{ assetId: 'rec-here', startedAt: 1, bookmarks: [] }])])
    const rowOf = (sessionId: string, assetId: string, t: object) => ({
      table_name: 'transcripts',
      id: `${sessionId}/${assetId}`,
      data: { ...t, id: `${sessionId}/${assetId}`, worldId, sessionId, assetId },
      deleted: false,
      updated_at: at,
    })
    served.push(
      rowOf('ses-here', 'rec-here', said),
      // Comes before its session.
      rowOf('ses-later', 'rec-later', transcript(line(0, 'Wait for me'))),
      // Saved by an older version: the transcript inside the session.
      {
        table_name: 'sessions',
        id: 'ses-old',
        data: blankSession(worldId, 'ses-old', 'Old', [{ assetId: 'rec-old', startedAt: 1, bookmarks: [], transcript: transcript(line(0, 'From long ago')) }]),
        deleted: false,
        updated_at: at,
      },
      // Says it is another world's, though filed under this one: left alone.
      { ...rowOf('ses-here', 'rec-here', theirs), data: { ...rowOf('ses-here', 'rec-here', theirs).data, worldId: 'another-world' } },
    )
    await page.goto(`${w}/settings?tab=world`)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/, { timeout: 20_000 })
    await expect.poll(async () => (await recordingOf('ses-here')())[0]?.transcript).toEqual(said)
    // The older session kept its transcript here, and sends both up the new way.
    expect((await recordingOf('ses-old')())[0].transcript).toEqual(transcript(line(0, 'From long ago')))
    await expect.poll(() => sent.some((r) => r.id === 'ses-old/rec-old' && r.table_name === 'transcripts'), { timeout: 15_000 }).toBe(true)
    await expect.poll(() => sent.find((r) => r.id === 'ses-old')?.data?.recordings).toEqual([{ assetId: 'rec-old', startedAt: 1, bookmarks: [] }])
    // What came from the cloud isn't sent back.
    expect(sent.some((r) => r.id === 'ses-here/rec-here')).toBe(false)
    // Its session isn't here yet: nothing to put it on, and nothing goes up as deleted.
    expect(await getRecord(page, 'sessions', 'ses-later')).toBeUndefined()
    expect(sent.some((r) => r.id === 'ses-later/rec-later')).toBe(false)

    // The session comes: its transcript, which came first, goes on its recording.
    served.push({ table_name: 'sessions', id: 'ses-later', data: blankSession(worldId, 'ses-later', 'Later', [{ assetId: 'rec-later', startedAt: 1, bookmarks: [] }]), deleted: false, updated_at: at })
    sent.length = 0
    await page.locator('.sync-badge').click()
    await expect.poll(async () => (await recordingOf('ses-later')())[0]?.transcript, { timeout: 15_000 }).toEqual(transcript(line(0, 'Wait for me')))
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    expect(sent.some((r) => r.id.startsWith('ses-later'))).toBe(false)
  } finally {
    await context.close()
  }
})

/** Every row of one of the app's tables, read in the page. */
function allRows(page: Page, table: string) {
  return page.evaluate(
    ({ db, table }) =>
      new Promise<Record<string, unknown>[]>((resolve) => {
        const req = indexedDB.open(db)
        req.onsuccess = () => {
          const get = req.result.transaction(table).objectStore(table).getAll()
          get.onsuccess = () => {
            req.result.close()
            resolve(get.result)
          }
        }
      }),
    { db: DB, table },
  )
}

/** As sync's fingerprint (stableStringify in src/cloud/sync.ts): keys in order, nothing undefined. */
function stable(v: unknown): string {
  if (v === undefined) return 'null'
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(',')}}`
}

test('a device that last synced with an older version takes what changed elsewhere since, and sends up its own edits (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, sent, served, worldId, w } = await cloudWorld(context)
    const told = transcript(line(0, 'At the ford'))
    const renamed = { ...told, speakers: { A: 'Brayden (GM)', B: 'Sam' } }
    const other = transcript(line(0, 'The bridge is out'))
    const edited = { ...other, speakers: { A: 'Wren' } }
    const id = 'ses-up'
    const recA = { assetId: 'rec-a', startedAt: 1, bookmarks: [] }
    const recB = { assetId: 'rec-b', startedAt: 2, bookmarks: [] }
    await putRows(page, 'sessions', [blankSession(worldId, id, 'Up', [{ ...recA, transcript: told }, { ...recB, transcript: other }])])
    await page.goto(`${w}/settings?tab=world`)
    await expect.poll(() => sent.some((r) => r.id === `${id}/rec-b`), { timeout: 20_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    const up = sent.find((r) => r.table_name === 'sessions' && r.id === id)!.data!

    // As an older version left it: the session's note holds its transcripts, with none of their own,
    // and the world is still to be read from the start. Since then, this device changed one transcript.
    // (Written from a page of the site that isn't the app, so no sync runs meanwhile.)
    await page.goto('/privacy.html')
    const fat = { ...up, recordings: [{ ...recA, transcript: told }, { ...recB, transcript: other }] }
    await putBack(page, 'syncMeta', [
      [`transcripts:${id}/rec-a`, null],
      [`transcripts:${id}/rec-b`, null],
      [`sessions:${id}`, { id: `sessions:${id}`, key: `sessions:${id}`, worldId, hash: stable(fat), base: fat }],
    ])
    const world = await getRecord(page, 'worlds', worldId)
    await putRows(page, 'worlds', [{ ...world!, cloud: { ...(world!.cloud as object), transcriptRows: undefined } }])
    await putRows(page, 'sessions', [blankSession(worldId, id, 'Up', [{ ...recA, transcript: told }, { ...recB, transcript: edited }])])
    // Meanwhile, elsewhere (on an updated device): a speaker named, and a recording added.
    const at = '2026-12-10T00:00:00.000000+00:00'
    served.push(
      { table_name: 'sessions', id, data: { ...up, recordings: [recA, recB, { assetId: 'rec-c', startedAt: 3, bookmarks: [] }] }, deleted: false, updated_at: at },
      { table_name: 'transcripts', id: `${id}/rec-a`, data: { ...renamed, id: `${id}/rec-a`, worldId, sessionId: id, assetId: 'rec-a' }, deleted: false, updated_at: at },
    )
    sent.length = 0
    await page.goto(`${w}/settings?tab=world`)
    await expect.poll(() => sent.some((r) => r.id === `${id}/rec-b`), { timeout: 20_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    const here = (await getRecord(page, 'sessions', id))!.recordings as { assetId: string; transcript?: unknown }[]
    // Named elsewhere, not edited here: theirs. Edited here, not elsewhere: this device's, sent up as a row.
    expect(here.map((r) => r.assetId)).toEqual(['rec-a', 'rec-b', 'rec-c'])
    expect(here[0].transcript).toEqual(renamed)
    expect(here[1].transcript).toEqual(edited)
    expect(sent.find((r) => r.id === `${id}/rec-b`)!.data).toEqual({ ...edited, id: `${id}/rec-b`, worldId, sessionId: id, assetId: 'rec-b' })
    // The older copy of the named one never goes up over it, and the recording added elsewhere stays.
    expect(sent.filter((r) => r.id === `${id}/rec-a`)).toEqual([])
    for (const s of sent.filter((r) => r.id === id)) expect((s.data!.recordings as { assetId: string }[]).map((r) => r.assetId)).toEqual(['rec-a', 'rec-b', 'rec-c'])
    // Nothing clashed.
    expect((await allRows(page, 'bin')).filter((b) => b.kind === 'conflict')).toEqual([])
  } finally {
    await context.close()
  }
})

test('a transcript lost to a tab still on an older version is put back, one taken off on purpose goes up as deleted, and older versions never see their notes (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, sent, served, worldId, w } = await cloudWorld(context)
    const told = transcript(line(0, 'Hold the line'))
    const id = 'ses-keep'
    const rec = { assetId: 'rec-keep', startedAt: 1, bookmarks: [] }
    const tid = `${id}/rec-keep`
    await putRows(page, 'sessions', [blankSession(worldId, id, 'Keep', [{ ...rec, transcript: told }])])
    await page.goto(`${w}/settings?tab=world`)
    await expect.poll(() => sent.some((r) => r.id === tid), { timeout: 20_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    // Filed apart from the world's own notes, which an older version reads as "everything synced".
    const metas = await allRows(page, 'syncMeta')
    expect(metas.filter((m) => m.worldId === worldId && String(m.key).startsWith('transcripts:'))).toEqual([])
    expect(metas.find((m) => m.key === `transcripts:${tid}`)!.worldId).toBe(`transcripts:${worldId}`)

    // An older tab put a copy of the session without it over this one: put back, not deleted everywhere.
    sent.length = 0
    await putRows(page, 'sessions', [blankSession(worldId, id, 'Keep', [rec])])
    await heardFromAnotherTab(page, 'sessions', id)
    await expect.poll(async () => ((await getRecord(page, 'sessions', id))!.recordings as { transcript?: unknown }[])[0].transcript, { timeout: 15_000 }).toEqual(told)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    expect(sent.filter((r) => r.id === tid)).toEqual([])

    // Taken off on purpose (Start over, Redo: they mark it, see src/ai/transcript.ts): it goes up as deleted.
    await page.evaluate((tid) => localStorage.setItem('atlas.transcriptsGone', JSON.stringify([tid])), tid)
    await putRows(page, 'sessions', [blankSession(worldId, id, 'Keep', [rec])])
    await heardFromAnotherTab(page, 'sessions', id)
    await expect.poll(() => sent.find((r) => r.id === tid)?.deleted, { timeout: 15_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    expect(((await getRecord(page, 'sessions', id))!.recordings as { transcript?: unknown }[])[0].transcript).toBeUndefined()
    expect((await getRecord(page, 'syncMeta', `transcripts:${tid}`))!.worldId).toBe(`transcripts:${worldId}`)

    // Made again on another device: it comes here.
    const again = transcript(line(0, 'Hold the line, again'))
    served.push({ table_name: 'transcripts', id: tid, data: { ...again, id: tid, worldId, sessionId: id, assetId: 'rec-keep' }, deleted: false, updated_at: '2026-12-10T00:00:00.000000+00:00' })
    await page.locator('.sync-badge').click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', id))!.recordings as { transcript?: unknown }[])[0].transcript, { timeout: 15_000 }).toEqual(again)
  } finally {
    await context.close()
  }
})

test('a session deleted elsewhere and brought back keeps its transcript (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, sent, served, worldId, w } = await cloudWorld(context)
    const told = transcript(line(0, 'Into the barrow'))
    const id = 'ses-back'
    const tid = `${id}/rec-back`
    await putRows(page, 'sessions', [blankSession(worldId, id, 'Back', [{ assetId: 'rec-back', startedAt: 1, bookmarks: [], transcript: told }])])
    await page.goto(`${w}/settings?tab=world`)
    await expect.poll(() => sent.some((r) => r.id === tid), { timeout: 20_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    const session = sent.find((r) => r.id === id)!.data!
    const row = sent.find((r) => r.id === tid)!.data!

    // Deleted on another device: gone here, and nothing goes up as deleted from here.
    served.push(
      { table_name: 'sessions', id, data: null, deleted: true, updated_at: '2026-12-10T00:00:00.000000+00:00' },
      { table_name: 'transcripts', id: tid, data: null, deleted: true, updated_at: '2026-12-10T00:00:00.000000+00:00' },
    )
    sent.length = 0
    await page.locator('.sync-badge').click()
    await expect.poll(() => getRecord(page, 'sessions', id), { timeout: 15_000 }).toBeUndefined()
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    expect(sent.filter((r) => r.deleted)).toEqual([])

    // Brought back there (Undo): back here with its transcript, and nothing deleted.
    served.length = 0
    served.push(
      { table_name: 'sessions', id, data: session, deleted: false, updated_at: '2026-12-10T00:01:00.000000+00:00' },
      { table_name: 'transcripts', id: tid, data: row, deleted: false, updated_at: '2026-12-10T00:01:00.000000+00:00' },
    )
    await page.locator('.sync-badge').click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', id))?.recordings as { transcript?: unknown }[] | undefined)?.[0]?.transcript, { timeout: 15_000 }).toEqual(told)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    expect(sent.filter((r) => r.deleted)).toEqual([])

    // Deleted again, and brought back on a device still on an older version: its transcript inside the session.
    served.length = 0
    served.push(
      { table_name: 'sessions', id, data: null, deleted: true, updated_at: '2026-12-10T00:02:00.000000+00:00' },
      { table_name: 'transcripts', id: tid, data: null, deleted: true, updated_at: '2026-12-10T00:02:00.000000+00:00' },
    )
    await page.locator('.sync-badge').click()
    await expect.poll(() => getRecord(page, 'sessions', id), { timeout: 15_000 }).toBeUndefined()
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    served.length = 0
    served.push({
      table_name: 'sessions',
      id,
      data: { ...session, recordings: [{ assetId: 'rec-back', startedAt: 1, bookmarks: [], transcript: told }] },
      deleted: false,
      updated_at: '2026-12-10T00:03:00.000000+00:00',
    })
    sent.length = 0
    await page.locator('.sync-badge').click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', id))?.recordings as { transcript?: unknown }[] | undefined)?.[0]?.transcript, { timeout: 15_000 }).toEqual(told)
    // Back as a row of its own, and nothing kept as a clash.
    await expect.poll(() => sent.find((r) => r.id === tid)?.data, { timeout: 15_000 }).toEqual(row)
    expect((await allRows(page, 'bin')).filter((b) => b.kind === 'conflict')).toEqual([])
  } finally {
    await context.close()
  }
})

test('a cloud not yet updated for transcripts: nothing of the world goes up without them, and the sync says why (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, sent, worldId, w } = await cloudWorld(context)
    // As the cloud answered before 20261214100000_transcripts.sql.
    await context.route(/\/rest\/v1\/records/, (route) =>
      route.request().method() === 'POST' && (route.request().postDataJSON() as Sent[]).some((r) => r.table_name === 'transcripts')
        ? route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({ code: '23514', details: null, hint: null, message: 'new row for relation "records" violates check constraint "records_table_name_check"' }),
          })
        : route.fallback(),
    )
    const id = 'ses-wait'
    await putRows(page, 'sessions', [blankSession(worldId, id, 'Wait', [{ assetId: 'rec-wait', startedAt: 1, bookmarks: [], transcript: transcript(line(0, 'Not yet')) }])])
    await page.goto(`${w}/settings?tab=world`)
    await expect(page.locator('.sync-badge')).toHaveText(/Sync problem/, { timeout: 20_000 })
    await expect(page.locator('.sync-badge')).toHaveAttribute('title', /isn’t ready for transcripts yet/)
    // Asked for, refused: and the session never went up without it.
    expect(sent.some((r) => r.table_name === 'transcripts')).toBe(true)
    expect(sent.filter((r) => r.table_name === 'sessions')).toEqual([])
  } finally {
    await context.close()
  }
})

test('deleting a session sends its transcripts as deleted after it; one changed here keeps them when it was deleted elsewhere (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, sent, served, worldId, w, requests } = await cloudWorld(context)
    const told = transcript(line(0, 'Down the well'))
    const gone = blankSession(worldId, 'ses-gone', 'Gone', [{ assetId: 'rec-gone', startedAt: 1, bookmarks: [], transcript: told }])
    const kept = blankSession(worldId, 'ses-kept', 'Kept', [{ assetId: 'rec-kept', startedAt: 1, bookmarks: [], transcript: told }])
    await putRows(page, 'sessions', [gone, kept])
    await page.goto(`${w}/settings?tab=world`)
    await expect.poll(() => sent.some((r) => r.id === 'ses-kept/rec-kept'), { timeout: 20_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)

    // Deleted here: the session goes as deleted first, so another device bins it with its transcript.
    sent.length = 0
    await putBack(page, 'sessions', [['ses-gone', null]])
    await heardFromAnotherTab(page, 'sessions', 'ses-gone')
    await expect.poll(() => sent.some((r) => r.id === 'ses-gone/rec-gone' && r.deleted), { timeout: 15_000 }).toBe(true)
    // In one request, the session first: they share the cloud's time, and every device reads sessions first.
    const together = requests.find((rows) => rows.some((r) => r.id === 'ses-gone/rec-gone' && r.deleted))!
    expect(together.findIndex((r) => r.id === 'ses-gone' && r.deleted)).toBeGreaterThanOrEqual(0)
    expect(together.findIndex((r) => r.id === 'ses-gone' && r.deleted)).toBeLessThan(together.findIndex((r) => r.id === 'ses-gone/rec-gone'))
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)

    // Changed here while it was deleted on another device: this device's edit wins, transcript and all.
    sent.length = 0
    await putRows(page, 'sessions', [{ ...kept, notes: 'Still playing this one' }])
    served.push(
      { table_name: 'sessions', id: 'ses-kept', data: null, deleted: true, updated_at: '2026-12-10T00:00:00.000000+00:00' },
      { table_name: 'transcripts', id: 'ses-kept/rec-kept', data: null, deleted: true, updated_at: '2026-12-10T00:00:01.000000+00:00' },
    )
    await page.locator('.sync-badge').click()
    await expect.poll(() => sent.some((r) => r.id === 'ses-kept' && r.data?.notes === 'Still playing this one'), { timeout: 15_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    expect(((await getRecord(page, 'sessions', 'ses-kept'))!.recordings as { transcript?: unknown }[])[0].transcript).toEqual(told)
    expect(sent.find((r) => r.id === 'ses-kept/rec-kept')).toMatchObject({ deleted: false, data: { ...told, id: 'ses-kept/rec-kept' } })
  } finally {
    await context.close()
  }
})

test('an older copy inside a session from a device on an older version never goes over a newer transcript: kept once in Recently deleted, and “Use this version” puts back only it (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, sent, served, worldId, w } = await cloudWorld(context)
    const before = transcript(line(0, 'Who goes there'))
    const named = { ...before, speakers: { A: 'Brayden (GM)', B: 'Sam' } }
    const other = transcript(line(0, 'A second recording'))
    const id = 'ses-stale'
    const recA = { assetId: 'rec-a', startedAt: 1, bookmarks: [] }
    const recB = { assetId: 'rec-b', startedAt: 2, bookmarks: [] }
    await putRows(page, 'sessions', [blankSession(worldId, id, 'Stale', [{ ...recA, transcript: named }, { ...recB, transcript: other }])])
    await page.goto(`${w}/settings?tab=world`)
    await expect.poll(() => sent.some((r) => r.id === `${id}/rec-a`), { timeout: 20_000 }).toBe(true)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    const up = sent.find((r) => r.id === id)!.data!

    // A device still on an older version, which never had the speaker named, changes the session's notes.
    served.push({
      table_name: 'sessions',
      id,
      data: { ...up, notes: 'From the old phone', recordings: [{ ...recA, transcript: before }, { ...recB, transcript: other }] },
      deleted: false,
      updated_at: '2026-12-10T00:00:00.000000+00:00',
    })
    sent.length = 0
    for (let i = 0; i < 2; i++) {
      await page.locator('.sync-badge').click()
      await expect.poll(async () => (await getRecord(page, 'sessions', id))!.notes, { timeout: 15_000 }).toBe('From the old phone')
      await expect(page.locator('.sync-badge')).toHaveText(/Synced/)
    }
    const recordings = (await getRecord(page, 'sessions', id))!.recordings as { transcript?: unknown }[]
    expect(recordings.map((r) => r.transcript)).toEqual([named, other])
    expect(sent.filter((r) => r.table_name === 'transcripts')).toEqual([])
    // The session goes up again without the transcripts inside it.
    await expect.poll(() => sent.find((r) => r.id === id)?.data?.recordings, { timeout: 15_000 }).toEqual([recA, recB])
    const kept = (await allRows(page, 'bin')).filter((b) => b.kind === 'conflict')
    expect(kept.map((b) => b.label)).toEqual(['#1 Stale (transcript)'])
    // The whole list is in it (a tab on an older version puts back the whole list), with theirs on its recording.
    const copy = (kept[0].rows as { rows: { recordings: { assetId: string; transcript?: unknown }[] }[] }[])[0].rows[0]
    expect(copy.recordings.map((r) => [r.assetId, r.transcript])).toEqual([
      ['rec-a', before],
      ['rec-b', other],
    ])

    // Using that version puts back that transcript alone, and it goes up.
    sent.length = 0
    await page.goto(`${w}/settings?tab=data&at=deleted`)
    await page.getByRole('listitem').filter({ hasText: 'Stale (transcript)' }).getByRole('button', { name: 'Use this version' }).click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', id))!.recordings as { transcript?: unknown }[]).map((r) => r.transcript)).toEqual([before, other])
    await expect.poll(() => sent.find((r) => r.id === `${id}/rec-a`)?.data, { timeout: 15_000 }).toEqual({ ...before, id: `${id}/rec-a`, worldId, sessionId: id, assetId: 'rec-a' })
  } finally {
    await context.close()
  }
})

test('the world is read from the start once since transcripts became rows, and a tab on an older version writing its own pull mark doesn’t start that again (a pretend cloud)', async ({ browser, device }) => {
  test.skip(device === 'phone', 'the same sync on a phone')
  test.setTimeout(120_000)
  const context = await freshContext(browser, device)
  try {
    const { page, worldId, w, pulledFrom } = await cloudWorld(context)
    await page.goto(`${w}/settings?tab=world`)
    await expect(page.locator('.sync-badge')).toHaveText(/Synced/, { timeout: 20_000 })
    const cloud = (await getRecord(page, 'worlds', worldId))!.cloud as Record<string, unknown>
    expect(cloud).toMatchObject({ pullVersion: 2, transcriptRows: true })
    // As an older version writes it after a pull: its own version, and the rest of `cloud` as it was.
    await putRows(page, 'worlds', [{ ...(await getRecord(page, 'worlds', worldId))!, cloud: { ...cloud, lastPulledAt: '2026-12-10T05:00:00.000Z', pullVersion: 2 } }])
    pulledFrom.length = 0
    await page.locator('.sync-badge').click()
    await expect.poll(() => pulledFrom.length, { timeout: 15_000 }).toBeGreaterThan(0)
    expect(pulledFrom[0]).not.toContain('1970')
  } finally {
    await context.close()
  }
})
