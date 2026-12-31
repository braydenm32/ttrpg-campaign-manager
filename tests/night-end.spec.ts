import { expect, here, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { readDatabase } from './lib/world'
import { atTheTop, offTheTop } from '../src/planTop'

/**
 * How a night ends (the owner's question 20), on a laptop and a phone: every “Wrap up” brings up the two-minute
 * box once, and Finish leads on; a one-shot finishes and resets; “They met…” goes through the usual reveal review,
 * and what is kept from players stays kept; what happens in play leaves its line in What happened, for the GM alone;
 * “For next time…” on the Desk; and the one-line bars on a phone and in a fight. Each test puts back what it changed.
 */

type Sess = Row & { happened?: string; notes?: string; playedAt?: number; prep?: { strongStart?: string } }
type Page1 = Row & { visibility: string; name: string }
const toast = (page: Page) => page.locator('.undo-toast')
const undo = (page: Page) => toast(page).getByRole('button', { name: 'Undo' }).last().click()
const sess = async (page: Page, id: string) => (await getRecord(page, 'sessions', id)) as Sess
const boxOf = (page: Page) => page.getByRole('dialog', { name: 'Wrap up the night' })
const noLectern = { combat: { round: 0, combatants: [] }, rolls: [], presentIds: [], sceneText: '' }

type Dump = Record<'sessions' | 'worlds' | 'entities' | 'inventory', Row[]>
/** Everything a night can change, put back whole: rows made since go. */
async function keep(page: Page, world: { slug: string }) {
  await open(page, `/w/${world.slug}`)
  const stores = ['sessions', 'worlds', 'entities'] as const
  const before = (await readDatabase(page)) as unknown as Dump
  return async () => {
    const after = (await readDatabase(page)) as unknown as Dump
    for (const s of stores) {
      const was = new Map(before[s].map((r) => [r.id, r]))
      const changed: [string, Row | null][] = []
      for (const r of after[s]) if (JSON.stringify(r) !== JSON.stringify(was.get(r.id))) changed.push([r.id, was.get(r.id) ?? null])
      for (const r of before[s]) if (!after[s].some((x) => x.id === r.id)) changed.push([r.id, r])
      if (changed.length) await putBack(page, s, changed)
    }
  }
}
type W = { slug: string; id: string; session: (n: number) => { id: string } }
const playing = (page: Page, world: W, more: Record<string, unknown> = {}) =>
  patchRecord(page, 'sessions', world.session(1).id, { playedAt: undefined, startedAt: Date.now() - 60_000, happened: '- 19:12 ZZ They set out.', lectern: noLectern, ...more })

test('a line goes to the top of a plan, and comes off again whatever was written since', ({ device }) => {
  test.skip(device !== 'laptop', 'sums: the same on a phone')
  const plan = atTheTop('The old plan.', '- ZZ first')
  expect(plan.startsWith('- ZZ first')).toBe(true)
  expect(offTheTop(plan, '- ZZ first').trim()).toBe('The old plan.')
  expect(offTheTop(`${plan}\nMore.`, '- ZZ first')).toContain('The old plan.\nMore.')
  expect(offTheTop('Nothing of it.', '- ZZ first')).toBe('Nothing of it.')
})

test('every “Wrap up” brings the two-minute box up once; Finish leads to the next session, and its Undo closes the card (JOURNEYS-8, SESSION-30)', async ({ page, world, device, pageErrors }) => {
  test.setTimeout(150_000)
  const back = await keep(page, world)
  const s1 = world.session(1)
  const s2 = world.session(2)
  const w = `/w/${world.slug}`
  const box = boxOf(page)
  try {
    await playing(page, world)
    await patchRecord(page, 'sessions', s2.id, { notes: 'ZZ the old plan.', prep: { scenes: [], clues: [], encounters: [], strongStart: 'ZZ already opens so.' } })
    const comesUp = async (press: () => Promise<unknown>, path: string) => {
      await press()
      await expect(box).toBeVisible()
      await expect.poll(() => here(page)).toBe(path)
      expect((await sess(page, s1.id)).playedAt ?? null).toBeNull()
    }
    // The Desk, the campaign's page and the tab; the address gives the word up, so a reload brings nothing.
    await open(page, w)
    await comesUp(() => page.locator('.desk-strip [data-next="wrap"]').click(), `${w}/s/${s1.id}?end=1`)
    await page.reload()
    await expect(page.locator('#finish')).toBeVisible()
    await expect(box).toHaveCount(0)
    await open(page, `${w}/s/${s1.id}?tab=prep`)
    await comesUp(() => page.getByRole('navigation', { name: 'Session', exact: true }).getByRole('link', { name: 'Wrap up' }).click(), `${w}/s/${s1.id}?tab=notes`)
    await box.getByRole('button', { name: 'The whole checklist' }).click()
    await expect(page.locator('#finish')).toBeInViewport()
    // Every panel, in place.
    await open(page, `${w}/s/${s1.id}/lectern`)
    await comesUp(() => page.getByRole('button', { name: 'Wrap up' }).click(), `${w}/s/${s1.id}/lectern`)

    // Finish. The opening goes to the top of a plan that has its strong start.
    await box.getByLabel('Next time opens with').fill('ZZ a knock at the door')
    await box.getByRole('button', { name: 'Finish the night' }).click()
    const card = page.getByRole('dialog', { name: 'That’s #1 done' })
    await expect(card).toBeVisible()
    await expect.poll(async () => (await sess(page, s2.id)).notes).toMatch(/^- Next time opens with: ZZ a knock at the door\n[\s\S]*ZZ the old plan\./)
    await undo(page)
    await expect(card).toHaveCount(0)
    await expect.poll(async () => (await sess(page, s1.id)).playedAt ?? null).toBeNull()
    expect((await sess(page, s2.id)).notes).toBe('ZZ the old plan.')

    // Again, and on.
    await page.getByRole('button', { name: 'Wrap up' }).click()
    await box.getByRole('button', { name: 'Finish the night' }).click()
    await expect(card.getByRole('link', { name: 'Write the recap' })).toBeVisible()
    if (device === 'phone') expect((await card.getByRole('link', { name: 'Write the recap' }).boundingBox())!.height).toBeGreaterThanOrEqual(43.5)
    await card.getByRole('link', { name: 'Prepare #2' }).click()
    await expect.poll(() => here(page)).toBe(`${w}/s/${s2.id}?tab=prep`)
    await expect(card).toHaveCount(0)

    // A session not being played has no box, whatever the address says.
    await open(page, `${w}/s/${s1.id}?tab=notes&box=1`)
    await expect.poll(() => here(page)).toBe(`${w}/s/${s1.id}?tab=notes`)
    await expect(box).toHaveCount(0)
    expect(pageErrors).toEqual([])
  } finally {
    await back()
  }
})

test('a one-shot finishes and resets in one go, and a plan newer than the starting point can become it (SESSION-34, JOURNEYS-11)', async ({ page, world }) => {
  test.setTimeout(150_000)
  const back = await keep(page, world)
  const s1 = world.session(1)
  const w = `/w/${world.slug}`
  try {
    const w0 = (await getRecord(page, 'worlds', world.id))!
    await patchRecord(page, 'worlds', world.id, { gmScreen: { pages: [], rolls: [], ...((w0.gmScreen as object) ?? {}), oneShot: { on: true } } })
    // A starting point from before the plan. (Every session is unplayed, or it would hold a game.)
    const dump = (await readDatabase(page)) as unknown as Dump
    for (const s of dump.sessions.filter((s) => s.worldId === world.id)) await patchRecord(page, 'sessions', s.id, { playedAt: undefined, startedAt: undefined })
    await patchRecord(page, 'sessions', s1.id, { notes: 'ZZ first draft' })
    await open(page, `${w}/settings?at=oneshot`)
    await page.getByRole('button', { name: 'Save the world as it is now' }).click()
    await expect.poll(async () => !!(await getRecord(page, 'startingPoints', world.id)), { timeout: 60_000 }).toBe(true)
    await open(page, `${w}/s/${s1.id}?tab=prep`)
    await expect(page.locator('.new-start')).toHaveCount(0)
    await patchRecord(page, 'sessions', s1.id, { notes: 'ZZ second draft' })
    await open(page, `${w}/s/${s1.id}?tab=prep`)
    // Undo puts the one from before back, its pictures and all (they were read before the new one took its place: src/keptFiles.ts).
    const start = async () => (await getRecord(page, 'startingPoints', world.id)) as unknown as { savedAt: number; assets: unknown[] }
    const first = await start()
    expect(first.assets.length).toBeGreaterThan(0)
    await page.locator('.new-start').getByRole('button', { name: 'Make this the new starting point' }).click()
    await expect(toast(page)).toContainText('is the starting point')
    expect((await start()).savedAt).toBeGreaterThan(first.savedAt)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await start()).savedAt).toBe(first.savedAt)
    expect((await start()).assets.length).toBe(first.assets.length)
    await page.locator('.new-start').getByRole('button', { name: 'Make this the new starting point' }).click()
    await expect(toast(page)).toContainText('is the starting point')
    await expect(page.locator('.new-start')).toHaveCount(0)

    await playing(page, world)
    await open(page, `${w}/s/${s1.id}/lectern`)
    await page.getByRole('button', { name: 'Wrap up' }).click()
    await boxOf(page).getByRole('button', { name: 'Finish and reset for the next table' }).click()
    // Finished, and the reset asks as it always does.
    const reset = page.getByRole('dialog', { name: /reset/i })
    await expect(reset).toBeVisible()
    await expect.poll(async () => !!(await sess(page, s1.id)).playedAt).toBe(true)
    await reset.getByRole('button', { name: 'Cancel' }).click()
    const card = page.getByRole('dialog', { name: 'That’s #1 done' })
    await expect(card.getByRole('button', { name: 'Reset for the next table' })).toBeVisible()
    await expect(card.getByRole('link', { name: /Prepare/ })).toHaveCount(0)
  } finally {
    await page.evaluate(
      (id) =>
        new Promise<void>((done) => {
          const q = indexedDB.open('ttrpg-campaign-manager')
          q.onsuccess = () => {
            const t = q.result.transaction('startingPoints', 'readwrite')
            t.objectStore('startingPoints').delete(id)
            t.oncomplete = () => (q.result.close(), done())
          }
        }),
      world.id,
    )
    await back()
  }
})

