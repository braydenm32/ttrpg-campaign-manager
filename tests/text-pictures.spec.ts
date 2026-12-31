import type { Page } from '@playwright/test'
import { stripSecrets } from '../src/Markdown'
import { expect, open, setView, test } from './fixtures'
import { CLOUD_ID, MEMBER_WORLD, memberPayload, memberServer } from './lib/member'
import { png } from './lib/png'
import { putBack, type Row } from './lib/records'

/**
 * Pictures inside a page's text (src/textPictures.ts), for the GM, a joined player and a reader of the
 * public link, on a laptop, with a pretend server that sends what player_view sends: the words by the
 * GM's own ids, the passages taken out, and only the files those words show.
 *
 * On the same device as the GM's world (the worst case) three pictures wait under the GM's ids: the one
 * in the open, one in a GM-only passage and one the text names but the server keeps back (a map's clean
 * picture under fog). Each hidden one has a secret word in its name. The open one is drawn from the
 * copy's own file, the others never are, and the secret word is nowhere on the screen or in the copy.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const OPEN = 'a1000000-0000-4000-8000-000000000001'
const HUSHED = 'a1000000-0000-4000-8000-000000000002'
const KEPT = 'a1000000-0000-4000-8000-000000000003'
const S = 'zorblatmark'
const BODY = `The hall is painted.\n\n![The painted hall](asset:${OPEN})\n\n![A plan](asset:${KEPT})\n\n:::gm\n![${S} in chains.png](asset:${HUSHED})\n:::\n\nThe end.`
const GREEN = png(24, 24, [0, 200, 0])
const RED = png(24, 24, [200, 0, 0])

/** The three files of the GM's own world, under their own ids. */
const putFiles = async (page: Page, worldId: string) => {
  await page.goto('/')
  await page.evaluate(
    async ({ worldId, files }) => {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = () => ok(r.result)
        r.onerror = () => no(r.error)
      })
      await new Promise<void>((ok, no) => {
        const t = db.transaction('assets', 'readwrite')
        for (const f of files) t.objectStore('assets').put({ id: f.id, worldId, name: f.name, mime: 'image/png', size: f.bytes.length, tags: ['in text'], visibility: 'gm', createdAt: 1, blob: new Blob([new Uint8Array(f.bytes)], { type: 'image/png' }) })
        t.oncomplete = () => ok()
        t.onerror = () => no(t.error)
      })
      db.close()
    },
    { worldId, files: [{ id: OPEN, name: 'hall.png', bytes: [...RED] }, { id: HUSHED, name: `${S} in chains.png`, bytes: [...RED] }, { id: KEPT, name: `${S} plan.png`, bytes: [...RED] }] },
  )
}

/** Everything this device keeps of a world, files aside from their bytes, as text. */
const kept = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      new Promise<string>((done) => {
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = async () => {
          const out: unknown[] = []
          for (const table of [...r.result.objectStoreNames])
            out.push(
              await new Promise((ok) => {
                const all = r.result.transaction(table).objectStore(table).getAll()
                all.onsuccess = () => ok(all.result.filter((x: { id?: string; worldId?: string }) => x.id === id || x.worldId === id).map((x: object) => ({ ...x, blob: undefined })))
              }),
            )
          r.result.close()
          done(JSON.stringify(out))
        }
      }),
    id,
  )

async function forget(page: Page, id: string) {
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.goto('/')
  for (const table of ['entities', 'campaigns', 'assets']) {
    const ids = [...new Set([...(await kept(page, id)).matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]))].filter((x) => x.includes('@'))
    await putBack(page, table, ids.map((x) => [x, null]))
  }
  await putBack(page, 'worlds', [[id, null]])
  await page.evaluate(() => Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).forEach((k) => localStorage.removeItem(k)))
}

/** What each picture of the text is on the screen: its words, and the colour of its middle (none when it isn't drawn). */
const drawn = (page: Page) =>
  page.locator('.entity-prose img').evaluateAll((all) =>
    (all as HTMLImageElement[]).map((img) => {
      if (!img.naturalWidth) return `${img.alt}: none`
      const c = document.createElement('canvas')
      c.width = c.height = 1
      const g = c.getContext('2d')!
      g.drawImage(img, img.naturalWidth / 2, img.naturalHeight / 2, 1, 1, 0, 0, 1, 1)
      const [r, gr] = g.getImageData(0, 0, 1, 1).data
      return `${img.alt}: ${gr > r ? 'green' : 'red'}`
    }),
  )

