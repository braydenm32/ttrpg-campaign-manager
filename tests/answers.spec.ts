import { closeNote, expect, open, setView, test, type Device, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { Entity, Pin, World, WorldMap } from '../src/db'
import { answersFor, prepareAnswers, readGive, type Answer, type AnswerFacts, type RulesEntry } from '../src/answers/answers'

/**
 * Search that answers and does (src/answers, the owner's 23b: 7c, 8b, 9c, 10c).
 *
 * Without a browser: what the typed words answer (a roll, today and the moons, the purse, how far on
 * a map by its scale, a table, a beast, a rule) and that acts (move the date or the clock, give, show)
 * come only after a “>”, a lone “>” listing an example of each; an act says what Enter does, whether
 * it reaches players (asking first where it would reveal something) and that it leaves an Undo; a
 * player gets a plain dice roll and nothing else; a worldbuilding world has no purse, give, show or clock.
 *
 * In the example world, on a laptop and a phone: each answer shows at the top of search; Enter on a
 * roll rolls again and, in a session being played, notes it in What happened with an Undo; “>+1 day”
 * moves the date and Undo puts it back; “>give …” offers to hand over the item that exists or make a
 * new one, each with Undo, and a GM-only name in a new item's name asks first; “>show …” puts a page
 * players can read up at once with Undo, and asks first for a GM-only one; a player gets none of it;
 * a worldbuilding world has no game acts. Each test puts back what it changed.
 */

// ---------- the sums ----------

const CAL = {
  months: ['Frost', 'Thaw', 'Sun'].map((name) => ({ name, days: 30 })),
  weekdays: ['One', 'Two', 'Three'],
  moons: [{ name: 'Pale', cycle: 20, offset: 0 }],
  holidays: [{ name: 'Lantern Night', month: 1, day: 16 }],
  era: 'AR',
  today: { year: 1400, month: 1, day: 15 },
}
const page = (over: Partial<Entity> & { id: string; name: string }) => ({ worldId: 'w', type: 'npc', visibility: 'players', tags: [], fields: [], body: '', summary: '', createdAt: 1, updatedAt: 1, ...over }) as unknown as Entity
const PAGES = [
  page({ id: 'varra', type: 'pc', name: 'Varra Nine-Knuckles' }),
  page({ id: 'quorl', type: 'pc', name: 'Quorl', visibility: 'gm' }),
  page({ id: 'tin', type: 'item', name: 'The Cut Oil Tin' }),
  page({ id: 'cinder', type: 'location', name: 'Cinderford' }),
  page({ id: 'fort', type: 'location', name: 'Fort Mercy' }),
  page({ id: 'barrow', type: 'location', name: 'Glass Barrow', visibility: 'gm' }),
  page({ id: 'road', type: 'location', name: 'Road to Ruin' }),
  page({ id: 'names', type: 'table', name: 'Soldier Names', entries: ['Bertrand'] } as Partial<Entity> & { id: string; name: string }),
]
const MAP = { id: 'm', worldId: 'w', name: 'The Regency', visibility: 'players', scale: { pixels: 100, distance: 10, unit: 'miles' } } as unknown as WorldMap
const PINS = [
  { id: 'p1', mapId: 'm', kind: 'point', position: [0, 0], entityId: 'cinder' },
  { id: 'p2', mapId: 'm', kind: 'point', position: [0, 460], entityId: 'fort' },
  { id: 'p3', mapId: 'm', kind: 'point', position: [10, 10], entityId: 'varra', token: { side: 'party' } },
] as unknown as Pin[]
const BEASTS: RulesEntry[] = [{ t: 'Basilisk', k: 'Serpent', a: ['Cockatrice'], b: 'The king of serpents, whose look kills.\n\n## What it stands for', f: [{ key: 'Weakness', value: 'the weasel' }] }]
const RULES: RulesEntry[] = [{ t: 'Conditions', k: 'Rules: Core Mechanics', b: 'Conditions are effects.\n\n###### VULNERABLE\n\nAll rolls against you have advantage.\n\n###### HIDDEN\n\nOut of sight.' }]

const facts = (over: Partial<AnswerFacts> = {}, world: Partial<World> = {}): AnswerFacts => ({
  world: { id: 'w', name: 'W', calendar: CAL, partyCoin: [{ name: 'gold', amount: 12 }], gmScreen: { pages: [], rolls: [], revealOn: { barrow: { year: 1400, month: 1, day: 17 } } }, ...world } as unknown as World,
  gm: true,
  building: false,
  prepared: prepareAnswers({ entities: PAGES, maps: [MAP], pins: PINS }),
  party: PAGES.filter((e) => e.type === 'pc'),
  beasts: BEASTS,
  conditions: ['Prone', 'Grappled'],
  game: 'D&D 5e',
  ...over,
})
const rolls = () => {
  const kept = new Map<string, unknown>()
  return { once: <T,>(key: string, make: () => T): T => (kept.has(key) ? (kept.get(key) as T) : (kept.set(key, make()), kept.get(key) as T)) }
}
const keys = (list: Answer[]) => list.map((a) => a.key)
const one = (text: string, key: string, f = facts()) => answersFor(text, f, rolls()).find((a) => a.key === key)

test.describe('the sums', () => {
  test.skip(({ device }) => device !== 'laptop', 'no browser needed')

  test('answers come as you type; acts only after a “>”', () => {
    const roll = one('2d6+3', 'answer:roll')!
    expect(roll.label).toBe('Roll · 2d6+3')
    expect(Number(roll.title)).toBeGreaterThanOrEqual(5)
    expect(roll.does.kind).toBe('again')
    expect(roll.changes).toBe(false)
    // The same roll stays while the box does.
    const r = rolls()
    expect(answersFor('2d6+3', facts(), r)[0].title).toBe(answersFor('2d6+3', facts(), r)[0].title)
    // An answer typed after “>” still shows.
    expect(keys(answersFor('>2d6+3', facts(), rolls()))).toContain('answer:roll')
    expect(one('not a roll d', 'answer:roll')).toBeUndefined()
    // Blades in the Dark's own dice, with what they came to.
    const pool = one('risky 2 great', 'answer:roll', facts({ game: 'Blades in the Dark' }))!
    expect(Number(pool.title.match(/\d+/)![0])).toBeLessThanOrEqual(6)
    expect(`${pool.title} ${pool.sub ?? ''}`).toMatch(/success|Bad outcome/)

    const today = one('today', 'answer:date')!
    expect(today.title).toContain('15')
    expect(today.sub).toContain('Pale')
    expect(today.more).toContain('Lantern Night tomorrow')
    expect(one('purse', 'answer:purse')!.title).toBe('12 gold')

    const far = one('Cinderford to Fort Mercy', 'answer:far')!
    expect(far.title).toBe('46 miles as the crow flies')
    expect(far.sub).toBe('On foot about 2 days · riding a day')
    expect(far.does).toEqual({ kind: 'go', to: expect.stringContaining('/maps/m') })
    // A page whose own name has “to” in it is that page, not a trip.
    expect(one('Road to Ruin', 'answer:far')).toBeUndefined()
    expect(one('Cinderford to Glass Barrow', 'answer:far')!.title).toBe('Not on one map with a scale')

    expect(one('soldier name', 'answer:table')!.title).toBe('Bertrand')
    expect(one('cockatrice', 'answer:beast')!.title).toBe('Basilisk')
    expect(one('cockatrice', 'answer:beast')!.more).toBe('Weakness: the weasel')
    // A game whose rules aren't in the app: the condition by name, and Look it up for its words.
    expect(one('prone', 'answer:rule')!.does).toEqual({ kind: 'lookup', words: 'Prone' })
    // A game whose rules come with the app: the words under the heading.
    const rule = one('vulnerable', 'answer:rule', facts({ rules: { name: 'Daggerheart SRD', source: 'daggerheart', entries: RULES } }))!
    expect(rule.title).toBe('Vulnerable')
    expect(rule.sub).toBe('All rolls against you have advantage.')

    // How many of a kind there are, and how many of those are secret (FRAME-34).
    expect(one('how many places', 'answer:count')).toMatchObject({ title: '4 places', sub: '1 GM only · 3 players can see', changes: false })
    expect(one('how many pages are there?', 'answer:count')!.title).toBe('8 pages')
    expect(one('how many people', 'answer:count')!.title).toBe('0 NPCs')
    expect(one('how many dragons', 'answer:count')).toBeUndefined()

    // Words that name an act, without “>”: only a line offering the “>”, which changes nothing.
    for (const t of ['+1 day', 'give Varra the oil tin', 'show Fort Mercy']) {
      const list = answersFor(t, facts(), rolls())
      expect(list.some((a) => a.changes), t).toBe(false)
      expect(list.find((a) => a.key === 'answer:act-hint')!.does).toEqual({ kind: 'type', text: `>${t}` })
    }
  })

  test('acts say what Enter does, whether they reach players, and leave an Undo', () => {
    const lone = answersFor('>', facts(), rolls())
    expect(lone.map((a) => a.title)).toEqual(['>2d6+3', '>today', '>purse', '>Cinderford to Fort Mercy', '>soldier names', '>+1 day', '>give Varra the Cut Oil Tin', '>show Cinderford'])
    expect(lone.every((a) => a.does.kind === 'type' && !a.changes)).toBe(true)
    // A world with no scaled map, table, character or page for players: no line it has nothing for (FRAME-15).
    const bare = answersFor('>', facts({ prepared: prepareAnswers({ entities: [], maps: [], pins: [] }), party: [] }), rolls())
    expect(bare.map((a) => a.title)).toEqual(['>2d6+3', '>today', '>purse', '>+1 day', '>give the party a silver locket'])

    const day = one('>+1 day', 'act:date')!
    expect(day).toMatchObject({ title: 'Move the date on a day', changes: true, undo: true, reaches: 'yes', does: { kind: 'date', days: 1, reveals: [] } })
    // Two days on reaches the day a GM-only page was set to be revealed: it asks first.
    expect(one('>+2 days', 'act:date')).toMatchObject({ reaches: 'asks', enter: 'review it', does: { days: 2, reveals: ['barrow'] } })
    expect(one('>-1 week', 'act:date')!.does).toMatchObject({ days: -3, reveals: [] })
    expect(one('>+3 hours', 'act:hours')!.does).toEqual({ kind: 'hours', hours: 3 })
    expect(one('>+1 day', 'act:date', facts({}, { calendar: undefined }))!.title).toBe('This world has no date yet')

    // give: both lines when an item of that name exists (10c).
    expect(readGive('give Varra the oil tin', facts().party)).toMatchObject({ who: { id: 'varra' }, item: 'the oil tin' })
    expect(readGive('give the oil tin to Varra', facts().party)).toMatchObject({ who: { id: 'varra' }, item: 'the oil tin' })
    expect(readGive('give the party a rope', facts().party)).toMatchObject({ who: 'party', item: 'a rope' })
    const give = answersFor('>give Varra the oil tin', facts(), rolls())
    expect(keys(give).slice(0, 2)).toEqual(['act:hand', 'act:make'])
    expect(give[0]).toMatchObject({ title: 'Hand The Cut Oil Tin to Varra Nine-Knuckles', reaches: 'yes', undo: true, does: { kind: 'hand', itemId: 'tin', to: 'varra' } })
    expect(give[1]).toMatchObject({ title: 'Give a new item, “Oil tin”, to Varra Nine-Knuckles', does: { kind: 'make', name: 'Oil tin', to: 'varra' } })
    // A character whose page is GM only: the new item stays secret, so it reaches no one.
    expect(one('>give Quorl a rope', 'act:make')).toMatchObject({ reaches: undefined, does: { to: 'quorl', name: 'Rope' } })

    // show: a page players read goes up at once; a GM-only one asks first (9c).
    expect(one('>show Fort Mercy', 'act:show:fort')).toMatchObject({ reaches: 'yes', enter: 'show it', undo: true })
    expect(one('>show Glass Barrow', 'act:show:barrow')).toMatchObject({ reaches: 'asks', enter: 'review it' })
  })

  test('a player gets a plain roll and nothing else; a worldbuilding world has no game acts', () => {
    const player = facts({ gm: false })
    expect(keys(answersFor('2d6', player, rolls()))).toEqual(['answer:roll'])
    for (const t of ['today', 'purse', 'Cinderford to Fort Mercy', 'soldier name', 'cockatrice', 'how many places', '>', '>+1 day', '>2d6', '>show Fort Mercy']) expect(answersFor(t, player, rolls()), t).toEqual([])

    const building = facts({ building: true })
    expect(answersFor('>', building, rolls()).map((a) => a.title)).toEqual(['>2d6+3', '>today', '>Cinderford to Fort Mercy', '>soldier names', '>+1 day'])
    for (const t of ['purse', '>give Varra a rope', '>show Fort Mercy', '>+2 hours', 'prone']) expect(answersFor(t, building, rolls()).filter((a) => a.key !== 'answer:act-hint'), t).toEqual([])
    expect(one('>+1 day', 'act:date', building)).toMatchObject({ changes: true, reaches: undefined })
    expect(one('how many people', 'answer:count', building)!.sub ?? '').not.toContain('GM only')
    expect(keys(answersFor('cockatrice', building, rolls()))).toContain('answer:beast')
  })
})

// ---------- in the example world ----------

async function openSearch(page: Page, device: Device) {
  await closeNote(page)
  if (device === 'phone') await page.getByRole('button', { name: 'Search' }).first().click()
  else await page.keyboard.press('Control+k')
  const box = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
  await expect(box).toBeVisible()
  return box
}
const rows = (page: Page) => page.getByRole('dialog', { name: 'Search' }).locator('.search-answer')
const row = (page: Page, text: string | RegExp) => rows(page).filter({ hasText: text }).first()
/** Enter on a laptop, a tap on a phone. */
async function enter(page: Page, device: Device, text: string | RegExp) {
  if (device === 'phone') await row(page, text).click()
  else {
    await expect(page.locator('.search-results li.active .search-answer')).toContainText(text)
    await page.keyboard.press('Enter')
  }
}
const toast = (page: Page, text: string | RegExp) => page.locator('.undo-toast').filter({ hasText: text }).first()

test('each answer shows at the top of search, and Enter on a roll rolls again and notes it while a session is played', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  const session = world.session(1)
  const before = await (async () => {
    await open(page, w)
    return getRecord(page, 'sessions', session.id)
  })()
  try {
    // Session #1 is being played (started, not marked played): a roll made again goes in its What happened.
    await patchRecord(page, 'sessions', session.id, { startedAt: Date.now(), playedAt: undefined, happened: '' })
    await open(page, w)
    const box = await openSearch(page, device)
    await expect(page.getByRole('dialog', { name: 'Search' })).toContainText('It answers as you type')
    await box.fill('2d6+3')
    await expect(rows(page).first()).toContainText('Roll · 2d6+3')
    await expect(page.locator('.search-results li').first().locator('.search-answer')).toHaveCount(1)
    await enter(page, device, 'Roll · 2d6+3')
    // The box stays open, and the roll is in What happened with the time, as the quick note writes it.
    await expect(box).toBeVisible()
    await expect.poll(async () => ((await getRecord(page, 'sessions', session.id))?.happened as string) ?? '').toMatch(/^- \d\d?:\d\d.* Rolled 2d6\+3: \d+ \(2d6 \[\d, \d\] \+ 3\)$/)
    await toast(page, 'added to What happened in #1').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', session.id))?.happened as string) ?? '').toBe('')

    for (const [typed, shown] of [
      ['today', 'Today in the world'],
      ['purse', 'The party’s purse'],
      ['Cinderford to Fort Mercy', /How far · Cinderford to Fort Mercy.*as the crow flies/],
      ['soldier name', 'From your table · Soldier Names'],
      ['cockatrice', 'Beast lore'],
      ['prone', 'Rules · a condition in D&D 5e'],
    ] as const) {
      await box.fill(typed)
      await expect(rows(page).first(), typed).toContainText(shown)
      // Answers only: nothing that changes the world without a “>”.
      await expect(page.locator('.answer-act')).toHaveCount(0)
    }
    // A rule opens Look it up with its name in the box.
    await enter(page, device, 'Rules · a condition')
    await expect(page).toHaveURL(/\/lookup/)
    await expect(page.getByRole('searchbox', { name: 'Look up' })).toHaveValue('Prone')
  } finally {
    await putBack(page, 'sessions', [[session.id, before]])
  }
})

