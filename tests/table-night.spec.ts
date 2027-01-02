import type { Page } from '@playwright/test'
import { expect, open, test } from './fixtures'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack } from './lib/records'
import type { Entity } from '../src/db'
import { callBonus, callExpr, parseCall, passes } from '../src/rollCall'

/**
 * Game night on players' phones, and what the GM's app sends them (laptop only, with a pretend
 * cloud: nothing leaves the machine):
 *  - "Ask for initiative" asks the characters at the table tonight; their phones' answers land in
 *    the fight, marked, once per character (a second answer from a phone is ignored), and nobody
 *    else's counts; starting the fight stops the asking;
 *  - "Call for a roll" is read in the campaign's game (Call of Cthulhu: a d100, low is good), on the
 *    Lectern and on the phones asked;
 *  - a player character's ready-made conditions go to phones (never one the GM typed, never a
 *    foe's), unless the GM unticks it;
 *  - on the phone: the initiative prompt, typing in real dice, and the "You" strip with hit points
 *    and conditions;
 *  - the table screen on a player's own device leaves out what's for that player alone.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const coc7 = 'Call of Cthulhu 7e'

type Sent = { topic: string; event: string; payload: Record<string, unknown> }
type Turn = { id: string; name: string; side: string; entityId?: string; conditions?: string[] }
type Combatant = { id: string; name: string; entityId?: string; side: string; init: number | null; initFrom?: string; conditions: string[] }
type Lectern = { combat: { round: number; activeId?: string; combatants: Combatant[] }; rollCall?: { id: string; initiative?: boolean; to: string[]; answers: { entityId?: string }[] }; share?: Record<string, unknown> }

/** The last live table the GM's app sent. */
const lastTable = (sent: Sent[]) => [...sent].reverse().find((m) => m.event === 'table')?.payload as { call?: { id: string; label?: string; dice?: string; way?: string; initiative?: boolean; to: string[] }; combat?: { order: Turn[] } } | undefined

/** A character's page with these details, as far as the roll call reads it. */
const sheet = (name: string, details: Record<string, string>) => ({ id: name.toLowerCase(), name, fields: Object.entries(details).map(([key, value]) => ({ key, value })) }) as unknown as Entity

test('a call for a roll is read in the campaign’s own game: its die, and whether low or high is good', () => {
  const party = [sheet('Wren', { 'Spot Hidden': '55', Listen: '5', Stealth: '+7' })]
  const coc = 'Call of Cthulhu 7e'
  // “Spot Hidden” is a skill, not a secret; the die is a d100 and 50 or under passes.
  expect(parseCall('@all roll spot hidden 50', party, coc)).toMatchObject({ label: 'Spot hidden', dice: 'd100', dc: 50, way: 'under', secret: false })
  expect(parseCall('@all roll spot hidden 50 secret', party, coc)?.secret).toBe(true)
  expect(parseCall('@all stealth 12 hidden', party)?.secret).toBe(true)
  const listen = parseCall('@all roll listen d100 45', party, coc)!
  expect([30, 45, 46, 83].map((n) => passes(listen, n))).toEqual([true, true, false, false])
  // A sheet's skill is never added to a roll under it, and the roll reads in the game's words.
  expect(callBonus(party[0], listen)).toBe(0)
  expect(callExpr(listen)).toBe('d100<=45')
  // The number written on the die is the call's own, so it is only told to players when the GM says so.
  for (const typed of ['listen d100<=45', 'listen d100 <= 45']) expect(parseCall(typed, party, coc)).toMatchObject({ label: 'Listen', dice: 'd100', dc: 45, way: 'under' })
  // Other games: their own die, high is good, the bonus added (not to a pool of dice).
  expect(parseCall('@all roll stealth 15', party, 'D&D 5e')).toMatchObject({ dice: 'd20', dc: 15, way: undefined })
  expect(callExpr({ dice: 'd20', dc: 15 }, callBonus(party[0], { label: 'Stealth' }))).toBe('d20+7')
  expect(passes({ dc: 15 }, 16)).toBe(true)
  expect(parseCall('@all roll agility 14', party, 'Daggerheart')?.dice).toBe('duality')
  expect(parseCall('@all roll stealth 3', party, 'Vampire: The Masquerade 5e')).toMatchObject({ dice: '4d10>=6', dc: 3, way: 'asIs' })
  expect(parseCall('@all roll prowl', party, 'Blades in the Dark')?.dice).toBe('action')
})

