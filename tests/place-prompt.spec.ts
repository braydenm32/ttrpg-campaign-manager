import { expect, open, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import { isNewName, mapKindUnder, pinLink, placePicks } from '../src/placeLink'
import type { Entity, Pin, WorldMap } from '../src/db'

/**
 * “What is here?” (src/placePrompt.tsx, sums in src/placeLink.ts), on a laptop: the box that opens
 * when a pin is put down on a map, or one town is placed on a world map in the map builder.
 *
 * Without a browser: what the box offers for the text typed (places first, a place with its own
 * map once, what's on this map already last, other pages only by name), when a name is a new one,
 * and what a pin takes from a pick.
 *
 * In the example world: a pin put down asks what it is; picking a place links the pin to its page
 * and names it; a new name makes the place (kept from players, inside the place the map shows);
 * “and draw its map” makes the place and goes to draw a map tied to it; “Just a pin” leaves it
 * plain; with “Ask this each time” unticked the editor opens straight away, and its “Find or make
 * its place…” opens the box again. In the map builder a town clicked onto a world map asks the same
 * and becomes something to click; a mountain doesn't ask.
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share
 * the world.
 */

test.skip(({ device }) => device !== 'laptop', 'the box is the same on a phone (its buttons are sized for one in src/placePrompt.css)')

const page_ = (over: Partial<Entity>): Entity => ({ id: 'e', worldId: 'w', type: 'location', name: 'A place', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: 0, updatedAt: 0, ...over }) as Entity
const map_ = (over: Partial<WorldMap>): WorldMap => ({ id: 'm', worldId: 'w', name: 'A map', imageId: 'i', width: 100, height: 100, visibility: 'gm', createdAt: 0, ...over })

test('what the box offers: places first, a place with its map once, what is here already last until a name is typed', () => {
  const pages = [
    page_({ id: 'cinder', name: 'Cinderford' }),
    page_({ id: 'ash', name: 'The Ashenreach' }),
    page_({ id: 'inn', name: 'The Cinder Cup', type: 'shop' }),
    page_({ id: 'mayor', name: 'Mayor Cindra', type: 'npc' }),
    page_({ id: 'guild', name: 'Ashen Guild', type: 'faction' }),
  ]
  const maps = [map_({ id: 'here', name: 'The continent' }), map_({ id: 'm-cinder', name: 'Cinderford streets', locationId: 'cinder' }), map_({ id: 'm-crypt', name: 'The Cinder Crypt' })]
  const here = { mapId: 'here', taken: new Set(['ash']), takenMaps: new Set<string>() }
  const names = (text: string) => placePicks(text, pages, maps, here).map((p) => `${p.entity?.name ?? ''}|${p.map?.name ?? ''}${p.taken ? '|taken' : ''}`)

  // nothing typed: the places (a shop is one), then a map no place has; never this map, never people
  expect(names('')).toEqual(['Cinderford|Cinderford streets', 'The Cinder Cup|', '|The Cinder Crypt', 'The Ashenreach||taken'])
  // a name: everything that fits, the best fit first, places before other pages before maps
  expect(names('cind')).toEqual(['Cinderford|Cinderford streets', 'The Cinder Cup|', 'Mayor Cindra|', '|The Cinder Crypt'])
  // accents and capitals don't matter; a word inside counts
  expect(names('ASHEN')).toEqual(['Ashen Guild|', 'The Ashenreach||taken'])
  // the name itself comes first even when it's on this map already
  expect(names('the ashenreach')).toEqual(['The Ashenreach||taken'])
  expect(names('the')).toEqual(['The Cinder Cup|', 'The Ashenreach||taken', '|The Cinder Crypt'])
  expect(names('zzz')).toEqual([])
  // no more than asked for
  expect(placePicks('', pages, maps, here, 2)).toHaveLength(2)
})

test('a name is new when no place has it, and a pin takes its name, page and map from a pick', () => {
  const cinder = page_({ id: 'cinder', name: 'Cinderford' })
  const mayor = page_({ id: 'mayor', name: 'Greywater', type: 'npc' })
  expect(isNewName('', [cinder])).toBe(false)
  expect(isNewName(' cinderford ', [cinder])).toBe(false)
  expect(isNewName('Cinder', [cinder])).toBe(true)
  // a person called Greywater doesn't stop a place being made with that name
  expect(isNewName('Greywater', [cinder, mayor])).toBe(true)

  const own = map_({ id: 'm1', name: 'Cinderford streets', locationId: 'cinder' })
  const other = map_({ id: 'm2', name: 'The Crypt' })
  // the place's own map opens from the pin anyway, so it isn't written on the pin
  expect(pinLink({ entity: cinder, map: own })).toEqual({ label: 'Cinderford', entityId: 'cinder' })
  expect(pinLink({ entity: cinder, map: other })).toEqual({ label: 'Cinderford', entityId: 'cinder', childMapId: 'm2' })
  expect(pinLink({ map: other })).toEqual({ label: 'The Crypt', childMapId: 'm2' })
  // a name given by hand stays; "New pin" and the like give way
  expect(pinLink({ entity: cinder }, 'The old ford')).toEqual({ entityId: 'cinder' })
  expect(pinLink({ entity: cinder }, 'New pin')).toEqual({ label: 'Cinderford', entityId: 'cinder' })

  // a map drawn for something on a world map starts as a town; on a town or battle map, as a battle map
  expect(mapKindUnder({})).toBe('town')
  expect(mapKindUnder({ drawing: { scene: 'world' } } as WorldMap)).toBe('town')
  expect(mapKindUnder({ drawing: { scene: 'city' } } as WorldMap)).toBe('battle')
  expect(mapKindUnder({ drawing: { scene: 'battle' } } as WorldMap)).toBe('battle')
})

type Any = Row & Record<string, unknown>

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
const pinsOf = async (page: Page, mapId: string) => (await rows(page, 'pins')).filter((p) => p.mapId === mapId) as (Any & Partial<Pin>)[]

/** Deletes everything in these tables that wasn't there before. */
async function tidy(page: Page, before: Record<string, Set<string>>) {
  for (const [table, had] of Object.entries(before)) {
    const extra = (await rows(page, table)).filter((r) => !had.has(r.id))
    if (extra.length) await putBack(page, table, extra.map((r) => [r.id, null]))
  }
}
const snapshot = async (page: Page, tables: string[]) => Object.fromEntries(await Promise.all(tables.map(async (t) => [t, new Set((await rows(page, t)).map((r) => r.id))] as const)))

const box = (page: Page) => page.getByRole('dialog', { name: 'What is here?' })

/** Clicks the Pin tool, then an empty spot of the map. */
async function putPin(page: Page, fx = 0.5, fy = 0.12) {
  await page.getByRole('button', { name: 'Pin', exact: true }).click()
  const b = (await page.locator('.leaflet-map').boundingBox())!
  await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy)
}

