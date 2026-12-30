import { expect, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { Entity, World } from '../src/db'
import { generateTavern } from '../src/generators'
import { ALE, COURSES, DISHES, dishById, twinsOf } from '../src/menu/dishes'
import { cleanCoins, coinsFor, lodging, MENU_CHOICES, MENU_COINS, menuItems, menuLines, menuMarkdown, priceText, recipeSearch, rollMenu, served, withMenu, type House, type Kitchen, type MenuChoices } from '../src/menu/menu'
import { readPrices } from '../src/purse'
import { splitSecrets } from '../src/secretText'

/**
 * A tavern's menu (src/menu/, on the Generators page), on a laptop.
 *
 * Without a browser: every dish is whole; whatever is chosen there is bread, ale and something from
 * the pot, nothing with meat on a fish day and nothing out of season; a mug of ale costs exactly
 * what the GM said and every price can be read back by the shop's own reader; ticked lines stay; the
 * menu's page text keeps its real-recipe links inside the GM's own passage and only ever points at
 * Medieval Cookery's search; putting a menu on a page swaps only the Menu section.
 *
 * In the example world: the menu maker rolls, follows the ale price and a fish day, puts a menu on
 * The Last Candle's page with Undo, makes it things to buy there (a second menu takes the first
 * one's place) with Undo, has no tavern of its own (with none, it sends you to Roll something new),
 * and the page's jump row goes to each part. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone (the Generators screen itself is checked by screens.spec.ts)')

/** The same numbers every time, so a menu can be rolled twice. */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
const HOUSES: House[] = [0, 1, 2, 3]
const KITCHENS: Kitchen[] = ['all', 'plain', 'english', 'french', 'spice']
const SEASONS: MenuChoices['season'][] = ['', 'winter', 'spring', 'summer', 'autumn']

test('every dish is whole', () => {
  expect(DISHES.length).toBeGreaterThanOrEqual(200)
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const d of DISHES) {
    expect(ids.has(d.id), d.id).toBe(false)
    ids.add(d.id)
    expect(names.has(d.name.toLowerCase()), d.name).toBe(false)
    names.add(d.name.toLowerCase())
    expect(d.id, d.id).toMatch(/^[a-z][a-z-]*$/)
    expect(COURSES, d.id).toContain(d.course)
    expect('cefx', d.id).toContain(d.fare)
    expect(d.cost, d.id).toBeGreaterThan(0)
    expect(d.house[0], d.id).toBeGreaterThanOrEqual(0)
    expect(d.house[1], d.id).toBeLessThanOrEqual(3)
    expect(d.house[0], d.id).toBeLessThanOrEqual(d.house[1])
    // The line reads on after the name, and the menu ends it.
    expect(d.says, d.id).toMatch(/^[\p{Ll}]/u)
    expect(d.says, d.id).not.toMatch(/[.!?]$/)
    // Nothing that would be a link, a heading or a secret passage on a page.
    for (const text of [d.name, d.says, d.unit ?? '']) expect(text, d.id).not.toMatch(/[[\]*_#`<>]|:::/)
    // Only the old English and French dishes send the GM to the real recipe.
    if (d.find) expect('ef', d.id).toContain(d.fare)
    // What has meat is no fish.
    if (d.course === 'meat') expect(d.flesh, d.id).toBe(true)
    if (d.course === 'fish') expect(d.flesh, d.id).toBeUndefined()
    for (const s of d.when ?? []) expect(['winter', 'spring', 'summer', 'autumn'], d.id).toContain(s)
  }
  expect(dishById(ALE)).toMatchObject({ name: 'Good ale', course: 'drink', cost: 1.5, house: [0, 3], fare: 'c' })
  // The owner's own asks: potatoes and tomatoes are in, and the spice road runs.
  expect(DISHES.filter((d) => /potato/.test(d.says)).length).toBeGreaterThanOrEqual(5)
  expect(DISHES.filter((d) => /tomato/.test(d.says)).length).toBeGreaterThanOrEqual(4)
  expect(DISHES.filter((d) => d.fare === 'x').length).toBeGreaterThanOrEqual(40)
})

test('whatever is chosen there is bread, ale and the pot; no meat on a fish day; nothing out of season', () => {
  let n = 0
  for (const house of HOUSES)
    for (const kitchen of KITCHENS)
      for (const season of SEASONS)
        for (const fishDay of [false, true]) {
          const choices: MenuChoices = { house, kitchen, season, fishDay, prices: 'fair' }
          const what = JSON.stringify(choices)
          for (let i = 0; i < 4; i++) {
            const menu = rollMenu(choices, { rnd: seeded(++n) })
            const lines = menuLines(menu, MENU_COINS)
            const of = (c: string) => lines.filter((l) => l.course === c)
            expect(lines[0].id, what).toBe(ALE)
            expect(of('bread').length, what).toBeGreaterThanOrEqual(1)
            expect(of('pottage').filter((l) => !l.out).length, what).toBeGreaterThanOrEqual(1)
            expect(new Set(lines.map((l) => l.id)).size, what).toBe(lines.length)
            // Never the same dish under its English and its French name.
            for (const l of lines) expect(twinsOf(l.id).filter((t) => lines.some((x) => x.id === t)), `${what}: ${l.id}`).toEqual([])
            for (const l of lines) {
              expect(served(l, choices), `${what}: ${l.id}`).toBe(true)
              if (fishDay) expect(l.flesh, `${what}: ${l.id}`).toBeUndefined()
              if (season && l.when) expect(l.when, `${what}: ${l.id}`).toContain(season)
              if (kitchen !== 'all') expect(['c', { plain: 'c', english: 'e', french: 'f', spice: 'x' }[kitchen]], `${what}: ${l.id}`).toContain(l.fare)
            }
            // A grander house has more on the board, and an alehouse neither a special nor a roast.
            if (house === 0) expect(lines.some((l) => l.special || l.out || l.course === 'meat'), what).toBe(false)
            if (house === 3 && !fishDay) expect(lines.length, what).toBeGreaterThanOrEqual(kitchen === 'plain' ? 16 : 20)
            expect(lines.filter((l) => l.special).length, what).toBeLessThanOrEqual(1)
            expect(lines.filter((l) => l.out).length, what).toBeLessThanOrEqual(1)
            expect(lodging(menu, MENU_COINS).length, what).toBeGreaterThanOrEqual(1)
          }
        }
  // The same dice, the same menu.
  expect(rollMenu(MENU_CHOICES, { rnd: seeded(7) })).toEqual(rollMenu(MENU_CHOICES, { rnd: seeded(7) }))
  // On a fish day the roasts' places go to fish.
  const lent = menuLines(rollMenu({ ...MENU_CHOICES, house: 3, fishDay: true }, { rnd: seeded(3) }), MENU_COINS)
  expect(lent.filter((l) => l.course === 'fish').length).toBe(5)
})

test('a ticked line stays through the next roll, whatever is chosen now', () => {
  const first = rollMenu({ ...MENU_CHOICES, house: 3 }, { rnd: seeded(11) })
  const keep = first.picks.filter((p) => dishById(p.id)!.course === 'meat')
  expect(keep.length).toBe(3)
  const next = rollMenu({ ...MENU_CHOICES, house: 0, fishDay: true }, { keep, rnd: seeded(12) })
  for (const p of keep) expect(next.picks.map((x) => x.id)).toContain(p.id)
  expect(next.picks.filter((p) => p.id === ALE).length).toBe(1)
  // A line that isn't a dish any more is let go.
  expect(rollMenu(MENU_CHOICES, { keep: [{ id: 'no-such-dish' }], rnd: seeded(1) }).picks.map((p) => p.id)).not.toContain('no-such-dish')
})

test('everything is priced beside a mug of ale, in one number and one coin the shop can read', () => {
  // Ale is what the GM said, whatever the coin.
  expect(priceText(1.5, { ale: 4, coin: 'cp' })).toBe('4 cp')
  expect(priceText(1.5, { ale: 1, coin: 'cp' })).toBe('1 cp')
  expect(priceText(1.5, { ale: 1, coin: 'sp' })).toBe('1 sp')
  expect(priceText(1.5, { ale: 2, coin: 'Silver' })).toBe('2 sp')
  expect(priceText(1.5, { ale: 1, coin: 'gp' })).toBe('1 gp')
  expect(priceText(1.5, { ale: 3, coin: 'credits' })).toBe('3 credits')
  // Small things never cost nothing; dear things climb to the next coin.
  expect(priceText(0.5, { ale: 1, coin: 'cp' })).toBe('1 cp')
  expect(priceText(0.5, { ale: 4, coin: 'cp' })).toBe('1 cp')
  expect(priceText(6, { ale: 4, coin: 'cp' })).toBe('16 cp')
  expect(priceText(14, { ale: 4, coin: 'cp' })).toBe('4 sp')
  expect(priceText(40, { ale: 4, coin: 'cp' })).toBe('11 sp')
  expect(priceText(40, { ale: 1, coin: 'sp' })).toBe('27 sp')
  expect(priceText(40, { ale: 1, coin: 'gp' })).toBe('27 gp')
  expect(priceText(40, { ale: 2, coin: 'pennies' })).toBe('53 pennies')
  // Cheap and dear move everything, ale too.
  expect(priceText(1.5, { ale: 4, coin: 'cp' }, 'cheap')).toBe('3 cp')
  expect(priceText(1.5, { ale: 4, coin: 'cp' }, 'dear')).toBe('6 cp')
  // Every dish, in three worlds' money, reads back as a price.
  for (const coins of [MENU_COINS, { ale: 1, coin: 'sp' }, { ale: 2, coin: 'marks' }])
    for (const d of DISHES) {
      const text = priceText(d.cost, coins)
      const read = readPrices(text)?.[0]
      expect(read, `${d.id}: ${text}`).toBeDefined()
      expect(`${read!.amount.toLocaleString('en')} ${read!.coin}`, d.id).toBe(text)
      expect(Number.isInteger(read!.amount), d.id).toBe(true)
    }
  // The setting read back: nonsense is the game's usual price.
  expect(cleanCoins(undefined)).toEqual({ ale: 4, coin: 'cp' })
  expect(cleanCoins({ ale: -3, coin: '<b>' })).toEqual({ ale: 4, coin: 'b' })
  expect(cleanCoins({ ale: Number.NaN, coin: '' }, coinsFor('Pathfinder 2e'))).toEqual({ ale: 1, coin: 'cp' })
  expect(cleanCoins({ ale: 2.5, coin: ' Crowns [x](y) ' })).toEqual({ ale: 2.5, coin: 'Crowns xy' })
  // Only letters the shop's reader knows: a coin it would misread is never kept.
  expect(cleanCoins({ ale: 2, coin: 'écu' })).toEqual({ ale: 2, coin: 'cu' })
  expect(cleanCoins({ ale: 2, coin: '$' })).toEqual({ ale: 2, coin: 'cp' })
  expect(readPrices(priceText(4, cleanCoins({ ale: 2, coin: 'złoty' })))?.[0].coin).toBe(cleanCoins({ ale: 2, coin: 'złoty' }).coin)
  expect(coinsFor('D&D 5e (2024)')).toEqual({ ale: 4, coin: 'cp' })
})

test('the menu on a page: players’ lines, then the real recipes for the GM alone; only the Menu section is swapped', () => {
  const menu = rollMenu({ ...MENU_CHOICES, house: 3, kitchen: 'english' }, { rnd: seeded(5) })
  const text = menuMarkdown(menu, MENU_COINS)
  expect(text.startsWith('### Menu\n')).toBe(true)
  expect(text).toContain('**To drink**\n- **Good ale**, a mug: the house’s own brew, a few days old. *4 cp*')
  expect(text).toContain('**A night here**')
  // Links only in the GM's passage, which closes the section, and only to Medieval Cookery's search.
  const gm = text.slice(text.indexOf(':::gm'))
  expect(text.slice(0, text.indexOf(':::gm'))).not.toMatch(/\]\(|https?:/)
  expect(gm.trimEnd().endsWith('\n:::')).toBe(true)
  const links = [...gm.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1])
  expect(links.length).toBeGreaterThan(3)
  for (const l of links) expect(l).toMatch(/^https:\/\/www\.medievalcookery\.com\/search\/search\.html\?term=[a-z%0-9-]+&file=all$/)
  expect(recipeSearch('payn pur-dew')).toBe('https://www.medievalcookery.com/search/search.html?term=payn%20pur-dew&file=all')
  // A plain kitchen has nothing to look up, so no passage at all.
  expect(menuMarkdown(rollMenu({ ...MENU_CHOICES, house: 0, kitchen: 'plain' }, { rnd: seeded(5) }), MENU_COINS)).not.toContain(':::')
  // None today: no price, and it isn't for sale.
  let out = menu
  for (let i = 0; !out.picks.some((p) => p.out); i++) out = rollMenu({ ...MENU_CHOICES, house: 2 }, { rnd: seeded(100 + i) })
  const gone = dishById(out.picks.find((p) => p.out)!.id)!
  expect(menuMarkdown(out, MENU_COINS)).toMatch(new RegExp(`- \\*\\*${gone.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\*\\*: none today \\(.+\\)\\.`))
  expect(menuItems(out, MENU_COINS).map((i) => i.name)).not.toContain(gone.name)
  expect(menuItems(out, MENU_COINS).length).toBe(out.picks.length - 1)
  for (const i of menuItems(out, MENU_COINS)) expect(i.summary, i.name).toMatch(/^\p{Lu}.*\.$/u)

  // Onto a page: the section is swapped, the rest stays.
  const page = 'A low room.\n\n### Menu\n- Small beer, 1 cp\n\n:::gm\n### Not a heading for players\nWatered.\n:::\n\n### Who is here\nPike.'
  expect(withMenu(page, '### Menu\nNEW')).toBe('A low room.\n\n### Menu\nNEW\n\n### Who is here\nPike.')
  expect(withMenu('A low room.\n\n## MENU\nold', '### Menu\nNEW')).toBe('A low room.\n\n### Menu\nNEW')
  expect(withMenu('A low room.\n\n### Menu of the day\nold', '### Menu\nNEW')).toBe('A low room.\n\n### Menu of the day\nold\n\n### Menu\nNEW')
  expect(withMenu('', '### Menu\nNEW')).toBe('### Menu\nNEW')
  // Its own sub-headings go with it; a heading of its level or above ends it.
  expect(withMenu('## Menu\n### Drinks\n- Beer\n### Food\n- Stew\n## Rooms\nTwo.', '### Menu\nNEW')).toBe('### Menu\nNEW\n\n## Rooms\nTwo.')
  // Secret passages are read as the page reads them, so a cut never opens one.
  const M = '### Menu\nNEW'
  const cases: [string, string][] = [
    // A secret inside a secret doesn't end the outer one early.
    ['Top.\n\n### Menu\n- Beer\n\n:::gm\nWatered.\n:::for Wren\nYou know.\n:::\n### The cellar\nThe keeper is a spy.\n:::\n\n### Who is here\nPike.', 'Top.\n\n### Menu\nNEW\n\n### Who is here\nPike.'],
    // A passage on one line is closed already: the sections after it stay.
    ['### Menu\n:::gm::: watered :::\n- Beer\n\n### Patrons\nPike.', '### Menu\nNEW\n\n### Patrons\nPike.'],
    ['### Menu\n:::for Wren::: half price :::\n- Beer\n\n### Patrons\nPike.', '### Menu\nNEW\n\n### Patrons\nPike.'],
    // A Menu heading inside a passage isn't the page's menu: it is left alone.
    [':::gm\n### Menu\nsecret prices\n:::\n\n### Patrons\nPike.', ':::gm\n### Menu\nsecret prices\n:::\n\n### Patrons\nPike.\n\n### Menu\nNEW'],
    // A passage never closed runs to the end of the page, and so does the section.
    ['Top.\n\n### Menu\n:::gm\nnever closed\n### Patrons\nThe keeper is a spy.', 'Top.\n\n### Menu\nNEW'],
    // A line that only looks like a marker is ordinary text.
    ['### Menu\n:::note\n- Beer\n\n### Patrons\nPike.', '### Menu\nNEW\n\n### Patrons\nPike.'],
    ['Top.\r\n\r\n### Menu\r\n- Beer\r\n\r\n### Patrons\r\nPike.', 'Top.\n\n### Menu\nNEW\n\n### Patrons\nPike.'],
  ]
  const forPlayers = (t: string) =>
    splitSecrets(t)
      .filter((x) => x.kind === 'text')
      .flatMap((x) => x.body.split('\n'))
      .map((l) => l.trim())
      .filter(Boolean)
  for (const [was, want] of [...cases, [page, 'A low room.\n\n### Menu\nNEW\n\n### Who is here\nPike.'] as [string, string]]) {
    const got = withMenu(was, M)
    expect(got, was).toBe(want)
    // Players get nothing they didn't have, but the new menu.
    const had = new Set([...forPlayers(was), ...forPlayers(M)])
    for (const line of forPlayers(got)) expect(had.has(line), `${JSON.stringify(was)}: ${line}`).toBe(true)
  }
  // Put on twice, there is still one menu.
  const twice = withMenu(withMenu(page, text), text)
  expect(twice.match(/^### Menu$/gm)?.length).toBe(1)
  expect(twice).toContain('### Who is here\nPike.')
})

test('a rolled tavern opens with today’s menu at this world’s prices', () => {
  for (let i = 0; i < 20; i++) {
    const t = generateTavern({ ale: 1, coin: 'sp' })
    expect(t.body).toContain('### Menu\n')
    expect(t.body).toContain('**Good ale**, a mug: the house’s own brew, a few days old. *1 sp*')
    expect(t.body).toContain('### Patrons')
    expect(t.body.indexOf('### Rumours')).toBeGreaterThan(t.body.indexOf('### Menu'))
    expect(t.fields[0].value).toMatch(/^\d+ (cp|sp|gp) a night$/)
  }
  // Opened with a menu of the menu maker's, it is that menu.
  const menu = rollMenu({ ...MENU_CHOICES, house: 3 }, { rnd: seeded(9) })
  expect(generateTavern(MENU_COINS, menu).body).toContain(menuMarkdown(menu, MENU_COINS))
})

const allPages = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Entity[]>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const all = req.result.transaction('entities', 'readonly').objectStore('entities').getAll()
          all.onsuccess = () => (req.result.close(), resolve(all.result as Entity[]))
        }
      }),
  )
