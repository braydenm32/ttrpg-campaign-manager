import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { MapAge, Pin, WorldCalendar, WorldMap } from '../src/db'
import { privateIds, publicCopy, type WorldRows } from '../src/export/publicCopy'
import { neverForPlayers, ownPictures, picturePin, picturesOn } from '../src/mapPictures'
import { dayAfter, playersPin } from '../src/mapTime'
import { shiftGmDates } from '../src/worldDate'
import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import { offline } from './lib/playerCopy'

/**
 * Earlier pictures of a map, as players get them (src/mapPictures.ts), on a laptop.
 *
 * Without a browser: a shown picture travels as a pin with no place that holds its picture and its
 * date and nothing else; one whose last day hasn't passed in the world, one on a map with fog and
 * the GM's own copy of a map never go out; and the public copy holds the shown ones alone, with a
 * secret planted in a hidden picture's note and date.
 *
 * In the example world, with a secret word in each picture's file name and in its date's note: the
 * GM shows one of two through its review (the picture is in it), the player moving the time bar gets
 * that one and never a sign of the other, a second player's copy too, the web page for readers too,
 * and hiding it, Undo, removing it and putting it back all hold.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone (the map screen itself is checked by screens.spec.ts)')

const CAL = { months: ['Frost', 'Thaw', 'Sun'].map((name) => ({ name, days: 30 })), weekdays: ['One', 'Two'], era: 'AR', today: { year: 1400, month: 1, day: 15 } } as unknown as WorldCalendar
const img = (n: number) => `e1000000-0000-4000-8000-00000000000${n}`
const S = 'SECRETMARK'
const map = (id: string, more: Partial<WorldMap> = {}) => ({ id, worldId: 'w', name: id, imageId: `${id}-own`, width: 100, height: 100, visibility: 'players', createdAt: 1, ...more }) as WorldMap
const age = (id: string, year: number, n: number, more: object = {}) => ({ id, until: { year }, imageId: img(n), ...more }) as MapAge

test('a shown earlier picture is a pin that holds its picture and its date, and nothing else', () => {
  const pin = picturePin(map('m'), age('a', 1200, 1, { note: `${S} note`, name: `${S} name`, until: { year: 1200, note: `${S} date` } }), CAL)
  expect(pin).toEqual({ id: 'a', worldId: 'w', mapId: 'm', label: '', kind: 'point', color: '#000000', visibility: 'players', picture: true, note: `![](asset:${img(1)})`, since: { year: 1201 }, until: { year: 1200 } })
  // Held back until its last day is over in the world, to the day.
  expect(dayAfter(CAL, { year: 1400, month: 1 })).toEqual({ year: 1400, month: 2, day: 1 })
  const gets = (until: MapAge['until']) => !!playersPin(picturePin(map('m'), { id: 'a', until, imageId: img(1) }, CAL), CAL)
  expect(gets({ year: 1400, month: 1, day: 14 })).toBe(true)
  expect(gets({ year: 1400, month: 1, day: 15 })).toBe(false)
  expect(gets({ year: 1400, month: 1 })).toBe(false)
  expect(gets({ year: 1400 })).toBe(false)
  expect(gets({ year: 1399 })).toBe(true)
  // Read back off the pins, defensively: not a hidden one, nor anything whose note isn't one picture.
  const back = picturesOn([pin, { ...pin, id: 'gm', visibility: 'gm' }, { ...pin, id: 'words', note: `${pin.note} and words` }, { ...pin, id: 'undated', until: undefined }, { ...pin, id: 'pin', picture: undefined }] as Pin[])
  expect(back).toEqual([{ id: 'a', until: { year: 1200 }, imageId: img(1) }])
  // One players still have that the GM's list has lost is listed again, so it can be hidden.
  expect(ownPictures([age('b', 900, 2)], [pin], CAL).map((a) => a.id)).toEqual(['b', 'a'])
  expect(ownPictures([age('a', 1200, 1)], [pin], CAL)).toHaveLength(1)
  // The clean picture under fog, the GM's copy of a map with secrets, and an upload drawn on never go.
  const never = neverForPlayers([map('plain'), map('fogged', { fog: { on: true, shapes: [] } } as never), map('hushed', { playerImageId: 'hushed-theirs' })])
  expect([...never].sort()).toEqual(['fogged-own', 'hushed-own'])
  // A month taken out of the calendar takes the dates with it.
  const moved = shiftGmDates({ pages: [], rolls: [], mapAges: { m: [{ id: 'a', until: { year: 1200, month: 2, day: 3 }, imageId: img(1) }, { id: 'b', until: { year: 1100, month: 1 }, imageId: img(2) }] } } as never, (w) => (w.month === 1 ? undefined : { ...w, month: w.month > 1 ? w.month - 1 : w.month }))
  expect(moved!.mapAges!.m.map((a) => a.until)).toEqual([{ year: 1200, month: 1, day: 3 }, { year: 1100 }])
})

test('the public copy holds the shown earlier pictures alone', () => {
  const maps = [map('m1'), map('m2', { visibility: 'gm' }), map('m3', { fog: { on: true, imageId: 'm3-fogged', shapes: [] } } as never), map('m4', { imageId: img(5), playerImageId: 'm4-theirs' })]
  const shown = (a: MapAge, m: string, stray: object = {}) => ({ ...picturePin({ id: m, worldId: 'w' }, a, CAL), ...stray }) as Pin
  const pins = [
    // (stray words on it, as nothing in the app writes them: rebuilt without them)
    shown(age('shown', 1200, 1), 'm1', { label: `${S} label`, category: `${S} layer`, revealedTo: [`${S} player`], future: `${S} later field` }),
    shown(age('hidden-map', 1200, 2), 'm2'),
    shown(age('fogged', 1200, 3), 'm3'),
    shown(age('ahead', 1500, 4), 'm1'),
    shown(age('gm-copy', 1200, 5), 'm1'),
    // (shown once and hidden since)
    shown(age('hidden-again', 1100, 7), 'm1', { visibility: 'gm' }),
    // (and taken off the map since: only its pin still names it)
    shown(age('taken-off', 1050, 8), 'm1', { visibility: 'gm' }),
  ]
  const world = { id: 'w', name: 'World', description: '', calendar: CAL, createdAt: 1, updatedAt: 1, gmScreen: { pages: [], rolls: [], mapAges: { m1: [age('shown', 1200, 1), age('unshown', 1000, 6, { note: `${S} note`, until: { year: 1000, note: `${S} date note` } })] } } }
  const all = { world, campaigns: [], entities: [], maps, pins, sessions: [], stories: [] } as unknown as WorldRows
  const { rows, left } = publicCopy(all)
  expect(rows.pins).toEqual([picturePin({ id: 'm1', worldId: 'w' }, age('shown', 1200, 1), CAL)])
  expect(JSON.stringify(rows)).not.toContain(S)
  for (const n of [2, 3, 4, 5, 6, 7, 8]) expect(JSON.stringify(rows), img(n)).not.toContain(img(n))
  // They aren't pins to whoever counts them, and an unshown one is on the list the finished file is searched for.
  expect(left.pins).toBe(0)
  for (const n of [6, 7, 8]) expect(privateIds(all, rows).has(img(n)), img(n)).toBe(true)
  expect(privateIds(all, rows).has(img(1))).toBe(false)
})

/** The map's picture as a few of its pixels (its address is a new one on every visit, so that says nothing). */
const picture = async (page: Page) => {
  const el = page.locator('.leaflet-map img.leaflet-image-layer').first()
  await expect(el).toBeVisible()
  return el.evaluate(async (img: HTMLImageElement) => {
    if (!img.complete || !img.naturalWidth) await new Promise((r) => img.addEventListener('load', r, { once: true }))
    const c = document.createElement('canvas')
    c.width = c.height = 1
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0, 1, 1)
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => Math.round(v / 64)).join()
  })
}
const BLUE = '0,0,4'