test('a pin put down asks what is here; picking a place names the pin and links its page', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  const place = world.page('Cinderford')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = await snapshot(page, ['pins', 'entities'])
  try {
    await putPin(page)
    await expect(box(page)).toBeVisible()
    // its "?" shows, beside the box's one label
    await expect(box(page).locator('span.help[data-topic="placePrompt"]')).toBeVisible()
    // the editor waits behind the box
    await expect(page.locator('.pin-editor')).toHaveCount(0)
    // places are offered before anything is typed
    await expect(box(page).locator('.place-picks li').first()).toBeVisible()

    await box(page).getByRole('textbox').fill('cinderf')
    // the best fit is first, and it says the place is on this map already (a second pin for it is allowed)
    const row = box(page).locator('.place-picks li').first()
    await expect(row.locator('.place-name')).toHaveText('Cinderford')
    await expect(row).toContainText('Place')
    await expect(row).toContainText('already on this map')
    await row.locator('.place-pick').click()
    await expect(box(page)).toHaveCount(0)
    // then the editor, as before, to say who sees it and the rest
    await expect(page.locator('.pin-editor').getByRole('heading', { name: 'Edit pin' })).toBeVisible()
    const made = (await pinsOf(page, map.id)).find((p) => !before.pins.has(p.id))!
    expect(made).toMatchObject({ label: 'Cinderford', entityId: place.id, visibility: 'gm', kind: 'point' })
    // nothing new was made
    expect((await rows(page, 'entities')).length).toBe(before.entities.size)
  } finally {
    await tidy(page, before)
  }
})

