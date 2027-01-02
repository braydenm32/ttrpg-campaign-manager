import { deflateSync } from 'node:zlib'
import { expect, open, setView, test, type Page } from './fixtures'
import { memberPayload, memberServer, CLOUD_ID, MEMBER_WORLD } from './lib/member'
import { getRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'

/**
 * Very large map pictures (docs/notes/maps.md, “Very large pictures”): the device keeps a small copy for itself
 * and draws that while the map is zoomed out, and the picture itself zoomed in. What matters most is that a copy
 * never stands in for a picture it wasn't made from, and never outlives its own.
 *
 * Plain colours say which picture is on the screen: each is one colour, but for its left tenth.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')
test.describe.configure({ timeout: 90_000 })

const GREEN = [42, 127, 98]
const BLUE = [20, 40, 220]
const PINK = [240, 20, 200]
type Colour = number[]

/** A PNG of two colours, one bit a dot, so even a very large one is a few KB. */
function flat(w: number, h: number, left: Colour, rest: Colour) {
  const table = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
    return n >>> 0
  })
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    let c = 0xffffffff
    for (const x of body) c = table[(c ^ x) & 0xff] ^ (c >>> 8)
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE((c ^ 0xffffffff) >>> 0)
    return Buffer.concat([size, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([1, 3], 8) // one bit, colours from a list
  const row = Buffer.alloc(1 + Math.ceil(w / 8), 0xff)
  row.fill(0, 0, 1 + Math.round(w / 80))
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('PLTE', Buffer.from([...left, ...rest])), chunk('IDAT', deflateSync(Buffer.alloc(row.length * h, row), { level: 1 })), chunk('IEND', Buffer.alloc(0))])
  return png.toString('base64')
}
const LARGE = [6000, 4500] as const
const green = flat(...LARGE, GREEN, GREEN)
const blue = flat(...LARGE, BLUE, BLUE)

/** Puts a file in the app's database, straight: another device's write, or an older tab's. */
const putFile = (page: Page, row: Record<string, unknown>, b64: string) =>
  page.evaluate(
    async ({ row, b64 }) => {
      const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' })
      const db = await new Promise<IDBDatabase>((ok) => {
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = () => ok(r.result)
      })
      const t = db.transaction('assets', 'readwrite')
      t.objectStore('assets').put({ mime: 'image/png', tags: ['map'], visibility: 'gm', createdAt: 1, ...row, size: blob.size, blob })
      await new Promise((ok) => (t.oncomplete = ok))
      db.close()
    },
    { row, b64 },
  )

const MAP = 'big-picture-map'
const FILE = 'big-picture-file'
async function putMap(page: Page, worldId: string, b64 = green, [width, height]: readonly [number, number] = LARGE, more: Record<string, unknown> = {}) {
  await putFile(page, { id: FILE, worldId, name: 'Big picture', updatedAt: 1 }, b64)
  await putBack(page, 'maps', [[MAP, { id: MAP, worldId, name: 'Big picture', imageId: FILE, width, height, visibility: 'players', createdAt: 1, ...more } as Row]])
}
const takeAway = async (page: Page) => {
  await putBack(page, 'maps', [[MAP, null]])
  await putBack(page, 'assets', [[FILE, null]])
  await emptyBox(page)
}

/** What the box of small copies holds: each copy's picture, its mark and the colour of its middle. */
const inBox = (page: Page) =>
  page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === 'atlas-small-pictures')) return []
    const db = await new Promise<IDBDatabase>((ok) => {
      const r = indexedDB.open('atlas-small-pictures')
      r.onsuccess = () => ok(r.result)
    })
    try {
      if (!db.objectStoreNames.contains('copies')) return []
      const all = (store: string) =>
        new Promise<{ id: string; mark: string; blob: Blob; width: number }[]>((ok) => {
          const r = db.transaction(store).objectStore(store).getAll()
          r.onsuccess = () => ok(r.result)
        })
      const copies = await all('copies')
      const out = []
      for (const c of copies) {
        const b = await createImageBitmap(c.blob)
        const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
        g.drawImage(b, b.width / 2, b.height / 2, 1, 1, 0, 0, 1, 1)
        out.push({ id: c.id, mark: c.mark, width: b.width, colour: [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)] })
      }
      return out
    } finally {
      db.close()
    }
  })
