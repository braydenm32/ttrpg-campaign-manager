import { expect, open, test, type Page } from './fixtures'
import { putRows } from './lib/cloud'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * Mends in the session screens from the audit before launch, on a laptop and a phone: the players'
 * printed copy of a session has its highlights and still nothing of the GM's; a new world's empty
 * panels say what they are for; the fight says truly where a player character's hit points are kept;
 * and a very long word in a note never makes Tonight slide sideways.
 * Each test puts back what it changed.
 */

/** How much wider than the screen the page is. */
const tooWide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const view = (page: Page, v: 'tonight' | 'panels') => page.evaluate((x) => localStorage.setItem('lectern.view', x), v)

test('the players’ printed copy of a session has its highlights and a date in words, and nothing of the GM’s (SESSION-20)', async ({ page, world }) => {
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}`)
  const before = await patchRecord(page, 'sessions', s1.id, {
    visibility: 'players',
    date: '2026-11-20',
    recap: 'They crossed the river.\n\n:::gm\nZZGMRECAP the ferryman lied.\n:::',
    notes: 'ZZGMPLAN',
    happened: '- 19:02 ZZGMLOG',
    prep: { strongStart: 'ZZGMSTART', scenes: [{ id: 'a', text: 'ZZGMSCENE', done: false }], clues: [{ id: 'b', text: 'ZZGMCLUE', done: false }], encounters: [] },
    highlights: [
      { id: 'h1', kind: 'quote', text: 'I never swim.', who: 'Tibbet' },
      { id: 'h2', kind: 'award', text: 'Bravest Fool', who: 'Varra' },
    ],
  })
  try {
    await open(page, `/w/${world.slug}/print/s/${s1.id}?copy=players`)
    const paper = page.locator('article')
    await expect(paper).toContainText('They crossed the river.')
    await expect(paper).toContainText('I never swim.')
    await expect(paper).toContainText('Bravest Fool')
    await expect(paper).not.toContainText('2026-11-20')
    await expect(paper).toContainText('2026')
    expect(await page.locator('body').innerText()).not.toContain('ZZGM')
    // Nothing to add or take off on paper.
    await expect(paper.getByRole('button', { name: 'Remove this highlight' })).toHaveCount(0)
    // The GM's copy still has the plan.
    await open(page, `/w/${world.slug}/print/s/${s1.id}`)
    await expect(paper).toContainText('ZZGMSTART')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

/** A GM-only page's name behind a link's own words, and a GM-only passage: neither may be on paper handed to players. */
const hiding = (words: string) => `${words} [[ZZHIDDEN Lord Vexis|the Stranger]]\n:::gm\nZZHIDDEN passage\n:::`
const pageRow = (worldId: string, id: string, more: Record<string, unknown>) =>
  ({ id, worldId, type: 'npc', name: id, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...more }) as Row

test('the players’ printed copies never show a hidden page’s name behind a link’s own words, or a GM-only passage: a session’s quotes, awards and featured pages, a campaign’s summary and keepsake', async ({ page, world }) => {
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}`)
  const vexis = pageRow(world.id, 'zz-print-vexis', { name: 'ZZHIDDEN Lord Vexis', visibility: 'gm' })
  const shown = pageRow(world.id, 'zz-print-shown', { name: 'ZZ Shown', summary: hiding('Friend of') })
  const secretOnly = pageRow(world.id, 'zz-print-quiet', { name: 'ZZ Quiet', summary: ':::gm\nZZHIDDEN only\n:::' })
  const campaignId = (await getRecord(page, 'sessions', s1.id))!.campaignId as string
  const hero = pageRow(world.id, 'zz-print-hero', { type: 'pc', name: 'ZZ Hero', campaignId, summary: hiding('Sworn to') })
  await putBack(page, 'entities', [vexis, shown, secretOnly, hero].map((r) => [r.id, r] as [string, Row]))
  const campaignWas = await patchRecord(page, 'campaigns', campaignId, { visibility: 'players' })
  const before = await patchRecord(page, 'sessions', s1.id, {
    visibility: 'players',
    playedAt: 1,
    recap: 'They crossed the river.',
    entityIds: [shown.id, secretOnly.id],
    highlights: [
      { id: 'h1', kind: 'quote', text: hiding('I met'), who: '[[ZZHIDDEN Lord Vexis|the Stranger]]' },
      { id: 'h2', kind: 'award', text: hiding('Duped by'), who: '[[ZZHIDDEN Lord Vexis|the Stranger]]' },
      { id: 'h3', kind: 'award', text: 'Twice duped', who: '[[ZZHIDDEN Lord Vexis|the Stranger]]' },
      { id: 'h4', kind: 'moment', text: hiding('A walk with') },
    ],
  })
  const paper = page.locator('article')
  try {
    await open(page, `/w/${world.slug}/print/s/${s1.id}?copy=players`)
    for (const words of ['I met the Stranger', 'Duped by the Stranger', 'A walk with the Stranger', '— the Stranger', 'ZZ Shown · Friend of the Stranger', 'ZZ Quiet']) await expect(paper).toContainText(words)
    expect(await page.locator('body').innerText()).not.toMatch(/ZZHIDDEN|\[\[|:::/)
    // The GM's own copy is as it was: their own words, whole.
    await open(page, `/w/${world.slug}/print/s/${s1.id}`)
    await expect(paper).toContainText('ZZHIDDEN passage')
    for (const kind of ['c', 'k']) {
      await open(page, `/w/${world.slug}/print/${kind}/${campaignId}?copy=players`)
      for (const words of ['I met the Stranger', 'Duped by the Stranger', 'A walk with the Stranger']) await expect(paper).toContainText(words)
      expect(await page.locator('body').innerText()).not.toMatch(/ZZHIDDEN|\[\[|:::/)
    }
    await expect(paper).toContainText('Sworn to the Stranger')
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
    await putBack(page, 'campaigns', [[campaignId, campaignWas]])
    await putBack(page, 'entities', [vexis, shown, secretOnly, hero].map((r) => [r.id, null] as [string, null]))
  }
})

test('the players’ printed copy of a page, a table and a story leaves out what is hidden in a summary, a detail or a line; the GM’s own copy keeps it', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const vexis = pageRow(world.id, 'zz-print-vexis', { name: 'ZZHIDDEN Lord Vexis', visibility: 'gm' })
  const shown = pageRow(world.id, 'zz-print-shown', { name: 'ZZ Shown', summary: hiding('Friend of'), body: 'Hello body', fields: [{ key: 'Job', value: hiding('Clerk to') }, { key: 'Quiet', value: ':::gm\nZZHIDDEN value\n:::' }] })
  const table = pageRow(world.id, 'zz-print-table', { type: 'table', name: 'ZZ Table', entries: ['A visit from [[ZZHIDDEN Lord Vexis|the Stranger]]', 'Rain'] })
  const story = pageRow(world.id, 'zz-print-story', { type: 'custom', customType: 'story', name: 'ZZ Story', summary: hiding('The tale of') })
  const all = [vexis, shown, table, story]
  await putBack(page, 'entities', all.map((r) => [r.id, r] as [string, Row]))
  const paper = page.locator('article')
  try {
    for (const [at, words] of [[`e/${shown.id}`, ['Hello body', 'Friend of the Stranger', 'Clerk to the Stranger']], [`e/${table.id}`, ['A visit from the Stranger', 'Rain']], [`b/${story.id}`, ['The tale of the Stranger']]] as const) {
      await open(page, `/w/${world.slug}/print/${at}?copy=players`)
      for (const w of words) await expect(paper).toContainText(w)
      expect(await page.locator('body').innerText()).not.toMatch(/ZZHIDDEN|\[\[|:::/)
      await expect(paper).not.toContainText('Quiet')
    }
    await open(page, `/w/${world.slug}/print/e/${shown.id}`)
    await expect(paper).toContainText('ZZHIDDEN value')
    await expect(paper).toContainText('Friend of [[ZZHIDDEN Lord Vexis|the Stranger]]')
  } finally {
    await putBack(page, 'entities', all.map((r) => [r.id, null] as [string, null]))
  }
})

test('a new world’s empty panels have a heading, say what they are for and lead to where it is made (SESSION-7)', async ({ page, world }) => {
  const id = 'e0000000-0000-4000-8000-0000000e3b70'
  await open(page, `/w/${world.slug}`)
  const now = Date.now()
  const base = await getRecord(page, 'sessions', world.session(1).id)
  await putRows(page, 'worlds', [{ id, name: 'ZZ Bare World', description: '', createdAt: now, updatedAt: now } as Row])
  await putRows(page, 'campaigns', [{ id: `${id}-c`, worldId: id, name: 'ZZ Bare Game', system: 'Call of Cthulhu', description: '', visibility: 'gm', createdAt: now, updatedAt: now } as Row])
  await putRows(page, 'sessions', [{ id: `${id}-s`, worldId: id, campaignId: `${id}-c`, number: 1, title: 'ZZ First', date: '', notes: '', recap: '', visibility: 'gm', entityIds: [], recordings: [], startedAt: now, createdAt: now, updatedAt: now } as Row])
  expect(base).toBeTruthy()
  try {
    await view(page, 'panels')
    await open(page, `/w/${id}/s/${id}-s/lectern?at=lectern-party`)
    const party = page.locator('#lectern-party')
    await expect(party.getByRole('heading', { name: /The party/ })).toBeVisible()
    await expect(party.getByRole('link', { name: 'the campaign’s page' })).toHaveAttribute('href', /\/c\//)
    await view(page, 'tonight')
    await open(page, `/w/${id}/s/${id}-s/lectern?at=lectern-clocks`)
    const drawer = page.getByRole('dialog', { name: 'Progress clocks' })
    await expect(drawer).toContainText('No clocks running.')
    await expect(drawer.locator('p').getByRole('link', { name: 'Progress clocks' })).toHaveAttribute('href', /\/clocks$/)
  } finally {
    await putBack(page, 'sessions', [[`${id}-s`, null]])
    await putBack(page, 'campaigns', [[`${id}-c`, null]])
    await putBack(page, 'worlds', [[id, null]])
    await page.evaluate(() => localStorage.setItem('lectern.view', 'panels'))
  }
})

test('the fight says truly where a player character’s hit points are kept: their page only when it has an HP detail players see (SESSION-4)', async ({ page, world }) => {
  const s1 = world.session(1)
  const tibbet = world.page('Tibbet Marlowe')
  const varra = world.dump.entities.find((e) => e.type === 'pc' && e.id !== tibbet.id)!
  await open(page, `/w/${world.slug}`)
  const pc = (e: { id: string; name: string }, init: number) => ({ id: `zz-${e.id}`, name: e.name, side: 'pc', entityId: e.id, init, hp: 9, maxHp: 9, conditions: [] })
  const before = await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now(), lectern: { sceneText: '', presentIds: [], rolls: [], combat: { round: 1, combatants: [pc(tibbet, 12), pc(varra, 8)] } } })
  const pageBefore = await getRecord(page, 'entities', tibbet.id)
  try {
    await view(page, 'panels')
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern?at=fight`)
    const fight = page.locator('#lectern-initiative')
    // The example world's characters keep HP in a GM-only line: the fight's numbers stay with the fight, and it says so.
    await expect(fight.locator('.hp-here')).toContainText('kept in this fight only')
    await expect(fight).not.toContainText('is the same number as on their page')
    // With an HP detail players can see, it is one number, and only the other one is named.
    await patchRecord(page, 'entities', tibbet.id, { fields: [...(pageBefore!.fields as Row[]), { key: 'HP', value: '9' }] })
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern?at=fight`)
    await expect(fight).toContainText('same number as on their page')
    await expect(fight.locator('.hp-here')).toContainText(varra.name)
    await expect(fight.locator('.hp-here')).not.toContainText('Tibbet')
  } finally {
    await putBack(page, 'entities', [[tibbet.id, pageBefore]])
    await putBack(page, 'sessions', [[s1.id, before]])
  }
})

test('one very long word in a note stays inside Tonight, and the page never slides sideways (SESSION-41)', async ({ page, world }) => {
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}`)
  const before = await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now(), happened: `- 19:02 https://example.com/${'averylongaddress'.repeat(16)}` })
  try {
    await view(page, 'tonight')
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
    await expect(page.getByRole('region', { name: 'So far tonight' })).toContainText('averylongaddress')
    expect(await tooWide(page)).toBeLessThanOrEqual(0)
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
    await page.evaluate(() => localStorage.setItem('lectern.view', 'panels'))
  }
})
