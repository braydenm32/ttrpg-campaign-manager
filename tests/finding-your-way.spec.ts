import { everyWordNear, folded, readQuery } from '../src/finder'
import { TOOLS } from '../src/nav'
import { expect, here, open, setView, test, type Device, type Page } from './fixtures'
import { getRecord } from './lib/records'
import type { World } from './lib/world'

/**
 * “Finding your way” (question 23, the owner's a): search offers to make a page nobody has, knows a slip in a
 * short word, “install” and “next day”; a tool that lives on a page says so; Find a setting on a phone; one
 * sheet of keyboard shortcuts; the Desk's two columns; two kinds never get one name.
 */
async function search(page: Page, device: Device, words: string) {
  if (device === 'phone') await page.getByRole('button', { name: 'Search', exact: true }).click()
  else await page.keyboard.press('Control+k')
  const dialog = page.getByRole('dialog', { name: 'Search' })
  await dialog.getByRole('textbox').fill(words)
  return dialog
}

test('a name nobody has can be made a page from search, never by one Enter (FRAME-34)', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  const box = await search(page, device, 'Orlan Vetch')
  await expect(box).toContainText('Nothing matches. Make a page called “Orlan Vetch”?')
  await expect(box.getByRole('option').filter({ hasText: 'Orlan Vetch' })).toHaveCount(5)
  // Pressed by habit, Enter only lights the first line; typing again puts the light out.
  await page.keyboard.press('Enter')
  await expect(box).toBeVisible()
  await expect(box.locator('li.active')).toHaveText(/New NPC: Orlan Vetch/)
  await box.getByRole('textbox').fill('Orlan Vetchling')
  await expect(box).toContainText('New NPC: Orlan Vetchling')
  await expect(box.locator('li.active')).toHaveCount(0)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(box.locator('li.active')).toHaveText(/New Place: Orlan Vetchling/i)
  await page.keyboard.press('Enter')
  await expect(page.locator('.editor .title-input')).toHaveValue('Orlan Vetchling')
  // Nothing is in the world until it is saved.
  expect(await page.evaluate(() => new Promise((ok) => {
    const r = indexedDB.open('ttrpg-campaign-manager')
    r.onsuccess = () => (r.result.transaction('entities').objectStore('entities').getAll().onsuccess = (e) => ok(((e.target as IDBRequest).result as { name: string }[]).filter((x) => x.name.startsWith('Orlan')).length))
  }))).toBe(0)
})

test('a player is never offered a page to make', async ({ page, world, device }) => {
  await setView(page, world, 'player')
  await open(page, `/w/${world.slug}`)
  const box = await search(page, device, 'Orlan Vetch')
  await expect(box).toContainText('Nothing matches.')
  await expect(box).not.toContainText('Make a page')
})

test('two letters swapped in a word of four are forgiven, one letter wrong is not', () => {
  const near = (typed: string, name: string) => everyWordNear(readQuery(typed), [folded(name)])
  expect(near('sbae hallows', 'Sabe Hallows')).toBe(true)
  expect(near('fogg', 'Fog of war')).toBe(true)
  for (const [typed, name] of [['date', 'Data and backups'], ['sabe', 'Same again'], ['abse', 'Base camp'], ['map', 'Amp']]) expect(near(typed, name), typed).toBe(false)
})

test('“install” and “keyboard shortcuts” each come first and go where the words say', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  let box = await search(page, device, 'install')
  await expect(box.getByRole('option').first()).toContainText('Keep the app on this device')
  await page.keyboard.press('Enter')
  await expect.poll(() => here(page)).toBe(`${w}/settings?tab=device&at=install`)
  await expect(page.locator('#settings-install')).toContainText('Add to Home Screen')

  box = await search(page, device, 'keyboard shortcuts')
  await expect(box.getByRole('option').first()).toContainText('Keyboard shortcuts')
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toContainText('Save the page and keep writing')
  // It opens over the screen you were on.
  expect(here(page)).toBe(`${w}/settings?tab=device&at=install`)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
})

test('? opens the list of keys, but not while typing, not at the Lectern, and not once switched off', async ({ page, world, device }) => {
  test.skip(device === 'phone', 'a keyboard')
  const w = `/w/${world.slug}`
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await open(page, `${w}/npcs`)
  await page.keyboard.press('Shift+?')
  await expect(sheet).toContainText('At the Lectern')
  await page.keyboard.press('Escape')
  await page.getByPlaceholder(/^Filter|^Find/).first().click()
  await page.keyboard.press('Shift+?')
  await expect(sheet).toHaveCount(0)
  // The Lectern has its own short list under the key, and the whole one a press away.
  await open(page, `${w}/s/${world.session(1).id}/lectern`)
  await expect(page.getByRole('heading', { name: 'Initiative' })).toBeVisible()
  await page.keyboard.press('Shift+?')
  await expect(page.locator('.lectern-keys')).toBeVisible()
  await expect(page.locator('.shortcuts-sheet')).toHaveCount(0)
  await page.getByRole('button', { name: 'All the app’s shortcuts' }).click()
  await expect(page.locator('.shortcuts-sheet')).toBeVisible()
  await expect(page.locator('.lectern-keys')).toHaveCount(0)
  await page.evaluate(() => localStorage.setItem('lectern.keys', 'off'))
  await open(page, `${w}/npcs`)
  await page.keyboard.press('Shift+?')
  await page.waitForTimeout(300)
  await expect(sheet).toHaveCount(0)
  await page.evaluate(() => localStorage.removeItem('lectern.keys'))
})

