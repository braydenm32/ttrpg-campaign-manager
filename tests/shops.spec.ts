import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import type { Entity } from '../src/db'
import { itemItself, NOT_THE_ITEM, sameItem } from '../src/sameItem'
import { expect, open, test, type Page } from './fixtures'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * Shops that sell, PDFs and Obsidian (round 5, part 3), on a laptop:
 *  - a shop rolled in Generators (prices, town, stock) saves its stock as item pages in the shop, GM
 *    only, with their prices, so the Stock table works; a village sells nothing dear; a table named
 *    "Stock: …" is a kind of shop of your own;
 *  - a player who joined the world asks for something in a revealed shop ("I'd like this"): a question
 *    on the item's page, and a note to the GM's inbox; the GM's app shows who would like what;
 *  - a PDF in Files opens in a new tab;
 *  - "Update from Obsidian" refreshes pages whose note changed, leaves alone a page edited here unless
 *    ticked, and brings new notes in GM only; which note a page came from stays with the GM screen.
 *  - Party loot: part of a stack joins only the very same thing, by the rule the server's piles have, and
 *    its Undo never loses the ones that moved.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type Stored = Row & { template?: boolean;  worldId?: string; name?: string; type?: string; heldBy?: string; createdAt?: number; fields?: { key: string; value: string }[]; quantity?: number; body?: string; visibility?: string }

/** Every row of a table (pictures left out). */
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
const madeSince = async (page: Page, worldId: string, t0: number) => (await rows(page, 'entities')).filter((e) => e.worldId === worldId && (e.createdAt ?? 0) >= t0)
const forget = (page: Page, table: string, ids: string[]) => (ids.length ? putBack(page, table, ids.map((id): [string, null] => [id, null])) : Promise.resolve())

test('a rolled shop saves its stock as item pages with prices; a village sells nothing dear; a “Stock:” table is a shop of your own', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const t0 = Date.now()
  const tableId = 'stock-table-test'
  try {
    await open(page, `/w/${world.slug}/generators`)
    await page.getByRole('button', { name: 'Shop', exact: true }).click()
    await page.getByRole('combobox', { name: 'Kind of shop' }).selectOption('blacksmith')
    await page.getByRole('combobox', { name: 'Town' }).selectOption({ label: 'In a village' })
    await page.getByRole('combobox', { name: 'Stock' }).selectOption({ label: 'Full shelves' })
    const preview = page.locator('.card.generated')
    await expect(preview).toContainText('Stock')
    // A village blacksmith has every ordinary thing on the shelf, and no 300 gp blade.
    await expect(preview).toContainText('Dagger')
    await expect(preview).not.toContainText('Masterwork')
    await page.getByRole('button', { name: 'Save to world (GM only)' }).click()
    await expect(page.locator('#page-stock')).toBeVisible()
    const shop = (await madeSince(page, world.id, t0)).find((e) => e.type === 'shop')!
    const items = (await madeSince(page, world.id, t0)).filter((e) => e.type === 'item' && e.heldBy === shop.id)
    expect(items.length).toBe(8)
    expect(items.every((i) => i.visibility === 'gm' && /\d/.test(i.fields?.find((f) => f.key === 'Price')?.value ?? ''))).toBe(true)
    expect(items.every((i) => !i.quantity)).toBe(true)
    // The stock is in the Stock table, not written into the page's text.
    expect(shop.body).not.toContain('Dagger')
    await expect(page.locator('#page-stock tbody tr')).toHaveCount(8)
    await expect(page.locator('#page-stock')).toContainText('(GM only)')

    // A table named "Stock: …" is a kind of shop; its lines are "thing | price".
    await putBack(page, 'entities', [[tableId, { id: tableId, worldId: world.id, type: 'table', name: 'Stock: Spaceport chandler', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], entries: ['Plasma cell | 40 cr', 'Vac suit | 300 cr', '# a note, not a thing'], createdAt: t0, updatedAt: t0 } as Row]])
    await open(page, `/w/${world.slug}/generators`)
    await page.getByRole('button', { name: 'Shop', exact: true }).click()
    await page.getByRole('combobox', { name: 'Kind of shop' }).selectOption({ label: 'Spaceport chandler' })
    await page.getByRole('combobox', { name: 'Town' }).selectOption({ label: 'In a town' })
    await page.getByRole('combobox', { name: 'Prices' }).selectOption({ label: 'Fair prices' })
    await page.getByRole('combobox', { name: 'Stock' }).selectOption({ label: 'Full shelves' })
    await expect(preview).toContainText('Plasma cell')
    await expect(preview).toContainText('40 cr')
    await expect(preview).toContainText('Vac suit')
    await expect(preview).not.toContainText('a note, not a thing')
    // Steep prices: half as much again.
    await page.getByRole('combobox', { name: 'Prices' }).selectOption({ label: 'Steep prices' })
    await expect(preview).toContainText('60 cr')
  } finally {
    await forget(page, 'entities', [...(await madeSince(page, world.id, t0)).map((e) => e.id), tableId])
  }
})

