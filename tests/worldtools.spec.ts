import { expect, here, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import type { World } from './lib/world'

/**
 * Tools for building the world, on a laptop: finding a page by typing (a relationship's "Who?" and
 * the editor's "Inside"), search by words in any order with each page's type, Quests grouped by
 * where they stand, a map pin's page peek, shop stock with prices, and a map's numbered key, layers
 * and saved versions. Each test puts back what it changed (straight in the database),
 * since tests in one worker share the world.
 */

const toast = (page: Page) => page.locator('.undo-toast')

test('a relationship’s type and “Who?”, and the editor’s “Inside” find a page by typing', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const gerda = world.page('Gerda Hollin')
  await open(page, `${w}/p/${world.pageSlug('Gerda Hollin')}`)
  const before = await getRecord(page, 'entities', gerda.id)
  try {
    // One name for the button everywhere (CAMPAIGN-15), with links or without.
    await page.getByRole('button', { name: '+ Relationship' }).first().click()
    // The Relationship box: the arrow lists the common ones, typing suggests matches, and any words work.
    const kind = page.getByRole('combobox', { name: 'Relationship' })
    await page.getByRole('button', { name: 'Show common relationships' }).click()
    for (const k of ['friend of', 'ally of', 'enemy of', 'lover of']) await expect(page.locator('.kind-picker-list button', { hasText: k }).first()).toBeVisible()
    await kind.fill('ene')
    await expect(page.locator('.kind-picker-list button').first()).toHaveText('enemy of')
    await kind.fill('keeps bees for')
    await expect(page.locator('.kind-picker-list')).toHaveCount(0)
    await kind.fill('fri')
    await page.locator('.kind-picker-list').getByRole('button', { name: 'friend of', exact: true }).click()
    await expect(kind).toHaveValue('friend of')
    const who = page.getByRole('combobox', { name: 'Who' })
    await who.click()
    // An empty box offers pages straight away (the ones changed most recently first), never all of them at once.
    expect(await page.locator('.page-picker-list li button').count()).toBeLessThanOrEqual(13)
    await who.fill('fennick bott')
    await page.locator('.page-picker-list button', { hasText: 'Fennick Bottlebrook' }).click()
    await expect(who).toHaveValue('Fennick Bottlebrook')
    await page.locator('.add-relation').getByRole('button', { name: 'Add' }).click()
    await expect(page.locator('.relations')).toContainText('friend of Fennick Bottlebrook')
  } finally {
    await putBack(page, 'entities', [[gerda.id, before]])
  }

  // The editor's "Inside" for a place.
  const ford = world.page('The Ford')
  await open(page, `${w}/p/${world.pageSlug('The Ford')}?edit=1`)
  const inside = page.getByRole('combobox', { name: 'Inside' })
  await expect(inside).toBeVisible()
  await inside.click()
  await inside.fill('cinderf')
  await expect(page.locator('.page-picker-list button', { hasText: 'Cinderford' }).first()).toBeVisible()
  await inside.press('Escape')
  expect(await getRecord(page, 'entities', ford.id)).toBeTruthy()
  await expect.poll(() => here(page)).toContain('/p/')
})

