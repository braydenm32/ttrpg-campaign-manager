import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { expect, open, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'

/**
 * Foundry VTT import (World settings › Data and backups › Import pages), on a laptop. The world in
 * tests/data/foundry-world is a real Foundry 12 world's layout, made with the LevelDB Foundry uses
 * (tests/data/foundry-world-make.mjs): one collection packed into a table with a deletion after it,
 * the rest in logs. Picked as a .zip it brings journals as pages (in their folders' kinds, a secret
 * passage and a page kept from players GM only, a link to another journal a page link, a roll a roll
 * button), the scene as a map with its picture, squares and its notes as pins on the right pages at
 * the right spots, the actor as an NPC and the table as a random table, everything GM only, and
 * nothing deleted in Foundry. An "Export Data" scene whose picture wasn't picked says so, and comes
 * in once the picture is added. An older world's .db file reads the same. Each test puts back what
 * it changed.
 */

interface Stored {
  id: string
  worldId?: string
  name?: string
  [k: string]: unknown
}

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

const forget = async (page: Page, table: string, ids: string[]) => {
  if (ids.length) await putBack(page, table, ids.map((id): [string, null] => [id, null]))
}

const DIR = join(import.meta.dirname, 'data', 'foundry-world')
/** The test world as a .zip, the way a GM would zip their world's folder. */
function worldZip(leaveOut: RegExp = /^$/) {
  const files: Record<string, Uint8Array> = {}
  const walk = (d: string, rel: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n)
      const r = `${rel}/${n}`
      if (statSync(p).isDirectory()) walk(p, r)
      else if (!leaveOut.test(r)) files[`foundry-test${r}`] = new Uint8Array(readFileSync(p))
    }
  }
  walk(DIR, '')
  return Buffer.from(zipSync(files))
}

const importArea = (page: Page) => page.locator('#settings-import')
const foundry = (page: Page) => importArea(page).locator('.row', { hasText: 'Foundry VTT' }).locator('input[type=file]').first()

async function tidy(page: Page, worldId: string, prefix: string) {
  const maps = (await rows(page, 'maps')).filter((m) => m.worldId === worldId && m.name?.startsWith(prefix))
  const mapIds = new Set(maps.map((m) => m.id))
  await forget(page, 'pins', (await rows(page, 'pins')).filter((p) => mapIds.has(p.mapId as string)).map((p) => p.id))
  await forget(page, 'assets', maps.map((m) => m.imageId as string))
  await forget(page, 'maps', [...mapIds])
  await forget(page, 'entities', (await rows(page, 'entities')).filter((e) => e.worldId === worldId && e.name?.startsWith(prefix)).map((e) => e.id))
  // (what an undone import put in Recently deleted too, or the next test finds two of it)
  await forget(page, 'bin', (await rows(page, 'bin')).filter((b) => b.worldId === worldId && String(b.label).startsWith(prefix)).map((b) => b.id))
}

