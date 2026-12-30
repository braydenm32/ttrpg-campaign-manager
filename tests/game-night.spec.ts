import { expect, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { conditionWords, countsDown, tickConditions } from '../src/conditions'

/**
 * The game night and how it ends (the owner's questions 19 and 20, December 2026), on a laptop and a phone:
 * conditions whose number is a level stay while turns left count down. Each test puts back what it changed.
 */

/** The sums, on the laptop only (the same on a phone). */
function sums(name: string, body: () => void) {
  test(name, ({ device }) => {
    test.skip(device !== 'laptop', 'sums: the same on a phone')
    body()
  })
}

type Fighter = { id: string; name: string; init: number; hp?: number; maxHp?: number; side: string; conditions: string[] }
type Sess = Row & { happened?: string; notes?: string; playedAt?: number; lectern?: { combat: { round: number; activeId?: string; combatants: Fighter[] } } }
const sess = async (page: Page, id: string) => (await getRecord(page, 'sessions', id)) as Sess
const toast = (page: Page) => page.locator('.undo-toast')

sums('a condition’s number: a level stays, turns left go down, each game by its own rules, and the GM’s word wins (CODE-6)', () => {
  const dnd = { system: 'D&D 5e (2024)' }
  const pf2 = { system: 'Pathfinder 2e' }
  for (const k of ['Exhausted 2', 'Exhaustion 1', 'Wounded 1', 'Dying 3', 'Drained 1', 'Sickened 2']) for (const r of [{}, dnd, pf2]) expect(countsDown(k, r), k).toBe(false)
  for (const k of ['Burning 2', 'Frightened 2', 'Marked 1']) for (const r of [{}, dnd, pf2]) expect(countsDown(k, r), k).toBe(true)
  // In D&D that is two turns; in Pathfinder it is how many actions are lost.
  expect(countsDown('Stunned 2', dnd)).toBe(true)
  expect(countsDown('Stunned 2', pf2)).toBe(false)
  expect(countsDown('Slowed 1', pf2)).toBe(false)
  // Notes with a number that is neither.
  for (const k of ['ends round 5', 'save DC 5', 'Prone', 'Exhaustion level 2', 'Burning 40']) expect(countsDown(k), k).toBe(false)
  expect(countsDown('Burning 2', { counts: { burning: false } })).toBe(false)
  expect(countsDown('Exhausted 2', { ...dnd, counts: { exhausted: true } })).toBe(true)
  // Anything odd in a file is no choice at all.
  expect(countsDown('Burning 2', { counts: { burning: 'no' } as never })).toBe(true)
  expect(conditionWords('Burning 2')).toBe('Burning · 2 rounds')
  expect(conditionWords('Exhausted 2')).toBe('Exhausted 2')
  const c = { conditions: ['Exhausted 2', 'Burning 1', 'Prone', 'Frightened 3'] }
  expect(tickConditions(c, pf2)).toEqual(['Burning'])
  expect(c.conditions).toEqual(['Exhausted 2', 'Prone', 'Frightened 2'])
})

test('at the table: Next leaves Exhausted 2 alone and counts Burning down; the number and what it means are changed on the condition, with Undo', async ({ page, world, pageErrors }) => {
  const s1 = world.session(1)
  const f = (id: string, name: string, init: number, conditions: string[]): Fighter => ({ id, name, init, hp: 9, maxHp: 9, side: 'foe', conditions })
  await open(page, `/w/${world.slug}`)
  const was = await sess(page, s1.id)
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  const fight = { round: 1, activeId: 'nA', combatants: [f('nA', 'ZZAlpha', 20, ['Exhausted 2', 'Burning 2']), f('nB', 'ZZBravo', 15, ['Burning 3'])] }
  await patchRecord(page, 'sessions', s1.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...(was.lectern as object), combat: fight } })
  const conditions = async (n: number) => (await sess(page, s1.id)).lectern!.combat.combatants[n].conditions
  const counts = async () => ((await getRecord(page, 'worlds', world.id))!.gmScreen as { conditionCounts?: Record<string, boolean> } | undefined)?.conditionCounts
  try {
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
    const panel = page.locator('#lectern-initiative')
    const alpha = panel.locator('.combatant', { hasText: 'ZZAlpha' })
    await expect(alpha).toContainText('Exhausted 2')
    await expect(alpha).toContainText('Burning · 2 rounds')
    await panel.getByRole('button', { name: 'Next turn ▶' }).click()
    await expect.poll(() => conditions(0)).toEqual(['Exhausted 2', 'Burning 1'])

    // Its number, two quick presses: both count.
    await alpha.locator('.fighter-name').click()
    await alpha.getByRole('button', { name: 'Exhausted 2', exact: true }).click()
    const box = alpha.getByRole('group', { name: 'Exhausted on ZZAlpha' })
    await expect(box.getByRole('combobox')).toHaveValue('stays')
    const up = box.getByRole('button', { name: /^Exhausted up to/ })
    await up.dblclick()
    await expect.poll(() => conditions(0)).toEqual(['Exhausted 4', 'Burning 1'])

    // Burning, at this table, is a level: for everyone in the world, from now on, and Undo gives the game's own way back.
    const bravo = panel.locator('.combatant', { hasText: 'ZZBravo' })
    await bravo.locator('.fighter-name').click()
    await bravo.getByRole('button', { name: 'Burning · 3 rounds' }).click()
    await bravo.getByRole('combobox', { name: 'What the number on Burning means' }).selectOption('stays')
    await expect.poll(counts).toEqual({ burning: false })
    await expect(alpha).toContainText('Burning 1')
    await panel.getByRole('button', { name: 'Next turn ▶' }).click()
    await expect.poll(async () => (await sess(page, s1.id)).lectern!.combat.activeId).toBe('nA')
    expect(await conditions(1)).toEqual(['Burning 3'])
    await toast(page).filter({ hasText: 'Burning now stays' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(counts).toBeUndefined()
    await expect(bravo).toContainText('Burning · 3 rounds')
    expect(pageErrors).toEqual([])
  } finally {
    await putBack(page, 'sessions', [[s1.id, was]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})
