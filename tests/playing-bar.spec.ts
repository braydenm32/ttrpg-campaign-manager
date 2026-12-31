import { expect, go, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * The playing bar (src/playingBar.tsx), on a laptop and a phone: while a session is being played it
 * follows the GM to every screen with Back to Play, whose turn it is, Next and a quick note; its one
 * Table kit button pops the whole kit up (fight order, dice, notes so far, Bookmarks) and folds it
 * away. It isn't on that session's own Lectern, nor in the player view, nor when nothing is being played.
 * Each test puts back what it changed.
 */

type Combatant = { id: string; name: string; init: number | null; hp?: number | null; maxHp?: number | null; side: string; conditions: string[] }
type Lectern = { combat: { round: number; activeId?: string; combatants: Combatant[] }; rolls: { total: number }[] }

const FIGHT: Combatant[] = [
  { id: 'pb-1', name: 'ZZBorrin Halt', init: 14, hp: 9, maxHp: 13, side: 'pc', conditions: [] },
  { id: 'pb-2', name: 'ZZGlass-spider', init: 12, hp: 13, maxHp: 13, side: 'foe', conditions: [] },
  { id: 'pb-3', name: 'ZZVarra', init: 11, hp: 12, maxHp: 12, side: 'ally', conditions: [] },
]

/** Buttons, links and boxes in the bar and kit smaller than a fingertip (44 by 44 px). */
const smallIn = (page: Page, sel: string) =>
  page.evaluate((sel) => {
    const out: string[] = []
    for (const el of document.querySelectorAll<HTMLElement>(`${sel} a[href], ${sel} button:not(.help-button), ${sel} input`)) {
      const r = el.getBoundingClientRect()
      if (r.width && r.height && (r.width < 44 || r.height < 44)) out.push(`“${(el.textContent || el.getAttribute('aria-label') || '').trim()}” ${Math.round(r.width)}×${Math.round(r.height)}`)
    }
    return out
  }, sel)

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)

/** Session 1 under way, mid-fight, with two quick notes, and two pages in Bookmarks. Gives back how to put it all back. */
async function playing(page: Page, world: Parameters<Parameters<typeof test>[2]>[0]['world']) {
  const s1 = world.session(1)
  await open(page, `/w/${world.slug}`)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const was = await getRecord(page, 'worlds', world.id)
  await patchRecord(page, 'sessions', s1.id, {
    startedAt: Date.now() - 60_000,
    playedAt: undefined,
    happened: '- 20:14 ZZTwo glass-spiders woke.\n- 20:21 ZZTibbet walked into a web.',
    lectern: { ...(session.lectern as object), combat: { round: 2, activeId: 'pb-1', combatants: FIGHT }, rolls: [] },
  })
  const pinned = [world.page('Dannic Rook').id, world.page('Cinderford').id]
  await patchRecord(page, 'worlds', world.id, { gmScreen: { ...((was?.gmScreen as object) ?? {}), pages: pinned, rolls: [] } })
  return {
    s1,
    done: async () => {
      await putBack(page, 'sessions', [[s1.id, session]])
      await putBack(page, 'worlds', [[world.id, was as Row]])
      await page.evaluate(() => sessionStorage.removeItem('playingBar.kit'))
    },
  }
}

const lecternOf = async (page: Page, id: string) => ((await getRecord(page, 'sessions', id)) as unknown as { lectern: Lectern; happened: string })

test('a page edited while playing keeps its Save on top of the playing bar, and the turn is said aloud', async ({ page, world, device }) => {
  const { done } = await playing(page, world)
  try {
    await open(page, `/w/${world.slug}/p/${world.pageSlug('Ford Street')}`)
    if (device === 'laptop') {
      const bar = page.getByRole('region', { name: 'Playing bar' })
      await bar.getByRole('button', { name: /^Next/ }).click()
      await expect(bar.locator('.sr-only[role="status"]').first()).toHaveText('ZZGlass-spider’s turn, round 2')
    }
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
    const save = page.locator('.editor-bar').getByRole('button', { name: /^Save/ }).first()
    await expect(save).toBeVisible()
    // What is really on top at the middle of Save is Save itself.
    expect(await save.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })).toBe(true)
    await page.locator('.editor-bar').getByRole('button', { name: 'Cancel' }).click()
  } finally {
    await done()
  }
})