test('Call for a roll in Call of Cthulhu: a d100, the right people pass, and phones are told the same', async ({ page, world }) => {
  const rt = await fakeRealtime(page)
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const was = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  const campaignId = session.campaignId as string
  const campaign = await patchRecord(page, 'campaigns', campaignId, { system: coc7 })
  await patchRecord(page, 'sessions', s1.id, { lectern: { ...(session.lectern as object), rollCall: undefined } })
  try {
    await page.evaluate(([id, sid]) => sessionStorage.setItem(`codex.liveSession.${id}`, sid), [world.id, s1.id])
    await open(page, `${w}/s/${s1.id}/lectern?at=lectern-callroll`)
    const panel = page.locator('#lectern-callroll')
    const line = panel.getByRole('textbox', { name: 'Call for a roll' })
    await expect(line).toHaveAttribute('placeholder', '@all roll spot hidden 50')
    await line.fill('@all roll spot hidden 50')
    await expect(panel).toContainText('rolls Spot hidden (d100, 50 or under)')
    await panel.getByRole('button', { name: 'Ask', exact: true }).first().click()
    // Phones get the same die and that low is good; not the number, which the GM didn't tell.
    await expect.poll(() => lastTable(rt.sent)?.call).toMatchObject({ label: 'Spot hidden', dice: 'd100', way: 'under' })
    expect(JSON.stringify(lastTable(rt.sent)!.call)).not.toContain('50')
    const rows = panel.locator('.roll-call-results li')
    await rows.nth(0).getByRole('textbox').fill('30')
    await rows.nth(0).getByRole('textbox').press('Enter')
    await expect(rows.nth(0)).toContainText('pass')
    await rows.nth(1).getByRole('textbox').fill('83')
    await rows.nth(1).getByRole('textbox').press('Enter')
    await expect(rows.nth(1)).toContainText('fail')
    await rows.nth(2).getByRole('button', { name: 'Roll for them' }).click()
    await expect(rows.nth(2)).toContainText(/d100<=50 \[\d+\] · (Critical|Extreme|Hard|Regular|Fail|Fumble)/)
  } finally {
    await page.evaluate((id) => {
      sessionStorage.removeItem(`codex.liveSession.${id}`)
      localStorage.removeItem(`codex.room.liveSeen.${id}`)
    }, world.id)
    await putBack(page, 'worlds', [[world.id, was]])
    await putBack(page, 'campaigns', [[campaignId, campaign]])
    await putBack(page, 'sessions', [[s1.id, session]])
  }
})

const lecternOf = async (page: Page, id: string) => ((await getRecord(page, 'sessions', id)) as unknown as { lectern: Lectern }).lectern