test('a new name makes the place, kept from players, inside the place the map shows', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = await snapshot(page, ['pins', 'entities'])
  try {
    await putPin(page)
    await box(page).getByRole('textbox').fill('Test Hollowmere')
    await expect(box(page)).toContainText('Nothing has that name yet')
    await box(page).getByRole('button', { name: '+ New place “Test Hollowmere”' }).click()
    await expect(box(page)).toHaveCount(0)
    await expect.poll(async () => (await rows(page, 'entities')).filter((e) => !before.entities.has(e.id)).length).toBe(1)
    const made = (await rows(page, 'entities')).find((e) => !before.entities.has(e.id))!
    expect(made).toMatchObject({ name: 'Test Hollowmere', type: 'location', visibility: 'gm' })
    // a town on a region's map is in that region (when the map says which place it shows)
    if (map.locationId) expect(made.parentId).toBe(map.locationId)
    else expect(made.parentId).toBeUndefined()
    await expect.poll(async () => (await pinsOf(page, map.id)).find((p) => !before.pins.has(p.id))?.entityId).toBe(made.id)
    expect((await pinsOf(page, map.id)).find((p) => !before.pins.has(p.id))?.label).toBe('Test Hollowmere')
    await expect(page.locator('.pin-editor').getByRole('link', { name: 'Open “Test Hollowmere”' })).toBeVisible()
  } finally {
    await tidy(page, before)
  }
})

test('“and draw its map” makes the place and goes to draw a map tied to it', async ({ page, world }) => {
  test.setTimeout(90_000)
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = await snapshot(page, ['pins', 'entities', 'maps', 'assets'])
  try {
    await putPin(page)
    await box(page).getByRole('textbox').fill('Test Emberwick')
    await box(page).getByRole('button', { name: '+ New place, and draw its map' }).click()
    // the usual "Draw a new map" box, already named, starting as a town
    const draw = page.getByRole('dialog', { name: 'Draw a new map' })
    await expect(draw.getByLabel('Name')).toHaveValue('Test Emberwick')
    await expect(draw.getByRole('radio', { name: /Town or city/ })).toHaveAttribute('aria-checked', 'true')
    await expect(draw).toContainText('It opens from the pin on “The Ashenreach”')
    await draw.getByRole('button', { name: 'Small', exact: true }).click()
    await draw.getByRole('button', { name: 'Start drawing' }).click()
    await page.waitForURL(/\/draw$/, { timeout: 60_000 })
    await expect(page.locator('svg.builder-canvas')).toBeVisible()

    const place = (await rows(page, 'entities')).find((e) => !before.entities.has(e.id))!
    const drawn = (await rows(page, 'maps')).find((m) => !before.maps.has(m.id))!
    expect(place).toMatchObject({ name: 'Test Emberwick', type: 'location', visibility: 'gm' })
    // the map shows the place, so the place's page and the pin both open it
    expect(drawn).toMatchObject({ name: 'Test Emberwick', locationId: place.id, visibility: 'gm' })
    expect((drawn.drawing as { scene?: string }).scene).toBe('city')
    expect(page.url()).toContain(`/maps/${drawn.id}/draw`)
    const made = (await pinsOf(page, map.id)).find((p) => !before.pins.has(p.id))!
    expect(made).toMatchObject({ label: 'Test Emberwick', entityId: place.id })

    // back on the first map, the pin opens the new one
    await open(page, `/w/${world.slug}/maps/${map.id}?pin=${made.id}`)
    await expect(page.locator('.map-panel')).toContainText('Test Emberwick')
  } finally {
    await tidy(page, before)
  }
})

