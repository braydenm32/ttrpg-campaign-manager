import { expect, type Locator, type Page } from '@playwright/test'

/**
 * Checking that a picture is really drawn, and saying why when it isn't (tests/smoke.spec.ts). The
 * browsers it matters for (Safari's engine, Firefox) only run on GitHub, so one failure has to be enough
 * to tell the causes apart: the picture never put on the page, the file unreadable on the device, its
 * address refused, or a kind of picture the browser can't draw.
 */

/** Keeps what the tab says from now on: console errors and warnings, and requests that failed. Call it before the page is opened. */
export function hear(page: Page) {
  const heard: string[] = []
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && heard.push(`console ${m.type()}: ${m.text().slice(0, 300)}`))
  page.on('pageerror', (e) => heard.push(`page error: ${e.message}`))
  page.on('requestfailed', (r) => heard.push(`request failed: ${r.resourceType()} ${r.url().slice(0, 120)}: ${r.failure()?.errorText}`))
  return heard
}

/** Expects the picture to be loaded, with a size of its own. `assetId`: the file it shows, looked at on the device if it isn't. */
export async function expectPicture(page: Page, picture: Locator, heard: string[], assetId?: string) {
  await expect(picture).toBeAttached()
  try {
    await expect.poll(() => picture.evaluate((el) => (el instanceof HTMLImageElement ? el.complete && el.naturalWidth > 0 : true))).toBe(true)
  } catch (e) {
    const why = await reportOn(page, picture, assetId).catch((err: Error) => [`(couldn’t look closer: ${err.message})`])
    throw new Error([(e as Error).message, '', 'The picture isn’t drawn. What the page says about it:', ...why, ...(heard.length ? heard : ['nothing in the console, no failed request'])].join('\n  '), { cause: e })
  }
}

/** What can be known about a picture that isn't drawn, a line each. */
async function reportOn(page: Page, picture: Locator, assetId?: string) {
  const src = await picture.evaluate((el) => (el as HTMLImageElement).src, undefined, { timeout: 5000 })
  const state = await picture.evaluate((el) => `complete ${(el as HTMLImageElement).complete}, natural width ${(el as HTMLImageElement).naturalWidth}`, undefined, { timeout: 5000 })
  return page.evaluate(
    async ({ src, state, assetId }) => {
      const within = <T>(p: Promise<T>) => Promise.race([p, new Promise<string>((ok) => setTimeout(() => ok('no answer in 5 s'), 5000))]).catch((e: Error) => `failed: ${e.name} ${e.message}`)
      const draws = (address: string) =>
        within(
          new Promise<string>((ok) => {
            const img = new Image()
            img.onload = () => ok(`draws, ${img.naturalWidth} by ${img.naturalHeight}`)
            img.onerror = () => ok('error event')
            img.src = address
          }),
        )
      const out = [`its address: ${src ? src.slice(0, 80) : '(none)'}`, `the picture: ${state}`]
      if (src) out.push(`the same address in a new picture: ${await draws(src)}`)
      if (!assetId) return out
      const row = await within(
        new Promise<{ blob?: unknown; size?: number; mime?: string } | undefined>((ok, no) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onerror = () => no(req.error)
          req.onsuccess = () => {
            const get = req.result.transaction('assets', 'readonly').objectStore('assets').get(assetId)
            get.onsuccess = () => {
              req.result.close()
              ok(get.result)
            }
            get.onerror = () => no(get.error)
          }
        }),
      )
      if (!row || typeof row === 'string') return [...out, `the file on the device: ${row ?? 'not there'}`]
      const blob = row.blob
      if (!(blob instanceof Blob)) return [...out, `the file on the device: not a Blob but ${Object.prototype.toString.call(blob)}`]
      out.push(`the file on the device: ${blob.size} bytes of ${blob.type || 'no type'} (kept as ${row.size} bytes of ${row.mime})`)
      const bytes = await within(blob.arrayBuffer())
      out.push(`its bytes: ${typeof bytes === 'string' ? bytes : `${bytes.byteLength} read, starting ${[...new Uint8Array(bytes.slice(0, 12))].map((b) => b.toString(16).padStart(2, '0')).join(' ')}`}`)
      out.push(`the file given a new address: ${await draws(URL.createObjectURL(blob))}`)
      if (typeof bytes !== 'string') {
        const copy = new Blob([bytes], { type: blob.type })
        out.push(`a copy made from its bytes: ${await draws(URL.createObjectURL(copy))}`)
        const words = await within(
          new Promise<string>((ok, no) => {
            const reader = new FileReader()
            reader.onload = () => ok(String(reader.result))
            reader.onerror = () => no(reader.error)
            reader.readAsDataURL(copy)
          }),
        )
        out.push(`the bytes as a data: address: ${words.startsWith('data:') ? await draws(words) : words}`)
      }
      return out
    },
    { src, state, assetId },
  )
}

/**
 * What this browser does with a picture read from its database and put back, in a line for the run's output: as it
 * was read, and made afresh from its bytes (what the app does, src/keptFiles.ts). It checks nothing and touches
 * nothing of the app's. Safari's engine only runs on GitHub, so this is how a run there tells whether its fault
 * (WebKit bug 235687, or a like one) is still in it.
 */
export function keepingAgain(page: Page) {
  return page.evaluate(async () => {
    const NAME = 'smoke-keeping-again'
    const answer = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))))
    const opening = indexedDB.open(NAME, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('files')
    const box = await answer(opening)
    const read = async (key: string) => (await answer(box.transaction('files').objectStore('files').get(key))) as { blob: Blob }
    const put = async (key: string, blob: Blob) => {
      const tx = box.transaction('files', 'readwrite')
      const over = new Promise<void>((ok, no) => ((tx.oncomplete = () => ok()), (tx.onabort = () => no(tx.error))))
      over.catch(() => {})
      await answer(tx.objectStore('files').put({ blob }, key))
      await over
    }
    const run = async (key: string, afresh: boolean) => {
      const said: string[] = []
      await put(key, new Blob([crypto.getRandomValues(new Uint8Array(60_000))], { type: 'image/webp' }))
      for (let i = 1; i <= 3; i++) {
        try {
          const { blob } = await read(key)
          await put(key, afresh ? new Blob([await blob.arrayBuffer()], { type: blob.type }) : blob)
          said.push(`save ${i} went through`)
        } catch (e) {
          said.push(`save ${i} failed (${(e as Error).name}: ${(e as Error).message})`)
        }
        try {
          said.push(`${(await (await read(key)).blob.arrayBuffer()).byteLength} bytes read after it`)
        } catch (e) {
          said.push(`unreadable after it (${(e as Error).name}: ${(e as Error).message})`)
        }
      }
      return said.join(', ')
    }
    try {
      return [`put back as it was read: ${await run('as', false)}`, `made afresh from its bytes: ${await run('fresh', true)}`]
    } finally {
      box.close()
      indexedDB.deleteDatabase(NAME)
    }
  })
}