test('“Ask for initiative”: phones’ numbers land in the fight once each, the first Next stops the asking, and only a player character’s usual conditions go out', async ({ page, world }) => {
  const rt = await fakeRealtime(page)
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const was = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  // A fight not started yet, with one foe (a name no hidden token in the world has, so players get it).
  await patchRecord(page, 'sessions', s1.id, { lectern: { ...(session.lectern as object), combat: { round: 0, combatants: [{ id: 'foe-1', name: 'Marsh eel', init: 12, side: 'foe', conditions: ['Prone'] }] }, rollCall: undefined } })
  try {
    await page.evaluate(([id, sid]) => sessionStorage.setItem(`codex.liveSession.${id}`, sid), [world.id, s1.id])
    await open(page, `${w}/s/${s1.id}/lectern`)
    await expect.poll(() => [...rt.joined]).toContain(`realtime:gm:${world.id}`)
    const panel = page.locator('#lectern-initiative')
    const unfold = panel.getByRole('button', { name: /^Open Initiative/ })
    if (await unfold.count()) await unfold.click()
    await panel.getByRole('button', { name: 'Ask for initiative' }).click()

    // Phones are asked, for tonight's characters only, and those characters are in the fight.
    await expect.poll(() => lastTable(rt.sent)?.call?.initiative).toBe(true)
    const call = lastTable(rt.sent)!.call!
    expect(call.to.length).toBeGreaterThan(1)
    const [first, second] = call.to
    const inFight = (await lecternOf(page, s1.id)).combat.combatants.filter((c) => c.side === 'pc').map((c) => c.entityId)
    expect(inFight.sort()).toEqual([...call.to].sort())
    await expect(panel.getByText(/Asked for initiative: waiting for/)).toBeVisible()

    const answer = (id: string, entityId: string, total: number, typed?: boolean) =>
      rt.say(`gm:${world.id}`, 'call-answer', { id, callId: call.id, entityId, who: 'A player', expr: 'Initiative: d20+2', total, detail: `${total}`, ...(typed ? { typed: true } : {}) })
    const fighter = async (entityId: string) => (await lecternOf(page, s1.id)).combat.combatants.find((c) => c.entityId === entityId)

    // A phone's roll fills its character's number, marked as from a phone.
    answer('a-1', first, 17)
    await expect.poll(async () => (await fighter(first))?.init).toBe(17)
    expect((await fighter(first))?.initFrom).toBe('phone')
    // A second answer from a phone for the same character is ignored.
    answer('a-2', first, 2)
    await page.waitForTimeout(800)
    expect((await fighter(first))?.init).toBe(17)
    // An answer for anyone not asked (a foe's page, made up) never counts.
    answer('a-3', 'not-asked', 20)
    // Real dice typed in on the phone: marked as such.
    answer('a-4', second, 9, true)
    await expect.poll(async () => (await fighter(second))?.init).toBe(9)
    expect((await fighter(second))?.initFrom).toBe('real')
    expect((await lecternOf(page, s1.id)).rollCall!.answers.some((a) => a.entityId === 'not-asked')).toBe(false)

    // Conditions: the GM gives the first character a usual one and one in their own words.
    const l = await lecternOf(page, s1.id)
    await patchRecord(page, 'sessions', s1.id, { lectern: { ...l, combat: { ...l.combat, combatants: l.combat.combatants.map((c) => (c.entityId === first ? { ...c, conditions: ['Poisoned', 'Charmed by the Duke'] } : c)) } } })
    // The fight can start with numbers still missing (8.1a): those who haven't answered are still asked, until the first Next.
    await panel.getByRole('button', { name: /Start the fight/ }).click()
    await expect.poll(() => !!lastTable(rt.sent)?.combat).toBe(true)
    expect(lastTable(rt.sent)!.call?.initiative).toBe(true)
    await panel.getByRole('button', { name: /^Next turn/ }).click()
    await expect.poll(() => lastTable(rt.sent)!.call).toBeUndefined()
    const order = lastTable(rt.sent)!.combat!.order
    expect(order.find((t) => t.entityId === first)?.conditions).toEqual(['Poisoned'])
    // Never a foe's.
    const foe = order.find((t) => t.side === 'foe')
    expect(foe).toBeTruthy()
    expect(foe!.conditions).toBeUndefined()
    expect(JSON.stringify(rt.sent.map((m) => m.payload))).not.toContain('Charmed by the Duke')

    // Unticked in Players' Common Room: no conditions at all.
    const room = page.locator('#lectern-commonroom')
    const openRoom = room.getByRole('button', { name: /^Open Players/ })
    if (await openRoom.count()) await openRoom.click()
    // (Saved first, then shown: so a click, not uncheck().)
    const conditions = room.getByRole('checkbox', { name: /Players see their own character’s conditions/ })
    await conditions.click()
    await expect(conditions).not.toBeChecked()
    await expect.poll(() => lastTable(rt.sent)?.combat?.order.find((t) => t.entityId === first)?.conditions).toBeUndefined()
  } finally {
    await page.evaluate((id) => {
      sessionStorage.removeItem(`codex.liveSession.${id}`)
      localStorage.removeItem(`codex.room.liveSeen.${id}`)
    }, world.id)
    await putBack(page, 'worlds', [[world.id, was]])
    await putBack(page, 'sessions', [[s1.id, session]])
  }
})