/** Two earlier pictures of the Ashenreach: red up to 300 years ago, blue up to 200, each with a secret in its file's name and beside its date. */
async function twoPictures(page: Page, world: { id: string; slug: string; map: (name: string) => { id: string } }) {
  const m = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${m.id}`)
  const before = (await getRecord(page, 'worlds', world.id))!
  const today = (before.calendar as { today?: { year: number } }).today!.year
  const files = await page.evaluate(
    async ({ worldId, S }) => {
      const make = async (colour: string) => {
        const c = document.createElement('canvas')
        c.width = c.height = 64
        const g = c.getContext('2d')!
        g.fillStyle = colour
        g.fillRect(0, 0, 64, 64)
        const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
        return { id: crypto.randomUUID(), worldId, name: `${S} ${colour}.png`, mime: 'image/png', size: blob.size, tags: [`${S} tag`], visibility: 'gm', createdAt: 1, blob }
      }
      const both = [await make('#ff0000'), await make('#0000ff')]
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = () => ok(r.result)
        r.onerror = () => no(r.error)
      })
      await new Promise<void>((ok, no) => {
        const t = db.transaction('assets', 'readwrite')
        for (const a of both) t.objectStore('assets').put(a)
        t.oncomplete = () => ok()
        t.onerror = () => no(t.error)
      })
      db.close()
      return both.map((a) => a.id)
    },
    { worldId: world.id, S },
  )
  const gm = (before.gmScreen ?? { pages: [], rolls: [] }) as Record<string, unknown>
  const list = files.map((imageId, i) => ({ id: `earlier-${i}`, until: { year: today - (i ? 200 : 300), note: `${S} date` }, imageId, note: `${S} date note` }))
  await putBack(page, 'worlds', [[world.id, { ...before, gmScreen: { ...gm, mapAges: { [m.id]: list } } } as Row]])
  const tidy = async () => {
    await putBack(page, 'worlds', [[world.id, before]])
    await putBack(page, 'pins', list.map((a) => [a.id, null]))
    await putBack(page, 'assets', files.map((id) => [id, null]))
  }
  return { m, today, files, tidy }
}

const showButton = (page: Page, year: number) => page.locator('.map-age').filter({ has: page.getByRole('button', { name: new RegExp(`^Remove the picture up to.*${year}`) }) }).locator('.vis-control')

test('the GM shows one earlier picture through its review; players get that one at its dates, and no sign of the other', async ({ page, world, context }) => {
  test.setTimeout(240_000)
  const w = `/w/${world.slug}`
  const { m, today, files, tidy } = await twoPictures(page, world as never)
  const url = `${w}/maps/${m.id}`
  try {
    // Neither shown: a player gets the map's own picture at every date.
    await setView(page, world, 'player')
    await open(page, url)
    const own = await picture(page)
    for (const back of [350, 250]) {
      await open(page, `${url}?at=${today - back}`)
      await page.waitForTimeout(500)
      expect(await picture(page)).toBe(own)
    }
    // The GM has both (red further back), and shows the later one (blue) after looking it over.
    await setView(page, world, 'gm')
    await open(page, url)
    await page.getByRole('button', { name: 'Map settings' }).click()
    await expect(page.locator('.map-age')).toHaveCount(2)
    await expect(page.locator('.map-ages span.help[data-topic="mapAgesShown"]')).toBeVisible()
    await showButton(page, today - 200).click()
    const review = page.getByRole('dialog', { name: /Reveal the map’s picture up to/ })
    await expect(review).toContainText('The whole picture, as it is here, with anything drawn or written on it')
    await expect(review.locator('.map-age-look img')).toBeVisible()
    await expect(review).not.toContainText(S)
    // Cancel shows nothing.
    await review.getByRole('button', { name: 'Cancel' }).click()
    expect(await getRecord(page, 'pins', 'earlier-1')).toBeFalsy()
    await showButton(page, today - 200).click()
    await review.getByRole('button', { name: 'Reveal to players' }).click()
    await expect(showButton(page, today - 200)).toContainText('Players can see this')
    await expect(showButton(page, today - 300)).toContainText('GM only')
    // What travels: the picture and its date. The file keeps its own GM only.
    const pin = (await getRecord(page, 'pins', 'earlier-1'))!
    expect(pin).toEqual({ id: 'earlier-1', worldId: world.id, mapId: m.id, label: '', kind: 'point', color: '#000000', visibility: 'players', picture: true, note: `![](asset:${files[1]})`, since: { year: today - 199 }, until: { year: today - 200 } })
    expect((await getRecord(page, 'assets', files[1]))!.visibility).toBe('gm')

    // The player: blue at its dates, and further back too (the red one is not theirs, and nothing says there is one).
    await setView(page, world, 'player')
    for (const [back, want] of [[250, BLUE], [350, BLUE], [100, own], [0, own]] as const) {
      await open(page, back ? `${url}?at=${today - back}` : url)
      await expect.poll(() => picture(page), { message: `${back} years back` }).toBe(want)
    }
    const jump = page.locator('.map-time').getByRole('combobox', { name: 'Jump to a date' })
    await expect(jump.locator('option', { hasText: 'The map’s picture changes' })).toHaveCount(1)
    const html = await page.evaluate(() => document.documentElement.outerHTML)
    expect(html).not.toContain(S)
    expect(html).not.toContain(files[0])
    // The carrier is no pin on their screen.
    await expect(page.locator('.leaflet-marker-icon[title=""]')).toHaveCount(0)

    // The web page for readers: the blue one is in it at its dates; no id of the red one, no file's name.
    await setView(page, world, 'gm')
    await open(page, `${w}/settings?tab=data&at=one-file`)
    const panel = page.locator('#settings-one-file')
    await panel.getByRole('radio', { name: /^Players’ copy/ }).check()
    await panel.getByRole('checkbox', { name: /Include pictures/ }).check()
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), panel.getByRole('button', { name: 'Save as one file' }).click()])
    const path = test.info().outputPath('readers.html')
    await download.saveAs(path)
    const text = readFileSync(path, 'utf8')
    expect(text).not.toContain(S)
    expect(text).not.toContain(files[0])
    expect(text).not.toContain(files[1])
    expect(text.match(/class="map-then"/g)).toHaveLength(1)
    const reader = await context.newPage()
    await reader.goto(`${pathToFileURL(path).href}`)
    const view = reader.locator('.map-view', { has: reader.locator('.map-then') })
    const id = await view.getAttribute('id')
    await reader.goto(`${pathToFileURL(path).href}#${id}`)
    const when = view.getByRole('combobox', { name: 'The map on this date' })
    const then = view.locator('.map-then')
    await expect(then).toBeHidden()
    await when.selectOption({ index: 0 })
    await expect(then).toBeVisible()
    // (under the pins and as large as the map's own picture)
    const boxes = await view.locator('.map-canvas > img').evaluateAll((l) => l.map((i) => i.getBoundingClientRect()).map((x) => [x.x, x.y, x.width, x.height].map(Math.round).join()))
    expect(boxes[0]).toBe(boxes[1])
    await expect(when.locator('option', { hasText: 'The map’s picture changes' })).toHaveCount(1)
    await reader.close()

    // Hidden again: today's picture at every date, for a player and in the readers' file. Undo shows it again.
    await open(page, url)
    await page.getByRole('button', { name: 'Map settings' }).click()
    await showButton(page, today - 200).click()
    await expect(showButton(page, today - 200)).toContainText('GM only')
    // (its pin stays, GM only: a deleted one could come back from another device, tests/map-pictures-devices.spec.ts)
    expect(await getRecord(page, 'pins', 'earlier-1')).toEqual({ ...pin, visibility: 'gm' })
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect(showButton(page, today - 200)).toContainText('Players can see this')
    // Taken off the map, players lose it with it; Undo puts both back.
    await page.getByRole('button', { name: new RegExp(`^Remove the picture up to.*${today - 200}`) }).click()
    await expect(page.locator('.map-age')).toHaveCount(1)
    // (its pin stays, GM only: a deleted one could come back from another device, tests/map-pictures-devices.spec.ts)
    expect(await getRecord(page, 'pins', 'earlier-1')).toEqual({ ...pin, visibility: 'gm' })
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect(showButton(page, today - 200)).toContainText('Players can see this')
    expect(await getRecord(page, 'pins', 'earlier-1')).toEqual(pin)
  } finally {
    await tidy()
  }
})

