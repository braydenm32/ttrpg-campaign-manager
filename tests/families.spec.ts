import { expect, open, test } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import type { Entity, World } from '../src/db'
import { FAMILY, FAMILY_HEADINGS, FAMILY_SECRET, FAMILY_SHEET, bearsArms, familyKind, familyTemplate } from '../src/families'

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
