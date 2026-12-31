import { expect, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * Game-system packs in the fight list (laptop): each game's own way of doing initiative, with a
 * switch on the fight (Pathfinder 2e rolls Perception and foes win ties; Call of Cthulhu orders by
 * DEX with no roll; Daggerheart passes the spotlight), and "Add from the rules" (monsters from the
 * Pathfinder core rules that come with the app join the fight with HP and AC, as a GM-only page,
 * with their stat block a tap away). Puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type Combatant = { id: string; name: string; hp?: number | null; maxHp?: number | null; ac?: string; side: string; init: number | null; conditions: string[]; entityId?: string }
type Sess = Row & { campaignId: string; lectern: { combat: { round: number; activeId?: string; rule?: string; combatants: Combatant[] } } }
const sessionOf = async (page: Page, id: string) => (await getRecord(page, 'sessions', id)) as Sess

test('initiative the game’s own way, and monsters from the rules', async ({ page, world }) => {
  const s1 = world.session(1)
  const borrin = world.page('Borrin Halt')
  const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
  await open(page, `/w/${world.slug}`)
  const session = (await getRecord(page, 'sessions', s1.id)) as Sess
  const campaign = (await getRecord(page, 'campaigns', session.campaignId))!
  const borrinBefore = (await getRecord(page, 'entities', borrin.id))!
  const made: string[] = []
  const fight = (combat: Partial<Sess['lectern']['combat']>) => patchRecord(page, 'sessions', s1.id, { lectern: { ...session.lectern, combat: { round: 0, combatants: [], ...combat } } })
  const panel = page.locator('#lectern-initiative')
  try {
    await patchRecord(page, 'entities', borrin.id, { fields: [...(borrinBefore.fields as object[]), { key: 'Perception', value: '+5' }, { key: 'DEX', value: '60' }] })

    // Pathfinder 2e: Perception, and foes win ties.
    await patchRecord(page, 'campaigns', campaign.id, { system: 'Pathfinder 2e' })
    await fight({ combatants: [{ id: 'gp-pc', name: 'Borrin Halt', init: null, side: 'pc', conditions: [], entityId: borrin.id }] })
    await open(page, lectern)
    const how = panel.getByRole('combobox', { name: 'How initiative works in this fight' })
    await expect(how).toHaveValue('perception')
    await expect(how.locator('option:checked')).toHaveText('d20 + Perception (this game’s)')

    // Two goblin warriors from Monster Core.
    await panel.getByRole('button', { name: 'Add from the rules' }).click()
    await panel.getByRole('searchbox', { name: 'Search the rules for a monster' }).fill('goblin warrior')
    await panel.getByRole('spinbutton', { name: 'How many to add' }).fill('2')
    const hit = panel.locator('.rules-hits li', { hasText: 'Goblin Warrior' }).first()
    await expect(hit).toContainText('AC 16 · HP 6')
    await hit.getByRole('button', { name: 'Add Goblin Warrior to the fight' }).click()
    await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.combatants.filter((c) => c.name.startsWith('Goblin Warrior')).length).toBe(2)
    const goblins = (await sessionOf(page, s1.id)).lectern.combat.combatants.filter((c) => c.name.startsWith('Goblin Warrior'))
    expect(goblins.map((g) => g.name)).toEqual(['Goblin Warrior', 'Goblin Warrior 2'])
    for (const g of goblins) expect(g).toMatchObject({ hp: 6, maxHp: 6, ac: '16', side: 'foe', init: null })
    expect(goblins[0].entityId).toBe(goblins[1].entityId)
    made.push(goblins[0].entityId!)
    const goblinPage = (await getRecord(page, 'entities', goblins[0].entityId!))!
    expect(goblinPage).toMatchObject({ type: 'npc', visibility: 'gm', name: 'Goblin Warrior' })
    expect(goblinPage.body).toContain('ORC License')

    // A third one reuses the page.
    await expect(page.locator('.undo-toast')).toContainText('joined the fight')
    await panel.getByRole('spinbutton', { name: 'How many to add' }).fill('1')
    await expect(hit.getByRole('button', { name: 'Add Goblin Warrior to the fight' })).toHaveText('Add')
    await hit.getByRole('button', { name: 'Add Goblin Warrior to the fight' }).click()
    await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.combatants.filter((c) => c.entityId === made[0]).length).toBe(3)

    // Roll for NPCs: d20 + Perception +2; Borrin keeps his blank for his player.
    await panel.getByRole('button', { name: 'Roll for NPCs' }).click()
    await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.combatants.filter((c) => c.side === 'foe').every((c) => c.init !== null && c.init >= 3 && c.init <= 22)).toBe(true)
    expect((await sessionOf(page, s1.id)).lectern.combat.combatants.find((c) => c.id === 'gp-pc')!.init).toBeNull()

    // The stat block, a tap away.
    const row = panel.locator('.combatant', { hasText: 'Goblin Warrior 2' })
    await row.locator('.fighter-name').click()
    await row.locator('.stat-block summary').click()
    await expect(row.locator('.stat-block-body')).toContainText('Dogslicer')

    // A tie: the goblin goes before Borrin.
    const now = await sessionOf(page, s1.id)
    await fight({ rule: 'perception', combatants: now.lectern.combat.combatants.map((c) => ({ ...c, init: c.id === 'gp-pc' || c.name === 'Goblin Warrior' ? 15 : 5 })) })
    await open(page, lectern)
    await expect(panel.locator('.combatant .combatant-name').first()).toHaveText('Goblin Warrior')
    await expect(panel.locator('.combatant .combatant-name').nth(1)).toHaveText('Borrin Halt')

    // Switched to plain d20 for this fight: added order breaks the tie, Borrin first.
    await how.selectOption('d20')
    await expect(panel.locator('.combatant .combatant-name').first()).toHaveText('Borrin Halt')
    await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.rule).toBe('d20')

    // Call of Cthulhu: no roll, highest DEX first.
    await patchRecord(page, 'campaigns', campaign.id, { system: 'Call of Cthulhu 7e' })
    await fight({ combatants: [{ id: 'gp-pc', name: 'Borrin Halt', init: null, side: 'pc', conditions: [], entityId: borrin.id }] })
    await open(page, lectern)
    await expect(how).toHaveValue('dex-order')
    await expect(panel.getByRole('button', { name: 'Roll for NPCs' })).toHaveCount(0)
    // (Clicked again until the world's pages have loaded, as a person would see the button do nothing.)
    await expect(async () => {
      await panel.getByRole('button', { name: 'Order by DEX' }).click()
      expect((await sessionOf(page, s1.id)).lectern.combat.combatants[0].init).toBe(60)
    }).toPass()
    // Starting the fight keeps its way on it, for the players' phones and the battle map.
    await panel.getByRole('button', { name: 'Start the fight ▶' }).click()
    await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.rule).toBe('dex-order')

    // Daggerheart: the spotlight, no numbers.
    await patchRecord(page, 'campaigns', campaign.id, { system: 'Daggerheart' })
    await fight({
      combatants: [
        { id: 'gp-pc', name: 'Borrin Halt', init: null, side: 'pc', conditions: [], entityId: borrin.id },
        { id: 'gp-foe', name: 'ZZ Acid Burrower', init: null, side: 'foe', conditions: [] },
      ],
    })
    await open(page, lectern)
    await expect(how).toHaveValue('spotlight')
    await expect(panel.locator('.init-chip')).toHaveCount(0)
    await panel.locator('.combatant', { hasText: 'Borrin Halt' }).getByRole('button', { name: 'Their turn' }).click()
    await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.activeId).toBe('gp-pc')
    await panel.getByRole('button', { name: 'GM’s turn' }).click()
    await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.activeId).toBe('gp-foe')
  } finally {
    await putBack(page, 'sessions', [[s1.id, session]])
    await putBack(page, 'campaigns', [[campaign.id, campaign]])
    await putBack(page, 'entities', [[borrin.id, borrinBefore], ...made.map((id) => [id, null] as [string, null])])
  }
})
