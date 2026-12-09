import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { CALENDAR_PRESETS } from '../src/calendar'
import { adoptLinks, compareSort, guessColumnKind, isTicked, pickColour, playersDetails, sortValue, withValue } from '../src/details'
import type { Detail, Entity, WorldCalendar } from '../src/db'

/**
 * Details that are more than a word or two, and the table of pages (src/details.ts,
 * src/sheetSlots.tsx, src/pageTable.tsx), on a laptop.
 *
 * Without a browser: how a column sorts (numbers by size, dates by the calendar or the year
 * written, a pick-list in the list's order), what a column is guessed to be, a typed page name
 * turning into a link, and a player's details leaving out a link to a page they can't see.
 *
 * In the example world: a sheet for factions set up in World settings (a heading, a link, a date,
 * a pick-list, a tick box); the form of a faction offers each of them and a name already written
 * ("Seat: Sevenhaven") becomes a link when the page is saved; the page shows the heading, the link,
 * the chip and the tick; a link to a hidden page never reaches the player view, on the page or in
 * the table. The table opens from the list with no setting up, sorts by a heading, hides and shows
 * columns, groups rows, downloads as a spreadsheet and is remembered. Each test puts back what it
 * changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone, where the table scrolls sideways')

type Field = { name: string; kind: string; gm?: boolean; of?: string; options?: string[] }
type WorldRow = Row & { gmScreen?: { pages: string[]; rolls: unknown[]; sheets?: Record<string, Field[]> } }
const worldOf = async (page: Page, id: string) => (await getRecord(page, 'worlds', id)) as WorldRow
const fieldsOf = async (page: Page, id: string) => ((await getRecord(page, 'entities', id)) as unknown as { fields: Detail[] }).fields

const calendar: WorldCalendar = { ...CALENDAR_PRESETS[Object.keys(CALENDAR_PRESETS)[0]].calendar, era: 'AW' }
const pageNamed = (id: string, name: string, more: Partial<Entity> = {}) => ({ id, name, type: 'npc', worldId: 'w', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...more }) as Entity

test('a column sorts by what it holds: numbers by size, dates by the calendar, a pick-list in its own order', () => {
  expect(sortValue({ key: 'Members', value: '1,200 sworn' }, 'number', undefined)).toBe(1200)
  expect(sortValue({ key: 'Hope', value: '3 / 6' }, 'ticks', undefined)).toBe(3)
  expect(sortValue({ key: 'Members', value: '' }, 'number', undefined)).toBeUndefined()

  // A date picked on the calendar sorts to the day; one only written sorts by its first year.
  const picked = sortValue({ key: 'Founded', value: '12 Highsun 1742 AW', when: { year: 1742, month: 5, day: 12 } }, 'date', calendar) as number
  const written = sortValue({ key: 'Founded', value: 'About 1742 AW' }, 'date', calendar) as number
  const later = sortValue({ key: 'Founded', value: '1743' }, 'date', calendar) as number
  expect(written).toBeLessThan(picked)
  expect(picked).toBeLessThan(later)
  expect(sortValue({ key: 'Founded', value: 'long ago' }, 'date', calendar)).toBeUndefined()

  const standing = ['Rising', 'Holding', 'Fallen']
  expect(sortValue({ key: 'Standing', value: 'holding' }, 'pick', undefined, standing)).toBe(1)
  expect(sortValue({ key: 'Standing', value: 'Scattered' }, 'pick', undefined, standing)).toBe(3)
  expect(pickColour(standing, 'Fallen')).toBe(2)
  expect(pickColour(standing, 'Scattered')).toBeUndefined()

  expect(sortValue({ key: 'Sworn', value: 'Yes' }, 'check', undefined)).toBe(0)
  expect(isTicked('yes')).toBe(true)
  expect(isTicked('No')).toBe(false)
  expect(isTicked('')).toBe(false)

  // Nothing sorts last, numbers by size, words by the alphabet.
  const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  expect([12, undefined, 3].sort((a, b) => compareSort(a, b, order))).toEqual([3, 12, undefined])
  expect(['rook', undefined, 'Ash'].sort((a, b) => compareSort(a, b, order))).toEqual(['Ash', 'rook', undefined])

  expect(guessColumnKind([{ key: 'Age', value: '34' }, { key: 'Age', value: '' }, { key: 'Age', value: '112 winters' }])).toBe('number')
  expect(guessColumnKind([{ key: 'Seat', value: 'Sevenhaven', to: 'p1' }, { key: 'Seat', value: 'Unknown' }])).toBe('link')
  expect(guessColumnKind([{ key: 'Founded', value: '1742', when: { year: 1742, month: 0, day: 1 } }])).toBe('date')
  expect(guessColumnKind([{ key: 'Crest', value: 'Seven gold coins' }])).toBe('text')
})

test('a typed page name becomes a link, a retyped link stops being one, and players never get a link to a page they can’t see', () => {
  const byName = new Map([['sevenhaven', pageNamed('p-seven', 'Sevenhaven')]])
  const typed: Detail[] = [
    { key: 'Seat', value: ' sevenhaven ' },
    { key: 'Rival', value: 'Sevenhaven' },
    { key: 'Seat of old', value: 'Nowhere on the map' },
  ]
  const adopted = adoptLinks(typed, (key) => key.startsWith('Seat'), byName)
  expect(adopted[0]).toEqual({ key: 'Seat', value: 'Sevenhaven', to: 'p-seven' })
  // Not a link on the sheet, and not the name of a page: both left as they were written.
  expect(adopted[1]).toBe(typed[1])
  expect(adopted[2]).toBe(typed[2])
  // Nothing to adopt: the very same list, so nothing is saved for no reason.
  expect(adoptLinks(adopted, () => true, new Map())).toBe(adopted)

  // Retyping a link as plain words drops the page underneath, and a date its day.
  expect(withValue({ key: 'Seat', value: 'Sevenhaven', to: 'p-seven', gm: true }, 'Somewhere else')).toEqual({ key: 'Seat', value: 'Somewhere else', gm: true })
  expect(withValue({ key: 'Founded', value: '1742', when: { year: 1742, month: 0, day: 1 } }, '1750')).toEqual({ key: 'Founded', value: '1750' })
  expect(withValue({ key: 'Seat', value: '' }, 'Sevenhaven', { to: 'p-seven' })).toEqual({ key: 'Seat', value: 'Sevenhaven', to: 'p-seven' })

  const details: Detail[] = [
    { key: 'Seat', value: 'Sevenhaven', to: 'p-seven' },
    { key: 'Leader', value: 'Duke Orlov', to: 'p-hidden' },
    { key: 'True master', value: 'The Sleepless', gm: true },
    { key: 'Crest', value: 'Seven gold coins' },
  ]
  expect(playersDetails(details, (id) => id === 'p-seven').map((d) => d.key)).toEqual(['Seat', 'Crest'])
})

test('a faction sheet with a heading, a link, a date, a pick-list and a tick box: set up, filled in, shown, and safe from players', async ({ page, world }) => {
  const concord = world.page('The Concord Houses')
  const seat = world.page('Sevenhaven')
  const hidden = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'gm' && !e.template && e.name.length > 6)!
  expect(concord.visibility).toBe('players')
  await open(page, `/w/${world.slug}`)
  const before = await worldOf(page, world.id)
  const pageBefore = (await getRecord(page, 'entities', concord.id))!
  try {
    // The example comes with a faction sheet of its own: this test starts from none, and from the details as plain words.
    const otherSheets = { ...(before.gmScreen?.sheets ?? {}) }
    delete otherSheets.faction
    await patchRecord(page, 'worlds', world.id, { gmScreen: { ...(before.gmScreen ?? { pages: [], rolls: [] }), sheets: otherSheets } })
    await patchRecord(page, 'entities', concord.id, { fields: (pageBefore.fields as Detail[]).filter((d) => ['Crest', 'Seat', 'Strength', 'Local agent'].includes(d.key)).map(({ key, value }) => ({ key, value })) })
    // World settings: the sheet every faction gets.
    await open(page, `/w/${world.slug}/settings?at=sheets&kind=faction`)
    const box = page.locator('#settings-sheets')
    await expect(box.getByRole('combobox', { name: 'Which kind of page' })).toHaveValue('faction')
    const add = async (name: string, label: string) => {
      await box.getByRole('textbox', { name: 'New detail on the sheet' }).fill(name)
      await box.getByRole('combobox', { name: 'What the new detail is' }).selectOption({ label })
      await box.getByRole('button', { name: '+ Add to the sheet' }).click()
      await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.sheets?.faction?.some((x) => x.name === name)).toBe(true)
    }
    await add('Rule', 'A heading')
    await add('Seat', 'A link to a page')
    await add('Leader', 'A link to a page')
    await add('Founded', 'A date')
    await add('Standing', 'Pick from a list')
    await add('Sworn to the crown', 'Yes or no (one tick box)')
    await add('Arms', 'A heading')
    await add('Crest', 'A word or two')
    const choices = box.getByRole('textbox', { name: 'Choices for Standing' })
    await choices.fill('Rising, Holding, Fallen')
    await choices.blur()
    await box.getByRole('combobox', { name: 'Which pages Seat offers first' }).selectOption('location')
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.sheets?.faction?.find((x) => x.name === 'Seat')?.of).toBe('location')
    const sheet = (await worldOf(page, world.id)).gmScreen!.sheets!.faction
    expect(sheet.map((x) => `${x.name}:${x.kind}`)).toEqual(['Rule:heading', 'Seat:link', 'Leader:link', 'Founded:date', 'Standing:pick', 'Sworn to the crown:check', 'Arms:heading', 'Crest:text'])
    expect(sheet.find((x) => x.name === 'Standing')!.options).toEqual(['Rising', 'Holding', 'Fallen'])
    // Players get the sheet's headings and the names of its details, to show a page the same way, and
    // nothing else of it: not a pick-list's choices, not what a link offers first.
    const sent = { ...(await worldOf(page, world.id)), gmScreen: undefined } as Row & { playerSheets?: Record<string, Field[]> }
    // (Only what a faction players can read has so far: no page has a Standing or the tick yet.)
    expect(sent.playerSheets?.faction?.map((x) => `${x.name}:${x.kind}`)).toEqual(['Rule:heading', 'Seat:link', 'Leader:link', 'Founded:date', 'Arms:heading', 'Crest:text'])
    expect(JSON.stringify(sent)).not.toContain('Holding')
    expect(JSON.stringify(sent.playerSheets)).not.toContain('"of"')

    // The faction's form: every detail of the sheet, under its headings.
    await open(page, `/w/${world.slug}/p/${concord.id}`)
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
    const slots = page.getByRole('group', { name: 'Sheet' })
    await expect(slots).toContainText('Rule')
    await expect(slots).toContainText('Arms')
    // "Seat: Sevenhaven" was typed long ago: the form already finds the page it names.
    await expect(slots.getByRole('combobox', { name: 'Seat' })).toHaveValue('Sevenhaven')
    const leader = slots.getByRole('combobox', { name: 'Leader' })
    await leader.fill(hidden.name)
    await slots.locator('.page-picker-list').getByRole('button', { name: hidden.name }).first().click()
    await expect(slots).toContainText(`${hidden.name} is hidden, so this detail stays hidden too`)
    await slots.getByRole('textbox', { name: 'Founded' }).fill('1742 AW')
    await slots.getByRole('combobox', { name: 'Standing' }).selectOption('Rising')
    await slots.getByRole('checkbox', { name: 'Sworn to the crown' }).check()
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()

    await expect.poll(async () => (await fieldsOf(page, concord.id)).find((d) => d.key === 'Leader')?.to).toBe(hidden.id)
    const saved = await fieldsOf(page, concord.id)
    expect(saved.find((d) => d.key === 'Seat')).toMatchObject({ value: 'Sevenhaven', to: seat.id })
    expect(saved.find((d) => d.key === 'Leader')).toMatchObject({ value: hidden.name })
    expect(saved.find((d) => d.key === 'Standing')?.value).toBe('Rising')
    expect(saved.find((d) => d.key === 'Sworn to the crown')?.value).toBe('Yes')
    expect(saved.find((d) => d.key === 'Founded')?.value).toBe('1742 AW')
    // Now a page players can read has them, the names of the pick-list and the tick box go too (still not the choices).
    await expect.poll(async () => (await worldOf(page, world.id) as Row & { playerSheets?: Record<string, Field[]> }).playerSheets?.faction?.map((x) => x.name)).toEqual(sheet.map((x) => x.name))
    expect(JSON.stringify({ ...(await worldOf(page, world.id)), gmScreen: undefined })).not.toContain('Holding')
    // What was on the page before is still there.
    expect(saved.find((d) => d.key === 'Strength')?.value).toContain('Fleets')

    // The page: headings, real links, the chip and the tick.
    const facts = page.locator('.facts').first()
    await expect(facts.locator('.fact-heading')).toHaveText(['Rule', 'Arms'])
    await expect(facts.getByRole('link', { name: 'Sevenhaven' })).toHaveAttribute('href', new RegExp(`/w/${world.slug}/p/`))
    await expect(facts.getByRole('link', { name: hidden.name }).first()).toBeVisible()
    await expect(facts.locator('.pick-chip')).toHaveText('Rising')
    await expect(facts.locator('.ticked')).toHaveCount(1)

    // The table: the sheet's details are its columns, and the link and chip are there too.
    await open(page, `/w/${world.slug}/factions?view=table`)
    const table = page.getByRole('region', { name: 'Factions as a table' })
    const row = table.getByRole('row', { name: /The Concord Houses/ })
    await expect(table.getByRole('columnheader')).toContainText(['Seat', 'Leader', 'Founded', 'Standing'])
    await expect(row.getByRole('link', { name: hidden.name }).first()).toBeVisible()
    await expect(row.locator('.pick-chip')).toHaveText('Rising')

    // Players: the faction is theirs to read, the link to the hidden page is not, anywhere.
    const player = await page.context().newPage()
    try {
      await setView(player, world, 'player')
      await open(player, `/w/${world.slug}/p/${concord.id}`)
      const theirs = player.locator('.facts').first()
      await expect(theirs).toContainText('Sevenhaven')
      await expect(theirs).toContainText('Rising')
      await expect(theirs).not.toContainText(hidden.name)
      await expect(theirs).not.toContainText('Leader')
      // The same headings as the GM's page, and the tick box drawn as a tick.
      await expect(theirs.locator('.fact-heading')).toHaveText(['Rule', 'Arms'])
      await expect(theirs.locator('.ticked')).toHaveCount(1)
      await open(player, `/w/${world.slug}/factions?view=table`)
      const theirTable = player.getByRole('region', { name: 'Factions as a table' })
      await expect(theirTable.getByRole('row', { name: /The Concord Houses/ })).toContainText('Sevenhaven')
      await expect(theirTable).not.toContainText(hidden.name)
      await expect(player.locator('.cell-lock')).toHaveCount(0)
    } finally {
      await player.close()
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
    await putBack(page, 'entities', [[concord.id, pageBefore]])
  }
})

test('the table of pages: opens from the list, sorts, picks its columns, groups, downloads, and is remembered', async ({ page, world }) => {
  const factions = world.dump.entities.filter((e) => e.type === 'faction' && !e.template)
  await open(page, `/w/${world.slug}/factions`)
  const before = await worldOf(page, world.id)
  // One with no GM-only details of its own, so the only lock in its row is the one this test adds.
  const first = factions.find((f) => f.visibility === 'players' && !f.fields.some((d) => d.gm))!
  const firstBefore = (await getRecord(page, 'entities', first.id))!
  try {
    // No setting up: the columns are the example's faction sheet, in its order, and the details the factions have.
    await page.getByRole('navigation', { name: 'How the list is shown' }).getByRole('link', { name: 'Table' }).click()
    await expect(page).toHaveURL(/view=table/)
    const table = page.getByRole('region', { name: 'Factions as a table' })
    await expect(table.getByRole('row')).toHaveCount(factions.length + 1)
    await expect(table.getByRole('columnheader')).toContainText(['Name', 'Seat', 'Founded'])

    // Sort by name, then the other way.
    const names = () => table.locator('tbody tr th a').allInnerTexts()
    const byName = table.getByRole('columnheader', { name: 'Name' })
    await expect(byName).toHaveAttribute('aria-sort', 'ascending')
    await byName.getByRole('button').click()
    await expect(byName).toHaveAttribute('aria-sort', 'descending')
    const sorted = (await names()).map((n) => n.trim())
    expect(sorted).toEqual([...sorted].sort((a, b) => b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' })))
    await byName.getByRole('button').click()
    await expect(byName).toHaveAttribute('aria-sort', 'ascending')

    // Columns: take one away, bring the usual ones back.
    await page.getByRole('button', { name: 'Columns', exact: true }).click()
    const columns = page.getByRole('group', { name: 'Columns to show' })
    await columns.getByRole('checkbox', { name: 'Strength' }).uncheck()
    await expect(table.getByRole('columnheader', { name: 'Strength' })).toHaveCount(0)
    await columns.getByRole('checkbox', { name: 'Summary' }).check()
    await expect(table.getByRole('columnheader', { name: 'Summary' })).toHaveCount(1)

    // Remembered on this device: the list comes back as a table with the same columns.
    await open(page, `/w/${world.slug}/factions`)
    await expect(table.getByRole('columnheader', { name: 'Summary' })).toHaveCount(1)
    await expect(table.getByRole('columnheader', { name: 'Strength' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Columns', exact: true }).click()
    await page.getByRole('button', { name: 'Back to the usual columns' }).click()
    await expect(table.getByRole('columnheader', { name: 'Strength' })).toHaveCount(1)

    // A GM-only detail has its own column for the GM, marked as theirs alone.
    await patchRecord(page, 'entities', first.id, { fields: [...(firstBefore.fields as Detail[]), { key: 'True paymaster', value: 'Nobody they would admit to', gm: true }] })
    await open(page, `/w/${world.slug}/factions?view=table`)
    await page.getByRole('button', { name: 'Columns', exact: true }).click()
    await page.getByRole('group', { name: 'Columns to show' }).getByRole('checkbox', { name: 'True paymaster' }).check()
    await expect(table.getByRole('row', { name: new RegExp(first.name) }).locator('.cell-lock')).toHaveCount(1)
    await page.getByRole('button', { name: 'Back to the usual columns' }).click()

    // Group by a pick-list from the sheet.
    await patchRecord(page, 'worlds', world.id, { gmScreen: { ...(before.gmScreen ?? { pages: [], rolls: [] }), sheets: { faction: [{ name: 'Standing', kind: 'pick', options: ['Rising', 'Fallen'] }, { name: 'Crest', kind: 'text' }] } } })
    await patchRecord(page, 'entities', first.id, { fields: [...(firstBefore.fields as Detail[]), { key: 'Standing', value: 'Fallen' }] })
    await open(page, `/w/${world.slug}/factions?view=table`)
    await page.getByRole('combobox', { name: 'Group the rows by' }).selectOption({ label: 'Standing' })
    await expect(table.locator('tr.page-table-group')).toHaveText([/Fallen · 1/, new RegExp(`No standing · ${factions.length - 1}`)])

    // The spreadsheet: one line per faction under the headings shown.
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download as a spreadsheet' }).click()])
    expect(download.suggestedFilename()).toBe('Factions.csv')
    const stream = await download.createReadStream()
    let csv = ''
    for await (const chunk of stream) csv += chunk.toString()
    const lines = csv.replace(/^﻿/, '').trim().split(/\r?\n/)
    expect(lines[0]).toMatch(/^"Name","Standing","Crest"/)
    expect(lines).toHaveLength(factions.length + 1)
    expect(csv).toContain(first.name)

    // Back to cards, and that is remembered too.
    await page.getByRole('navigation', { name: 'How the list is shown' }).getByRole('link', { name: 'Cards' }).click()
    await expect(table).toHaveCount(0)
    await open(page, `/w/${world.slug}/factions`)
    await expect(table).toHaveCount(0)

    // Players get the table too, without the GM-only column or any way to it.
    await patchRecord(page, 'entities', first.id, { fields: [...(firstBefore.fields as Detail[]), { key: 'True paymaster', value: 'Nobody they would admit to', gm: true }] })
    const player = await page.context().newPage()
    try {
      await setView(player, world, 'player')
      await open(player, `/w/${world.slug}/factions?view=table`)
      const theirs = player.getByRole('region', { name: 'Factions as a table' })
      await expect(theirs.getByRole('columnheader', { name: 'Crest' })).toHaveCount(1)
      await player.getByRole('button', { name: 'Columns', exact: true }).click()
      await expect(player.getByRole('group', { name: 'Columns to show' })).not.toContainText('True paymaster')
      await expect(player.locator('body')).not.toContainText('Nobody they would admit to')
    } finally {
      await player.close()
    }
  } finally {
    await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith(`atlas:table:${id}:`)).forEach((k) => localStorage.removeItem(k)), world.id)
    await putBack(page, 'worlds', [[world.id, before]])
    await putBack(page, 'entities', [[first.id, firstBefore]])
  }
})
