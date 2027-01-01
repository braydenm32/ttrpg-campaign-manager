import { expect, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { fightLine } from '../src/fightLine'

/**
 * The Lectern on a laptop (round 3, the owner's answer 9a, and 16c's Party loot): the turn bar that
 * stays put through a fight, no banner pushing the page down, initiative typed down one column, a
 * foe at 0 kept in its row while the pointer is on the list, damage with Undo, End fight's line in
 * What happened, Show something's Pages found by typing, scene art uploaded without going up, and
 * loot given to the party or one character from the Lectern and the Party loot page. A phone's
 * Lectern is left as it was (tests/lectern-layouts.spec.ts). Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the Lectern on a laptop')

type Combatant = { id: string; name: string; init: number | null; hp?: number | null; maxHp?: number | null; side: string; conditions: string[]; defeated?: boolean; entityId?: string }
type Sess = Row & { lectern: { combat: { round: number; activeId?: string; combatants: Combatant[] } }; happened?: string }
const sessionOf = async (page: Page, id: string) => (await getRecord(page, 'sessions', id)) as Sess
const fighter = (id: string, name: string, side: string, init: number | null, hp = 10): Combatant => ({ id, name, init, hp, maxHp: hp, side, conditions: [] })
/** The turn order: on Tonight the one beside the scene. */
const panel = (page: Page, view: 'panels' | 'tonight' = 'panels') => page.locator(view === 'tonight' ? '.tonight-side #lectern-initiative' : '#lectern-initiative')
/** A click on the page's own title, away from the list. */
const away = (page: Page, view: 'panels' | 'tonight') => page.locator(view === 'tonight' ? '.tonight-head h1' : '.lectern-title').click()

async function withFight(page: Page, sessionId: string, combat: Sess['lectern']['combat']) {
  const s = await sessionOf(page, sessionId)
  await patchRecord(page, 'sessions', sessionId, { lectern: { ...s.lectern, combat } })
  return s
}

test('End fight’s line: who fought, how many rounds and who went down (no browser)', () => {
  expect(
    fightLine({
      round: 3,
      combatants: [
        { ...fighter('a', 'Tibbet Marlowe', 'pc', 1), hp: 0 },
        fighter('b', 'Ysse Lampwright', 'pc', 1),
        { ...fighter('c', 'Cutthroat 1', 'foe', 1), defeated: true },
        { ...fighter('d', 'Cutthroat 2', 'foe', 1), defeated: true },
        fighter('e', 'Cutthroat 3', 'foe', 1),
        fighter('f', 'Bandit', 'foe', 1),
      ],
    }),
  ).toBe('Fight, 3 rounds: Tibbet Marlowe and Ysse Lampwright against Cutthroat (3) and Bandit. Down: Tibbet Marlowe and Cutthroat (2).')
  expect(fightLine({ round: 1, combatants: [fighter('a', 'Wolf', 'foe', 1)] })).toBe('Fight, 1 round: Wolf. Nobody went down.')
  expect(fightLine({ round: 0, combatants: [fighter('a', 'Wolf', 'foe', 1)] })).toBe('')
})

// Every case here runs on Every panel and on Tonight, whose fight shows the same turn bar and Initiative beside the scene (T9a).
for (const view of ['panels', 'tonight'] as const) {
  test(`the turn bar stays put through a fight, the page never scrolls by itself, and nothing showing pushes it down (${view})`, async ({ page, world }) => {
    const s1 = world.session(1)
    const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
    await page.setViewportSize({ width: 1366, height: 657 })
    await open(page, lectern)
    await page.evaluate((view) => {
      localStorage.setItem('lectern.layout', 'fight')
      localStorage.setItem('lectern.view', view)
    }, view)
    const ten = Array.from({ length: 10 }, (_, i) => fighter(`tb-${i}`, `ZZFighter ${i}`, i % 2 ? 'pc' : 'foe', 20 - i))
    const before = await withFight(page, s1.id, { round: 0, combatants: ten })
    const w0 = (await getRecord(page, 'worlds', world.id))!
    try {
      await open(page, lectern)
      // Before the start the bar is already there, so Start the fight doesn't move anything down.
      const bar = page.getByRole('toolbar', { name: 'Combat' })
      await expect(bar).toContainText('10 in it, not started')
      await bar.getByRole('button', { name: 'Start the fight ▶' }).click()
      await expect(bar).toContainText('ZZFighter 0')
      const next = bar.getByRole('button', { name: 'Next ▶' })
      const panelNext = panel(page, view).getByRole('button', { name: 'Next turn ▶' })
      // (The first turn can change the strip above once, the session's stage say; from then on nothing moves.)
      await next.click()
      await expect(bar).toContainText('ZZFighter 1')
      // (That one change lands a moment after the turn, so the places are read once they have held still.)
      let panelAt = -1
      await expect
        .poll(
          async () => {
            const y = (await panelNext.boundingBox())!.y
            const still = y === panelAt
            panelAt = y
            return still
          },
          { intervals: [300] },
        )
        .toBe(true)
      const barAt = (await next.boundingBox())!.y
      const scroll = await page.evaluate(() => scrollY)
      for (let i = 2; i <= 13; i++) {
        await (i % 2 ? next : panelNext).click()
        await expect(bar).toContainText(`ZZFighter ${i % 10}`)
        expect((await next.boundingBox())!.y).toBe(barAt)
        expect((await panelNext.boundingBox())!.y).toBe(panelAt)
      }
      expect(await page.evaluate(() => scrollY)).toBe(scroll)
      // Far down the page the bar is still at the top, under the top bar, and its Next still works.
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
      await expect.poll(async () => Math.round((await next.boundingBox())!.y)).toBeLessThan(120)
      await next.click()
      await expect(bar).toContainText('ZZFighter 4')

      // Something on players' screens: the banner above the page stays off the Lectern (the panel says it), and on another screen it is there.
      await patchRecord(page, 'worlds', world.id, { showing: { kind: 'text', title: 'ZZA letter', text: 'Hello' } })
      await page.evaluate(() => scrollTo(0, 0))
      await open(page, lectern)
      if (view === 'tonight') await page.getByRole('navigation', { name: 'Open a panel beside the scene' }).getByRole('button', { name: 'Show players', exact: true }).click()
      await expect(page.locator('#lectern-show .show-live')).toHaveText('Ready to show')
      await expect(page.locator('.showing-banner')).toBeHidden()
      await open(page, `/w/${world.slug}/maps`)
      await expect(page.locator('.showing-banner')).toBeVisible()
    } finally {
      await putBack(page, 'worlds', [[world.id, w0]])
      await page.evaluate(() => {
        localStorage.setItem('lectern.layout', 'all')
        localStorage.setItem('lectern.view', 'panels')
      })
      await putBack(page, 'sessions', [[s1.id, before]])
    }
  })

  test(`initiative typed down one column with Tab, a foe at 0 keeps its row until the pointer leaves, damage has Undo, and End fight writes a line (${view})`, async ({ page, world }) => {
    const s1 = world.session(1)
    const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
    await open(page, lectern)
    await page.evaluate((view) => {
      localStorage.setItem('lectern.layout', 'fight')
      localStorage.setItem('lectern.view', view)
    }, view)
    const before = await withFight(page, s1.id, {
      round: 0,
      combatants: [fighter('it-g', 'ZZGoblin', 'foe', 12, 6), fighter('it-a', 'ZZAlder', 'pc', null), fighter('it-b', 'ZZBryn', 'pc', null), fighter('it-c', 'ZZCass', 'pc', null)],
    })
    const names = () => panel(page, view).locator('.combatant .combatant-name').allTextContents()
    try {
      await open(page, lectern)
      // Initiative: the box at the start of each row; Tab goes down the column and the order holds until the boxes are left.
      const box = (name: string) => panel(page, view).getByRole('textbox', { name: `Initiative of ${name}` })
      await box('ZZAlder').click()
      await page.keyboard.type('15')
      await page.keyboard.press('Tab')
      await expect(box('ZZBryn')).toBeFocused()
      await page.keyboard.type('3')
      await page.keyboard.press('Tab')
      await expect(box('ZZCass')).toBeFocused()
      await page.keyboard.type('18')
      expect((await names()).map((n) => n.replace(/^▶\s*/, ''))).toEqual(['ZZGoblin', 'ZZAlder', 'ZZBryn', 'ZZCass'])
      await page.keyboard.press('Enter')
      await away(page, view)
      await expect.poll(async () => (await names()).map((n) => n.replace(/^▶\s*/, ''))).toEqual(['ZZCass', 'ZZAlder', 'ZZGoblin', 'ZZBryn'])
      const inits = Object.fromEntries((await sessionOf(page, s1.id)).lectern.combat.combatants.map((c) => [c.name, c.init]))
      expect(inits).toEqual({ ZZGoblin: 12, ZZAlder: 15, ZZBryn: 3, ZZCass: 18 })

      // Damage: a run of presses on one combatant is one note, and its Undo puts it all back.
      await panel(page, view).getByRole('button', { name: 'Start the fight ▶' }).click()
      const hit = (name: string, n: number) => panel(page, view).getByRole('button', { name: `Damage ${name} by ${n}`, exact: true })
      await hit('ZZAlder', 1).click()
      await hit('ZZAlder', 1).click()
      await expect(page.locator('.undo-toast')).toContainText('ZZAlder: 10 → 8 HP.')
      await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
      await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.combatants.find((c) => c.id === 'it-a')!.hp).toBe(10)

      // A foe at 0 stays in its row, marked Down, while the pointer is on the list; the row below doesn't slide up under it.
      await hit('ZZGoblin', 5).click()
      await hit('ZZGoblin', 1).click()
      await expect(page.locator('.undo-toast')).toContainText('ZZGoblin is at 0 HP and down.')
      const goblin = panel(page, view).locator('.combatant', { hasText: 'ZZGoblin' })
      await expect(goblin).toHaveClass(/held-down/)
      await expect(goblin.getByText('Down', { exact: true })).toBeVisible()
      await expect(hit('ZZGoblin', 5)).toBeDisabled()
      expect((await names()).map((n) => n.replace(/^▶\s*/, ''))).toEqual(['ZZCass', 'ZZAlder', 'ZZGoblin', 'ZZBryn'])
      expect((await sessionOf(page, s1.id)).lectern.combat.combatants.find((c) => c.id === 'it-g')!.defeated).toBe(true)
      // The pointer leaves the list (and nothing in it has the focus): into the Down list it goes.
      await away(page, view)
      await page.mouse.move(5, 5)
      await expect(goblin).toHaveCount(0)
      await expect(panel(page, view).locator('.down-list summary')).toHaveText('Down (1)')

      // End fight: one line in What happened, the page left where it was, and Undo takes both back.
      const was = (await sessionOf(page, s1.id)).happened ?? ''
      await panel(page, view).getByRole('button', { name: 'End fight' }).click()
      await expect(page.locator('.undo-toast')).toContainText('A line about it is in What happened')
      await expect.poll(async () => (await sessionOf(page, s1.id)).happened ?? '').toContain('Fight, 1 round: ZZAlder, ZZBryn and ZZCass against ZZGoblin. Down: ZZGoblin.')
      expect((await sessionOf(page, s1.id)).lectern.combat.combatants).toHaveLength(0)
      await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
      await expect.poll(async () => (await sessionOf(page, s1.id)).lectern.combat.combatants.length).toBe(4)
      expect((await sessionOf(page, s1.id)).happened ?? '').toBe(was)
    } finally {
      await page.evaluate(() => {
        localStorage.setItem('lectern.layout', 'all')
        localStorage.setItem('lectern.view', 'panels')
      })
      await putBack(page, 'sessions', [[s1.id, before]])
    }
  })
}

