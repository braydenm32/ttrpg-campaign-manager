import { closeNote, expect, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'

/**
 * “Pages” (question 23, the owner's a): boxes that grow with their words, a shop that says how to stock it,
 * Ctrl+S that saves and stays, a template's prompt that stays a prompt, the names a page also has, the list
 * of pages to link to beside the word being typed, and the table of places in line.
 */
const LONG = 'Commoner with a herbalism kit and a healer’s kit: Medicine +5, Nature +4, Herbalism +5. Her salve is a healer’s kit that steadies one creature at 0 HP and gives back 1d6 on its first use each day.'

const blank = (world: World, id: string, more: Partial<Row>): Row => ({ id, worldId: world.id, type: 'npc', name: id, summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: Date.now(), updatedAt: Date.now(), ...more }) as Row
const editing = (page: Page) => page.locator('.editor')

test('a detail and the summary show all their words, on one line of text (PAGES-13)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', [['grow-test', blank(world, 'grow-test', { summary: LONG, fields: [{ key: 'Skills', value: LONG }] })]])
  try {
    await open(page, `/w/${world.slug}/p/grow-test?edit=1`)
    const value = page.getByRole('textbox', { name: 'Skills: value' })
    for (const box of [value, page.getByRole('textbox', { name: 'Summary' })]) {
      const [seen, all, line] = await box.evaluate((el) => [el.clientHeight, el.scrollHeight, parseFloat(getComputedStyle(el).lineHeight)])
      expect(all).toBeLessThanOrEqual(seen + 1)
      expect(seen).toBeGreaterThan(line * (device === 'phone' ? 3 : 1.8))
    }
    // Enter makes no second line, and pasted lines become one.
    await value.fill('one')
    await value.press('End')
    await value.press('Enter')
    await expect(value).toHaveValue('one')
    await value.fill('one\ntwo')
    await expect(value).toHaveValue('one two')
    // On a phone the value has the whole width under its name.
    if (device === 'phone') {
      const name = (await page.getByRole('textbox', { name: 'Detail', exact: true }).first().boundingBox())!
      const at = (await value.boundingBox())!
      expect(at.y).toBeGreaterThanOrEqual(name.y + name.height)
      expect(at.width).toBeGreaterThan(300)
    }
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  } finally {
    await open(page, `/w/${world.slug}`)
    await putBack(page, 'entities', [['grow-test', null]])
  }
})

test('an empty shop says so to its GM and takes an item there and then; players see nothing of it (PAGES-21)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  await putBack(page, 'entities', [
    ['shop-test', blank(world, 'shop-test', { type: 'shop', name: 'The Tin Lantern', visibility: 'players' })],
    ['lamp-test', blank(world, 'lamp-test', { type: 'item', name: 'Zinc lamp' })],
  ])
  const held = async () => (await getRecord(page, 'entities', 'lamp-test'))?.heldBy
  try {
    await open(page, `${w}/p/shop-test`)
    const stock = page.locator('#page-stock')
    await expect(stock).toContainText('Nothing for sale yet.')
    await expect(stock.getByText('Players can buy here')).toHaveCount(0)
    await stock.getByRole('button', { name: '+ Add an item' }).click()
    const find = stock.getByRole('combobox', { name: 'An item to sell here' })
    await expect(find).toBeFocused()
    await find.fill('Zinc')
    await stock.getByRole('option', { name: /Zinc lamp/ }).first().click()
    await expect.poll(held).toBe('shop-test')
    await expect(stock.locator('tbody tr')).toHaveCount(1)
    await expect(stock.getByText('Players can buy here')).toBeVisible()
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(held).toBeUndefined()
    await expect(stock).toContainText('Nothing for sale yet.')
    // Or a new one by its name.
    await find.fill('Zinc bucket')
    await stock.getByRole('option', { name: /as Item/ }).locator('button').click()
    await expect(stock.locator('tbody tr')).toHaveText(/Zinc bucket.*GM only/)

    await setView(page, world, 'player')
    await open(page, `${w}/p/shop-test`)
    await expect(page.getByRole('heading', { level: 1, name: /The Tin Lantern/ })).toBeVisible()
    await expect(stock).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('Zinc')
    await expect(page.getByRole('button', { name: '+ Add an item' })).toHaveCount(0)
  } finally {
    await setView(page, world, 'gm')
    await open(page, w)
    const made = await page.evaluate(() => new Promise<string[]>((ok) => {
      const r = indexedDB.open('ttrpg-campaign-manager')
      r.onsuccess = () => (r.result.transaction('entities').objectStore('entities').getAll().onsuccess = (e) => ok(((e.target as IDBRequest).result as { id: string; name: string }[]).filter((x) => x.name === 'Zinc bucket').map((x) => x.id)))
    }))
    await putBack(page, 'entities', [['shop-test', null], ['lamp-test', null], ...made.map((id): [string, null] => [id, null])])
  }
})