const allHistory = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const all = req.result.transaction('history', 'readonly').objectStore('history').getAllKeys()
          all.onsuccess = () => (req.result.close(), resolve(all.result as string[]))
        }
      }),
  )
const section = (page: Page) => page.locator('#menu')
const priceOf = (page: Page, name: string) => section(page).locator('.menu-card li', { has: page.getByText(name, { exact: true }) }).locator('.menu-price')

test('the menu maker rolls, follows what ale costs and a fish day, and keeps a ticked line', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/generators?at=menu`)
  const worldBefore = (await getRecord(page, 'worlds', world.id)) as Row
  try {
    const menu = section(page)
    await expect(menu.getByRole('heading', { name: /A tavern’s menu/ })).toBeVisible()
    await expect(priceOf(page, 'Good ale')).toHaveText('4 cp')
    await expect(menu.getByRole('heading', { name: 'From the pot' })).toBeVisible()
    await expect(menu.getByRole('heading', { name: 'A night here' })).toBeVisible()

    // What ale costs is the GM's own setting, kept with the world and never on a page.
    await menu.getByRole('textbox', { name: 'What a mug of ale costs' }).fill('1')
    await menu.getByRole('textbox', { name: 'What a mug of ale costs' }).press('Enter')
    await menu.getByRole('textbox', { name: 'The coin ale is paid in' }).fill('sp')
    await menu.getByRole('textbox', { name: 'The coin ale is paid in' }).press('Enter')
    await expect(priceOf(page, 'Good ale')).toHaveText('1 sp')
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as unknown as World).gmScreen?.menuCoins).toEqual({ ale: 1, coin: 'sp' })

    // A merchant's table has more, and a fish day no roasts.
    await menu.getByRole('combobox', { name: 'Kind of house' }).selectOption({ label: 'A merchant’s table' })
    await expect(menu.getByRole('heading', { name: 'Off the spit' })).toBeVisible()
    expect(await menu.locator('.menu-card li').count()).toBeGreaterThanOrEqual(20)
    const roast = (await menu.locator('.menu-course', { has: page.getByRole('heading', { name: 'Off the spit' }) }).locator('strong').first().textContent())!
    await menu.getByRole('checkbox', { name: `Keep ${roast}` }).check()
    await menu.getByRole('button', { name: 'Roll again' }).click()
    await expect(menu.getByRole('checkbox', { name: `Keep ${roast}` })).toBeChecked()
    await menu.getByRole('checkbox', { name: `Keep ${roast}` }).uncheck()
    await menu.getByRole('checkbox', { name: 'A fish day (no meat)' }).check()
    await expect(menu.getByRole('heading', { name: 'Off the spit' })).toHaveCount(0)
    await expect(menu.getByRole('heading', { name: 'Fish' })).toBeVisible()

    // The Toolbox and search know it.
    await open(page, `/w/${world.slug}/more`)
    await expect(page.getByRole('link', { name: /Tavern menus/ }).first()).toBeVisible()
  } finally {
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('a menu goes onto a tavern’s page and into its stock, each with Undo; a second menu takes the first one’s place', async ({ page, world }) => {
  const inn = world.page('The Last Candle')
  await open(page, `/w/${world.slug}/generators?at=menu`)
  const innBefore = (await getRecord(page, 'entities', inn.id)) as Row
  const before = new Set((await allPages(page)).map((e) => e.id))
  const historyBefore = new Set(await allHistory(page))
  const mine = async () => (await allPages(page)).filter((e) => e.heldBy === inn.id && e.tags.includes('menu'))
  try {
    const menu = section(page)
    await menu.getByRole('combobox', { name: 'Whose menu it is' }).selectOption({ label: 'The Last Candle' })

    // Onto the page: the Menu section is this menu, the rest of the page is as it was.
    await menu.getByRole('button', { name: 'Put it on the page' }).click()
    await expect(page.locator('.undo-toast')).toContainText('The menu is on The Last Candle’s page')
    const now = (await getRecord(page, 'entities', inn.id)) as unknown as Entity
    expect(now.body).toContain('### Menu\n')
    expect(now.body).toContain('**Good ale**, a mug')
    expect(now.body).not.toContain('Four-and-six stew')
    expect(now.body).toContain('### Who is here')
    expect(now.body.match(/^### Menu$/gm)?.length).toBe(1)
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', inn.id)) as unknown as Entity).body).toBe((innBefore as unknown as Entity).body)

    // As things to buy: an item for each line that is on, with its price, shown like the tavern.
    await menu.getByRole('button', { name: 'Make it a shop' }).click()
    await expect(page.locator('.undo-toast')).toContainText('things to buy at The Last Candle')
    const first = await mine()
    expect(first.length).toBeGreaterThanOrEqual(8)
    const ale = first.find((e) => e.name === 'Good ale')!
    expect(ale).toMatchObject({ type: 'item', visibility: 'players', quantity: 24, summary: 'A mug. The house’s own brew, a few days old.' })
    expect(ale.fields).toEqual([{ key: 'Price', value: '4 cp' }])
    expect(first.every((e) => readPrices(e.fields[0].value)?.length === 1)).toBe(true)

    // Another menu: the first one's items go, and Undo brings them back.
    await menu.getByRole('button', { name: 'Roll again' }).click()
    await menu.getByRole('button', { name: 'Make it a shop' }).click()
    await expect(page.locator('.undo-toast')).toContainText(`in place of the ${first.length} from its last menu`)
    const second = await mine()
    // The first one's items were deleted the way any page is: they wait in Recently deleted.
    expect((await allHistory(page)).filter((id) => !historyBefore.has(id)).length).toBeGreaterThanOrEqual(first.length)
    expect(second.some((e) => first.some((f) => f.id === e.id))).toBe(false)
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await mine()).map((e) => e.id).sort()).toEqual(first.map((e) => e.id).sort())

    // The tavern's own page lists them as its stock.
    await open(page, `/w/${world.slug}/p/${inn.id}`)
    await expect(page.locator('#page-stock')).toContainText('Good ale')
    await expect(page.locator('#page-stock').getByRole('textbox', { name: 'Price of Good ale' })).toHaveValue('4 cp')
  } finally {
    const made = (await allPages(page)).filter((e) => !before.has(e.id))
    await putBack(page, 'entities', [[inn.id, innBefore], ...made.map((e): [string, null] => [e.id, null])])
    const history = (await allHistory(page)).filter((id) => !historyBefore.has(id))
    await putBack(page, 'history', history.map((id): [string, null] => [id, null]))
  }
})

test('one tavern maker (9a): the menu is for a tavern you have; with none, “Roll a tavern” goes to Roll something new', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/generators?at=menu`)
  const shops = (await allPages(page)).filter((e) => e.worldId === world.id && e.type === 'shop' && !e.template)
  const before = await Promise.all(shops.map(async (e): Promise<[string, Row]> => [e.id, (await getRecord(page, 'entities', e.id)) as Row]))
  try {
    const menu = section(page)
    // No tavern of its own: until one of yours is picked, its buttons wait.
    await expect(menu.getByRole('combobox', { name: 'Whose menu it is' })).toHaveValue('')
    await expect(menu.getByRole('option', { name: /new tavern/i })).toHaveCount(0)
    await expect(menu.getByRole('button', { name: /Make a tavern/ })).toHaveCount(0)
    await expect(menu.getByRole('button', { name: 'Put it on the page' })).toBeDisabled()
    await expect(menu.getByRole('button', { name: 'Make it a shop' })).toBeDisabled()
    await menu.getByRole('combobox', { name: 'Whose menu it is' }).selectOption({ label: 'The Last Candle' })
    await expect(menu.getByRole('button', { name: 'Put it on the page' })).toBeEnabled()
    await expect(page.getByRole('button', { name: /Make a tavern|tavern that sells/ })).toHaveCount(0)

    // With no tavern at all, it says so and sends you to the page's one tavern maker, on Tavern.
    for (const [id] of before) await patchRecord(page, 'entities', id, { template: true })
    await open(page, `/w/${world.slug}/generators?at=menu`)
    await page.locator('#roll').getByRole('button', { name: /Shop/ }).click()
    await expect(menu).toContainText('you have none yet')
    await expect(menu.getByRole('combobox', { name: 'Whose menu it is' })).toHaveCount(0)
    await menu.getByRole('button', { name: 'Roll a tavern' }).click()
    await expect(page.locator('#roll > h2')).toBeInViewport()
    await expect(page.locator('#roll').getByRole('button', { name: /Tavern/ })).toHaveClass(/\bon\b/)
    await expect(page.locator('#roll .generated')).toContainText('Menu')
  } finally {
    await putBack(page, 'entities', before)
  }
})

test('the jump row under the title goes to each part of Generators and says so in the address (9a)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/generators`)
  const row = page.getByRole('navigation', { name: 'Parts of Generators' })
  for (const [label, id] of [['Treasure', 'treasure'], ['Tavern menu', 'menu'], ['Tavern, shop, NPC', 'roll'], ['Dungeon or village', 'sites'], ['Names', 'names'], ['Tables', 'tables']]) {
    await row.getByRole('button', { name: label, exact: true }).click()
    await expect.poll(() => new URL(page.url()).searchParams.get('at')).toBe(id)
    await expect(page.locator(`#${id} h2`).first()).toBeInViewport()
  }
})
