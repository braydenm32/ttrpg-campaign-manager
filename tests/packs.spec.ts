import { expect, open, test, type Page } from './fixtures'
import { png } from './lib/png'

/**
 * Map packs, on a laptop and with no internet (as every test runs): pictures uploaded on the Map
 * packs screen become pieces, the pack is switched on for the world, and a piece is placed on a
 * new battle map from "Your packs". Packs stay on the device when signed out, so none of this
 * needs the cloud. The pack and the map are removed afterwards. The built-in Warded Atlas pack is
 * served by a pretend packs.wardedatlas.com, with a wall set and a floor texture for the Walls and
 * Ground tools.
 */

/** What's in one of the app's tables, read in the page. */
function table<T>(page: Page, name: string) {
  return page.evaluate(
    (name) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const all = idb.transaction(name, 'readonly').objectStore(name).getAll()
          all.onsuccess = () => {
            idb.close()
            resolve(all.result as T[])
          }
        }
      }),
    name,
  )
}

test('pictures uploaded as a pack can be placed on a map, and the map keeps them', async ({ page, world }) => {
  const packName = 'Test pack (camp)'
  const mapName = 'Test camp (packs)'
  try {
    await open(page, `/w/${world.slug}/packs`)
    await expect(page.getByRole('heading', { name: /Map packs/ })).toBeVisible()
    // tent-1 and tent-2 are two versions of one Tent; "2x1" makes the cart two squares wide
    await page.locator('input[type=file]').first().setInputFiles([
      { name: 'tent-1.png', mimeType: 'image/png', buffer: png(64, 64, [180, 120, 60]) },
      { name: 'tent-2.png', mimeType: 'image/png', buffer: png(64, 64, [120, 160, 60]) },
      { name: 'cart 2x1.png', mimeType: 'image/png', buffer: png(128, 64, [90, 70, 50]) },
    ])
    const check = page.locator('table.pack-check tbody tr')
    await expect(check).toHaveCount(2)
    await expect(page.getByText('2 pieces, 3 pictures')).toBeVisible()
    await expect(check.nth(0).getByLabel('Name')).toHaveValue('Tent')
    await expect(check.nth(1).getByLabel('Squares across')).toHaveValue('2')
    await page.getByLabel('Name of the new pack').fill(packName)
    await expect(page.getByLabel(/Switch the pack on for/)).toBeChecked()
    await page.getByRole('button', { name: 'Save the pack' }).click()
    const card = page.locator('.pack-card', { has: page.locator(`input[value="${packName}"]`) })
    await expect(card.locator('.pack-tile')).toHaveCount(2)
    await expect(card.locator('.pack-tile img').first()).toBeVisible()

    const pieces = await table<{ label: string; cols: number; versions: unknown[] }>(page, 'packPieces')
    expect(pieces.find((p) => p.label === 'Tent')?.versions).toHaveLength(2)
    expect(pieces.find((p) => p.label === 'Cart')?.cols).toBe(2)

    // switched on for the world, as ticked
    await open(page, `/w/${world.slug}/settings?at=packs`)
    await expect(page.locator('#settings-packs').getByLabel(packName)).toBeChecked()

    // a battle map, and the Tent from Your packs
    await open(page, `/w/${world.slug}/maps`)
    await page.getByRole('button', { name: /Draw a new map/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name').fill(mapName)
    await dialog.getByRole('radio', { name: /Battle map or dungeon/ }).click()
    await dialog.getByRole('button', { name: 'Small', exact: true }).click()
    await dialog.getByRole('button', { name: 'Start drawing' }).click()
    await page.waitForURL(/\/draw$/)
    await page.locator('.builder-tools button', { hasText: 'Place' }).click()
    const panel = page.locator('.builder-panel')
    await panel.getByRole('tab', { name: 'Your packs' }).click()
    // with more than one pack on (the built-in one, say), pick this one
    const chip = panel.getByRole('group', { name: 'Pack' }).getByRole('button', { name: packName })
    if (await chip.count()) await chip.click()
    // each group is folded away, as the app's own groups are: open it first
    const group = panel.locator('details.piece-group', { has: page.locator('.pack-tile', { hasText: 'Tent' }) }).first()
    await expect(group).not.toHaveAttribute('open')
    // under a broad heading guessed from its name, not its own small group
    await expect(group.locator('summary')).toHaveText('Camp, farm & village')
    await group.locator('summary').click()
    await panel.locator('.pack-tile', { hasText: 'Tent' }).first().click()
    await expect(panel.locator('.pack-tile.on', { hasText: 'Tent' })).toBeVisible()
    // two versions to choose from (and Any)
    await expect(panel.locator('.version-grid [role=radio]')).toHaveCount(3)
    const svg = page.locator('svg.builder-canvas')
    const at = await svg.evaluate((s: SVGSVGElement) => {
      const pt = s.createSVGPoint()
      pt.x = 700
      pt.y = 525
      const p = pt.matrixTransform(s.getScreenCTM()!)
      return { x: p.x, y: p.y }
    })
    await page.mouse.click(at.x, at.y)
    await expect(page.locator('.builder-bar')).toContainText('Saved', { timeout: 20_000 })
    const maps = await table<{ name: string; drawing?: { shapes: { asset?: string }[] } }>(page, 'maps')
    const shapes = maps.find((m) => m.name === mapName)?.drawing?.shapes ?? []
    expect(shapes.some((s) => s.asset?.startsWith('pack:'))).toBe(true)
  } finally {
    // the map and the pack go again, so other tests see the world as it was
    await page.evaluate(
      ({ mapName, packName }) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onerror = () => reject(req.error)
          req.onsuccess = () => {
            const idb = req.result
            const tx = idb.transaction(['maps', 'assets', 'packs', 'packPieces', 'packFiles', 'worlds'], 'readwrite')
            const maps = tx.objectStore('maps').getAll()
            maps.onsuccess = () => {
              for (const m of maps.result as { id: string; name: string; imageId: string }[])
                if (m.name === mapName) {
                  tx.objectStore('maps').delete(m.id)
                  tx.objectStore('assets').delete(m.imageId)
                }
            }
            const packs = tx.objectStore('packs').getAll()
            packs.onsuccess = () => {
              const ids = (packs.result as { id: string; name: string }[]).filter((p) => p.name === packName).map((p) => p.id)
              for (const id of ids) tx.objectStore('packs').delete(id)
              const pieces = tx.objectStore('packPieces').getAll()
              pieces.onsuccess = () => {
                for (const x of pieces.result as { id: string; packId: string }[]) if (ids.includes(x.packId)) tx.objectStore('packPieces').delete(x.id)
              }
              const worlds = tx.objectStore('worlds').getAll()
              worlds.onsuccess = () => {
                for (const w of worlds.result as { gmScreen?: { mapPacks?: string[] } }[])
                  if (w.gmScreen?.mapPacks?.some((id) => ids.includes(id))) tx.objectStore('worlds').put({ ...w, gmScreen: { ...w.gmScreen, mapPacks: w.gmScreen.mapPacks.filter((id) => !ids.includes(id)) } })
              }
            }
            tx.oncomplete = () => {
              idb.close()
              resolve()
            }
            tx.onerror = () => reject(tx.error)
          }
        }),
      { mapName, packName },
    )
  }
})

