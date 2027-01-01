import { readFileSync } from 'node:fs'
import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import { layersElsewhere } from '../src/mapLayerList'
import { inside, lineDash, lineLook, lineWeight, realmNameSpot, realmWeight, smooth, snapTo, widthOf } from '../src/mapLineKinds'
import { ageAt, agesOf, timeRange, withAges } from '../src/mapTime'
import { isNewName, placePicks } from '../src/placeLink'
import type { Entity, Pin, WorldCalendar, WorldMap } from '../src/db'
import type { Drawing } from '../src/mapDrawing'
import { nameKey, paintedNames, paintedSpots, writesRealm } from '../src/paintedNames'

/**
 * The later extras for roads, realms and maps through time, on a laptop.
 *
 * Without a browser: a line's own width (kept to what can be drawn, its dashes opened out as it gets
 * wider); a bend put down by a pin goes onto it; a realm's name moves off a pin in its middle and
 * stays inside the realm; the layers of the world's other maps are offered, most used first; a map's
 * earlier pictures by date; and “What is this?” offers a realm's factions and makes one.
 *
 * In the example world: a line just drawn asks what it is and a new name makes its place; its Width
 * is kept and drawn; a click by a pin joins the line to it; a realm asks for a faction; the Layers
 * panel adds a layer from another map and renames one on every map; Export offers the map's roads
 * and realms (your copy with the ones still GM only, the players' copy without); a map with an
 * earlier picture shows it at an earlier date, to the owner only; and pins glide while Play runs.
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share
 * the world.
 */

test.skip(({ device }) => device !== 'laptop', 'drawing on a map is the same on a phone (the map screen itself is checked by screens.spec.ts)')

const pin = (over: Partial<Pin>): Pin => ({ id: 'p', worldId: 'w', mapId: 'm', label: 'A pin', kind: 'point', position: [1, 1], color: '#e0b354', visibility: 'players', note: '', ...over })

test('a line’s width: kept to what can be drawn, with its dashes opened out as it gets wider', () => {
  expect(widthOf(pin({}))).toBe(1)
  expect(widthOf(pin({ width: 1.7 }))).toBe(1.7)
  // a synced or imported pin could hold anything
  expect(widthOf(pin({ width: 99 }))).toBe(4)
  expect(widthOf(pin({ width: 0.01 }))).toBe(0.4)
  expect(widthOf(pin({ width: -3 }))).toBe(1)
  expect(widthOf(pin({ width: 'wide' as never }))).toBe(1)
  expect(widthOf(pin({ width: NaN }))).toBe(1)
  const river = lineLook('river').weight
  expect(lineWeight(pin({ line: 'river' }))).toBe(river)
  expect(lineWeight(pin({ line: 'river', width: 2.6 }))).toBeCloseTo(river * 2.6, 1)
  expect(lineWeight(pin({ line: 'river', width: 0.6 }))).toBeLessThan(river)
  // a thin trail keeps its dots as they are; a bold one spaces them out so they don't run together
  expect(lineDash(pin({ line: 'trail', width: 0.6 }))).toBe(lineLook('trail').dash)
  expect(lineDash(pin({ line: 'trail', width: 2 }))).toBe('2 14')
  expect(lineDash(pin({ line: 'river', width: 2 }))).toBeUndefined()
  expect(realmWeight(pin({}))).toBe(2.5)
  expect(realmWeight(pin({ width: 2 }))).toBe(5)
})

test('a bend put down by a pin goes onto the pin: the nearest one, and only when it is close', () => {
  const spots: [number, number][] = [[100, 100], [100, 112], [400, 400]]
  expect(snapTo([103, 101], spots, 10)).toEqual([100, 100])
  expect(snapTo([101, 109], spots, 10)).toEqual([100, 112])
  expect(snapTo([130, 130], spots, 10)).toEqual([130, 130])
  expect(snapTo([130, 130], [], 10)).toEqual([130, 130])
  // what comes back is a copy: moving the line later never moves the pin's own spot
  const got = snapTo([100, 100], spots, 10)
  expect(got).not.toBe(spots[0])
})