test('Quests are a board, a column for each stage in order, and quests in play are in that column', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/quests?closed=1`)
  const heads = page.locator('.thread-column h2, .thread-column h3')
  await expect(heads.first()).toBeVisible()
  const titles = (await heads.allTextContents()).map((t) => t.trim())
  expect(titles.map((t) => ['Hook', 'In play', 'Done', 'Failed', 'Dropped'].find((s) => t.startsWith(s)))).toEqual(['Hook', 'In play', 'Done', 'Failed', 'Dropped'])
  const inPlay = page.locator('.thread-column', { has: page.getByRole('heading', { name: /^In play/ }) })
  for (const q of world.dump.entities.filter((e) => e.type === 'quest' && !e.template && (e as { questStatus?: string }).questStatus === 'active'))
    await expect(inPlay).toContainText(q.name)
})

test('search finds every word in any order, and says what kind of page each result is', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  await page.keyboard.press('Control+k')
  const box = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
  await box.fill('mercy fort')
  const hit = page.locator('.search-results li', { has: page.locator('strong', { hasText: /^\s*Fort Mercy\s*$/ }) }).first()
  await expect(hit).toBeVisible()
  await expect(hit.locator('.hit-kind')).toHaveText('Place')
  // Words that aren't all on one page find nothing.
  await box.fill('mercy zzqx')
  await expect(page.locator('.search-results')).toContainText('Nothing matches')
})

/** The Glass Barrow (a drawn dungeon) and a pin of it that's linked to a page players can see (its tokens left out: they are table play, never the map's own pins). */
function barrowPin(world: World) {
  const map = world.map('The Glass Barrow')
  const pins = world.dump.pins.filter((p) => p.mapId === map.id && !(p as { token?: unknown }).token)
  return { map, pins, pin: pins.find((p) => p.visibility === 'players' && (p as { entityId?: string }).entityId) ?? pins[0] }
}

/** Every row of a table that matches, read straight from the database. */
function rowsOf<T>(page: Page, table: string, match: (row: T) => boolean) {
  return page
    .evaluate(async (table) => {
      const req = indexedDB.open('ttrpg-campaign-manager')
      const idb: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
      const all: unknown[] = await new Promise((r) => {
        const g = idb.transaction(table).objectStore(table).getAll()
        g.onsuccess = () => r(g.result)
      })
      idb.close()
      return all
    }, table)
    .then((all) => (all as T[]).filter(match))
}

test('a map pin opens on its page peek for the GM, with Edit pin a tap further', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const { map, pin } = barrowPin(world)
  await open(page, `${w}/maps/${map.id}?pin=${pin.id}`)
  const panel = page.locator('.map-panel')
  await expect(panel.getByRole('link', { name: 'Open page' })).toBeVisible()
  await expect(panel.locator('.pin-editor')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Edit pin' }).click()
  await expect(panel.locator('.pin-editor')).toBeVisible()
  await expect(panel.getByRole('link', { name: /^Open “/ })).toBeVisible()
  await panel.getByRole('button', { name: 'Done' }).click()
  await expect(panel.getByRole('button', { name: 'Edit pin' })).toBeVisible()
})

test('layers: the row above the map hides and shows the pins on a layer, and the address remembers it', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const { map, pins } = barrowPin(world)
  await open(page, `${w}/maps/${map.id}`)
  const before = await Promise.all(pins.slice(0, 2).map((p) => getRecord(page, 'pins', p.id)))
  try {
    await putBack(page, 'pins', [
      [pins[0].id, { ...before[0]!, category: 'Danger' }],
      [pins[1].id, { ...before[1]!, category: 'Treasure' }],
    ])
    await open(page, `${w}/maps/${map.id}`)
    const legend = page.getByRole('navigation', { name: 'Layers' })
    const danger = legend.getByRole('button', { name: /Danger/ })
    await expect(danger).toHaveAttribute('aria-pressed', 'true')
    const all = await page.locator('.map-pin').count()
    // a lit chip is showing: tapping it hides that layer, and the address says so
    await danger.click()
    await expect.poll(() => here(page)).toContain('hide=Danger')
    await expect(danger).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.map-pin')).toHaveCount(all - 1)
    await page.reload()
    await expect(page.locator('.map-pin')).toHaveCount(all - 1)
    await legend.getByRole('button', { name: 'All' }).click()
    await expect(page.locator('.map-pin')).toHaveCount(all)
    expect(here(page)).not.toContain('hide=')
    // an old link, from when the row showed only the kinds tapped, still shows just that kind
    await open(page, `${w}/maps/${map.id}?only=Danger`)
    await expect(page.locator('.map-pin')).toHaveCount(1)
    await expect(danger).toHaveAttribute('aria-pressed', 'true')
    await expect(legend.getByRole('button', { name: /Treasure/ })).toHaveAttribute('aria-pressed', 'false')
  } finally {
    await putBack(page, 'pins', [
      [pins[0].id, before[0]],
      [pins[1].id, before[1]],
    ])
  }
})

test('Show numbers: pins get numbers and a key, and the players’ copy leaves out GM-only pins', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const { map, pins } = barrowPin(world)
  await open(page, `${w}/maps/${map.id}`)
  const mapBefore = await getRecord(page, 'maps', map.id)
  const pinsBefore = await Promise.all(pins.map((p) => getRecord(page, 'pins', p.id)))
  const secret = pins[pins.length - 1]
  try {
    // The example's barrow is GM only: show it (and all its pins but one) to players for this test,
    // without its fog (Party's view), which would keep the pins it covers from players' paper too.
    await putBack(page, 'maps', [[map.id, { ...mapBefore!, visibility: 'players', fog: undefined }]])
    await putBack(
      page,
      'pins',
      pins.map((p, i) => [p.id, { ...pinsBefore[i]!, visibility: p.id === secret.id ? 'gm' : 'players' }]),
    )
    await open(page, `${w}/maps/${map.id}`)
    await page.getByRole('button', { name: /Map settings/ }).click()
    // The box follows the saved map, a moment after the click.
    await page.getByLabel(/Number the pins/).click()
    await expect(page.getByLabel(/Number the pins/)).toBeChecked()
    await page.locator('.map-panel').getByRole('button', { name: 'Close' }).click()
    await page.getByRole('button', { name: 'Key' }).click()
    await expect(page.locator('.map-key-list li')).toHaveCount(pins.length)
    await expect(page.locator('.map-pin .pin-no').first()).toBeVisible()
    // Number again asks nothing: every pin is numbered again at once, and the note's Undo puts the old numbers back.
    await patchRecord(page, 'pins', pins[0].id, { number: 99 })
    await page.getByRole('button', { name: 'Number again' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', pins[0].id))?.number).toBeLessThanOrEqual(pins.length)
    await page.locator('.undo-toast').filter({ hasText: 'Every pin is numbered again' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', pins[0].id))?.number).toBe(99)
    // The players' copy on paper: the GM-only pin is not in the key.
    await open(page, `${w}/print/m/${map.id}?copy=players`)
    await expect(page.locator('.print-map-key li')).toHaveCount(pins.length - 1)
    await expect(page.locator('.print-map-key')).not.toContainText(secret.label)
  } finally {
    await putBack(page, 'maps', [[map.id, mapBefore]])
    await putBack(
      page,
      'pins',
      pins.map((p, i) => [p.id, pinsBefore[i]]),
    )
  }
})

test('“Pin on a map…” from a page places a pin for it where you click', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const gerda = world.page('Gerda Hollin')
  const { map } = barrowPin(world)
  await open(page, `${w}/p/${world.pageSlug('Gerda Hollin')}`)
  const more = page.locator('.page-more-toggle')
  if (await more.isVisible()) await more.click()
  await page.getByRole('button', { name: 'Pin on a map…' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /The Glass Barrow/ }).click()
  await expect.poll(() => here(page)).toContain(`place=${gerda.id}`)
  await expect(page.getByText('Click the map where “Gerda Hollin” is.')).toBeVisible()
  const box = (await page.locator('.leaflet-container').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(toast(page)).toContainText('Gerda Hollin')
  const made = await rowsOf<{ id: string; mapId: string; label: string; entityId?: string }>(page, 'pins', (p) => p.mapId === map.id && p.label === 'Gerda Hollin')
  expect(made).toHaveLength(1)
  expect(made[0].entityId).toBe(gerda.id)
  await putBack(page, 'pins', [[made[0].id, null]])
})

test('a scene can name a pin, and the pin offers to start it', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const { map, pin } = barrowPin(world)
  await open(page, w)
  // Every session gets the scene, so whichever is in hand has it.
  const befores = await Promise.all(world.dump.sessions.map((s) => getRecord(page, 'sessions', s.id)))
  try {
    await putBack(
      page,
      'sessions',
      befores.map((b) => {
        const prep = (b!.prep as { scenes?: unknown[] } | undefined) ?? { strongStart: '', scenes: [], clues: [], encounters: [] }
        return [b!.id, { ...b!, prep: { ...prep, scenes: [...(prep.scenes ?? []), { id: `test-scene-${b!.id}`, text: 'Ambush in the culvert', done: false, pinId: pin.id }] } }]
      }),
    )
    await open(page, `${w}/maps/${map.id}?pin=${pin.id}`)
    const scene = page.locator('.pin-scene')
    await expect(scene).toContainText('Ambush in the culvert')
    await expect(scene.getByRole('button', { name: 'Start' })).toBeVisible()
  } finally {
    await putBack(
      page,
      'sessions',
      befores.map((b) => [b!.id, b]),
    )
  }
})

test('saved map versions: name one, and restore it', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const { map } = barrowPin(world)
  await open(page, `${w}/maps/${map.id}/draw`)
  try {
    await page.getByRole('button', { name: /Versions/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Saved versions' })
    await dialog.getByLabel('Name this version').fill('Before the test')
    await dialog.getByRole('button', { name: 'Name this version' }).click()
    await expect(dialog.locator('.map-version-list li')).toHaveCount(1)
    await dialog.getByRole('button', { name: 'Restore' }).click()
    await expect(toast(page)).toContainText('Restored')
    // The drawing as it was is that same version, so restoring doesn't keep a second copy of it.
    await page.getByRole('button', { name: /Versions/ }).click()
    await expect(dialog.locator('.map-version-list li')).toHaveCount(1)
    // Deleting a version is one tap, with Undo to bring it back.
    await dialog.getByRole('button', { name: 'Delete this version' }).click()
    await expect(dialog.locator('.map-version-list li')).toHaveCount(0)
    await expect(toast(page)).toContainText('Version “Before the test” deleted.')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(dialog.locator('.map-version-list li')).toHaveCount(1)
  } finally {
    const kept = await rowsOf<{ id: string; mapId: string }>(page, 'mapVersions', (v) => v.mapId === map.id)
    await putBack(
      page,
      'mapVersions',
      kept.map((v) => [v.id, null]),
    )
  }
})

test('a shop’s Stock lists its items with prices, and “Sold to the party” moves one and takes the coin (Undo puts both back)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const shop = world.page("Harrow's Simples")
  const item = world.page('The Cut Oil Tin')
  await open(page, w)
  const itemBefore = await getRecord(page, 'entities', item.id)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  try {
    await putBack(page, 'entities', [[item.id, { ...itemBefore!, heldBy: shop.id, fields: [...(itemBefore!.fields as unknown[]), { key: 'Price', value: '5 copper' }] }]])
    await open(page, `${w}/p/${world.pageSlug(shop.name)}`)
    const stock = page.locator('.stock')
    await expect(stock.getByRole('heading', { name: /Stock/ })).toBeVisible()
    await expect(stock.getByRole('link', { name: 'The Cut Oil Tin' })).toBeVisible()
    await expect(stock.getByLabel('Price of The Cut Oil Tin')).toHaveValue('5 copper')
    await stock.getByRole('button', { name: 'Sold to the party' }).click()
    await expect(toast(page)).toContainText('sold to the party for 5 copper')
    await expect.poll(async () => (await getRecord(page, 'entities', item.id))?.heldBy).toBe('party')
    const purse = async () => ((await getRecord(page, 'worlds', world.id))?.partyCoin as { name: string; amount: number }[]).find((c) => /copper/i.test(c.name))?.amount
    await expect.poll(purse).toBe(9)
    await toast(page).locator('.undo-button').click()
    await expect.poll(async () => (await getRecord(page, 'entities', item.id))?.heldBy).toBe(shop.id)
    await expect.poll(purse).toBe(14)
  } finally {
    await putBack(page, 'entities', [[item.id, itemBefore]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('a double click on “Sold to the party” sells one and takes the price once; a second press later sells a second (CODE-1)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const shop = world.page("Harrow's Simples")
  const item = world.page('The Cut Oil Tin')
  await open(page, w)
  const itemBefore = await getRecord(page, 'entities', item.id)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  const copies = async () => (await rowsOf<{ id: string; name: string; heldBy?: string }>(page, 'entities', (e) => e.name === 'The Cut Oil Tin' && e.id !== item.id)).filter((e) => e.heldBy === 'party')
  const purse = async () => ((await getRecord(page, 'worlds', world.id))?.partyCoin as { name: string; amount: number }[]).find((c) => /copper/i.test(c.name))?.amount
  try {
    await putBack(page, 'entities', [[item.id, { ...itemBefore!, heldBy: shop.id, quantity: 12, fields: [...(itemBefore!.fields as unknown[]), { key: 'Price', value: '5 copper' }] }]])
    await open(page, `${w}/p/${world.pageSlug(shop.name)}`)
    const sell = page.locator('.stock').getByRole('button', { name: 'Sold to the party' })
    const had = (await purse())!
    // An ordinary double click: two presses a tenth of a second apart.
    await sell.click()
    await page.waitForTimeout(100)
    await sell.click()
    await expect.poll(async () => (await getRecord(page, 'entities', item.id))?.quantity).toBe(11)
    await page.waitForTimeout(900)
    expect((await getRecord(page, 'entities', item.id))?.quantity).toBe(11)
    expect((await copies()).length).toBe(1)
    expect(await purse()).toBe(had - 5)
    // Two on purpose is two presses: the second sells from the stock as it is now, not as it was drawn.
    await sell.click()
    await expect.poll(async () => (await getRecord(page, 'entities', item.id))?.quantity).toBe(10)
    await expect.poll(async () => (await copies()).length).toBe(2)
    await expect.poll(purse).toBe(had - 10)
  } finally {
    const made = await copies()
    await putBack(page, 'entities', [[item.id, itemBefore], ...made.map((e) => [e.id, null] as [string, null])])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('Files: the example’s pictures have real names, each file says what uses it, and “Not used anywhere” filters', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/assets`)
  // Files are small tiles (PAGES-13): the name on the tile, where it is used in its tip, the rest on its card.
  const names = await page.locator('.asset-tile-name').allTextContents()
  expect(names.length).toBeGreaterThan(0)
  expect(names.filter((n) => /^[a-z]+:[a-z0-9-]+$/.test(n))).toEqual([])
  await expect(page.locator('.asset-tile-open').first()).toHaveAttribute('title', /Used by|Not used anywhere/)
  await page.locator('.asset-tile-open').first().click()
  await expect(page.locator('.asset-card')).toContainText(/Used by|Not used anywhere/)
  await page.keyboard.press('Escape')
  const all = await page.locator('.asset-tile').count()
  await page.getByLabel(/Not used anywhere/).check()
  expect(await page.locator('.asset-tile').count()).toBeLessThan(all)
})