const ids = async (page: Page) => (await inBox(page)).map((c) => c.id)
/** Gone as the write is made, not only at the next start's sweep (six seconds after the page opens). */
const AT_ONCE = { timeout: 3000 }
const emptyBox = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((ok) => {
        const r = indexedDB.deleteDatabase('atlas-small-pictures')
        r.onsuccess = r.onerror = r.onblocked = () => ok()
      }),
  )
const near = (a: Colour, b: Colour) => a.every((v, i) => Math.abs(v - b[i]) < 14)

const PICTURES = '.leaflet-map img.leaflet-image-layer:not(.fog-layer):not(.dark-layer)'
/** How wide each of the map's pictures on the screen is, in its own dots, the lowest first. */
const widths = (page: Page) => page.locator(PICTURES).evaluateAll((all) => (all as HTMLImageElement[]).sort((a, b) => Number(a.style.zIndex) - Number(b.style.zIndex)).map((i) => i.naturalWidth))

/** From the next page on, keeps the width and the middle's colour of every picture a map ever draws on this page. */
const watchDrawn = (page: Page) =>
  page.addInitScript(() => {
    const seen: [number, number[]][] = ((window as unknown as { drawn: unknown }).drawn = [])
    document.addEventListener(
      'load',
      (e) => {
        const img = e.target
        if (!(img instanceof HTMLImageElement) || !img.matches('.leaflet-image-layer')) return
        const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
        g.drawImage(img, img.naturalWidth / 2, img.naturalHeight / 2, 1, 1, 0, 0, 1, 1)
        seen.push([img.naturalWidth, [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)]])
      },
      true,
    )
  })
const drawn = (page: Page) => page.evaluate(() => (window as unknown as { drawn: [number, number[]][] }).drawn)
/** Every picture a map has drawn on this page is this colour (and there was one). */
async function drewOnly(page: Page, colour: Colour) {
  const all = await drawn(page)
  expect(all.length).toBeGreaterThan(0)
  for (const [width, c] of all) expect(near(c, colour), `drew one of ${c}, ${width} wide`).toBe(true)
}

/** Zooms with the map's own button, a press at a time, until these pictures are on the screen. */
async function zoomTill(page: Page, name: 'Zoom in' | 'Zoom out', want: number[]) {
  const button = page.getByRole('button', { name, exact: true })
  await expect(async () => {
    if (JSON.stringify(await widths(page)) !== JSON.stringify(want)) await button.click({ timeout: 2000 })
    await expect.poll(() => widths(page), { timeout: 1500 }).toEqual(want)
  }).toPass({ timeout: 30_000 })
}

test('a very large picture gets a small copy of its own, drawn zoomed out, and the picture itself zoomed in, in the same place', async ({ page, world, pageErrors }) => {
  await open(page, `/w/${world.slug}`)
  await putMap(page, world.id)
  try {
    // The first time it is drawn whole, and the copy takes its place once it is made.
    await open(page, `/w/${world.slug}/maps/${MAP}`)
    await expect.poll(() => widths(page), { timeout: 30_000 }).toEqual([4096])
    expect(await inBox(page)).toMatchObject([{ id: FILE, width: 4096 }])
    expect(near((await inBox(page))[0].colour, GREEN)).toBe(true)

    // The next time the copy is there from the start: the picture itself isn't opened at all.
    await watchDrawn(page)
    await page.reload()
    await expect.poll(() => widths(page)).toEqual([4096])
    await page.waitForTimeout(700)
    expect((await drawn(page)).map(([w]) => w)).toEqual([4096])

    // In far enough, the picture itself lies over it, in exactly its place; out again, it is gone.
    await zoomTill(page, 'Zoom in', [4096, 6000])
    const [under, over] = await page.locator(PICTURES).evaluateAll((all) => all.map((i) => JSON.stringify(i.getBoundingClientRect())))
    expect(over).toBe(under)
    await zoomTill(page, 'Zoom out', [4096])
    expect(pageErrors).toEqual([])
  } finally {
    await takeAway(page)
  }
})