test('“Just a pin” leaves it plain; unticked, the box stays away until the editor’s tick turns it back on', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = await snapshot(page, ['pins', 'entities'])
  try {
    await putPin(page)
    await box(page).getByRole('button', { name: 'Just a pin' }).click()
    const editor = page.locator('.pin-editor')
    await expect(editor.getByRole('heading', { name: 'Edit pin' })).toBeVisible()
    const first = (await pinsOf(page, map.id)).find((p) => !before.pins.has(p.id))!
    expect(first.entityId).toBeUndefined()
    expect(first.label).toBe('New pin')
    await editor.getByRole('button', { name: 'Done' }).click()

    // told not to ask: the next pin goes straight to its editor
    await putPin(page, 0.56, 0.16)
    await box(page).getByLabel('Ask this each time').click()
    await box(page).getByRole('button', { name: 'Just a pin' }).click()
    await editor.getByRole('button', { name: 'Done' }).click()
    await putPin(page, 0.44, 0.16)
    await expect(editor.getByRole('heading', { name: 'Edit pin' })).toBeVisible()
    await expect(box(page)).toHaveCount(0)

    // the editor's tick turns asking back on (17f: the editor links a page with the one page picker)
    await editor.getByLabel('Ask what a new pin stands for when it goes down').click()
    await expect(editor.getByLabel('Ask what a new pin stands for when it goes down')).toHaveCount(0)
    await editor.getByRole('button', { name: 'Done' }).click()
    await putPin(page, 0.5, 0.3)
    await expect(box(page)).toBeVisible()
    await expect(box(page).getByLabel('Ask this each time')).toBeChecked()
    // Escape closes it, and takes back the pin just put down
    await page.keyboard.press('Escape')
    await expect(box(page)).toHaveCount(0)
    expect((await pinsOf(page, map.id)).filter((p) => !before.pins.has(p.id))).toHaveLength(3)
  } finally {
    await page.evaluate(() => localStorage.removeItem('atlas.askOnPlace'))
    await tidy(page, before)
  }
})