test('a player asks for something in a revealed shop, and the GM’s app says who would like what', async ({ page, world }) => {
  // (a shop that isn't open for buying: in an open one a player buys rather than asks)
  const shop = world.dump.entities.find((e) => e.type === 'shop' && e.visibility === 'players' && !(e as { shopOpen?: boolean }).shopOpen)!
  const itemId = 'want-test-item'
  // The GM's side: an item in the shop, and the GM's inbox (pretend) open while the app is.
  const gm = await fakeRealtime(page)
  await open(page, `/w/${world.slug}`)
  const wasWorld = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  try {
    await putBack(page, 'entities', [[itemId, { id: itemId, worldId: world.id, type: 'item', name: 'Test Longsword', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'Price', value: '15 gp' }], heldBy: shop.id, createdAt: 1, updatedAt: 1 } as Row]])
    await open(page, `/w/${world.slug}/p/${shop.id}`)
    await expect.poll(() => [...gm.joined]).toContain(`realtime:gm:${world.id}`)
    gm.say(`gm:${world.id}`, 'signal', { id: 'sig-want', kind: 'want', who: 'Sam', entityId: itemId })
    const note = page.locator('.table-signal', { hasText: 'Sam' })
    await expect(note).toContainText(`Sam would like Test Longsword (15 gp), from ${shop.name}.`)
    await expect(note.getByRole('link', { name: 'Test Longsword' })).toBeVisible()
  } finally {
    await forget(page, 'entities', [itemId])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }

  // The player's side: a joined player's copy, with the item revealed in the shop.
  const player = await page.context().newPage()
  await offline(player)
  await fakeRealtime(player)
  const asked: Record<string, unknown>[] = []
  // A note to the GM's inbox goes to the realtime server's web address (httpSend), not over the live socket.
  const posted: { topic: string; event: string; payload: Record<string, unknown> }[] = []
  await player.route('**/realtime/v1/api/broadcast/**', async (route) => {
    const m = new URL(route.request().url()).pathname.match(/\/broadcast\/([^/]+)\/events\/([^/]+)$/)
    if (m) posted.push({ topic: decodeURIComponent(m[1]), event: decodeURIComponent(m[2]), payload: route.request().postDataJSON() })
    await route.fulfill({ status: 202, body: '' })
  })
  await player.route('**/rest/v1/rpc/ask_question', async (route) => {
    asked.push(route.request().postDataJSON())
    await route.fulfill({ status: 200, contentType: 'application/json', body: '"q-want"' })
  })
  await player.goto('/')
  const copy = await makePlayerCopy(player, world, 'member')
  const theirs = `${itemId}@mtestcop`
  try {
    await putBack(player, 'entities', [[theirs, { id: theirs, worldId: copy.id, type: 'item', name: 'Test Longsword', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'Price', value: '15 gp' }], heldBy: `${shop.id}@mtestcop`, createdAt: 1, updatedAt: 1 } as Row]])
    await open(player, `/w/${copy.id}/p/${shop.id}@mtestcop`)
    const stock = player.locator('#page-stock')
    await expect(stock).toContainText('15 gp')
    await stock.getByRole('button', { name: 'I’d like Test Longsword' }).click()
    await expect(stock).toContainText('Asked your GM')
    expect(asked[0].body).toBe(`I’d like this: Test Longsword (15 gp), from ${shop.name}.`)
    // The GM's own id for the item (a real copy's "@m1a2b3c4d" ending comes off; this pretend copy's doesn't look like one, so it stays).
    await expect.poll(() => posted.filter((m) => m.event === 'signal').map((m) => `${m.topic} ${m.payload.kind} ${m.payload.entityId}`)).toContain(`gm:testcopy want ${theirs}`)
  } finally {
    await forget(player, 'entities', [theirs])
    await copy.remove()
    await player.close()
  }
})