test('a realm’s name sits in its middle, moves off a pin that stands there, and stays inside the realm', () => {
  const square: [number, number][] = [[0, 0], [0, 400], [400, 400], [400, 0]]
  const mid = realmNameSpot(square, 'The Reach', [], 1)!
  expect(mid[0]).toBeCloseTo(200, 0)
  expect(mid[1]).toBeCloseTo(200, 0)
  // a pin far from the middle changes nothing
  expect(realmNameSpot(square, 'The Reach', [{ at: [40, 40], name: 'Far' }], 1)).toEqual(mid)
  // a town right in the middle: the name goes to a clear spot, still inside
  const town = { at: [190, 200] as [number, number], name: 'Cinderford' }
  const moved = realmNameSpot(square, 'The Reach', [town], 1)!
  expect(moved).not.toEqual(mid)
  expect(inside(moved, square)).toBe(true)
  // clear of the pin and the name over it (a pin's name is written above it)
  const clear = Math.abs(moved[1] - town.at[1]) > 9 * 8.5 || moved[0] - town.at[0] > 62 || town.at[0] - moved[0] > 13
  expect(clear).toBe(true)
  // too few points to be an outline
  expect(realmNameSpot([[0, 0], [1, 1]], 'x', [], 1)).toBeUndefined()
  // a realm crowded with pins still gets a spot inside it (inside its outline as drawn, which flows round the corners)
  const many = Array.from({ length: 30 }, (_, i) => ({ at: [(i % 6) * 70 + 20, Math.floor(i / 6) * 80 + 20] as [number, number], name: 'A long town name' }))
  expect(inside(realmNameSpot(square, 'The Reach', many, 1)!, smooth(square, true))).toBe(true)
})

test('a realm’s name keeps clear of the picture’s own names, and isn’t written when the picture writes it (17h)', () => {
  const square: [number, number][] = [[0, 0], [0, 400], [400, 400], [400, 0]]
  const mid = realmNameSpot(square, 'The Reach', [], 1)!
  // the picture writes a big name right across the middle (y down in the drawing, so 400 - 200 is the middle)
  const drawing = { shapes: [{ id: 'l1', kind: 'label', text: 'THE OLD MARCH', at: [200, 200], size: 20, color: '#000', italic: false, font: 'region' }] } as unknown as Drawing
  const moved = realmNameSpot(square, 'The Reach', paintedSpots(drawing, 400), 1)!
  expect(Math.abs(moved[0] - mid[0])).toBeGreaterThan(14)
  // a realm whose name the picture writes, or begins with a big label of it, isn't written again
  expect(writesRealm(drawing, 'The Old March')).toBe(true)
  expect(writesRealm(drawing, 'The Old March of Ardith')).toBe(true)
  expect(writesRealm(drawing, 'The Old Marches')).toBe(false)
  expect(writesRealm(drawing, 'Elsewhere')).toBe(false)
  // a GM-only label is the GM's picture only
  const secret = { shapes: [{ ...(drawing.shapes[0] as object), gm: true }] } as unknown as Drawing
  expect(writesRealm(secret, 'The Old March', false)).toBe(false)
  expect(paintedNames(secret, false).size).toBe(0)
  expect(paintedNames(drawing).has(nameKey('the old march'))).toBe(true)
})

test('the layers of the world’s other maps are offered here, most used first, and never this map’s own', () => {
  const pins = [
    pin({ id: '1', mapId: 'here', category: 'Roads' }),
    pin({ id: '2', mapId: 'a', category: 'Roads' }),
    pin({ id: '3', mapId: 'a', category: 'Sea lanes' }),
    pin({ id: '4', mapId: 'b', category: ' Sea lanes ' }),
    pin({ id: '5', mapId: 'b', category: 'Danger' }),
    pin({ id: '6', mapId: 'b' }),
  ]
  expect(layersElsewhere(pins, { a: [{ name: 'Realms' }], here: [{ name: 'Danger' }] }, 'here')).toEqual(['Sea lanes', 'Realms'])
  expect(layersElsewhere(pins, undefined, 'nowhere')).toEqual(['Roads', 'Sea lanes', 'Danger'])
  expect(layersElsewhere([], undefined, 'here')).toEqual([])
})