test('“They met…”: no tick on, the usual review names what is GM only, players get the page and never what is kept, one Undo (JOURNEYS-9)', async ({ page, world, pageErrors }) => {
  test.setTimeout(120_000)
  const back = await keep(page, world)
  const s1 = world.session(1)
  const w = `/w/${world.slug}`
  const row = (id: string, name: string, more: Record<string, unknown> = {}): Row => ({ ...(world.page('Dannic Rook') as unknown as Row), id, name, type: 'npc', visibility: 'gm', summary: 'Keeps the ferry.', body: '', gmNotes: '', fields: [], aliases: [], tags: [], relations: [], clocks: undefined, revealedTo: undefined, statusKnown: undefined, ...more })
  try {
    await putBack(page, 'entities', [
      ['zz-marta', row('zz-marta', 'ZZ Marta Hobb', { body: 'She rows for ZZ Hollowking.\n\n:::gm\nZZSECRET-BLOCK she drowned her brother.\n:::', gmNotes: 'ZZSECRET-NOTES', fields: [{ key: 'Debt', value: 'ZZSECRET-FIELD', gm: true }] })],
      ['zz-corin', row('zz-corin', 'ZZ Old Corin')],
      ['zz-king', row('zz-king', 'ZZ Hollowking')],
    ])
    await playing(page, world, { entityIds: ['zz-marta', 'zz-corin'], playStart: undefined, startedAt: undefined, playedAt: Date.now() })
    await open(page, `${w}/s/${s1.id}?end=1`)
    const step = page.locator('#finish .end-steps > li', { hasText: 'They met ZZ Marta Hobb and ZZ Old Corin' })
    await expect(step).toBeVisible()
    const marta = step.getByRole('checkbox', { name: /ZZ Marta Hobb/ })
    await expect(marta).not.toBeChecked()
    await expect(step.getByRole('button', { name: /Let players see/ })).toBeDisabled()
    await marta.check()
    await step.getByRole('button', { name: 'Let players see this page…' }).click()
    const review = page.getByRole('dialog', { name: 'Reveal “ZZ Marta Hobb” to players?' })
    await expect(review).toContainText('She rows for')
    await expect(review).toContainText('ZZ Hollowking')
    // Turned down: nothing is out.
    await review.getByRole('button', { name: 'Cancel' }).click()
    expect(((await getRecord(page, 'entities', 'zz-marta')) as Page1).visibility).toBe('gm')
    await step.getByRole('button', { name: 'Let players see this page…' }).click()
    await review.getByRole('button', { name: /^Reveal/ }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', 'zz-marta')) as Page1).visibility).toBe('players')
    expect(((await getRecord(page, 'entities', 'zz-corin')) as Page1).visibility).toBe('gm')

    const asPlayer = await page.context().newPage()
    await setView(asPlayer, world as never, 'player')
    await open(asPlayer, `${w}/p/zz-marta`)
    await expect(asPlayer.getByText('She rows for')).toBeVisible()
    expect(await asPlayer.locator('body').innerText()).not.toContain('ZZSECRET')
    await asPlayer.close()

    await undo(page)
    await expect.poll(async () => ((await getRecord(page, 'entities', 'zz-marta')) as Page1).visibility).toBe('gm')
    await expect(step).toContainText('ZZ Marta Hobb')
    expect(pageErrors).toEqual([])
  } finally {
    await back()
  }
})

test('what happens in play leaves its line in What happened, for the GM alone, and its Undo takes that line out (JOURNEYS-20)', async ({ page, world, device }) => {
  test.setTimeout(150_000)
  const back = await keep(page, world)
  const s1 = world.session(1)
  const w = `/w/${world.slug}`
  const happened = async () => (await sess(page, s1.id)).happened ?? ''
  try {
    await playing(page, world, { visibility: 'players' })
    // “Something happened…” on a page.
    await open(page, `${w}/p/${world.page('Odile Fairweather').id}`)
    await page.locator('.page-more-toggle').click()
    await page.getByRole('button', { name: 'Something happened…' }).click()
    const box = page.getByRole('dialog', { name: /^Something happened to/ })
    await expect(box).toContainText('Adds a line to What happened in #1, for you alone')
    await box.getByRole('button', { name: 'Record it' }).click()
    await expect.poll(happened).toMatch(/They set out\.\n- [\d: APM]+ Odile Fairweather dies/)
    // LEAKS: players read this session, and never this.
    const asPlayer = await page.context().newPage()
    await setView(asPlayer, world as never, 'player')
    await open(asPlayer, `${w}/s/${s1.id}`)
    await expect(asPlayer.locator('h1').first()).toBeVisible()
    expect(await asPlayer.locator('body').innerText()).not.toMatch(/Odile Fairweather dies|ZZ They set out/)
    await asPlayer.close()
    await undo(page)
    await expect.poll(happened).toBe('- 19:12 ZZ They set out.')

    // The playing bar's quick note offers it too.
    await open(page, `${w}/npcs`)
    // (on a phone it is in the Table kit)
    if (device === 'phone') await page.locator('.play-kit').click()
    const dock = page.locator(device === 'phone' ? '.table-kit' : '.playing-dock')
    const note = dock.getByRole('textbox', { name: /note/i }).first()
    await note.fill('Odile Fairweather died in the night')
    await note.press('Enter')
    await expect.poll(happened).toContain('Odile Fairweather died in the night')
    await expect(dock.getByRole('button', { name: /Odile Fairweather/ })).toBeVisible()

    // Loot, coins and a new day, each with its Undo.
    await patchRecord(page, 'sessions', s1.id, { happened: '- 19:12 ZZ They set out.' })
    await open(page, `${w}/s/${s1.id}/lectern?at=lectern-loot`)
    const loot = page.locator('#lectern-loot')
    await loot.getByLabel(/^How many coins/).fill('12')
    await loot.getByLabel(/^How many coins/).press('Enter')
    await expect.poll(happened).toMatch(/\+12 .*into the party’s purse/)
    await undo(page)
    await expect.poll(happened).toBe('- 19:12 ZZ They set out.')
    await open(page, `${w}/date`)
    const nextDay = page.getByRole('button', { name: '+1 day' }).first()
    await nextDay.click()
    await expect.poll(happened).toMatch(/It’s now /)
    await nextDay.click()
    await page.waitForTimeout(800)
    // Days in a row are one line.
    expect((await happened()).split('\n')).toHaveLength(2)
  } finally {
    await back()
  }
})

test('“For next time…” on the Desk goes to the top of the next session’s Plan, with Undo (JOURNEYS-37)', async ({ page, world }) => {
  const back = await keep(page, world)
  const w = `/w/${world.slug}`
  const s2 = world.session(2)
  try {
    const all = ((await readDatabase(page)) as unknown as Dump).sessions.filter((s) => s.worldId === world.id && s.id !== s2.id)
    for (const s of all) await patchRecord(page, 'sessions', s.id, { playedAt: Date.now() - 86_400_000, startedAt: undefined })
    await patchRecord(page, 'sessions', s2.id, { notes: 'ZZ the old plan.', playedAt: undefined, startedAt: undefined })
    await open(page, w)
    const box = page.getByLabel('For next time', { exact: true })
    await box.fill('ZZ the ferryman wants his coin')
    // Not sent yet, it waits in this tab.
    await page.reload()
    await expect(box).toHaveValue('ZZ the ferryman wants his coin')
    await box.click()
    await expect(box).toBeFocused()
    await box.press('Enter')
    await expect.poll(async () => (await sess(page, s2.id)).notes).toMatch(/^- ZZ the ferryman wants his coin\n+ZZ the old plan\./)
    await expect(box).toHaveValue('')
    await undo(page)
    await expect.poll(async () => (await sess(page, s2.id)).notes).toBe('ZZ the old plan.')
    // While a game runs there is no such line.
    await playing(page, world)
    await open(page, w)
    await expect(page.locator('.desk-strip [data-next="wrap"]')).toBeVisible()
    await expect(box).toHaveCount(0)
  } finally {
    await back()
  }
})

test('one line where there is little room: the Showing players bar on a phone, and Every panel’s heading in a fight (SESSION-24)', async ({ page, world, device }) => {
  const back = await keep(page, world)
  const s1 = world.session(1)
  try {
    const w0 = (await getRecord(page, 'worlds', world.id))!
    await patchRecord(page, 'worlds', world.id, { showing: { id: 'zz-h', kind: 'text', title: 'ZZ The pay notice nailed to the door of the Lantern Keep at Cinderford', text: 'No pay today.', at: Date.now() } })
    const f = (id: string, name: string, init: number) => ({ id, name, init, hp: 9, maxHp: 9, side: 'foe', conditions: [] })
    await playing(page, world, { lectern: { ...noLectern, combat: { round: 1, activeId: 'a', combatants: [f('a', 'ZZAlpha', 9), f('b', 'ZZBravo', 4)] } } })
    await open(page, `/w/${world.slug}/s/${s1.id}/lectern`)
    const strip = page.locator('.lectern-strip')
    expect((await strip.boundingBox())!.height).toBeLessThan(75)
    await expect(strip.getByText('At the table tonight')).toHaveCount(0)
    await strip.getByRole('button', { name: 'More' }).click()
    await expect(strip.getByText('At the table tonight')).toBeVisible()
    await strip.getByRole('button', { name: 'Less' }).click()

    await open(page, `/w/${world.slug}`)
    const bar = page.locator('.showing-banner')
    await expect(bar).toContainText('ZZ The pay notice')
    if (device === 'phone') {
      expect((await bar.boundingBox())!.height).toBeLessThan(60)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
      await expect(bar.getByRole('checkbox')).toHaveCount(0)
    } else await expect(bar.getByRole('checkbox', { name: 'Usable with a touchscreen' })).toBeVisible()
    await bar.getByRole('button', { name: 'Stop showing' }).click()
    await expect.poll(async () => (await getRecord(page, 'worlds', world.id))?.showing ?? null).toBeNull()
    void w0
  } finally {
    await back()
  }
})