test('× on “What is here?” takes the pin just put down off again, and so does Escape; a pin put down off the picture is refused', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  const before = await snapshot(page, ['pins', 'entities'])
  try {
    await putPin(page)
    await expect(box(page)).toBeVisible()
    expect((await pinsOf(page, map.id)).filter((p) => !before.pins.has(p.id))).toHaveLength(1)
    await box(page).getByRole('button', { name: 'Close' }).click()
    await expect(box(page)).toHaveCount(0)
    await expect(page.locator('.pin-editor')).toHaveCount(0)
    await expect.poll(async () => (await pinsOf(page, map.id)).filter((p) => !before.pins.has(p.id)).length).toBe(0)
    await putPin(page, 0.52, 0.14)
    await expect(box(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(box(page)).toHaveCount(0)
    await expect.poll(async () => (await pinsOf(page, map.id)).filter((p) => !before.pins.has(p.id)).length).toBe(0)
    // the dark margin round the picture takes no pin
    await page.getByRole('button', { name: 'Pin', exact: true }).click()
    // (zoomed out a step, so there is margin round the picture to click)
    await page.locator('.leaflet-control-zoom-out').click()
    await page.locator('.leaflet-control-zoom-out').click()
    await page.waitForTimeout(400)
    const pic = (await page.locator('.leaflet-image-layer').first().boundingBox())!
    const room = (await page.locator('.leaflet-map').boundingBox())!
    const at = { x: pic.x + pic.width / 2, y: pic.y + pic.height / 2 }
    if (pic.y + pic.height + 20 < room.y + room.height) at.y = pic.y + pic.height + 12
    else if (pic.x > room.x + 60) at.x = pic.x - 12
    else at.x = pic.x + pic.width + 12
    expect(at.x < pic.x || at.x > pic.x + pic.width || at.y > pic.y + pic.height).toBe(true)
    await page.mouse.click(at.x, at.y)
    await expect(page.getByText('A pin goes on the map itself')).toBeVisible()
    await expect(box(page)).toHaveCount(0)
    expect((await pinsOf(page, map.id)).filter((p) => !before.pins.has(p.id))).toHaveLength(0)
  } finally {
    await tidy(page, before)
  }
})

test('in the map builder a town clicked onto a world map asks what it is and becomes something to click; a mountain does not ask', async ({ page, world }) => {
  test.setTimeout(120_000)
  const place = world.page('Cinderford')
  await open(page, `/w/${world.slug}/maps`)
  const before = await snapshot(page, ['pins', 'entities', 'maps', 'assets'])
  try {
    await page.getByRole('button', { name: /Draw a new map/ }).click()
    const draw = page.getByRole('dialog', { name: 'Draw a new map' })
    await draw.getByLabel('Name').fill('Test Realm (place box)')
    await draw.getByLabel('Start with').selectOption('land')
    await draw.getByRole('button', { name: 'Small', exact: true }).click()
    await draw.getByRole('button', { name: 'Start drawing' }).click()
    await page.waitForURL(/\/draw$/, { timeout: 60_000 })
    const canvas = page.locator('svg.builder-canvas')
    await expect(canvas).toBeVisible()
    const drawn = (await rows(page, 'maps')).find((m) => !before.maps.has(m.id))!
    const at = async (x: number, y: number) =>
      canvas.evaluate(
        (svg: SVGSVGElement, [x, y]) => {
          const pt = svg.createSVGPoint()
          pt.x = x
          pt.y = y
          const s = pt.matrixTransform(svg.getScreenCTM()!)
          return { x: s.x, y: s.y }
        },
        [x, y],
      )
    const panel = page.locator('.builder-panel')
    await page.locator('.builder-tools button', { hasText: 'Place' }).click()

    // a mountain is scenery: no question
    await panel.getByLabel('Find a piece').fill('mountain')
    await panel.locator('.stamp-grid button').first().click()
    const m = await at(400, 300)
    await page.mouse.click(m.x, m.y)
    await expect.poll(async () => (((await getRecord(page, 'maps', drawn.id))?.drawing as { shapes: unknown[] } | undefined)?.shapes ?? []).length, { timeout: 20_000 }).toBe(1)
    await expect(box(page)).toHaveCount(0)

    // a town stands for a place
    await panel.getByLabel('Find a piece').fill('town')
    await panel.locator('.stamp-grid button').first().click()
    const t = await at(900, 600)
    await page.mouse.click(t.x, t.y)
    await expect(box(page)).toBeVisible()
    await box(page).getByRole('textbox').fill('Cinderford')
    await box(page).locator('.place-picks li', { hasText: 'Cinderford' }).first().locator('.place-pick').click()
    await expect(box(page)).toHaveCount(0)
    await expect(page.locator('.undo-toast')).toContainText('“Cinderford” is linked')
    await expect.poll(async () => (await pinsOf(page, drawn.id)).length).toBe(1)
    const link = (await pinsOf(page, drawn.id))[0]
    expect(link).toMatchObject({ label: 'Cinderford', entityId: place.id, kind: 'region', visibility: 'gm' })
    // the link belongs to the piece just placed, and outlasts the save that follows
    const shapes = () => getRecord(page, 'maps', drawn.id).then((r) => (r?.drawing as { shapes: { id: string }[] }).shapes)
    await expect.poll(async () => (await shapes()).length, { timeout: 20_000 }).toBe(2)
    expect((await shapes()).map((s) => s.id)).toContain(link.pieceId)
    await expect(page.locator('.builder-bar')).toContainText('Saved', { timeout: 20_000 })
    expect(await pinsOf(page, drawn.id)).toHaveLength(1)
  } finally {
    await tidy(page, before)
  }
})