test('the relationship web opens showing all of it, and Fit changes nothing', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/web`)
  const graph = page.locator('svg.web-graph').first()
  await expect(graph).toBeVisible()
  const opened = await graph.getAttribute('viewBox')
  await page.getByRole('button', { name: 'Fit' }).click()
  expect(await graph.getAttribute('viewBox')).toBe(opened)
  // Names stay at least about 11 px tall on screen.
  const tall = await graph.locator('.web-node text').first().evaluate((el) => el.getBoundingClientRect().height)
  expect(tall).toBeGreaterThan(10)
})

test('in the relationship web no name or word lies on another, however many ties two people have, and every name is inside the frame (HISTORY-7, PAINT-6)', async ({ page, world }) => {
  const tibbet = world.page('Tibbet Marlowe')
  const skarra = world.page('Skarra')
  await open(page, `/w/${world.slug}/web`)
  const before = await getRecord(page, 'entities', tibbet.id)
  try {
    const kinds = ['rival of', 'secretly the long-lost cousin of', 'owes', 'admires']
    await patchRecord(page, 'entities', tibbet.id, { relations: [...((before!.relations as unknown[]) ?? []), ...kinds.map((kind, i) => ({ id: `web-test-${i}`, to: skarra.id, kind }))] })
    for (const [w, h] of [
      [1440, 900],
      [390, 844],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await open(page, `/w/${world.slug}/web?focus=${tibbet.id}`)
      await expect(page.locator('.web-node').first()).toBeVisible()
      const bad = await page.locator('svg.web-graph').evaluate((svg) => {
        const frame = svg.getBoundingClientRect()
        const names = [...svg.querySelectorAll('.web-node')].map((g) => ({ text: g.querySelector('title')!.textContent!, r: g.querySelector('rect')!.getBoundingClientRect() }))
        const words = [...svg.querySelectorAll('.web-edge text')].map((t) => ({ text: t.textContent!, r: t.getBoundingClientRect() }))
        const all = [...names, ...words]
        return [
          ...names.filter((n) => n.r.left < frame.left || n.r.right > frame.right || n.r.top < frame.top || n.r.bottom > frame.bottom).map((n) => `off the edge: ${n.text}`),
          ...all.flatMap((a, i) => all.slice(i + 1).flatMap((b) => (a.r.left + 2 < b.r.right && a.r.right > b.r.left + 2 && a.r.top + 2 < b.r.bottom && a.r.bottom > b.r.top + 2 ? [`${a.text} / ${b.text}`] : []))),
        ]
      })
      expect(bad).toEqual([])
    }
  } finally {
    await putBack(page, 'entities', [[tibbet.id, before]])
  }
})

test('+ Relationship reads as a sentence, and a new name can be made a person where the world has none (HISTORY-17, JOURNEYS-14)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/web?focus=${world.page('Tibbet Marlowe').id}`)
  await page.getByRole('button', { name: '+ Relationship' }).click()
  const form = page.locator('form.add-relation')
  const kind = form.getByRole('combobox').first()
  await kind.fill('serves')
  await expect(form.locator('> span').first()).toHaveText('Tibbet Marlowe')
  await kind.fill('rival of')
  await expect(form.locator('> span').first()).toHaveText('Tibbet Marlowe is')
  await form.getByRole('button', { name: 'Cancel' }).click()

  await page.goto('/')
  const made = await page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const tx = idb.transaction(['worlds', 'entities'], 'readwrite')
          const now = Date.now()
          const row = { worldId: 'kin-test', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now }
          tx.objectStore('worlds').put({ id: 'kin-test', name: 'Kin Test', description: '', createdAt: now, updatedAt: now })
          tx.objectStore('entities').put({ ...row, id: 'kin-queen', type: 'npc', name: 'Queen Isolde' })
          tx.objectStore('entities').put({ ...row, id: 'kin-place', type: 'location', name: 'The Hall' })
          tx.objectStore('entities').put({ ...row, id: 'kin-event', type: 'event', name: 'The Crowning' })
          tx.oncomplete = () => (idb.close(), resolve('kin-queen'))
          tx.onerror = () => reject(tx.error)
        }
      }),
  )
  try {
    await open(page, `/w/kin-test/p/${made}`)
    await page.getByRole('button', { name: /^\+ Relationship/ }).first().click()
    const f = page.locator('form.add-relation')
    await f.getByRole('combobox').first().fill('is mother of')
    await f.locator('.relation-who input').fill('Alder Hale')
    await expect(page.locator('.page-picker-make-kinds button').first()).toHaveText(/Person|NPC/)
  } finally {
    await putBack(page, 'entities', [['kin-queen', null], ['kin-place', null], ['kin-event', null]])
    await putBack(page, 'worlds', [['kin-test', null]])
  }
})