test('on a player’s phone: the initiative prompt takes real dice, and the “You” strip shows hit points and conditions', async ({ page, world }) => {
  await offline(page)
  const rt = await fakeRealtime(page)
  // The player's word for the GM goes to the GM's inbox: kept here, and accepted.
  const posts: { url: string; body: Record<string, unknown> }[] = []
  await page.route(/\/realtime\/v1\/api\/broadcast/, async (r) => {
    posts.push({ url: r.request().url(), body: JSON.parse(r.request().postData() || '{}') })
    await r.fulfill({ status: 202, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const shared = ((await getRecord(page, 'worlds', copy.id)) as unknown as { shared: { claims: { entityId: string }[] } }).shared
  const mineId = shared.claims[0].entityId
  const mine = (await getRecord(page, 'entities', mineId))!
  // The GM's id of the character (a real copy's ids end in "@m" and 8 letters of the GM's world id; the test copy's don't).
  const gmId = mineId.replace(/@m[0-9a-f]{8}$/, '')
  await patchRecord(page, 'entities', mineId, { fields: [...((mine.fields as { key: string }[]) ?? []).filter((f) => f.key !== 'HP'), { key: 'HP', value: '13/20' }] })
  try {
    await open(page, `/w/${copy.id}`)
    await expect.poll(() => [...rt.joined]).toContain('realtime:table:testcopy')
    rt.say('table:testcopy', 'table', {
      session: { id: 's-live', number: 7, title: 'The Drowned Bell', campaignId: (mine.campaignId as string) ?? '' },
      combat: { round: 0, order: [{ id: 'c-1', name: String(mine.name), side: 'pc', entityId: gmId, conditions: ['Poisoned'] }, { id: 'c-2', name: 'Enemy 1', side: 'foe' }] },
      call: { id: 'call-1', label: 'Initiative', dice: 'd20', to: [gmId], initiative: true },
      sentAt: Date.now(),
    })
    // The game-night strip: hit points from the sheet, and the GM's usual condition.
    const you = page.locator('.you-strip')
    await expect(you).toContainText('13/20')
    await expect(you).toContainText('Poisoned')

    // Asked for initiative: real dice typed in go to the GM, marked as typed in.
    const prompt = page.locator('.roll-call-prompt')
    await expect(prompt).toContainText('Your GM asks for initiative')
    await prompt.getByRole('button', { name: 'or type in real dice' }).click()
    await prompt.getByRole('textbox', { name: /What your real dice showed/ }).fill('15')
    await prompt.getByRole('button', { name: 'Send' }).click()
    await expect(prompt).toContainText('It’s in your GM’s turn order.')
    const sent = posts.find((p) => /\/gm%3Atestcopy\/events\/call-answer|\/gm:testcopy\/events\/call-answer/.test(p.url))
    expect(sent?.body).toMatchObject({ callId: 'call-1', entityId: gmId, total: 15, typed: true })

    // A roll under (Call of Cthulhu): a d100 with no bonus box, and low is good.
    rt.say('table:testcopy', 'table', {
      session: { id: 's-live', number: 7, title: 'The Drowned Bell', campaignId: (mine.campaignId as string) ?? '' },
      call: { id: 'call-2', label: 'Spot Hidden', dice: 'd100', dc: 45, way: 'under', to: [gmId] },
      sentAt: Date.now(),
    })
    await expect(prompt).toContainText('Your GM asks for a roll: Spot Hidden (45 or under)')
    await expect(prompt.getByRole('spinbutton')).toHaveCount(0)
    await prompt.getByRole('button', { name: 'or type in real dice' }).click()
    await prompt.getByRole('textbox', { name: 'What your real dice showed' }).fill('30')
    await prompt.getByRole('button', { name: 'Send' }).click()
    await expect(prompt).toContainText('You rolled 30 ✓')
  } finally {
    await page.evaluate((id) => localStorage.removeItem(`codex.room.liveSeen.${id}`), copy.id)
    await putBack(page, 'entities', [[mineId, mine]])
    await copy.remove()
  }
})

test('the table screen on a player’s own device leaves out a page and passages that are for them alone', async ({ page, world }) => {
  await offline(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  // One of the pages in the copy, as if the GM had revealed it to this player alone.
  const npc = world.dump.entities.find((e) => e.visibility === 'players' && e.type === 'npc')!
  const secret = (await getRecord(page, 'entities', `${npc.id}@mtestcop`))!
  await patchRecord(page, 'entities', secret.id, { secretForYou: true, body: 'The letter is forged.' })
  const text = { id: 'h-text', kind: 'text', title: 'A note', text: 'Meet at the old mill.\n\n:::foryou\nYou recognise the handwriting.\n:::', at: Date.now() }
  const onPage = { id: 'h-page', kind: 'page', title: String(secret.name), entityId: secret.id, at: Date.now() - 1 }
  try {
    // Shown text: the passage for this player stays off the table screen.
    await patchRecord(page, 'worlds', copy.id, { showing: text, handouts: [text, onPage] })
    await open(page, `/screen/${copy.id}`)
    await expect(page.locator('.players-screen')).toContainText('Meet at the old mill.')
    await expect(page.locator('.players-screen')).not.toContainText('You recognise the handwriting.')
    // A page revealed to this player alone isn't put up there either.
    await patchRecord(page, 'worlds', copy.id, { showing: onPage })
    await open(page, `/screen/${copy.id}`)
    await expect(page.locator('.players-screen')).toContainText('This page isn’t on the table screen.')
    await expect(page.locator('.players-screen')).not.toContainText('The letter is forged.')
    // In their own Common Room, it's theirs to read as usual.
    await open(page, `/w/${copy.id}`)
    await expect(page.getByText('The letter is forged.').first()).toBeVisible()
  } finally {
    await page.evaluate((id) => localStorage.removeItem(`codex.seenShowing.${id}`), copy.id)
    await copy.remove()
  }
})
