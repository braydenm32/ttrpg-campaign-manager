import { expect, open, test } from './fixtures'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { Entity, World as WorldRecord } from '../src/db'
import { generateNpc, generateShop, generateTavern, npcMarkdown, npcToEntity } from '../src/generators'
import { generateName, NAME_STYLES, type NameStyle } from '../src/names'
import { CALENDAR_PRESETS } from '../src/calendar'
import { withA } from '../src/saying'
import { generateTreasure } from '../src/treasure'
import { gameOf, starterSheet } from '../src/sheetSetup'
import { bundledLine } from '../src/lookup/fetch'

/**
 * What the pre-launch audit's worldbuilding part found (WORLDBUILDING-2 to 28), on a laptop. Without a
 * browser: people rolled are described in whole sentences, names made read as names (WORDS-6), a small stash holds nothing dear and no pile
 * holds the same magic thing twice, Starfinder 1e has its own sheet. In the app: a tavern's rumours leave
 * nothing behind for players, the New campaign box keeps the world's own words for its game, a roll in a
 * worldbuilding world has only Copy and Save as page, the Desk's New page uses templates, readers of a
 * world with no game read People, and Claude is told about such a world in its own words.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

test('people rolled read as sentences, with “an” where it belongs (WORLDBUILDING-5)', () => {
  expect(withA('overly formal elf')).toBe('an overly formal elf')
  expect(withA('unicorn stable')).toBe('a unicorn stable')
  expect(withA('unimpressed guard')).toBe('an unimpressed guard')
  expect(withA('one-eyed smith')).toBe('a one-eyed smith')
  const wrong: string[] = []
  for (let i = 0; i < 3000; i++) {
    const n = generateNpc()
    const line = npcMarkdown(n).split('\n')[0]
    // “suspicious of strangers human guard” is no sentence: a manner like that comes after the person.
    if (!/^An? [a-z]/.test(line) || /\ba (?=[aeio])(?!one)/i.test(line) || /(strangers|busy) [a-z]/.test(line)) wrong.push(line)
    if (!/^[A-Z]/.test(npcToEntity('w', n).summary)) wrong.push(npcToEntity('w', n).summary)
  }
  for (let i = 0; i < 300; i++) {
    const tavern = generateTavern().body
    if (/\], a [aeio]/.test(tavern)) wrong.push(tavern)
    const shop = generateShop('magic').body
    if (shop.includes('???')) wrong.push(shop)
  }
  expect(wrong).toEqual([])
})

test('names made in every style read as names: no “Joriie”, “Millley” or “Woodwood”, no “Stag & Stag” or “Three Maiden” (WORDS-6)', () => {
  const slips: string[] = []
  for (const style of Object.keys(NAME_STYLES) as NameStyle[]) {
    for (let i = 0; i < 1500; i++) {
      for (const kind of ['person', 'place', 'tavern', 'ship'] as const) {
        const name = generateName(kind, style)
        if (/(\p{L})\1\1|aa|uu|aea|aei|[aei]ie\b|iey\b|\b(wood|hollow)\2\b|(\w+) & \3$|Three \w*[^sne]$/iu.test(name)) slips.push(name)
      }
    }
  }
  expect(slips).toEqual([])
})

test('no name dealt belongs to someone else’s book, and the ready-made calendars go by their own names with the keys worlds keep (WORDS-4)', () => {
  const taken: string[] = []
  for (const style of Object.keys(NAME_STYLES) as NameStyle[])
    for (let i = 0; i < 4000; i++) {
      for (const kind of ['person', 'place', 'tavern'] as const) {
        const name = generateName(kind, style)
        if (/galadriel|gimli|bilbo|samwise|khazad-?dum|malbolge|prancing/i.test(name)) taken.push(name)
      }
    }
  expect(taken).toEqual([])
  // A world keeps the key: changing one would lose its calendar's name.
  expect(Object.keys(CALENDAR_PRESETS)).toEqual(['harptos', 'golarion', 'eberron', 'greyhawk', 'exandria', 'earth', 'custom'])
  for (const [key, p] of Object.entries(CALENDAR_PRESETS)) {
    expect(p.calendar.preset).toBe(key)
    expect(p.label).not.toMatch(/realms|golarion|eberron|greyhawk|exandria|tal.dorei/i)
  }
})

test('a world already on a ready-made calendar keeps it, under its new name (WORDS-4)', async ({ page, world }) => {
  await page.goto('/')
  const own = structuredClone(CALENDAR_PRESETS.eberron.calendar)
  own.months[2].name = 'Our Therendor'
  const before = await patchRecord(page, 'worlds', world.id, { calendar: { ...own, today: { year: 999, month: 2, day: 5 } } })
  try {
    await open(page, `/w/${world.slug}/date?calendar=edit`)
    const which = page.getByLabel('Which calendar')
    await expect(which).toHaveValue('eberron')
    await expect(which.locator('option:checked')).toHaveText('Galifar')
    await expect(which).not.toContainText(/Forgotten Realms|Golarion|Eberron|Greyhawk|Exandria/)
    await expect(page.getByText('5 Our Therendor 999 YK').first()).toBeVisible()
    expect((await getRecord(page, 'worlds', world.id))!.calendar).toMatchObject({ preset: 'eberron', months: own.months })
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a small stash holds nothing worth over 500 gp, and no pile holds the same art, oddity or magic thing twice (WORLDBUILDING-17)', () => {
  const gp = (v?: string) => Number((v ?? '0').replace(/,/g, '').match(/\d+/)?.[0] ?? 0)
  let dear = 0
  const wrong: string[] = []
  for (let i = 0; i < 4000; i++) {
    for (const item of generateTreasure('stash').items) if (gp(item.value) > 500) wrong.push(`in a stash: ${item.name}, ${item.value}`)
    const hoard = generateTreasure('hoard')
    for (const item of hoard.items) {
      if (/\d{4}/.test(item.value ?? '')) wrong.push(`no comma: ${item.value}`)
      if (gp(item.value) >= 1000) dear++
    }
    const once = hoard.items.filter((x) => x.magic || !x.value).map((x) => x.name)
    if (new Set(once).size < once.length) wrong.push(`twice in a hoard: ${once.join(', ')}`)
  }
  expect(wrong).toEqual([])
  // A dragon's hoard is as rich as it was.
  expect(dear).toBeGreaterThan(1000)
})

test('Starfinder 1e has its own sheet: two armour classes, stamina and resolve; Pathfinder 1e keeps AC and CMD (WORLDBUILDING-7)', () => {
  expect(gameOf('Starfinder 1e')).toBe('sf1')
  expect(gameOf('Starfinder 2e')).toBe('pf2')
  expect(gameOf('Pathfinder 1e')).toBe('pf1')
  const keys = (system: string) => starterSheet(system, 'pc').map((f) => f.name)
  expect(keys('Starfinder 1e')).toEqual(expect.arrayContaining(['EAC', 'KAC', 'HP', 'Stamina', 'Resolve']))
  expect(keys('Starfinder 1e')).not.toContain('CMD')
  expect(keys('Pathfinder 1e')).toEqual(expect.arrayContaining(['AC', 'CMD']))
})

test('a rule kept in the app is summed up by what it is, never by its numbers cut short (WORLDBUILDING-8, 18)', async () => {
  const { readFile } = await import('node:fs/promises')
  for (const file of ['pf2e', 'sf2e']) {
    const { entries } = JSON.parse(await readFile(`public/rules/${file}.json`, 'utf8')) as { entries: { t: string; k: string; b: string }[] }
    const wrong = entries.filter((e) => /\[\[|\]\]/.test(e.b) || (e.k === 'Creature' && !/^Creature -?\d+( · .+)?$/.test(bundledLine(e))))
    expect(wrong.map((e) => `${file}: ${e.t}: ${bundledLine(e)}`)).toEqual([])
  }
})

test.describe('as a player', () => {
  test.use({ view: 'player' })
  test('a tavern revealed to players shows no Rumours heading and none of the rumours (WORLDBUILDING-11)', async ({ page, world }) => {
    const SECRET = 'the xyzzyplum is buried under the third barrel'
    const tavern = generateTavern()
    const body = tavern.body.replace('### Rumours\n', `### Rumours\n- ${SECRET}\n`)
    expect(body).toContain(SECRET)
    const id = 'test-rumour-tavern'
    await open(page, `/w/${world.slug}`)
    const like = (await getRecord(page, 'entities', world.page('The Last Candle').id))!
    try {
      await putBack(page, 'entities', [[id, { ...like, id, name: 'The Xyzzy Arms', slug: undefined, aliases: [], gmNotes: '', body, visibility: 'players' } as Row]])
      await open(page, `/w/${world.slug}/p/${id}`)
      await expect(page.getByRole('heading', { name: 'The Xyzzy Arms', level: 1 })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Patrons' })).toBeVisible()
      await expect(page.getByText('Rumours')).toHaveCount(0)
      expect(await page.locator('body').innerText()).not.toContain('xyzzyplum')
    } finally {
      await putBack(page, 'entities', [[id, null]])
    }
  })
})

test('the New campaign box shows and keeps the world’s own words for its game (WORLDBUILDING-2)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const before = await patchRecord(page, 'worlds', world.id, { system: 'Any system (5e notes for the GM)', hideGame: true })
  try {
    await open(page, `/w/${world.slug}?campaign=start`)
    const box = page.getByRole('dialog').getByRole('combobox', { name: 'Which game?' })
    await expect(box).toHaveValue('Any system (5e notes for the GM)')
    await expect(box.locator('option:checked')).toHaveText('Any system (5e notes for the GM)')
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a roll in a worldbuilding world has only Copy and Save as page (WORLDBUILDING-3), and a random table there no “Players can roll this” (14)', async ({ page, world }) => {
  const table = world.page('Sleeper Dreams')
  await open(page, `/w/${world.slug}`)
  const before = await patchRecord(page, 'worlds', world.id, { hideGame: true })
  try {
    await open(page, `/w/${world.slug}/p/${table.id}`)
    const roller = page.locator('.table-roller')
    await roller.getByRole('button', { name: 'Roll on Sleeper Dreams' }).click()
    const result = roller.locator('.table-result').first()
    await expect(result.getByRole('button', { name: /Copy/ })).toBeVisible()
    await expect(result.getByRole('button', { name: /Save as page/ })).toBeVisible()
    await expect(result.getByRole('button', { name: /What happened|Show this/ })).toHaveCount(0)
    await open(page, `/w/${world.slug}/p/${table.id}?edit=1`)
    await expect(page.getByText('Use each line once')).toBeVisible()
    await expect(page.getByText('Players can roll this')).toHaveCount(0)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('the Desk’s New page offers a kind’s template, as the sidebar’s New does (WORLDBUILDING-9)', async ({ page, world }) => {
  const templates = world.dump.entities.filter((e) => e.type === 'location' && (e as { template?: boolean }).template)
  expect(templates.length).toBeGreaterThan(0)
  await open(page, `/w/${world.slug}`)
  const menu = page.locator('.new-page-menu')
  await menu.locator(':scope > button').click()
  await menu.getByRole('menuitem', { name: 'Place', exact: true }).click()
  await expect(menu.getByRole('menuitem', { name: 'Blank page' })).toBeVisible()
  for (const t of templates) await expect(menu.getByRole('menuitem', { name: `From template: ${t.name}` })).toBeVisible()
})

test('a tie made Public in the same press as its page is not also listed as kept (JOURNEYS-15)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const base = (await getRecord(page, 'entities', world.page('Dannic Rook').id))!
  const plain = { ...base, slug: undefined, aliases: [], gmNotes: '', body: 'A cobbler.', summary: 'A cobbler', fields: [], tags: [], parentId: undefined, imageId: undefined, template: undefined }
  const ada = { ...plain, id: 'test-ada', name: 'Ada Quillfeather', visibility: 'gm', relations: [{ id: 'r-one', to: 'test-bo', kind: 'sister of', note: '' }, { id: 'r-two', to: 'test-bo', kind: 'owes money to', note: '' }] }
  const bo = { ...plain, id: 'test-bo', name: 'Bo Quillfeather', visibility: 'players', relations: [] }
  const before = await patchRecord(page, 'worlds', world.id, { hideGame: true })
  try {
    await putBack(page, 'entities', [[ada.id, ada as unknown as Row], [bo.id, bo as unknown as Row]])
    await open(page, `/w/${world.slug}/settings?tab=data&at=ready-to-publish`)
    const panel = page.locator('#settings-ready-to-publish')
    await panel.getByRole('button', { name: 'Choose what to make Public…' }).click()
    // Every group open, so the boxes can be reached.
    const unfold = () => panel.locator('details').evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)))
    await unfold()
    await panel.getByRole('checkbox', { name: 'Ada Quillfeather' }).first().check()
    await unfold()
    await panel.getByRole('checkbox', { name: /Ada Quillfeather sister of Bo Quillfeather/ }).check()
    await panel.getByRole('button', { name: 'Review and make 2 things public…' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('1 relationship between Public pages')
    // Only the other one, not ticked, stays.
    await expect(dialog).toContainText('1 relationship not marked “Public”')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
  } finally {
    await putBack(page, 'entities', [[ada.id, null], [bo.id, null]])
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('readers of a world with no game read People and Person, on Everything and on a page (WORLDBUILDING-28)', async ({ page, world }) => {
  await offline(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'wiki')
  try {
    await patchRecord(page, 'worlds', copy.id, { hideGame: true })
    await open(page, `/w/${copy.id}/everything`)
    const main = page.locator('main')
    await expect(main.getByText('People', { exact: true }).first()).toBeVisible()
    await expect(main.getByText(/\bNPCs?\b/)).toHaveCount(0)
    const person = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'players')!
    await open(page, `/w/${copy.id}/p/${person.id}@testcopy`)
    await expect(page.locator('.crumbs').getByRole('link', { name: 'People' })).toBeVisible()
  } finally {
    await copy.remove()
  }
})

test('Claude is told about a worldbuilding world in its own words (WORLDBUILDING-25)', async () => {
  const { buildingWorlds } = await import('../src/db')
  const { inWorldWords, markupNote, pageText } = await import('../src/ai/worldText')
  const world = { id: 'w-quiet', name: 'Quiet', system: '' } as WorldRecord
  const e = { id: 'e', worldId: world.id, type: 'npc', name: 'Ada', summary: 'A cobbler', body: '', gmNotes: 'She is the queen.', visibility: 'gm', tags: [], aliases: [], fields: [{ key: 'Age', value: '40', gm: true }], relations: [], status: 'dead' } as unknown as Entity
  const told = () => [markupNote(world), pageText(e, world, [e]), inWorldWords(world, "You are the Archivist for a tabletop roleplaying game master's world. The GM asks you questions.")].join('\n')
  expect(told()).toMatch(/Kind: npc|GM notes \(secret\)/)
  buildingWorlds.add(world.id)
  try {
    expect(told()).not.toMatch(/\bGM\b|\bNPC\b|\bplayers\b|game master/)
    expect(told()).toContain('Kind: person')
    expect(told()).toContain('She is the queen.')
  } finally {
    buildingWorlds.delete(world.id)
  }
})