test('a map’s earlier pictures: the first that lasts to the day, the map’s own after the last', () => {
  const c = undefined as WorldCalendar | undefined
  const list = [
    { id: 'b', until: { year: 300 }, imageId: 'img-300' },
    { id: 'a', until: { year: 100 }, imageId: 'img-100' },
    { id: 'bad', until: { year: 'x' }, imageId: 'img-bad' },
    { id: 'none', until: { year: 50 } },
  ]
  const ages = agesOf(list, c)
  expect(ages.map((a) => a.age.id)).toEqual(['a', 'b'])
  const [first, second] = ages.map((a) => a.last)
  expect(ageAt(list, c, first - 5)?.imageId).toBe('img-100')
  expect(ageAt(list, c, first)?.imageId).toBe('img-100')
  expect(ageAt(list, c, first + 1)?.imageId).toBe('img-300')
  expect(ageAt(list, c, second + 1)).toBeUndefined()
  // a day that can't be read, or a list that isn't one, is the map's own picture
  expect(ageAt(list, c, NaN)).toBeUndefined()
  expect(ageAt('nonsense', c, 0)).toBeUndefined()
  // the bar covers the days the picture changes, even when no pin has a date
  expect(timeRange([], c)).toBeUndefined()
  const range = timeRange([], c, [], undefined, ages.map((a) => a.last + 1))!
  expect(range.lo).toBeLessThan(first)
  expect(range.hi).toBeGreaterThan(second)
  expect(withAges([{ t: first + 1, text: 'Fort Mercy is gone' }, { t: 5, text: 'A town appears' }], list, c)).toEqual([
    { t: 5, text: 'A town appears' },
    { t: first + 1, text: 'Fort Mercy is gone; The map’s picture changes' },
    { t: second + 1, text: 'The map’s picture changes' },
  ])
})

test('“What is this?” for a realm offers its factions first and makes a faction', () => {
  const e = (over: Partial<Entity>): Entity => ({ id: 'e', worldId: 'w', type: 'location', name: 'A place', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: 0, updatedAt: 0, ...over }) as Entity
  const pages = [e({ id: 'cinder', name: 'Cinderford' }), e({ id: 'guild', name: 'Ashen Guild', type: 'faction' }), e({ id: 'mayor', name: 'Mayor Cindra', type: 'npc' })]
  const maps: WorldMap[] = []
  const here = { mapId: 'here', taken: new Set<string>(), takenMaps: new Set<string>() }
  // for a pin: places only, until a name is typed
  expect(placePicks('', pages, maps, here).map((p) => p.entity?.name)).toEqual(['Cinderford'])
  // for a realm: its factions first, then the places; still never people
  const realm = { ...here, first: (x: Entity) => x.type === 'faction' }
  expect(placePicks('', pages, maps, realm).map((p) => p.entity?.name)).toEqual(['Ashen Guild', 'Cinderford'])
  // a place called the same doesn't stop a faction being made, and the other way round
  expect(isNewName('Cinderford', pages, (x) => x.type === 'faction')).toBe(true)
  expect(isNewName('ashen guild', pages, (x) => x.type === 'faction')).toBe(false)
  expect(isNewName('Ashen Guild', pages)).toBe(true)
})

type Any = Row & Record<string, unknown>
type PinRow = Row & Partial<Pin>

/** Every record of one table, read in the page. */
function rows(page: Page, table: string) {
  return page.evaluate(async (table) => {
    const req = indexedDB.open('ttrpg-campaign-manager')
    const idb: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const all: unknown[] = await new Promise((r) => {
      const g = idb.transaction(table).objectStore(table).getAll()
      g.onsuccess = () => r(g.result)
    })
    idb.close()
    return all
  }, table) as Promise<Any[]>
}
const pinsOf = async (page: Page, mapId: string) => (await rows(page, 'pins')).filter((p) => p.mapId === mapId) as PinRow[]

/** Deletes everything in these tables that wasn't there before. */
async function tidy(page: Page, before: Record<string, Set<string>>) {
  for (const [table, had] of Object.entries(before)) {
    const extra = (await rows(page, table)).filter((r) => !had.has(r.id))
    if (extra.length) await putBack(page, table, extra.map((r) => [r.id, null]))
  }
}
const snapshot = async (page: Page, tables: string[]) => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, new Set((await rows(page, t)).map((r) => r.id))] as const)))

/** Clicks the map at a spot given as fractions of its size; if a pin was in the way, tries again a little lower. */
async function clickMap(page: Page, fx: number, fy: number) {
  const box = (await page.locator('.leaflet-map').boundingBox())!
  const count = page.locator('.map-mark-strip .muted', { hasText: /^\d+ points$/ })
  const had = Number.parseInt((await count.textContent()) ?? '0')
  for (let i = 0; i < 6; i++) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * (fy + i * 0.025))
    await page.waitForTimeout(200)
    if (Number.parseInt((await count.textContent()) ?? '0') > had) return
  }
  throw new Error(`No point was added near ${fx}, ${fy}`)
}