test('Show something: Pages is found by typing, and an uploaded scene art picture waits until it is tapped', async ({ page, world }) => {
  const s1 = world.session(1)
  const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
  await open(page, lectern)
  const w0 = (await getRecord(page, 'worlds', world.id))!
  await patchRecord(page, 'worlds', world.id, { showing: null, spread: null, sceneArt: null })
  const known = (world.dump.entities as { id: string; name: string; type: string; visibility: string; template?: boolean }[]).find((e) => e.visibility === 'players' && e.type === 'location' && !e.template)!
  let uploaded: string | undefined
  try {
    await open(page, lectern)
    const show = page.locator('#lectern-show')
    await show.getByRole('button', { name: /Show something/ }).click()
    await show.getByRole('tab', { name: 'Pages' }).click()
    await expect(show.locator('select')).toHaveCount(0)
    const find = show.getByRole('combobox', { name: 'Find a page to show' })
    await find.fill(known.name)
    await show.locator('.page-picker-list button', { hasText: known.name }).first().click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as { showing?: { entityId?: string } }).showing?.entityId).toBe(known.id)

    // Scene art: an upload gets the picture ready, first and picked out, and nothing goes up until it is tapped.
    await show.getByRole('tab', { name: 'Scene art' }).click()
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = c.height = 40
      c.getContext('2d')!.fillRect(0, 0, 40, 40)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    })
    await show.locator('input[type=file]').setInputFiles({ name: 'ZZ mood.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
    await expect(show.locator('.show-just-uploaded')).toContainText('not up yet')
    uploaded = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const all = req.result.transaction('assets').objectStore('assets').getAll()
            all.onsuccess = () => resolve((all.result as { id: string; name: string }[]).find((a) => a.name === 'ZZ mood.png')!.id)
          }
        }),
    )
    expect(((await getRecord(page, 'worlds', world.id)) as { sceneArt?: unknown }).sceneArt ?? null).toBeNull()
    await show.locator('.show-just-uploaded button').first().click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as { sceneArt?: { assetId?: string } }).sceneArt?.assetId).toBe(uploaded)
  } finally {
    await putBack(page, 'worlds', [[world.id, w0]])
    if (uploaded) await putBack(page, 'assets', [[uploaded, null]])
  }
})