test('a Foundry world’s folder brings its journals, scene, actor and table', async ({ page, world }) => {
  try {
    await open(page, `/w/${world.slug}/settings?tab=data`)
    await foundry(page).setInputFiles({ name: 'foundry-test.zip', mimeType: 'application/zip', buffer: worldZip() })
    await expect(importArea(page)).toContainText('1 map with 2 pins')
    await importArea(page).getByRole('button', { name: 'Import 4 pages and 1 map' }).click()
    await expect(importArea(page)).toContainText('Added 4 pages and 1 map')

    const pages = (await rows(page, 'entities')).filter((e) => e.worldId === world.id && e.name?.startsWith('Foundry Test'))
    const by = (n: string) => pages.find((e) => e.name === n)!
    expect(pages.map((e) => e.name).sort()).toEqual(['Foundry Test Goblin Boss', 'Foundry Test Inn', 'Foundry Test Keeper', 'Foundry Test Weather'])
    for (const p of pages) expect(p.visibility).toBe('gm')
    const inn = by('Foundry Test Inn')
    expect(inn.type).toBe('location')
    const body = inn.body as string
    // The link to another journal is a page link with its label; the roll a button.
    expect(body).toContain('[[Foundry Test Keeper|Old Mara]]')
    expect(body).toContain('`roll:1d20+2`')
    // The secret passage, and the page Foundry kept from players, are GM only; the rest is not.
    expect(body).toMatch(/:::gm\n[^]*smugglers’ tunnel[^]*\n:::/)
    expect(body).toMatch(/:::gm\n## Rumours\n\nThe mayor owes the smugglers\.\n:::/)
    expect(body).toContain('## Menu\n\n- Stew\n- Ale')
    expect(body.split(':::gm').length).toBe(3)
    const keeper = by('Foundry Test Keeper')
    expect(keeper.type).toBe('npc')
    expect(keeper.body).toContain('Keeps the **inn**. DC Will DC 18 to lie to her.')
    const goblin = by('Foundry Test Goblin Boss')
    expect(goblin.type).toBe('npc')
    expect(goblin.body).toContain('## Character sheet')
    expect((goblin.fields as { key: string; value: string }[]).find((f) => f.key === 'AC')?.value).toBe('17')
    const weather = by('Foundry Test Weather')
    expect(weather.type).toBe('table')
    expect(weather.tableDie).toBe('1d6')
    expect(weather.entries).toEqual(['1-4: Rain', '5-6: Sun'])
    // The journal deleted in Foundry after it was saved isn't brought back.
    expect(pages.some((e) => e.name === 'Foundry Test Deleted')).toBe(false)

    const map = (await rows(page, 'maps')).find((m) => m.worldId === world.id && m.name === 'Foundry Test Tavern Map')!
    expect(map).toBeTruthy()
    expect([map.width, map.height, map.visibility]).toEqual([200, 100, 'gm'])
    // 100 px squares on a 2000 px wide scene, on a 200 px picture: 10 px, 5 ft.
    expect(map.grid).toEqual({ size: 10, x: 0, y: 0, lines: false, feet: 5 })
    const pins = (await rows(page, 'pins')).filter((p) => p.mapId === map.id)
    const pin = (label: string) => pins.find((p) => p.label === label)!
    // The canvas is padded by 500 px across and 300 down: a note at (1500, 550) is half way across, a quarter down.
    expect(pin('Foundry Test Inn')).toMatchObject({ entityId: inn.id, position: [75, 100], visibility: 'gm', kind: 'point' })
    expect(pin('Mara’s room')).toMatchObject({ entityId: keeper.id, position: [90, 20] })

    // The map opens with its pins.
    await open(page, `/w/${world.slug}/maps/${map.id}`)
    await expect(page.locator('.leaflet-container')).toBeVisible()

    // Undo the import: the map goes with its pins and its picture, and the pages with it (question 22).
    await open(page, `/w/${world.slug}/everything?new=1`)
    await page.getByRole('button', { name: 'Undo the import' }).click()
    await page.getByRole('dialog', { name: 'Undo the import?' }).getByRole('button', { name: 'Undo the import' }).click()
    await expect(page.locator('.undo-toast')).toContainText('Import undone: 4 pages and 1 map taken out again.')
    expect((await rows(page, 'maps')).some((m) => m.id === map.id)).toBe(false)
    expect((await rows(page, 'pins')).some((p) => p.mapId === map.id)).toBe(false)
    expect((await rows(page, 'assets')).some((x) => x.id === map.imageId)).toBe(false)
    expect((await rows(page, 'entities')).some((e) => e.worldId === world.id && e.name?.startsWith('Foundry Test'))).toBe(false)
  } finally {
    await tidy(page, world.id, 'Foundry Test')
  }
})

test('undoing an import: a map with things of the GM’s own on it stays, a map that goes can be restored, a picture used only in a campaign’s words stays', async ({ page, world }) => {
  test.setTimeout(180_000)
  await open(page, `/w/${world.slug}/settings?tab=data`)
  const before = (await getRecord(page, 'worlds', world.id))!
  const campaign = (await rows(page, 'campaigns')).find((c) => c.worldId === world.id)! as Row
  const bring = async () => {
    await open(page, `/w/${world.slug}/settings?tab=data`)
    await foundry(page).setInputFiles({ name: 'foundry-test.zip', mimeType: 'application/zip', buffer: worldZip() })
    await importArea(page).getByRole('button', { name: 'Import 4 pages and 1 map' }).click()
    await expect(importArea(page)).toContainText('Added 4 pages and 1 map')
    return (await rows(page, 'maps')).find((m) => m.worldId === world.id && m.name === 'Foundry Test Tavern Map')!
  }
  const undo = async () => {
    await open(page, `/w/${world.slug}/everything?new=1`)
    await page.getByRole('button', { name: 'Undo the import' }).click()
    await page.getByRole('dialog', { name: 'Undo the import?' }).getByRole('button', { name: 'Undo the import' }).click()
  }
  try {
    // A layer of the GM's own, which is kept apart from the map (review-b2-secrets N6).
    let map = await bring()
    const now = (await getRecord(page, 'worlds', world.id))!
    await putBack(page, 'worlds', [[world.id, { ...now, gmScreen: { ...(now.gmScreen as object), mapLayers: { [map.id]: [{ name: 'Smugglers' }] } } } as Row]])
    await undo()
    await expect(page.locator('.undo-toast')).toContainText('Import undone: 4 pages taken out again. 1 changed since stays.')
    expect((await rows(page, 'maps')).some((m) => m.id === map.id)).toBe(true)
    expect((await rows(page, 'assets')).some((a) => a.id === map.imageId)).toBe(true)
    await putBack(page, 'worlds', [[world.id, before]])
    await tidy(page, world.id, 'Foundry Test')

    map = await bring()
    const pins = (await rows(page, 'pins')).filter((p) => p.mapId === map.id).length
    await putBack(page, 'campaigns', [[campaign.id, { ...campaign, description: `The inn: ![](asset:${map.imageId as string})` }]])
    await undo()
    await expect(page.locator('.undo-toast')).toContainText('Import undone: 4 pages and 1 map taken out again.')
    expect((await rows(page, 'maps')).some((m) => m.id === map.id)).toBe(false)
    expect((await rows(page, 'assets')).some((a) => a.id === map.imageId)).toBe(true)
    await open(page, `/w/${world.slug}/settings?tab=data`)
    await page.locator('li', { hasText: 'Foundry Test Tavern Map' }).getByRole('button', { name: 'Restore' }).click()
    await expect.poll(async () => (await rows(page, 'pins')).filter((p) => p.mapId === map.id).length).toBe(pins)
    await open(page, `/w/${world.slug}/maps/${map.id}`)
    await expect(page.locator('.leaflet-container')).toBeVisible()
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
    await putBack(page, 'campaigns', [[campaign.id, campaign]])
    await page.evaluate((k) => localStorage.removeItem(k), `atlas.lastImport.${world.id}`)
    await tidy(page, world.id, 'Foundry Test')
  }
})

test('a scene whose picture wasn’t picked asks for it, and an older world’s .db file reads the same', async ({ page, world }) => {
  const scene = {
    _id: 'sCave0000000000001',
    name: 'Foundry Old Cave',
    img: 'worlds/old/scenes/cave.png',
    width: 1000,
    height: 500,
    padding: 0,
    grid: 50,
    notes: [{ _id: 'n1', entryId: 'jOld000000000001', x: 500, y: 250, icon: 'icons/svg/book.svg', text: '' }],
    walls: [],
  }
  // A Foundry 9 world keeps its journals one JSON line each; a later line for the same one wins, and a deleted one says so.
  const journalDb = [
    JSON.stringify({ _id: 'jOld000000000001', name: 'Foundry Old Shrine', content: '<p>First draft.</p>', folder: null, permission: { default: 0 } }),
    JSON.stringify({ _id: 'jOld000000000002', name: 'Foundry Old Gone', content: '<p>Gone.</p>' }),
    JSON.stringify({ _id: 'jOld000000000001', name: 'Foundry Old Shrine', content: '<p>A shrine in the cave.</p>', folder: null, permission: { default: 0 } }),
    JSON.stringify({ $$deleted: true, _id: 'jOld000000000002' }),
  ].join('\n')
  try {
    await open(page, `/w/${world.slug}/settings?tab=data`)
    await foundry(page).setInputFiles([
      { name: 'fvtt-Scene-foundry-old-cave.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scene)) },
      { name: 'journal.db', mimeType: 'application/octet-stream', buffer: Buffer.from(journalDb) },
    ])
    await expect(importArea(page)).toContainText('1 map needs its picture')
    await expect(importArea(page)).toContainText('cave.png')
    await expect(importArea(page).getByRole('button', { name: 'Import 1 page', exact: true })).toBeVisible()
    await importArea(page)
      .locator('label', { hasText: 'Add pictures' })
      .locator('input[type=file]')
      .setInputFiles({ name: 'cave.png', mimeType: 'image/png', buffer: readFileSync(join(DIR, 'maps', 'tavern.png')) })
    await expect(importArea(page)).toContainText('1 map with 1 pin')
    await importArea(page).getByRole('button', { name: 'Import 1 page and 1 map' }).click()
    await expect(importArea(page)).toContainText('Added 1 page and 1 map')
    const pages = (await rows(page, 'entities')).filter((e) => e.worldId === world.id && e.name?.startsWith('Foundry Old'))
    expect(pages.map((e) => e.name)).toEqual(['Foundry Old Shrine'])
    expect(pages[0].body).toBe('A shrine in the cave.')
    // Pinned on a map, a journal with no folder to say otherwise is a place.
    expect(pages[0].type).toBe('location')
    const map = (await rows(page, 'maps')).find((m) => m.worldId === world.id && m.name === 'Foundry Old Cave')!
    const pins = (await rows(page, 'pins')).filter((p) => p.mapId === map.id)
    expect(pins).toHaveLength(1)
    expect(pins[0]).toMatchObject({ entityId: pages[0].id, position: [50, 100], label: 'Foundry Old Shrine' })
    expect(map.grid).toMatchObject({ size: 10, x: 0, y: 0 })
  } finally {
    await tidy(page, world.id, 'Foundry Old')
  }
})