const asked = (page: Page) => page.getByRole('dialog', { name: 'What is this?' })

test('a line just drawn asks what it is: a new name makes its place, and its Width is kept and drawn', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = await snapshot(page, ['pins', 'entities'])
  try {
    await page.getByRole('button', { name: 'Line', exact: true }).click()
    await clickMap(page, 0.4, 0.1)
    await clickMap(page, 0.5, 0.18)
    await clickMap(page, 0.6, 0.1)
    await page.getByRole('button', { name: 'Finish line' }).click()
    await expect(asked(page)).toBeVisible()
    await expect(asked(page)).toContainText('The place or map this road stands for')
    // the editor waits behind the box
    await expect(page.locator('.pin-editor')).toHaveCount(0)
    await asked(page).getByRole('textbox').fill('The Salt Road')
    await asked(page).getByRole('button', { name: '+ New place “The Salt Road”' }).click()
    await expect(asked(page)).toHaveCount(0)
    const editor = page.locator('.pin-editor')
    await expect(editor.getByRole('heading', { name: 'Edit line' })).toBeVisible()
    const made = (await pinsOf(page, map.id)).find((p) => !before.pins.has(p.id))!
    const place = (await rows(page, 'entities')).find((e) => !before.entities.has(e.id))!
    expect(place).toMatchObject({ name: 'The Salt Road', type: 'location', visibility: 'gm' })
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.entityId).toBe(place.id)
    expect(await getRecord(page, 'pins', made.id)).toMatchObject({ label: 'The Salt Road', kind: 'line', visibility: 'gm' })

    // Width: Normal to begin with; Bold is kept on the line and drawn heavier
    const width = editor.getByRole('group', { name: 'Width' })
    await expect(editor.locator('span.help[data-topic="lineWidth"]')).toBeVisible()
    await expect(width.getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'true')
    const drawn = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.leaflet-overlay-pane path')]
          .filter((p) => p.getAttribute('stroke-dasharray') === '10 7' || p.getAttribute('stroke-dasharray') === '26 18.2')
          .map((p) => Number(p.getAttribute('stroke-width'))),
      )
    const road = lineLook('road').weight
    await expect.poll(async () => (await drawn()).filter((w) => w === road).length).toBeGreaterThan(0)
    await width.getByRole('button', { name: 'Bold' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.width).toBe(2.6)
    await expect.poll(async () => (await drawn()).some((w) => Math.abs(w - road * 2.6) < 0.01)).toBe(true)
    // back to Normal takes the width off the line again
    await width.getByRole('button', { name: 'Normal' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.width).toBeUndefined()
  } finally {
    await tidy(page, before)
  }
})

test('a click by a pin joins the line to it, unless “Join to pins” is unticked', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = await snapshot(page, ['pins'])
  const town: PinRow = { id: 'test-join-town', worldId: world.id, mapId: map.id, label: 'Joinford', kind: 'point', position: [map.height * 0.9, map.width * 0.5], color: '#e0b354', visibility: 'gm', note: '' }
  await putBack(page, 'pins', [[town.id, town]])
  try {
    await open(page, `/w/${world.slug}/maps/${map.id}`)
    // where the pin stands on screen: its marker hangs above its spot
    const marker = page.locator('.leaflet-marker-icon[title*="Joinford"]')
    await expect(marker).toBeVisible()
    const spot = async () => {
      const b = (await marker.boundingBox())!
      return { x: b.x + b.width / 2, y: b.y + 36 }
    }
    const line = async (joined: boolean) => {
      await page.getByRole('button', { name: 'Line', exact: true }).click()
      const join = page.getByLabel('Join to pins')
      if ((await join.isChecked()) !== joined) await join.click()
      const at = await spot()
      // just below and beside the pin's spot: close enough to join, and clear of the marker itself
      await page.mouse.click(at.x + 7, at.y + 8)
      await page.mouse.click(at.x + 160, at.y + 60)
      await expect(page.locator('.map-mark-strip .muted', { hasText: '2 points' })).toBeVisible()
      const had = new Set((await pinsOf(page, map.id)).map((p) => p.id))
      await page.getByRole('button', { name: 'Finish line' }).click()
      await asked(page).getByRole('button', { name: 'Leave it unlinked' }).click()
      await expect(page.locator('.pin-editor')).toBeVisible()
      const made = (await pinsOf(page, map.id)).find((p) => !had.has(p.id))!
      await page.locator('.pin-editor').getByRole('button', { name: 'Close' }).click()
      return made.points![0]
    }
    expect(await line(true)).toEqual(town.position)
    // clicking the pin itself puts a bend on it too (a pin used to swallow the click)
    await page.getByRole('button', { name: 'Line', exact: true }).click()
    const tip = await spot()
    await page.mouse.click(tip.x, tip.y - 20)
    await expect(page.locator('.map-mark-strip .muted', { hasText: '1 points' })).toBeVisible()
    await page.mouse.click(tip.x + 140, tip.y + 90)
    const had = new Set((await pinsOf(page, map.id)).map((p) => p.id))
    await page.getByRole('button', { name: 'Finish line' }).click()
    await asked(page).getByRole('button', { name: 'Leave it unlinked' }).click()
    await expect(page.locator('.pin-editor')).toBeVisible()
    expect((await pinsOf(page, map.id)).find((p) => !had.has(p.id))!.points![0]).toEqual(town.position)
    // reshaping has the same tick box
    await page.locator('.pin-editor').getByRole('button', { name: 'Reshape' }).click()
    await expect(page.locator('.pin-editor').getByLabel('Join to pins')).toBeChecked()
    await page.locator('.pin-editor').getByRole('button', { name: 'Close' }).click()
    const loose = await line(false)
    expect(loose).not.toEqual(town.position)
    expect(Math.hypot(loose[0] - town.position![0], loose[1] - town.position![1])).toBeGreaterThan(1)
  } finally {
    await page.evaluate(() => localStorage.removeItem('atlas.joinToPins'))
    await tidy(page, before)
  }
})

