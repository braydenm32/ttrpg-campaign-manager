import { expect, open, setView, test, type Page } from './fixtures'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { Entity, SheetField, World } from '../src/db'
import { playerSheetsOf, playersLayout, playersSheetFor, usedLayout } from '../src/sheetSetup'

/**
 * Pages, part one of the leftovers (on a laptop).
 *
 * Headings for players: what players get of a sheet (src/sheetSetup.ts playersLayout) is its
 * headings and the names of the details under them, never a Private heading, a Private detail, a
 * pick-list's choices or where a detail shows; their page then shows its details under the same
 * headings as the GM's, and locking a heading takes just the heading away.
 *
 * The example world's own faction sheet: Seat and Leader are links, Founded a date, "People in
 * Cinderford" a tick box, under three headings.
 *
 * Worldbuilding wording: a world with its game tools hidden offers no "Show this page" and no new
 * progress clock on a page, its New page and Duplicate tips say Private, and its public wiki's
 * front page reads as a setting. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type WorldRow = Row & { gmScreen?: { pages: string[]; rolls: unknown[]; sheets?: Record<string, SheetField[]> }; playerSheets?: Record<string, SheetField[]> }
const worldOf = async (page: Page, id: string) => (await getRecord(page, 'worlds', id)) as WorldRow

const sheet: SheetField[] = [
  { name: 'Motto', kind: 'text' },
  { name: 'Rule', kind: 'heading' },
  { name: 'Seat', kind: 'link', of: 'location' },
  { name: 'Standing', kind: 'pick', options: ['Rising', 'Fallen'], party: true, turn: true, phone: true },
  { name: 'True paymaster', kind: 'text', gm: true },
  { name: 'Whispers', kind: 'heading', gm: true },
  { name: 'Rumoured', kind: 'check' },
  { name: 'Debts', kind: 'ticks', boxes: 4, aka: ['Owed'] },
  { name: 'Only secrets', kind: 'heading' },
  { name: 'Weakness', kind: 'text', gm: true },
]

test('what players get of a sheet: its headings and the names under them, and nothing private', () => {
  const theirs = playersLayout(sheet)
  expect(theirs).toEqual([
    { name: 'Motto', kind: 'text' },
    // Under a Private heading: they come first, under no heading.
    { name: 'Rumoured', kind: 'check' },
    { name: 'Debts', kind: 'ticks', boxes: 4, aka: ['Owed'] },
    { name: 'Rule', kind: 'heading' },
    { name: 'Seat', kind: 'link' },
    { name: 'Standing', kind: 'pick' },
  ])
  const text = JSON.stringify(theirs)
  for (const secret of ['True paymaster', 'Whispers', 'Only secrets', 'Weakness', 'Rising', 'Fallen', 'location', 'party', 'turn', 'phone']) expect(text, secret).not.toContain(secret)
  // Doing it twice changes nothing (a player's device cleans what it was sent the same way).
  expect(playersLayout(theirs)).toEqual(theirs)

  // A starter set names a group on each detail: the groups are its headings.
  expect(playersLayout([{ name: 'AC', kind: 'number', group: 'Fighting' }, { name: 'Notes', kind: 'long' }]).map((x) => `${x.name}:${x.kind}`)).toEqual(['Notes:long', 'Fighting:heading', 'AC:number'])

})

const pg = (id: string, type: string, fields: { key: string; value: string; gm?: boolean; to?: string }[], more: Partial<Entity> = {}) =>
  ({ id, worldId: 'w', type, name: id, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields, createdAt: 1, updatedAt: 1, ...more }) as Entity

test('the world keeps for players only the headings and names that a page they can read has', () => {
  const world = { gmScreen: { pages: [], rolls: [], sheets: { faction: sheet, deity: [{ name: 'Secret loyalties', kind: 'heading' }, { name: 'True master', kind: 'text' }] as SheetField[] } } }
  const pages = [
    // Players read this one: its seat (a page they can read) and its debts, under the sheet's other name for them.
    pg('guild', 'faction', [{ key: 'Seat', value: 'Harbour', to: 'harbour' }, { key: 'owed', value: '2 / 4' }, { key: 'Standing', value: 'Rising', gm: true }]),
    // This one's seat is a page they can't read, so the detail never reaches them.
    pg('court', 'faction', [{ key: 'Seat', value: 'Vault', to: 'vault' }, { key: 'Rumoured', value: 'Yes', gm: true }]),
    // A page only the GM reads, a template, and a page shown to one player by name.
    pg('cabal', 'faction', [{ key: 'Motto', value: 'Unseen' }, { key: 'Standing', value: 'Fallen' }], { visibility: 'gm' }),
    pg('blank', 'faction', [{ key: 'Motto', value: 'Yours here' }], { template: true }),
    pg('circle', 'faction', [{ key: 'Rumoured', value: 'Yes' }], { visibility: 'gm', revealedTo: ['u-1'] }),
    pg('harbour', 'location', []),
    pg('vault', 'location', [], { visibility: 'gm' }),
    // Every god is the GM's alone: nothing of the gods' sheet goes, not even its heading.
    pg('sleeper', 'deity', [{ key: 'True master', value: 'Nobody' }], { visibility: 'gm' }),
  ]
  expect(playerSheetsOf(world, pages)).toEqual({
    faction: [
      { name: 'Rumoured', kind: 'check' },
      // Only the name in use goes: "Owed" is on a page, "Debts" is on none.
      { name: 'Owed', kind: 'ticks', boxes: 4 },
      { name: 'Rule', kind: 'heading' },
      { name: 'Seat', kind: 'link' },
    ],
  })
  // No page players can read: nothing is kept, and a world with no sheet of its own keeps nothing.
  expect(playerSheetsOf(world, pages.filter((p) => p.visibility === 'gm'))?.deity).toBeUndefined()
  expect(playerSheetsOf(world, [])).toBeUndefined()
  expect(playerSheetsOf({ gmScreen: { pages: [], rolls: [] } }, pages)).toBeUndefined()
  expect(playerSheetsOf({}, pages)).toBeUndefined()
  // A heading whose only detail in use is locked on every page it is on leaves with it.
  expect(usedLayout(playersLayout(sheet), [{ fields: [{ key: 'Motto', value: 'x' }] }])).toEqual([{ name: 'Motto', kind: 'text' }])
})

test('a player reads the sheet they were sent, an older world its character tiles, and otherwise the game’s starter set', () => {
  const shared = { token: 't', fetchedAt: 1 } as World['shared']
  // The owner (and "view as player" on their device): worked out from the sheet itself.
  expect(playersSheetFor({ gmScreen: { pages: [], rolls: [], sheets: { faction: sheet } } }, 'faction', 'dnd').map((x) => x.name)).toEqual(['Motto', 'Rumoured', 'Debts', 'Rule', 'Seat', 'Standing'])
  // A player: what came with the world, cleaned again in case it isn't what this app would send.
  const sent = [{ name: 'Rule', kind: 'heading' }, { name: 'Seat', kind: 'link' }, { name: 'Smuggled', kind: 'text', gm: true }, { name: 'Odd', kind: 'no such kind' }, 7] as unknown as SheetField[]
  expect(playersSheetFor({ shared, playerSheets: { faction: sent } }, 'faction', 'dnd')).toEqual([
    { name: 'Rule', kind: 'heading' },
    { name: 'Seat', kind: 'link' },
    { name: 'Odd', kind: 'text' },
  ])
  // A kind with no sheet sent: nothing for a faction, the game's own headings for a character.
  expect(playersSheetFor({ shared }, 'faction', 'dnd')).toEqual([])
  expect(playersSheetFor({ shared }, 'pc', 'dnd').some((x) => x.kind === 'heading' && x.name === 'Fighting')).toBe(true)
  // A world last saved before headings were sent still has the character's tiles.
  expect(playersSheetFor({ shared, pcSheet: [{ name: 'Grit', kind: 'ticks', boxes: 3, phone: true, group: 'Nerve' }] }, 'pc', 'dnd')).toEqual([
    { name: 'Nerve', kind: 'heading' },
    { name: 'Grit', kind: 'ticks', boxes: 3 },
  ])
  expect(playersSheetFor(null, 'pc', 'dnd')).toEqual([])
})

test('the example’s faction sheet: links, a date and a tick box under headings, for the GM and for players', async ({ page, world }) => {
  const council = world.page('The Regency Council')
  const church = world.page('The Church of the Unburnt Saint')
  const barges = world.page('The Barge Clans')
  await open(page, `/w/${world.slug}/p/${council.id}`)
  const before = await worldOf(page, world.id)
  try {
    expect(before.gmScreen?.sheets?.faction?.map((x) => `${x.name}:${x.kind}`)).toEqual([
      'At a glance:heading',
      'Seat:link',
      'Leader:link',
      'Strength:text',
      'In the Ashenreach:heading',
      'People in Cinderford:check',
      'Founded:date',
      'Arms:heading',
      'Crest:text',
    ])
    // The world came with the players' copy of it.
    expect(before.playerSheets?.faction?.filter((x) => x.kind === 'heading').map((x) => x.name)).toEqual(['At a glance', 'In the Ashenreach', 'Arms'])

    const facts = page.locator('.facts').first()
    await expect(facts.locator('.fact-heading')).toHaveText(['At a glance', 'In the Ashenreach', 'Arms'])
    await expect(facts.getByRole('link', { name: 'Caer Ardith' })).toBeVisible()
    await expect(facts.getByRole('link', { name: 'Marius Vell' })).toBeVisible()
    await expect(facts).toContainText('Frostcall 2981 AW')
    // A date written in full is a day on the calendar; a tick box is a tick.
    const founded = ((await getRecord(page, 'entities', church.id)) as unknown as { fields: { key: string; when?: unknown }[] }).fields.find((d) => d.key === 'Founded')
    // (1 Highsun 3007: months count from 0 in the app.)
    expect(founded?.when).toEqual({ year: 3007, month: 5, day: 1 })
    await open(page, `/w/${world.slug}/p/${barges.id}`)
    await expect(page.locator('.facts').first().locator('.ticked')).toHaveCount(1)
    // A detail that isn't on the sheet comes first, above the headings.
    await expect(page.locator('.facts').first()).toContainText('Skipper in town')

    // Players: the same headings.
    const player = await page.context().newPage()
    try {
      await setView(player, world, 'player')
      await open(player, `/w/${world.slug}/p/${council.id}`)
      const theirs = player.locator('.facts').first()
      await expect(theirs.locator('.fact-heading')).toHaveText(['At a glance', 'In the Ashenreach', 'Arms'])
      await expect(theirs.getByRole('link', { name: 'Caer Ardith' })).toBeVisible()

      // The GM keeps one heading to themselves, and one detail's name.
      await open(page, `/w/${world.slug}/settings?at=sheets&kind=faction`)
      const box = page.locator('#settings-sheets')
      await box.getByRole('button', { name: 'Arms: players know' }).click()
      await expect(box.getByRole('button', { name: 'Arms: GM only' })).toContainText('GM only')
      await box.getByRole('button', { name: 'Strength: players know' }).click()
      await expect.poll(async () => (await worldOf(page, world.id)).playerSheets?.faction?.map((x) => x.name)).toEqual(['Crest', 'At a glance', 'Seat', 'Leader', 'In the Ashenreach', 'People in Cinderford', 'Founded'])

      // The heading is gone from the player's page; the crest under it is still theirs to read, with no heading.
      await open(player, `/w/${world.slug}/p/${council.id}`)
      await expect(theirs.locator('.fact-heading')).toHaveText(['At a glance', 'In the Ashenreach'])
      await expect(theirs).toContainText('An empty throne in gold')
      // The GM's own page still has all three.
      await open(page, `/w/${world.slug}/p/${council.id}`)
      await expect(page.locator('.facts').first().locator('.fact-heading')).toHaveText(['At a glance', 'In the Ashenreach', 'Arms'])
    } finally {
      await player.close()
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a world set up before headings went to players catches up when its owner opens it, once, and names nothing no page shows', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const first = await worldOf(page, world.id)
  // A sheet for a kind with no page players can read has a heading that is a secret by itself.
  const quiet = 'custom:no-such-kind'
  const before = await patchRecord(page, 'worlds', world.id, {
    playerSheets: undefined,
    gmScreen: { ...first.gmScreen!, sheets: { ...first.gmScreen!.sheets, [quiet]: [{ name: 'Secret loyalties', kind: 'heading' }, { name: 'True master', kind: 'text' }] } },
  })
  try {
    expect((await worldOf(page, world.id)).playerSheets).toBeUndefined()
    await open(page, `/w/${world.slug}`)
    await expect.poll(async () => (await worldOf(page, world.id)).playerSheets?.faction?.length ?? 0).toBeGreaterThan(3)
    const caught = await worldOf(page, world.id)
    expect(caught.playerSheets).toEqual((before as WorldRow).playerSheets)
    expect(JSON.stringify(caught.playerSheets)).not.toMatch(/Secret loyalties|True master/)

    // Opening it again writes nothing, and nor does the same thing with its keys in another order
    // (as the cloud hands a record back): two devices must never take turns rewriting it.
    const flipped = Object.fromEntries(Object.entries(caught.playerSheets!).reverse().map(([k, rows]) => [k, rows.map((x) => Object.fromEntries(Object.entries(x).reverse()))]))
    expect(JSON.stringify(flipped)).not.toBe(JSON.stringify(caught.playerSheets))
    await patchRecord(page, 'worlds', world.id, { playerSheets: flipped })
    await open(page, `/w/${world.slug}`)
    await page.waitForTimeout(3500)
    const after = await worldOf(page, world.id)
    expect(after.updatedAt).toBe(caught.updatedAt)
    expect(JSON.stringify(after.playerSheets)).toBe(JSON.stringify(flipped))
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a wiki reader’s page has the headings that came with the world', async ({ page, world }) => {
  await offline(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'wiki')
  try {
    const council = world.page('The Regency Council')
    await open(page, `/w/${copy.id}/p/${council.id}`)
    await expect(page.locator('.facts').first().locator('.fact-heading')).toHaveText(['At a glance', 'In the Ashenreach', 'Arms'])
  } finally {
    await copy.remove()
  }
})

test('a worldbuilding world has no game buttons on a page, and its tips say Private', async ({ page, world }) => {
  const shown = world.dump.entities.find((e) => e.type === 'location' && e.visibility === 'players' && !e.template && !(e.clocks ?? []).length)!
  const clocked = world.dump.entities.find((e) => e.visibility === 'players' && !e.template && (e.clocks ?? []).length > 0)
  await open(page, `/w/${world.slug}/p/${shown.id}`)
  // With the game in it: both buttons are there.
  await expect(page.getByRole('button', { name: /Show this page/ }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: '+ New clock' })).toBeVisible()
  const before = await patchRecord(page, 'worlds', world.id, { hideGame: true })
  try {
    await open(page, `/w/${world.slug}/p/${shown.id}`)
    await expect(page.getByRole('heading', { name: shown.name, level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: /Show this page/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '+ New clock' })).toHaveCount(0)
    // A page that already has a clock keeps it, with no way to add another.
    if (clocked) {
      await open(page, `/w/${world.slug}/p/${clocked.id}`)
      await expect(page.locator('.clocks .clock-list')).toBeVisible()
      await expect(page.getByRole('button', { name: '+ New clock' })).toHaveCount(0)
    }
    // The tips a worldbuilder meets say Private, not GM only.
    await page.getByRole('button', { name: 'More', exact: true }).first().click()
    await expect(page.getByRole('button', { name: /Duplicate/ })).toHaveAttribute('title', /It starts Private\./)
    await open(page, `/w/${world.slug}`)
    await expect(page.getByRole('button', { name: 'New page', exact: true })).toHaveAttribute('title', /It starts Private/)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('the public wiki of a world with no game reads as a setting', async ({ page, world }) => {
  await offline(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'wiki')
  try {
    // A game world (the server sends its campaigns): the story so far is on the front page.
    const campaign = world.dump.campaigns.find((c) => c.visibility !== 'gm')!
    await putBack(page, 'campaigns', [['c-testcopy', { ...(campaign as unknown as Row), id: 'c-testcopy', worldId: copy.id }]])
    await open(page, `/w/${copy.id}`)
    await expect(page.getByRole('heading', { name: 'The story so far' })).toBeVisible()
    await patchRecord(page, 'worlds', copy.id, { hideGame: true })
    await open(page, `/w/${copy.id}`)
    await expect(page.getByText('Public wiki · read only')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Recently added' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'The story so far' })).toHaveCount(0)
    // People, not NPCs, on the cards.
    await expect(page.locator('.wiki-cards')).toContainText('People')
    await expect(page.locator('.wiki-cards')).not.toContainText('NPCs')
  } finally {
    await putBack(page, 'campaigns', [['c-testcopy', null]])
    await copy.remove()
  }
})

test('a progress clock that fills stays where it is until the page is opened again, and a page picker puts an exact name first (CAMPAIGN-7, CAMPAIGN-14)', async ({ page, world }) => {
  const now = Date.now()
  const blank = { worldId: world.id, summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now }
  const pages = [
    { ...blank, id: crypto.randomUUID(), type: 'faction', name: 'ZZ Lantern of the Ninth', clocks: [{ id: 'zz-c1', name: 'ZZ The flood', segments: 4, filled: 3 }] },
    { ...blank, id: crypto.randomUUID(), type: 'item', name: 'Old ZZ Lantern' },
    { ...blank, id: crypto.randomUUID(), type: 'faction', name: 'ZZ Lantern' },
  ]
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', pages.map((p) => [p.id, p as Row]))
  try {
    await open(page, `/w/${world.slug}/clocks`)
    const grids = page.locator('.clock-grid')
    const flood = page.locator('.clock-row', { hasText: 'ZZ The flood' })
    await expect(grids.first().locator('.clock-row', { hasText: 'ZZ The flood' })).toBeVisible()
    const at = (await flood.boundingBox())!
    await page.getByRole('button', { name: 'Fill a slice of “ZZ The flood”' }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', pages[0].id))?.clocks as { filled: number }[])[0].filled).toBe(4)
    // Full now, and still under the finger: not moved down to Run out while the page is open.
    await expect(grids.first().locator('.clock-row', { hasText: 'ZZ The flood' })).toBeVisible()
    const still = (await flood.boundingBox())!
    expect(Math.abs(still.y - at.y)).toBeLessThan(2)
    await open(page, `/w/${world.slug}/clocks`)
    await expect(page.locator('h2', { hasText: 'Run out' })).toBeVisible()
    await expect(grids.last().locator('.clock-row', { hasText: 'ZZ The flood' })).toBeVisible()

    // The picker: the exact name first, then names that start with it, then the rest.
    await page.getByRole('button', { name: '+ New clock' }).click()
    await page.getByRole('combobox', { name: /On which page/ }).fill('zz lantern')
    await expect(page.locator('.page-picker-list button')).toHaveText([/ZZ Lantern$/, /ZZ Lantern of the Ninth/, /Old ZZ Lantern/])
  } finally {
    await putBack(page, 'entities', pages.map((p) => [p.id, null]))
  }
})

test('+ Detail and + Dress put the cursor in the new row; a blank row isn’t kept, and a name with nothing in it is only for the editor', async ({ page, world }) => {
  const now = Date.now()
  const id = 'blank-rows'
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', [[id, { id, worldId: world.id, type: 'lore', name: 'Blank rows', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'Seat', value: '' }], createdAt: now, updatedAt: now + 1 } as Row]])
  try {
    await open(page, `/w/${world.slug}/p/${id}?edit=1`)
    await page.getByRole('button', { name: '+ Detail' }).click()
    await expect(page.getByRole('textbox', { name: 'Detail', exact: true }).last()).toBeFocused()
    await page.keyboard.type('Motto')
    await page.keyboard.press('Tab')
    await page.keyboard.type('We keep the light')
    // One more, left blank.
    await page.getByRole('button', { name: '+ Detail' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()
    await expect(page.locator('.facts')).toContainText('We keep the light')
    await expect(page.locator('.facts dt')).toHaveText(['Motto'])
    // “Seat” is still there to fill in the next time the page is edited.
    const kept = (await getRecord(page, 'entities', id)) as unknown as Entity
    expect(kept.fields.map((f) => f.key)).toEqual(['Seat', 'Motto'])
  } finally {
    await putBack(page, 'entities', [[id, null]])
  }
})

test('a window opened from a page’s More covers the bars and closes the menu; the focus goes back to More', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/p/${world.page('Sabe Hallows').id}`)
  const more = page.locator('.page-more-toggle')
  await more.click()
  await page.getByRole('button', { name: /Merge into another page/ }).click()
  const box = page.getByRole('dialog', { name: /Merge “Sabe Hallows”/ })
  await expect(box).toBeVisible()
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  // The top bar is behind it: what is on top there is the window's own shade.
  expect(await page.evaluate(() => !!document.elementFromPoint(300, 20)?.closest('.modal-backdrop'))).toBe(true)
  // The list of pages is part of the window: its foot is inside it, not cut by it.
  await box.getByRole('combobox').fill('an')
  await expect(box.locator('.page-picker-list li').nth(8)).toBeVisible()
  const cut = await box.evaluate((m) => m.querySelector('.page-picker-list')!.getBoundingClientRect().bottom - m.getBoundingClientRect().bottom)
  expect(cut).toBeLessThanOrEqual(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  await expect(more).toBeFocused()
})

test('+ Relationship brings its form into sight with the cursor in it', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/p/${world.page('Sabe Hallows').id}`)
  await page.getByRole('button', { name: '+ Relationship' }).click()
  const first = page.getByRole('combobox', { name: 'Relationship', exact: true })
  await expect(first).toBeFocused()
  await expect(first).toBeInViewport()
})

test('+ Relationship pressed while the page is still being read stays in sight as its links arrive above it', async ({ page, world }) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  await page.goto(`/w/${world.slug}/p/${world.page('Sabe Hallows').id}`)
  await page.getByRole('button', { name: '+ Relationship' }).click()
  const first = page.getByRole('combobox', { name: 'Relationship', exact: true })
  await expect(page.locator('.relation-list > li').first()).toBeVisible()
  // The screen puts a kept place back twice, the second time a quarter of a second later: neither may pull the form away.
  await page.waitForTimeout(1000)
  await expect(first).toBeFocused()
  await expect(first).toBeInViewport()
})

test('an event says its date once, and its own words for it when they say something else', async ({ page, world }) => {
  const event = world.dump.entities.find((e) => e.type === 'event' && e.eventWhen && e.eventDate && !e.eventEnd && !e.template)!
  await open(page, `/w/${world.slug}/p/${event.id}`)
  const line = page.locator('.kicker').first()
  const said = event.eventDate!
  expect((await line.textContent())!.split(said).length - 1, said).toBe(1)
  await patchRecord(page, 'entities', event.id, { eventDate: 'The night of the long knives' })
  try {
    await open(page, `/w/${world.slug}/p/${event.id}`)
    await expect(line).toContainText('The night of the long knives')
  } finally {
    await patchRecord(page, 'entities', event.id, { eventDate: said })
  }
})

test('another address typed in the same tab opens at its top, not as far down as the last screen was', async ({ page, world }) => {
  await page.goto(`/w/${world.slug}/npcs`)
  await expect(page.locator('.entity-cards > .card').nth(40)).toBeAttached()
  await page.evaluate(() => window.scrollTo(0, 1500))
  await page.waitForTimeout(400)
  await page.goto(`/w/${world.slug}/items`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.waitForTimeout(700)
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(50)
  // And a reload still comes back to where you were.
  await expect(page.locator('.entity-cards > .card').nth(10)).toBeAttached()
  await page.evaluate(() => window.scrollTo(0, 600))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400)
  await page.waitForTimeout(600)
  await page.reload()
  // The place comes back once the list has drawn.
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 15_000 }).toBeGreaterThan(400)
})

test('players read Leads over their list of quests', async ({ page, world }) => {
  await setView(page, world, 'player')
  await open(page, `/w/${world.slug}/quests`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Leads')
  await expect(page.getByRole('heading', { level: 1 })).not.toContainText('Quests')
  await setView(page, world, 'gm')
})

test('a detail left empty shows no bare label to anyone, and a GM only one stays out of player view', async ({ page, world }) => {
  const borrin = world.page('Borrin Halt')
  await page.goto(`/w/${world.slug}`)
  const before = await patchRecord(page, 'entities', borrin.id, {
    visibility: 'players',
    fields: [
      { key: 'Oldest friend', value: 'KNOWNWORD' },
      { key: 'Waiting label', value: ' ' },
      { key: 'SECRETWORD label', value: '', gm: true },
      { key: 'Hidden debt', value: 'SECRETWORD', gm: true },
    ],
  })
  try {
    await page.goto(`/w/${world.slug}/p/${borrin.id}`)
    await expect(page.locator('.facts')).toContainText('SECRETWORD')
    await expect(page.locator('.facts')).not.toContainText('Waiting label')
    await expect(page.locator('.facts')).not.toContainText('SECRETWORD label')
    await setView(page, world, 'player')
    for (const to of [`/w/${world.slug}/p/${borrin.id}`, `/w/${world.slug}/print/e/${borrin.id}?copy=players`]) {
      await page.goto(to)
      await expect(page.locator('#root')).toContainText('KNOWNWORD')
      await expect(page.locator('body')).not.toContainText('Waiting label')
      await expect(page.locator('body')).not.toContainText('SECRETWORD')
    }
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'entities', [[borrin.id, before]])
  }
})
