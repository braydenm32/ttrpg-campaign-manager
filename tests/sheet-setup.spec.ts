import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, play5e, putBack, type Row } from './lib/records'
import { detailsUnderHeadings, GAME_NAMES, starterSheet } from '../src/sheetSetup'

/**
 * The sheet setup (World settings › Kinds of page, src/sheetSetup.ts), on a laptop:
 *  - a world starts from the starter set for its game; changes are saved with the GM screen, and
 *    players get only the player character details that show on their phone, never a GM-only one;
 *    "Back to the starter set" (with Undo) goes back;
 *  - a page's editor lists its sheet's details to fill in; tick boxes save as "3 / 6", show as boxes
 *    on the page, and come to the player's phone tiles;
 *  - the initiative line shows the details ticked for it; the conditions offered on a fighter are
 *    the world's list; Daggerheart damage is turned into hit points to mark by the page's thresholds.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type Field = { name: string; kind: string; boxes?: number; gm?: boolean; phone?: boolean; party?: boolean; turn?: boolean }
type WorldRow = Row & { gmScreen?: { sheets?: Record<string, Field[]>; conditions?: string[] }; pcSheet?: Field[]; system?: string }
type Detail = { key: string; value: string; gm?: boolean }
const worldOf = async (page: Page, id: string) => (await getRecord(page, 'worlds', id)) as WorldRow
const fieldsOf = async (page: Page, id: string) => ((await getRecord(page, 'entities', id)) as unknown as { fields: Detail[] }).fields

test('the sheet setup starts from the game, keeps GM-only details from players, and goes back to the starter set', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const back5e = await play5e(page, world)
  const before = await worldOf(page, world.id)
  try {
    await open(page, `/w/${world.slug}/settings?at=sheets`)
    const box = page.locator('#settings-sheets')
    await expect(box).toContainText('The starter set for')
    await expect(box.getByRole('textbox', { name: 'Name of the detail' }).first()).toHaveValue('Level')
    await expect(box.locator('.sheet-fields > .sheet-field')).toHaveCount(9)

    // A GM-only detail and a row of tick boxes for the phone.
    await box.getByRole('textbox', { name: 'New detail on the sheet' }).fill('True identity')
    await box.getByRole('combobox', { name: 'What the new detail is' }).selectOption({ label: 'A word or two' })
    await box.getByRole('button', { name: '+ Add to the sheet' }).click()
    await box.getByRole('button', { name: 'True identity: players know' }).click()
    await expect(box.getByRole('button', { name: 'True identity: GM only' })).toBeVisible()
    const secret = box.locator('.sheet-fields > .sheet-field', { has: page.getByRole('button', { name: 'True identity: GM only' }) })
    await expect(secret.getByRole('checkbox', { name: 'Player’s phone' })).toBeDisabled()

    await box.getByRole('textbox', { name: 'New detail on the sheet' }).fill('Hope')
    await box.getByRole('combobox', { name: 'What the new detail is' }).selectOption({ label: 'Tick boxes to count (2 of 6)' })
    await box.getByRole('button', { name: '+ Add to the sheet' }).click()
    const hope = box.locator('.sheet-fields > .sheet-field').last()
    await hope.getByRole('spinbutton', { name: 'How many boxes for Hope' }).fill('6')
    await hope.getByRole('checkbox', { name: 'Player’s phone' }).click()
    await expect(hope.getByRole('checkbox', { name: 'Player’s phone' })).toBeChecked()
    await expect(box).toContainText('Your own setup.')

    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.sheets?.pc?.map((x) => x.name)).toContain('True identity')
    const saved = await worldOf(page, world.id)
    expect(saved.gmScreen!.sheets!.pc.find((x) => x.name === 'True identity')).toMatchObject({ gm: true })
    expect(saved.gmScreen!.sheets!.pc.find((x) => x.name === 'Hope')).toMatchObject({ kind: 'ticks', boxes: 6, phone: true })
    // Players get the phone details only: Hope, never the GM-only one or the party columns' names.
    const theirs = saved.pcSheet!.map((x) => x.name)
    expect(theirs).toContain('Hope')
    expect(theirs).not.toContain('True identity')
    expect(theirs).not.toContain('Passive Perception')
    expect(JSON.stringify(saved.pcSheet)).not.toContain('True identity')

    // Back to the starter set, and Undo.
    await box.getByRole('button', { name: 'Back to the starter set' }).click()
    await expect(box).toContainText('The starter set for')
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.sheets?.pc).toBeUndefined()
    expect((await worldOf(page, world.id)).pcSheet).toBeUndefined()
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect(box).toContainText('Your own setup.')
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.sheets?.pc?.some((x) => x.name === 'Hope')).toBe(true)

    // Conditions: the ready-made list for the game, and the GM's own.
    const conds = page.locator('#settings-conditions')
    await expect(conds).toContainText('Prone')
    await conds.getByRole('textbox', { name: 'New condition' }).fill('Burning')
    await conds.getByRole('button', { name: '+ Add' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.conditions).toContain('Burning')
    // Kept with the GM screen: a typed condition can be a spoiler, so it never goes to players.
    expect(((await worldOf(page, world.id)) as Row).conditions).toBeUndefined()
    await conds.getByRole('button', { name: 'Back to the ready-made list' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.conditions).toBeUndefined()
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
    await back5e()
  }
})

test('a page’s editor lists its sheet; tick boxes save as “3 / 6”, show as boxes and come to the player’s phone', async ({ page, world }) => {
  const borrin = world.page('Borrin Halt')
  await open(page, `/w/${world.slug}`)
  const before = await worldOf(page, world.id)
  const pageBefore = (await getRecord(page, 'entities', borrin.id))!
  const sheet: Field[] = [
    { name: 'Hope', kind: 'ticks', boxes: 6, phone: true },
    { name: 'Level', kind: 'number', phone: true, party: true },
    { name: 'Sanity', kind: 'track' },
  ]
  try {
    await patchRecord(page, 'worlds', world.id, { gmScreen: { ...(before.gmScreen ?? { pages: [], rolls: [] }), sheets: { pc: sheet } }, pcSheet: sheet.filter((x) => x.phone) })
    await open(page, `/w/${world.slug}/p/${borrin.id}`)
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
    const slots = page.getByRole('group', { name: 'Sheet' })
    await expect(slots).toContainText('Hope')
    await expect(slots).toContainText('Sanity')
    // Level is already on the page: it sits on the sheet, not under Other details.
    await expect(slots.getByRole('textbox', { name: 'Level' })).toHaveValue('1')
    await slots.getByRole('button', { name: 'Hope 3' }).click()
    await slots.getByRole('textbox', { name: 'Sanity: now' }).fill('40')
    await slots.getByRole('textbox', { name: 'Sanity: most' }).fill('55')
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()
    await expect.poll(async () => (await fieldsOf(page, borrin.id)).find((d) => d.key === 'Hope')?.value).toBe('3 / 6')
    expect((await fieldsOf(page, borrin.id)).find((d) => d.key === 'Sanity')?.value).toBe('40 / 55')
    await expect(page.getByRole('img', { name: 'Hope: 3 of 6' }).first()).toBeVisible()

    // The player's phone: previewing as Borrin, Me shows Hope as boxes.
    const player = await page.context().newPage()
    try {
      await setView(player, world, 'player')
      await open(player, `/w/${world.slug}?tab=me`)
      await player.locator('.preview-as select').selectOption({ label: 'Borrin Halt' })
      await expect(player.locator('.room-me .number-tiles').getByRole('img', { name: 'Hope: 3 of 6' })).toBeVisible()
      await expect(player.locator('.room-me .number-tiles')).toContainText('Level')
    } finally {
      await player.close()
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
    await putBack(page, 'entities', [[borrin.id, pageBefore]])
  }
})

test('the initiative line shows the sheet’s details, fighters get the world’s conditions, and Daggerheart damage marks hit points', async ({ page, world }) => {
  const s1 = world.session(1)
  const borrin = world.page('Borrin Halt')
  const rook = world.page('Dannic Rook')
  await open(page, `/w/${world.slug}`)
  const back5e = await play5e(page, world)
  const before = await worldOf(page, world.id)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const borrinBefore = (await getRecord(page, 'entities', borrin.id))!
  const rookBefore = (await getRecord(page, 'entities', rook.id))!
  const campaignBefore = (await getRecord(page, 'campaigns', s1.campaignId))!
  try {
    await patchRecord(page, 'entities', borrin.id, { fields: [...(borrinBefore.fields as Detail[]), { key: 'Passive Perception', value: '14' }] })
    await patchRecord(page, 'entities', rook.id, { fields: [...(rookBefore.fields as Detail[]), { key: 'Thresholds', value: '6/12' }] })
    await patchRecord(page, 'worlds', world.id, { gmScreen: { ...(before.gmScreen ?? { pages: [], rolls: [] }), conditions: ['Vulnerable', 'Restrained', 'Hidden'] } })
    await patchRecord(page, 'sessions', s1.id, {
      lectern: {
        ...(session.lectern as object),
        combat: {
          round: 0,
          combatants: [
            { id: 'ss-pc', name: 'Borrin Halt', init: 15, side: 'pc', conditions: [], entityId: borrin.id },
            { id: 'ss-foe', name: 'Dannic Rook', init: 12, hp: 10, maxHp: 10, side: 'foe', conditions: [], entityId: rook.id },
          ],
        },
      },
    })
    const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
    await open(page, lectern)
    const row = page.locator('#lectern-initiative .combatant', { hasText: 'Borrin Halt' })
    await expect(row.locator('.sheet-chip')).toHaveText('PP 14')
    await row.locator('.fighter-name').click()
    const pick = row.getByRole('combobox', { name: 'Add a condition to Borrin Halt' })
    await expect(pick.locator('option', { hasText: 'Vulnerable' })).toHaveCount(1)
    await expect(pick.locator('option', { hasText: 'Poisoned' })).toHaveCount(0)

    // Daggerheart: 7 damage against thresholds 6/12 marks 2 hit points.
    await patchRecord(page, 'campaigns', campaignBefore.id, { system: 'Daggerheart' })
    await open(page, lectern)
    const foe = page.locator('#lectern-initiative .combatant', { hasText: 'Dannic Rook' })
    await foe.locator('.fighter-name').click()
    await foe.getByRole('textbox', { name: 'Damage or healing for Dannic Rook' }).fill('7')
    await expect(foe.locator('.marks-hint')).toHaveText('7 damage marks 2 HP')
    await foe.getByRole('button', { name: 'Damage Dannic Rook', exact: true }).click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1.id)) as unknown as { lectern: { combat: { combatants: { id: string; hp: number }[] } } }).lectern.combat.combatants.find((c) => c.id === 'ss-foe')?.hp).toBe(8)
  } finally {
    await putBack(page, 'sessions', [[s1.id, session]])
    await putBack(page, 'entities', [[borrin.id, borrinBefore], [rook.id, rookBefore]])
    await putBack(page, 'worlds', [[world.id, before]])
    await putBack(page, 'campaigns', [[campaignBefore.id, campaignBefore]])
    await back5e()
  }
})

test('what is typed in a starter sheet’s boxes stays, box by box: AC, HP and the rest of a D&D 5e person', async ({ page, world }) => {
  // The starter set's headings once made copies of its details, so no box found its own: AC 15 was
  // kept as “AC 1” and “AC 5”, and the boxes stayed empty.
  const borrin = world.page('Borrin Halt')
  await open(page, `/w/${world.slug}`)
  const back5e = await play5e(page, world)
  const before = await worldOf(page, world.id)
  const pageBefore = (await getRecord(page, 'entities', borrin.id))!
  try {
    // A D&D 5e world with no sheet of its own, so the starter set for its game is used.
    expect(before.gmScreen?.sheets?.pc).toBeUndefined()
    await patchRecord(page, 'entities', borrin.id, { fields: [{ key: 'Level', value: '1' }] })
    await open(page, `/w/${world.slug}/p/${borrin.id}?edit=1`)
    const slots = page.getByRole('group', { name: 'Sheet' })
    await expect(slots.getByRole('textbox', { name: 'Level' })).toHaveValue('1')
    await slots.getByRole('textbox', { name: 'Level' }).fill('')
    const typed: [string, string][] = [['HP: now', '7'], ['HP: most', '19'], ['AC', '15'], ['Passive Perception', '12']]
    for (const [name, value] of typed) await slots.getByRole('textbox', { name, exact: true }).pressSequentially(value)
    for (const [name, value] of typed) await expect(slots.getByRole('textbox', { name, exact: true })).toHaveValue(value)
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()
    await expect(page.getByRole('button', { name: 'Edit', exact: true }).first()).toBeVisible()
    expect((await fieldsOf(page, borrin.id)).map((d) => `${d.key} ${d.value}`).sort()).toEqual(['AC 15', 'HP 7 / 19', 'Passive Perception 12'])
    // The page shows them under the sheet's headings, and Edit has them again.
    await expect(page.locator('.infobox dl.facts')).toContainText('15')
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
    for (const [name, value] of typed) await expect(slots.getByRole('textbox', { name, exact: true })).toHaveValue(value)
  } finally {
    await putBack(page, 'entities', [[borrin.id, pageBefore]])
    await putBack(page, 'worlds', [[world.id, before]])
    await back5e()
  }
})

test('every game’s starter sheet shows a page’s details, under their headings', () => {
  for (const system of Object.values(GAME_NAMES))
    for (const kind of ['pc', 'npc']) {
      const sheet = starterSheet(system, kind)
      const details = sheet.map((x, i) => ({ key: x.name, value: String(i + 1) }))
      const shown = detailsUnderHeadings(details, sheet).flatMap((g) => g.details)
      expect(shown.map((d) => d.key).sort(), `${system}, ${kind}`).toEqual(details.map((d) => d.key).sort())
    }
})