test('a region asks what it is, a new name makes a faction, and its editor links a page with the one page picker', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = await snapshot(page, ['pins', 'entities'])
  try {
    await page.getByRole('button', { name: /Region/ }).click()
    await clickMap(page, 0.25, 0.75)
    await clickMap(page, 0.4, 0.7)
    await clickMap(page, 0.4, 0.9)
    await clickMap(page, 0.25, 0.9)
    await page.getByRole('button', { name: 'Finish region' }).click()
    await expect(asked(page)).toContainText('The place or map this region stands for')
    // a region can be someone's realm: a new faction is offered beside a new place
    await asked(page).getByRole('textbox').fill('The Ash Wardens')
    await expect(asked(page).getByRole('button', { name: '+ New place “The Ash Wardens”' })).toBeVisible()
    await asked(page).getByRole('button', { name: /^\+ New faction “The Ash Wardens”/ }).click()
    const editor = page.locator('.pin-editor')
    await expect(editor.getByRole('heading', { name: 'Edit realm' })).toBeVisible()
    const drawn = (await pinsOf(page, map.id)).find((p) => !before.pins.has(p.id))!
    const wardens = (await rows(page, 'entities')).find((e) => !before.entities.has(e.id))!
    expect(wardens).toMatchObject({ name: 'The Ash Wardens', type: 'faction', visibility: 'gm' })
    expect(await getRecord(page, 'pins', drawn.id)).toMatchObject({ kind: 'region', line: 'border', category: 'Realms', label: 'The Ash Wardens', entityId: wardens.id, visibility: 'gm' })
    await expect(editor.getByLabel('Draw it as a realm')).toBeChecked()
    // unlinked in the one page picker (17f)
    await editor.getByRole('combobox', { name: 'Linked page' }).click()
    await editor.getByRole('button', { name: 'Clear' }).click()
    // its outline takes a width too
    await editor.getByRole('group', { name: 'Width' }).getByRole('button', { name: 'Thick' }).click()
    const made = (await pinsOf(page, map.id)).find((p) => !before.pins.has(p.id))!
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.width).toBe(1.7)
    // the name is written at a spot of its own, inside the realm
    await expect(page.locator('.leaflet-tooltip.realm-name')).toContainText('The Ash Wardens')

    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.entityId).toBeUndefined()
    // and linked again by typing a name: the pick links the page
    await editor.getByRole('combobox', { name: 'Linked page' }).fill('Ash Wardens')
    await editor.getByRole('listbox').getByRole('button', { name: /The Ash Wardens/ }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.entityId).toBe(wardens.id)
    // (the name it was given stays: only a “New …” name gives way to the page's)
    await expect(page.locator('.leaflet-tooltip.realm-name')).toContainText('The Ash Wardens')
  } finally {
    await tidy(page, before)
  }
})

