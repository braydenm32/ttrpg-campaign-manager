import { expect, open, setView, test } from './fixtures'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { Entity, SheetField } from '../src/db'
import { dotsFor, ownDice, poolResult, readPool, withDots } from '../src/actionRoll'
import { quickDice, roll, rollName, statRoll } from '../src/dice'
import { callAdds, callBonus, callExpr, parseCall } from '../src/rollCall'
import { crewBoxes, starterSheet, withHeadings } from '../src/sheetSetup'
import { awardExample, foesExample, hasInspiration, rollExample } from '../src/gameWords'

/**
 * Blades in the Dark (src/actionRoll.ts, src/actionRollPicker.tsx, src/sheetSetup.ts):
 *  - without a browser: its dice are read, the best one counts, 0d is two dice and the worse one, two 6s
 *    are a critical; a call for a roll takes a position and an effect, and each character's own dots; its
 *    sheets and its words;
 *  - on the Lectern: the position and the effect are picked over the dice buttons, and a call rolls everyone's dots;
 *  - on a player's phone: a call comes with their dots filled in, to add a die to;
 *  - the crew's sheet on a faction page, and a locked detail on it that no player learns of.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const blades = 'Blades in the Dark'
const sheet = (name: string, details: Record<string, string>) => ({ id: name.toLowerCase(), name, fields: Object.entries(details).map(([key, value]) => ({ key, value })) }) as unknown as Entity

test('its dice: the best one counts, none is two and the worse one, and the words say the effect or the stress', () => {
  expect(readPool('Risky 2 great')).toEqual({ kind: 'action', position: 'risky', dice: 2, effect: 'great' })
  expect(readPool('resist3')).toEqual({ kind: 'resist', dice: 3 })
  expect(readPool('action')).toEqual({ kind: 'action' })
  for (const other of ['2d6', 'risk 2', 'resist 2 great', 'fortune teller', 'risky 200']) expect(readPool(other), other).toBeUndefined()

  const risky = readPool('risky 3')!
  expect(poolResult(risky, [6, 6, 1])).toEqual({ total: 6, crit: true, outcome: 'Critical success, great effect, up from standard' })
  expect(poolResult(risky, [6, 2, 1]).outcome).toBe('Full success, standard effect')
  expect(poolResult(risky, [5, 2, 1])).toEqual({ total: 5, crit: false, outcome: 'Partial success, standard effect' })
  expect(poolResult(risky, [3, 2, 1]).outcome).toBe('Bad outcome')
  expect(poolResult(readPool('desperate 2 great')!, [6, 6]).outcome).toBe('Critical success, more than great effect')
  // No dice: the worse of two, and never a critical.
  expect(poolResult(readPool('risky 0')!, [6, 6])).toMatchObject({ total: 6, crit: false, outcome: 'Full success, standard effect' })
  expect(poolResult(readPool('risky 0')!, [6, 2])).toMatchObject({ total: 2, outcome: 'Bad outcome' })
  // Resisting always works, for 6 stress less the best die.
  expect(poolResult(readPool('resist 2')!, [4, 1]).outcome).toBe('Take 2 stress')
  expect(poolResult(readPool('resist 2')!, [6, 1]).outcome).toBe('No stress')
  expect(poolResult(readPool('resist 2')!, [6, 6])).toMatchObject({ crit: true, outcome: 'Critical success: no stress, and clear 1' })
  expect(poolResult(readPool('fortune 1')!, [4]).outcome).toBe('Mixed result')

  for (let i = 0; i < 60; i++) {
    const r = roll('risky 3 limited')
    const all = r.detail.match(/\[(.*)\]/)![1].split(', ').map((x) => Number(x.replace(/~/g, '')))
    expect(all).toHaveLength(3)
    expect(r.total).toBe(Math.max(...all))
    expect(r.crit).toBe(all.filter((x) => x === 6).length > 1 ? 'high' : undefined)
    // The live table cuts an outcome at 60 letters.
    expect(r.outcome!.length).toBeLessThanOrEqual(60)
    const none = roll('action 0').detail.match(/\[(.*)\]/)![1].split(', ')
    expect(none).toHaveLength(2)
  }
  expect(() => roll('risky')).toThrow(/How many dice/)
  expect(() => roll('risky 11')).toThrow(/up to 10/)
  expect(rollName('risky2great')).toBe('Risky action roll, 2 dice, great effect')
  expect(rollName('Prowl: resist 1')).toBe('Prowl: resistance roll, 1 die')
  expect(quickDice(blades).map((d) => d.label)).toEqual(['1d', '2d', '3d', '4d', '5d', '6d', '0d'])
})

test('a call for a roll takes a position and an effect, and each character’s own dots', () => {
  const party = [sheet('Wren', { Prowl: '3', Hunt: '1', Skirmish: '●●○○', Finesse: '0', Coin: '2 / 4' })]
  const call = parseCall('@Wren prowl desperate great', party, blades)!
  expect(call).toMatchObject({ to: ['wren'], label: 'Prowl', dice: 'desperategreat', way: 'asIs', dc: undefined })
  expect(ownDice(call.dice)).toBe(true)
  expect(callAdds(call)).toBe('dice')
  expect(callBonus(party[0], call)).toBe(3)
  expect(callExpr(call, 3)).toBe('desperate3great')
  // An effect alone is a risky roll; a number is how many dice, for everyone.
  expect(parseCall('@all skirmish limited', party, blades)?.dice).toBe('riskylimited')
  expect(parseCall('@all skirmish controlled 2', party, blades)).toMatchObject({ dice: 'controlled2', dc: undefined })
  expect(callAdds(parseCall('@all skirmish controlled 2', party, blades)!)).toBeUndefined()
  expect(parseCall('@all resist with prowess', party, blades)).toMatchObject({ dice: 'resist', label: 'Prowess' })
  // Other games read those words as before.
  expect(parseCall('@all risky jump 15', party, 'D&D 5e')).toMatchObject({ label: 'Risky jump', dice: 'd20', dc: 15 })
  // Dots, a rating with its most, a name inside a longer one; an attribute is counted from its actions.
  expect(dotsFor(party[0].fields, 'Skirmish with the guard')).toBe(2)
  expect(dotsFor(party[0].fields, 'Prowess')).toBe(2)
  expect(dotsFor([{ key: 'Prowess', value: '4' }], 'Prowess')).toBe(4)
  expect(dotsFor(party[0].fields, 'Sway')).toBe(0)
  expect(withDots('risky', 40)).toBe('risky10')
  // What a player taps on their own page: an action, or an attribute to resist with, never what is only counted.
  expect(statRoll('Prowl', '3', blades)).toBe('action3')
  expect(statRoll('Finesse', '0', blades)).toBe('action0')
  expect(statRoll('Insight', '2', blades)).toBe('resist2')
  for (const k of ['Coin', 'Stash', 'Stress', 'Trauma', 'Tier', 'Heat', 'Insight XP', 'Lesser harm']) expect(statRoll(k, '2', blades), k).toBeUndefined()
})

test('its sheets and its words', () => {
  const pc = starterSheet(blades, 'pc')
  for (const n of ['Playbook', 'Stress', 'Trauma', 'Lesser harm', 'Moderate harm', 'Severe harm', 'Load', 'Coin', 'Attune', 'Wreck', 'Resolve']) expect(pc.map((x) => x.name), n).toContain(n)
  expect(pc.find((x) => x.name === 'Stress')).toMatchObject({ kind: 'ticks', boxes: 9, phone: true })
  // A page from before the three levels keeps its one line of harm.
  expect(pc.find((x) => x.name === 'Lesser harm')!.aka).toContain('Harm')
  // The crew's own boxes: on the marked page only, what is filled in elsewhere stays, and a sheet the GM set up gets them too.
  const page = (more: object) => ({ type: 'faction' as const, fields: [], ...more })
  const names = (sheet: SheetField[], e: object) => crewBoxes(withHeadings(sheet), page(e), blades).map((x) => x.name)
  expect(names(starterSheet(blades, 'faction'), {})).toEqual(['Tier', 'Hold', 'Status'])
  expect(names(starterSheet(blades, 'faction'), { fields: [{ key: 'Lair', value: 'A crypt' }] })).toEqual(['Tier', 'Hold', 'Status', 'The crew', 'Lair'])
  expect(names([{ name: 'Seat', kind: 'text' }], {})).toEqual(['Seat'])
  expect(names([{ name: 'Seat', kind: 'text' }, { name: 'Coin', kind: 'number' }], { playersCrew: true })).toEqual(['Seat', 'Coin', 'The crew', 'Crew type', 'Reputation', 'Lair', 'Rep', 'Turf', 'Heat', 'Wanted level', 'Crew XP'])
  expect(starterSheet(blades, 'faction').map((x) => x.name)).toEqual(['Tier', 'Hold', 'Status', 'Crew type', 'Reputation', 'Lair', 'Rep', 'Turf', 'Heat', 'Wanted level', 'Coin', 'Crew XP'])
  expect(starterSheet('D&D 5e (2024)', 'faction')).toEqual([])
  expect(hasInspiration(blades)).toBe(false)
  expect(foesExample(blades)).not.toMatch(/hp|ac/)
  expect(awardExample(blades)).toContain('coin')
  expect(() => roll(rollExample(blades).dice)).not.toThrow()
})

test('on the Lectern: position and effect over the dice, and a call rolls everyone’s own dots', async ({ page, world }) => {
  const s1 = world.session(1)
  const borrin = world.page('Borrin Halt')
  await open(page, `/w/${world.slug}`)
  const session = (await getRecord(page, 'sessions', s1.id))! as Row & { campaignId: string; lectern: object }
  const campaign = await patchRecord(page, 'campaigns', session.campaignId, { system: blades })
  const before = (await getRecord(page, 'entities', borrin.id))!
  await patchRecord(page, 'entities', borrin.id, { fields: [...(before.fields as object[]), { key: 'Prowl', value: '3' }] })
  await patchRecord(page, 'sessions', s1.id, { lectern: { ...session.lectern, rolls: [], rollCall: undefined, combat: { round: 0, combatants: [] } } })
  try {
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern?at=lectern-dice`)
    const dice = page.locator('#lectern-dice .dice-roller')
    await expect(dice.getByRole('group', { name: 'Position' }).getByRole('button', { name: 'Risky' })).toHaveAttribute('aria-pressed', 'true')
    await dice.getByRole('button', { name: 'Desperate' }).click()
    await dice.getByRole('button', { name: 'Great' }).click()
    await dice.getByRole('button', { name: '3d', exact: true }).click()
    await expect(dice.locator('.roll-result')).toContainText('Desperate action roll, 3 dice, great effect')
    await dice.getByRole('button', { name: 'Resistance' }).click()
    await expect(dice.getByRole('group', { name: 'Position' })).toHaveCount(0)
    await dice.getByRole('button', { name: '2d', exact: true }).click()
    await expect(dice.locator('.roll-result')).toContainText('Resistance roll, 2 dice')
    await expect(dice.locator('.roll-result')).toContainText(/stress/)

    // The game has no monsters to add from its rules, and nobody rolls to see who goes first.
    await expect(page.locator('#lectern-initiative').getByRole('button', { name: 'Add from the rules' })).toHaveCount(0)

    await open(page, `/w/${world.slug}/s/${s1.id}/lectern?at=lectern-callroll`)
    const call = page.locator('#lectern-callroll')
    await call.getByText('Or fill it in').click()
    await call.getByRole('textbox', { name: 'What for' }).fill('Prowl')
    await call.getByRole('button', { name: 'Controlled' }).click()
    await expect(call.getByRole('textbox', { name: 'Dice' })).toHaveCount(0)
    await call.locator('.roll-call-form').getByRole('button', { name: 'Ask', exact: true }).click()
    const row = call.locator('.roll-call-results li', { hasText: 'Borrin Halt' })
    await row.getByRole('button', { name: 'Roll for them' }).click()
    await expect(row).toContainText('Controlled action roll, 3 dice, standard effect')
  } finally {
    await putBack(page, 'sessions', [[s1.id, session]])
    await putBack(page, 'campaigns', [[session.campaignId, campaign]])
    await putBack(page, 'entities', [[borrin.id, before]])
  }
})

test('on a player’s phone: a call comes with their own dots, to add a die to', async ({ page, world }) => {
  await offline(page)
  const rt = await fakeRealtime(page)
  const posts: Record<string, unknown>[] = []
  await page.route(/\/realtime\/v1\/api\/broadcast/, async (r) => {
    posts.push(JSON.parse(r.request().postData() || '{}'))
    await r.fulfill({ status: 202, contentType: 'application/json', body: '{}' })
  })
  await page.route(/\/realtime\/v1\/api\/broadcast\/.*/, async (r) => {
    posts.push(JSON.parse(r.request().postData() || '{}'))
    await r.fulfill({ status: 202, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const { shared } = (await getRecord(page, 'worlds', copy.id)) as unknown as { shared: { claims: { entityId: string }[] } }
  const mineId = shared.claims[0].entityId
  const mine = (await getRecord(page, 'entities', mineId))!
  const gmId = mineId.replace(/@m[0-9a-f]{8}$/, '')
  await patchRecord(page, 'entities', mineId, { fields: [{ key: 'Prowl', value: '2' }] })
  try {
    await open(page, `/w/${copy.id}`)
    await expect.poll(() => [...rt.joined]).toContain('realtime:table:testcopy')
    rt.say('table:testcopy', 'table', {
      session: { id: 's-live', number: 7, title: 'The Drowned Bell', campaignId: (mine.campaignId as string) ?? '' },
      call: { id: 'call-1', label: 'Prowl', dice: 'riskygreat', way: 'asIs', to: [gmId] },
      sentAt: Date.now(),
    })
    const prompt = page.locator('.roll-call-prompt')
    await expect(prompt).toContainText('Your GM asks for a roll: Prowl')
    await expect(prompt).toContainText('Risky action roll, great effect, with')
    const dots = prompt.getByRole('spinbutton', { name: 'How many dice' })
    await expect(dots).toHaveValue('2')
    await dots.fill('3')
    await prompt.getByRole('button', { name: 'Roll', exact: true }).click()
    await expect(prompt).toContainText('You rolled')
    await expect.poll(() => posts.find((p) => p.callId === 'call-1')?.expr).toBe('Prowl: risky3great')
    expect(posts.find((p) => p.callId === 'call-1')!.outcome).toMatch(/success|Bad outcome/)
  } finally {
    await page.evaluate((id) => localStorage.removeItem(`codex.room.liveSeen.${id}`), copy.id)
    await putBack(page, 'entities', [[mineId, mine]])
    await copy.remove()
  }
})

test('the crew’s sheet on a faction page: what is locked never reaches a player', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const lanterns = world.page('The Ninth Lantern')
  const before = (await getRecord(page, 'entities', lanterns.id))!
  const was = (await getRecord(page, 'worlds', world.id))! as Row & { gmScreen?: { sheets?: Record<string, unknown> } }
  const campaigns = world.session(1).campaignId as string
  const campaign = await patchRecord(page, 'campaigns', campaigns, { system: blades })
  await patchRecord(page, 'worlds', world.id, { system: blades, gmScreen: { ...was.gmScreen, sheets: {} }, playerSheets: undefined })
  await patchRecord(page, 'entities', lanterns.id, { visibility: 'players', fields: [{ key: 'Tier', value: '2' }, { key: 'Heat', value: '4 / 9', gm: true }, { key: 'Lair', value: 'ZZBLADESECRET', gm: true }] })
  try {
    await open(page, `/w/${world.slug}/p/${lanterns.id}`)
    await expect(page.locator('body')).toContainText('ZZBLADESECRET')
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
    const slots = page.getByRole('group', { name: 'Sheet' })
    await expect(slots.getByRole('textbox', { name: 'Tier' })).toHaveValue('2')
    // A rival like any other: only what is filled in of the crew's boxes, until it is marked as the players' crew.
    await expect(slots.getByRole('textbox', { name: 'Lair' })).toHaveValue('ZZBLADESECRET')
    await expect(slots.getByRole('button', { name: 'Rep 12' })).toHaveCount(0)
    await page.getByRole('checkbox', { name: 'This is the players’ crew' }).check()
    await expect(slots.getByRole('button', { name: 'Rep 12' })).toBeVisible()
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()
    await expect.poll(async () => (await getRecord(page, 'entities', lanterns.id))?.playersCrew).toBe(true)
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
    await expect(slots.getByRole('button', { name: 'Rep 12' })).toBeVisible()
    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click()

    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/${lanterns.id}`)
    await expect(page.getByText('Tier', { exact: true }).first()).toBeVisible()
    const theirs = await page.locator('body').innerText()
    expect(theirs).not.toContain('ZZBLADESECRET')
    expect(theirs).not.toContain('Lair')
    expect(theirs).not.toContain('Heat')
    expect(theirs).not.toContain('The crew')
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'worlds', [[world.id, was]])
    await putBack(page, 'campaigns', [[campaigns, campaign]])
    await putBack(page, 'entities', [[lanterns.id, before]])
  }
})