test('Party loot: give to the party or one character from the Lectern, with a line of what the party has, and from the Party loot page', async ({ page, world }) => {
  const s1 = world.session(1)
  const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
  const ysse = world.page('Ysse Lampwright')
  const tibbet = world.page('Tibbet Marlowe')
  await open(page, lectern)
  const t0 = (await getRecord(page, 'entities', tibbet.id))!
  await patchRecord(page, 'entities', tibbet.id, { visibility: 'gm' })
  const made = () =>
    page.evaluate(
      () =>
        new Promise<{ id: string; name: string; heldBy?: string; visibility: string }[]>((resolve) => {
          const req = indexedDB.open('ttrpg-campaign-manager')
          req.onsuccess = () => {
            const all = req.result.transaction('entities').objectStore('entities').getAll()
            all.onsuccess = () => resolve((all.result as { id: string; name: string; heldBy?: string; visibility: string }[]).filter((e) => e.name.startsWith('ZZLoot')))
          }
        }),
    )
  try {
    await page.evaluate(() => localStorage.setItem('lectern.layout', 'all'))
    await open(page, lectern)
    const loot = page.locator('#lectern-loot')
    await loot.getByRole('textbox', { name: 'Item the party found' }).fill('ZZLoot ring')
    await loot.getByRole('combobox', { name: 'Who gets it' }).selectOption({ label: 'Ysse Lampwright' })
    await loot.getByRole('button', { name: 'Give to Ysse' }).click()
    await expect.poll(async () => (await made()).find((e) => e.name === 'ZZLoot ring')).toMatchObject({ heldBy: ysse.id, visibility: 'players' })
    // The line of what the party has names it at once.
    await expect(loot.locator('.loot-glance')).toContainText('ZZLoot ring')

    // A character whose page is GM only: the item is kept secret, so it never names them to players.
    await loot.getByRole('textbox', { name: 'Item the party found' }).fill('ZZLoot letter')
    await loot.getByRole('combobox', { name: 'Who gets it' }).selectOption({ label: 'Tibbet Marlowe (GM only: the item stays secret)' })
    await expect(loot.getByRole('checkbox', { name: /Keep it secret/ })).toBeChecked()
    await loot.getByRole('button', { name: 'Give to Tibbet' }).click()
    await expect.poll(async () => (await made()).find((e) => e.name === 'ZZLoot letter')).toMatchObject({ heldBy: tibbet.id, visibility: 'gm' })

    // The Party loot page: the same form under the party's stash.
    await open(page, `/w/${world.slug}/loot`)
    await page.getByRole('textbox', { name: 'Item the party found' }).fill('ZZLoot rope')
    await page.getByRole('button', { name: 'Give to the party' }).click()
    await expect.poll(async () => (await made()).find((e) => e.name === 'ZZLoot rope')).toMatchObject({ heldBy: 'party', visibility: 'players' })
    await expect(page.locator('.loot-list', { hasText: 'ZZLoot rope' })).toBeVisible()
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await made()).some((e) => e.name === 'ZZLoot rope')).toBe(false)
  } finally {
    await putBack(page, 'entities', [[tibbet.id, t0], ...(await made()).map((e) => [e.id, null] as [string, null])])
  }
})
