import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, mapTool, open, test } from './fixtures'
import { KEPT } from './lib/keptBlobs'
import { hear } from './lib/pictures'
import { getRecord, patchRecord, putBack } from './lib/records'

/**
 * A picture read from the device and saved again (src/keptFiles.ts). Safari's engine loses it or refuses the save,
 * so the app makes it afresh from its bytes first. Chromium does neither by itself: tests/lib/keptBlobs.ts makes it
 * refuse, in every test of the suite (tests/fixtures.ts), and here the ordinary ways are walked one by one.
 */

/** Every write to a table that holds files, but what is listed here with why it needs nothing. */
const FILES = '(?:assets|packFiles|startingPoints|recordingChunks)'
const WRITES = new RegExp(`\\bdb\\s*\\.\\s*${FILES}(?:\\s*\\.\\s*(?:where|filter|equals|anyOf|toCollection|orderBy)\\([^\\n]*\\))*\\s*\\.\\s*(put|bulkPut|add|bulkAdd|update|upsert|bulkUpdate|modify)\\s*\\(`, 'g')

/** How many writes each file has, all of a picture just drawn, downloaded or uploaded, or made afresh by src/keptFiles.ts. */
const KNOWN: Record<string, [number, string]> = {
  'backup.ts': [2, 'read out of the backup file'],
  'cloud/share.ts': [2, 'made afresh; downloaded'],
  'cloud/sync.ts': [2, 'made afresh or downloaded; downloaded'],
  'copyPages.ts': [1, 'made afresh'],
  'drawOnPicture.tsx': [3, 'made afresh'],
  'example/load.ts': [2, 'drawn or downloaded'],
  'fog.ts': [3, 'painted; painted; made afresh (Remove fog’s Undo)'],
  'hooks.ts': [1, 'uploaded or drawn'],
  'kit/renameKit.ts': [2, 'made afresh'],
  'mapPictures.ts': [1, 'a copy of a map’s picture for an earlier one, through freshBlob'],
  'oneShot.ts': [3, 'made afresh; read out of a backup; made afresh'],
  'oneShotPanel.tsx': [3, 'made afresh, all three Undos (startingPointKept)'],
  'packs/backup.ts': [1, 'read out of the backup file'],
  'packs/store.ts': [4, 'imported; imported; downloaded; downloaded'],
  'packs/swap.ts': [1, 'drawn'],
  'pages/MapBuilder.tsx': [1, 'drawn'],
  'pages/MapList.tsx': [1, 'drawn'],
  'pictureLayers.ts': [2, 'painted'],
  'pictureLifts.ts': [2, 'painted'],
  'recordingStore.ts': [1, 'recorded'],
}

test('every save of a row that holds a file is known, and starts from a fresh picture', () => {
  test.skip(test.info().project.name !== 'laptop', 'reads the code only')
  const src = join(import.meta.dirname, '../src')
  const found: Record<string, number> = {}
  for (const f of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(f) || f === 'keptFiles.ts') continue
    const n = [...readFileSync(join(src, f), 'utf8').matchAll(WRITES)].length
    if (n) found[f.replaceAll('\\', '/')] = n
  }
  expect(found, 'A row that holds a picture is saved somewhere new. If the picture was read from the database, save it through src/keptFiles.ts; then say here where the picture comes from.').toEqual(Object.fromEntries(Object.entries(KNOWN).map(([f, [n]]) => [f, n])))
})

/** A fingerprint of a file's bytes as the device has them now, or why they can't be read. */
const bytesOf = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      new Promise<string>((ok, no) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => no(req.error)
        req.onsuccess = () => {
          const get = req.result.transaction('assets').objectStore('assets').get(id)
          get.onerror = () => no(get.error)
          get.onsuccess = async () => {
            req.result.close()
            const blob = (get.result as { blob?: Blob } | undefined)?.blob
            if (!blob) return ok('no file')
            const sum = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
            ok(`${blob.type} ${blob.size} ${[...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('')}`)
          }
        }
      }),
    id,
  )

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