test('the playing bar follows the GM off the Lectern: whose turn, Next, a quick note and Back to Play', async ({ page, world, device }) => {
  const { s1, done } = await playing(page, world)
  try {
    const w = `/w/${world.slug}`
    await open(page, `${w}/p/${world.pageSlug('Dannic Rook')}`)
    const bar = page.getByRole('region', { name: 'Playing bar' })
    await expect(bar).toBeVisible()
    await expect(bar).toContainText('Round 2')
    await expect(bar).toContainText('ZZBorrin Halt')
    if (device === 'laptop') await expect(bar).toContainText('then ZZGlass-spider')
    expect(await sideways(page)).toBe(false)
    if (device === 'phone') expect(await smallIn(page, '.playing-dock')).toEqual([])
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/bar-${device}.png` })

    // The bar sits at the foot of the window (above the areas on a phone), and doesn't cover the page's end.
    const box = (await bar.boundingBox())!
    const vh = page.viewportSize()!.height
    if (device === 'laptop') expect(Math.round(box.y + box.height)).toBe(vh)
    else expect(box.y + box.height).toBeLessThan(vh - 50)

    // Next passes the turn on, the same as on the Lectern.
    await bar.getByRole('button', { name: /^Next/ }).click()
    await expect(bar).toContainText('ZZGlass-spider')
    await expect.poll(async () => (await lecternOf(page, s1.id)).lectern.combat.activeId).toBe('pb-2')

    // The quick note adds a line to What happened, with the time (on a phone it's in the kit).
    if (device === 'laptop') {
      await bar.getByRole('textbox', { name: 'Quick note' }).fill('ZZThe lantern went out.')
      await bar.getByRole('button', { name: 'Add' }).click()
      await expect.poll(async () => (await lecternOf(page, s1.id)).happened).toMatch(/- \S+.* ZZThe lantern went out\.$/)
    }

    // Back to Play opens the Lectern, where the bar isn't needed.
    await bar.getByRole('link', { name: 'Back to Play' }).click()
    await expect(page).toHaveURL(new RegExp(`/s/${s1.id}/lectern`))
    await expect(page.getByRole('heading', { name: /Play: the Lectern/ })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Playing bar' })).toHaveCount(0)

    // Anywhere else it's back, on a map too.
    await go(page, `${w}/maps`)
    await expect(page.getByRole('region', { name: 'Playing bar' })).toBeVisible()
  } finally {
    await done()
  }
})

test('Table kit pops the whole kit up from one button and folds it away', async ({ page, world, device }) => {
  const { s1, done } = await playing(page, world)
  try {
    const w = `/w/${world.slug}`
    await open(page, `${w}/p/${world.pageSlug('Dannic Rook')}`)
    const bar = page.getByRole('region', { name: 'Playing bar' })
    await bar.getByRole('button', { name: 'Pop up the table kit' }).click()
    const kit = page.getByRole('complementary', { name: 'Table kit' })
    await expect(kit).toBeVisible()
    // The whole kit at once: no tabs, nothing more to open.
    await expect(kit.getByRole('heading', { name: 'Dice' })).toBeVisible()
    await expect(kit.getByRole('heading', { name: 'Bookmarks' })).toBeVisible()
    await expect(kit.getByRole('link', { name: /Dannic Rook/ })).toContainText('open now')
    await expect(kit.getByRole('link', { name: /Cinderford/ })).toBeVisible()
    // A fighter opens to take damage or healing, with an Undo, without going back to the Lectern.
    const borrin = kit.getByRole('button', { name: /ZZBorrin Halt/ })
    await borrin.click()
    await kit.getByRole('textbox', { name: 'Damage or healing for ZZBorrin Halt' }).fill('4')
    await kit.getByRole('button', { name: 'Damage', exact: true }).click()
    await expect(borrin).toContainText('5/13')
    if (device === 'phone') expect(await smallIn(page, '.kit-fight')).toEqual([])
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(borrin).toContainText('9/13')
    await borrin.click()
    if (device === 'laptop') {
      // On a laptop: the fight order from whoever's turn it is, and the notes so far, newest first.
      await expect(kit.getByRole('heading', { name: 'Fight · round 2' })).toBeVisible()
      await expect(kit.locator('.kit-fighter').first()).toContainText('ZZBorrin Halt')
      await expect(kit.locator('.kit-fighter').first()).toContainText('9/13')
      await expect(kit.getByRole('link', { name: 'On the Lectern' })).toBeVisible()
      await expect(kit.getByRole('heading', { name: 'Notes so far' })).toBeVisible()
      await expect(kit.locator('.kit-notes li').first()).toContainText('ZZTibbet walked into a web.')
      // The bar stays where it was, so Next is in the same place.
      await expect(bar.getByRole('button', { name: /^Next/ })).toBeVisible()
      // The page moves over rather than going under the kit.
      const kitBox = (await kit.boundingBox())!
      const content = (await page.locator('.content').boundingBox())!
      const pad = await page.locator('.content').evaluate((el) => parseFloat(getComputedStyle(el).marginRight))
      expect(content.x + content.width + pad).toBeGreaterThanOrEqual(kitBox.x + kitBox.width - 1)
      expect(pad).toBeGreaterThanOrEqual(300)
    } else {
      // On a phone: one sheet with the quick note in it.
      await expect(kit.getByRole('heading', { name: 'Quick note' })).toBeVisible()
      // The fight is here on a phone too, for its hit points (SESSION-39).
      await expect(kit.locator('.kit-fight')).toBeVisible()
      await expect(kit.locator('.kit-note li').first()).toContainText('ZZTibbet walked into a web.')
      expect(await smallIn(page, '.playing-dock')).toEqual([])
      await kit.getByRole('textbox', { name: 'Quick note' }).fill('ZZThe lantern went out.')
      await kit.getByRole('button', { name: 'Add' }).click()
      await expect.poll(async () => (await lecternOf(page, s1.id)).happened).toMatch(/ZZThe lantern went out\.$/)
      await expect(bar.getByRole('button', { name: /^Next/ })).toBeVisible()
    }
    expect(await sideways(page)).toBe(false)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/kit-${device}.png` })

    // Real dice rolled at the table can be typed in, as on the Lectern.
    await kit.getByRole('button', { name: /Rolled real dice/ }).click()
    await kit.getByRole('textbox', { name: 'What your dice showed (the total)' }).fill('17')
    await kit.locator('form.type-in').getByRole('button', { name: 'Add' }).click()
    await expect(kit.locator('.roll-result')).toContainText('typed in')
    if (device === 'phone') expect(await smallIn(page, '.playing-dock')).toEqual([])

    // A roll lands in the session's rolls, the same as the Lectern's dice.
    await kit.getByRole('button', { name: 'd20', exact: true }).first().click()
    await expect(kit.locator('.roll-result')).toBeVisible()
    await expect.poll(async () => (await lecternOf(page, s1.id)).lectern.rolls.length).toBe(2)

    // On a laptop the kit stays up from page to page; a phone folds it once you've gone somewhere.
    await kit.getByRole('link', { name: /Cinderford/ }).click()
    await expect(page).toHaveURL(new RegExp(`/p/${world.pageSlug('Cinderford')}`))
    if (device === 'laptop') {
      await expect(kit).toBeVisible()
      await expect(kit.getByRole('link', { name: /Cinderford/ })).toContainText('open now')
      await bar.getByRole('button', { name: 'Fold the table kit away' }).click()
    }
    await expect(kit).toHaveCount(0)
    await expect(bar).toBeVisible()
  } finally {
    await done()
  }
})

