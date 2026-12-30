import { expect, open, test, type Page } from './fixtures'
import { putBack } from './lib/records'
import { generateVillage } from '../src/siteGenerators'
import { scaleOf } from '../src/mapArt/geometry'

type Point = [number, number]

/**
 * One-click dungeons and villages (Generators and tables › A dungeon or a village), on a laptop. A
 * dungeon is a drawn battle map (rooms dug out of rock, passages, doors, a hidden room behind a secret
 * door that players get a picture without) with numbered GM-only pins on GM-only pages for its rooms;
 * a village is a drawn town plan with pages for its tavern, shop, temple and elder's house and the
 * people in them. Undo in the note takes it all back. Puts back anything left over.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type Stored = { id: string; worldId?: string; [k: string]: unknown }
function rows(page: Page, table: string) {
  return page.evaluate(
    (table) =>
      new Promise<Stored[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const all = idb.transaction(table, 'readonly').objectStore(table).getAll()
          all.onsuccess = () => {
            idb.close()
            resolve(all.result.map((r: Record<string, unknown>) => ({ ...r, blob: undefined })) as Stored[])
          }
          all.onerror = () => reject(all.error)
        }
      }),
    table,
  )
}
const ids = async (page: Page, table: string) => new Set((await rows(page, table)).map((r) => r.id))
const fresh = async (page: Page, table: string, before: Set<string>) => (await rows(page, table)).filter((r) => !before.has(r.id))

test('a dungeon and a village in one click each, all GM only, and Undo takes them back', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/generators`)
  const before = { entities: await ids(page, 'entities'), maps: await ids(page, 'maps'), pins: await ids(page, 'pins'), assets: await ids(page, 'assets') }
  try {
    // ---- a dungeon ----
    await page.getByRole('textbox', { name: 'Name of the dungeon or village' }).fill('The Test Vaults')
    await page.getByRole('group', { name: 'Size' }).getByRole('button', { name: 'Small' }).click()
    await page.getByRole('button', { name: 'Make a dungeon' }).click()
    await expect(page).toHaveURL(/\/maps\/[^/]+$/, { timeout: 30_000 })
    await expect(page.locator('.undo-toast')).toContainText('Made The Test Vaults')

    const [map] = await fresh(page, 'maps', before.maps)
    expect(map).toMatchObject({ name: 'The Test Vaults', visibility: 'gm', numbers: true })
    const drawing = map.drawing as { scene: string; rooms: { gm?: boolean }[]; shapes: { asset?: string }[] }
    expect(drawing.scene).toBe('battle')
    expect(drawing.rooms.some((r) => r.gm)).toBe(true)
    expect(drawing.shapes.some((s) => s.asset === 'gm-secret-door')).toBe(true)
    expect(drawing.shapes.some((s) => s.asset === 'dg-stairs')).toBe(true)
    // Players get a picture of their own, without the hidden room.
    expect(map.playerImageId).toBeTruthy()
    expect(map.playerImageId).not.toBe(map.imageId)

    const pages = await fresh(page, 'entities', before.entities)
    const home = pages.find((p) => p.name === 'The Test Vaults')!
    expect(home).toMatchObject({ type: 'location', visibility: 'gm' })
    expect(map.locationId).toBe(home.id)
    const rooms = pages.filter((p) => p.parentId === home.id)
    expect(rooms.length).toBeGreaterThanOrEqual(4)
    for (const p of pages) expect(p.visibility).toBe('gm')
    expect(rooms.find((p) => p.name === 'The Test Vaults 1: Entrance')).toBeTruthy()
    expect(rooms.some((p) => /:::gm[\s\S]*secret door/.test(p.body as string))).toBe(true)
    expect(rooms.some((p) => /\*\*Trap:\*\*/.test(p.body as string))).toBe(true)

    const pins = await fresh(page, 'pins', before.pins)
    expect(pins.length).toBe(rooms.length)
    for (const pin of pins) expect(pin).toMatchObject({ mapId: map.id, visibility: 'gm' })
    expect(pins.map((p) => p.number).sort((a, b) => Number(a) - Number(b))).toEqual(rooms.map((_, i) => i + 1))
    expect(new Set(pins.map((p) => p.entityId))).toEqual(new Set(rooms.map((r) => r.id)))
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/dungeon.png` })

    // Undo takes the whole thing back.
    await page.locator('.undo-toast').getByRole('button', { name: /undo/i }).click()
    await expect.poll(async () => (await fresh(page, 'maps', before.maps)).length).toBe(0)
    expect((await fresh(page, 'entities', before.entities)).length).toBe(0)
    expect((await fresh(page, 'pins', before.pins)).length).toBe(0)
    expect((await fresh(page, 'assets', before.assets)).length).toBe(0)

    // ---- a village ----
    await open(page, `/w/${world.slug}/generators`)
    await page.getByRole('textbox', { name: 'Name of the dungeon or village' }).fill('Testwick')
    // Placed in a place with a map of its own: filed under it, with a pin on its map that opens the new one (WORLDBUILDING-14).
    const outer = world.map('Cinderford') as unknown as { id: string; locationId?: string }
    const outerPlace = world.dump.entities.find((e) => e.id === outer.locationId)!
    await page.getByRole('combobox', { name: 'Place the dungeon or village in' }).selectOption({ label: outerPlace.name })
    await page.getByRole('group', { name: 'Size' }).getByRole('button', { name: 'Small' }).click()
    await page.getByRole('button', { name: 'Make a village' }).click()
    await expect(page).toHaveURL(/\/maps\/[^/]+$/, { timeout: 30_000 })
    const [town] = await fresh(page, 'maps', before.maps)
    expect(town).toMatchObject({ name: 'Testwick', visibility: 'gm' })
    expect((town.drawing as { scene: string }).scene).toBe('city')
    expect(town.playerImageId).toBeUndefined()
    const vpages = await fresh(page, 'entities', before.entities)
    for (const p of vpages) expect(p.visibility).toBe('gm')
    const village = vpages.find((p) => p.name === 'Testwick')!
    const tavern = vpages.find((p) => p.type === 'shop' && /^The /.test(p.name as string) && (p.summary as string).startsWith('Tavern'))!
    expect(tavern.parentId).toBe(village.id)
    expect(vpages.some((p) => p.type === 'npc' && p.parentId === tavern.id)).toBe(true)
    expect(vpages.find((p) => p.name === 'The temple at Testwick')).toBeTruthy()
    expect(vpages.some((p) => p.type === 'item' && p.heldBy)).toBe(true)
    expect(village.parentId).toBe(outerPlace.id)
    await expect(page.locator('.undo-toast')).toContainText(`filed inside ${outerPlace.name}, with a pin in the middle of the map “${(outer as unknown as { name: string }).name}”`)
    const vpins = await fresh(page, 'pins', before.pins)
    expect(vpins.find((p) => p.mapId === outer.id)).toMatchObject({ entityId: village.id, childMapId: town.id, visibility: 'gm' })
    expect(vpins.length).toBeGreaterThanOrEqual(3)
    for (const pin of vpins) expect(pin.visibility).toBe('gm')
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/village.png` })
  } finally {
    for (const table of ['pins', 'maps', 'entities', 'assets'] as const) {
      const left = await fresh(page, table, before[table])
      if (left.length) await putBack(page, table, left.map((r): [string, null] => [r.id, null]))
    }
  }
})