const page1 = { id: 'p1', type: 'location', name: 'The Painted Hall', summary: '', body: stripSecrets(BODY) }
const listed = { id: OPEN, worldId: CLOUD_ID, name: 'hall.png', mime: 'image/png', size: GREEN.length, tags: ['in text'], visibility: 'gm', createdAt: 1 }

for (const kind of ['player', 'reader'] as const)
  test(`a ${kind} sees the picture in a page’s text, never one the server kept back`, async ({ page, world }) => {
    await putFiles(page, world.id)
    const server = await memberServer(page)
    const payload = () => ({ body: { ...memberPayload([page1]), assets: [listed] } })
    server.answers.member_world = payload
    server.answers.shared_world = payload
    // (the file comes a while after the page is open: the picture must not wait for a second visit)
    let send = () => {}
    const sent = new Promise<void>((ok) => (send = ok))
    const wanted: string[] = []
    await page.route('**/functions/v1/shared-asset**', async (route) => {
      const body = route.request().postDataJSON() as { ids?: string[]; id?: string }
      wanted.push(...(body.ids ?? [body.id!]))
      if (body.ids) return route.fulfill({ status: 404, json: {} })
      await sent
      return route.fulfill({ body: GREEN, contentType: 'image/png' })
    })
    const token = 'abcdefabcdefabcdefabcdef'
    const id = kind === 'player' ? MEMBER_WORLD : `shared-${token}`
    try {
      await page.goto(kind === 'player' ? `/w/${CLOUD_ID}` : `/shared/${token}`)
      await page.waitForURL(/\/w\/[^/]+/)
      await page.locator('.app-shell').waitFor({ timeout: 30_000 })
      const w = new URL(page.url()).pathname
      // (moved to without a reload, which would call the file off)
      await page.evaluate((to) => (history.pushState({}, '', to), dispatchEvent(new PopStateEvent('popstate'))), `${w}/p/the-painted-hall`)
      await expect(page.locator('.entity-prose')).toContainText('The hall is painted.')
      await expect.poll(() => drawn(page)).toEqual(['The painted hall (picture not on this device yet): none', 'A plan (picture not on this device yet): none'])
      send()
      // Its own copy of the file (green), though the GM's (red) is on this device too.
      await expect.poll(() => drawn(page)).toEqual(['The painted hall: green', 'A plan (picture not on this device yet): none'])
      expect(await page.content()).not.toContain(S)
      expect(await kept(page, id)).not.toContain(S)
      expect(wanted.filter((x) => x !== OPEN)).toEqual([])
    } finally {
      await forget(page, id)
      await putBack(page, 'assets', [OPEN, HUSHED, KEPT].map((x) => [x, null]))
    }
  })

test('the GM sees them all, and as a player only those outside the passage', async ({ page, world }) => {
  const id = 'a1000000-0000-4000-8000-0000000000aa'
  await putFiles(page, world.id)
  await putBack(page, 'entities', [[id, { ...page1, id, worldId: world.id, body: BODY, gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1 } as Row]])
  try {
    await open(page, `/w/${world.slug}/p/${id}`)
    await expect.poll(() => drawn(page)).toEqual(['The painted hall: red', 'A plan: red', `${S} in chains.png: red`])
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/${id}`)
    await expect.poll(() => drawn(page)).toEqual(['The painted hall: red', 'A plan: red'])
    await expect(page.locator('body')).not.toContainText(S)
    // The editor's own pictures come the same way.
    await setView(page, world, 'gm')
    await open(page, `/w/${world.slug}/p/${id}?edit=1`)
    await expect.poll(() => page.locator('.pm-text img.pm-picture').evaluateAll((all) => (all as HTMLImageElement[]).map((i) => i.naturalWidth))).toEqual([24, 24, 24])
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'entities', [[id, null]])
    await putBack(page, 'assets', [OPEN, HUSHED, KEPT].map((x) => [x, null]))
  }
})