/** Uploads a small picture on the Files page and opens its card. */
async function uploaded(page: Page, slug: string, name: string) {
  await open(page, `/w/${slug}/assets`)
  await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'image/png', buffer: PNG })
  await page.locator('.asset-tile-open', { hasText: name }).click()
  const card = page.getByRole('dialog').locator('.asset-card')
  await expect(card).toBeVisible()
  const id = await page.evaluate(
    (name) =>
      new Promise<string>((ok) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const get = req.result.transaction('assets').objectStore('assets').getAll()
          get.onsuccess = () => {
            req.result.close()
            ok((get.result as { id: string; name: string }[]).find((a) => a.name === name)!.id)
          }
        }
      }),
    name,
  )
  return { card, id }
}

/** Takes the test's file away, and what is left of it in Recently deleted. */
const tidy = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      new Promise<void>((ok) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const tx = req.result.transaction(['assets', 'bin'], 'readwrite')
          tx.objectStore('assets').delete(id)
          const bin = tx.objectStore('bin').openCursor()
          bin.onsuccess = () => {
            const c = bin.result
            if (!c) return
            if ((c.value as { rows: { rows: { id: string }[] }[] }).rows.some((r) => r.rows.some((x) => x.id === id))) c.delete()
            c.continue()
          }
          tx.oncomplete = () => {
            req.result.close()
            ok()
          }
        }
      }),
    id,
  )

const kept = (heard: string[]) => heard.filter((l) => l.includes(KEPT))

test('the check itself: a picture read from the device can’t be put back as it was, and one made afresh can', async ({ page, world }) => {
  const heard = hear(page)
  const { id } = await uploaded(page, world.slug, 'kept-check.png')
  try {
    const said = await page.evaluate(
      (id) =>
        new Promise<string[]>((ok) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const box = req.result
            const get = box.transaction('assets').objectStore('assets').get(id)
            get.onsuccess = async () => {
              const row = get.result as { blob: Blob }
              const out: string[] = []
              const fresh = new Blob([await row.blob.arrayBuffer()], { type: row.blob.type })
              for (const blob of [row.blob, row.blob.slice(0, 10), new Blob([row.blob]), fresh]) {
                try {
                  box.transaction('assets', 'readwrite').objectStore('assets').put({ ...row, blob: blob === fresh ? fresh : blob })
                  out.push('taken')
                } catch (e) {
                  out.push((e as Error).name)
                }
              }
              box.close()
              ok(out)
            }
          }
        }),
      id,
    )
    expect(said).toEqual(['UnknownError', 'UnknownError', 'UnknownError', 'taken'])
    expect(kept(heard)).toHaveLength(3)
  } finally {
    await tidy(page, id)
  }
})

test('a file renamed twice, tagged, revealed, deleted and brought back keeps its picture', async ({ page, world }) => {
  const heard = hear(page)
  const { card, id } = await uploaded(page, world.slug, 'kept-twice.png')
  const row = async () => (await getRecord(page, 'assets', id)) as { name?: string; tags?: string[]; visibility?: string } | undefined
  try {
    const was = await bytesOf(page, id)
    const box = card.getByLabel('File name')
    // Letter by letter, faster than the device saves: nothing typed is lost.
    await box.fill('')
    await box.pressSequentially('A second name.png')
    await expect(box).toHaveValue('A second name.png')
    await expect.poll(async () => (await row())?.name).toBe('A second name.png')
    await box.fill('A third name.png')
    await expect.poll(async () => (await row())?.name).toBe('A third name.png')
    await card.getByPlaceholder('Add tag…').fill('kept')
    await card.getByPlaceholder('Add tag…').press('Enter')
    await expect.poll(async () => (await row())?.tags).toEqual(['kept'])
    await card.locator('.vis-control').click()
    await page.getByRole('button', { name: 'Reveal to players' }).last().click()
    await expect.poll(async () => (await row())?.visibility).toBe('players')
    expect(await bytesOf(page, id)).toBe(was)
    await card.getByRole('button', { name: 'Delete A third name.png' }).click()
    await page.getByRole('button', { name: 'Delete file' }).click()
    await expect.poll(row).toBeUndefined()
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await row())?.name).toBe('A third name.png')
    expect(await bytesOf(page, id)).toBe(was)
    expect(kept(heard)).toEqual([])
  } finally {
    await tidy(page, id)
  }
})