test('“>” lists what search can do; “>+1 day” moves the date with an Undo', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const before = (await getRecord(page, 'worlds', world.id)) as Row
  const today = () => getRecord(page, 'worlds', world.id).then((w) => JSON.stringify((w?.calendar as { today?: unknown })?.today))
  const was = await today()
  try {
    const box = await openSearch(page, device)
    await box.fill('>')
    await expect(rows(page)).toHaveCount(8)
    await expect(rows(page).first()).toContainText('>2d6+3')
    // Only what it can do: no pages, no places.
    await expect(page.locator('.search-results li strong')).toHaveCount(0)
    // An example puts its words in the box.
    await row(page, '>+1 day').click()
    await expect(box).toHaveValue('>+1 day')
    await expect(row(page, 'Move the date on a day')).toContainText('Undo after')
    await expect(row(page, 'Move the date on a day')).toContainText('Reaches players')
    await enter(page, device, 'Move the date on a day')
    await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0)
    await expect.poll(today).not.toBe(was)
    await page.locator('.undo-toast').filter({ hasText: /now/ }).first().getByRole('button', { name: 'Undo' }).click()
    await expect.poll(today).toBe(was)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('“>give …” hands over the item there is or makes a new one, and a GM-only name asks first', async ({ page, world, device }) => {
  const tin = world.page('The Cut Oil Tin')
  const varra = world.page('Varra Nine-Knuckles')
  await open(page, `/w/${world.slug}`)
  const was = await getRecord(page, 'entities', tin.id)
  const items = () => page.evaluate((wid) => new Promise<{ id: string; name: string; visibility: string; heldBy?: string }[]>((resolve) => {
    const req = indexedDB.open('ttrpg-campaign-manager')
    req.onsuccess = () => {
      const all = req.result.transaction('entities').objectStore('entities').getAll()
      all.onsuccess = () => resolve((all.result as { worldId: string; type: string; id: string; name: string; visibility: string; heldBy?: string }[]).filter((e) => e.worldId === wid && e.type === 'item'))
    }
  }), world.id)
  const count = (await items()).length
  const versions = () => page.evaluate((id) => new Promise<{ at: number; entity: { heldBy?: string } }[]>((resolve) => {
    const req = indexedDB.open('ttrpg-campaign-manager')
    req.onsuccess = () => {
      const all = req.result.transaction('history').objectStore('history').getAll()
      all.onsuccess = () => resolve((all.result as { entityId: string; at: number; entity: { heldBy?: string } }[]).filter((v) => v.entityId === id).sort((a, b) => a.at - b.at))
    }
  }), tin.id)
  const before = (await versions()).length
  try {
    let box = await openSearch(page, device)
    await box.fill('>give Varra the oil tin')
    await expect(rows(page).nth(0)).toContainText('Hand The Cut Oil Tin to Varra Nine-Knuckles')
    await expect(rows(page).nth(1)).toContainText('Give a new item, “Oil tin”, to Varra Nine-Knuckles')
    await enter(page, device, 'Hand The Cut Oil Tin')
    await expect.poll(async () => (await getRecord(page, 'entities', tin.id))?.heldBy).toBe(varra.id)
    // Saved as any page is (S10): History keeps the tin as it was, carried by whoever had it before.
    await expect.poll(async () => (await versions()).length).toBe(before + 1)
    expect((await versions()).at(-1)?.entity.heldBy).toBe(was?.heldBy)
    const kept = (await versions()).length
    await toast(page, 'is now carried by Varra').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', tin.id))?.heldBy).toBe(was?.heldBy)
    // The Undo is saved the same way: the handed-over version is in History too.
    await expect.poll(async () => (await versions()).length).toBe(kept + 1)

    box = await openSearch(page, device)
    await box.fill('>give Varra the oil tin')
    if (device === 'phone') await row(page, 'Give a new item').click()
    else {
      // Both rows first: an arrow pressed before the list is drawn moves nothing.
      await expect(rows(page).nth(1)).toContainText('Give a new item')
      await page.keyboard.press('ArrowDown')
      await enter(page, device, 'Give a new item')
    }
    await expect.poll(async () => (await items()).find((e) => e.name === 'Oil tin')).toMatchObject({ heldBy: varra.id, visibility: 'players' })
    await toast(page, '“Oil tin” given to Varra').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await items()).length).toBe(count)

    // A GM-only page's name in the new item's name: the same question Party loot asks, before players could read it.
    box = await openSearch(page, device)
    await box.fill('>give the party a map of the Glass Barrow')
    await enter(page, device, 'Give a new item')
    const ask = page.getByRole('dialog').filter({ hasText: 'GM-only name' })
    await expect(ask).toContainText('Glass Barrow')
    await ask.getByRole('button', { name: 'Keep it secret' }).click()
    await expect.poll(async () => (await items()).find((e) => e.name === 'Map of the Glass Barrow')).toMatchObject({ heldBy: 'party', visibility: 'gm' })
    await toast(page, 'kept secret').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await items()).length).toBe(count)
  } finally {
    await putBack(page, 'entities', [[tin.id, was]])
    const extra = (await items()).filter((e) => e.name === 'Oil tin' || e.name === 'Map of the Glass Barrow')
    if (extra.length) await putBack(page, 'entities', extra.map((e) => [e.id, null] as [string, null]))
  }
})