test('a PDF in Files opens in a new tab', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/assets`)
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF')
  await page.locator('input[type=file]').first().setInputFiles({ name: 'open-test.pdf', mimeType: 'application/pdf', buffer: pdf })
  const opener = page.getByRole('button', { name: 'Open open-test.pdf' })
  await expect(opener).toBeVisible()
  try {
    // What the app asks the browser to open (a headless browser has no PDF reader, so the new tab itself proves nothing).
    await page.evaluate(() => {
      const w = window as unknown as { opened: string[]; open: (u: string) => unknown }
      w.opened = []
      w.open = (u: string) => (w.opened.push(u), {})
    })
    await opener.click()
    const asked = await page.evaluate(async () => {
      const url = (window as unknown as { opened: string[] }).opened[0]
      const blob = await (await fetch(url)).blob()
      return { url, type: blob.type, start: (await blob.text()).slice(0, 8) }
    })
    expect(asked.url).toMatch(/^blob:/)
    expect(asked).toMatchObject({ type: 'application/pdf', start: '%PDF-1.4' })
    await expect(page.getByText('didn’t open a new tab')).toHaveCount(0)
  } finally {
    const mine = (await rows(page, 'assets')).filter((a) => a.name === 'open-test.pdf').map((a) => a.id)
    await forget(page, 'assets', mine)
  }
})

test('“Update from Obsidian” refreshes changed notes, asks about pages edited here, and adds new notes GM only', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const worldBefore = await getRecord(page, 'worlds', world.id)
  const t0 = Date.now()
  const vault = (notes: Record<string, string>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(notes).map(([k, v]) => [`Vault/${k}`, strToU8(v)]))))
  try {
    await open(page, `/w/${world.slug}/settings?tab=data`)
    const importArea = page.locator('#settings-import')
    await importArea.locator('.row', { hasText: 'Obsidian' }).locator('input[type=file]').first().setInputFiles({ name: 'vault.zip', mimeType: 'application/zip', buffer: vault({ 'People/Update Test Ada.md': 'Ada keeps bees.', 'People/Update Test Bo.md': 'Bo sells rope.' }) })
    await importArea.getByRole('button', { name: /^Import 2 pages/ }).click()
    await expect(importArea).toContainText('Added 2 pages')
    const made = await madeSince(page, world.id, t0)
    const ada = made.find((e) => e.name === 'Update Test Ada')!
    const bo = made.find((e) => e.name === 'Update Test Bo')!
    // Which note each page came from is kept with the GM screen, not on the page.
    const from = ((await getRecord(page, 'worlds', world.id)) as Row & { gmScreen: { fromNotes: Record<string, { file: string }> } }).gmScreen.fromNotes
    expect(from[ada.id].file).toBe('people/update test ada.md')
    expect(JSON.stringify(await getRecord(page, 'entities', ada.id))).not.toContain('people/')

    // Bo is edited here; then both notes change and a new one turns up.
    await patchRecord(page, 'entities', bo.id, { body: 'Bo sells rope. (My own note at the table.)' })
    const update = page.locator('#settings-update-notes')
    await update.locator('label', { hasText: '.zip or notes' }).locator('input[type=file]').setInputFiles({ name: 'vault.zip', mimeType: 'application/zip', buffer: vault({ 'People/Update Test Ada.md': 'Ada keeps bees, and owes the Reeve.', 'People/Update Test Bo.md': 'Bo sells rope and lamp oil.', 'People/Update Test Cy.md': 'Cy is new.' }) })
    await expect(update).toContainText('1 page to update from changed notes, 1 new note to add')
    await expect(update.getByRole('checkbox', { name: /Update Test Bo/ })).not.toBeChecked()
    await update.getByRole('button', { name: 'Update', exact: true }).click()
    await expect(update).toContainText('1 page updated, 1 new page added (GM only).')
    expect((await getRecord(page, 'entities', ada.id))!.body).toBe('Ada keeps bees, and owes the Reeve.')
    expect((await getRecord(page, 'entities', bo.id))!.body).toBe('Bo sells rope. (My own note at the table.)')
    const cy = (await madeSince(page, world.id, t0)).find((e) => e.name === 'Update Test Cy')!
    expect(cy.visibility).toBe('gm')

    // The same vault again: nothing has changed, except Bo, still waiting for a tick.
    await update.locator('label', { hasText: '.zip or notes' }).locator('input[type=file]').setInputFiles({ name: 'vault.zip', mimeType: 'application/zip', buffer: vault({ 'People/Update Test Ada.md': 'Ada keeps bees, and owes the Reeve.', 'People/Update Test Bo.md': 'Bo sells rope and lamp oil.', 'People/Update Test Cy.md': 'Cy is new.' }) })
    await expect(update).toContainText('0 pages to update from changed notes, 0 new notes to add')
    await update.getByRole('checkbox', { name: /Update Test Bo/ }).check()
    await update.getByRole('button', { name: 'Update', exact: true }).click()
    await expect(update).toContainText('1 page updated')
    expect((await getRecord(page, 'entities', bo.id))!.body).toBe('Bo sells rope and lamp oil.')
  } finally {
    await forget(page, 'entities', (await madeSince(page, world.id, t0)).map((e) => e.id))
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('what makes two items the same thing: the whole page but where it is, how many and when, as the server has it, and the same readers', () => {
  // The server's own list (item_itself), read from its file: one without the other would let a purchase and Party loot disagree.
  const sql = readFileSync('supabase/migrations/20261230150001_shop_piles.sql', 'utf8')
  const theirs = sql.match(/jsonb_strip_nulls\(item ([^)]*)\)/)![1].match(/'(\w+)'/g)!.map((k) => k.slice(1, -1))
  expect([...theirs].sort()).toEqual([...NOT_THE_ITEM].sort())
  const a = { id: 'a', worldId: 'w', type: 'item', name: 'Potion', summary: '', body: '', gmNotes: '', visibility: 'players', tags: ['x'], fields: [{ key: 'Price', value: '5 gp' }], createdAt: 1, updatedAt: 1, heldBy: 'party', quantity: 3 } as Entity
  const b = (more: Partial<Entity> & Record<string, unknown>) => ({ ...a, id: 'b', heldBy: 'pc', quantity: 1, createdAt: 2, updatedAt: 9, ...more }) as Entity
  expect(sameItem(a, b({}))).toBe(true)
  // The order of a page's keys and a field with nothing in it say nothing.
  expect(sameItem(a, b({ campaignId: undefined, fields: [{ value: '5 gp', key: 'Price', to: undefined }] }))).toBe(true)
  for (const more of [
    { name: 'Elixir' }, { summary: 'Red.' }, { body: 'x' }, { gmNotes: 'x' }, { tags: [] }, { gmTags: ['cursed'] }, { aliases: ['Brew'] }, { imageId: 'pic' }, { campaignId: 'c' }, { parentId: 'p' }, { relations: [{ to: 'z', kind: 'x' }] },
    { fields: [{ key: 'Price', value: '6 gp' }] }, { fields: [{ key: 'Price', value: '5 gp', gm: true }] }, { fields: [] }, { aFieldOfTomorrow: 1 },
    { visibility: 'gm' }, { revealedTo: ['sam'] }, { revealAt: 5 },
  ] as Record<string, unknown>[])
    expect(sameItem(a, b(more)), JSON.stringify(more)).toBe(false)
  expect(sameItem(a, a)).toBe(false)
  expect(sameItem({ ...a, template: true }, b({ template: true }))).toBe(false)
  expect(itemItself(a)).toBe(itemItself(b({})))
})

test('Party loot: part of a stack joins the very same thing and no other, and Undo never loses the ones that moved', async ({ page, world }) => {
  test.setTimeout(120_000)
  await open(page, `/w/${world.slug}/loot`)
  const pc = (await rows(page, 'entities')).find((e) => e.type === 'pc' && e.worldId === world.id && !e.template)!
  const S = 'SECRETMARK'
  const potion = (id: string, more: Record<string, unknown>) => ({ id, worldId: world.id, type: 'item', name: 'ZZ Potion', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], aliases: [], relations: [], fields: [], createdAt: 1, updatedAt: 1, ...more }) as Row
  const strong = { fields: [{ key: 'Heals', value: '8d4+8' }, { key: 'Cursed', value: S, gm: true }], tags: ['supreme'] }
  const potions = async () => (await rows(page, 'entities')).filter((e) => e.name === 'ZZ Potion' && e.worldId === world.id)
  const has = async () => (await potions()).map((e) => `${e.quantity ?? 1} ${e.heldBy === 'party' ? 'party' : 'theirs'} ${e.fields![0].value}${JSON.stringify(e).includes(S) ? ' cursed' : ''}`).sort()
  const note = page.locator('.undo-toast')
  const start = async (theirs: Row) => {
    await forget(page, 'entities', (await potions()).map((e) => e.id))
    await putBack(page, 'entities', [['zz-stack', potion('zz-stack', { quantity: 3, heldBy: 'party', ...strong })], [theirs.id, theirs]])
    await open(page, `/w/${world.slug}/loot`)
  }
  const moveTwo = async () => {
    await page.locator('select[aria-label="Who carries ZZ Potion"]').filter({ has: page.locator('option[value="party"]:checked') }).selectOption(pc.id)
    await page.getByRole('textbox', { name: 'How many ZZ Potion to move' }).fill('2')
    await page.getByRole('button', { name: 'Move', exact: true }).click()
    await expect(note).toContainText('2 of “ZZ Potion” are with')
  }
  const undo = () => note.getByRole('button', { name: 'Undo' }).click()
  try {
    // A weaker one with the same name: the two stay a page of their own, details, secret and tag with them.
    await start(potion('zz-theirs', { heldBy: pc.id, fields: [{ key: 'Heals', value: '2d4+2' }] }))
    await moveTwo()
    expect(await has()).toEqual(['1 party 8d4+8 cursed', '1 theirs 2d4+2', '2 theirs 8d4+8 cursed'])
    await undo()
    await expect.poll(has).toEqual(['1 theirs 2d4+2', '3 party 8d4+8 cursed'])

    // The very same thing: one pile of three, and Undo takes two off it again.
    await start(potion('zz-theirs', { heldBy: pc.id, ...strong }))
    await moveTwo()
    expect(await has()).toEqual(['1 party 8d4+8 cursed', '3 theirs 8d4+8 cursed'])
    await undo()
    await expect.poll(has).toEqual(['1 theirs 8d4+8 cursed', '3 party 8d4+8 cursed'])

    // The page they joined is gone by the time Undo is pressed: the number goes back on the first one, and the note says so.
    await start(potion('zz-theirs', { heldBy: pc.id, ...strong }))
    await moveTwo()
    await putBack(page, 'entities', [['zz-theirs', null]])
    await undo()
    await expect.poll(has).toEqual(['3 party 8d4+8 cursed'])
    await expect(note).toContainText('2 of “ZZ Potion” are back where they came from.')

    // The first page is gone: nothing is taken off the other, and the note says so.
    await start(potion('zz-theirs', { heldBy: pc.id, ...strong }))
    await moveTwo()
    await putBack(page, 'entities', [['zz-stack', null]])
    await undo()
    await expect(note).toContainText('stays with')
    expect(await has()).toEqual(['3 theirs 8d4+8 cursed'])
  } finally {
    await forget(page, 'entities', (await potions()).map((e) => e.id))
  }
})
