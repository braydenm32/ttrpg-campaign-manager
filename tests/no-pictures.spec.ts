import { expect, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'

/**
 * A browser that can't keep pictures (src/pictures.ts): Safari in a private window refuses a picture
 * file and keeps the rest. Chromium keeps them, so each test makes the reading or the writing fail as
 * it does there. The app says so once, in its own note, and where the picture would be; a map never
 * stays on “Loading map…” for good, whatever the reason its picture isn't there.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const SAID = 'This window can’t keep pictures (private browsing). Open The Warded Atlas in an ordinary window.'

/** From the next page on, a picture can't be read from the device (`read`), or none can be put on it (`write`). */
const refuse = (page: Page, what: 'read' | 'write') =>
  page.addInitScript((what) => {
    const no = () => {
      throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError')
    }
    const store = IDBObjectStore.prototype
    const { get, put, add } = store
    const holds = (v: unknown): boolean => v instanceof Blob || (!!v && typeof v === 'object' && (v as { blob?: unknown }).blob instanceof Blob)
    if (what === 'read')
      store.get = function (key) {
        return this.name === 'assets' || this.name === 'files' ? no() : get.call(this, key)
      }
    else {
      store.put = function (v, ...k) {
        return holds(v) ? no() : put.call(this, v, ...k)
      }
      store.add = function (v, ...k) {
        return holds(v) ? no() : add.call(this, v, ...k)
      }
    }
  }, what)

const notes = (page: Page) => page.locator('.undo-toast, .warn-toast, [role="alert"]').filter({ hasText: SAID })

test('a picture that can’t be read says so on the map, on a page and in one note', async ({ page, world }) => {
  await refuse(page, 'read')
  await open(page, `/w/${world.slug}/maps/${world.map('The Ashenreach').id}`)
  await expect(page.locator('.loading')).toHaveText(SAID)
  await expect(notes(page)).toHaveCount(1)
  const pictured = (world.dump.entities as unknown as { id: string; name: string; imageId?: string; visibility: string; type: string }[]).find((e) => e.imageId && e.type === 'npc' && e.visibility === 'players')!
  await open(page, `/w/${world.slug}/p/${pictured.id}`)
  await expect(page.locator('#page-details').getByText(SAID)).toBeVisible()
  await expect(notes(page)).toHaveCount(1)
})

test('a picture that can’t be put on the device says so, and a map whose picture never came doesn’t wait for ever', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}`)
  const was = await getRecord(page, 'maps', map.id)
  await patchRecord(page, 'maps', map.id, { imageId: 'never-came' })
  const plain = await page.context().newPage()
  try {
    // An ordinary window: the picture may still be on its way, and says so rather than “Loading” for ever.
    await open(plain, `/w/${world.slug}/maps/${map.id}`)
    await expect(plain.locator('.loading')).toContainText('isn’t on this device', { timeout: 20_000 })
    await expect(plain.locator('.loading')).not.toContainText('private browsing')

    await refuse(page, 'write')
    await open(page, `/w/${world.slug}/maps/${map.id}`)
    await expect(page.locator('.loading')).toHaveText(SAID)
    await expect(notes(page)).toHaveCount(1)

    // A picture brought in: the note comes from the failed save itself.
    await open(page, `/w/${world.slug}/assets`)
    await expect(notes(page)).toHaveCount(0)
    await page.locator('input[type=file]').first().setInputFiles({ name: 'zz.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') })
    await expect(notes(page)).toHaveCount(1)
  } finally {
    await plain.close()
    await putBack(page, 'maps', [[map.id, was]])
  }
})
