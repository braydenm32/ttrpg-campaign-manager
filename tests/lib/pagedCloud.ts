import type { Browser, Page } from '@playwright/test'
import { fakeCloud, type CloudState } from './cloud'
import { onRealSql, realCloud } from './realRecords'
import { NOT_THERE, sendRecords, serverTime, toMicros, type SentTogether } from './sendRecords'
import { PORT } from './server'

/**
 * A pretend cloud that several devices share and that answers as the real one does: 500 rows at a time, in
 * order, each answer carrying on from the last row of the one before, and only the rows asked for by id
 * (tests/sync-devices.spec.ts). Files are small made-up pictures.
 */

type Data = Record<string, unknown>
export interface CloudRow {
  table_name: string
  id: string
  data: Data | null
  deleted: boolean
  updated_at: string
}
export type Sent = Omit<CloudRow, 'updated_at' | 'deleted'> & { deleted?: boolean }

/** (With SEND_RECORDS_SQL set, a real database: tests/lib/realRecords.ts.) */
export const pagedCloud = (): PagedCloud => (onRealSql ? realCloud() : madeUp())
function madeUp() {
  const rows = new Map<string, CloudRow>()
  let clock = Date.now()
  const order = (a: CloudRow, b: CloudRow) => a.updated_at.localeCompare(b.updated_at) || a.table_name.localeCompare(b.table_name) || a.id.localeCompare(b.id)
  return {
    rows,
    /** Whether this cloud has send_records (tests/lib/sendRecords.ts): the live one hasn't yet. */
    together: false,
    /** What it refuses a batch for, if anything: the table's own rules, the same either way a row is sent. */
    refuse: undefined as undefined | ((sent: Sent[]) => { status: number; body: object } | undefined),
    data: (table: string, id: string) => rows.get(`${table}:${id}`)?.data as Data | null | undefined,
    /** Keeps what was sent, all at one moment (`at`: another time than now). */
    take(sent: Sent[], at?: number) {
      clock = at ?? Math.max(clock + 5, Date.now())
      const updated_at = serverTime(clock)
      for (const r of sent) rows.set(`${r.table_name}:${r.id}`, { table_name: r.table_name, id: r.id, data: r.data ?? null, deleted: !!r.deleted, updated_at })
    },
    /** send_records. */
    send(sent: SentTogether[]) {
      return sendRecords(rows, this.take, sent)
    },
    answer(q: URLSearchParams) {
      const since = q.get('updated_at')?.replace(/^gte\./, '')
      const at = since ? toMicros(since) : ''
      const ids = q.get('id')?.startsWith('in.') ? new Set(q.get('id')!.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, ''))) : undefined
      const table = q.get('table_name')?.replace(/^eq\./, '')
      const or = q.get('or')
      const after = or && ({ updated_at: /updated_at\.gt\."([^"]*)"/.exec(or)![1], table_name: /table_name\.eq\."([^"]*)"/.exec(or)![1], id: /id\.gt\."([^"]*)"/.exec(or)![1] } as CloudRow)
      return [...rows.values()]
        .filter((r) => r.updated_at >= at && (!ids || ids.has(r.id)) && (!table || r.table_name === table) && (!after || order(r, after) > 0))
        .sort(order)
        .slice(0, Number(q.get('limit') ?? 1000))
    },
  }
}
export type PagedCloud = ReturnType<typeof madeUp>

export const stateFor = (worldId: string, more: Partial<CloudState> = {}): CloudState => ({ worldId, world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [], ...more })

