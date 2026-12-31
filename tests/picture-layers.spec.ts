import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { PictureLayer, World as AppWorld } from '../src/db'
import { privateIds, publicCopy, type WorldRows } from '../src/export/publicCopy'
import { COVER, fitOf, fogOver } from '../src/pictureFit'
import { cleanPictures, MOST_LAYERS, picturesOver, pictureWords, shownPictures, takesPictures, visiblePictures } from '../src/pictureLayerList'
import { expect, mapSide, mapTool, open, setView, test, type Page } from './fixtures'
import { offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'

/**
 * Pictures laid over an uploaded map (docs/notes/maps.md, “Pictures over an uploaded map”): each GM only
 * or shown to players, in the GM's order.
 *
 * Four plain colours say who got what. The upload is GREEN with a BLUE room in its middle; the roof (RED)
 * lies over the room; the GM's key (PINK) is in a corner, under a name with a marker in it. Players may only
 * ever have green and red: blue is what the shown roof covers, pink is the GM's own. Looked for by pixel
 * in every picture players could get: the map in player view, a joined player's copy, the one web page,
 * the printed players' copy, what goes out in the live room, and the table screen.
 */

const S = 'SECRETMARK'
const GREEN = [42, 127, 98]
const BLUE = [20, 40, 220]
const RED = [200, 40, 30]
const PINK = [240, 20, 200]

test.describe('without a browser', () => {
  test.skip(({ device }) => device !== 'laptop', 'reads the code only')

  test('a list from anywhere is made safe: only a plain yes is shown to players, and each layer is there once', () => {
    const list = cleanPictures([
      { id: 'a', name: '  Roof  ', imageId: 'pic-a', players: true, opacity: 0.5, extra: S },
      { id: 'b', name: '', imageId: 'pic-b', players: 'yes', opacity: 7, off: true },
      { id: 'a', name: 'Twice', imageId: 'pic-c', players: true },
      { id: 'c', name: 'No picture' },
      { id: 'd', name: 'x'.repeat(200), imageId: 'pic-d', opacity: 0 },
      null,
      'text',
    ])
    expect(list).toEqual([
      { id: 'a', name: 'Roof', imageId: 'pic-a', players: true, opacity: 0.5 },
      { id: 'b', name: 'Picture', imageId: 'pic-b', off: true },
      { id: 'd', name: 'x'.repeat(60), imageId: 'pic-d', opacity: 0.1 },
    ])
    for (const bad of [undefined, null, 'abc', {}, 7]) expect(cleanPictures(bad)).toEqual([])
    expect(shownPictures(list).map((l) => l.id)).toEqual(['a'])
    // On the GM's map: all but those that start hidden, until the address says which are hidden (by id, never by name).
    expect(visiblePictures(list).map((l) => l.id)).toEqual(['a', 'd'])
    expect(visiblePictures(list, new Set(['picture:a', 'Roof'])).map((l) => l.id)).toEqual(['b', 'd'])
    expect(MOST_LAYERS).toBeGreaterThan(5)
    // An uploaded map takes them, drawn on or not; one drawn here from nothing has the builder's own layers.
    expect(takesPictures({})).toBe(true)
    expect(takesPictures({ drawing: { shapes: [], underlay: { imageId: 'under' } } as never })).toBe(true)
    expect(takesPictures({ drawing: { shapes: [] } as never })).toBe(false)
    // A review names what goes out and what stays.
    const words = pictureWords({}, [{ id: 'a', name: 'Roof', imageId: 'x', players: true }, { id: 'k', name: 'My key', imageId: 'y' }], false, 'GM only')!
    expect(words.see).toContain('“Roof”')
    expect(words.see).not.toContain('My key')
    expect(words.kept.join()).toContain('“My key”')
  })

  test('the public copy of a map with layers is the one picture made for readers: no name, no id, no file of any layer', () => {
    const layers = [
      { id: 'layer-roof', name: `${S} roof`, imageId: 'file-roof', players: true },
      { id: 'layer-key', name: `${S} key`, imageId: 'file-key' },
    ]
    const world = { id: 'w', name: 'World', description: '', createdAt: 1, updatedAt: 1, gmScreen: { pages: [], rolls: [], pictureLayers: { m1: layers } } }
    const maps = [{ id: 'm1', worldId: 'w', name: 'Map', imageId: 'file-under', playerImageId: 'file-readers', width: 100, height: 100, visibility: 'players', createdAt: 1 }]
    const all = { world, campaigns: [], entities: [], maps, pins: [], sessions: [], stories: [] } as unknown as WorldRows
    const { rows } = publicCopy(all)
    const text = JSON.stringify(rows)
    expect(rows.maps[0].imageId).toBe('file-readers')
    for (const no of [S, 'layer-roof', 'layer-key', 'file-roof', 'file-key', 'file-under', 'pictureLayers']) expect(text, no).not.toContain(no)
    // The finished file is searched for each of these before it is saved.
    const secret = privateIds(all, rows)
    for (const id of ['layer-roof', 'layer-key', 'file-roof', 'file-key', 'file-under']) expect(secret.has(id), id).toBe(true)
    expect(secret.has('file-readers')).toBe(false)
    // A reader's world has no list at all.
    expect(picturesOver(rows.world as AppWorld, 'm1')).toEqual([])
  })
})

test('the sums that say whether players’ picture fits the GM’s list: what is GM only now, or lacks a roof, is never let by', () => {
  const roof = { layer: { id: 'r', name: 'Roof', imageId: 'roof', players: true } as PictureLayer, stamp: 'roof@5:50' }
  const key = { layer: { id: 'k', name: 'Key', imageId: 'key', players: true } as PictureLayer, stamp: 'key@6:60' }
  const own = { id: 'map', stamp: 'map@1:10' }
  const fit = (mark: string | undefined, shown: (typeof roof)[], more: { secrets?: boolean; own?: typeof own; size?: number } = {}) => fitOf({ paintedFrom: mark && `99;${mark}`, size: more.size ?? 99 }, { own: more.own ?? own, shown, secrets: !!more.secrets })
  expect(fit('map@1:10|roof@5:50*1|key@6:60*1', [roof, key])).toBe('same')
  // a layer since hidden or deleted, one that should be there, another order, one paler than it should be
  expect(fit('map@1:10|roof@5:50*1|key@6:60*1', [roof])).toBe('unsafe')
  expect(fit('map@1:10|key@6:60*1', [roof, key])).toBe('unsafe')
  expect(fit('map@1:10|key@6:60*1|roof@5:50*1', [roof, key])).toBe('unsafe')
  expect(fit('map@1:10|roof@5:50*0.5', [roof])).toBe('unsafe')
  expect(fit('map@1:10|roof@5:50*1', [])).toBe('unsafe')
  // drawn over since by an older app, or never painted, or no picture at all
  expect([fit('map@1:10|roof@5:50*1', [roof], { size: 98 }), fit(undefined, [roof]), fitOf(undefined, { own, shown: [roof], secrets: false })]).toEqual(['unsafe', 'unsafe', 'unsafe'])
  // more solid than it should be, or the map drawn on since: out of date, and nothing shows that shouldn't…
  expect(fit('map@1:10|roof@5:50*1', [{ ...roof, layer: { ...roof.layer, opacity: 0.5 } }])).toBe('behind')
  expect(fit('map@1:10|roof@5:50*1', [roof], { own: { id: 'map', stamp: 'map@2:11' } })).toBe('behind')
  // …unless something on the drawing is GM only, which the older picture may still have
  expect(fit('map@1:10|roof@5:50*1', [roof], { own: { id: 'map', stamp: 'map@2:11' }, secrets: true })).toBe('unsafe')
  // a layer's file that isn't on this device is known by its id
  expect(fit('map@1:10|roof@5:50*1', [{ ...roof, stamp: 'gone' }])).toBe('same')
  expect(fit(COVER, [roof], { secrets: true })).toBe('cover')
  // The fogged picture: made on this very picture, an older one, or one that hasn't reached this device.
  const under = { id: 'p', time: 7, size: 70 }
  expect(['p:7:70:abc', 'p:7:70+dark:abc', 'p:6:70:abc', 'p:8:71:abc', 'q:7:70:abc', 'merged', undefined].map((k) => fogOver(k, under))).toEqual(['same', 'same', 'older', 'newer', 'older', 'older', 'older'])
})

// ---------- in the app ----------

interface MapRow extends Row {
  name: string
  worldId: string
  imageId: string
  playerImageId?: string
  visibility: string
  fog?: { imageId?: string }
  drawing?: { underlay?: { imageId: string }; shapes: unknown[] }
}
interface Layer {
  id: string
  name: string
  imageId: string
  players?: true
  off?: true
  opacity?: number
}

/** A picture of the test's own, as PNG bytes: `map` whole, a layer with nothing round its block. */
async function drawn(page: Page, what: 'map' | 'roof' | 'key') {
  const b64 = await page.evaluate(
    ({ what, GREEN, BLUE, RED, PINK }) => {
      const c = document.createElement('canvas')
      c.width = 1200
      c.height = 900
      const g = c.getContext('2d')!
      const block = (rgb: number[], x: number, y: number, w: number, h: number) => {
        g.fillStyle = `rgb(${rgb.join()})`
        g.fillRect(x, y, w, h)
      }
      if (what === 'map') {
        block(GREEN, 0, 0, 1200, 900)
        block(BLUE, 480, 360, 240, 180)
      }
      if (what === 'roof') block(RED, 420, 300, 360, 300)
      if (what === 'key') block(PINK, 900, 660, 240, 180)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    },
    { what, GREEN, BLUE, RED, PINK },
  )
  return Buffer.from(b64, 'base64')
}

/** What share of a picture is each colour (0 to 1, to two places). `from`: a file on the device, an <img> on the page, or an address. */
function colours(page: Page, from: { asset: string } | { img: string } | { url: string }) {
  return page.evaluate(
    async ({ from, all }) => {
      let bmp: ImageBitmap
      if ('asset' in from) {
        const db = await new Promise<IDBDatabase>((ok, no) => {
          const r = indexedDB.open('ttrpg-campaign-manager')
          r.onsuccess = () => ok(r.result)
          r.onerror = () => no(r.error)
        })
        const row = await new Promise<{ blob: Blob } | undefined>((ok) => ((r) => (r.onsuccess = () => ok(r.result)))(db.transaction('assets').objectStore('assets').get(from.asset)))
        db.close()
        if (!row) return undefined
        bmp = await createImageBitmap(row.blob)
      } else {
        const el = 'img' in from ? document.querySelector<HTMLImageElement>(from.img) : Object.assign(new Image(), { src: from.url })
        if (!el) return undefined
        await el.decode()
        bmp = await createImageBitmap(el)
      }
      const c = document.createElement('canvas')
      c.width = Math.min(600, bmp.width)
      c.height = Math.max(1, Math.round((c.width * bmp.height) / bmp.width))
      const g = c.getContext('2d')!
      g.drawImage(bmp, 0, 0, c.width, c.height)
      const d = g.getImageData(0, 0, c.width, c.height).data
      const count = Object.fromEntries(Object.keys(all).map((k) => [k, 0]))
      for (let i = 0; i < d.length; i += 4) for (const [k, rgb] of Object.entries(all)) if (rgb.every((v, n) => Math.abs(v - d[i + n]) < 40)) count[k]++
      return Object.fromEntries(Object.entries(count).map(([k, n]) => [k, Math.round((n / (d.length / 4)) * 100) / 100])) as Record<'green' | 'blue' | 'red' | 'pink', number>
    },
    { from, all: { green: GREEN, blue: BLUE, red: RED, pink: PINK } },
  )
}
/** The map as players may have it: ground and roof, and not a pixel's worth of what is under the roof or of the GM's key. */
const FOR_PLAYERS = { green: 0.9, blue: 0, red: 0.1, pink: 0 }

const mapNow = async (page: Page, id: string) => (await getRecord(page, 'maps', id)) as MapRow
const layersNow = async (page: Page, world: World, id: string) => (((await getRecord(page, 'worlds', world.id))!.gmScreen as { pictureLayers?: Record<string, Layer[]> })?.pictureLayers?.[id] ?? [])
const row = (page: Page, name: string) => page.locator('.picture-layer').filter({ has: page.getByRole('checkbox', { name: `Show “${name}” on my map` }) })
const toast = (page: Page) => page.locator('.undo-toast').last()

async function openLayers(page: Page) {
  if (await page.locator('.picture-layers').isVisible()) return
  if (await page.locator('.map-tools').isVisible()) await mapSide(page, 'Build')
  await page.getByRole('button', { name: 'Layers', exact: true }).first().click()
  await expect(page.locator('.picture-layers')).toBeVisible()
}

/** Uploads the map and lays the roof and the key over it, as a GM would. Gives back its id and a way to leave no trace. */
async function layered(page: Page, world: World, name: string, more: { visible?: boolean; cloud?: boolean } = {}) {
  await open(page, '/')
  const before = (await getRecord(page, 'worlds', world.id))!
  if (more.cloud) await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  await open(page, `/w/${world.slug}/maps`)
  await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${name}.png`, mimeType: 'image/png', buffer: await drawn(page, 'map') })
  await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
  await page.waitForURL(/\/maps\/[^/]+$/)
  await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
  const id = await page.evaluate(
    (name) =>
      new Promise<string>((ok) => {
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = () => {
          const g = r.result.transaction('maps').objectStore('maps').getAll()
          g.onsuccess = () => {
            r.result.close()
            ok((g.result as { id: string; name: string }[]).find((m) => m.name === name)!.id)
          }
        }
      }),
    name,
  )
  if (more.visible) {
    const url = page.url()
    await patchRecord(page, 'maps', id, { visibility: 'players' })
    await open(page, url)
  }
  await openLayers(page)
  const add = page.getByLabel('Add a picture over this map')
  await add.setInputFiles({ name: `${S}_key.png`, mimeType: 'image/png', buffer: await drawn(page, 'key') })
  await expect(row(page, `${S} key`)).toBeVisible()
  await add.setInputFiles({ name: 'Roof.png', mimeType: 'image/png', buffer: await drawn(page, 'roof') })
  await expect(row(page, 'Roof')).toBeVisible()
  const tidy = async () => {
    await open(page, '/')
    const m = await mapNow(page, id)
    const files = [m?.imageId, m?.playerImageId, m?.fog?.imageId, m?.drawing?.underlay?.imageId, ...(await layersNow(page, world, id)).map((l) => l.imageId)].filter((x): x is string => !!x)
    await putBack(page, 'maps', [[id, null]])
    await putBack(page, 'assets', files.map((f) => [f, null]))
    await putBack(page, 'worlds', [[world.id, before]])
  }
  return { id, tidy, url: `/w/${world.slug}/maps/${id}` }
}

/** Shows the roof to players, through the review. */
async function showRoof(page: Page) {
  await row(page, 'Roof').locator('.vis-control').click()
  const review = page.getByRole('dialog', { name: 'Show “Roof” to players?' })
  await expect(review.locator('.map-age-look img')).toBeVisible()
  await review.getByRole('button', { name: 'Show it to players' }).click()
  await expect(row(page, 'Roof').locator('.vis-control')).toHaveClass(/players/)
}

test('pictures over a map, for the GM alone: added on top, hidden, moved, made see-through, renamed, deleted, and nothing goes to players', async ({ page, world, pageErrors }) => {
  test.setTimeout(180_000)
  const { id, tidy, url } = await layered(page, world, 'Test layers own', { visible: true })
  const list = () => layersNow(page, world, id)
  const over = page.locator('.leaflet-map img.leaflet-image-layer')
  try {
    expect((await list()).map((l) => l.name)).toEqual(['Roof', `${S} key`])
    for (const l of await list()) {
      expect(l.players).toBeUndefined()
      expect(await getRecord(page, 'assets', l.imageId)).toMatchObject({ visibility: 'gm', tags: ['map', 'layer'] })
    }
    await expect(over).toHaveCount(3)
    // Nothing of them on the map's own record, and no picture made for players: they have the map as it was.
    const m = await mapNow(page, id)
    expect(m.playerImageId).toBeUndefined()
    expect(JSON.stringify(m)).not.toContain(S)

    // Hidden on the GM's own map: gone from it, and the address says so without the name.
    await row(page, `${S} key`).getByRole('checkbox', { name: /on my map/ }).click()
    await expect(over).toHaveCount(2)
    expect(page.url()).toContain('hide=')
    expect(page.url()).not.toContain(S)
    await row(page, `${S} key`).getByRole('checkbox', { name: /on my map/ }).click()
    await expect(over).toHaveCount(3)

    // Moved with a button; the top one can't go higher.
    await expect(page.getByRole('button', { name: 'Move “Roof” up' })).toBeDisabled()
    await page.getByRole('button', { name: 'Move “Roof” down' }).click()
    await expect.poll(async () => (await list()).map((l) => l.name)).toEqual([`${S} key`, 'Roof'])

    // Two quick presses at once both count: each starts from what is saved.
    await page.evaluate(() => document.querySelectorAll<HTMLInputElement>('.picture-layer .inline-check input').forEach((b) => b.click()))
    await expect.poll(async () => (await list()).map((l) => !!l.off)).toEqual([true, true])
    await open(page, url)
    await expect(over).toHaveCount(1)
    await openLayers(page)
    await page.evaluate(() => document.querySelectorAll<HTMLInputElement>('.picture-layer .inline-check input').forEach((b) => b.click()))
    await expect.poll(async () => (await list()).some((l) => l.off)).toBe(false)

    // How solid: from the keyboard, kept when the slider is left.
    const slider = row(page, 'Roof').getByRole('slider')
    await slider.focus()
    for (let i = 0; i < 4; i++) await slider.press('ArrowLeft')
    await slider.blur()
    await expect.poll(async () => (await list()).find((l) => l.name === 'Roof')?.opacity).toBe(0.8)

    // A new name.
    const box = page.getByLabel('Name of the picture “Roof”')
    await box.fill('Slate roof')
    await box.blur()
    await expect.poll(async () => (await list()).map((l) => l.name)).toEqual([`${S} key`, 'Slate roof'])

    // Deleted: its file goes too; Undo brings both back, in the same place.
    const was = await list()
    await page.getByRole('button', { name: `Delete the picture “${S} key”` }).click()
    await expect.poll(async () => (await list()).map((l) => l.name)).toEqual(['Slate roof'])
    await expect(toast(page)).toContainText('is deleted')
    await expect.poll(() => getRecord(page, 'assets', was[0].imageId)).toBeUndefined()
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(list).toEqual(was)
    expect((await colours(page, { asset: was[0].imageId }))!.pink).toBeGreaterThan(0)

    // Through all of it: players have the map as it was.
    expect((await mapNow(page, id)).playerImageId).toBeUndefined()
    expect(pageErrors).toEqual([])
  } finally {
    await tidy()
  }
})

test('a file that is no picture never becomes a layer, and the panel says so', async ({ page, world }) => {
  test.skip(test.info().project.name !== 'laptop', 'the same on a phone')
  const { id, tidy } = await layered(page, world, 'Test layers bad file')
  try {
    await page.getByLabel('Add a picture over this map').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
    await expect(page.locator('.picture-layers').getByRole('alert')).toContainText('Use a JPEG, PNG or WebP')
    expect(await layersNow(page, world, id)).toHaveLength(2)
  } finally {
    await tidy()
  }
})

test.describe('what players get', () => {
  test.skip(({ device }) => device !== 'laptop', 'the same picture on a phone')

  test('a roof shown through its review: players have the roof and not the room under it, and no sign of the GM’s key, in player view, a joined player’s copy, the web page and on paper', async ({ page, world, context, pageErrors }) => {
    test.setTimeout(300_000)
    const { id, tidy, url } = await layered(page, world, 'Test layers shown', { visible: true })
    const COPY = 'member-testcopy'
    const tail = '@mtestcopy'
    let theirFile = ''
    try {
      // Cancel shows nothing. The review has the very picture in it, and names what stays.
      await row(page, 'Roof').locator('.vis-control').click()
      const review = page.getByRole('dialog', { name: 'Show “Roof” to players?' })
      await expect(review.locator('.map-age-look img')).toBeVisible()
      expect(await colours(page, { img: '.map-age-look img' })).toEqual(FOR_PLAYERS)
      await expect(review).toContainText(`“${S} key”`)
      await review.getByRole('button', { name: 'Cancel' }).click()
      expect((await layersNow(page, world, id)).some((l) => l.players)).toBe(false)
      expect((await mapNow(page, id)).playerImageId).toBeUndefined()
      await page.waitForTimeout(600)
      await showRoof(page)
      await expect(toast(page)).toContainText('Players see “Roof” on this map.')

      // One picture for players, with nothing about the layers on the map's record or in the file's own.
      const m = await mapNow(page, id)
      const layers = await layersNow(page, world, id)
      expect(m.playerImageId).toBeTruthy()
      expect(await colours(page, { asset: m.playerImageId! })).toEqual(FOR_PLAYERS)
      expect(await colours(page, { asset: m.imageId }), 'the check itself finds the room').toMatchObject({ blue: 0.04 })
      expect(JSON.stringify(m)).not.toContain(S)
      for (const l of layers) {
        expect(JSON.stringify(m)).not.toContain(l.id)
        expect(JSON.stringify(m)).not.toContain(l.imageId)
      }

      // Player view.
      await setView(page, world, 'player')
      await open(page, url)
      const pictures = page.locator('.leaflet-map img.leaflet-image-layer')
      await expect(pictures).toHaveCount(1)
      expect(await colours(page, { img: '.leaflet-map img.leaflet-image-layer' })).toEqual(FOR_PLAYERS)
      const html = () => page.evaluate(() => document.documentElement.outerHTML)
      for (const no of [S, 'Roof', ...layers.flatMap((l) => [l.id, l.imageId])]) expect(await html(), no).not.toContain(no)
      await setView(page, world, 'gm')

      // On paper: the players' copy, and the GM's own with every layer.
      await open(page, `/w/${world.slug}/print/m/${id}?copy=players`)
      await expect(page.locator('.print-map-picture img')).toHaveCount(1)
      expect(await colours(page, { img: '.print-map-picture img' })).toEqual(FOR_PLAYERS)
      for (const no of [S, 'Roof']) expect(await page.locator('.print-map').innerHTML(), no).not.toContain(no)
      await open(page, `/w/${world.slug}/print/m/${id}`)
      await expect(page.locator('.print-map-picture img')).toHaveCount(3)

      // The one web page: every picture in the file is looked at, and its words are searched.
      await open(page, `/w/${world.slug}/settings?tab=data&at=one-file`)
      const panel = page.locator('#settings-one-file')
      await panel.getByRole('radio', { name: /^Players’ copy/ }).check()
      await panel.getByRole('checkbox', { name: /Include pictures/ }).check()
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), panel.getByRole('button', { name: 'Save as one file' }).click()])
      const path = test.info().outputPath('readers.html')
      await download.saveAs(path)
      const file = readFileSync(path, 'utf8')
      for (const no of [S, m.imageId, ...layers.flatMap((l) => [l.id, l.imageId])]) expect(file, no).not.toContain(no)
      const reader = await context.newPage()
      await reader.goto(pathToFileURL(path).href)
      const inFile = await reader.locator('.map-view', { hasText: 'Test layers shown' }).locator('.map-canvas > img').evaluateAll((l) => l.map((i) => (i as HTMLImageElement).src))
      expect(inFile).toHaveLength(1)
      expect(await colours(reader, { url: inFile[0] })).toEqual(FOR_PLAYERS)
      const every = [...new Set(file.match(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/g) ?? [])].filter((u) => !u.startsWith('data:image/svg'))
      expect(every.length).toBeGreaterThan(1)
      for (const u of every) expect((await colours(reader, { url: u }))!.pink, 'the GM’s key in a picture of the file').toBeLessThan(0.02)
      await reader.close()

      // A joined player's copy, as the server sends a map: the players' picture in the place of the map's own
      // (player_view: data - 'drawing' - 'fog' - 'playerImageId'), one file, no gmScreen.
      await offline(page)
      theirFile = await page.evaluate(
        async ({ id, tail, COPY }) => {
          const db = await new Promise<IDBDatabase>((ok) => ((r) => (r.onsuccess = () => ok(r.result)))(indexedDB.open('ttrpg-campaign-manager')))
          const a = await new Promise<{ id: string; blob: Blob; mime: string; size: number; createdAt: number }>((ok) => ((r) => (r.onsuccess = () => ok(r.result)))(db.transaction('assets').objectStore('assets').get(id)))
          const blob = new Blob([await a.blob.arrayBuffer()], { type: a.blob.type })
          const t = db.transaction('assets', 'readwrite')
          t.objectStore('assets').put({ id: a.id + tail, worldId: COPY, name: 'Picture', tags: [], mime: a.mime, size: a.size, visibility: 'players', createdAt: a.createdAt, blob })
          await new Promise((ok) => (t.oncomplete = ok))
          db.close()
          return a.id + tail
        },
        { id: m.playerImageId!, tail, COPY },
      )
      const { gmScreen: _g, cloud: _c, showing: _s, partyFields: _p, ...base } = (await getRecord(page, 'worlds', world.id))!
      const { drawing: _d, fog: _f, playerImageId: _i, ...plain } = m
      await putBack(page, 'worlds', [[COPY, { ...base, id: COPY, shared: { memberOf: 'testcopy', fetchedAt: Date.now(), me: 'u-sam', members: [{ userId: 'u-sam', name: 'Sam', role: 'player' }], claims: [], notes: [], questions: [] } } as Row]])
      await putBack(page, 'maps', [[id + tail, { ...plain, id: id + tail, worldId: COPY, imageId: theirFile } as Row]])
      await open(page, `/w/${COPY}/maps/${id + tail}`)
      await expect(pictures).toHaveCount(1)
      expect(await colours(page, { img: '.leaflet-map img.leaflet-image-layer' })).toEqual(FOR_PLAYERS)
      for (const no of [S, 'Roof', 'Pictures over the map']) expect(await html(), no).not.toContain(no)
      expect(pageErrors).toEqual([])
    } finally {
      await putBack(page, 'maps', [[id + tail, null]])
      await putBack(page, 'worlds', [[COPY, null]])
      if (theirFile) await putBack(page, 'assets', [[theirFile, null]])
      await tidy()
    }
  })

  test('the live map and the table screen: a roof shown while the map is up covers the room there, and the room says nothing of the GM’s layers', async ({ page, world }) => {
    test.setTimeout(240_000)
    const gm = await fakeRealtime(page)
    const { id, tidy, url } = await layered(page, world, 'Test layers live', { visible: true, cloud: true })
    const tv = await page.context().newPage()
    const up = async () => ((await getRecord(page, 'worlds', world.id))!.showing as { assetId?: string } | undefined)?.assetId
    try {
      await (await mapTool(page, 'Show this map (live)')).click()
      await expect(page.locator('.map-live-chip')).toBeVisible()
      await expect.poll(() => [...gm.joined]).toContain(`realtime:table:${world.id}`)
      // Up as players have it: the map itself, room and all, and none of the GM's own layers.
      expect(await up()).toBe((await mapNow(page, id)).imageId)
      await open(tv, `/screen/${world.slug}`)
      const seen = () => colours(tv, { img: '.live-map img.live-picture' })
      await expect(tv.locator('.live-map .live-picture')).toBeVisible()
      await expect.poll(async () => (await seen())?.blue).toBeGreaterThan(0.02)
      expect((await seen())!.pink).toBe(0)

      // The roof goes on while it is up: what is shown follows by itself.
      await openLayers(page)
      await showRoof(page)
      await expect.poll(async () => (await up()) === (await mapNow(page, id)).playerImageId).toBe(true)
      await expect.poll(seen, { timeout: 20_000 }).toEqual(FOR_PLAYERS)
      const all = await tv.evaluate(() => document.documentElement.outerHTML)
      for (const no of [S, 'Roof', ...(await layersNow(page, world, id)).flatMap((l) => [l.id, l.imageId])]) expect(all, no).not.toContain(no)

      // Made half see-through (which shows the room through it, so it asks): the same file, painted again, reaches the screen.
      await openLayers(page)
      const slider = row(page, 'Roof').getByRole('slider')
      await slider.focus()
      for (let i = 0; i < 10; i++) await slider.press('ArrowLeft')
      await slider.blur()
      const review = page.getByRole('dialog', { name: 'Change how solid “Roof” is?' })
      await review.getByRole('button', { name: 'Change it' }).click()
      await expect.poll(async () => (await seen())?.red, { timeout: 20_000 }).toBeLessThan(0.02)
      expect((await seen())!.pink).toBe(0)

      // Everything said in the live rooms, and every picture in it.
      await page.waitForTimeout(1500)
      const said = JSON.stringify(gm.sent)
      for (const no of [S, 'Roof', 'pictureLayers', ...(await layersNow(page, world, id)).flatMap((l) => [l.id, l.imageId])]) expect(said, no).not.toContain(no)
      for (const u of new Set(said.match(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g) ?? [])) expect((await colours(page, { url: u }))!.pink).toBe(0)
      await page.goto(url)
      await page.getByRole('button', { name: 'Stop showing' }).first().click()
      await expect.poll(up).toBeUndefined()
    } finally {
      await tv.close()
      await tidy()
    }
  })

  test('taking the roof off asks first, with the picture that comes out; hidden or deleted, players have the map again, and Undo covers it', async ({ page, world }) => {
    test.setTimeout(180_000)
    const { id, tidy } = await layered(page, world, 'Test layers off', { visible: true })
    try {
      await showRoof(page)
      const theirs = async () => (await mapNow(page, id)).playerImageId
      await expect.poll(theirs).toBeTruthy()
      // Hide: the review warns, and has the room in its picture.
      // (within half a second of the press that showed it, it would count as the same press: src/onePress.ts)
      await page.waitForTimeout(600)
      await row(page, 'Roof').locator('.vis-control').click()
      const review = page.getByRole('dialog', { name: 'Take “Roof” off what players see?' })
      await expect(review).toContainText('Whatever this layer covers shows again.')
      await expect(review.locator('.map-age-look img')).toBeVisible()
      expect((await colours(page, { img: '.map-age-look img' }))!.blue).toBeGreaterThan(0.02)
      await review.getByRole('button', { name: 'Cancel' }).click()
      expect(await theirs()).toBeTruthy()
      // (as above)
      await page.waitForTimeout(600)
      await row(page, 'Roof').locator('.vis-control').click()
      await review.getByRole('button', { name: 'Take it off' }).click()
      await expect.poll(theirs).toBeUndefined()
      await toast(page).getByRole('button', { name: 'Undo' }).click()
      await expect.poll(theirs).toBeTruthy()
      expect(await colours(page, { asset: (await theirs())! })).toEqual(FOR_PLAYERS)

      // Moving the GM's own key past it changes nothing players have, so nothing is asked.
      await page.getByRole('button', { name: 'Move “Roof” down' }).click()
      await expect.poll(async () => (await layersNow(page, world, id)).map((l) => l.name)).toEqual([`${S} key`, 'Roof'])
      await expect(page.getByRole('dialog')).toHaveCount(0)

      // Deleted: the same question; Undo has it over the room again.
      await page.getByRole('button', { name: 'Delete the picture “Roof”' }).click()
      await page.getByRole('dialog', { name: 'Delete “Roof”?' }).getByRole('button', { name: 'Delete the layer' }).click()
      await expect.poll(theirs).toBeUndefined()
      await expect(toast(page)).toContainText('is deleted')
      await toast(page).getByRole('button', { name: 'Undo' }).click()
      await expect.poll(theirs).toBeTruthy()
      expect(await colours(page, { asset: (await theirs())! })).toEqual(FOR_PLAYERS)
    } finally {
      await tidy()
    }
  })

  test('Export a file: the GM’s copy has every layer the map shows, the players’ only the shown ones, and neither what a roof covers; drawn on or not', async ({ page, world }) => {
    test.setTimeout(240_000)
    const { id, tidy, url } = await layered(page, world, 'Test layers export', { visible: true })
    let n = 0
    const png = async (copy: 'Players’ copy' | 'Your copy', size?: string) => {
      await mapSide(page, 'Build')
      await page.getByRole('button', { name: /^Export/ }).first().click()
      await page.getByRole('button', { name: 'Export a file…' }).or(page.getByRole('menuitem', { name: 'Export a file…' })).click()
      const box = page.getByRole('dialog', { name: 'Export map' })
      // (their copy is the one picked when the box opens)
      await expect(box.getByRole('button', { name: 'Players’ copy' })).toHaveAttribute('aria-pressed', 'true')
      await box.getByRole('button', { name: copy }).click()
      if (size) await box.getByRole('combobox').selectOption({ label: size })
      if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/export-box-${copy === 'Your copy' ? 'gm' : 'players'}.png` })
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), box.getByRole('button', { name: 'Download' }).click()])
      await expect(box).toHaveCount(0)
      const path = test.info().outputPath(`${copy === 'Your copy' ? 'gm' : 'players'}-${Date.now()}.png`)
      await file.saveAs(path)
      if (process.env.SHOTS_DIR) await file.saveAs(`${process.env.SHOTS_DIR}/exported-${copy === 'Your copy' ? 'gm' : 'players'}${n++}.png`)
      const bytes = readFileSync(path)
      return { name: file.suggestedFilename(), bytes: bytes.toString('latin1'), seen: (await colours(page, { url: `data:image/png;base64,${bytes.toString('base64')}` }))! }
    }
    try {
      // Nothing shown yet: theirs is the map as it was, room and all; the GM's has the roof and the key.
      expect((await png('Players’ copy')).seen).toMatchObject({ blue: 0.04, red: 0, pink: 0 })
      const mine = await png('Your copy')
      expect(mine.name).toContain('GM')
      expect(mine.seen).toMatchObject({ blue: 0, red: 0.1, pink: 0.04 })

      await openLayers(page)
      await showRoof(page)
      const theirs = await png('Players’ copy')
      expect(theirs.name).toBe('Test_layers_export.png')
      expect(theirs.seen).toEqual(FOR_PLAYERS)
      // At any size the roof lies where it does on the map, over the room.
      expect((await png('Players’ copy', '2 times as big')).seen).toEqual(FOR_PLAYERS)
      for (const no of [S, 'Roof', ...(await layersNow(page, world, id)).flatMap((l) => [l.id, l.imageId])]) expect(theirs.bytes, no).not.toContain(no)
      expect((await png('Your copy')).seen).toMatchObject({ blue: 0, red: 0.1, pink: 0.04 })

      // A layer hidden on the GM's own map is off the GM's copy; the roof stays on theirs, hidden for the GM or not.
      await openLayers(page)
      for (const name of [`${S} key`, 'Roof']) await row(page, name).getByRole('checkbox', { name: /on my map/ }).click()
      expect((await png('Your copy')).seen).toMatchObject({ blue: 0.04, red: 0, pink: 0 })
      expect((await png('Players’ copy')).seen).toEqual(FOR_PLAYERS)

      // The same once the map has been drawn on.
      const { width, height, imageId } = (await mapNow(page, id)) as MapRow & { width: number; height: number }
      const mark = { id: 'mark', kind: 'label', text: 'Gate', at: [width * 0.2, height * 0.2], size: 40 }
      await patchRecord(page, 'maps', id, { drawing: { background: 'parchment', grid: 'none', gridSize: 70, scene: 'world', underlay: { imageId, opacity: 1 }, shapes: [mark] } })
      await open(page, url)
      expect((await png('Players’ copy')).seen).toMatchObject({ blue: 0, red: 0.1, pink: 0 })
      expect((await png('Your copy')).seen).toMatchObject({ blue: 0, red: 0.1, pink: 0.04 })
    } finally {
      await tidy()
    }
  })

  test('on an iPhone or iPad a map too big for its browser at every size is offered at the biggest that fits, picked by itself, and comes out whole', async ({ page, world }) => {
    test.setTimeout(240_000)
    const { id, tidy, url } = await layered(page, world, 'Test layers big', { visible: true })
    try {
      await showRoof(page)
      // 23.5 million dots, over the 16.7 million a canvas may have there (Chromium allows more: as on Safari, a bigger one comes out blank).
      await patchRecord(page, 'maps', id, { width: 5600, height: 4200 })
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })
        const real = HTMLCanvasElement.prototype.toBlob
        HTMLCanvasElement.prototype.toBlob = function (...a) {
          if (this.width * this.height > 16_777_216) this.getContext('2d')!.clearRect(0, 0, this.width, this.height)
          return real.apply(this, a)
        }
      })
      await open(page, url)
      await mapSide(page, 'Build')
      await page.getByRole('button', { name: /^Export/ }).first().click()
      await page.getByRole('button', { name: 'Export a file…' }).or(page.getByRole('menuitem', { name: 'Export a file…' })).click()
      const box = page.getByRole('dialog', { name: 'Export map' })
      const size = box.getByRole('combobox')
      await expect(size.locator('option:checked')).toHaveText(/the most this device can make/)
      await expect(size.locator('option:not([disabled])')).toHaveCount(1)
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), box.getByRole('button', { name: 'Download' }).click()])
      const path = test.info().outputPath('big.png')
      await file.saveAs(path)
      const bytes = readFileSync(path)
      const [w, h] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
      expect(w * h).toBeLessThanOrEqual(16_777_216)
      expect(w * h, 'and not much smaller').toBeGreaterThan(16_000_000)
      expect(await colours(page, { url: `data:image/png;base64,${bytes.toString('base64')}` })).toEqual(FOR_PLAYERS)
    } finally {
      await tidy()
    }
  })

  test('a flickering light wavers over the pictures laid on the map and over the dark, not under them', async ({ page, world }) => {
    test.setTimeout(120_000)
    const { id, tidy, url } = await layered(page, world, 'Test layers flicker', { visible: true })
    try {
      await patchRecord(page, 'maps', id, { fog: { on: true, shapes: [{ id: 'all', mode: 'reveal', points: [[0, 0], [0, 1200], [900, 1200], [900, 0]] }], light: { level: 'dark', lights: [{ id: 'l1', kind: 'torch', at: [600, 450], bright: 120, dim: 240, colour: 'forge', flicker: true }] } } })
      await open(page, url)
      await expect(page.locator('.flame-edge').first()).toBeAttached()
      await expect(page.locator('.picture-over')).toHaveCount(2)
      const top = (css: string) => page.locator(css).evaluateAll((els) => els.map((e) => Number(getComputedStyle(e).zIndex)))
      const [flames, under] = [await top('.flame-edge'), [...(await top('.picture-over')), ...(await top('.fog-layer')), ...(await top('.dark-layer'))]]
      expect(under.length).toBeGreaterThan(3)
      expect(Math.min(...flames)).toBeGreaterThan(Math.max(...under))
    } finally {
      await tidy()
    }
  })

  test('a layer that is GM only is in none of the lists of pictures to show players; the map with the roof is', async ({ page, world }) => {
    test.setTimeout(120_000)
    const { id, tidy } = await layered(page, world, 'Test layers offered', { visible: true })
    try {
      await showRoof(page)
      await open(page, `/w/${world.slug}/handouts`)
      const something = page.getByRole('button', { name: /^Show something/ })
      if (await something.isVisible()) await something.click()
      for (const tab of ['Pictures', 'Scene art']) {
        await page.getByRole('tab', { name: tab }).click()
        const found = page.locator('.show-pics .show-thumb')
        await page.getByRole('searchbox', { name: 'Find a picture' }).fill('Roof')
        await expect(found, 'the roof, shown to players').toHaveCount(1)
        await page.getByRole('searchbox', { name: 'Find a picture' }).fill(S)
        await expect(found, 'the GM’s key').toHaveCount(0)
      }
      expect((await layersNow(page, world, id)).filter((l) => !l.players)).toHaveLength(1)
    } finally {
      await tidy()
    }
  })

  test('putting back what was kept from another device never shows players a layer that is GM only now', async ({ page, world }) => {
    test.setTimeout(120_000)
    const { id, tidy } = await layered(page, world, 'Test layers bin', { visible: true })
    try {
      const now = (await getRecord(page, 'worlds', world.id))!
      const g = now.gmScreen as { pictureLayers: Record<string, Layer[]> }
      const theirs = { ...now, gmScreen: { ...g, pictureLayers: { ...g.pictureLayers, [id]: g.pictureLayers[id].map((l) => ({ ...l, name: `${l.name} (theirs)`, players: true })) } } }
      await putBack(page, 'bin', [['bin-layers', { id: 'bin-layers', worldId: world.id, kind: 'conflict', label: 'Settings from the laptop', at: Date.now(), fields: ['gmScreen'], rows: [{ table: 'worlds', rows: [theirs] }] }]])
      await open(page, `/w/${world.slug}/settings?tab=data&at=deleted`)
      await page.locator('li', { hasText: 'Settings from the laptop' }).getByRole('button', { name: 'Use this version' }).click()
      await expect.poll(async () => (await layersNow(page, world, id)).map((l) => l.name)).toEqual(['Roof (theirs)', `${S} key (theirs)`])
      expect((await layersNow(page, world, id)).some((l) => l.players)).toBe(false)
      expect((await mapNow(page, id)).playerImageId).toBeUndefined()
    } finally {
      await putBack(page, 'bin', [['bin-layers', null]])
      await tidy()
    }
  })

  test('fog is painted on the picture with the roof on it, and drawing on the map keeps the roof over the room', async ({ page, world }) => {
    test.setTimeout(240_000)
    const { id, tidy, url } = await layered(page, world, 'Test layers fog', { visible: true })
    try {
      await showRoof(page)
      const m = await mapNow(page, id)
      const { width, height } = m as unknown as { width: number; height: number }
      // Fog with everything uncovered: the fogged picture has the roof, and neither the room nor the key.
      await patchRecord(page, 'maps', id, { fog: { on: true, shapes: [{ id: 'all', mode: 'reveal', points: [[0, 0], [0, width], [height, width], [height, 0]] }] } })
      await open(page, `/w/${world.slug}/print/m/${id}?copy=players`)
      await expect(page.locator('.print-map-picture img')).toBeVisible()
      const fogged = (await mapNow(page, id)).fog!.imageId!
      expect(await colours(page, { asset: fogged })).toMatchObject({ blue: 0, red: 0.1, pink: 0 })
      // Taken off under the fog: that picture is made again at once.
      await open(page, url)
      await openLayers(page)
      await row(page, 'Roof').locator('.vis-control').click()
      await page.getByRole('dialog').getByRole('button', { name: 'Take it off' }).click()
      await expect.poll(async () => (await colours(page, { asset: (await mapNow(page, id)).fog!.imageId! }))!.blue, { timeout: 20_000 }).toBeGreaterThan(0.02)
      // (as above)
      await page.waitForTimeout(600)
      await showRoof(page)
      await patchRecord(page, 'maps', id, { fog: undefined })

      // Draw on it: a label drawn in the builder is on the picture players have, with the roof still over the room.
      await open(page, url)
      await page.getByRole('button', { name: /Draw on it/ }).click()
      const dialog = page.getByRole('dialog', { name: 'Draw on this map' })
      await dialog.getByRole('radio', { name: /Battle map or dungeon/ }).click()
      await dialog.getByRole('button', { name: 'Start drawing' }).click()
      await page.waitForURL(/\/draw$/)
      await page.locator('.builder-tools button', { hasText: 'Label' }).click()
      await page.locator('.builder-panel').getByPlaceholder('Type, then click or drag on the map').fill('Test Gate')
      const box = (await page.locator('svg.builder-canvas').boundingBox())!
      await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.3)
      await expect.poll(async () => (await mapNow(page, id)).drawing?.shapes.length ?? 0).toBeGreaterThan(0)
      await expect(page.locator('.builder-bar')).toContainText('Saved', { timeout: 20_000 })
      await expect.poll(async () => await colours(page, { asset: (await mapNow(page, id)).playerImageId! }), { timeout: 20_000 }).toMatchObject({ blue: 0, red: 0.1, pink: 0 })
      const label = await getRecord(page, 'assets', (await mapNow(page, id)).imageId)
      expect(label).toBeTruthy()

      // The drawing comes off: the roof stays. Back again with Undo: still.
      await open(page, url)
      await page.getByRole('button', { name: 'Map settings' }).click()
      await page.getByRole('button', { name: 'Take the drawing off' }).click()
      await expect.poll(async () => (await mapNow(page, id)).drawing).toBeUndefined()
      expect(await colours(page, { asset: (await mapNow(page, id)).playerImageId! })).toEqual(FOR_PLAYERS)
      await page.locator('.undo-toast').filter({ hasText: 'The drawing is off' }).getByRole('button', { name: 'Undo' }).click()
      await expect.poll(async () => (await mapNow(page, id)).drawing?.underlay?.imageId).toBeTruthy()
      await expect.poll(async () => await colours(page, { asset: (await mapNow(page, id)).playerImageId! }), { timeout: 20_000 }).toMatchObject({ blue: 0, red: 0.1, pink: 0 })
    } finally {
      await tidy()
    }
  })

  test('a players’ picture that no longer fits its layers is painted again when the GM opens the map', async ({ page, world }) => {
    test.setTimeout(180_000)
    const { id, tidy, url } = await layered(page, world, 'Test layers stale', { visible: true })
    try {
      await showRoof(page)
      // As after two devices changed it at once: the list says the roof is shown, and no picture was made.
      await open(page, '/')
      const m = await mapNow(page, id)
      await putBack(page, 'assets', [[m.playerImageId!, null]])
      await patchRecord(page, 'maps', id, { playerImageId: undefined })
      await open(page, url)
      await expect.poll(async () => (await mapNow(page, id)).playerImageId, { timeout: 20_000 }).toBeTruthy()
      expect(await colours(page, { asset: (await mapNow(page, id)).playerImageId! })).toEqual(FOR_PLAYERS)
    } finally {
      await tidy()
    }
  })
})
