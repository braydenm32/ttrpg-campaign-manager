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

  const players = summaryFacts({ campaign: { id: 'c' }, sessions, entities, gm: false })
  expect(players.sessions[0].line).toBe('They reached Vey.')
  // (`played` is the sessions as given: on a player's device they never hold the GM's notes.)
  expect(JSON.stringify({ ...players, played: [] })).not.toMatch(/ZZSHORT|ZZGMRECAP|ZZCLUE|ZZHIDDENCLOCK/)
  expect(players.loose.waiting).toBeUndefined()

  const text = summaryText({ name: 'The Drowned Bell', facts: gm, has: (p) => p !== 'cast', written: 'All of it, with [[Vey]].' })
  expect(text).toContain('# The Drowned Bell')
  expect(text).toContain('All of it, with Vey.')
  expect(text).toContain('#1 Session 1')
  expect(text).toContain('“Never again” (Wren), session 1')
  expect(text).not.toContain('## The cast')
})

test('the GM’s Everything has their notes and keeps the summary their own; the Players’ version and a player see none of it', async ({ page, world }) => {
  // Where it is, on the test's own output: a step that never ends is named by the last line printed.
  const step = (what: string) => console.log(`[summary] ${new Date().toISOString().slice(11, 19)} ${what}`)
  page.on('pageerror', (e) => step(`page error: ${e.message}`))
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  step("await setView(page, world, 'gm')")
  await setView(page, world, 'gm')
  step('await open(page, w)')
  await open(page, w)
  step("const sessionBefore = await patchRecord(page, 'sessions', s1.id, {")
  const sessionBefore = await patchRecord(page, 'sessions', s1.id, {
    playedAt: Date.now(),
    visibility: 'players',
    happened: '- In short: ZZGMSHORT the vault was a trap',
    recap: 'ZZRECAP They went in.\n:::gm\nZZGMRECAP\n:::',
  })
  const campaignId = (sessionBefore as Row & { campaignId: string }).campaignId
  step("const worldBefore = await getRecord(page, 'worlds', world.id)")
  const worldBefore = await getRecord(page, 'worlds', world.id)
  step("const campaignBefore = await getRecord(page, 'campaigns', campaignId)")
  const campaignBefore = await getRecord(page, 'campaigns', campaignId)
  const body = page.locator('.summary-body')
  try {
    step('await open(page, ${w}/summary?c=${campaignId})')
    await open(page, `${w}/summary?c=${campaignId}`)
    step("await expect(page.getByRole('heading', { level: 1 })).toContainText(/S")
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Summary/)
    step("await expect(body).toContainText('ZZGMSHORT the vault was a trap')")
    await expect(body).toContainText('ZZGMSHORT the vault was a trap')

    // The ticks: Session by session goes, and comes back.
    const ticks = page.locator('.summary-ticks')
    step("await expect(ticks.getByRole('checkbox', { name: 'Session by session' ")
    await expect(ticks.getByRole('checkbox', { name: 'Session by session' })).toBeChecked()
    step("await ticks.getByRole('checkbox', { name: 'Session by session' }).unch")
    await ticks.getByRole('checkbox', { name: 'Session by session' }).uncheck()
    step("await expect(body).not.toContainText('ZZGMSHORT')")
    await expect(body).not.toContainText('ZZGMSHORT')
    step("await ticks.getByRole('checkbox', { name: 'Session by session' }).chec")
    await ticks.getByRole('checkbox', { name: 'Session by session' }).check()
    step("await expect(body).toContainText('ZZGMSHORT')")
    await expect(body).toContainText('ZZGMSHORT')

    // The written summary is the GM's own: on the world's GM settings, never on the campaign.
    const box = page.getByRole('textbox', { name: 'Your summary of the campaign' })
    step("await expect(page.locator('.summary-written')).toBeVisible()")
    await expect(page.locator('.summary-written')).toBeVisible()
    step("if (!(await box.count())) await page.locator('.summary-written').getBy")
    if (!(await box.count())) await page.locator('.summary-written').getByRole('button', { name: 'Edit' }).click()
    step('await expect(box).toBeVisible()')
    await expect(box).toBeVisible()
    step("await box.fill('ZZMYSUMMARY the whole truth')")
    await box.fill('ZZMYSUMMARY the whole truth')
    step('await box.blur()')
    await box.blur()
    step('await expect')
    await expect
      .poll(async () => ((await getRecord(page, 'worlds', world.id)) as Row & { gmScreen?: { campaignSummaries?: Record<string, { text: string }> } }).gmScreen?.campaignSummaries?.[campaignId]?.text)
      .toBe('ZZMYSUMMARY the whole truth')
    step("expect(JSON.stringify(await getRecord(page, 'campaigns', campaignId)))")
    expect(JSON.stringify(await getRecord(page, 'campaigns', campaignId))).not.toContain('ZZMYSUMMARY')

    // The Players' version: the recap without its secret, and nothing of the GM's.
    step("await expect(page.getByRole('button', { name: 'Players’ version' })).t")
    await expect(page.getByRole('button', { name: 'Players’ version' })).toBeVisible()
    step("await page.getByRole('button', { name: 'Players’ version' }).click()")
    await page.getByRole('button', { name: 'Players’ version' }).click()
    step("await expect(body).toContainText('ZZRECAP They went in.')")
    await expect(body).toContainText('ZZRECAP They went in.')
    step("await expect(page.locator('main, .page').first()).not.toContainText(/Z")
    await expect(page.locator('main, .page').first()).not.toContainText(/ZZGMSHORT|ZZMYSUMMARY|ZZGMRECAP/)

    // A player opens it from the campaign's page.
    step("await setView(page, world, 'player')")
    await setView(page, world, 'player')
    step('await open(page, ${w}/c/${campaignId})')
    await open(page, `${w}/c/${campaignId}`)
    const door = page.locator('.campaign-head-acts').getByRole('link', { name: 'Summary' })
    step('await expect(door).toBeVisible()')
    await expect(door).toBeVisible()
    step('await door.click()')
    await door.click()
    step('await expect(page).toHaveURL(//summary?c=/)')
    await expect(page).toHaveURL(/\/summary\?c=/)
    step("await expect(body).toContainText('ZZRECAP They went in.')")
    await expect(body).toContainText('ZZRECAP They went in.')
    step("await expect(page.locator('main, .page').first()).not.toContainText(/Z")
    await expect(page.locator('main, .page').first()).not.toContainText(/ZZGMSHORT|ZZMYSUMMARY|ZZGMRECAP/)
    step("await expect(page.getByRole('button', { name: 'Players’ version' })).t")
    await expect(page.getByRole('button', { name: 'Players’ version' })).toHaveCount(0)
  } finally {
    step("await putBack(page, 'sessions', [[s1.id, sessionBefore]])")
    await putBack(page, 'sessions', [[s1.id, sessionBefore]])
    step("await putBack(page, 'worlds', [[world.id, worldBefore]])")
    await putBack(page, 'worlds', [[world.id, worldBefore]])
    step("await putBack(page, 'campaigns', [[campaignId, campaignBefore]])")
    await putBack(page, 'campaigns', [[campaignId, campaignBefore]])
  }
})
