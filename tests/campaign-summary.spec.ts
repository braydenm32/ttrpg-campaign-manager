import { expect, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { summaryFacts, summaryText } from '../src/campaignSummary'
import { blankPrep, type Entity, type Session } from '../src/db'

/**
 * The campaign summary (History › Summary, src/campaignSummary.ts), on a laptop:
 *  - the sums, without a browser: only played sessions count, the GM's line is their own “In short”
 *    while players read the recap without its GM-only passage, a clock players don't know and what
 *    waits in the next plan are the GM's alone, the cast counts sessions and fates, and Copy takes
 *    only the ticked parts;
 *  - in the example world: the GM's Everything shows their notes and secrets and keeps the written
 *    summary in the GM's own settings (never on the campaign), the ticks take a part away, and the
 *    Players' version, like a player opening it from the campaign's page, shows none of it.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')
// An action that can't happen says which one, rather than waiting out the test.
test.use({ actionTimeout: 15_000, navigationTimeout: 30_000 })

const session = (n: number, more: Partial<Session>): Session => ({
  id: `s${n}`,
  worldId: 'w',
  campaignId: 'c',
  number: n,
  title: `Session ${n}`,
  date: '',
  notes: '',
  recap: '',
  visibility: 'players',
  entityIds: [],
  recordings: [],
  createdAt: n,
  ...more,
})
const page = (id: string, more: Partial<Entity>): Entity => ({ id, worldId: 'w', type: 'npc', name: id, summary: '', body: '', gmNotes: '', tags: [], fields: [], visibility: 'players', createdAt: 0, updatedAt: 0, ...more }) as Entity

test('the sums: played sessions, each version’s line, loose ends, the cast and Copy', () => {
  const sessions = [
    session(1, { playedAt: 1, date: '2026-01-05', recap: 'They reached [[Vey]].\n:::gm\nZZGMRECAP\n:::', happened: '- 19:02 door\n- In short: ZZSHORT the vault was a trap', entityIds: ['Vey', 'Mill', 'Vey'], highlights: [{ id: 'h', kind: 'quote', text: 'Never again', who: 'Wren' }] }),
    session(2, { playedAt: 2, date: '2026-01-12', recap: 'They fled.', entityIds: ['Vey'] }),
    session(3, { prep: { ...blankPrep(), scenes: [{ id: 'a', text: 'The ambush', done: false }], clues: [{ id: 'b', text: 'ZZCLUE the key is fake', done: false }] } }),
  ]
  const entities = [
    page('Vey', { status: 'dead' }),
    page('Mill', { type: 'location' }),
    page('Wren', { type: 'pc' }),
    page('Quest', { type: 'quest', questStatus: 'active', clocks: [{ id: 'k1', name: 'ZZHIDDENCLOCK', segments: 4, filled: 1 }, { id: 'k2', name: 'Known clock', segments: 4, filled: 2, known: true }] }),
  ]
  const gm = summaryFacts({ campaign: { id: 'c' }, sessions, entities, gm: true })
  expect(gm.glance.sessions).toBe(2)
  expect(gm.glance).toMatchObject({ firstDay: '2026-01-05', lastDay: '2026-01-12', people: 1, places: 1, questsOpen: 1 })
  expect(gm.sessions.map((s) => s.line)).toEqual(['ZZSHORT the vault was a trap', 'They fled.'])
  expect(gm.loose.clocks.map((c) => c.name)).toEqual(['ZZHIDDENCLOCK', 'Known clock'])
  expect(gm.loose.waiting).toEqual({ session: 3, clues: ['ZZCLUE the key is fake'], scenes: ['The ambush'] })
  expect(gm.cast.most).toEqual([expect.objectContaining({ name: 'Vey', sessions: 2, status: 'dead' })])
  expect(gm.cast.fates).toEqual([{ id: 'Vey', name: 'Vey', status: 'dead' }])

  // Only what came up in play counts, not the rest of the plan: Mill was planned and never came up (CAMPAIGN-16).
  const begun = session(1, { playedAt: 1, startedAt: 1, entityIds: ['Vey', 'Mill'], playStart: { entityIds: ['Mill'] } as Session['playStart'] })
  expect(summaryFacts({ campaign: { id: 'c' }, sessions: [begun], entities, gm: true }).glance).toMatchObject({ people: 1, places: 0 })

  const players = summaryFacts({ campaign: { id: 'c' }, sessions, entities, gm: false })
  expect(players.sessions[0].line).toBe('They reached Vey.')
  // (`played` is the sessions as given: on a player's device they never hold the GM's notes.)
  expect(JSON.stringify({ ...players, played: [] })).not.toMatch(/ZZSHORT|ZZGMRECAP|ZZCLUE|ZZHIDDENCLOCK/)
  expect(players.loose.waiting).toBeUndefined()

  const text = summaryText({ name: 'The Drowned Bell', facts: gm, has: (p) => p !== 'cast', written: 'All of it, with [[Vey]].', gm: true })
  expect(text).toContain('# The Drowned Bell')
  expect(text).toContain('All of it, with Vey.')
  expect(text).toContain('#1 Session 1')
  expect(text).toContain('“Never again” (Wren), session 1')
  expect(text).not.toContain('## The cast')
})

test('the GM’s Everything has their notes and keeps the summary their own; the Players’ version and a player see none of it', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await setView(page, world, 'gm')
  await open(page, w)
  const sessionBefore = await patchRecord(page, 'sessions', s1.id, {
    playedAt: Date.now(),
    visibility: 'players',
    happened: '- In short: ZZGMSHORT the vault was a trap',
    recap: 'ZZRECAP They went in.\n:::gm\nZZGMRECAP\n:::',
  })
  const campaignId = (sessionBefore as Row & { campaignId: string }).campaignId
  const worldBefore = await getRecord(page, 'worlds', world.id)
  const campaignBefore = await getRecord(page, 'campaigns', campaignId)
  const body = page.locator('.summary-body')
  try {
    await open(page, `${w}/summary?c=${campaignId}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Summary/)
    await expect(body).toContainText('ZZGMSHORT the vault was a trap')

    // The ticks: Session by session goes, and comes back.
    const ticks = page.locator('.summary-ticks')
    await expect(ticks.getByRole('checkbox', { name: 'Session by session' })).toBeChecked()
    await ticks.getByRole('checkbox', { name: 'Session by session' }).uncheck()
    await expect(body).not.toContainText('ZZGMSHORT')
    await ticks.getByRole('checkbox', { name: 'Session by session' }).check()
    await expect(body).toContainText('ZZGMSHORT')

    // The written summary is the GM's own: on the world's GM settings, never on the campaign.
    const box = page.getByRole('textbox', { name: 'Your summary of the campaign' })
    await expect(page.locator('.summary-written')).toBeVisible()
    if (!(await box.count())) await page.locator('.summary-written').getByRole('button', { name: 'Edit' }).click()
    await expect(box).toBeVisible()
    await box.pressSequentially('ZZMYSUMMARY the whole truth')
    // Each letter saves as it is typed, and the box stays until Done (it once gave way to the text after the first).
    await expect(box).toBeVisible()
    await page.locator('.summary-written').getByRole('button', { name: 'Done' }).click()
    await expect(page.locator('.summary-written')).toContainText('ZZMYSUMMARY the whole truth')
    await expect
      .poll(async () => ((await getRecord(page, 'worlds', world.id)) as Row & { gmScreen?: { campaignSummaries?: Record<string, { text: string }> } }).gmScreen?.campaignSummaries?.[campaignId]?.text)
      .toBe('ZZMYSUMMARY the whole truth')
    expect(JSON.stringify(await getRecord(page, 'campaigns', campaignId))).not.toContain('ZZMYSUMMARY')

    // The Players' version: the recap without its secret, and nothing of the GM's.
    await expect(page.getByRole('button', { name: 'Players’ version' })).toBeVisible()
    await page.getByRole('button', { name: 'Players’ version' }).click()
    await expect(body).toContainText('ZZRECAP They went in.')
    await expect(page.locator('main, .page').first()).not.toContainText(/ZZGMSHORT|ZZMYSUMMARY|ZZGMRECAP/)

    // A player opens it from the campaign's page.
    await setView(page, world, 'player')
    await open(page, `${w}/c/${campaignId}`)
    const door = page.locator('.campaign-head-acts').getByRole('link', { name: 'Summary' })
    await expect(door).toBeVisible()
    await door.click()
    await expect(page).toHaveURL(/\/summary\?c=/)
    await expect(body).toContainText('ZZRECAP They went in.')
    await expect(page.locator('main, .page').first()).not.toContainText(/ZZGMSHORT|ZZMYSUMMARY|ZZGMRECAP/)
    await expect(page.getByRole('button', { name: 'Players’ version' })).toHaveCount(0)
  } finally {
    await putBack(page, 'sessions', [[s1.id, sessionBefore]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
    await putBack(page, 'campaigns', [[campaignId, campaignBefore]])
  }
})
