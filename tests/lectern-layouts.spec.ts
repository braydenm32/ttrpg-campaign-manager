import { expect, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'

/**
 * The Lectern's layouts (src/lecternPanel.tsx LAYOUTS), on a laptop and a phone: Talk to start
 * with, Fight and Travel showing their own panels, the rest under "More panels" at the foot (one tap
 * brings one out), search and "Go to" still reaching every panel, the choice kept on the device, and
 * a fight switching to Fight by itself and back when it ends. Each test puts back what it changed.
 */

const shown = (page: Page, id: string) => page.locator(`#lectern-${id}`)

async function useLayout(page: Page, id: string | null) {
  await page.evaluate((id) => (id ? localStorage.setItem('lectern.layout', id) : localStorage.removeItem('lectern.layout')), id)
}

test('Talk, Fight, Travel and All show their own panels, the rest wait under More panels', async ({ page, world, device }) => {
  const s1 = world.session(1)
  const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
  await open(page, lectern)
  await useLayout(page, 'talk')
  try {
    await open(page, lectern)
    const chips = page.getByRole('group', { name: 'Lectern layout' })
    await expect(chips.getByRole('button', { name: 'Talk' })).toHaveAttribute('aria-pressed', 'true')
    await expect(shown(page, 'scene')).toBeVisible()
    await expect(shown(page, 'show')).toBeVisible()
    await expect(shown(page, 'initiative')).toHaveCount(0)
    await expect(shown(page, 'datetime')).toHaveCount(0)
    if (device === 'phone') {
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.lectern-layouts button:not(.help-button), .more-panels button, .more-panels label')]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width && r.height < 44).length,
      )
      expect(small).toBe(0)
    }


    // One tap at the foot brings a panel out.
    const more = page.getByRole('region', { name: 'More panels' })
    await more.getByRole('button', { name: '+ Timers' }).click()
    await expect(shown(page, 'timers')).toBeVisible()
    await expect(more.getByRole('button', { name: '+ Timers' })).toHaveCount(0)

    // Fight: the initiative order, not who's in the scene. Kept after a reload.
    await chips.getByRole('button', { name: 'Fight' }).click()
    await expect(shown(page, 'initiative')).toBeVisible()
    await expect(shown(page, 'present')).toHaveCount(0)
    await expect(shown(page, 'show')).toBeVisible()
    await open(page, lectern)
    await expect(page.getByRole('group', { name: 'Lectern layout' }).getByRole('button', { name: 'Fight' })).toHaveAttribute('aria-pressed', 'true')

    // Travel: Date and time and the clocks.
    await page.getByRole('group', { name: 'Lectern layout' }).getByRole('button', { name: 'Travel' }).click()
    await expect(shown(page, 'datetime')).toBeVisible()
    await expect(shown(page, 'clocks')).toBeVisible()
    await expect(shown(page, 'initiative')).toHaveCount(0)

    // The search finds a panel the layout leaves out.
    await page.getByRole('searchbox', { name: 'Find a panel or a page' }).fill('initiative')
    await expect(shown(page, 'initiative')).toBeVisible()
    await page.getByRole('searchbox', { name: 'Find a panel or a page' }).fill('')

    // All: every panel, and no More panels.
    await page.getByRole('group', { name: 'Lectern layout' }).getByRole('button', { name: 'All' }).click()
    await expect(shown(page, 'initiative')).toBeVisible()
    await expect(shown(page, 'present')).toBeVisible()
    await expect(page.getByRole('region', { name: 'More panels' })).toHaveCount(0)

    // "Go to" a panel the layout leaves out brings it out.
    await useLayout(page, 'talk')
    await open(page, `${lectern}?at=lectern-clocks`)
    await expect(shown(page, 'clocks')).toBeVisible()
  } finally {
    await page.evaluate(() => localStorage.removeItem('lectern.tonight'))
    await useLayout(page, 'all')
  }
})

test('a fight switches the Lectern to Fight, and back when it ends', async ({ page, world }) => {
  const s1 = world.session(1)
  const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
  await open(page, lectern)
  const before = await getRecord(page, 'sessions', s1.id)
  await useLayout(page, 'talk')
  try {
    await open(page, lectern)
    const chips = page.getByRole('group', { name: 'Lectern layout' })
    await page.getByRole('region', { name: 'More panels' }).getByRole('button', { name: '+ Initiative' }).click()
    const panel = shown(page, 'initiative')
    await panel.getByRole('textbox', { name: /Add combatants/ }).fill('2 ZZgoblins hp 7')
    await panel.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(chips.getByRole('button', { name: 'Fight' })).toHaveAttribute('aria-pressed', 'true')
    await expect(shown(page, 'present')).toHaveCount(0)
    await shown(page, 'initiative').getByRole('button', { name: 'End fight' }).click()
    await expect(chips.getByRole('button', { name: 'Talk' })).toHaveAttribute('aria-pressed', 'true')
    await expect(shown(page, 'callroll')).toBeVisible()
    // The panel brought out stays out for this session (SESSION-3, JOURNEYS-2), through the fight and a reload.
    await expect(shown(page, 'initiative')).toBeVisible()
    await open(page, lectern)
    await expect(shown(page, 'initiative')).toBeVisible()

    // Leaving the Lectern in the middle of a fight, and the fight ending while away: back on Talk on return.
    await shown(page, 'initiative').getByRole('textbox', { name: /Add combatants/ }).fill('ZZbandit hp 5')
    await shown(page, 'initiative').getByRole('button', { name: 'Add', exact: true }).click()
    await expect(chips.getByRole('button', { name: 'Fight' })).toHaveAttribute('aria-pressed', 'true')
    await open(page, `/w/${world.slug}`)
    await patchRecord(page, 'sessions', s1.id, { lectern: { ...((await getRecord(page, 'sessions', s1.id)) as { lectern: object }).lectern, combat: { round: 0, combatants: [] } } })
    await open(page, lectern)
    await expect(page.getByRole('group', { name: 'Lectern layout' }).getByRole('button', { name: 'Talk' })).toHaveAttribute('aria-pressed', 'true')
    await expect(shown(page, 'initiative')).toBeVisible()

    // Switched off at the foot, a fight leaves the layout alone.
    await page.getByRole('region', { name: 'More panels' }).getByRole('checkbox', { name: /Switch to Fight/ }).click()
    await expect(page.getByRole('region', { name: 'More panels' }).getByRole('checkbox', { name: /Switch to Fight/ })).not.toBeChecked()
    await shown(page, 'initiative').getByRole('textbox', { name: /Add combatants/ }).fill('ZZogre hp 30')
    await shown(page, 'initiative').getByRole('button', { name: 'Add', exact: true }).click()
    await expect(shown(page, 'initiative').getByText('ZZogre')).toBeVisible()
    await expect(chips.getByRole('button', { name: 'Talk' })).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await page.evaluate(() => (localStorage.removeItem('lectern.layout.auto'), localStorage.removeItem('lectern.tonight')))
    await useLayout(page, 'all')
    await putBack(page, 'sessions', [[s1.id, before!]])
  }
})

