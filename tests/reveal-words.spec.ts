import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { withoutEmptyHeadings } from '../src/emptyHeadings'
import { countedDice, parseCall, readCallDice } from '../src/rollCall'
import { handMarked, markedWords } from '../src/revealWords'
import { startPage } from '../src/startHere'

/**
 * What a reveal says before anything goes out, and what readers then get (the owner's answers to the
 * check before publishing: digest 1 question 4, digest 2 question 3, digest 3 question 2, and what the
 * review of the repairs left open):
 *  - the review shows the actual words, and warns of “GM:” and “[!secret]” typed by hand;
 *  - a second campaign shown asks first, a first one doesn't;
 *  - “Players know” asks when the words name a GM-only page: on a relationship, on a step or a clock of a
 *    page revealed to some players only, and when a note players already have is rewritten;
 *  - a page of a campaign still GM only is said to be on the public link, in the review and beside the link;
 *  - the words a roll is called with never hold the number to beat, unless it is a pool's;
 *  - a heading with nothing under it reaches no reader; “Start reading here” names only a page they have.
 * Every test plants a secret name and looks for it. Each puts back what it changed.
 */

const SECRET = 'Malvra Undertow'
const MARK = 'the ferryman is her brother'
const T = 1_700_000_000_000
const row = (worldId: string, id: string, more: Record<string, unknown>): Row =>
  ({ id, worldId, type: 'npc', name: id, summary: '', body: '', gmNotes: '', visibility: 'gm', tags: [], fields: [], createdAt: T, updatedAt: T, ...more }) as unknown as Row
const plant = (page: Page, rows: Row[]) => putBack(page, 'entities', rows.map((r) => [r.id, r] as [string, Row]))
const clear = (page: Page, ...ids: string[]) => putBack(page, 'entities', ids.map((id) => [id, null] as [string, null]))
const campaign = (worldId: string, id: string, name: string, visibility: string) => ({ id, worldId, name, description: '', system: 'Any', status: 'planning', visibility, createdAt: T }) as unknown as Row

// ---------- the sums, without a browser ----------

test('a heading with nothing under it goes, a heading with something stays, and the rest is untouched', () => {
  expect(withoutEmptyHeadings('## Look\n\n## Rumours\n\nShe sold the bell.\n\n## Secrets\n')).not.toMatch(/Look|Secrets/)
  expect(withoutEmptyHeadings('## Look\n\n## Rumours\n\nShe sold the bell.')).toContain('## Rumours\n\nShe sold the bell.')
  // One over a smaller heading that has words stays; one over only empty ones goes with them.
  expect(withoutEmptyHeadings('# People\n\n## Kin\n\nA sister.')).toBe('# People\n\n## Kin\n\nA sister.')
  expect(withoutEmptyHeadings('# People\n\n## Kin\n\n## Foes\n').trim()).toBe('')
  // A hash inside code is no heading.
  expect(withoutEmptyHeadings('```\n# not a heading\n```')).toBe('```\n# not a heading\n```')
  expect(withoutEmptyHeadings('No headings here.')).toBe('No headings here.')
})