/** Removes the map called name (and its picture) straight from the database. */
function removeMap(page: Page, name: string) {
  return page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(['maps', 'assets'], 'readwrite')
          const maps = tx.objectStore('maps').getAll()
          maps.onsuccess = () => {
            for (const m of maps.result as { id: string; name: string; imageId: string }[])
              if (m.name === name) {
                tx.objectStore('maps').delete(m.id)
                tx.objectStore('assets').delete(m.imageId)
              }
          }
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    name,
  )
}

test('the built-in pack picks the picture for the map’s look, and pieces come in conditions', async ({ page, world }) => {
  const mapName = 'Test camp (built-in pack)'
  // one tent in two designs, in colour and ink, intact and burned: eight pictures
  const versions: { d: number; mode: string; biome: string; state: string }[] = []
  for (const state of ['intact', 'burned']) for (const mode of ['colour', 'ink']) for (const d of [0, 1]) versions.push({ d, mode, biome: 'temperate', state })
  const manifest = {
    format: 'warded-atlas-pack',
    id: 'warded-atlas',
    name: 'Warded Atlas pack',
    version: 1,
    pieces: [{ id: 'wa-test-tent', label: 'Test tent', group: 'Camp', scene: 'battle', view: 'top', cols: 2, rows: 2, rev: 1, states: ['intact', 'burned'], versions: versions.map((v) => ({ ...v, w: 64, h: 64, ext: 'webp', bytes: 200 })) }],
  }
  const asked: string[] = []
  await page.route('https://packs.wardedatlas.com/**', (route) => {
    const url = route.request().url()
    asked.push(url.replace('https://packs.wardedatlas.com/', ''))
    if (url.endsWith('/manifest.json')) return route.fulfill({ json: manifest })
    return route.fulfill({ body: png(64, 64, [150, 110, 70]), contentType: 'image/png' })
  })
  try {
    await open(page, `/w/${world.slug}/maps`)
    await page.getByRole('button', { name: /Draw a new map/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name').fill(mapName)
    await dialog.getByRole('radio', { name: /Battle map or dungeon/ }).click()
    await dialog.getByRole('button', { name: 'Small', exact: true }).click()
    await dialog.getByRole('button', { name: 'Start drawing' }).click()
    await page.waitForURL(/\/draw$/)
    await page.locator('.builder-tools button', { hasText: 'Place' }).click()
    const panel = page.locator('.builder-panel')
    await panel.getByRole('tab', { name: 'Your packs' }).click()
    await panel.locator('summary', { hasText: 'Camp, farm & village' }).click()
    await panel.locator('.pack-tile', { hasText: 'Test tent' }).click()
    await expect(panel.locator('.pack-tile.on', { hasText: 'Test tent' })).toBeVisible()
    // two designs (and Any), whatever the number of pictures
    await expect(panel.locator('.version-grid [role=radio]')).toHaveCount(3)
    // a new battle map is in colour: only the colour pictures came down, intact
    const full = asked.filter((u) => u.includes('-full.'))
    expect(full.sort()).toEqual(['wa-test-tent/1-0-full.webp', 'wa-test-tent/1-1-full.webp'])

    // burned, then placed
    await panel.getByRole('combobox', { name: 'Condition' }).selectOption('burned')
    const svg = page.locator('svg.builder-canvas')
    const at = await svg.evaluate((s: SVGSVGElement) => {
      const pt = s.createSVGPoint()
      pt.x = 700
      pt.y = 525
      const p = pt.matrixTransform(s.getScreenCTM()!)
      return { x: p.x, y: p.y }
    })
    await page.mouse.click(at.x, at.y)
    await expect(page.locator('.builder-bar')).toContainText('Saved', { timeout: 20_000 })
    const maps = await table<{ name: string; drawing?: { shapes: { asset?: string; state?: string }[] } }>(page, 'maps')
    const placed = maps.find((m) => m.name === mapName)?.drawing?.shapes.find((s) => s.asset?.startsWith('pack:'))
    expect(placed).toMatchObject({ asset: 'pack:wa-test-tent@1', state: 'burned' })
    // the burned colour pictures were fetched to draw it, and never the ink ones
    expect(asked.some((u) => u === 'wa-test-tent/1-4-full.webp' || u === 'wa-test-tent/1-5-full.webp')).toBe(true)
    expect(asked.some((u) => /1-[2367]-full/.test(u))).toBe(false)
  } finally {
    await removeMap(page, mapName)
    // and the built-in pack, so other tests start without it
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          localStorage.removeItem('packs.builtin.checked.2')
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onerror = () => reject(req.error)
          req.onsuccess = () => {
            const idb = req.result
            const tx = idb.transaction(['packs', 'packPieces'], 'readwrite')
            tx.objectStore('packs').delete('warded-atlas')
            tx.objectStore('packPieces').delete('wa-test-tent')
            tx.oncomplete = () => {
              idb.close()
              resolve()
            }
            tx.onerror = () => reject(tx.error)
          }
        }),
    )
  }
})