test('the Layers panel adds a layer from another map, and renames one on every map', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  const other = world.dump.maps.find((m) => m.id !== map.id)!
  const w = `/w/${world.slug}`
  await open(page, `${w}/maps/${map.id}`)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  const before = await snapshot(page, ['pins'])
  const road = (await pinsOf(page, map.id)).find((p) => p.kind === 'line')!
  const there = { worldId: world.id, mapId: other.id, kind: 'point', color: '#e0b354', visibility: 'gm', note: '' }
  await putBack(page, 'pins', [
    ['test-layer-a', { ...there, id: 'test-layer-a', label: 'A wreck', position: [10, 10], category: 'Sea lanes' }],
    ['test-layer-b', { ...there, id: 'test-layer-b', label: 'A far road', position: [20, 20], category: 'Roads' }],
  ])
  try {
    await open(page, `${w}/maps/${map.id}`)
    await page.getByRole('button', { name: 'Layers', exact: true }).click()
    const panel = page.locator('.map-layers')
    // what the other map has and this one doesn't; "Roads" is here already
    await expect(panel.locator('span.help[data-topic="layersElsewhere"]')).toBeVisible()
    await expect(panel.locator('.layers-elsewhere').getByRole('button', { name: '+ Roads' })).toHaveCount(0)
    await panel.locator('.layers-elsewhere').getByRole('button', { name: '+ Sea lanes' }).click()
    await expect(panel.getByRole('textbox', { name: 'Name of the layer “Sea lanes”' })).toBeVisible()
    await expect(panel.locator('.layers-elsewhere').getByRole('button', { name: '+ Sea lanes' })).toHaveCount(0)

    // renaming "Roads" here offers the same on the other map, where a pin is on a layer of that name
    const name = panel.getByRole('textbox', { name: 'Name of the layer “Roads”' })
    await name.fill('Highways')
    await name.blur()
    await expect.poll(async () => (await getRecord(page, 'pins', road.id))?.category).toBe('Highways')
    expect((await getRecord(page, 'pins', 'test-layer-b'))?.category).toBe('Roads')
    // the panel asks, and waits for an answer
    const ask = panel.locator('.layers-also')
    await expect(ask).toContainText('One other map has a layer “Roads”')
    await ask.getByRole('button', { name: 'Rename it there too' }).click()
    await expect(ask).toHaveCount(0)
    await expect.poll(async () => (await getRecord(page, 'pins', 'test-layer-b'))?.category).toBe('Highways')
    expect((await getRecord(page, 'pins', 'test-layer-a'))?.category).toBe('Sea lanes')
    // Undo puts the other map's layer back, and leaves this map's new name alone
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', 'test-layer-b'))?.category).toBe('Roads')
    expect((await getRecord(page, 'pins', road.id))?.category).toBe('Highways')
  } finally {
    await putBack(page, 'pins', [[road.id, road]])
    await tidy(page, before)
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

/** Export or print › Export a file…, on the map's toolbar. */
async function exportBox(page: Page) {
  await page.getByRole('button', { name: /Export or print/ }).click()
  await page.getByRole('menuitem', { name: /Export a file/ }).click()
}

test('Export offers the map’s roads and realms: your copy with the ones still GM only, the players’ copy without', async ({ page, world }) => {
  // three full-size pictures are drawn, saved and read back
  test.setTimeout(150_000)
  const map = world.map('The Ashenreach')
  const w = `/w/${world.slug}`
  await open(page, `${w}/maps/${map.id}`)
  const before = await snapshot(page, ['pins'])
  const base = { worldId: world.id, mapId: map.id, note: '' }
  const [H, W] = [map.height as number, map.width as number]
  await putBack(page, 'pins', [
    ['test-export-secret', { ...base, id: 'test-export-secret', label: 'Smugglers’ run', kind: 'line', line: 'river', width: 2.6, color: '#ff00ff', points: [[H * 0.2, W * 0.1], [H * 0.5, W * 0.5], [H * 0.8, W * 0.9]], visibility: 'gm', category: 'Cult hideouts' }],
    ['test-export-realm', { ...base, id: 'test-export-realm', label: 'The Reach', kind: 'region', line: 'border', color: '#5bc0de', points: [[H * 0.3, W * 0.3], [H * 0.3, W * 0.7], [H * 0.7, W * 0.7], [H * 0.7, W * 0.3]], visibility: 'players', category: 'Realms' }],
  ])
  try {
    await open(page, `${w}/maps/${map.id}`)
    await exportBox(page)
    const dialog = page.getByRole('dialog', { name: 'Export map' })
    const tick = dialog.getByLabel(/Roads, rivers, borders and realms/)
    await expect(tick).toBeChecked()
    // the example's own road and the realm are the players'; the smugglers' run is not
    await expect(dialog).toContainText('2 of 3: only what players can see')
    await dialog.getByRole('button', { name: 'Your copy' }).click()
    await expect(dialog).toContainText('3, as the map shows them now')

    const save = async () => {
      const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download' }).click()])
      const path = test.info().outputPath(`${Date.now()}-${download.suggestedFilename()}`)
      await download.saveAs(path)
      return path
    }
    // The picture itself: the bold magenta line is on your copy and on no other.
    // (the file goes into the page as one base64 string: a list of its bytes takes a slow machine most of a minute)
    const magenta = (path: string) =>
      page.evaluate(async (b64) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
        const c = document.createElement('canvas')
        c.width = img.width
        c.height = img.height
        const g = c.getContext('2d')!
        g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height).data
        let n = 0
        for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] < 40 && d[i + 2] > 240) n++
        return n
      }, readFileSync(path).toString('base64'))
    const mine = await save()
    expect(mine).toContain('_GM_')
    expect(await magenta(mine)).toBeGreaterThan(200)

    await exportBox(page)
    const theirs = await save()
    expect(await magenta(theirs)).toBe(0)

    // unticked, nothing is drawn over the picture, on your copy either
    await exportBox(page)
    await dialog.getByRole('button', { name: 'Your copy' }).click()
    await tick.click()
    expect(await magenta(await save())).toBe(0)
  } finally {
    await tidy(page, before)
  }
})