// The Lectern on a phone (the owner's 10b and 10.2a, src/lecternPhone.tsx).
// The same on Every panel and on Tonight (T9a).
for (const view of ['panels', 'tonight'] as const) {
  test(`on a phone the turn bar and jump row are one bar, Initiative comes before the scene in a fight, and the quick note is fixed at the foot (${view})`, async ({ page, world, device }) => {
    test.skip(device !== 'phone', 'A phone layout')
    const s1 = world.session(1)
    const lectern = `/w/${world.slug}/s/${s1.id}/lectern`
    await open(page, lectern)
    await page.evaluate((view) => localStorage.setItem('lectern.view', view), view)
    const before = await patchRecord(page, 'sessions', s1.id, {})
    // Tonight has no jump row or layouts: its scene and turn order are what it shows (T9a).
    const panels = view === 'panels'
    const fight = {
      round: 2,
      activeId: 'mk-a',
      combatants: [
        { id: 'mk-a', name: 'ZZHero', init: 15, hp: 10, maxHp: 10, side: 'pc', conditions: [] },
        { id: 'mk-b', name: 'ZZThug', init: 9, hp: 11, maxHp: 11, side: 'foe', conditions: [] },
      ],
    }
    const top = (sel: string) => page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().top)
    const bottom = (sel: string) => page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().bottom)
    const jumps = () => page.locator('.lectern-jump button:not(.help-button)').allTextContents()
    // The note's bar sits right on the tab bar, wherever the page is.
    const atFoot = () =>
      page.evaluate(() => {
        const note = document.querySelector('.quick-note')!.getBoundingClientRect()
        const bar = document.querySelector('.bottom-bar')?.getBoundingClientRect()
        return Math.abs(note.bottom - (bar ? bar.top : innerHeight)) < 2
      })
    try {
      // Talk: the scene first, in the jump row too, and the session's strip after it.
      await useLayout(page, 'talk')
      await open(page, lectern)
      if (panels) {
        expect((await jumps()).slice(0, 2)).toEqual(['Scene', 'Initiative'])
        expect(await top('#lectern-scene')).toBeLessThan(await top('.lectern-strip'))
      }
      expect(await atFoot()).toBe(true)

      // A fight: the turn bar and the jump row are one bar, with no page between them, at the top and halfway down.
      await patchRecord(page, 'sessions', s1.id, { lectern: { ...((before.lectern as object) ?? {}), combat: fight } })
      await useLayout(page, 'fight')
      await open(page, lectern)
      await expect(page.locator('.lectern-stick .fight-bar')).toBeVisible()
      if (panels) expect(Math.abs((await top('.lectern-jump')) - (await bottom('.fight-bar')))).toBeLessThan(2)
      // Fight: Initiative before the scene, on the page and in the jump row.
      expect(await top('#lectern-initiative')).toBeLessThan(await top('#lectern-scene'))
      if (panels) {
        expect((await jumps()).slice(0, 2)).toEqual(['Initiative', 'Scene'])
        expect(await top('#lectern-scene')).toBeLessThan(await top('.lectern-strip'))
      }
      await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2))
      await expect.poll(() => top('.fight-bar')).toBeLessThan(2)
      if (panels) expect(Math.abs((await top('.lectern-jump')) - (await bottom('.fight-bar')))).toBeLessThan(2)
      expect(await atFoot()).toBe(true)

      // From far down the page the note adds a line to What happened, and the app's note stands clear of it.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await expect.poll(atFoot).toBe(true)
      const note = page.getByRole('textbox', { name: 'Quick note' })
      await note.fill('ZZnote from the foot')
      await note.press('Enter')
      await expect.poll(async () => ((await getRecord(page, 'sessions', s1.id))?.happened as string | undefined) ?? '').toContain('ZZnote from the foot')
      await expect(note).toHaveValue('')
      expect(await atFoot()).toBe(true)
    } finally {
      await page.evaluate(() => localStorage.setItem('lectern.view', 'panels'))
      await useLayout(page, 'all')
      await putBack(page, 'sessions', [[s1.id, before]])
    }
  })
}
