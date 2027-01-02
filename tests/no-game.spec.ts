import { expect, open, test } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import type { Entity } from '../src/db'
import { familyMembers } from '../src/familyMembers'
import { familyOtherSide, familyTie } from '../src/familyWords'
import { generateNpc, generateShop, generateTavern, npcGreeting, npcMarkdown } from '../src/generators'
import { pinGlyph } from '../src/pinGlyph'
import { peoplesOf, PLAIN_LINES, TALE_CREATURES } from '../src/generatorWords'
import { generateDungeon, generateVillage } from '../src/siteGenerators'
import { STARTER_TABLES, starterTablesFor } from '../src/starterTables'
import { readFileSync } from 'node:fs'

/**
 * What the app says in a world with no game, and a game the list doesn't have (question 26), on a laptop: Other opens
 * “What do you play?” and the name written there is the game's name (WORLDBUILDING-22, FRAME-22); what is rolled in a
 * world with no game never speaks of adventurers, a party or a hard check, and its people are of the world's own
 * peoples (WORLDBUILDING-13); a village's pins show what each building is, a dungeon's room says its kind once and a
 * rolled place has a note with Undo (WORLDBUILDING-16); an “ancestor of” tie is family (HISTORY-31).
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

/** Words only a game has. (“party” as in a birthday isn't in any list.) */
const GAME_WORDS = /\b(adventur\w*|the party|heroe?s?|players?|NPCs?|hit points|AC \d|HP \d|hard check|DC \d+|GM)\b/i

test('nothing rolled in a world with no game speaks of a game, and a world with one reads as it did (WORLDBUILDING-13)', () => {
  // Every line with a second wording is still in a list, word for word, or the second one would never be said.
  const lists = ['generators', 'siteGenerators', 'treasure', 'starterTables'].map((f) => readFileSync(new URL(`../src/${f}.ts`, import.meta.url), 'utf8')).join('\n')
  for (const line of PLAIN_LINES) expect(lists.includes(line) || lists.includes(line.replaceAll('’', '\\’')), line).toBe(true)
  const no = { building: true }
  for (let i = 0; i < 150; i++) {
    const said = [npcMarkdown(generateNpc(undefined, no)), npcGreeting(generateNpc(undefined, no), no), generateTavern(undefined, undefined, no).body, generateShop('general store', [], no).body]
    for (const s of said) {
      expect(s.replace(/:::gm/g, '')).not.toMatch(GAME_WORDS)
      expect(s).not.toMatch(/the The/)
    }
  }
  for (let seed = 1; seed <= 40; seed++)
    for (const site of [generateDungeon('medium', TALE_CREATURES, seed, 'The Test Vaults', no), generateVillage('medium', seed, 'Testwick', undefined, no)])
      for (const p of site.pages) expect(`${p.name} ${p.summary}\n${p.body.replace(/:::gm/g, '')}`, `${site.pages[0].name}, seed ${seed}`).not.toMatch(GAME_WORDS)
  for (const t of starterTablesFor(true)) expect([t.name, t.summary, ...t.entries].join('\n')).not.toMatch(GAME_WORDS)
  expect(starterTablesFor(false)).toBe(STARTER_TABLES)
  expect(STARTER_TABLES.some((t) => GAME_WORDS.test(t.entries.join('\n')))).toBe(true)
})

test('a world’s own peoples are its person sheet’s choices and what its people’s pages say, never what a generator made (WORLDBUILDING-13)', () => {
  const person = (value: string, more: Partial<Entity> = {}) => ({ type: 'npc', tags: [], fields: [{ key: 'People', value }], ...more }) as unknown as Entity
  const own = peoplesOf(null, [person('[[Reedfolk]]'), person('reedfolk'), person('Hill people'), person('tiefling', { tags: ['generated'] }), person('dragonborn', { gmTags: ['generated'] }), person('Blank', { template: true })])
  expect(own).toEqual({ detail: 'People', names: ['Reedfolk', 'Hill people'] })
  expect(peoplesOf(null, [person('')])).toBeUndefined()
  for (let i = 0; i < 40; i++) expect(['Reedfolk', 'Hill people']).toContain(generateNpc(undefined, { building: true, peoples: own }).ancestry)
})