/** Gives the Ashenreach an earlier picture (another map's, up to 200 years before today) and hands back what to undo it with. */
async function withEarlierPicture(page: Page, world: { id: string; slug: string; map: (name: string) => { id: string }; dump: { maps: { id: string; imageId?: string }[] } }) {
  const map = world.map('The Ashenreach')
  const other = world.dump.maps.find((m) => m.id !== map.id && m.imageId)!
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const worldBefore = (await getRecord(page, 'worlds', world.id))!
  const today = (worldBefore.calendar as { today?: { year: number } }).today!.year
  const gmScreen = (worldBefore.gmScreen ?? { pages: [], rolls: [] }) as Record<string, unknown>
  await putBack(page, 'worlds', [[world.id, { ...worldBefore, gmScreen: { ...gmScreen, mapAges: { [map.id]: [{ id: 'age-1', until: { year: today - 200 }, imageId: other.imageId }] } } }]])
  return { map, today, worldBefore }
}
/** What the map's picture looks like: a few of its pixels (its address is a new one on every visit, so that says nothing). */
const picture = async (page: Page) => {
  const img = page.locator('.leaflet-map img.leaflet-image-layer').first()
  await expect(img).toBeVisible()
  return img.evaluate(async (el: HTMLImageElement) => {
    if (!el.complete || !el.naturalWidth) await new Promise((r) => el.addEventListener('load', r, { once: true }))
    const c = document.createElement('canvas')
    c.width = c.height = 12
    const g = c.getContext('2d')!
    g.drawImage(el, 0, 0, 12, 12)
    return `${el.naturalWidth}x${el.naturalHeight}:${[...g.getImageData(0, 0, 12, 12).data].join(',')}`
  })
}