test('lines marked as secret by hand are found, and ordinary words are not', () => {
  expect(handMarked([`A quiet man.\n**GM:** ${MARK}`])).toHaveLength(1)
  expect(handMarked([`> [!secret] ${MARK}`])).toHaveLength(1)
  expect(handMarked([`He nods (GM only: ${MARK}).`])).toHaveLength(1)
  expect(handMarked([`gm notes: ${MARK}`])).toHaveLength(1)
  // One in a real GM-only passage is hidden already.
  expect(handMarked([`:::gm\nGM: ${MARK}\n:::`])).toEqual([])
  // The app's own mark, typed where it is no mark (S2): in the middle of a line, or with no space after it.
  for (const line of [`Pours ale :::gm ${MARK}:::`, `Pours ale. ::: GM ${MARK} :::`, `He nods :::for Wren: ${MARK}:::`, `- :::gm ${MARK}`, `::gm ${MARK}`, `:::gmonly ${MARK}`]) expect(handMarked([line]), line).toEqual([line])
  expect(handMarked([`:::gm ${MARK}:::`, `:::for Wren\n${MARK}\n:::`, 'Ratio 2::1, format ::: done, C::format.'])).toEqual([])
  expect(handMarked(['The gm rolled well. The OGM: a clerk. Ask the DM about it.'])).toEqual([])
  // Where a sentence starts, a bracket or a dash, in the middle of a line too.
  for (const line of [`He sells eels. GM: ${MARK}`, `He sells eels - DM only: ${MARK}`, `- **GM only**: ${MARK}`, `| Trade | GM: ${MARK} |`, `“Eels!” GM: ${MARK}`]) expect(handMarked([line]), line).toHaveLength(1)
  // A guide that talks about GM notes marks nothing (the example's own Start Here once set the warning off).
  expect(handMarked(['Some passages sit in a box headed **Warded · GM only**: players never see them.', 'His mimicry is a gift to the GM: he can repeat any voice.'])).toEqual([])
  // Quoted as plain words.
  expect(markedWords(handMarked([`> - **GM:** the *ferryman* is [[Hob|her brother]]`]), false)).toContain('“GM: the ferryman is her brother”')
})

test('the number to beat comes out of the dice, so players are only told it when the GM says so (N3)', () => {
  expect(readCallDice('2d20kh1>=15', undefined, 'D&D 5e')).toEqual({ dice: '2d20kh1', dc: 15, way: undefined })
  expect(readCallDice('d20>14', undefined, 'D&D 5e')).toEqual({ dice: 'd20', dc: 15, way: undefined })
  expect(readCallDice('2d100kl1<=45', undefined, 'Any')).toEqual({ dice: '2d100kl1', dc: 45, way: 'under' })
  expect(readCallDice('d100<45', undefined, 'Any')).toEqual({ dice: 'd100', dc: 44, way: 'under' })
  expect(readCallDice('d20>=15+2', undefined, 'Any')).toEqual({ dice: 'd20+2', dc: 15, way: undefined })
  expect(parseCall('@all roll perception 2d20kh1 >= 15', [], 'D&D 5e')).toMatchObject({ label: 'Perception', dice: '2d20kh1', dc: 15 })
  // A pool's number is how each die counts: it stays, and the panel says so (not where it is the game's own way).
  expect(readCallDice('6d6>=5', undefined, 'Any')).toMatchObject({ dice: '6d6>=5', way: 'asIs' })
  expect(countedDice('6d6>=5', 'Any')).toBe(true)
  expect(countedDice('2d20kh1', 'Any')).toBe(false)
  expect(countedDice('4d10>=6', 'Vampire: The Masquerade')).toBe(false)
})

test('of two pages picked to start with, the newer stands', () => {
  expect(startPage([{ id: 'a', startHere: 5 }, { id: 'b', startHere: 9 }, { id: 'c' }])?.id).toBe('b')
  expect(startPage([{ id: 'c' }])).toBeUndefined()
})

// ---------- the review ----------