test('a template’s prompt is grey words in an empty box, and its page is called by its kind (PAGES-43, 44)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  await putBack(page, 'entities', [['prompt-test', blank(world, 'prompt-test', { type: 'faction', name: 'The Quiet Clerks', summary: 'Who they are, in one line', body: '### What they want', template: true })]])
  try {
    await open(page, `${w}/factions`)
    await page.getByRole('button', { name: /^\+ New faction/ }).click()
    await page.getByRole('menuitem', { name: 'From template: The Quiet Clerks' }).click()
    await expect(editing(page).locator('.title-input')).toHaveValue('New Faction')
    const summary = page.getByRole('textbox', { name: 'Summary' })
    await expect(summary).toHaveValue('')
    await expect(summary).toHaveAttribute('placeholder', /one line/i)
    await expect(editing(page)).toContainText('What they want')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  } finally {
    await open(page, w)
    await putBack(page, 'entities', [['prompt-test', null]])
  }
})

test('Ctrl+S saves and stays; a new page gets its own address as it is saved (PAGES-47, 44)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'a keyboard')
  const w = `/w/${world.slug}`
  await open(page, w)
  let id = ''
  try {
    await open(page, `${w}/npcs`)
    await page.getByRole('button', { name: /^\+ New NPC/ }).click()
    const blankPage = page.getByRole('menuitem', { name: 'Blank page' })
    if (await blankPage.count()) await blankPage.click()
    const title = editing(page).locator('.title-input')
    await title.fill('Zeb Underlamp')
    await page.keyboard.press('Control+s')
    await expect(page.locator('.editor-bar')).toContainText('Saved')
    await expect.poll(() => new URL(page.url()).pathname).toBe(`${w}/p/zeb-underlamp`)
    await expect(title).toHaveValue('Zeb Underlamp')
    const saved = () => page.evaluate(() => new Promise<{ id: string; summary: string } | undefined>((ok) => {
      const r = indexedDB.open('ttrpg-campaign-manager')
      r.onsuccess = () => (r.result.transaction('entities').objectStore('entities').getAll().onsuccess = (e) => ok(((e.target as IDBRequest).result as { id: string; name: string; summary: string }[]).filter((x) => x.name === 'Zeb Underlamp')[0]))
    }))
    id = (await saved())!.id
    // The writing goes on in the same place, and a second one keeps that too.
    const summary = page.getByRole('textbox', { name: 'Summary' })
    await summary.fill('Trims the lamps.')
    await page.keyboard.press('Control+s')
    await expect.poll(async () => (await saved())?.summary).toBe('Trims the lamps.')
    await expect(summary).toBeFocused()
    // Cancel takes back only what came after the last save.
    await summary.fill('Trims the lamps, badly.')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByRole('button', { name: 'Throw away my changes' }).click()
    await expect(editing(page)).toHaveCount(0)
    await expect(page.locator('.lead')).toHaveText('Trims the lamps.')
    expect((await saved())?.summary).toBe('Trims the lamps.')
  } finally {
    await open(page, w)
    if (id) await putBack(page, 'entities', [[id, null]])
  }
})

test('the page says what else it is called, to the GM only (PAGES-42)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const SECRET = 'Zathrik the Unnamed'
  await open(page, w)
  await putBack(page, 'entities', [['alias-test', blank(world, 'alias-test', { name: 'Old Marn', visibility: 'players', aliases: [SECRET] } as Partial<Row>)]])
  try {
    await open(page, `${w}/p/alias-test`)
    await expect(page.locator('.also-called')).toHaveText(`Also called ${SECRET}`)
    await setView(page, world, 'player')
    await open(page, `${w}/p/alias-test`)
    await expect(page.getByRole('heading', { level: 1, name: /Old Marn/ })).toBeVisible()
    expect(await page.content()).not.toContain('Zathrik')
  } finally {
    await setView(page, world, 'gm')
    await open(page, w)
    await putBack(page, 'entities', [['alias-test', null]])
  }
})

test('Relationships is in the jump row, its rows are in two columns, and the GM notes are as wide as the text (PAGES-45, 27)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}/p/${world.page('The Regency Council').id}`)
  await page.getByRole('navigation', { name: 'Parts of this page' }).getByRole('button', { name: 'Relationships', exact: true }).click()
  await expect(page.locator('#page-relations')).toBeInViewport()
  const rows = page.locator('.relation-rows > li')
  if (device === 'laptop') {
    const lefts = await rows.locator('.relation-tools').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)))
    expect(new Set(lefts).size).toBe(1)
  }
  const wide = (sel: string) => page.locator(sel).first().evaluate((e) => [Math.round(e.getBoundingClientRect().width), getComputedStyle(e).fontFamily])
  expect(await wide('#page-gm-notes')).toEqual(await wide('.entity-prose .markdown .secret'))
})