test('a map with an earlier picture shows it at an earlier date; Map settings lists it and takes it off with Undo', async ({ page, world }) => {
  test.setTimeout(120_000)
  const w = `/w/${world.slug}`
  const { map, today, worldBefore } = await withEarlierPicture(page, world as never)
  try {
    await open(page, `${w}/maps/${map.id}`)
    const now = await picture(page)
    // the bar knows the day the picture changes
    const jump = page.locator('.map-time').getByRole('combobox', { name: 'Jump to a date' })
    await expect(jump.locator('option', { hasText: 'The map’s picture changes' })).toHaveCount(1)
    // well before it: the earlier picture; after it: the map's own again
    await open(page, `${w}/maps/${map.id}?at=${today - 300}`)
    await expect.poll(() => picture(page)).not.toBe(now)
    await open(page, `${w}/maps/${map.id}?at=${today - 100}`)
    await expect.poll(() => picture(page)).toBe(now)

    // Map settings lists it, with its date and its help
    await page.getByRole('button', { name: 'Map settings' }).click()
    const ages = page.locator('.map-ages')
    await expect(ages).toContainText('Earlier pictures')
    await expect(ages.locator('span.help[data-topic="mapAges"]')).toBeVisible()
    await expect(ages.locator('.map-age')).toHaveCount(1)
    await expect(ages.getByRole('spinbutton', { name: 'The map looked like this up to: year' })).toHaveValue(String(today - 200))
    await expect(ages.getByRole('button', { name: 'Upload that picture…' })).toBeDisabled()
    // taking it off the map, and Undo
    await ages.getByRole('button', { name: /^Remove the picture up to/ }).click()
    await expect(ages.locator('.map-age')).toHaveCount(0)
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect(ages.locator('.map-age')).toHaveCount(1)
  } finally {
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('pins glide while Play runs; a player gets today’s picture at every date', async ({ page, world }) => {
  test.setTimeout(120_000)
  const w = `/w/${world.slug}`
  const { map, today, worldBefore } = await withEarlierPicture(page, world as never)
  try {
    await open(page, `${w}/maps/${map.id}?at=${today - 300}`)
    const body = page.locator('.map-body')
    await expect(body).not.toHaveClass(/gliding/)
    await page.locator('.map-time').getByRole('button', { name: 'Play' }).click()
    await expect(body).toHaveClass(/gliding/)
    await page.locator('.map-time').getByRole('button', { name: 'Stop' }).click()
    await expect(body).not.toHaveClass(/gliding/)

    // A player gets today's picture at every date, and nothing says there is another
    await setView(page, world, 'player')
    await open(page, `${w}/maps/${map.id}`)
    const theirs = await picture(page)
    await open(page, `${w}/maps/${map.id}?at=${today - 300}`)
    await page.waitForTimeout(600)
    expect(await picture(page)).toBe(theirs)
    expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain('picture changes')
  } finally {
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('the layers row waits behind the Layers tool on a phone, and comes back while a layer is hidden (17j)', async ({ page, world }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, `/w/${world.slug}/maps/${world.map('Vael Ardith').id}`)
  const row = page.getByRole('navigation', { name: 'Layers' })
  await expect(page.locator('.leaflet-container')).toBeVisible()
  await expect(row).toBeHidden()
  await page.locator('.layers-toggle').click()
  await expect(page.locator('.map-layers h2', { hasText: 'Layers' })).toBeVisible()
  await page.getByRole('checkbox', { name: 'Show “Realms”' }).click()
  await expect(page.getByRole('checkbox', { name: 'Show “Realms”' })).not.toBeChecked()
  await expect(row).toBeVisible()
})

test('Number rooms: with Pin picked, click after click puts down the next number of the key, and the first one switches the key on (17c)', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = await snapshot(page, ['pins'])
  const mapBefore = (await getRecord(page, 'maps', map.id)) as Row
  try {
    expect(mapBefore.numbers).toBeFalsy()
    await page.locator('.map-tools').getByRole('button', { name: 'Pin', exact: true }).click()
    await page.getByLabel('Number rooms').check()
    const b = (await page.locator('.leaflet-map').boundingBox())!
    await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.75)
    await expect(page.getByText(/Room \d+ is on the map, and the map is numbered with a key/)).toBeVisible()
    await page.mouse.click(b.x + b.width * 0.6, b.y + b.height * 0.75)
    await expect.poll(async () => (await pinsOf(page, map.id)).filter((p) => !before.pins.has(p.id)).length).toBe(2)
    const made = (await pinsOf(page, map.id)).filter((p) => !before.pins.has(p.id)) as (PinRow & { number?: number })[]
    const nos = made.map((p) => p.number!).sort((a, b) => a - b)
    expect(nos[1]).toBe(nos[0] + 1)
    for (const p of made) expect(p).toMatchObject({ label: `Room ${p.number}`, visibility: 'gm', kind: 'point' })
    expect(((await getRecord(page, 'maps', map.id)) as Row).numbers).toBe(true)
    // no box asked what each one is, and the Pin tool is still picked
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.map-tools').getByRole('button', { name: 'Pin', exact: true })).toHaveClass(/on/)
  } finally {
    await tidy(page, before)
    await putBack(page, 'maps', [[map.id, mapBefore]])
  }
})