test('a player’s list of keys has none of the GM’s', async ({ page, world, device }) => {
  await setView(page, world, 'player')
  await open(page, `/w/${world.slug}`)
  await search(page, device, 'shortcuts')
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(sheet).toContainText('Move your token')
  await expect(sheet).not.toContainText(/Lectern|Drawing a map|Writing/)
})

test('a tool that lives on a page says what to do on the list it opens (FRAME-33)', async ({ page, world, device }) => {
  const f = { worldId: 'x', viewer: 'gm' as const, sessionId: 's', campaignId: 'c' }
  const tools = TOOLS.filter((t) => t.who.includes('gm') && ['pagehistory', 'mergepages', 'happened', 'printpage', 'pinpage', 'wants', 'dress', 'arms', 'tags', 'copyworld', 'margin'].includes(t.id))
  expect(tools).toHaveLength(11)
  for (const t of tools) {
    await open(page, `/w/${world.slug}${t.to(f)!.replace('/w/x', '')}`)
    await expect(page.locator('.map-tool-asked'), t.id).toHaveText(device === 'phone' ? /^(?!.*\bclick).*\btap|tick|open/i : /click|tick|open/)
  }
  await setView(page, world, 'player')
  await open(page, `/w/${world.slug}/everything?for=mergepages`)
  await expect(page.locator('.map-tool-asked')).toHaveCount(0)
})

test('Find a setting is over the cards on a phone too (FRAME-39)', async ({ page, world, device }) => {
  test.skip(device !== 'phone', 'the laptop has it over its list of sections')
  await open(page, `/w/${world.slug}/settings`)
  await page.getByRole('searchbox', { name: 'Find a setting' }).fill('dark')
  await expect(page.locator('.settings-cards > li')).toHaveCount(1)
  await page.locator('.settings-found').getByRole('link', { name: /Dark or light look/ }).click()
  await expect.poll(() => here(page)).toContain('tab=device')
})

test('Features has its two switches under a heading of their own (FRAME-32)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/settings?tab=features`)
  const list = page.locator('.feature-heading', { hasText: 'Switched on and off here' }).locator('+ .feature-list')
  await expect(list.locator('> li')).toHaveCount(2)
  await expect(list.getByRole('switch')).toHaveCount(2)
})

/** Kinds of page, as they are kept. */
const kinds = async (page: Page, world: World) => ((await getRecord(page, 'worlds', world.id)) as { customTypes?: { one: string }[] }).customTypes?.map((c) => c.one) ?? []

test('two kinds of page never get one name (FRAME-44)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/settings?at=kinds`)
  const had = await kinds(page, world)
  const name = page.getByPlaceholder('Name, e.g. Ship')
  const add = page.getByRole('button', { name: '+ New kind' })
  await name.fill('Ship')
  await add.click()
  await expect.poll(() => kinds(page, world)).toEqual([...had, 'Ship'])
  await name.fill('ships')
  await add.click()
  await expect(page.getByRole('alert').filter({ hasText: 'You already have Ship.' })).toBeVisible()
  await expect(name).toHaveValue('ships')
  // One of the app's own kinds counts too.
  await name.fill('Faction')
  await add.click()
  await expect(page.getByRole('alert').filter({ hasText: 'You already have Faction.' })).toBeVisible()
  await name.fill('Barge')
  await add.click()
  await expect.poll(() => kinds(page, world)).toEqual([...had, 'Ship', 'Barge'])
  // Renaming one to another's name keeps the name it had.
  const last = page.locator('.custom-types li').last().getByRole('textbox', { name: 'Name for one' })
  await expect(last).toHaveValue('Barge') // its row is drawn a moment after it is saved: before that, the last row is Ship's
  await last.fill('Ship')
  await last.blur()
  await expect(page.getByRole('alert').filter({ hasText: 'The kind keeps the name it had.' })).toBeVisible()
  await expect(page.locator('.custom-types li').last().getByRole('textbox', { name: 'Name for one' })).toHaveValue('Barge')
  expect(await kinds(page, world)).toEqual([...had, 'Ship', 'Barge'])
})

test('a key that doesn’t look like Anthropic’s says so (FRAME-44)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/settings?tab=device&at=ai-keys`)
  const box = page.getByLabel(/^Anthropic API key/)
  try {
    await box.fill('not a key')
    await expect(page.getByRole('alert').filter({ hasText: 'doesn’t look like an Anthropic key' })).toBeVisible()
    await box.fill('sk-ant-made-up')
    await expect(page.getByRole('alert').filter({ hasText: 'doesn’t look like' })).toHaveCount(0)
  } finally {
    // (the browser is shared: a key left in it brings Claude's boxes to every screen after this)
    await box.fill('')
  }
})

test('on the Desk each column stacks by itself, and a phone keeps its order (FRAME-41)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const at = async (sel: string) => (await page.locator(sel).first().boundingBox())!
  await expect(page.locator('.coming-up')).toBeVisible()
  await expect(page.locator('.desk-clocks')).toBeVisible()
  const clocks = await at('.desk-clocks')
  const coming = await at('.coming-up')
  const needs = await at('.needs-you')
  if (device === 'phone') {
    expect(clocks.y).toBeGreaterThan(needs.y)
    expect(coming.y).toBeGreaterThan(clocks.y)
    expect(coming.y).toBeGreaterThan((await at('.desk-party')).y)
  } else {
    expect(coming.x).toBe(clocks.x)
    expect(coming.y - clocks.y - clocks.height).toBeLessThan(24)
  }
})