test('a save the browser refuses says so, and the picture and its name stay as they were', async ({ page, world }) => {
  const { card, id } = await uploaded(page, world.slug, 'kept-refused.png')
  try {
    const was = await bytesOf(page, id)
    await page.evaluate(() => {
      const { put } = IDBObjectStore.prototype
      IDBObjectStore.prototype.put = function (v, ...k) {
        if (this.name === 'assets') throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError')
        return put.call(this, v, ...k)
      }
    })
    const box = card.getByLabel('File name')
    await box.fill('Never kept.png')
    const note = page.locator('.save-warning')
    await expect(note).toContainText('Couldn’t save “kept-refused.png”: this browser didn’t take the picture or file that goes with it. What was there before is still here.')
    await expect(box).toHaveValue('kept-refused.png')
    expect((await getRecord(page, 'assets', id))?.name).toBe('kept-refused.png')
    expect(await bytesOf(page, id)).toBe(was)
    // A reveal that didn't happen isn't said to have: one note, in the same words.
    await note.getByRole('button', { name: 'Close' }).click()
    await expect(note).toHaveCount(0)
    await card.locator('.vis-control').click()
    await page.getByRole('button', { name: 'Reveal to players' }).last().click()
    await expect(note).toHaveCount(1)
    await expect(page.locator('.undo-toast', { hasText: 'Revealed' })).toHaveCount(0)
    await expect(note.locator('.save-warning-more')).toHaveCount(0)
    expect((await getRecord(page, 'assets', id))?.visibility).toBe('gm')
  } finally {
    await tidy(page, id)
  }
})

test('fog cleared while the browser refuses the players’ picture says so once, keeps the one from before, and the next change makes it again', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the same on a phone')
  const map = world.map('The Ashenreach')
  await open(page, '/')
  const wasMap = await patchRecord(page, 'maps', map.id, { fog: { on: true, shapes: [] } })
  type Fog = { imageId?: string; renderedFrom?: string; shapes: unknown[] }
  const fog = async () => (await getRecord(page, 'maps', map.id))!.fog as Fog
  let made: string | undefined
  try {
    await open(page, `/w/${world.slug}/maps/${map.id}`)
    await expect.poll(async () => (await fog()).imageId, { timeout: 20_000 }).toBeTruthy()
    const { imageId, renderedFrom } = await fog()
    made = imageId!
    const was = await bytesOf(page, made)
    await page.evaluate(() => {
      const w = window as unknown as { refuse?: boolean; refusals: number }
      w.refuse = true
      w.refusals = 0
      const { put } = IDBObjectStore.prototype
      IDBObjectStore.prototype.put = function (v, ...k) {
        if (w.refuse && this.name === 'assets') {
          w.refusals++
          throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError')
        }
        return put.call(this, v, ...k)
      }
    })
    const refusals = () => page.evaluate(() => (window as unknown as { refusals: number }).refusals)
    await (await mapTool(page, 'What players see')).click()
    const uncover = async () => {
      await page.locator('.fog-bar').getByRole('button', { name: 'Uncover all' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Uncover all' }).click()
    }
    await uncover()
    const note = page.locator('.save-warning')
    await expect(note).toContainText('Couldn’t save the picture of “The Ashenreach” that others get, so they still see the fog as it was: this browser didn’t take the picture or file that goes with it. What was there before is still here.')
    expect(await bytesOf(page, made)).toBe(was)
    expect(await fog()).toMatchObject({ imageId: made, renderedFrom })
    // Said once: the next change is refused too, and says nothing more.
    await note.getByRole('button', { name: 'Close' }).click()
    const before = await refusals()
    await uncover()
    await expect.poll(refusals).toBeGreaterThan(before)
    await expect(note).toHaveCount(0)
    // Taken again: the picture is the fog as it is now.
    await page.evaluate(() => void ((window as unknown as { refuse?: boolean }).refuse = false))
    await uncover()
    await expect.poll(async () => (await fog()).renderedFrom, { timeout: 20_000 }).not.toBe(renderedFrom)
    expect((await fog()).imageId).toBe(made)
    expect(await bytesOf(page, made)).not.toBe(was)
    await expect(note).toHaveCount(0)
  } finally {
    await open(page, '/')
    await putBack(page, 'maps', [[map.id, wasMap]])
    if (made) await putBack(page, 'assets', [[made, null]])
  }
})