test('the pages to link to are listed beside the word being typed, in both editors (PAGES-46)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  await putBack(page, 'entities', [['at-test', blank(world, 'at-test', { body: Array.from({ length: 30 }, (_, i) => `Line ${i + 1}.`).join('\n\n') })]])
  try {
    await open(page, `${w}/p/at-test?edit=1`)
    const list = page.getByRole('listbox', { name: 'Link to a page' })
    const text = page.locator('.pm-host [contenteditable]').first()
    await text.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' @Reg')
    await expect(list).toBeVisible()
    const near = async (word: { top: number; bottom: number }) => {
      const box = (await list.boundingBox())!
      const gap = box.y >= word.bottom ? box.y - word.bottom : word.top - (box.y + box.height)
      expect(gap).toBeGreaterThanOrEqual(0)
      expect(gap).toBeLessThan(20)
    }
    await near(await page.evaluate(() => { const r = getSelection()!.getRangeAt(0).getBoundingClientRect(); return { top: r.top, bottom: r.bottom } }))
    await expect(list).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Enter')
    await expect(text.locator('.wikilink, [data-wikilink]').last()).toBeVisible()
    await expect(list).toHaveCount(0)

    // The plain Markdown box: its last line is where the word is.
    await page.getByRole('button', { name: 'Markdown', exact: true }).first().click()
    const plain = page.locator('.secret-textarea textarea').first()
    await plain.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('\n\nand @Reg')
    await expect(list).toBeVisible()
    const line = await plain.evaluate((el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); const end = r.top + parseFloat(s.borderTopWidth) + el.scrollHeight - el.scrollTop - parseFloat(s.paddingBottom); return { top: end - parseFloat(s.lineHeight || '20') * 1.3, bottom: end - 4 } })
    await expect(async () => {
      const box = (await list.boundingBox())!
      const mid = (line.top + line.bottom) / 2
      expect(Math.min(Math.abs(box.y - mid), Math.abs(box.y + box.height - mid))).toBeLessThan(45)
    }).toPass()
    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  } finally {
    await open(page, w)
    await putBack(page, 'entities', [['at-test', null]])
  }
})

test('places on one level start in one line, with an arrow or without (PAGES-25)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  await putBack(page, 'entities', [
    ['tree-a', blank(world, 'tree-a', { type: 'location', name: 'Treetest A' })],
    ['tree-b', blank(world, 'tree-b', { type: 'location', name: 'Treetest B', parentId: 'tree-a' })],
    ['tree-c', blank(world, 'tree-c', { type: 'location', name: 'Treetest C', parentId: 'tree-a' })],
    ['tree-d', blank(world, 'tree-d', { type: 'location', name: 'Treetest D', parentId: 'tree-c' })],
  ])
  try {
    await open(page, `${w}/locations`)
    const x = async (name: string) => (await page.locator('.tree').getByRole('link', { name, exact: true }).boundingBox())!.x
    await expect(page.locator('.tree').getByRole('link', { name: 'Treetest D', exact: true })).toBeAttached()
    expect(Math.abs((await x('Treetest B')) - (await x('Treetest C')))).toBeLessThan(1.5)
    expect(await x('Treetest B')).toBeGreaterThan((await x('Treetest A')) + 15)
    expect(await x('Treetest D')).toBeGreaterThan((await x('Treetest C')) + 15)
  } finally {
    await open(page, w)
    await putBack(page, 'entities', ['tree-a', 'tree-b', 'tree-c', 'tree-d'].map((id): [string, null] => [id, null]))
  }
})

test('a tag too long to keep whole says so (PAGES-44)', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'the same words on both')
  const w = `/w/${world.slug}`
  const who = world.page('The Regency Council').id
  await open(page, w)
  const before = await getRecord(page, 'entities', who)
  try {
    await open(page, `${w}/factions`)
    await page.getByRole('link', { name: 'Table', exact: true }).click()
    await page.getByRole('checkbox', { name: /The Regency Council/ }).check()
    await page.getByRole('button', { name: 'Tags', exact: true }).click()
    await page.getByRole('combobox', { name: 'Tag to add to the ticked pages' }).fill('a very long tag that nobody would ever want to read on a small card')
    await page.keyboard.press('Enter')
    await expect(page.locator('.undo-toast')).toContainText('A tag has room for 60 letters, so the end was left off.')
    await closeNote(page)
  } finally {
    await open(page, w)
    await patchRecord(page, 'entities', who, { tags: before!.tags })
    await putBack(page, 'entities', [[who, before]])
  }
})