test('a picture that isn’t very large gets none', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  await putMap(page, world.id, flat(4000, 3000, GREEN, GREEN), [4000, 3000])
  try {
    await open(page, `/w/${world.slug}/maps/${MAP}`)
    await expect.poll(() => widths(page)).toEqual([4000])
    // (longer than the copy of a large one takes to be begun)
    await page.waitForTimeout(3000)
    expect(await widths(page)).toEqual([4000])
    expect(await inBox(page)).toEqual([])
  } finally {
    await takeAway(page)
  }
})

test('another picture in its place: the old copy is neither drawn nor kept, and a deleted file takes its copy along', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  await putMap(page, world.id)
  try {
    await open(page, `/w/${world.slug}/maps/${MAP}`)
    await expect.poll(() => ids(page), { timeout: 30_000 }).toEqual([FILE])
    // Changed by something that never told the app (an older tab): the copy is still in the box when the map opens.
    await open(page, `/w/${world.slug}`)
    await putFile(page, { id: FILE, worldId: world.id, name: 'Big picture', updatedAt: 2 }, blue)
    expect(near((await inBox(page))[0].colour, GREEN)).toBe(true)
    await watchDrawn(page)
    await open(page, `/w/${world.slug}/maps/${MAP}`)
    await expect.poll(() => widths(page), { timeout: 30_000 }).toEqual([4096])
    await drewOnly(page, BLUE)
    const box = await inBox(page)
    expect(box).toMatchObject([{ id: FILE, mark: expect.stringContaining(`${FILE}@2:`) }])
    expect(near(box[0].colour, BLUE)).toBe(true)

    // Deleted in Files, it goes at once.
    await open(page, `/w/${world.slug}/assets`)
    await page.getByPlaceholder('Filter by name or tag…').fill('Big picture')
    await page.getByRole('button', { name: /Big picture/ }).first().click()
    await page.getByRole('button', { name: 'Delete Big picture' }).click()
    await page.getByRole('button', { name: 'Delete file' }).click()
    await expect.poll(async () => (await getRecord(page, 'assets', FILE)) ?? null).toBeNull()
    await expect.poll(() => ids(page), AT_ONCE).toEqual([])
  } finally {
    await takeAway(page)
  }
})

