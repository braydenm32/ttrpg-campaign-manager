import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { planCopy } from '../src/copyPages'
import type { Entity } from '../src/db'
import { cleanChoices, passes } from '../src/tableChoices'
import { cleanTag, tagChanges, tagCounts, withoutTag, withRenamed, withTag } from '../src/tags'
import { fold } from '../src/text'
import { setAside, withKind } from '../src/kindChange'
import { afterKindChanges } from '../src/nesting'

/**
 * The table of pages, the leftovers (on a laptop): a filter on each column, choices kept with the
 * world, ticking several pages to change them together, the tag manager, and copying pages into
 * another world.
 *
 * Without a browser: the sums for tags (add, take off, rename, fold two into one, count), for a
 * column's filter, for choices that come from somewhere else, and for what a copy of some pages in
 * another world holds and leaves behind.
 *
 * In the example world: filters narrow the factions and are remembered with the world, not the
 * device (a player's stay on their device and never touch the world); ticked factions are revealed
 * after the same review a page gets, tagged, moved under another and deleted, each with an Undo; ticked
 * pages are given another kind, which names what the new kind has no place for and never lets anyone
 * read more (JOURNEYS-31);
 * the tag manager renames a tag everywhere, folds it into another and takes it off; two factions
 * are copied into a second world as GM-only pages that keep their tie to each other. Each test puts
 * back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone, where the table scrolls sideways')

const toast = (page: Page) => page.locator('.undo-toast')
const row = async (page: Page, id: string) => (await getRecord(page, 'entities', id)) as unknown as Entity
type WorldRow = Row & { gmScreen?: { pages: string[]; rolls: unknown[]; tables?: Record<string, { filters?: Record<string, string>; cols?: string[]; on?: boolean }> } }
const worldOf = async (page: Page, id: string) => (await getRecord(page, 'worlds', id)) as WorldRow

test('tags: add, take off, rename, fold two into one, and count', () => {
  expect(cleanTag('  #war   of  ash ')).toBe('war of ash')
  expect(withTag(['Orcs'], 'orcs')).toEqual(['Orcs'])
  expect(withTag(['Orcs'], ' elves ')).toEqual(['Orcs', 'elves'])
  expect(withTag(undefined, '')).toEqual([])
  expect(withoutTag(['Orcs', 'elves'], 'ORCS')).toEqual(['elves'])
  // Renamed in its old place; renamed to one the page already has, the two become one.
  expect(withRenamed(['a', 'halflings', 'z'], 'Halflings', 'smallfolk')).toEqual(['a', 'smallfolk', 'z'])
  expect(withRenamed(['smallfolk', 'halflings', 'z'], 'halflings', 'Smallfolk')).toEqual(['Smallfolk', 'z'])
  const untouched = ['a', 'b']
  expect(withRenamed(untouched, 'c', 'd')).toBe(untouched)

  const pages = [
    { id: '1', tags: ['Orcs', 'war'], gmTags: ['traitor'] },
    { id: '2', tags: ['orcs', 'orcs'] },
    { id: '3', tags: ['orcs'] },
    { id: '4', tags: [] },
  ]
  // One line for a tag however it is capitalised, under its commonest spelling; a page counts once.
  expect(tagCounts(pages)).toEqual([{ tag: 'orcs', n: 3 }, { tag: 'war', n: 1 }])
  expect(tagCounts(pages, 'gmTags')).toEqual([{ tag: 'traitor', n: 1 }])
  // Only the pages a change touches come back.
  expect(tagChanges(pages, 'tags', (t) => withoutTag(t, 'war')).map((c) => [c.page.id, c.after])).toEqual([['1', ['Orcs']]])
  // The GM's own tags are a list apart: a change to one list never reads the other.
  expect(tagChanges(pages, 'tags', (t) => withoutTag(t, 'traitor'))).toEqual([])
})

test('a column’s filter: exactly this, nothing written, or holding these words; and choices from elsewhere are made safe', () => {
  expect(passes('Rising', undefined, fold)).toBe(true)
  expect(passes('Rising', '=rising', fold)).toBe(true)
  expect(passes('Rising fast', '=Rising', fold)).toBe(false)
  expect(passes('', '=', fold)).toBe(true)
  expect(passes('Rising', '=', fold)).toBe(false)
  expect(passes('The Low Quay', 'quay', fold)).toBe(true)
  expect(passes('The Low Quay', 'keep', fold)).toBe(false)

  expect(cleanChoices({ cols: ['d:seat', 7], sort: 'd:seat', desc: 'yes', group: '', filters: { 'd:seat': '=Caer Ardith', bad: 9, empty: '' }, on: true, other: 'x' })).toEqual({
    cols: ['d:seat'],
    sort: 'd:seat',
    filters: { 'd:seat': '=Caer Ardith' },
    on: true,
  })
  for (const odd of [null, 'words', 4, ['a']]) expect(cleanChoices(odd)).toEqual({})
})

const pg = (id: string, name: string, more: Partial<Entity> = {}) =>
  ({ id, worldId: 'from', type: 'npc', name, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...more }) as Entity

test('a copy in another world: what is written comes along, ties between the copies hold, and the first world’s own things stay behind', () => {
  const from = { customTypes: [{ id: 'ct-ship', one: 'Ship', many: 'Ships', icon: '⛵' }, { id: 'ct-spell', one: 'Spell', many: 'Spells', icon: '✨' }] }
  const to = { id: 'to', customTypes: [{ id: 'their-ship', one: 'ship', many: 'Ships', icon: '🚢' }] }
  const town = pg('town', 'Harbour', { type: 'location', imageId: 'pic-town' })
  const captain = pg('captain', 'Captain Oro', {
    parentId: 'town',
    gmNotes: 'Owes the guild.',
    tags: ['sailor'],
    gmTags: ['traitor'],
    aliases: ['Oro'],
    imageId: 'pic-oro',
    revealedTo: ['u-1'],
    playerBody: 'A player wrote this.',
    campaignId: 'camp',
    inspiration: 2,
    hooks: [{ id: 'h', text: 'Wants a ship' }] as Entity['hooks'],
    fields: [
      { key: 'Home', value: 'Harbour', to: 'town' },
      { key: 'Patron', value: 'The Guildmaster', to: 'guildmaster' },
      { key: 'Born', value: '3 Highsun 2980', when: { year: 2980, month: 5, day: 3 } },
      { key: 'Debt', value: '400 gp', gm: true },
    ],
    relations: [
      { id: 'r1', to: 'ship', kind: 'commands', known: true },
      { id: 'r2', to: 'guildmaster', kind: 'owes' },
    ],
    clocks: [{ id: 'c', name: 'Mutiny', segments: 4, filled: 3 }] as Entity['clocks'],
  })
  const ship = pg('ship', 'The Gull', { type: 'custom', customType: 'ct-ship', heldBy: 'captain' })
  const spell = pg('spell', 'Calm Water', { type: 'custom', customType: 'ct-spell' })
  const war = pg('war', 'The Salt War', { type: 'event', eventAge: 'age-1', eventWhen: { year: 2990, month: 1, day: 1 }, eventDate: '2990 AW', eventOrder: 5 })
  const inText = '0f0f0f0f-aaaa-4bbb-8ccc-121212121212'
  const chart = pg('chart', 'A Sea Chart', { type: 'item', body: `Drawn by hand.\n\n![the chart](asset:${inText})`, gmNotes: `asset:${inText}` })
  const job = pg('job', 'Find the Gull', {
    type: 'quest',
    questStatus: 'active',
    shopOpen: true,
    rewards: [
      { id: 'rw1', text: 'The chart', itemId: 'chart', given: true },
      { id: 'rw2', text: 'A blade left behind', itemId: 'blade' },
    ],
  })
  const twin = pg('twin', 'Old Salt')
  const story = pg('story', 'A Tale', { type: 'custom', customType: 'story' })
  const blank = pg('blank', 'Blank sailor', { template: true })
  const there = [{ name: 'old salt', type: 'npc' as const }, { name: 'Harbour', type: 'faction' as const }]

  const plan = planCopy([town, captain, ship, spell, war, chart, job, twin, story, blank], from, to, there, 99)
  // A page the other world has by that name (for that kind of page) is left out; a story and a template never go this way.
  expect(plan.skipped.map((e) => e.id)).toEqual(['twin'])
  expect(plan.pages.map((e) => e.name)).toEqual(['Harbour', 'Captain Oro', 'The Gull', 'Calm Water', 'The Salt War', 'A Sea Chart', 'Find the Gull'])
  const of = (name: string) => plan.pages.find((e) => e.name === name)!
  const c = of('Captain Oro')
  // New ids, in the other world, GM only, whatever it was.
  expect(plan.pages.every((e) => e.worldId === 'to' && e.visibility === 'gm' && e.createdAt === 99 && !['town', 'captain', 'ship', 'spell', 'war'].includes(e.id))).toBe(true)
  // What is written comes along.
  expect(c).toMatchObject({ gmNotes: 'Owes the guild.', tags: ['sailor'], gmTags: ['traitor'], aliases: ['Oro'] })
  // Ties between the copies point at the copies; a tie to a page left behind is dropped, its words kept.
  expect(c.parentId).toBe(of('Harbour').id)
  expect(of('The Gull').heldBy).toBe(c.id)
  expect(c.fields).toEqual([
    { key: 'Home', value: 'Harbour', to: of('Harbour').id },
    { key: 'Patron', value: 'The Guildmaster' },
    { key: 'Born', value: '3 Highsun 2980' },
    { key: 'Debt', value: '400 gp', gm: true },
  ])
  expect(c.relations?.map((r) => [r.to, r.kind, r.known])).toEqual([[of('The Gull').id, 'commands', true]])
  expect(c.relations?.[0].id).not.toBe('r1')
  // A clock starts again; what belongs to the first world, its players and its game stays there.
  expect(c.clocks).toMatchObject([{ name: 'Mutiny', segments: 4, filled: 0 }])
  for (const k of ['revealedTo', 'playerBody', 'campaignId', 'inspiration', 'hooks']) expect(c, k).not.toHaveProperty(k)
  // An event keeps its words, not its place on the first world's timeline or calendar.
  expect(of('The Salt War')).toMatchObject({ eventDate: '2990 AW', eventOrder: 99 })
  for (const k of ['eventAge', 'eventWhen']) expect(of('The Salt War'), k).not.toHaveProperty(k)
  // A page type the other world has by name is used; one it lacks is made there.
  expect(of('The Gull').customType).toBe('their-ship')
  expect(plan.newTypes).toMatchObject([{ one: 'Spell', many: 'Spells', icon: '✨' }])
  expect(of('Calm Water').customType).toBe(plan.newTypes[0].id)
  expect(plan.newTypes[0].id).not.toBe('ct-spell')
  // A quest's item reward points at the item's copy, or is only its words; nothing there has been given out,
  // so "Give to the party" in the other world can never reach back into this one.
  expect(of('Find the Gull').rewards?.map(({ id: _id, ...r }) => r)).toEqual([{ text: 'The chart', itemId: of('A Sea Chart').id }, { text: 'A blade left behind' }])
  expect(of('Find the Gull')).toMatchObject({ questStatus: 'active' })
  expect(of('Find the Gull')).not.toHaveProperty('shopOpen')
  // Pictures get copies of their own, the ones put in the text too.
  expect(plan.pictures.map((p) => p.from).sort()).toEqual([inText, 'pic-oro', 'pic-town'].sort())
  const theirs = plan.pictures.find((p) => p.from === inText)!.to
  expect(of('A Sea Chart').body).toBe(`Drawn by hand.\n\n![the chart](asset:${theirs})`)
  expect(of('A Sea Chart').gmNotes).toBe(`asset:${theirs}`)
  // Only what is known to mean the same in any world comes: something new kept on a page stays behind.
  expect(planCopy([{ ...pg('new', 'Newcomer'), somethingNew: 'world-1-id' } as Entity], from, to, [], 1).pages[0]).not.toHaveProperty('somethingNew')
  expect(c.imageId).toBe(plan.pictures.find((p) => p.from === 'pic-oro')!.to)
  // Nothing of the first world's ids is left anywhere in the copies.
  expect(JSON.stringify(plan.pages)).not.toMatch(/"(town|captain|ship|spell|war|chart|job|blade|rw1|rw2|guildmaster|camp|ct-ship|ct-spell|pic-oro|pic-town|age-1|u-1)"/)
  expect(JSON.stringify(plan.pages)).not.toContain(inText)
  // The pages it was given are untouched.
  expect(captain.visibility).toBe('players')
  expect(captain.fields[0].to).toBe('town')
})

test('filters on the table’s columns narrow the rows and are kept with the world; a player’s stay on their device', async ({ page, world }) => {
  const factions = world.dump.entities.filter((e) => e.type === 'faction' && !e.template)
  const inTown = factions.filter((e) => e.fields.some((d) => d.key === 'People in Cinderford'))
  await open(page, `/w/${world.slug}/factions`)
  const before = await worldOf(page, world.id)
  try {
    // The switch itself is kept with the world too.
    await page.getByRole('navigation', { name: 'How the list is shown' }).getByRole('link', { name: 'Table' }).click()
    const table = page.getByRole('region', { name: 'Factions as a table' })
    const rows = table.locator('tbody tr:not(.page-table-group)')
    await expect(rows).toHaveCount(factions.length)
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    // A tick box offers its answers; a name, a box to type in.
    await table.getByRole('combobox', { name: 'Filter by People in Cinderford' }).selectOption({ label: 'Yes' })
    await expect(rows).toHaveCount(inTown.length)
    await expect(page.getByRole('button', { name: 'Filters (1)' })).toBeVisible()
    await table.getByRole('searchbox', { name: 'Filter by Name' }).fill('the c')
    const both = inTown.filter((e) => e.name.toLowerCase().includes('the c'))
    expect(both.length).toBeGreaterThan(0)
    expect(both.length).toBeLessThan(inTown.length)
    await expect(rows).toHaveCount(both.length)
    await expect(page.getByText(`${both.length} of ${factions.length}.`)).toBeVisible()
    // "Nothing written" finds the ones with no tick.
    await table.getByRole('searchbox', { name: 'Filter by Name' }).fill('')
    await table.getByRole('combobox', { name: 'Filter by People in Cinderford' }).selectOption({ label: 'Nothing written' })
    await expect(rows).toHaveCount(factions.length - inTown.length)

    // Kept with the world (among the GM's own things), so another device opens the same way.
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.tables?.faction?.filters).toEqual({ 'd:people in cinderford': '=' })
    expect((await worldOf(page, world.id)).gmScreen?.tables?.faction?.on).toBe(true)
    await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`atlas:table:${id}:`)).forEach((k) => localStorage.removeItem(k)), world.id)
    await open(page, `/w/${world.slug}/factions`)
    await expect(rows).toHaveCount(factions.length - inTown.length)
    await expect(table.getByRole('combobox', { name: 'Filter by People in Cinderford' })).toHaveValue('=')

    // Hiding a filtered column lets its filter go; "Clear filters" lifts the rest.
    await page.getByRole('button', { name: 'Columns', exact: true }).click()
    await page.getByRole('group', { name: 'Columns to show' }).getByRole('checkbox', { name: 'People in Cinderford' }).uncheck()
    await expect(rows).toHaveCount(factions.length)
    await page.getByRole('button', { name: 'Done', exact: true }).click()
    await table.getByRole('searchbox', { name: 'Filter by Name' }).fill('zzzz')
    await expect(table).toContainText('Nothing matches.')
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(rows).toHaveCount(factions.length)
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.tables?.faction?.filters).toBeUndefined()

    // A player filters their own table; the world is not written to, and they get no boxes to tick.
    const kept = JSON.stringify((await worldOf(page, world.id)).gmScreen?.tables)
    const player = await page.context().newPage()
    try {
      await setView(player, world, 'player')
      await open(player, `/w/${world.slug}/factions?view=table`)
      const theirs = player.getByRole('region', { name: 'Factions as a table' })
      await player.getByRole('button', { name: 'Filters', exact: true }).click()
      await theirs.getByRole('searchbox', { name: 'Filter by Name' }).fill('barge')
      await expect(theirs.locator('tbody tr')).toHaveCount(1)
      await expect(theirs.getByRole('checkbox')).toHaveCount(0)
      await player.waitForTimeout(500)
      expect(JSON.stringify((await worldOf(page, world.id)).gmScreen?.tables)).toBe(kept)
    } finally {
      await player.close()
    }
  } finally {
    await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`atlas:table:${id}:`)).forEach((k) => localStorage.removeItem(k)), world.id)
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('ticked pages are revealed, tagged, moved and deleted together, each with an Undo', async ({ page, world }) => {
  test.setTimeout(120_000)
  const quiet = world.page('The Quiet Office')
  const sleepless = world.page('The Sleepless')
  const barges = world.page('The Barge Clans')
  const council = world.page('The Regency Council')
  expect([quiet.visibility, sleepless.visibility, barges.visibility]).toEqual(['gm', 'gm', 'players'])
  await open(page, `/w/${world.slug}/factions?view=table`)
  const worldBefore = await worldOf(page, world.id)
  const before = await Promise.all([quiet, sleepless, barges].map((e) => getRecord(page, 'entities', e.id)))
  try {
    const table = page.getByRole('region', { name: 'Factions as a table' })
    const bar = page.getByRole('group', { name: 'The ticked pages' })
    await expect(bar).toHaveCount(0)
    await table.getByRole('checkbox', { name: 'Tick The Quiet Office' }).check()
    await table.getByRole('checkbox', { name: 'Tick The Sleepless' }).check()
    await table.getByRole('checkbox', { name: 'Tick The Barge Clans' }).check()
    await expect(bar).toContainText('3 pages ticked')

    // Reveal: only the two hidden ones, after the same review a page gets.
    await bar.getByRole('button', { name: /Reveal \(2\)/ }).click()
    const review = page.getByRole('dialog', { name: 'Reveal 2 pages to players?' })
    await expect(review).toContainText('The Quiet Office')
    await expect(review).toContainText('Still kept from them')
    await review.getByRole('button', { name: 'Reveal to players' }).click()
    await expect(toast(page)).toContainText('2 pages revealed to players.')
    expect((await row(page, quiet.id)).visibility).toBe('players')
    expect((await row(page, sleepless.id)).visibility).toBe('players')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => [(await row(page, quiet.id)).visibility, (await row(page, sleepless.id)).visibility]).toEqual(['gm', 'gm'])

    // Tags: one for all of them, then off again.
    await bar.getByRole('button', { name: 'Tags' }).click()
    await bar.getByLabel('Tag to add to the ticked pages').fill('  Watch list ')
    await bar.getByRole('button', { name: 'Add tag' }).click()
    await expect(toast(page)).toContainText('Tagged 3 pages “Watch list”.')
    expect((await row(page, barges.id)).tags).toEqual([...barges.tags, 'Watch list'])
    await bar.getByRole('button', { name: 'Take “Watch list” off the ticked pages' }).click()
    await expect(toast(page)).toContainText('“Watch list” taken off 3 pages.')
    expect((await row(page, barges.id)).tags).toEqual(barges.tags)
    expect((await row(page, quiet.id)).tags).toEqual(quiet.tags)

    // Move: under another faction (never under one of themselves), and back with Undo.
    await bar.getByRole('button', { name: 'Move' }).click()
    const home = bar.getByRole('combobox', { name: 'The page to put the ticked pages under' })
    await home.fill('Barge')
    await expect(bar.locator('.page-picker-list').getByRole('button', { name: /The Barge Clans/ })).toHaveCount(0)
    await home.fill('Regency Council')
    await bar.locator('.page-picker-list').getByRole('button', { name: /The Regency Council/ }).first().click()
    await expect(toast(page)).toContainText('3 pages moved under The Regency Council.')
    expect((await row(page, barges.id)).parentId).toBe(council.id)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await row(page, barges.id)).parentId).toBeUndefined()

    // Delete: asks first, and Undo brings them back.
    await table.getByRole('checkbox', { name: 'Tick The Barge Clans' }).uncheck()
    await expect(bar).toContainText('2 pages ticked')
    await bar.getByRole('button', { name: 'Delete' }).click()
    const sure = page.getByRole('dialog', { name: 'Delete 2 pages?' })
    await expect(sure).toContainText('Recently deleted')
    await sure.getByRole('button', { name: 'Delete 2 pages' }).click()
    await expect(toast(page)).toContainText('2 pages deleted.')
    await expect(table.getByRole('row', { name: /The Quiet Office/ })).toHaveCount(0)
    expect(await getRecord(page, 'entities', quiet.id)).toBeUndefined()
    await expect(bar).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect(table.getByRole('row', { name: /The Quiet Office/ })).toHaveCount(1)
    expect((await row(page, sleepless.id)).visibility).toBe('gm')

    // The box at the top ticks every row on show; a filter lets go of the rows it hides.
    await table.getByRole('checkbox', { name: /Tick all \d+ pages on show/ }).check()
    await expect(bar).toContainText(`${world.dump.entities.filter((e) => e.type === 'faction' && !e.template).length} pages ticked`)
    await page.getByRole('searchbox', { name: 'Filter factions' }).fill('barge')
    await expect(bar).toContainText('1 page ticked')
    await page.getByRole('searchbox', { name: 'Filter factions' }).fill('')
    await expect(bar).toContainText('1 page ticked')
  } finally {
    await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`atlas:table:${id}:`)).forEach((k) => localStorage.removeItem(k)), world.id)
    await putBack(page, 'worlds', [[world.id, worldBefore]])
    await putBack(page, 'entities', [quiet, sleepless, barges].map((e, i) => [e.id, before[i]] as [string, Row]))
  }
})

test('the tag manager renames a tag on every page, folds one into another and takes one off', async ({ page, world }) => {
  const tagged = (tag: string) => world.dump.entities.filter((e) => e.tags.includes(tag))
  const regency = tagged('regency')
  const spies = tagged('spies')
  expect(regency.length).toBeGreaterThan(1)
  expect(spies.length).toBeGreaterThan(0)
  await open(page, `/w/${world.slug}/factions`)
  const touched = [...new Map([...regency, ...spies].map((e) => [e.id, e])).values()]
  const before = await Promise.all(touched.map((e) => getRecord(page, 'entities', e.id)))
  try {
    await page.getByRole('button', { name: 'Manage tags' }).click()
    const box = page.getByRole('dialog', { name: 'Tags in this world' })
    await expect(box.locator('li', { hasText: /^regency/ })).toContainText(`${regency.length} pages`)

    // Rename, everywhere at once.
    await box.getByRole('button', { name: 'Rename the tag regency' }).click()
    await box.getByLabel('New name for the tag regency').fill('the crown')
    await box.getByRole('button', { name: 'Rename', exact: true }).click()
    await expect(toast(page)).toContainText(`“regency” is now “the crown” on ${regency.length} pages.`)
    for (const e of regency) expect((await row(page, e.id)).tags).toEqual(e.tags.map((t) => (t === 'regency' ? 'the crown' : t)))
    await expect(box.getByRole('button', { name: 'Rename the tag regency' })).toHaveCount(0)

    // Fold one tag into another: rename it to the other's name.
    await box.getByRole('button', { name: 'Rename the tag spies' }).click()
    await box.getByLabel('New name for the tag spies').fill('The Crown')
    await box.getByRole('button', { name: 'Fold into it' }).click()
    await expect(toast(page)).toContainText('“spies” folded into “the crown”')
    const both = spies.find((e) => e.tags.includes('regency'))
    if (both) expect((await row(page, both.id)).tags.filter((t) => t === 'the crown')).toHaveLength(1)
    for (const e of spies) expect((await row(page, e.id)).tags).not.toContain('spies')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await row(page, spies[0].id)).tags).toContain('spies')

    // Take it off everywhere, and Undo.
    await box.getByRole('button', { name: 'Take the tag the crown off every page' }).click()
    await expect(toast(page)).toContainText(`“the crown” taken off ${regency.length} pages.`)
    expect((await row(page, regency[0].id)).tags).not.toContain('the crown')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await row(page, regency[0].id)).tags).toContain('the crown')
  } finally {
    await putBack(page, 'entities', touched.map((e, i) => [e.id, before[i]] as [string, Row]))
  }
})

test('two factions are copied into another world: GM only there, still tied to each other, and this world unchanged', async ({ page, world }) => {
  test.setTimeout(120_000)
  const glassers = world.page('The Glassers')
  const church = world.page('The Church of the Unburnt Saint')
  const scribes = world.page('The Remembrancers')
  let churchBefore: Row | undefined
  const target = 'w-copy-target'
  await open(page, `/w/${world.slug}/factions?view=table`)
  const worldBefore = await worldOf(page, world.id)
  const copies = () =>
    page.evaluate(
      (worldId) =>
        new Promise<Record<string, unknown>[]>((resolve, reject) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onerror = () => reject(req.error)
          req.onsuccess = () => {
            const idb = req.result
            const all = idb.transaction('entities', 'readonly').objectStore('entities').index('worldId').getAll(worldId)
            all.onsuccess = () => {
              idb.close()
              resolve(all.result)
            }
            all.onerror = () => reject(all.error)
          }
        }),
      target,
    )
  try {
    await putBack(page, 'worlds', [[target, { id: target, name: 'Second Shelf', description: '', createdAt: 5, updatedAt: 5 } as Row]])
    // The church funds the Remembrancers here, so there is a tie to carry across.
    churchBefore = await patchRecord(page, 'entities', church.id, { relations: [...(church.relations ?? []), { id: 'r-test-tie', to: scribes.id, kind: 'funds' }] })
    await putBack(page, 'entities', [['e-already', { id: 'e-already', worldId: target, type: 'faction', name: 'the glassers', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: 5, updatedAt: 5 } as Row]])
    await open(page, `/w/${world.slug}/factions?view=table`)
    const table = page.getByRole('region', { name: 'Factions as a table' })
    for (const name of ['The Glassers', 'The Church of the Unburnt Saint', 'The Remembrancers']) await table.getByRole('checkbox', { name: `Tick ${name}` }).check()
    await page.getByRole('group', { name: 'The ticked pages' }).getByRole('button', { name: 'Copy to another world…' }).click()
    const box = page.getByRole('dialog', { name: 'Copy 3 pages to another world' })
    await box.getByRole('combobox').selectOption({ label: 'Second Shelf' })
    await box.getByRole('button', { name: 'Copy 3 pages' }).click()
    // The other world already has "the glassers": that one is left out, and said so.
    await expect(box).toContainText('2 pages are now in Second Shelf, Private until you say otherwise there')
    await expect(box).toContainText('already has a page of that name: The Glassers')
    await expect(box.getByRole('link', { name: 'Open Second Shelf' })).toBeVisible()

    const made = (await copies()).filter((e) => e.id !== 'e-already') as unknown as Entity[]
    expect(made.map((e) => e.name).sort()).toEqual(['The Church of the Unburnt Saint', 'The Remembrancers'])
    expect(made.every((e) => e.visibility === 'gm' && e.worldId === target)).toBe(true)
    const theirChurch = made.find((e) => e.name.startsWith('The Church'))!
    const theirScribes = made.find((e) => e.name === 'The Remembrancers')!
    expect(theirChurch.id).not.toBe(church.id)
    expect(theirChurch.body).toBe((await row(page, church.id)).body)
    expect(theirChurch.gmNotes).toBe((await row(page, church.id)).gmNotes)
    // Its crest came too, as a picture of the other world's own.
    expect(theirChurch.imageId).toBeTruthy()
    expect(theirChurch.imageId).not.toBe((await row(page, church.id)).imageId)
    expect(((await getRecord(page, 'assets', theirChurch.imageId!)) as Row).worldId).toBe(target)
    // A tie to a page that didn't come is gone (the church's seat is a link to Halcyra: now its plain words).
    expect(theirChurch.fields.find((d) => d.key === 'Seat')).toEqual({ key: 'Seat', value: 'Halcyra' })
    const ids = new Set(made.map((e) => e.id))
    expect([...(theirChurch.relations ?? []), ...(theirScribes.relations ?? [])].every((r) => ids.has(r.to))).toBe(true)
    expect(theirChurch.relations?.map((r) => [r.to, r.kind])).toEqual([[theirScribes.id, 'funds']])
    // This world is as it was.
    expect((await row(page, church.id)).visibility).toBe('players')
    expect((await row(page, glassers.id)).worldId).toBe(world.id)

    // Undo takes the copies out again.
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await copies()).map((e) => e.id)).toEqual(['e-already'])
    expect(await getRecord(page, 'assets', theirChurch.imageId!)).toBeUndefined()
    await box.getByRole('button', { name: 'Done' }).click()

    // One page, from its own More menu.
    await open(page, `/w/${world.slug}/p/${church.id}`)
    await page.getByRole('button', { name: 'More', exact: true }).first().click()
    await page.getByRole('button', { name: 'Copy to another world…' }).click()
    const one = page.getByRole('dialog', { name: 'Copy “The Church of the Unburnt Saint” to another world' })
    await one.getByRole('combobox').selectOption({ label: 'Second Shelf' })
    await one.getByRole('button', { name: 'Copy it' }).click()
    // (Second Shelf has no campaign, so it is a worldbuilding world: its pages are Private, whatever this one calls them)
    await expect(one).toContainText('1 page is now in Second Shelf, Private until you say otherwise there')
    expect((await copies()).map((e) => e.name).sort()).toEqual(['The Church of the Unburnt Saint', 'the glassers'])
  } finally {
    const left = await copies()
    await putBack(page, 'entities', left.map((e) => [String(e.id), null] as [string, null]))
    for (const e of left) if (e.imageId) await putBack(page, 'assets', [[String(e.imageId), null]])
    await putBack(page, 'worlds', [[target, null]])
    if (churchBefore) await putBack(page, 'entities', [[church.id, churchBefore]])
    await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`atlas:table:${id}:`)).forEach((k) => localStorage.removeItem(k)), world.id)
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('a table’s choices from before they went with the world are still used', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/factions`)
  const before = await patchRecord(page, 'worlds', world.id, {})
  try {
    // An older version kept them on the device only.
    await page.evaluate((id) => {
      localStorage.setItem(`atlas:table:${id}:faction`, JSON.stringify({ cols: ['b:summary'], sort: 'b:summary' }))
    }, world.id)
    await open(page, `/w/${world.slug}/factions`)
    // Turning the table on takes them to the world along with the switch: the switch alone must not stand in for them.
    await page.getByRole('navigation', { name: 'How the list is shown' }).getByRole('link', { name: 'Table' }).click()
    const table = page.getByRole('region', { name: 'Factions as a table' })
    await expect(table.getByRole('columnheader')).toHaveText(['', 'Name', 'Summary'])
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.tables?.faction).toEqual({ cols: ['b:summary'], sort: 'b:summary', on: true })
    await open(page, `/w/${world.slug}/factions`)
    await expect(table.getByRole('columnheader')).toHaveText(['', 'Name', 'Summary'])
    // A change made in the table follows, and the switch stays as it was.
    await table.getByRole('columnheader', { name: 'Summary' }).getByRole('button').click()
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.tables?.faction).toEqual({ cols: ['b:summary'], sort: 'b:summary', desc: true, on: true })
  } finally {
    await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`atlas:table:${id}:`)).forEach((k) => localStorage.removeItem(k)), world.id)
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a choice made a moment before the screen is left is not lost: it is kept here, and sent when the table next opens', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/factions`)
  const before = await worldOf(page, world.id)
  try {
    // The switch puts the table's choices with the world, so from here on the world's copy is the one read.
    await page.getByRole('navigation', { name: 'How the list is shown' }).getByRole('link', { name: 'Table' }).click()
    const table = page.getByRole('region', { name: 'Factions as a table' })
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.tables?.faction?.on).toBe(true)
    await page.getByRole('button', { name: 'Columns', exact: true }).click()
    await page.getByRole('group', { name: 'Columns to show' }).getByRole('checkbox', { name: 'Summary' }).check()
    await expect(table.getByRole('columnheader', { name: 'Summary' })).toHaveCount(1)
    // Gone at once, before the world has been written (that waits a moment, so typing a filter is one change).
    await open(page, `/w/${world.slug}/factions`)
    await expect(table.getByRole('columnheader', { name: 'Summary' })).toHaveCount(1)
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.tables?.faction?.cols ?? []).toContain('b:summary')
    await expect.poll(() => page.evaluate((id) => localStorage.getItem(`atlas:table:${id}:faction:unsent`), world.id)).toBeNull()
  } finally {
    await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`atlas:table:${id}:`)).forEach((k) => localStorage.removeItem(k)), world.id)
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('another kind for many pages, the sums: nothing of a page is lost, what stops showing is named, and pages move up only where they must', () => {
  const page = (id: string, type: Entity['type'], more: Partial<Entity> = {}) => ({ id, worldId: 'w', type, name: id, summary: '', body: 'words', gmNotes: 'notes', visibility: 'gm', tags: ['t'], fields: [{ key: 'Seat', value: 'x', gm: true }], createdAt: 5, updatedAt: 5, ...more }) as Entity
  const quest = page('q', 'quest', { questStatus: 'done', objectives: [{ id: '1', text: 'a', done: true }], rewards: [{ id: '2', text: 'b' }], visibility: 'players', revealedTo: ['u'] })
  const lore = withKind(quest, { type: 'lore' })
  expect(lore).toEqual({ ...quest, type: 'lore', customType: undefined })
  expect(setAside(quest, { type: 'lore' })).toEqual(['its steps', 'its rewards', 'how far along it is'])
  expect(setAside(quest, { type: 'quest' })).toEqual([])
  expect(setAside(page('n', 'npc', { status: 'dead' }), { type: 'pc' })).toEqual([])
  expect(setAside(page('n', 'npc', { status: 'dead' }), { type: 'faction' })).toEqual(['whether they are alive'])
  // A new kind starts as a new page of it does, never over what the page already had.
  expect(withKind(page('l', 'lore'), { type: 'quest' }).questStatus).toBe('open')
  expect(withKind(page('l', 'lore', { questStatus: 'done' }), { type: 'quest' }).questStatus).toBe('done')
  expect(withKind(page('l', 'lore'), { type: 'event' })).toMatchObject({ eventEra: 'pre', eventOrder: 5 })

  // A guild, its two chapters and a cell under one of them; a tavern with a person in it.
  const all = [page('guild', 'faction'), page('a', 'faction', { parentId: 'guild' }), page('b', 'faction', { parentId: 'guild' }), page('cell', 'faction', { parentId: 'b' }), page('inn', 'location'), page('ada', 'npc', { parentId: 'inn' })]
  const to = (...ids: string[]) => afterKindChanges(all.filter((e) => ids.includes(e.id)).map((e) => withKind(e, { type: 'lore' })), all)
  // All of them together: nobody moves.
  expect(to('guild', 'a', 'b', 'cell')).toEqual([])
  // One chapter: it leaves the guild, and its cell goes back up to the guild.
  expect(to('b')).toEqual([{ id: 'b', from: 'guild', to: undefined }, { id: 'cell', from: 'b', to: 'guild' }])
  // A person in a tavern stays in it, whatever kind they become; the tavern as lore holds nobody.
  expect(to('ada')).toEqual([])
  expect(to('inn')).toEqual([{ id: 'ada', from: 'inn', to: undefined }])
})

test('ticked pages are given another kind: what has no place is said first and kept, secrets stay secret, Undo puts it all back, and nobody reads more (JOURNEYS-31)', async ({ page, world }) => {
  test.setTimeout(120_000)
  const ids = ['kind-test-quest', 'kind-test-moor', 'kind-test-vault']
  const base = (id: string, name: string, type: string, more: object = {}): Row => ({ id, worldId: world.id, type, name, summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...more })
  const quest = base(ids[0], 'Kind Test Bell', 'quest', {
    visibility: 'players',
    questStatus: 'active',
    body: 'The bell is missing.\n\n:::gm\nVarnholt has it.\n:::',
    gmNotes: 'Ask about Ormsgard.',
    objectives: [{ id: 'o1', text: 'Find the rope', done: false, known: true }, { id: 'o2', text: 'Betray Quillon', done: false }],
    fields: [{ key: 'Patron', value: 'Thessaly Crane', gm: true }, { key: 'Seen at', value: 'The old tower' }],
  })
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'campaigns', [['kind-test-campaign', { id: 'kind-test-campaign', worldId: world.id, name: 'Kind Test Hidden Table', system: '', status: 'active', visibility: 'gm', description: '', createdAt: 1 }]])
  await putBack(page, 'entities', [
    [ids[0], quest],
    [ids[1], base(ids[1], 'Kind Test Moor', 'quest', { questStatus: 'open' })],
    [ids[2], base(ids[2], 'Kind Test Vault', 'quest', { questStatus: 'open', visibility: 'players', campaignId: 'kind-test-campaign' })],
  ])
  try {
    await open(page, `/w/${world.slug}/quests?view=table`)
    const table = page.getByRole('region', { name: 'Quests as a table' })
    const bar = page.getByRole('group', { name: 'The ticked pages' })
    const pick = async (kind: string) => {
      await bar.getByRole('button', { name: 'Kind', exact: true }).click()
      await bar.getByLabel('The new kind for the ticked pages').selectOption({ label: kind })
      await bar.getByRole('button', { name: 'Change kind' }).click()
    }
    await table.getByRole('checkbox', { name: 'Tick Kind Test Bell' }).check()
    await table.getByRole('checkbox', { name: 'Tick Kind Test Moor' }).check()
    await pick('Legend')
    const ask = page.getByRole('dialog', { name: 'Turn 2 pages into legends?' })
    await expect(ask).toContainText('Kind Test Bell: its steps and how far along it is')
    await expect(ask).not.toContainText('Kind Test Moor:')
    await expect(ask).toContainText('Players can read 1 of them')
    // Cancel changes nothing.
    await ask.getByRole('button', { name: 'Cancel' }).click()
    expect((await row(page, ids[0])).type).toBe('quest')
    await bar.getByRole('button', { name: 'Change kind' }).click()
    await ask.getByRole('button', { name: 'Change 2 pages' }).click()
    await expect(toast(page)).toContainText('2 pages are legends now.')
    const now = await row(page, ids[0])
    // Only the kind changed: every word, lock, step and who may read it is as it was.
    expect({ ...now, updatedAt: 1, type: 'quest', customType: undefined, parentId: undefined }).toEqual({ ...quest, customType: undefined, parentId: undefined })
    expect((await row(page, ids[1])).visibility).toBe('gm')

    // A player reads the page as lore, with none of what was secret, and still not the other one.
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/kind-test-bell`)
    await expect(page.getByRole('heading', { name: 'Kind Test Bell', level: 1 })).toBeVisible()
    await expect(page.locator('main')).toContainText('The old tower')
    for (const secret of ['Varnholt', 'Ormsgard', 'Quillon', 'Thessaly']) await expect(page.locator('body')).not.toContainText(secret)
    await open(page, `/w/${world.slug}/lore`)
    await expect(page.locator('main')).toContainText('Kind Test Bell')
    await expect(page.locator('body')).not.toContainText('Kind Test Moor')
    await setView(page, world, 'gm')

    // Back again with Undo, from the list they are in now; a page hidden meanwhile stays hidden.
    await open(page, `/w/${world.slug}/lore?view=table`)
    const lore = page.getByRole('region', { name: 'Legends as a table' })
    await lore.getByRole('checkbox', { name: 'Tick Kind Test Bell' }).check()
    await pick('Event')
    await page.getByRole('dialog').getByRole('button', { name: 'Change its kind' }).click()
    await expect(toast(page)).toContainText('“Kind Test Bell” is an event now.')
    expect(await row(page, ids[0])).toMatchObject({ type: 'event', eventEra: 'pre' })
    await patchRecord(page, 'entities', ids[0], { visibility: 'gm' })
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await row(page, ids[0])).type).toBe('lore')
    expect(await row(page, ids[0])).toMatchObject({ visibility: 'gm' })
    expect((await row(page, ids[0])).eventEra).toBeUndefined()

    // A page of a campaign some players don't get would reach all of them as a player character: it stays as it is.
    await open(page, `/w/${world.slug}/quests?view=table`)
    await table.getByRole('checkbox', { name: 'Tick Kind Test Vault' }).check()
    await pick('Player character')
    await expect(toast(page)).toContainText('“Kind Test Vault” stays as it is: it belongs to a campaign some players don’t get')
    expect((await row(page, ids[2])).type).toBe('quest')
  } finally {
    await setView(page, world, 'gm')
    await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`atlas:table:${id}:`)).forEach((k) => localStorage.removeItem(k)), world.id)
    await putBack(page, 'entities', ids.map((id): [string, null] => [id, null]))
    await putBack(page, 'campaigns', [['kind-test-campaign', null]])
  }
})