/** Takes the pretend built-in pack (and these pieces of it) off the device again. */
function removeBuiltin(page: Page, pieces: string[]) {
  return page.evaluate(
    (ids) =>
      new Promise<void>((resolve, reject) => {
        localStorage.removeItem('packs.builtin.checked.2')
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(['packs', 'packPieces'], 'readwrite')
          tx.objectStore('packs').delete('warded-atlas')
          for (const id of ids) tx.objectStore('packPieces').delete(id)
          tx.oncomplete = () => {
            idb.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    pieces,
  )
}

test('walls join up square by square, and floor textures paint the ground', async ({ page, world }) => {
  const mapName = 'Test keep (walls and floors)'
  const parts = ['straight', 'corner', 'tee', 'cross', 'end', 'post', 'doorway', 'broken']
  // a wall set: each part in colour then ink (so pictures 0-7 are colour, 8-15 ink)
  const wall = ['colour', 'ink'].flatMap((mode) => parts.map((part) => ({ d: 0, mode, biome: 'neutral', state: part === 'broken' ? 'broken' : 'intact', part, w: 64, h: 64, ext: 'webp', bytes: 200 })))
  const manifest = {
    format: 'warded-atlas-pack',
    id: 'warded-atlas',
    name: 'Warded Atlas pack',
    version: 2,
    // nothing to place: walls and floors are in "extra", where older app versions don't look
    pieces: [],
    extra: [
      { id: 'wa-test-wall', label: 'Test wall', group: 'Walls', scene: 'battle', view: 'top', use: 'wall', cols: 1, rows: 1, rev: 1, versions: wall },
      { id: 'wa-test-cobbles', label: 'Test cobbles', group: 'Floors & ground', scene: 'battle', view: 'top', use: 'ground', cols: 2, rows: 2, rev: 1, versions: [{ d: 0, mode: 'colour', biome: 'neutral', state: 'intact', w: 64, h: 64, ext: 'webp', bytes: 200 }] },
    ],
  }
  const asked: string[] = []
  await page.route('https://packs.wardedatlas.com/**', (route) => {
    const url = route.request().url()
    asked.push(url.replace('https://packs.wardedatlas.com/', ''))
    if (url.endsWith('/manifest.json')) return route.fulfill({ json: manifest })
    return route.fulfill({ body: png(64, 64, [120, 110, 100]), contentType: 'image/png' })
  })
  try {
    await open(page, `/w/${world.slug}/maps`)
    await page.getByRole('button', { name: /Draw a new map/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name').fill(mapName)
    await dialog.getByRole('radio', { name: /Battle map or dungeon/ }).click()
    await dialog.getByRole('button', { name: 'Small', exact: true }).click()
    // out in the open (not solid rock), so there's ground to paint
    await dialog.getByLabel('Start with').selectOption('grass')
    await dialog.getByRole('button', { name: 'Start drawing' }).click()
    await page.waitForURL(/\/draw$/)
    const svg = page.locator('svg.builder-canvas')
    const panel = page.locator('.builder-panel')
    /** Where a map point is on the screen. */
    const screen = (x: number, y: number) =>
      svg.evaluate((s: SVGSVGElement, [x, y]) => {
        const pt = s.createSVGPoint()
        pt.x = x
        pt.y = y
        const p = pt.matrixTransform(s.getScreenCTM()!)
        return { x: p.x, y: p.y }
      }, [x, y])
    const mid = (c: number) => (c + 0.5) * 70

    // the Walls tool: pick the set (only the colour pictures come down: a new battle map is in colour)
    await page.locator('.builder-tools button', { hasText: 'Wall pieces' }).click()
    await panel.locator('.pack-tile', { hasText: 'Test wall' }).click()
    await expect(panel.locator('.pack-tile.on', { hasText: 'Test wall' })).toBeVisible()
    const full = asked.filter((u) => u.startsWith('wa-test-wall/') && u.includes('-full.'))
    expect(full.sort()).toEqual(parts.map((_, i) => `wa-test-wall/1-${i}-full.webp`).sort())

    // drag an L: along row 2 from column 2 to 6, then down column 6 to row 5
    const a = await screen(mid(2), mid(2))
    const b = await screen(mid(6), mid(2))
    const c = await screen(mid(6), mid(5))
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move(b.x, b.y, { steps: 8 })
    await page.mouse.move(c.x, c.y, { steps: 8 })
    await page.mouse.up()
    // a doorway in the straight run
    await panel.getByRole('button', { name: 'Doorway', exact: true }).click()
    const door = await screen(mid(4), mid(2))
    await page.mouse.click(door.x, door.y)

    // the Ground tool: paint with the floor texture
    await page.locator('.builder-tools button', { hasText: 'Ground' }).click()
    await panel.locator('.pack-tile', { hasText: 'Test cobbles' }).click()
    await expect(panel.locator('.pack-tile.on', { hasText: 'Test cobbles' })).toBeVisible()
    const g1 = await screen(mid(3), mid(8))
    const g2 = await screen(mid(7), mid(8))
    await page.mouse.move(g1.x, g1.y)
    await page.mouse.down()
    await page.mouse.move(g2.x, g2.y, { steps: 6 })
    await page.mouse.up()

    await expect(page.locator('.builder-bar')).toContainText('Saved', { timeout: 20_000 })
    const maps = await table<{ name: string; drawing?: { tiles?: Record<string, string>; ground?: { ground: string }[] } }>(page, 'maps')
    const drawing = maps.find((m) => m.name === mapName)?.drawing
    const set = 'pack:wa-test-wall@1'
    expect(drawing?.tiles).toEqual({
      '2,2': set,
      '3,2': set,
      '4,2': `${set}|door`,
      '5,2': set,
      '6,2': set,
      '6,3': set,
      '6,4': set,
      '6,5': set,
    })
    expect(drawing?.ground?.map((g) => g.ground)).toEqual(['pack:wa-test-cobbles@1'])
    // never the ink pictures, and the walls never offered as pieces to place
    expect(asked.some((u) => /wa-test-wall\/1-(8|9|1[0-5])-full/.test(u))).toBe(false)
    await page.locator('.builder-tools button', { hasText: 'Place' }).click()
    await panel.getByRole('tab', { name: 'Your packs' }).click()
    await expect(panel.locator('.pack-tile', { hasText: 'Test wall' })).toHaveCount(0)
  } finally {
    await removeMap(page, mapName)
    await removeBuiltin(page, ['wa-test-wall', 'wa-test-cobbles'])
  }
})

test('when the map pieces can’t be fetched, the builder says so and Try again brings them', async ({ page, world }) => {
  const mapName = 'Test camp (no pieces)'
  // Nothing kept from the tests before: the list has never reached this device.
  await open(page, `/w/${world.slug}/maps`)
  await removeBuiltin(page, ['wa-test-tent'])
  // 'none': its server refuses us (as it does an app it doesn't know); 'list': the list comes and the pictures don't.
  let answers: 'none' | 'list' | 'all' = 'none'
  const manifest = {
    format: 'warded-atlas-pack',
    id: 'warded-atlas',
    name: 'Warded Atlas pack',
    version: 1,
    pieces: [{ id: 'wa-test-tent', label: 'Test tent', group: 'Camp', scene: 'battle', view: 'top', cols: 2, rows: 2, rev: 7, versions: [{ d: 0, mode: 'colour', biome: 'temperate', w: 64, h: 64, ext: 'webp', bytes: 200 }] }],
  }
  await page.route('https://packs.wardedatlas.com/**', (route) => {
    const list = route.request().url().endsWith('/manifest.json')
    if (answers === 'none' || (answers === 'list' && !list)) return route.abort('failed')
    return list ? route.fulfill({ json: manifest }) : route.fulfill({ body: png(64, 64, [150, 110, 70]), contentType: 'image/png' })
  })
  try {
    await page.reload()
    await page.getByRole('button', { name: /Draw a new map/ }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Name').fill(mapName)
    await dialog.getByRole('radio', { name: /Battle map or dungeon/ }).click()
    await dialog.getByRole('button', { name: 'Small', exact: true }).click()
    await dialog.getByRole('button', { name: 'Start drawing' }).click()
    await page.waitForURL(/\/draw$/)
    const panel = page.locator('.builder-panel')
    const trouble = panel.locator('.pack-trouble')
    await page.locator('.builder-tools button', { hasText: 'Wall pieces' }).click()
    await expect(trouble).toContainText('The Warded Atlas pack’s map pieces couldn’t be fetched. You’re online, but the place they’re kept didn’t answer.')
    await expect(trouble).toContainText('Meanwhile the Line tool draws stone walls and fences.')
    await page.locator('.builder-tools button', { hasText: 'Place' }).click()
    await panel.getByRole('tab', { name: 'Your packs' }).click()
    await expect(trouble).toContainText('The Warded Atlas pack’s map pieces couldn’t be fetched.')
    await expect(panel).not.toContainText('Your own pictures as map pieces')

    answers = 'list'
    await trouble.getByRole('button', { name: 'Try again' }).click()
    await expect(trouble).toContainText('The pictures of these map pieces couldn’t be fetched.')
    await expect(panel.locator('summary', { hasText: 'Camp, farm & village' })).toBeVisible()

    answers = 'all'
    await trouble.getByRole('button', { name: 'Try again' }).click()
    await expect(trouble).toHaveCount(0)
    await panel.locator('summary', { hasText: 'Camp, farm & village' }).click()
    await expect(panel.locator('.pack-tile img')).toHaveCount(1)
  } finally {
    await removeMap(page, mapName)
    await removeBuiltin(page, ['wa-test-tent'])
  }
})