test('+ Relationship stands at the top of the web’s side, and a family tree zooms and fits (HISTORY-31, PAGES-22)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/web?focus=${world.page('Tibbet Marlowe').id}`)
  await expect(page.getByRole('button', { name: '+ Relationship' })).toBeInViewport()
  await open(page, `/w/${world.slug}/web?view=family`)
  const tree = page.locator('.family-wrap .web-node').first()
  await expect(tree).toBeVisible()
  const wide = async () => (await tree.boundingBox())!.width
  const first = await wide()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(wide).toBeGreaterThan(first * 1.1)
  await page.getByRole('button', { name: 'Fit', exact: true }).click()
  await expect.poll(async () => Math.abs((await wide()) - first)).toBeLessThan(2)
})

test('+ New clock is one row of boxes, not a tall square (CAMPAIGN-4)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/clocks`)
  await page.getByRole('button', { name: '+ New clock' }).click()
  const box = (await page.getByLabel('What happens when it fills').boundingBox())!
  expect(box.height).toBeLessThan(60)
  expect(box.width).toBeGreaterThan(150)
})

test('on a phone, the timeline’s place filter shows “Everywhere” in full', async ({ page, world }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, `/w/${world.slug}/timeline`)
  const where = page.getByLabel('Where')
  await expect(where).toBeVisible()
  const fits = await where.evaluate((el) => {
    const s = el as HTMLSelectElement
    const probe = document.createElement('span')
    probe.style.font = getComputedStyle(s).font
    probe.textContent = 'Everywhere'
    document.body.append(probe)
    const need = probe.getBoundingClientRect().width
    probe.remove()
    return s.clientWidth >= need
  })
  expect(fits).toBe(true)
})