test('a map with fog keeps its earlier pictures back; a joined player’s own copy draws the one it was sent', async ({ page, world }) => {
  test.setTimeout(180_000)
  const { m, today, files, tidy } = await twoPictures(page, world as never)
  const url = `/w/${world.slug}/maps/${m.id}`
  const mapBefore = (await getRecord(page, 'maps', m.id))!
  const COPY = 'member-testcopy'
  const tail = '@mtestcopy'
  const pin = { ...picturePin({ id: m.id, worldId: world.id }, { id: 'earlier-1', until: { year: today - 200 }, imageId: files[1] }, undefined), since: { year: today - 199 } }
  try {
    await putBack(page, 'pins', [['earlier-1', pin as unknown as Row]])
    await putBack(page, 'maps', [[m.id, { ...mapBefore, fog: { on: true, shapes: [] } } as Row]])
    await open(page, url)
    await page.getByRole('button', { name: 'Map settings' }).click()
    // The one shown can be hidden and says it waits; the other can't be shown.
    await expect(page.locator('.map-ages')).toContainText('Players don’t have it while this map has fog')
    await expect(page.locator('.map-ages')).toContainText('It can’t be shown while this map has fog')
    await expect(page.locator('.map-ages .vis-control')).toHaveCount(1)
    await setView(page, world, 'player')
    await open(page, `${url}?at=${today - 250}`)
    await page.waitForTimeout(600)
    if (await page.locator('.leaflet-map img.leaflet-image-layer').count()) expect(await picture(page)).not.toBe(BLUE)
    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain('picture changes')
    await setView(page, world, 'gm')
    await putBack(page, 'maps', [[m.id, mapBefore]])

    // A joined player's copy, as the server sends it: every id with the copy's tail, the note as it was.
    await offline(page)
    const theirFile = await page.evaluate(
      async ({ id, tail, COPY }) => {
        const db = await new Promise<IDBDatabase>((ok) => {
          const r = indexedDB.open('ttrpg-campaign-manager')
          r.onsuccess = () => ok(r.result)
        })
        const a = await new Promise<{ id: string; blob: Blob }>((ok) => ((r) => (r.onsuccess = () => ok(r.result)))(db.transaction('assets').objectStore('assets').get(id)))
        // (their copy is a download of its own: a picture read from the device is never put in again as it was, src/keptFiles.ts)
        const blob = new Blob([await a.blob.arrayBuffer()], { type: a.blob.type })
        const t = db.transaction('assets', 'readwrite')
        t.objectStore('assets').put({ ...a, blob, id: a.id + tail, worldId: COPY, name: 'Picture', tags: [] })
        await new Promise((ok) => (t.oncomplete = ok))
        db.close()
        return a.id + tail
      },
      { id: files[1], tail, COPY },
    )
    const { gmScreen: _g, cloud: _c, showing: _s, partyFields: _p, ...base } = (await getRecord(page, 'worlds', world.id)) as Row & Record<string, unknown>
    await putBack(page, 'worlds', [[COPY, { ...base, id: COPY, shared: { memberOf: 'testcopy', fetchedAt: Date.now(), me: 'u-sam', members: [{ userId: 'u-sam', name: 'Sam', role: 'player' }], claims: [], notes: [], questions: [] } } as unknown as Row]])
    await putBack(page, 'maps', [[m.id + tail, { ...mapBefore, id: m.id + tail, worldId: COPY } as Row]])
    await putBack(page, 'pins', [['earlier-1' + tail, { ...pin, id: 'earlier-1' + tail, mapId: m.id + tail, worldId: COPY } as unknown as Row]])
    try {
      await open(page, `/w/${COPY}/maps/${m.id + tail}?at=${today - 250}`)
      await expect.poll(() => picture(page), { timeout: 20_000 }).toBe(BLUE)
      expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain(S)
    } finally {
      await putBack(page, 'pins', [['earlier-1' + tail, null]])
      await putBack(page, 'maps', [[m.id + tail, null]])
      await putBack(page, 'assets', [[theirFile, null]])
      await putBack(page, 'worlds', [[COPY, null]])
    }
  } finally {
    await putBack(page, 'maps', [[m.id, mapBefore]])
    await tidy()
  }
})