test('no playing bar when nothing is being played, or in the player view', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/p/${world.pageSlug('Dannic Rook')}`)
  await expect(page.getByRole('heading', { name: 'Dannic Rook' }).first()).toBeVisible()
  await expect(page.locator('.playing-dock')).toHaveCount(0)

  const { done } = await playing(page, world)
  try {
    await setView(page, world, 'player')
    await open(page, `${w}/p/${world.pageSlug('Cinderford')}`)
    await expect(page.getByRole('heading', { name: 'Cinderford' }).first()).toBeVisible()
    await expect(page.locator('.playing-dock')).toHaveCount(0)
  } finally {
    await setView(page, world, 'gm')
    await done()
  }
})

test('two foes of one name stay two: the bar cuts the name and keeps its number', async ({ page, world, device }) => {
  const { s1, done } = await playing(page, world)
  try {
    const session = (await getRecord(page, 'sessions', s1.id))!
    const two = FIGHT.map((c, i) => ({ ...c, name: `Glass-sick digger of the drowned company ${i + 1}` }))
    await patchRecord(page, 'sessions', s1.id, { lectern: { ...(session.lectern as object), combat: { round: 2, activeId: two[0].id, combatants: two } } })
    if (device === 'laptop') await page.setViewportSize({ width: 1024, height: 768 })
    await open(page, `/w/${world.slug}/npcs`)
    const now = page.locator('.play-now')
    await expect(now.locator('.play-name-no')).toHaveText(/^\s*1$/)
    const drawn = await now.evaluate((el) => {
      const name = el.querySelector('.play-name')!
      const no = el.querySelector('.play-name-no')!.getBoundingClientRect()
      return { cut: name.scrollWidth > name.clientWidth, no: no.width > 4 && no.right <= el.closest('.play-turn')!.getBoundingClientRect().right + 1 }
    })
    expect(drawn).toEqual({ cut: true, no: true })
    await expect(now).toContainText('Glass-sick digger of the drowned company 1')
  } finally {
    await done()
  }
})

test('a long name in the kit’s fight list ends in “…”, and on a tablet the open kit leaves the editor’s Cancel and Save in reach', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'on a phone the bar steps aside while editing')
  const { s1, done } = await playing(page, world)
  try {
    const long = FIGHT.map((c) => ({ ...c, name: `${c.name} of the ash-drowned, half-made and wholly forgotten` }))
    const session = (await getRecord(page, 'sessions', s1.id))!
    await patchRecord(page, 'sessions', s1.id, { lectern: { ...(session.lectern as object), combat: { round: 2, activeId: 'pb-1', combatants: long } } })
    await page.setViewportSize({ width: 820, height: 1180 })
    await open(page, `/w/${world.slug}/p/${world.pageSlug('Dannic Rook')}?edit=1`)
    await page.getByRole('button', { name: 'Pop up the table kit' }).click()
    const kit = page.getByRole('complementary', { name: 'Table kit' })
    for (const name of await kit.locator('.kit-name').all()) {
      const drawn = await name.evaluate((el) => ({ cut: el.scrollWidth > el.clientWidth, display: getComputedStyle(el).display, end: getComputedStyle(el).textOverflow }))
      // (a flex row never draws the “…”, whatever its style says)
      expect(drawn).toEqual({ cut: true, display: 'block', end: 'ellipsis' })
    }
    const side = (await kit.boundingBox())!.x
    for (const name of ['Cancel', 'Save']) {
      const b = (await page.locator('.editor-bar').getByRole('button', { name, exact: true }).boundingBox())!
      expect(b.x + b.width, name).toBeLessThanOrEqual(side)
    }
  } finally {
    await done()
  }
})