test('World settings say how much room the app takes on this device', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/settings?tab=device`)
  await expect(page.locator('.device-storage')).toContainText(/This device:/)
  await open(page, `/w/${world.slug}/settings?tab=data`)
  await expect(page.locator('.device-storage')).toContainText(/This device:/)
})

test('hand-written notes: Claude’s pasted reply becomes pages to look over, players see only what they know, and questions can be answered', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const cinderford = world.page('Cinderford')
  await open(page, `${w}/settings?tab=data`)
  const before = await getRecord(page, 'entities', cinderford.id)
  const reply = JSON.stringify({
    pages: [
      { name: 'Test Notes Hermit', type: 'npc', summary: 'Lives under the toll bridge', fields: [{ key: 'Role', value: 'Hermit' }], body: 'Feeds the crows by [[Cinderford]]’s bridge.', secrets: 'Was a Lantern deserter.', in: 'Cinderford', aliases: ['Old Crowman'], existing: '', known: false },
      { name: 'Test Notes Toll Gate', type: 'location', summary: 'Where the party paid twice', body: 'A rusted gate on the bridge.', secrets: 'The toll goes to the tab-keepers.', in: 'Cinderford', known: true },
      { name: 'Cinderford', type: 'location', summary: '', fields: [{ key: 'Notable for', value: 'should not double' }], body: 'Test note: the bell is cracked.', secrets: '', existing: 'Cinderford', known: false },
    ],
    sessions: [{ title: 'Test notes night', date: '12 March', notes: 'The party met [[Test Notes Hermit]].' }],
    unsure: ['Photo 1, the hermit’s nickname: “Crowman” or “Crewman”?', 'Photo 1: the frog in a crown in the margin: a joke, or a character?'],
  })
  let made: { pages: string[]; sessions: string[] } = { pages: [], sessions: [] }
  try {
    await page.getByRole('button', { name: 'Import hand-written notes' }).click()
    const dialog = page.getByRole('dialog', { name: 'Import hand-written notes' })
    // Nothing to read yet, so no Claude buttons.
    await expect(dialog.getByRole('link', { name: 'Open in Claude' })).toHaveCount(0)
    await dialog.getByPlaceholder('Paste notes from your phone').fill('Hermit under the bridge, feeds crows. SECRET: Lantern deserter.')
    await dialog.getByRole('button', { name: 'Paste a reply' }).click()
    await dialog.getByPlaceholder('Paste the reply here').fill(`Here you go:\n${reply}`)
    await dialog.getByRole('button', { name: 'Use this reply' }).click()

    // Questions and unclear words, each with an answer box; answers go back for another read.
    await expect(dialog.locator('.notes-check')).toContainText('Crowman')
    await expect(dialog.locator('.notes-check li')).toHaveCount(2)
    await dialog.getByRole('textbox', { name: 'Answer 2' }).fill('Just a joke, leave it out')
    await dialog.getByRole('button', { name: 'Read again with my answers' }).click()
    await expect(dialog.getByPlaceholder(/Bram, Ysolde/)).toHaveValue(/frog in a crown.*Just a joke, leave it out/s)
    await dialog.getByRole('button', { name: 'Paste a reply' }).click()
    await dialog.getByPlaceholder('Paste the reply here').fill(reply)
    await dialog.getByRole('button', { name: 'Use this reply' }).click()

    // The review: Cinderford going onto the page the world has; the toll gate players know ticked for them.
    const rows = dialog.locator('.notes-pages > li')
    await expect(rows).toHaveCount(4)
    await expect(rows.nth(0).getByRole('checkbox', { name: /Players can see this page/ })).not.toBeChecked()
    await expect(rows.nth(1).getByRole('checkbox', { name: /Players can see this page/ })).toBeChecked()
    await expect(rows.nth(2).getByRole('combobox', { name: 'Where it goes' })).toHaveValue(cinderford.id)
    await expect(rows.nth(2).getByRole('checkbox', { name: /Players can see the added notes/ })).not.toBeChecked()
    await expect(rows.nth(0).getByRole('combobox', { name: 'Where it goes' })).toHaveValue('')
    await dialog.getByRole('button', { name: 'Add 2 pages, update 1, add 1 session' }).click()
    await expect(toast(page)).toContainText('From your notes')
    await expect.poll(() => here(page)).toContain('/p/test-notes-hermit')

    const all = await page.evaluate(
      () =>
        new Promise<{ entities: Record<string, unknown>[]; sessions: Record<string, unknown>[] }>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const tx = req.result.transaction(['entities', 'sessions'], 'readonly')
            const e = tx.objectStore('entities').getAll()
            const s = tx.objectStore('sessions').getAll()
            tx.oncomplete = () => (req.result.close(), resolve({ entities: e.result, sessions: s.result }))
          }
        }),
    )
    const hermit = all.entities.find((e) => e.name === 'Test Notes Hermit')!
    const gate = all.entities.find((e) => e.name === 'Test Notes Toll Gate')!
    const night = all.sessions.find((s) => s.title === 'Test notes night')!
    made = { pages: [hermit.id as string, gate.id as string], sessions: [night.id as string] }
    expect(hermit).toMatchObject({ visibility: 'gm', type: 'npc', gmNotes: 'Was a Lantern deserter.', parentId: cinderford.id, aliases: ['Old Crowman'], gmTags: ['from my notes'], tags: [] })
    expect(gate).toMatchObject({ visibility: 'players', gmNotes: 'The toll goes to the tab-keepers.', body: 'A rusted gate on the bridge.' })
    expect(night).toMatchObject({ visibility: 'gm', date: '', entityIds: [hermit.id] })
    // Notes of a session already played are what happened, not a plan.
    expect(night.happened).toContain('12 March')
    expect(night.notes).toBe('')

    // Players can see Cinderford, so the added notes sit inside a GM-only block, and its own field isn't doubled.
    const town = await getRecord(page, 'entities', cinderford.id)
    expect(town!.body).toContain('### From my notes\n\n:::gm\nTest note: the bell is cracked.\n:::')
    expect((town!.fields as { key: string }[]).filter((f) => f.key === 'Notable for')).toHaveLength(1)
  } finally {
    await putBack(page, 'entities', [[cinderford.id, before], ...made.pages.map((id): [string, null] => [id, null])])
    await putBack(page, 'sessions', made.sessions.map((id): [string, null] => [id, null]))
    // The version of Cinderford kept in its history.
    await page.evaluate(
      (id) =>
        new Promise<void>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const tx = req.result.transaction('history', 'readwrite')
            const all = tx.objectStore('history').getAll()
            all.onsuccess = () => {
              for (const v of all.result as { id: string; entityId: string; at: number }[]) if (v.entityId === id && v.at > Date.now() - 10 * 60_000) tx.objectStore('history').delete(v.id)
            }
            tx.oncomplete = () => (req.result.close(), resolve())
          }
        }),
      cinderford.id,
    )
  }
})

test('the web’s side panel adds a relationship for the page in focus, and “Around…” finds someone by typing (CAMPAIGN-8, CAMPAIGN-15)', async ({ page, world }) => {
  // Someone already in the web, and someone they aren't tied to yet.
  const gerda = world.dump.entities.find((e) => e.type === 'npc' && !e.template && (e.relations ?? []).length > 1 && !e.name.includes('Fennick'))!
  await open(page, `/w/${world.slug}/web`)
  const before = await getRecord(page, 'entities', gerda.id)
  try {
    const around = page.getByRole('combobox', { name: 'Who’s in the middle' })
    await around.fill(gerda.name)
    await page.locator('.page-picker-list button', { hasText: gerda.name }).first().click()
    await expect.poll(() => new URL(page.url()).searchParams.get('focus')).toBe(gerda.id)
    const side = page.locator('.web-side')
    await expect(side.getByRole('heading', { name: gerda.name })).toBeVisible()
    await side.getByRole('button', { name: '+ Relationship' }).click()
    await side.getByRole('combobox', { name: 'Relationship' }).fill('keeps bees for')
    const who = side.getByRole('combobox', { name: 'Who' })
    await who.fill('fennick bott')
    await page.locator('.page-picker-list button', { hasText: 'Fennick Bottlebrook' }).click()
    await side.locator('.add-relation').getByRole('button', { name: 'Add' }).click()
    await expect(side.locator('.relation-list')).toContainText('keeps bees for Fennick Bottlebrook')
  } finally {
    await putBack(page, 'entities', [[gerda.id, before]])
  }
})