test('“>show …” puts up a page players read at once with Undo, and asks first for a GM-only one', async ({ page, world, device }) => {
  const whitepost = world.page('Whitepost')
  const barrow = world.page('The Glass Barrow')
  // A press that can't be made says which one, and what is in its way, instead of waiting out the whole minute
  // (on GitHub's machine this test has stopped so, and the tidy-up below then hid where: 1 January 2027).
  page.setDefaultTimeout(20_000)
  await open(page, `/w/${world.slug}`)
  const before = (await getRecord(page, 'worlds', world.id)) as Row
  const showing = () => getRecord(page, 'worlds', world.id).then((w) => (w?.showing as { entityId?: string } | null | undefined)?.entityId ?? null)
  try {
    let box = await openSearch(page, device)
    await box.fill('>show Whitepost')
    await expect(row(page, 'Show Whitepost to players')).toContainText('Reaches players')
    await enter(page, device, 'Show Whitepost to players')
    await expect.poll(showing).toBe(whitepost.id)
    // (nobody has a screen of it open, so it waits: src/screenSeen.ts)
    await toast(page, 'is ready to show').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(showing).toBe((before.showing as { entityId?: string } | null)?.entityId ?? null)

    box = await openSearch(page, device)
    await box.fill('>show Glass Barrow')
    await expect(row(page, 'Show The Glass Barrow to players')).toContainText('Reaches players: asks first')
    await enter(page, device, 'Show The Glass Barrow to players')
    const ask = page.getByRole('dialog').filter({ hasText: 'Reveal “The Glass Barrow” to players and show it?' })
    await expect(ask).toBeVisible()
    // The page's own words come into the question a moment after it opens (they wait for the list of pages). They are
    // drawn as a page is, links and all, and the question stands outside every screen: it once stood outside the part
    // that knows addresses too, and the whole app fell to “Something went wrong” as the words came. A quick Cancel missed it.
    await expect(ask.locator('.goes-words p').last()).toBeVisible()
    await page.waitForTimeout(300)
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
    await ask.getByRole('button', { name: 'Cancel' }).click()
    expect((await getRecord(page, 'entities', barrow.id))?.visibility).toBe('gm')
    expect(await showing()).toBe((before.showing as { entityId?: string } | null)?.entityId ?? null)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a player gets a plain roll and nothing more; a worldbuilding world has no game acts', async ({ page, world, device }) => {
  const w = `/w/${world.slug}`
  await setView(page, world, 'player')
  await open(page, w)
  let box = await openSearch(page, device)
  await box.fill('2d6')
  await expect(rows(page).first()).toContainText('Roll · 2d6')
  for (const t of ['today', 'purse', 'Cinderford to Fort Mercy', 'soldier name', '>', '>+1 day', '>show Whitepost']) {
    await box.fill(t)
    await page.waitForTimeout(150)
    await expect(rows(page), t).toHaveCount(0)
  }
  await page.keyboard.press('Escape')

  await setView(page, world, 'gm')
  const before = await patchRecord(page, 'worlds', world.id, { hideGame: true })
  try {
    await open(page, w)
    box = await openSearch(page, device)
    await box.fill('>')
    await expect(rows(page)).toHaveCount(5)
    await expect(page.getByRole('dialog', { name: 'Search' })).not.toContainText(/>purse|>give|>show/)
    for (const t of ['>give Varra the oil tin', '>show Whitepost', 'purse']) {
      await box.fill(t)
      await page.waitForTimeout(150)
      await expect(page.locator('.answer-act'), t).toHaveCount(0)
    }
    await box.fill('today')
    await expect(rows(page).first()).toContainText('Today in the world')
  } finally {
    await putBack(page, 'worlds', [[world.id, before as Row]])
  }
})