test('a village’s buildings carry what they are, and a dungeon’s room says its kind once (WORLDBUILDING-16)', () => {
  const village = generateVillage('small', 3, 'Testwick')
  expect(village.pages.filter((p) => p.at).map((p) => p.tags?.[0]).sort()).toEqual(['house', 'shop', 'tavern', 'temple'])
  // Each building's pin has its own picture, for players too: that it was generated is on the GM's tags alone.
  const glyph = (tag: string, type = 'location') => pinGlyph({ type, tags: [tag] } as unknown as Entity)
  expect(new Set(['house', 'shop', 'tavern', 'temple', 'other'].map((t) => glyph(t))).size).toBe(5)
  expect(glyph('tavern', 'npc')).toBe(glyph('other', 'npc'))
  const vault = generateDungeon('small', TALE_CREATURES, 3, 'The Test Vaults')
  const rooms = vault.pages.filter((p) => p.at)
  expect(rooms.length).toBeGreaterThan(3)
  for (const r of rooms) expect(r.summary).toMatch(/^\d+ by \d+ ft(, hidden)?$/)
  // The number is the pin's alone: none is painted on the picture as well.
  expect(vault.drawing.shapes.filter((s) => s.kind === 'label' && /^\d+$/.test((s as { text?: string }).text ?? ''))).toEqual([])
})

test('an ancestor counts as family, on the page and in the tree, but is nobody’s parent (HISTORY-31)', () => {
  expect(familyTie('ancestor of')).toBe('ancestor')
  expect(familyTie('Descended from')).toBe('descendant')
  expect(familyOtherSide('ancestor of')).toBe('descendant of')
  const page = (id: string, more: Partial<Entity> = {}) => ({ id, worldId: 'w', type: 'npc', name: id, fields: [], visibility: 'players', ...more }) as unknown as Entity
  const house = page('House Varn', { type: 'custom', customType: 'fam' })
  const old = page('Old Varn', { fields: [{ key: 'House', value: 'House Varn', to: 'House Varn' }], relations: [{ id: 'r', to: 'Young Varn', kind: 'ancestor of', known: false }] })
  const young = page('Young Varn')
  expect(familyMembers(house, [house, old, young], false).find((m) => m.page.name === 'Young Varn')?.how).toBe('descendant of Old Varn')
  // A tie players don't know of counts for nothing on their side.
  expect(familyMembers(house, [house, old, young], true).map((m) => m.page.name)).toEqual(['Old Varn'])
})