test('a reveal shows the actual words that go out, not the ones that stay, and warns of “GM:” typed by hand', async ({ page, world }) => {
  await page.goto('/')
  await plant(page, [
    row(world.id, 'rw-secret', { name: SECRET }),
    row(world.id, 'rw-page', {
      name: 'Tolly of the Reeds',
      summary: 'Sells eels and news.',
      body: `He mends nets by the weir.\n\nGM: ${MARK}\n\n## Rumours\n\n:::gm\nHIDDENPASSAGE he drowned a man\n:::`,
      fields: [{ key: 'Trade', value: 'Eels' }, { key: 'Debt', value: 'HIDDENDETAIL', gm: true }],
      gmNotes: 'HIDDENNOTES',
    }),
  ])
  try {
    await open(page, `/w/${world.slug}/p/rw-page`)
    await page.locator('.vis-control').first().click()
    const review = page.getByRole('dialog')
    const words = review.locator('.goes-words')
    // Every word that goes out is there to read, without another press.
    await expect(words.filter({ hasText: 'Sells eels and news.' })).toBeVisible()
    await expect(words.filter({ hasText: 'He mends nets by the weir.' })).toBeVisible()
    await expect(words.filter({ hasText: 'Trade: Eels' })).toBeVisible()
    await expect(review).not.toContainText(/HIDDENPASSAGE|HIDDENDETAIL|HIDDENNOTES/)
    // “Rumours” has nothing under it once the passage is out, so it doesn't go.
    await expect(words.getByText('Rumours')).toHaveCount(0)
    const warn = review.locator('.secret-names')
    await expect(warn).toContainText(MARK)
    await expect(warn).toContainText('which hides nothing here, so players will read it')
    // A line can be folded away.
    await review.locator('details.goes > summary').first().click()
    await expect(words.filter({ hasText: 'He mends nets by the weir.' })).toHaveCount(0)
    await review.getByRole('button', { name: 'Reveal to players' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', 'rw-page'))!.visibility).toBe('players')
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/rw-page`)
    await expect(page.locator('main')).toContainText('He mends nets by the weir.')
    await expect(page.locator('main')).not.toContainText(/HIDDEN(PASSAGE|DETAIL|NOTES)|Rumours/)
  } finally {
    await clear(page, 'rw-page', 'rw-secret')
  }
})

test('a “:::gm” typed in the middle of a line is quoted in the review, which says where it has to stand (S2)', async ({ page, world }) => {
  await page.goto('/')
  await plant(page, [row(world.id, 'rw-mid', { name: 'Ale Jen', summary: `Pours ale :::gm ${MARK}:::`, body: 'She hums.' })])
  try {
    await open(page, `/w/${world.slug}/p/rw-mid`)
    await page.locator('.vis-control').first().click()
    const warn = page.getByRole('dialog').locator('.secret-names')
    await expect(warn).toContainText(`“Pours ale :::gm ${MARK}:::”`)
    await expect(warn).toContainText('only at the start of a line')
  } finally {
    await clear(page, 'rw-mid')
  }
})

const inView = (page: Page, el: ReturnType<Page['locator']>) => el.evaluate((x) => { const r = x.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth })

test('six long pages on a small laptop and a phone: the warnings are on the screen first, the buttons always in view, and cut words say how many there are', async ({ page, world }) => {
  await page.goto('/')
  const body = `She keeps [[${SECRET}]] in the loft.\n\nGM: ${MARK}\n\n${Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of a long account of the weir and its keepers.`).join('\n\n')}`
  const ids = [1, 2, 3, 4, 5, 6].map((n) => `rw-long-${n}`)
  await plant(page, [row(world.id, 'rw-secret', { name: SECRET }), ...ids.map((id, i) => row(world.id, id, { name: `Aaa ${i + 1} the Keeper of the Very Long Northern Weir`, summary: 'Keeps the weir.', body, fields: [{ key: 'Trade', value: 'Eels' }] }))])
  // (the world shared, so its settings have “What players will see”: the table's own reveal asks through the same box)
  try {
    for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size)
      await open(page, `/w/${world.slug}/npcs?view=table&q=Aaa`)
      await page.getByPlaceholder(/^Filter/).first().fill('Aaa ')
      for (let i = 1; i <= 6; i++) await page.getByRole('checkbox', { name: new RegExp(`Aaa ${i} the`) }).check()
      await page.getByRole('button', { name: /^Reveal/ }).first().click()
      const review = page.getByRole('dialog')
      const warn = review.locator('.secret-names')
      const reveal = review.getByRole('button', { name: /^Reveal/ }).last()
      await expect(warn).toContainText(SECRET)
      await expect(warn).toContainText(MARK)
      expect(await inView(page, warn), 'the warning').toBe(true)
      expect(await inView(page, reveal), 'the button').toBe(true)
      // The words come after it, scroll between the title and the buttons, and say when there are more.
      await review.locator('summary').first().click()
      await expect(review.locator('.goes-count').first()).toHaveText(/^\d{3} words in all\. Scroll to read them\.$/)
      await expect(review.locator('.goes-words').first()).toHaveClass(/more-below/)
      await review.locator('.goes-words').first().evaluate((el) => el.scrollTo(0, el.scrollHeight))
      await expect(review.locator('.goes-words').first()).not.toHaveClass(/more-below/)
      await review.locator('.review-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight))
      expect(await inView(page, reveal), 'the button, once scrolled').toBe(true)
      expect(await review.evaluate((el) => el.scrollHeight - el.clientHeight), 'the box itself never scrolls').toBeLessThanOrEqual(1)
      await review.getByRole('button', { name: 'Cancel' }).click()
    }
  } finally {
    await clear(page, 'rw-secret', ...ids)
  }
})

test('a warning too long for the window holds the reveal back until its end has been on the screen; a short text has no count', async ({ page, world }) => {
  await page.goto('/')
  const hidden = Array.from({ length: 60 }, (_, i) => `${SECRET} the ${i + 1}th of her name`)
  await plant(page, [...hidden.map((name, i) => row(world.id, `rw-hid-${i}`, { name })), row(world.id, 'rw-names', { name: 'The Roll of Names', body: hidden.map((n) => `[[${n}]]`).join(', ') }), row(world.id, 'rw-short', { name: 'A short page', body: 'One line.' })])
  try {
    await page.setViewportSize({ width: 740, height: 360 })
    await open(page, `/w/${world.slug}/p/rw-names`)
    await page.locator('.vis-control').first().click()
    const review = page.getByRole('dialog')
    const reveal = review.getByRole('button', { name: 'Reveal to players' })
    await expect(review.locator('.review-hold')).toBeVisible()
    await expect(reveal).toHaveAttribute('aria-disabled', 'true')
    await reveal.click({ force: true })
    await page.keyboard.press('Enter')
    await expect(review).toBeVisible()
    expect((await getRecord(page, 'entities', 'rw-names'))!.visibility).toBe('gm')
    // The arrow keys read on, and the button wakes at the warning's end.
    await review.locator('.review-scroll').focus()
    await expect.poll(async () => (await page.keyboard.press('PageDown'), reveal.getAttribute('aria-disabled')), { timeout: 15_000 }).toBeNull()
    await expect(review.locator('.review-hold')).toHaveCount(0)
    await reveal.click()
    await expect.poll(async () => (await getRecord(page, 'entities', 'rw-names'))!.visibility).toBe('players')
    await open(page, `/w/${world.slug}/p/rw-short`)
    await page.locator('.vis-control').first().click()
    await expect(review.locator('.goes-words').first()).toContainText('One line.')
    await expect(review.locator('.goes-count')).toHaveCount(0)
    await expect(review.locator('.more-below .goes-words, .goes-words.more-below')).toHaveCount(0)
  } finally {
    await clear(page, 'rw-names', 'rw-short', ...hidden.map((_, i) => `rw-hid-${i}`))
  }
})

test('the GM still sees a heading with nothing under it, on the page and in the editor', async ({ page, world }) => {
  await page.goto('/')
  await plant(page, [row(world.id, 'rw-bare', { name: 'The Bare Tavern', visibility: 'players', body: '## Rumours\n\n## Staff\n\nOne cook.' })])
  try {
    await open(page, `/w/${world.slug}/p/rw-bare`)
    await expect(page.locator('main').getByRole('heading', { name: 'Rumours' })).toBeVisible()
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/rw-bare`)
    await expect(page.locator('main').getByRole('heading', { name: 'Staff' })).toBeVisible()
    await expect(page.locator('main').getByRole('heading', { name: 'Rumours' })).toHaveCount(0)
  } finally {
    await clear(page, 'rw-bare')
  }
})

// ---------- a second campaign ----------

test('showing the first campaign is one press; a second one asks first, and a no keeps it GM only', async ({ page, world }) => {
  const mine = world.dump.campaigns.filter((c) => (c as unknown as { worldId: string }).worldId === world.id) as unknown as Row[]
  await page.goto('/')
  await putBack(page, 'campaigns', [['rw-second', campaign(world.id, 'rw-second', 'The Drowned Bells', 'gm')]])
  const toggle = () => page.locator('.campaign-settings').getByRole('button', { name: /GM only|Players can see/ }).first()
  try {
    await open(page, `/w/${world.slug}/c/rw-second`)
    await page.locator('.campaign-settings > summary').click()
    await toggle().click()
    const ask = page.getByRole('dialog', { name: 'Let players see “The Drowned Bells” too?' })
    await expect(ask).toContainText('each player gets only the pages and sessions of the campaign their own character plays in')
    await ask.getByRole('button', { name: 'Keep it GM only' }).click()
    await expect(ask).toHaveCount(0)
    expect((await getRecord(page, 'campaigns', 'rw-second'))!.visibility).toBe('gm')
    await toggle().click()
    await ask.getByRole('button', { name: 'Let players see it' }).click()
    await expect.poll(async () => (await getRecord(page, 'campaigns', 'rw-second'))!.visibility ?? 'players').toBe('players')

    // With no other campaign shown, it is one press.
    for (const c of mine) await patchRecord(page, 'campaigns', c.id, { visibility: 'gm' })
    await patchRecord(page, 'campaigns', 'rw-second', { visibility: 'gm' })
    await open(page, `/w/${world.slug}/c/rw-second`)
    await page.locator('.campaign-settings > summary').click()
    await toggle().click()
    await expect.poll(async () => (await getRecord(page, 'campaigns', 'rw-second'))!.visibility ?? 'players').toBe('players')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  } finally {
    await putBack(page, 'campaigns', [['rw-second', null], ...mine.map((c) => [c.id, c] as [string, Row])])
  }
})

test('a page of a campaign still GM only: the review and the place of the public link both say the link shows it (LEAKS-1)', async ({ page, world }) => {
  await page.goto('/')
  await putBack(page, 'campaigns', [['rw-second', campaign(world.id, 'rw-second', 'The Drowned Bells', 'gm')]])
  await plant(page, [row(world.id, 'rw-camp', { name: 'The Bell Warden', campaignId: 'rw-second' })])
  try {
    await open(page, `/w/${world.slug}/p/rw-camp`)
    await page.locator('.vis-control').first().click()
    const review = page.getByRole('dialog')
    await expect(review.locator('.secret-names')).toContainText('This page belongs to “The Drowned Bells”, which is still GM only. A player gets it only with a character in it, but anyone who opens the public wiki link, or the world saved as one web page, can read it right away.')
    await review.getByRole('button', { name: 'Reveal to players' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', 'rw-camp'))!.visibility).toBe('players')
    // The saved web page goes by the same rule, and says so where it is made.
    await open(page, `/w/${world.slug}/settings?tab=data&at=one-file`)
    await expect(page.locator('.hidden-campaign-shown')).toContainText('“The Drowned Bells” is still GM only, but this copy shows the page of it you’ve revealed: “The Bell Warden”.')
  } finally {
    await clear(page, 'rw-camp')
    await putBack(page, 'campaigns', [['rw-second', null]])
  }
})

// ---------- “Players know” ----------

test('“Players know” on a relationship asks when its note names a GM-only page; a no keeps it GM only', async ({ page, world }) => {
  await page.goto('/')
  await plant(page, [
    row(world.id, 'rw-secret', { name: SECRET }),
    row(world.id, 'rw-b', { name: 'Hob Fenner', visibility: 'players' }),
    row(world.id, 'rw-a', { name: 'Tolly of the Reeds', visibility: 'players', relations: [{ id: 'r1', to: 'rw-b', kind: 'owes money to', note: `since ${SECRET} came` }, { id: 'r2', to: 'rw-b', kind: 'cousin of', note: 'on his mother’s side' }] }),
  ])
  const known = async (i: number) => ((await getRecord(page, 'entities', 'rw-a'))!.relations as { known?: boolean }[])[i].known
  try {
    await open(page, `/w/${world.slug}/p/rw-a`)
    const tick = (text: string) => page.locator('.relation-list li').filter({ hasText: text }).getByLabel('Players know')
    await tick('owes money to').click()
    const ask = page.getByRole('dialog', { name: 'Let players know this?' })
    await expect(ask).toContainText(SECRET)
    await expect(ask).toContainText('once they can see both pages')
    await ask.getByRole('button', { name: 'Keep it GM only' }).click()
    await expect(ask).toHaveCount(0)
    expect(await known(0)).toBeFalsy()
    // One that names nobody hidden is one press.
    await tick('cousin of').click()
    await expect.poll(() => known(1)).toBe(true)
    await expect(ask).toHaveCount(0)
    // The same on a new one: a no adds it for the GM only.
    await page.locator('[data-add-relation]').click()
    const form = page.locator('.add-relation')
    await form.getByRole('combobox').first().fill('fears')
    await form.getByLabel('Players know').check()
    await form.getByPlaceholder(/note/i).fill(`because of ${SECRET}`)
    await form.getByPlaceholder('Who? Type a name…').fill('Hob Fen')
    await page.getByRole('option', { name: /Hob Fenner/ }).click()
    await form.getByRole('button', { name: 'Add', exact: true }).click()
    await ask.getByRole('button', { name: 'Keep it GM only' }).click()
    await expect.poll(() => known(2)).toBeUndefined()
    await expect(page.locator('.relation-list li')).toHaveCount(3)
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/p/rw-a`)
    await expect(page.locator('main')).toContainText('cousin of')
    await expect(page.locator('body')).not.toContainText(SECRET)
  } finally {
    await clear(page, 'rw-a', 'rw-b', 'rw-secret')
  }
})

test('a step and a clock on a page revealed only to some players ask about a hidden name, and not about the page’s own (N1)', async ({ page, world }) => {
  await page.goto('/')
  await plant(page, [
    row(world.id, 'rw-secret', { name: SECRET }),
    row(world.id, 'rw-quest', {
      type: 'quest',
      name: 'The Missing Caravan',
      revealedTo: ['u-sam'],
      objectives: [{ id: 'o1', text: `Ask ${SECRET}`, done: false }, { id: 'o2', text: 'Find the Missing Caravan', done: false }],
      clocks: [{ id: 'k1', name: `${SECRET} wakes`, segments: 4, filled: 1 }],
    }),
  ])
  const quest = async () => (await getRecord(page, 'entities', 'rw-quest')) as unknown as { objectives: { known?: boolean }[]; clocks: { known?: boolean }[] }
  try {
    await open(page, `/w/${world.slug}/p/rw-quest`)
    const step = (text: string) => page.locator('.objective-list li').filter({ hasText: text }).locator('button').first()
    await step(`Ask ${SECRET}`).click()
    const ask = page.getByRole('dialog', { name: 'Let players know this?' })
    await expect(ask).toContainText(`the players this page is revealed to would read it: ${SECRET}`)
    await ask.getByRole('button', { name: 'Keep it GM only' }).click()
    await step('Find the Missing Caravan').click()
    await expect.poll(async () => (await quest()).objectives[1].known).toBe(true)
    await expect(ask).toHaveCount(0)
    expect((await quest()).objectives[0].known).toBeFalsy()
    await page.locator('.clock-row').filter({ hasText: SECRET }).getByLabel('Players know').click()
    await expect(ask).toContainText(SECRET)
    await ask.getByRole('button', { name: 'Keep it GM only' }).click()
    expect((await quest()).clocks[0].known).toBeFalsy()
    // A page nobody has yet asks nothing: it is read whole when it is revealed.
    await patchRecord(page, 'entities', 'rw-quest', { revealedTo: [] })
    await open(page, `/w/${world.slug}/p/rw-quest`)
    await step(`Ask ${SECRET}`).click()
    await expect.poll(async () => (await quest()).objectives[0].known).toBe(true)
    await expect(ask).toHaveCount(0)
  } finally {
    await clear(page, 'rw-quest', 'rw-secret')
  }
})

test('rewriting a reputation note players already have asks when the new words name a GM-only page; a no keeps the words for the GM', async ({ page, world }) => {
  const id = `rep-party-${world.id}`
  await page.goto('/')
  await plant(page, [row(world.id, 'rw-secret', { name: SECRET })])
  await putBack(page, 'reputation', [[id, { id, worldId: world.id, of: 'party', reach: 1, lean: 0, notes: [{ id: 'n1', place: 'Cinderford', text: 'Owes us', known: true }], history: [], createdAt: 1, updatedAt: 1 } as unknown as Row]])
  const note = async () => ((await getRecord(page, 'reputation', id)) as unknown as { notes: { text: string; known?: boolean }[] }).notes[0]
  try {
    await open(page, `/w/${world.slug}/reputation`)
    const box = page.getByLabel('How Cinderford sees the party')
    // Words that name nobody hidden are simply saved as the box is left.
    await box.fill('Owes us a boat')
    await box.blur()
    await expect.poll(async () => (await note()).text).toBe('Owes us a boat')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await box.fill(`Owes us since ${SECRET} fled`)
    await box.blur()
    const ask = page.getByRole('dialog', { name: 'Players can read this note. Let them know this too?' })
    await expect(ask).toContainText(SECRET)
    // Not a word of it has gone out while the question is up.
    expect((await note()).text).toBe('Owes us a boat')
    await ask.getByRole('button', { name: 'Keep it GM only' }).click()
    await expect.poll(note).toMatchObject({ text: `Owes us since ${SECRET} fled` })
    expect((await note()).known).toBeFalsy()
  } finally {
    await putBack(page, 'reputation', [[id, null]])
    await clear(page, 'rw-secret')
  }
})

test('a kept reveal date asks again when a detail or a “GM:” line written since gives something away (digest 1, G)', async ({ page, world }) => {
  await page.goto('/')
  await plant(page, [row(world.id, 'rw-dated', { name: 'The Reed Inn', revealAt: Date.now() + 40 * 86_400_000, body: 'A low house on stilts.' })])
  try {
    await open(page, `/w/${world.slug}/p/rw-dated?edit=1`)
    await page.getByPlaceholder('One line shown in lists and on map pins').fill(`GM: ${MARK}`)
    await page.getByRole('button', { name: 'Save', exact: true }).first().click()
    const review = page.getByRole('dialog')
    await expect(review).toContainText('This page already reveals itself then')
    await expect(review.locator('.secret-names')).toContainText(MARK)
    await review.getByRole('button', { name: 'Save, and take the date off' }).click()
    await expect.poll(async () => (await getRecord(page, 'entities', 'rw-dated'))!.revealAt).toBeUndefined()
  } finally {
    await clear(page, 'rw-dated')
  }
})

// ---------- the wiki ----------

test('“Start reading here” leads the wiki’s front page, and is never named once its page is hidden', async ({ page, world }) => {
  await offline(page)
  await page.goto('/')
  await plant(page, [row(world.id, 'rw-open', { name: 'A Guide for Strangers', type: 'lore', visibility: 'players', summary: 'What everyone here knows.' }), row(world.id, 'rw-secret', { name: SECRET })])
  let copy: Awaited<ReturnType<typeof makePlayerCopy>> | undefined
  try {
    await open(page, `/w/${world.slug}/settings?tab=data&at=start-here`)
    const pick = page.locator('.start-here-pick')
    // Only a page readers have can be picked.
    await pick.getByRole('combobox').fill(SECRET)
    await expect(page.getByRole('option', { name: new RegExp(SECRET) })).toHaveCount(0)
    await pick.getByRole('combobox').fill('A Guide for Str')
    await page.getByRole('option', { name: /A Guide for Strangers/ }).click()
    await expect(page.locator('.undo-toast')).toContainText('Readers start with “A Guide for Strangers”.')
    await expect.poll(async () => typeof (await getRecord(page, 'entities', 'rw-open'))!.startHere).toBe('number')
    // Nothing of it is on the world, whose own words go to everyone.
    expect(JSON.stringify(await getRecord(page, 'worlds', world.id))).not.toContain('rw-open')

    // The wiki copy, as the server sends it: the page with its mark.
    copy = await makePlayerCopy(page, world, 'wiki')
    await plant(page, [{ ...(await getRecord(page, 'entities', 'rw-open'))!, id: 'rw-open@testcopy', worldId: copy.id, relations: [{ id: 'r1', to: 'rw-tied@testcopy', kind: 'about', known: true }] } as Row, row(copy.id, 'rw-tied@testcopy', { name: 'The First Ferry', visibility: 'players' })])
    await page.goto(`/w/${copy.id}`)
    const start = page.locator('.wiki-start')
    await expect(start).toContainText('A Guide for Strangers')
    await expect(start).toContainText('What everyone here knows.')
    // Browse lists the stories and who is tied to whom.
    await expect(page.locator('.wiki-cards').getByRole('link', { name: /^Relationships/ })).toBeVisible()
    await expect(page.locator('.wiki-cards').getByRole('link', { name: /^Stories/ })).toBeVisible()
    await start.click()
    await expect(page.getByRole('heading', { level: 1, name: /A Guide for Strangers/ })).toBeVisible()
    // Hidden, the page doesn't come, and its mark with it.
    await clear(page, 'rw-open@testcopy')
    await page.goto(`/w/${copy.id}`)
    await expect(page.locator('.wiki-cards')).toBeVisible()
    await expect(start).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('A Guide for Strangers')

    // The owner is told, where it is picked.
    await patchRecord(page, 'entities', 'rw-open', { visibility: 'gm' })
    await open(page, `/w/${world.slug}/settings?tab=data&at=start-here`)
    await expect(pick).toContainText('“A Guide for Strangers” is GM only now, so readers aren’t told about it.')
  } finally {
    await clear(page, 'rw-open', 'rw-secret', 'rw-open@testcopy', 'rw-tied@testcopy')
    await copy?.remove()
  }
})

test('a missing page on the wiki of a world with no game speaks of no GM (3.2)', async ({ page, world }) => {
  await offline(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'wiki')
  try {
    for (const hideGame of [false, true]) {
      await patchRecord(page, 'worlds', copy.id, { hideGame })
      if (hideGame) await putBack(page, 'campaigns', [['rw-wiki-camp', campaign(copy.id, 'rw-wiki-camp', 'Old tales', 'players')]])
      await page.goto(`/w/${copy.id}/p/no-such-page-here`)
      await expect(page.locator('.nothing-here')).toContainText('It may have been removed, or it hasn’t been made public.')
      await expect(page.locator('main')).not.toContainText('GM')
    }
  } finally {
    await putBack(page, 'campaigns', [['rw-wiki-camp', null]])
    await copy.remove()
  }
})
