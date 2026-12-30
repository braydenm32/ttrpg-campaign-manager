import { expect, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { armsBearers } from '../src/arms/bearer'
import type { Entity, World } from '../src/db'
import { FAMILY, FAMILY_HEADINGS, FAMILY_SECRET, FAMILY_SHEET, bearsArms, familyKind, familyTemplate } from '../src/families'
import { familyOtherSide, familyTie } from '../src/familyWords'
import { familyMembers } from '../src/familyMembers'
import { linksOf, linkWords } from '../src/relations'

/**
 * The Family kind of page (src/families.ts) and who the coat-of-arms maker is offered to, on a laptop.
 *
 * Without a browser: the kind's sheet and template are as the help tip says; a kind the GM made by
 * hand and called House or Clan counts; factions, people, places and families bear arms and nothing
 * else does.
 *
 * In the example world: the one button in World settings adds the kind with its sheet and template,
 * and its Undo takes it all away; a person's and a place's editor offer the maker, an event's
 * doesn't, and a Family page's does. Each test puts back what it changed.
 *
 * Whose arms a page shows (src/arms/bearer.ts): its own; a person with none, their family's or
 * faction's, by a link detail, a relationship of belonging or the page they are filed inside, and
 * never through anything kept from the reader. Then the same in the app, as the GM and as a player.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

test('the Family kind is as its help tip says, and only factions, people, places and families bear arms', () => {
  expect(FAMILY).toEqual({ one: 'Family', many: 'Families', icon: '🛡️' })
  expect(FAMILY_SHEET.map((x) => x.name)).toEqual(['Seat', 'Head of the family', 'Sworn to', 'Words', 'Founded', 'Standing'])
  const page = familyTemplate('w', 'k')
  expect(page).toMatchObject({ type: 'custom', customType: 'k', template: true, visibility: 'gm' })
  for (const h of FAMILY_HEADINGS) expect(page.body).toContain(`### ${h}`)
  // What they hide is in the private notes, never in the text players get.
  expect(page.gmNotes).toContain(`### ${FAMILY_SECRET}`)
  expect(page.body).not.toContain(FAMILY_SECRET)
  expect(page.fields?.map((f) => f.key)).toEqual(FAMILY_SHEET.map((x) => x.name))

  const world = { customTypes: [{ id: 'ships', one: 'Ship', many: 'Ships', icon: '⛵' }, { id: 'houses', one: 'house', many: 'Houses', icon: '🏰' }] }
  // A kind called House is a family for the maker, but only one called Family stops the button offering it.
  expect(familyKind(world)).toBeUndefined()
  expect(familyKind({ customTypes: [...world.customTypes, { id: 'fam', one: 'family', many: 'Kin', icon: '🛡️' }] })?.id).toBe('fam')
  expect(familyKind(null)).toBeUndefined()
  for (const type of ['faction', 'npc', 'pc', 'location'] as const) expect(bearsArms({ type }, world), type).toBe(true)
  for (const type of ['item', 'event', 'quest', 'lore', 'table'] as const) expect(bearsArms({ type }, world), type).toBe(false)
  expect(bearsArms({ type: 'custom', customType: 'houses' }, world)).toBe(true)
  expect(bearsArms({ type: 'custom', customType: 'ships' }, world)).toBe(false)
  expect(bearsArms({ type: 'custom', customType: 'houses' }, null)).toBe(false)
})

const allPages = (page: import('@playwright/test').Page) =>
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

test('the one button adds the Family kind, its Undo takes it away, and a family’s page is offered the maker', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/settings?tab=sheets&at=kinds`)
  const worldBefore = (await getRecord(page, 'worlds', world.id)) as Row
  const before = new Set((await allPages(page)).map((e) => e.id))
  const now = async () => (await getRecord(page, 'worlds', world.id)) as unknown as World
  try {
    const add = page.getByRole('button', { name: /Add Families as a kind of page/ })
    await add.click()
    const note = page.locator('.undo-toast')
    await expect(note).toContainText('Added Families')
    await expect.poll(async () => !!familyKind(await now())).toBe(true)
    const first = familyKind(await now())!
    expect((await now()).gmScreen?.sheets?.[`custom:${first.id}`]?.map((x) => x.name)).toEqual(FAMILY_SHEET.map((x) => x.name))
    await expect.poll(async () => (await allPages(page)).filter((e) => !before.has(e.id)).map((e) => [e.name, e.template, e.customType])).toEqual([['Family', true, first.id]])
    await expect(add).toHaveCount(0)
    // Its row counts its pages, never its template (PAGES-18: it said “1 page” with no families).
    await expect(page.locator('.custom-types li').last().getByRole('link', { name: /pages?$/ })).toHaveText('0 pages')

    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await allPages(page)).filter((e) => !before.has(e.id)).length).toBe(0)
    await expect.poll(async () => familyKind(await now())).toBeUndefined()
    expect((await now()).gmScreen?.sheets?.[`custom:${first.id}`]).toBeUndefined()

    // Added again, and a family written: its editor has the maker.
    await add.click()
    await expect.poll(async () => !!familyKind(await now())).toBe(true)
    const kind = familyKind(await now())!
    const template = (await allPages(page)).find((e) => !before.has(e.id) && e.template)!
    const family = { ...template, id: 'families-test-house', name: 'House Amberhand', template: false }
    await putBack(page, 'entities', [[family.id, family as unknown as Row]])
    await open(page, `/w/${world.slug}/p/${family.id}?edit=1`)
    await expect(page.getByRole('button', { name: 'Make a coat of arms' })).toBeVisible()
    expect(kind.one).toBe('Family')
  } finally {
    const made = (await allPages(page)).filter((e) => !before.has(e.id))
    await putBack(page, 'entities', made.map((e) => [e.id, null]))
    await putBack(page, 'worlds', [[world.id, worldBefore]])
  }
})

test('a person and a place are offered the maker; an event isn’t', async ({ page, world }) => {
  for (const [name, offered] of [['Gerda Hollin', true], ['Cinderford', true], ['The Crowning of Caedric', false]] as const) {
    const it = world.page(name)
    await open(page, `/w/${world.slug}/p/${it.id}?edit=1`)
    await expect(page.getByRole('button', { name: 'Save' }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Make a coat of arms' }), name).toHaveCount(offered ? 1 : 0)
  }
})

const GULES = { v: 1, shield: 'heater', field: { kind: 'plain', t: 'gules' }, main: { what: 'lion', n: 1, t: 'or' } }
const AZURE = { v: 1, shield: 'heater', field: { kind: 'plain', t: 'azure' }, main: { what: 'tower', n: 1, t: 'argent' } }

test('a person with no arms shows their family’s or faction’s, and nothing kept from the reader lends them', () => {
  const world = { customTypes: [{ id: 'fam', one: 'Family', many: 'Families', icon: '🛡️' }, { id: 'ships', one: 'Ship', many: 'Ships', icon: '⛵' }] }
  const page = (id: string, type: Entity['type'], more: Partial<Entity> = {}) => ({ id, worldId: 'w', type, name: id, fields: [], visibility: 'players', ...more }) as unknown as Entity
  const house = page('house', 'custom', { customType: 'fam', arms: GULES as Entity['arms'] })
  const guild = page('guild', 'faction', { arms: AZURE as Entity['arms'] })
  const bare = page('bare', 'faction')
  const ship = page('ship', 'custom', { customType: 'ships', arms: AZURE as Entity['arms'] })
  const link = (key: string, to: Entity, gm?: boolean) => ({ key, value: to.name, to: to.id, ...(gm ? { gm: true } : {}) })
  const rel = (to: Entity, kind: string, known = true) => ({ id: `${to.id}-${kind}`, to: to.id, kind, known })
  const shown = (who: Entity, others: Entity[] = [], forPlayers = false) => {
    const borne = armsBearers([house, guild, bare, ship, who, ...others], world, forPlayers)(who)
    return borne ? (borne.from?.id ?? 'own') : undefined
  }

  // Their own arms always win; with none, a link detail to a family or a faction with arms lends them.
  expect(shown(page('a', 'npc', { arms: AZURE as Entity['arms'], fields: [link('House', house)] }))).toBe('own')
  expect(shown(page('a', 'npc', { fields: [link('House', house)] }))).toBe('house')
  expect(shown(page('a', 'pc', { fields: [link('Guild', guild), link('House', house)] }))).toBe('guild')
  // A faction with no arms lends nothing, and neither does a page of another kind that has some.
  expect(shown(page('a', 'npc', { fields: [link('Serves', bare), link('Sails on', ship)] }))).toBeUndefined()
  // A detail that says they stand apart from it lends nothing.
  for (const key of ['Enemy', 'Rival house', 'Formerly of', 'Hunted by', 'Exiled from', 'Owes']) expect(shown(page('a', 'npc', { fields: [link(key, house)] })), key).toBeUndefined()
  // Only people take another page's arms: a place, a faction, an item and a template person don't.
  for (const type of ['location', 'faction', 'item', 'event'] as const) expect(shown(page('a', type, { fields: [link('House', house)] })), type).toBeUndefined()
  expect(shown(page('a', 'npc', { template: true, fields: [link('House', house)] }))).toBeUndefined()

  // A relationship of belonging, from either page; friends and foes lend nothing.
  for (const kind of ['member of', 'serves', 'sworn to', 'heir of', 'works for', 'leads', 'daughter of']) expect(shown(page('a', 'npc', { relations: [rel(house, kind)] })), kind).toBe('house')
  for (const kind of ['rival of', 'enemy of', 'ally of', 'friend of', 'former member of', 'owes', 'served']) expect(shown(page('a', 'npc', { relations: [rel(house, kind)] })), kind).toBeUndefined()
  const a = page('a', 'npc')
  expect(armsBearers([{ ...guild, relations: [rel(a, 'has member')] } as Entity, a], world, false)(a)?.from?.id).toBe('guild')
  expect(armsBearers([{ ...guild, relations: [rel(a, 'hunted by')] } as Entity, a], world, false)(a)).toBeUndefined()
  // The page they are filed inside, when it is a family or a faction (never further up).
  expect(shown(page('a', 'npc', { parentId: 'house' }))).toBe('house')
  const hall = page('hall', 'location', { parentId: 'house' })
  expect(shown(page('a', 'npc', { parentId: 'hall' }), [hall])).toBeUndefined()

  // For players: a detail kept from them, a relationship they don't know of, or a family they can't see lends nothing.
  expect(shown(page('a', 'npc', { fields: [link('House', house, true)] }))).toBe('house')
  expect(shown(page('a', 'npc', { fields: [link('House', house, true)] }), [], true)).toBeUndefined()
  expect(shown(page('a', 'npc', { relations: [rel(house, 'member of', false)] }), [], true)).toBeUndefined()
  expect(shown(page('a', 'npc', { relations: [rel(house, 'member of', false)] }))).toBe('house')
  expect(armsBearers([{ ...guild, relations: [rel(a, 'has member', false)] } as Entity, a], world, true)(a)).toBeUndefined()
  const b = page('b', 'npc', { fields: [link('House', house)], parentId: 'house', relations: [rel(house, 'member of')] })
  expect(armsBearers([guild, b], world, true)(b)).toBeUndefined()
  // A secret tie is passed over for the next one players do know of.
  expect(shown(page('a', 'npc', { fields: [link('True house', house, true), link('Guild', guild)] }), [], true)).toBe('guild')
})

test('in the app a person shows their faction’s arms: on the page, in the list and in the editor, and players only by a tie they can see', async ({ page, world }) => {
  const faction = world.playerPages.find((e) => e.type === 'faction')!
  const person = world.playerPages.find((e) => e.type === 'npc' && !(e as unknown as Entity).arms)!
  const serves = (gm: boolean) => [...((person as unknown as Entity).fields ?? []), { key: 'Serves', value: faction.name, to: faction.id, ...(gm ? { gm: true } : {}) }]
  await open(page, `/w/${world.slug}/p/${person.id}`)
  const factionBefore = await patchRecord(page, 'entities', faction.id, { arms: GULES })
  const personBefore = await patchRecord(page, 'entities', person.id, { fields: serves(false) })
  const badge = page.getByRole('button', { name: `${person.name} shows the arms of ${faction.name}: show them large` })
  try {
    await open(page, `/w/${world.slug}/p/${person.id}`)
    await badge.click()
    const large = page.getByRole('dialog', { name: `The arms of ${faction.name}` })
    await expect(large).toContainText(`${person.name} has no arms of their own`)
    await expect(large.getByRole('link', { name: faction.name })).toBeVisible()
    await page.keyboard.press('Escape')

    // The editor says whose they are, and still offers the maker.
    await open(page, `/w/${world.slug}/p/${person.id}?edit=1`)
    await expect(page.locator('.arms-edit')).toContainText(`Shows the arms of ${faction.name} until it has its own.`)
    await expect(page.getByRole('button', { name: 'Make a coat of arms' })).toBeVisible()

    // The list of people: a small shield on their card, with whose it is.
    await open(page, `/w/${world.slug}/npcs`)
    await expect(page.locator('a.card', { hasText: person.name }).first().locator(`img.arms-badge[title="The arms of ${faction.name}"]`)).toBeVisible()

    // A player gets it too, while the tie is one they can see…
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/${person.id}`)
    await expect(badge).toBeVisible()
    // …and not once the detail is kept from them, though the GM still does.
    await patchRecord(page, 'entities', person.id, { fields: serves(true) })
    await open(page, `/w/${world.slug}/p/${person.id}`)
    await expect(page.getByRole('heading', { level: 1, name: new RegExp(person.name) })).toBeVisible()
    await expect(page.locator('.arms-badge-button')).toHaveCount(0)
    await setView(page, world, 'gm')
    await open(page, `/w/${world.slug}/p/${person.id}`)
    await expect(badge).toBeVisible()
  } finally {
    await putBack(page, 'entities', [[faction.id, factionBefore], [person.id, personBefore]])
  }
})

test('the family tree reads everyday family words, and a tie reads right from both pages and shows once (15c, 15d)', () => {
  // Any case, “is”, “eldest”, “half-”: the tree's four ties.
  for (const [kind, tie] of [['Mother of', 'parent'], ['father of', 'parent'], ['is the eldest son of', 'child'], ['Daughter of', 'child'], ['wife of', 'partner'], ['Married to', 'partner'], ['husband of', 'partner'], ['sister of', 'sibling'], ['half-brother of', 'sibling'], ['Twin of', 'sibling']] as const)
    expect(familyTie(kind), kind).toBe(tie)
  for (const kind of ['enemy of', 'cousin of', 'mentor of', 'of']) expect(familyTie(kind), kind).toBeUndefined()
  expect(familyOtherSide('Aunt of')).toBe('niece or nephew of')
  expect(familyOtherSide('answers to')).toBeUndefined()

  const page = (id: string, more: Partial<Entity> = {}) => ({ id, worldId: 'w', type: 'npc', name: id, fields: [], visibility: 'players', ...more }) as unknown as Entity
  const rel = (to: string, kind: string, known = true) => ({ id: `${to}-${kind}`, to, kind, known })
  // Words nobody can turn round read the plain way round, the other page first.
  const posy = page('Posy')
  const kettle = page('Kettle', { relations: [rel('Posy', 'answers to')] })
  const [back] = linksOf(posy, [posy, kettle])
  expect(back.back).toBe(true)
  expect(linkWords(back, posy)).toBe('Kettle answers to Posy')
  expect(JSON.stringify(linksOf(posy, [posy, kettle]))).not.toContain('other side')
  // Written on both pages: once, the line written here.
  const ada = page('Ada', { relations: [rel('Fen', 'parent of')] })
  const fen = page('Fen', { relations: [rel('Ada', 'child of')] })
  expect(linksOf(ada, [ada, fen]).map((l) => linkWords(l, ada))).toEqual(['parent of Fen'])
  expect(linksOf(fen, [ada, fen]).map((l) => linkWords(l, fen))).toEqual(['child of Ada'])
  const nan = page('Nan', { relations: [rel('Posy', 'cousin of')] })
  const posy2 = page('Posy', { relations: [rel('Nan', 'Cousin of')] })
  expect(linksOf(posy2, [posy2, nan])).toHaveLength(1)
  // Everyday words are turned round too.
  const mum = page('Mum', { relations: [rel('Kid', 'mother of')] })
  const kid = page('Kid')
  expect(linksOf(kid, [mum, kid]).map((l) => linkWords(l, kid))).toEqual(['child of Mum'])
})

test('a Family page’s members are worked out from details, relationships and kin, never from what the reader can’t see (15d)', () => {
  const page = (id: string, more: Partial<Entity> = {}) => ({ id, worldId: 'w', type: 'npc', name: id, fields: [], visibility: 'players', ...more }) as unknown as Entity
  const rel = (to: string, kind: string, known = true) => ({ id: `${to}-${kind}`, to, kind, known })
  const house = page('House Varn', { type: 'custom', customType: 'fam' })
  const queen = page('Isolde', { fields: [{ key: 'House', value: 'House Varn', to: 'House Varn' }] })
  const tobin = page('Tobin', { relations: [rel('Isolde', 'brother of')] })
  const maren = page('Maren', { relations: [rel('Isolde', 'Daughter of')] })
  const spy = page('Spy', { relations: [rel('House Varn', 'spies on')] })
  const steward = page('Steward', { relations: [rel('House Varn', 'serves', false)] })
  const filed = page('Page', { parentId: 'House Varn' })
  const all = [house, queen, tobin, maren, spy, steward, filed]
  expect(familyMembers(house, all, false).map((m) => m.page.name)).toEqual(['Isolde', 'Maren', 'Page', 'Steward', 'Tobin'])
  // For players a relationship they don't know of counts for nothing.
  expect(familyMembers(house, all, true).map((m) => m.page.name)).toEqual(['Isolde', 'Maren', 'Page', 'Tobin'])
  expect(familyMembers(house, all, false).find((m) => m.page.name === 'Maren')?.how).toBe('child of Isolde')
})

test('the family tree’s names are never drawn too small to read: a wide family slides inside its box, with whoever is in the middle in view', async ({ page, world }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  const now = Date.now()
  const blank = { worldId: world.id, type: 'npc', summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: now, updatedAt: now }
  const children = Array.from({ length: 9 }, (_, i) => ({ ...blank, id: `tree-child-${i}`, name: `Ashwynthorpe Child ${i}`, relations: [] }))
  const mother = { ...blank, id: 'tree-mother', name: 'Ottiline Ashwynthorpe the Elder', relations: children.map((c, i) => ({ id: `tree-r${i}`, to: c.id, kind: 'mother of' })) }
  const all = [mother, ...children]
  await open(page, `/w/${world.slug}`)
  await putBack(page, 'entities', all.map((e) => [e.id, e as unknown as Row]))
  try {
    await open(page, `/w/${world.slug}/web?view=family&focus=tree-child-8`)
    const tree = page.locator('.web-graph.family')
    const names = tree.locator('.web-node text')
    await expect(names).toHaveCount(10)
    const drawn = await tree.evaluate((svg) => {
      const text = svg.querySelector('.web-node text')!
      return parseFloat(getComputedStyle(text).fontSize) * (svg as SVGSVGElement).getScreenCTM()!.a
    })
    expect(drawn, 'the size a name is drawn at').toBeGreaterThanOrEqual(11.99)
    // Too wide for the box: the box slides, the page doesn't, and the one in the middle is in view.
    const wrap = page.locator('.family-wrap')
    expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(100)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    const box = (await wrap.boundingBox())!
    const focus = (await tree.locator('.web-node.focus').boundingBox())!
    expect(focus.x).toBeGreaterThanOrEqual(box.x)
    expect(focus.x + focus.width).toBeLessThanOrEqual(box.x + box.width)
    // A press on a name puts them in the middle.
    await tree.locator('.web-node', { hasText: 'Child 7' }).click()
    await expect(page).toHaveURL(/focus=tree-child-7/)
  } finally {
    await putBack(page, 'entities', all.map((e) => [e.id, null]))
  }
})