test('deleting a world takes its copies along, and one left behind goes at the next start', async ({ page, world }) => {
  const id = 'big-picture-world'
  await open(page, `/w/${world.slug}`)
  const real = (await getRecord(page, 'worlds', world.id))!
  await putBack(page, 'worlds', [[id, { ...real, id, name: 'Big Picture World', example: undefined, cloud: undefined, slug: undefined, gmScreen: undefined } as Row]])
  await putMap(page, id)
  try {
    await open(page, `/w/${id}/maps/${MAP}`)
    await expect.poll(() => ids(page), { timeout: 30_000 }).toEqual([FILE])
    await open(page, `/w/${id}/settings?tab=data`)
    await page.getByRole('button', { name: 'Delete this world' }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete the world “Big Picture World”?' })
    await dialog.getByRole('textbox').fill('Big Picture World')
    await dialog.getByRole('button', { name: 'Delete world' }).click()
    await expect.poll(async () => (await getRecord(page, 'worlds', id)) ?? null).toBeNull()
    await expect.poll(() => ids(page), AT_ONCE).toEqual([])

    // One whose picture went without the app knowing: taken away a moment after the next start, on any screen.
    await putMap(page, world.id)
    await open(page, `/w/${world.slug}/maps/${MAP}`)
    await expect.poll(() => ids(page), { timeout: 30_000 }).toEqual([FILE])
    await putBack(page, 'assets', [[FILE, null]])
    await open(page, `/w/${world.slug}`)
    await expect.poll(() => ids(page), { timeout: 30_000 }).toEqual([])
  } finally {
    await putBack(page, 'worlds', [[id, null]])
    await takeAway(page)
  }
})

for (const how of ['the box can’t be opened', 'no picture can be put in it', 'the browser can’t make one'] as const)
  test(`nothing breaks when ${how}: the picture itself is drawn, with no word about it`, async ({ page, world, pageErrors }) => {
    await open(page, `/w/${world.slug}`)
    await putMap(page, world.id)
    await emptyBox(page)
    await page.addInitScript((how) => {
      const no = () => {
        throw new DOMException('Not here', 'UnknownError')
      }
      if (how === 'the box can’t be opened') {
        const was = indexedDB.open.bind(indexedDB)
        IDBFactory.prototype.open = (name, v) => (name === 'atlas-small-pictures' ? no() : was(name, v))
      } else if (how === 'no picture can be put in it') {
        const { put } = IDBObjectStore.prototype
        IDBObjectStore.prototype.put = function (v, ...k) {
          return this.name === 'copies' ? no() : put.call(this, v, ...k)
        }
      } else window.createImageBitmap = () => Promise.reject(new DOMException('Too large', 'InvalidStateError'))
    }, how)
    try {
      await open(page, `/w/${world.slug}/maps/${MAP}`)
      await expect.poll(() => widths(page)).toEqual([6000])
      await page.waitForTimeout(4500)
      expect(await widths(page)).toEqual([6000])
      await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
      expect(await widths(page)).toEqual([6000])
      await expect(page.locator('.undo-toast, .warn-toast, [role="alert"]')).toHaveCount(0)
      expect(pageErrors).toEqual([])
    } finally {
      await takeAway(page)
    }
  })

/** A map under fog whose own picture is pink where players may not look; theirs is another file, all green. */
test('a player view never draws the copy of the GM’s picture, here or on a shown map', async ({ page, world }: { page: Page; world: World }) => {
  const PLAYERS = 'big-picture-players'
  await open(page, `/w/${world.slug}`)
  const was = (await getRecord(page, 'worlds', world.id))!
  await putMap(page, world.id, flat(...LARGE, PINK, PINK), LARGE, { playerImageId: PLAYERS })
  await putFile(page, { id: PLAYERS, worldId: world.id, name: 'Big picture (players)', updatedAt: 1 }, green)
  try {
    // The GM has looked at it: the copy of the pink one is on this device.
    await open(page, `/w/${world.slug}/maps/${MAP}`)
    await expect.poll(() => ids(page), { timeout: 30_000 }).toEqual([FILE])
    await watchDrawn(page)
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/maps/${MAP}`)
    // Theirs is large too and gets a copy of its own.
    await expect.poll(() => widths(page), { timeout: 30_000 }).toEqual([4096])
    await expect.poll(async () => (await ids(page)).sort()).toEqual([FILE, PLAYERS])
    await zoomTill(page, 'Zoom in', [4096, 6000])
    await drewOnly(page, GREEN)

    // The table screen draws the same file's copy.
    await putBack(page, 'worlds', [[world.id, { ...was, showing: { id: 'big-show', kind: 'image', title: 'Big picture', assetId: PLAYERS, mapId: MAP, live: true, at: Date.now() } } as Row]])
    await open(page, `/screen/${world.slug}`)
    await expect(page.locator('.live-map img.live-picture')).toBeVisible()
    await expect.poll(() => widths(page)).toEqual([4096])
    await drewOnly(page, GREEN)
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
    await putBack(page, 'assets', [[PLAYERS, null]])
    await takeAway(page)
  }
})

test('a joined player: the same copy, gone as soon as the GM sends another picture, or none', async ({ page }) => {
  const server = await memberServer(page)
  let now: { b64: string; at: number } | undefined = { b64: green, at: 1 }
  const asset = () => ({ id: FILE, worldId: CLOUD_ID, name: 'Map', mime: 'image/png', size: Buffer.from(now!.b64, 'base64').length, tags: ['map'], visibility: 'gm', createdAt: 1, updatedAt: now!.at })
  server.answers.member_world = () => ({
    body: {
      ...memberPayload([{ id: 'p1', type: 'location', name: now ? `The coast ${now.at}` : 'The coast' }]),
      ...(now ? { maps: [{ id: MAP, worldId: CLOUD_ID, name: 'Big picture', imageId: FILE, width: LARGE[0], height: LARGE[1], visibility: 'players', createdAt: 1 }], assets: [asset()] } : {}),
    },
  })
  await page.route('**/functions/v1/shared-asset**', (route) => {
    const body = route.request().postDataJSON() as { ids?: string[] }
    return body.ids || !now ? route.fulfill({ status: 404, json: {} }) : route.fulfill({ body: Buffer.from(now.b64, 'base64'), contentType: 'image/png' })
  })
  await watchDrawn(page)
  // The next time the world opens, it is fetched again at once (a copy a minute old is fresh enough otherwise).
  const fetchAgain = async () => {
    const w = (await getRecord(page, 'worlds', MEMBER_WORLD))!
    await putBack(page, 'worlds', [[w.id, { ...w, shared: { ...(w.shared as object), fetchedAt: 1 } }]])
    await page.goto(`/w/${CLOUD_ID}`)
  }
  try {
    await page.goto(`/w/${CLOUD_ID}/maps/${MAP}`)
    await expect.poll(() => widths(page), { timeout: 40_000 }).toEqual([4096])
    const [first] = await inBox(page)
    expect(near(first.colour, GREEN)).toBe(true)

    // The GM painted something out: the same file, newer.
    now = { b64: blue, at: 2 }
    await fetchAgain()
    await expect.poll(async () => (await getRecord(page, 'assets', first.id))?.updatedAt, { timeout: 30_000 }).toBe(2)
    await expect.poll(() => ids(page), AT_ONCE).toEqual([])
    await page.goto(`/w/${CLOUD_ID}/maps/${MAP}`)
    await expect.poll(() => widths(page), { timeout: 30_000 }).toEqual([4096])
    await drewOnly(page, BLUE)
    await expect.poll(() => ids(page)).toEqual([first.id])

    // And then hid the map.
    now = undefined
    await fetchAgain()
    await expect.poll(async () => (await getRecord(page, 'assets', first.id)) ?? null, { timeout: 30_000 }).toBeNull()
    await expect.poll(() => ids(page), AT_ONCE).toEqual([])
  } finally {
    await forgetMember(page)
  }
})

/** Takes the joined copy off the device and signs out. */
async function forgetMember(page: Page) {
  await page.evaluate(async (worldId) => {
    const db = await new Promise<IDBDatabase>((ok) => {
      const r = indexedDB.open('ttrpg-campaign-manager')
      r.onsuccess = () => ok(r.result)
    })
    const t = db.transaction(['worlds', 'entities', 'campaigns', 'maps', 'assets'], 'readwrite')
    t.objectStore('worlds').delete(worldId)
    for (const s of ['entities', 'campaigns', 'maps', 'assets']) {
      const all = t.objectStore(s).openCursor()
      all.onsuccess = () => {
        if (!all.result) return
        if (all.result.value.worldId === worldId) all.result.delete()
        all.result.continue()
      }
    }
    await new Promise((ok) => (t.oncomplete = ok))
    db.close()
    for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token$/.test(k)) localStorage.removeItem(k)
  }, MEMBER_WORLD)
  await emptyBox(page)
}