/** One more browser on that cloud. `line` says how its connection behaves, and what it asked for. */
export async function device(browser: Browser, cloud: PagedCloud, state: CloudState) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (r) => r.abort())
  await fakeCloud(context, state)
  const line = {
    up: true,
    /** Sends don't arrive (though what is asked for does). */
    mute: false,
    /** The next send arrives, its answer doesn't, and the line is down after it. */
    lose: false,
    /** The next send_records arrives twice, as when a browser sends a request again: this happens between the two, and only the second is answered. */
    between: undefined as undefined | (() => void),
    /** Every row sent, in order. */
    sent: [] as Sent[],
    /** What this device asked of the cloud while sending, in order: `is it there` (send_records with nothing in it), `look` (the last look), and each send with its number of rows: `in one step 3`, `the ordinary way 3`. */
    log: [] as string[],
    /** Called as a send arrives, just before the cloud looks at it. */
    beforeSend: undefined as undefined | (() => Promise<void> | void),
    /** Called before each question for rows is answered; 'cut' and it never is. */
    beforeGet: undefined as undefined | ((q: URLSearchParams) => Promise<'cut' | void> | 'cut' | void),
    /** Called as a file is asked for. */
    beforeFile: undefined as undefined | (() => Promise<void>),
    files: 0,
  }
  await context.route(/\/rest\/v1\/records/, async (route) => {
    const req = route.request()
    if (!line.up || (line.mute && req.method() === 'POST')) return route.abort()
    if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'content-range': `*/${cloud.rows.size}` }, body: '' })
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as Sent | Sent[]
      const sent = Array.isArray(body) ? body : [body]
      line.log.push(`the ordinary way ${sent.length}`)
      await line.beforeSend?.()
      const no = cloud.refuse?.(sent)
      if (no) return route.fulfill({ status: no.status, contentType: 'application/json', body: JSON.stringify(no.body) })
      cloud.take(sent)
      line.sent.push(...sent)
      if (line.lose) {
        line.lose = line.up = false
        return route.abort()
      }
      return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' })
    }
    const q = new URL(req.url()).searchParams
    if (q.has('updated_at') && q.get('id')?.startsWith('in.')) line.log.push('look')
    if ((await line.beforeGet?.(q)) === 'cut') return route.abort()
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cloud.answer(q)) }).catch(() => {})
  })
  await context.route(/\/rest\/v1\/rpc\/send_records/, async (route) => {
    if (!line.up || line.mute) return route.abort()
    const { sent } = route.request().postDataJSON() as { sent: SentTogether[] }
    line.log.push(sent.length ? `in one step ${sent.length}` : 'is it there')
    if (!cloud.together) return route.fulfill(NOT_THERE)
    if (!sent.length) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(cloud.send([])) })
    await line.beforeSend?.()
    const no = cloud.refuse?.(sent)
    if (no) return route.fulfill({ status: no.status, contentType: 'application/json', body: JSON.stringify(no.body) })
    const between = line.between
    if (between) {
      line.between = undefined
      cloud.send(sent)
      between()
    }
    const answer = cloud.send(sent)
    line.sent.push(...sent)
    if (line.lose) {
      line.lose = line.up = false
      return route.abort()
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) })
  })
  await context.route(/\/storage\/v1\/object\/(?!list)/, async (route) => {
    if (!line.up) return route.abort()
    if (route.request().method() !== 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"Key":"x"}' })
    line.files++
    await line.beforeFile?.()
    // (the app may have been closed while it waited)
    return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(6000, 7) }).catch(() => {})
  })
  const page = await context.newPage()
  await page.goto('/')
  return { context, page, line }
}

/** Asks for a sync now, as the app does when it comes back to the front: every row is read. */
export const comeBack = (page: Page) => page.evaluate(() => (window.dispatchEvent(new Event('online')), void document.dispatchEvent(new Event('visibilitychange'))))

/** A row as this device has it. */
export const here = <T = Data>(page: Page, table: string, id: string) =>
  page.evaluate(
    ([table, id]) =>
      new Promise<unknown>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction(table).objectStore(table).get(id)
          get.onsuccess = () => (req.result.close(), resolve(get.result))
        }
      }),
    [table, id],
  ) as Promise<T | undefined>

/** Every row of a table on this device. */
export const allHere = <T = Data>(page: Page, table: string) =>
  page.evaluate(
    (table) =>
      new Promise<unknown>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction(table).objectStore(table).getAll()
          get.onsuccess = () => (req.result.close(), resolve(get.result))
        }
      }),
    table,
  ) as Promise<T[]>

/** Changes parts of a row on this device, as an edit here would. */
export async function edit(page: Page, table: string, id: string, patch: Data) {
  const row = await here(page, table, id)
  await page.evaluate(
    ([table, row]) =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const tx = req.result.transaction(table as string, 'readwrite')
          tx.objectStore(table as string).put(row)
          tx.oncomplete = () => (req.result.close(), resolve())
        }
      }),
    [table, { ...row, updatedAt: Date.now(), ...patch }] as const,
  )
}

/** Puts rows of several tables on this device in one write. */
export const putAll = (page: Page, rows: [table: string, row: Data][]) =>
  page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction([...new Set(rows.map(([t]) => t))], 'readwrite')
          for (const [t, row] of rows) tx.objectStore(t).put(row)
          tx.oncomplete = () => (req.result.close(), resolve())
          tx.onerror = () => reject(tx.error)
        }
      }),
    rows,
  )
