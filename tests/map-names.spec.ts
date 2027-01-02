import { readFileSync } from 'node:fs'
import { expect, mapTool, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'
import { writtenOn } from '../src/paintedNames'
import type { WorldMap } from '../src/db'

/**
 * A place's name shows once on a map (the owner's question 24, MAPSBUILD-4): where the drawn picture writes
 * a name itself, the pin of that name has no tag beside it. On the map for the GM, in the player view, on
 * the players' screen and in the world saved as one web page. The players' side never takes a hint from
 * what only the GM can read: a GM-only label, a label under the fog, or one on a map their copy paints
 * without its labels leaves the tag where it was.
 *
 * Each test puts back what it changed (straight in the database).
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type Shape = NonNullable<WorldMap['drawing']>['shapes'][number]
const label = (text: string, at: [number, number], more: Record<string, unknown> = {}) => ({ id: `test-label-${text}`, kind: 'label', text, at, size: 20, font: 'place', ...more }) as unknown as Shape
const box = (x0: number, y0: number, x1: number, y1: number) => ({ id: 'test-box', mode: 'reveal' as const, points: [[y0, x0], [y0, x1], [y1, x1], [y1, x0]] as [number, number][] })

test('which names the picture is said to write: all of them for the GM, and for players only what they can read', ({ device }) => {
  expect(device).toBe('laptop')
  const shapes = [label('The Old Mill', [200, 900]), label('Greyfen', [800, 100]), label('Secret Vault', [220, 800], { gm: true }), label('The Regency', [500, 500], { font: 'region' })]
  const map = (more: Record<string, unknown> = {}, drawing: Record<string, unknown> = {}) => ({ height: 1000, drawing: { version: 1, shapes, ...drawing }, ...more }) as unknown as WorldMap
  const said = (m: WorldMap, gm: boolean) => ['Old Mill', ' the old  mill ', 'Greyfen', 'Secret Vault', 'Old', ''].map((n) => writtenOn(m, gm)(n))

  expect(said(map(), true)).toEqual([true, true, true, true, false, false])
  // a GM-only label is never taken for one players can read
  expect(said(map(), false)).toEqual([true, true, true, false, false, false])
  // a big region name counts for the realm whose name it begins, and for nothing else
  expect(writtenOn(map(), true)('The Regency of Ardith', true)).toBe(true)
  expect(writtenOn(map(), true)('The Regency of Ardith')).toBe(false)
  // “Tally’s Cut” is “Tally's Cut”, whichever apostrophe either was typed with
  expect(writtenOn({ height: 1000, drawing: { version: 1, shapes: [label('Tally’s Cut', [500, 500])] } } as unknown as WorldMap, true)("Tally's Cut")).toBe(true)
  // the Labels layer hidden in the builder: the picture has none
  expect(said(map({}, { hidden: ['labels'] }), true)).not.toContain(true)
  expect(writtenOn({ height: 1000 } as WorldMap, true)('Greyfen')).toBe(false)

  // under the fog: only the label wholly out of it (the mill, at the foot of the map), and nothing changes for the GM
  const fog = { on: true, shapes: [box(0, 0, 500, 300)] }
  expect(said(map({ fog }), false)).toEqual([true, true, false, false, false, false])
  expect(said(map({ fog }), true)).toEqual([true, true, true, true, false, false])
  // half a name out of the fog is not a name that can be read
  expect(said(map({ fog: { on: true, shapes: [box(0, 0, 200, 300)] } }), false)).not.toContain(true)
  // a dim or dark map, and one with a secret room still on it: their picture may not have the name, so the tag stays
  for (const level of ['dim', 'dark']) expect(said(map({ fog: { on: true, shapes: [box(0, 0, 1000, 1000)], light: { level } } }), false)).not.toContain(true)
  expect(said(map({}, { rooms: [{ id: 'r', points: [], gm: true }] }), false)).not.toContain(true)
  expect(said(map({}, { rooms: [{ id: 'r', points: [], gm: true }] }), true)).toContain(true)
})

const MAP = 'The Ashenreach'
/** Pins at the names the map writes: one in the picture, one only the GM's picture has, one in neither. */
async function plant(page: Page, world: World) {
  // (the test world's own list leaves the drawings out: read the map as it is kept)
  const map = (await getRecord(page, 'maps', world.map(MAP).id)) as unknown as WorldMap & Row
  const base = { worldId: world.id, mapId: map.id, note: '', color: '#3a6fd8', kind: 'point', visibility: 'players' }
  const rows: Row[] = [
    { ...base, id: 'test-name-fort', label: 'Fort Mercy', position: [500, 300] },
    { ...base, id: 'test-name-vault', label: 'Test Silent Vault', position: [500, 700] },
    { ...base, id: 'test-name-ferry', label: 'Test Long Ferry at the Edge of the Reach', position: [300, 1100] },
  ]
  const wasMap = (await patchRecord(page, 'maps', map.id, {
    fog: undefined,
    drawing: { ...map.drawing!, shapes: [...map.drawing!.shapes, label('Test Silent Vault', [700, 640], { gm: true })] },
  }))!
  await putBack(page, 'pins', rows.map((r) => [r.id, r]))
  return async () => {
    await open(page, '/')
    await putBack(page, 'pins', rows.map((r) => [r.id, null]))
    await putBack(page, 'maps', [[wasMap.id, wasMap]])
  }
}
const tags = (page: Page, name: string) => page.locator('.leaflet-tooltip.pin-name', { hasText: name })

test('a pin whose name the picture writes has no tag, though pointing at it says it, and other pins keep theirs', async ({ page, world, pageErrors }) => {
  await open(page, `/w/${world.slug}`)
  const undo = await plant(page, world)
  try {
    await open(page, `/w/${world.slug}/maps/${world.map(MAP).id}`)
    await expect(tags(page, 'Test Long Ferry')).toHaveCount(1)
    await expect(tags(page, 'Fort Mercy')).toHaveCount(0)
    // the GM's picture has this one too
    await expect(tags(page, 'Test Silent Vault')).toHaveCount(0)
    const pin = page.locator('.leaflet-marker-icon[alt="Fort Mercy"], .leaflet-marker-icon[aria-label="Fort Mercy"], .leaflet-marker-icon[title="Fort Mercy"]')
    await expect(pin).toHaveCount(1)
    await pin.hover()
    await expect(page.locator('.leaflet-tooltip', { hasText: 'Fort Mercy' })).toHaveCount(1)
  } finally {
    await undo()
  }
  expect(pageErrors).toEqual([])
})

test('in the player view, a name only the GM’s picture writes keeps its tag, so nothing gives the label away', async ({ page, world, pageErrors }) => {
  await open(page, `/w/${world.slug}`)
  const undo = await plant(page, world)
  try {
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/maps/${world.map(MAP).id}`)
    await expect(tags(page, 'Test Long Ferry')).toHaveCount(1)
    await expect(tags(page, 'Test Silent Vault')).toHaveCount(1)
    await expect(tags(page, 'Fort Mercy')).toHaveCount(0)
  } finally {
    await undo()
  }
  expect(pageErrors).toEqual([])
})

test('the players’ screen writes a name once too', async ({ page, world }) => {
  await open(page, '/')
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  const undo = await plant(page, world)
  try {
    await open(page, `/w/${world.slug}/maps/${world.map(MAP).id}`)
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toContainText('On players’ screens')
    const tv = await page.context().newPage()
    try {
      await open(tv, `/screen/${world.slug}`)
      await expect(tags(tv, 'Test Long Ferry')).toHaveCount(1)
      await expect(tags(tv, 'Test Silent Vault')).toHaveCount(1)
      await expect(tags(tv, 'Fort Mercy')).toHaveCount(0)
      await expect(tv.locator('.live-map .leaflet-marker-icon[title="Fort Mercy"]')).toHaveCount(1)
    } finally {
      await tv.close()
    }
  } finally {
    await undo()
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('the world as one web page leaves out the tag the picture makes needless, and only that one', async ({ page, world }) => {
  test.setTimeout(240_000)
  await open(page, `/w/${world.slug}`)
  const undo = await plant(page, world)
  try {
    await open(page, `/w/${world.slug}/settings?tab=data&at=one-file`)
    const part = page.locator('#settings-one-file')
    await part.getByRole('radio', { name: /^Players’ copy/ }).check()
    await part.getByRole('checkbox', { name: /Include pictures/ }).check()
    const wait = page.waitForEvent('download', { timeout: 120_000 })
    await part.getByRole('button', { name: 'Save as one file' }).click()
    const html = readFileSync((await (await wait).path())!, 'utf8')
    const pins = [...html.matchAll(/<a [^>]*class="pin [^"]*"[^>]*>.*?<\/a>/gs)].map((m) => m[0])
    const of = (name: string) => pins.filter((p) => p.includes(`title="${name}`))
    expect(of('Fort Mercy').some((p) => p.includes('aria-label="Fort Mercy"') && !p.includes('pin-name'))).toBe(true)
    // the label only the GM can read changes nothing here
    expect(of('Test Silent Vault')).toHaveLength(1)
    expect(of('Test Silent Vault')[0]).toContain('class="pin-name"')
    expect(of('Test Long Ferry')[0]).toContain('class="pin-name"')
  } finally {
    await undo()
  }
})