test('Other opens “What do you play?”, and the name written there is the game’s name wherever it shows (WORLDBUILDING-22, FRAME-22)', async ({ page, world }) => {
  test.setTimeout(120_000)
  const campaign = world.dump.campaigns[0]
  const before = { world: await getRecordOf(page, world.slug, 'worlds', world.id), campaign: undefined as Awaited<ReturnType<typeof getRecord>> | undefined }
  before.campaign = await getRecord(page, 'campaigns', campaign.id)
  try {
    // The world's own game, kept when the box is left.
    await open(page, `/w/${world.slug}/settings?tab=world`)
    const list = page.locator('#settings-game-system select')
    const box = page.getByRole('textbox', { name: 'What do you play?' })
    await expect(box).toHaveCount(0)
    await list.selectOption('Other')
    await expect(box).toBeFocused()
    await box.fill('Lanterns & Long Roads: the Slightly Longer Second Edition')
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/other-game.png` })
    await box.press('Tab')
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))?.system).toBe('Lanterns & Long Roads: the Slightly Longer Second Edition')
    await open(page, `/w/${world.slug}/settings?tab=world`)
    await expect(list.locator('option:checked')).toHaveText('Lanterns & Long Roads: the Slightly Longer Second Edition')

    // A campaign's, on its page; the list and the page say it.
    await open(page, `/w/${world.slug}/c/${campaign.id}`)
    await page.locator('.campaign-settings > summary').click()
    const own = page.getByRole('combobox', { name: 'Game system' })
    await own.selectOption('Other')
    await box.fill('Mouse Guard')
    await box.press('Tab')
    await expect.poll(async () => (await getRecord(page, 'campaigns', campaign.id))?.system).toBe('Mouse Guard')
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/other-campaign.png` })
    // A game on the list written by hand is the one on the list, so its rules and sheet are found.
    await box.fill(' daggerheart ')
    await box.press('Tab')
    await expect.poll(async () => (await getRecord(page, 'campaigns', campaign.id))?.system).toBe('Daggerheart')
    await own.selectOption('Other')
    await box.fill('Mouse Guard')
    await box.press('Tab')
    await expect.poll(async () => (await getRecord(page, 'campaigns', campaign.id))?.system).toBe('Mouse Guard')
    // Look it up follows the game: it has no rules of it, says so by name and offers the others.
    await open(page, `/w/${world.slug}/lookup`)
    await expect(page.locator('.lookup-no-rules')).toContainText('We have no rules for Mouse Guard')
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/other-lookup.png` })

    // A new campaign's box asks it the same way.
    await patchRecord(page, 'worlds', world.id, { hideGame: true })
    await open(page, `/w/${world.slug}?campaign=start`)
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('combobox', { name: 'Which game?' }).selectOption('Other')
    await expect(dialog.getByRole('textbox', { name: 'What do you play?' })).toBeFocused()
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/other-new-campaign.png` })
  } finally {
    await putBack(page, 'worlds', [[world.id, before.world]])
    await putBack(page, 'campaigns', [[campaign.id, before.campaign]])
  }
})

test('in a world with no game a rolled person is of the world’s own peoples, and a saved place has a note with Undo (WORLDBUILDING-13, 16)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const before = await patchRecord(page, 'worlds', world.id, { hideGame: true })
  try {
    await open(page, `/w/${world.slug}/generators?at=roll`)
    const peoples = page.getByRole('group', { name: 'Peoples' }).first()
    await expect(peoples.getByRole('button', { name: 'This world’s own' })).toHaveAttribute('aria-pressed', 'true')
    // (the world's own tables, above, say what its GM wrote)
    await expect(page.locator('main .generated').first()).not.toContainText(/adventurers|the party|players/i)
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/no-game-generators.png`, fullPage: true })
    await peoples.getByRole('button', { name: 'The usual' }).click()
    await expect(peoples.getByRole('button', { name: 'The usual' })).toHaveAttribute('aria-pressed', 'true')
    const pages = () => page.evaluate((id) => new Promise<number>((done) => {
      const req = indexedDB.open('ttrpg-campaign-manager')
      req.onsuccess = () => {
        const all = req.result.transaction('entities', 'readonly').objectStore('entities').getAll()
        all.onsuccess = () => (req.result.close(), done((all.result as { worldId: string }[]).filter((e) => e.worldId === id).length))
      }
    }), world.id)
    const had = await pages()
    await page.getByRole('button', { name: 'Save to world' }).first().click()
    const note = page.locator('.undo-toast')
    await expect(note).toContainText(/^Made .*Private\./)
    expect(await pages()).toBeGreaterThan(had)
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(pages).toBe(had)
    await expect(page).toHaveURL(/generators/)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

/** (a page of the app has to be open before its records can be read) */
async function getRecordOf(page: Parameters<typeof getRecord>[0], slug: string, table: string, id: string) {
  await open(page, `/w/${slug}`)
  return getRecord(page, table, id)
}