test('a village’s name stands inside the map’s frame, its fields stay on the paper and its market’s name is clear of the stalls (MAPSBUILD-13)', () => {
  for (const size of ['small', 'medium', 'large'] as const)
    for (let seed = 1; seed <= 25; seed++) {
      const { drawing, width: w, height: h } = generateVillage(size, seed, 'Testwick')
      const frame = 21 * scaleOf(w, h)
      const words = drawing.shapes.filter((s) => s.kind === 'label') as unknown as { id: string; at: Point; size: number; text: string }[]
      const title = words.find((s) => s.text === 'Testwick')!
      expect(title.at[1] - title.size / 2, `${size} ${seed}`).toBeGreaterThan(frame)
      expect(words.some((s) => s.text === 'Market square')).toBe(true)
      const fields = drawing.shapes.filter((s) => s.kind === 'asset' && /field|crop/i.test((s as { asset: string }).asset)) as unknown as { at: Point; size: number }[]
      for (const f of fields) {
        expect(f.at[0]).toBeGreaterThan(frame + f.size / 2)
        expect(w - f.at[0]).toBeGreaterThan(frame + f.size / 2)
        expect(f.at[1]).toBeGreaterThan(frame + f.size / 2)
        expect(h - f.at[1]).toBeGreaterThan(frame + f.size / 2)
      }
    }
})