/** A picture as a small sum of its dots. */
const look = (page: Page) =>
  page
    .locator('.leaflet-map img.leaflet-image-layer')
    .first()
    .evaluate(async (img: HTMLImageElement) => {
      if (!img.complete || !img.naturalWidth) await new Promise((r) => img.addEventListener('load', r, { once: true }))
      const c = document.createElement('canvas')
      c.width = c.height = 40
      const g = c.getContext('2d')!
      g.drawImage(img, 0, 0, 40, 40)
      return [...g.getImageData(0, 0, 40, 40).data].map((v) => v >> 5).join('')
    })

test('another map’s own picture, and this map’s own, are copied: what players have stays what was looked over while that map is drawn on', async ({ page, world }) => {
  test.setTimeout(240_000)
  const w = `/w/${world.slug}`
  const m = world.map('The Ashenreach')
  await open(page, `${w}/maps`)
  const before = (await getRecord(page, 'worlds', world.id))!
  const mapBefore = (await getRecord(page, 'maps', m.id))!
  const today = (before.calendar as { today: { year: number } }).today.year
  await page.getByRole('button', { name: /Draw a new map/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('ZZ Draft')
  await dialog.getByRole('button', { name: 'Small', exact: true }).click()
  await dialog.getByRole('button', { name: 'Start drawing' }).click()
  await page.waitForURL(/\/draw$/)
  const drawUrl = page.url()
  await expect(page.locator('svg.builder-canvas')).toBeVisible()
  await page.waitForTimeout(1500)
  const draft = await page.evaluate(
    () =>
      new Promise<{ id: string; imageId: string }>((ok) => {
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = () => {
          const a = r.result.transaction('maps').objectStore('maps').getAll()
          a.onsuccess = () => {
            r.result.close()
            ok(a.result.find((x: { name: string }) => x.name === 'ZZ Draft'))
          }
        }
      }),
  )
  const url = `${w}/maps/${m.id}`
  const ages = async () => ((await getRecord(page, 'worlds', world.id))!.gmScreen as { mapAges?: Record<string, MapAge[]> }).mapAges?.[m.id] ?? []
  const pick = async (year: number, find: string, at = 0) => {
    const box = page.getByLabel('A new earlier picture lasts up to: year')
    await box.fill(String(year))
    await box.blur()
    await page.getByRole('button', { name: 'Use an existing image…' }).click()
    await page.getByLabel('Find a picture').fill(find)
    await page.locator('.image-picker-grid button').nth(at).click()
  }
  let made: string[] = []
  try {
    await open(page, url)
    await page.getByRole('button', { name: 'Map settings' }).click()
    await pick(today - 200, 'ZZ Draft')
    await expect(page.locator('.map-age')).toHaveCount(1)
    await expect.poll(async () => (await ages()).length).toBe(1)
    const [kept] = await ages()
    made = [kept.imageId]
    expect(kept.imageId).not.toBe(draft.imageId)
    expect(kept.from).toBe(draft.imageId)
    expect((await getRecord(page, 'assets', kept.imageId))!.visibility).toBe('gm')
    await page.locator('.map-age .vis-control').click()
    await page.getByRole('dialog', { name: /Reveal the map’s picture/ }).getByRole('button', { name: 'Reveal to players' }).click()
    await expect(page.locator('.map-age .vis-control')).toContainText('Players can see this')
    // Where the picture came from is the GM's: never on what travels.
    expect(JSON.stringify(await getRecord(page, 'pins', kept.id))).not.toContain(draft.imageId)

    await setView(page, world, 'player')
    await open(page, `${url}?at=${today - 250}`)
    await page.waitForTimeout(800)
    const looked = await look(page)
    await setView(page, world, 'gm')
    await page.goto(drawUrl)
    await expect(page.locator('svg.builder-canvas')).toBeVisible()
    await page.locator('.builder-tools button', { hasText: 'Land' }).first().click()
    const b = (await page.locator('svg.builder-canvas').boundingBox())!
    await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.4)
    await page.mouse.down()
    for (let i = 1; i < 12; i++) await page.mouse.move(b.x + b.width * (0.3 + i * 0.03), b.y + b.height * (0.4 + (i % 3) * 0.05), { steps: 3 })
    await page.mouse.up()
    await page.waitForTimeout(1500)
    await expect(page.locator('.builder-bar')).toContainText('Saved', { timeout: 20_000 })
    await setView(page, world, 'player')
    await open(page, url.replace(m.id, draft.id))
    await open(page, `${url}?at=${today - 250}`)
    await page.waitForTimeout(800)
    expect(await look(page), 'what players have is what was looked over').toBe(looked)
    await setView(page, world, 'gm')

    // Copied from a map that has since come to hide things (fog): not one to show, whatever its new id.
    await putBack(page, 'pins', [[kept.id, null]])
    await putBack(page, 'maps', [[draft.id, { ...(await getRecord(page, 'maps', draft.id))!, fog: { on: true, shapes: [] } } as Row]])
    await open(page, url)
    await page.getByRole('button', { name: 'Map settings' }).click()
    await expect(page.locator('.map-ages')).toContainText('This one stays yours')
    await expect(page.locator('.map-age .vis-control')).toHaveCount(0)

    // This map's own picture, “it looked like this until now”: a copy as well.
    await putBack(page, 'worlds', [[world.id, before]])
    await open(page, url)
    await page.getByRole('button', { name: 'Map settings' }).click()
    await pick(today - 10, (await getRecord(page, 'assets', mapBefore.imageId as string))!.name as string)
    await expect.poll(async () => (await ages()).length).toBe(1)
    const [own] = await ages()
    made.push(own.imageId)
    expect([own.imageId === mapBefore.imageId, own.from]).toEqual([false, mapBefore.imageId])

    // One kept before copies were made, still on a map's own file, gets its copy as it is shown.
    await putBack(page, 'worlds', [[world.id, { ...before, gmScreen: { ...(before.gmScreen as object), mapAges: { [m.id]: [{ id: 'old-one', until: { year: today - 10 }, imageId: mapBefore.imageId }] } } } as Row]])
    await open(page, url)
    await page.getByRole('button', { name: 'Map settings' }).click()
    await page.locator('.map-age .vis-control').click()
    await page.getByRole('dialog', { name: /Reveal the map’s picture/ }).getByRole('button', { name: 'Reveal to players' }).click()
    await expect(page.locator('.map-age .vis-control')).toContainText('Players can see this')
    const [old] = await ages()
    made.push(old.imageId)
    expect(old).toMatchObject({ id: 'old-one', from: mapBefore.imageId })
    expect((await getRecord(page, 'pins', 'old-one'))!.note).toBe(`![](asset:${old.imageId})`)
    expect(old.imageId).not.toBe(mapBefore.imageId)
    await putBack(page, 'pins', [['old-one', null]])
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'worlds', [[world.id, before]])
    await putBack(page, 'maps', [[draft.id, null]])
    await putBack(page, 'assets', [draft.imageId, ...made].map((id) => [id, null]))
  }
})
