import type { BrowserContext } from '@playwright/test'
import { expect, here, open, setView, test, type Page } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { PORT } from './lib/server'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { readDatabase } from './lib/world'
import { publicCopy } from '../src/export/publicCopy'
import { asksArchivist, pagesFor, panelsFor, tonightPanel, TONIGHT_BUTTONS } from '../src/tonight/panels'

/**
 * Tonight (the owner's 23a, src/tonight/): what the Lectern opens on, on a laptop and a phone. The
 * scene and Next scene; the bar finding a page in place, rolling (Enter rolls again into What
 * happened, with Undo), opening a panel by name, and an act only after “>”; each of the seven buttons
 * opening the Lectern's real panel in a drawer and closing back to the same place; a fight from Fights
 * ready with the turn bar and Next; the quick note and its chip; Every panel and back, remembered;
 * the two-minute box with Finish the night, its one Undo and the whole checklist; the phone's note bar
 * and sticky turn bar; nothing sideways at 390 px. Each test puts back what it changed.
 */

/** The sums, on the laptop only (the same on a phone). */
function sums(name: string, body: () => void) {
  test(name, ({ device }) => {
    test.skip(device !== 'laptop', 'sums: the same on a phone')
    body()
  })
}

sums('the bar finds panels by name, pages by the one matcher, and questions for the Archivist', () => {
  expect(panelsFor('loot', false).map((p) => p.id)).toEqual(['loot'])
  expect(panelsFor('timers', false)[0].id).toBe('timers')
  expect(panelsFor('common room', false)).toEqual([])
  expect(panelsFor('common room', true)[0].id).toBe('commonroom')
  expect(panelsFor('>loot', true)).toEqual([])
  expect(tonightPanel('journey')?.id).toBe('datetime')
  expect(TONIGHT_BUTTONS.map((p) => p.label)).toEqual(['Show players', 'Dice', 'The party', 'Party loot', 'Music', 'Date and time'])
  const pages = [
    { name: 'Mother Hennet' },
    { name: 'Mother Hennet’s Soup-Pot' },
    { name: 'Hennet template', template: true },
    { name: 'Cinderford', aliases: ['The Ford'] },
  ]
  expect(pagesFor('hennet', pages).map((p) => p.name)).toEqual(['Mother Hennet', 'Mother Hennet’s Soup-Pot'])
  expect(pagesFor('ford', pages).map((p) => p.name)).toEqual(['Cinderford'])
  expect(pagesFor('>show hennet', pages)).toEqual([])
  // Folded once per list: the same list answers again from what it kept.
  expect(pagesFor('soup', pages).map((p) => p.name)).toEqual(['Mother Hennet’s Soup-Pot'])
  // The Archivist only for a question, or when nothing at all was found (T3): a page's name of three words is no question.
  expect(asksArchivist('who wants the party dead?', true)).toBe(true)
  expect(asksArchivist('The Emperor’s Digs', true)).toBe(false)
  expect(asksArchivist('The Emperor’s Digs', false)).toBe(true)
  expect(asksArchivist('2d6+3', false)).toBe(false)
  expect(asksArchivist('>give Varra the tin', false)).toBe(false)
  expect(asksArchivist('hennet', true)).toBe(false)
})

type Sess = Row & { happened?: string; playedAt?: number; prep?: { strongStart?: string; scenes: { id: string; text: string; done?: boolean }[]; clues: { id: string; text: string; done?: boolean }[]; encounters: { id: string; name: string; foes: unknown[]; fought?: boolean }[] }; lectern?: { combat: { round: number; combatants: { id: string }[] }; presentIds: string[] }; highlights?: { text: string }[]; notes?: string }

const toast = (page: Page) => page.locator('.undo-toast')
/** A picture of the screen, only when asked for (SHOTS_DIR=<folder>), never on an ordinary run. */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png` })
}
/** The things, by selector, that reach under the open drawer on a laptop (none should: the page makes room for it). */
const besideDrawer = (page: Page, selectors: string[]) =>
  page.evaluate((list) => {
    const drawer = document.querySelector('.tonight-drawer:not([hidden])')!.getBoundingClientRect()
    return list.flatMap((sel) => [...document.querySelectorAll(sel)].filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > drawer.left + 0.5).map(() => sel))
  }, selectors)
const undo = async (page: Page) => {
  await toast(page).getByRole('button', { name: 'Undo' }).last().click()
}

/** Session 1 as a night under way: three scenes, two clues, a fight ready, and two notes. */
async function underWay(page: Page, world: { session: (n: number) => { id: string }; page: (n: string) => { id: string } }) {
  const s1 = world.session(1)
  const s2 = world.session(2)
  const rec = (await getRecord(page, 'sessions', s1.id)) as Sess
  const second = (await getRecord(page, 'sessions', s2.id)) as Sess
  const w = (await getRecord(page, 'worlds', (rec as Row & { worldId: string }).worldId))!
  const prep = rec.prep ?? { scenes: [], clues: [], encounters: [] }
  const candle = world.page('The Last Candle').id
  await patchRecord(page, 'sessions', s1.id, {
    playedAt: undefined,
    startedAt: Date.now() - 30 * 60_000,
    prep: {
      ...prep,
      scenes: [
        { id: 'zz-sc1', text: 'ZZ The muster (morning)', done: false },
        { id: 'zz-sc2', text: 'ZZ The Last Candle (late morning)', done: false, placeId: candle, readAloud: 'ZZ The Last Candle is a long, low room.' },
        { id: 'zz-sc3', text: 'ZZ The trail (afternoon)', done: false },
      ],
      clues: [{ id: 'zz-cl1', text: 'ZZ Sallow pays in new silver', done: false }],
      encounters: [{ id: 'zz-enc', name: 'ZZ Glass-spiders', foes: [{ id: 'zz-f', name: 'ZZ Glass-spider', count: 2, hp: 9, ac: 12 }] }],
    },
    happened: '- 19:12 ZZ The pay notice came to nothing.\n- 19:31 ZZ Gerda saw a shadow by the cage.',
    lectern: { ...(rec.lectern ?? {}), sceneId: undefined, planSceneId: undefined, sceneText: '', presentIds: [], combat: { round: 0, combatants: [] }, rolls: [] },
  })
  return async () => putBack(page, 'sessions', [[s1.id, rec], [s2.id, second]]).then(() => putBack(page, 'worlds', [[w.id, w]]))
}

const lecternOf = (world: { slug: string; session: (n: number) => { id: string } }) => `/w/${world.slug}/s/${world.session(1).id}/lectern`

async function onTonight(page: Page) {
  await page.evaluate(() => localStorage.setItem('lectern.view', 'tonight'))
}
async function backToPanels(page: Page) {
  await page.evaluate(() => localStorage.setItem('lectern.view', 'panels'))
}

test('Tonight opens the Lectern: the scene, Next scene, the night so far, and nothing sideways', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    await expect(page.getByRole('heading', { level: 1, name: /Tonight/ })).toBeVisible()
    // The four layouts are not here: they wait under More… › Every panel.
    await expect(page.getByRole('group', { name: 'Lectern layout' })).toHaveCount(0)
    const scene = page.getByRole('region', { name: 'The scene' })
    await expect(scene.getByRole('heading', { name: /The scene/ })).toBeVisible()
    // So far tonight: the notes, newest last; the fight ready; the clue to drop.
    const soFar = page.getByRole('region', { name: 'So far tonight' })
    await expect(soFar.locator('.tonight-notes li').last()).toContainText('ZZ Gerda saw a shadow')
    await expect(soFar.getByRole('button', { name: /ZZ Glass-spiders/ })).toBeVisible()
    // Ticking a clue is the plan's own tick.
    // (A box drawn from the saved plan: it shows the tick once the plan has it.)
    await soFar.getByRole('checkbox', { name: /ZZ Sallow pays/ }).click()
    await expect(soFar.getByRole('checkbox', { name: /ZZ Sallow pays/ })).toBeChecked()
    await expect.poll(async () => ((await getRecord(page, 'sessions', world.session(1).id)) as Sess).prep?.clues[0].done).toBe(true)

    // First scene, then the next: its place and read-aloud come up, with one Undo.
    await scene.getByRole('button', { name: 'First scene' }).click()
    await expect(scene.locator('.tonight-scene-name')).toHaveText('ZZ The muster (morning)')
    await expect(scene.getByRole('heading', { name: 'Scene 1 of 3' })).toBeVisible()
    await scene.getByRole('button', { name: 'Next scene' }).click()
    await expect(scene.locator('.tonight-scene-name')).toHaveText('ZZ The Last Candle (late morning)')
    await expect(scene.getByRole('textbox', { name: 'Read-aloud text' })).toHaveValue('ZZ The Last Candle is a long, low room.')
    await expect(scene.getByRole('list', { name: 'Tonight’s scenes' }).locator('[aria-current="step"]')).toContainText('ZZ The Last Candle')

    // Nothing scrolls sideways.
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(wide).toBeLessThanOrEqual(0)
    if (device === 'phone') {
      // The quick note is the bar fixed at the foot, as on the Lectern (10b).
      const note = page.locator('.tonight-note .quick-note')
      await expect(note).toHaveCSS('position', 'fixed')
      await shot(page, 'phone-scene')
    } else await shot(page, 'laptop-scene')
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('the bar finds a page in place, rolls into What happened, opens a panel by name, and does only after “>”', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    const bar = page.getByRole('searchbox', { name: 'Find, roll or ask' })

    // A name: the page in place, its GM notes folded, and In this scene.
    await bar.fill('hennet')
    const found = page.locator('.tonight-answers .lectern-found')
    await expect(found.getByRole('link', { name: /Mother Hennet$/ })).toBeVisible()
    if (device === 'laptop') await shot(page, 'laptop-find')
    await found.locator('.present').first().getByRole('button', { name: '+ In this scene' }).click()
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1)) as Sess).lectern?.presentIds).toContain(world.page('Mother Hennet').id)

    // Dice: answered as typed; Enter rolls again and notes it in What happened, with an Undo.
    await bar.fill('2d6+3')
    await expect(page.locator('.tonight-answers .search-answer').first()).toContainText('2d6+3')
    await bar.press('Enter')
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1)) as Sess).happened ?? '').toContain('Rolled 2d6+3')
    await expect(bar).toHaveValue('2d6+3')
    if (device === 'phone') await shot(page, 'phone-roll')
    await undo(page)
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1)) as Sess).happened ?? '').not.toContain('Rolled 2d6+3')

    // A panel by name: Enter opens it in the drawer.
    await bar.fill('loot')
    await expect(page.locator('.tonight-answers')).toContainText('Open Party loot')
    await bar.press('Enter')
    const drawer = page.getByRole('dialog', { name: 'Party loot' })
    await expect(drawer.locator('#lectern-loot')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)

    // An act's words alone only offer the “>”; after it, the act, saying it reaches players and leaves an Undo.
    await bar.fill('+1 day')
    await expect(page.locator('.tonight-answers .search-answer').first()).toContainText('>')
    await bar.fill('>+1 day')
    const act = page.locator('.tonight-answers .search-answer.answer-act').first()
    await expect(act).toContainText('Undo after')
    await expect(page.locator('.tonight-answers .lectern-found')).toHaveCount(0)
    const worldId = world.id
    const before = JSON.stringify(((await getRecord(page, 'worlds', worldId)) as Row & { calendar?: { today?: unknown } }).calendar?.today)
    await bar.press('Enter')
    await expect.poll(async () => JSON.stringify(((await getRecord(page, 'worlds', worldId)) as Row & { calendar?: { today?: unknown } }).calendar?.today)).not.toBe(before)
    await undo(page)
    await expect.poll(async () => JSON.stringify(((await getRecord(page, 'worlds', worldId)) as Row & { calendar?: { today?: unknown } }).calendar?.today)).toBe(before)

    // A question waits in the Archivist's own box.
    await bar.fill('who wants the party dead?')
    await expect(page.locator('.tonight-answers')).toContainText('Ask the Archivist')
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('each of the seven buttons opens the Lectern’s own panel in a drawer, and closes back to the same place', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    const row = page.getByRole('navigation', { name: 'Open a panel beside the scene' })
    const ids: Record<string, string> = { 'Show players': 'show', Dice: 'dice', 'The party': 'party', 'Party loot': 'loot', Music: 'sound', 'Date and time': 'datetime' }
    const closeBy = ['×', 'Escape', 'button'] as const
    let i = 0
    for (const [label, id] of Object.entries(ids)) {
      const button = row.getByRole('button', { name: label, exact: true })
      await button.scrollIntoViewIfNeeded()
      await page.evaluate(() => window.scrollTo(0, Math.min(120, document.documentElement.scrollHeight - window.innerHeight)))
      const y = await page.evaluate(() => window.scrollY)
      await button.click()
      const drawer = page.getByRole('dialog', { name: label })
      await expect(drawer).toBeVisible()
      await expect(button).toHaveAttribute('aria-expanded', 'true')
      // The real panel: the Lectern's own, by its id (the party shows who is at the table too).
      // (Panels opened before wait, hidden, in the drawer: the one showing is the one not hidden.)
      const showing = drawer.locator('.tonight-drawer-panel:not([hidden])')
      if (id !== 'sound' && id !== 'party') await expect(showing.locator(`#lectern-${id}`)).toBeVisible()
      else await expect(showing.locator('.lectern-panel, .soundboard, .card').first()).toBeVisible()
      if (device === 'phone' && id === 'loot') await shot(page, 'phone-drawer')
      if (device === 'laptop' && id === 'loot') await shot(page, 'laptop-drawer')
      // On a laptop the drawer covers nothing: the page ends where it begins, every button of the row still in reach.
      if (device === 'laptop') expect(await besideDrawer(page, ['.tonight-main', '.tonight-panels > button', '.tonight-more > summary', '.tonight-head', '.tonight-answer'])).toEqual([])
      const how = closeBy[i++ % 3]
      if (how === '×') await drawer.getByRole('button', { name: `Close ${label}` }).click()
      else if (how === 'Escape') await page.keyboard.press('Escape')
      else await button.click()
      await expect(drawer).toHaveCount(0)
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
      await expect(button).toBeFocused()
    }
    // One at a time: a second button swaps the panel in the drawer.
    await row.getByRole('button', { name: 'Dice', exact: true }).click()
    await row.getByRole('button', { name: 'Party loot', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Dice' })).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: 'Party loot' })).toBeVisible()
    await page.keyboard.press('Escape')
    // More…: every other panel by name.
    await row.locator('summary', { hasText: 'More…' }).click()
    await page.getByRole('group', { name: 'More panels' }).getByRole('button', { name: 'Timers' }).click()
    await expect(page.getByRole('dialog', { name: 'Timers' }).locator('#lectern-timers')).toBeVisible()
    await page.keyboard.press('Escape')
    // Search's “Go to” a panel opens it in the drawer.
    await open(page, `${lecternOf(world)}?at=lectern-clocks`)
    await expect(page.getByRole('dialog', { name: 'Progress clocks' }).locator('#lectern-clocks')).toBeVisible()
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('a fight from Fights ready: the turn order beside the scene, the turn bar, Next, and Undo', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    await page.getByRole('region', { name: 'So far tonight' }).getByRole('button', { name: /ZZ Glass-spiders/ }).click()
    const side = page.locator('.tonight-side #lectern-initiative')
    await expect(side).toBeVisible()
    await expect(side).toContainText('ZZ Glass-spider 2')
    await expect(toast(page)).toContainText('ZZ Glass-spiders')
    // On a phone the turn order comes in above the scene, and the page goes to it (SESSION-21).
    await expect(toast(page)).toContainText(device === 'phone' ? 'above the scene' : 'beside the scene')
    await expect(side.getByRole('heading').first()).toBeInViewport()
    await side.getByRole('button', { name: 'Start the fight ▶' }).click()
    const bar = page.getByRole('toolbar', { name: 'Combat' })
    await expect(bar).toContainText('Round 1')
    const first = await bar.locator('.fight-bar-turn b').textContent()
    await bar.getByRole('button', { name: 'Next ▶' }).click()
    await expect(bar.locator('.fight-bar-turn b')).not.toHaveText(first ?? '')
    if (device === 'phone') {
      // Sticky at the top with Initiative first (10.2a).
      await expect(page.locator('.tonight-page > .lectern-stick')).toHaveCSS('position', 'sticky')
      const order = await page.evaluate(() => [document.querySelector('.tonight-side')!.getBoundingClientRect().top, document.querySelector('.tonight-scene')!.getBoundingClientRect().top])
      expect(order[0]).toBeLessThan(order[1])
      await shot(page, 'phone-fight')
    } else {
      // Beside the scene, and the page doesn't move on a turn.
      const y = await page.evaluate(() => window.scrollY)
      await bar.getByRole('button', { name: 'Next ▶' }).click()
      expect(await page.evaluate(() => window.scrollY)).toBe(y)
      await shot(page, 'laptop-fight')
      // A panel opened in the fight leaves the turn order and its bar in view beside the drawer, the turn order first.
      const dice = page.getByRole('navigation', { name: 'Open a panel beside the scene' }).getByRole('button', { name: 'Dice', exact: true })
      await dice.click()
      await expect(page.getByRole('dialog', { name: 'Dice' })).toBeVisible()
      expect(await besideDrawer(page, ['.tonight-side', '.tonight-scene', '.lectern-stick', '.tonight-panels > button'])).toEqual([])
      const tops = await page.evaluate(() => [document.querySelector('.tonight-side')!.getBoundingClientRect().top, document.querySelector('.tonight-scene')!.getBoundingClientRect().top])
      expect(tops[0]).toBeLessThanOrEqual(tops[1])
      await bar.getByRole('button', { name: 'Next ▶' }).click({ trial: true })
      await shot(page, 'laptop-fight-drawer')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog', { name: 'Dice' })).toHaveCount(0)
    }
    // Asking for Initiative while the fight is beside the scene goes to that turn order: no second one in a drawer (T9d, T11).
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.getByRole('navigation', { name: 'Open a panel beside the scene' }).locator('summary', { hasText: 'More…' }).click()
    await page.getByRole('group', { name: 'More panels' }).getByRole('button', { name: 'Initiative' }).click()
    await expect(page.getByRole('dialog', { name: 'Initiative' })).toHaveCount(0)
    await expect(side.getByRole('textbox', { name: /^Add combatants/ })).toBeFocused()
    await expect(side).toBeInViewport()
    // Undo of the start takes out exactly the fighters it put in.
    await putBackAll()
    await open(page, `/w/${world.slug}`)
    const restore = await underWay(page, world)
    await open(page, lecternOf(world))
    await page.getByRole('region', { name: 'So far tonight' }).getByRole('button', { name: /ZZ Glass-spiders/ }).click()
    await expect(page.locator('.tonight-side #lectern-initiative')).toBeVisible()
    await undo(page)
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1)) as Sess).lectern?.combat.combatants.length).toBe(0)
    await expect(page.getByRole('region', { name: 'So far tonight' }).getByRole('button', { name: /ZZ Glass-spiders/ })).toBeVisible()
    await restore()
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('the quick note and its chip, and Every panel and back, remembered', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    const note = page.getByRole('textbox', { name: 'Quick note' })
    await note.fill('Odile died in the night')
    await expect(page.getByRole('button', { name: 'Odile Fairweather died? Record it…' })).toBeVisible()
    await note.press('Enter')
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1)) as Sess).happened ?? '').toContain('Odile died in the night')
    await expect(page.getByRole('region', { name: 'So far tonight' }).locator('.tonight-notes li').last()).toContainText('Odile died in the night')
    if (device === 'phone') {
      // The drawer stands on the note bar: the note can still be typed in with a panel open.
      await page.getByRole('navigation', { name: 'Open a panel beside the scene' }).getByRole('button', { name: 'Dice', exact: true }).click()
      const [drawerFoot, noteTop] = await page.evaluate(() => [document.querySelector('.tonight-drawer')!.getBoundingClientRect().bottom, document.querySelector('.tonight-note .quick-note')!.getBoundingClientRect().top])
      expect(drawerFoot).toBeLessThanOrEqual(noteTop + 1)
      await note.fill('ZZ typed with the dice open')
      await expect(note).toHaveValue('ZZ typed with the dice open')
      await note.fill('')
      await page.getByRole('dialog', { name: 'Dice' }).getByRole('button', { name: 'Close Dice' }).click()
    }

    // Every panel: the four layouts as they were, kept after a reload.
    await page.getByRole('navigation', { name: 'Open a panel beside the scene' }).locator('summary', { hasText: 'More…' }).click()
    await page.getByRole('group', { name: 'More panels' }).getByRole('button', { name: /Every panel/ }).click()
    await expect(page.getByRole('group', { name: 'Lectern layout' })).toBeVisible()
    await open(page, lecternOf(world))
    await expect(page.getByRole('group', { name: 'Lectern layout' })).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('lectern.view'))).toBe('panels')
    // And back.
    await page.getByRole('button', { name: 'Back to Tonight' }).click()
    await expect(page.getByRole('heading', { level: 1, name: /Tonight/ })).toBeVisible()
    await open(page, lecternOf(world))
    await expect(page.getByRole('heading', { level: 1, name: /Tonight/ })).toBeVisible()
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('the two-minute box: Finish the night marks it played with one Undo, and the whole checklist is one tap behind', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  const s2 = world.session(2).id
  try {
    const second = (await getRecord(page, 'sessions', s2)) as Sess
    // A next session with no strong start of its own, so the opening becomes it.
    await patchRecord(page, 'sessions', s2, { prep: { ...(second.prep ?? { scenes: [], clues: [], encounters: [] }), strongStart: '' } })
    const asItWas = (await getRecord(page, 'sessions', s2)) as Sess
    await onTonight(page)
    await open(page, lecternOf(world))
    const wrap = device === 'phone' ? page.locator('.wrap-up-foot').getByRole('button', { name: 'Wrap up' }) : page.locator('.tonight-head').getByRole('button', { name: 'Wrap up' })
    await wrap.click()
    const box = page.getByRole('dialog', { name: 'Wrap up the night' })
    await expect(box).toContainText('ZZ The pay notice came to nothing.')
    await expect(box).toContainText('Carries over to #2')
    await expect(box).toContainText('1 fight not yet fought')
    await box.getByRole('textbox', { name: 'What happened, in a line or two' }).fill('ZZ The pay came to nothing.')
    await box.getByRole('textbox', { name: 'An award' }).fill('ZZ Bravest Fool')
    await box.getByRole('button', { name: 'Add' }).click()
    await box.getByRole('textbox', { name: 'Next time opens with' }).fill('ZZ Dusk at the Barrow mouth.')
    if (device === 'laptop') await shot(page, 'laptop-wrap')
    await box.getByRole('button', { name: 'Finish the night' }).click()
    await expect(box).toHaveCount(0)
    await expect(toast(page)).toContainText('#1 marked played')
    const done = (await getRecord(page, 'sessions', s1)) as Sess
    expect(done.playedAt).toBeTruthy()
    expect(done.happened).toContain('- In short: ZZ The pay came to nothing.')
    expect(done.highlights?.map((h) => h.text)).toContain('ZZ Bravest Fool')
    expect(((await getRecord(page, 'sessions', s2)) as Sess).prep?.strongStart).toBe('ZZ Dusk at the Barrow mouth.')
    // One Undo takes it all back.
    await undo(page)
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1)) as Sess).playedAt).toBeFalsy()
    const back = (await getRecord(page, 'sessions', s1)) as Sess
    expect(back.happened).not.toContain('In short')
    expect((back.highlights ?? []).map((h) => h.text)).not.toContain('ZZ Bravest Fool')
    // (The next session goes back just after this one.)
    await expect.poll(async () => ((await getRecord(page, 'sessions', s2)) as Sess).prep).toEqual(asItWas.prep)

    // The whole checklist, one tap behind.
    await wrap.click()
    await page.getByRole('dialog', { name: 'Wrap up the night' }).getByRole('button', { name: 'The whole checklist' }).click()
    await expect.poll(() => page.url()).toContain(`/s/${s1}`)
    await expect(page.getByRole('heading', { name: /Before you finish/ })).toBeVisible()
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

/* ——— Round 4's fixes to Tonight (FIX-R4T: T1 to T17) ——— */

const more = (page: Page) => page.getByRole('navigation', { name: 'Open a panel beside the scene' }).locator('summary', { hasText: 'More…' })
const morePanel = async (page: Page, name: string | RegExp) => {
  await more(page).click()
  await page.getByRole('group', { name: 'More panels' }).getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).click()
}
const wrapButton = (page: Page, device: string) => (device === 'phone' ? page.locator('.wrap-up-foot').getByRole('button', { name: 'Wrap up' }) : page.locator('.tonight-head').getByRole('button', { name: 'Wrap up' }))

test('the two-minute box asks before throwing away what was typed, and Enter in the award box adds the award (T1)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    await wrapButton(page, device).click()
    const box = page.getByRole('dialog', { name: 'Wrap up the night' })
    await box.getByRole('textbox', { name: 'What happened, in a line or two' }).fill('ZZ The pay came to nothing.')
    // Escape asks first, and Keep editing keeps every word.
    await page.keyboard.press('Escape')
    await expect(box.getByRole('alert')).toContainText('Throw it away?')
    await box.getByRole('button', { name: 'Keep editing' }).click()
    await expect(box.getByRole('textbox', { name: 'What happened, in a line or two' })).toHaveValue('ZZ The pay came to nothing.')
    // A tap on the dimmed page asks too.
    await page.mouse.click(5, device === 'phone' ? 30 : 400)
    await expect(box.getByRole('alert')).toContainText('Throw it away?')
    await box.getByRole('button', { name: 'Keep editing' }).click()
    await expect(box).toBeVisible()
    // Enter in the award box adds the award and never finishes the night.
    await box.getByRole('textbox', { name: 'An award' }).fill('ZZ Bravest Fool')
    await box.getByRole('textbox', { name: 'An award' }).press('Enter')
    await expect(box.locator('.tonight-award-list')).toContainText('ZZ Bravest Fool')
    await expect(box).toBeVisible()
    expect(((await getRecord(page, 'sessions', s1)) as Sess).playedAt).toBeFalsy()
    // Throw it away closes it, with nothing written.
    await page.keyboard.press('Escape')
    await box.getByRole('button', { name: 'Throw it away' }).click()
    await expect(box).toHaveCount(0)
    expect(((await getRecord(page, 'sessions', s1)) as Sess).happened).not.toContain('In short')
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('a panel in the drawer keeps what was typed: Escape in its box, another panel, closing and opening again (T2)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    await morePanel(page, 'Call for a roll')
    const drawer = page.getByRole('dialog', { name: 'Call for a roll' })
    const line = drawer.getByRole('textbox', { name: 'Call for a roll' })
    await line.fill('@all roll perception 15')
    // Escape in a box holding words leaves the drawer open.
    await line.press('Escape')
    await expect(drawer).toBeVisible()
    await expect(line).toHaveValue('@all roll perception 15')
    // Another panel, then back (by the bar, as More… may sit under the drawer): the words are still there.
    await page.getByRole('navigation', { name: 'Open a panel beside the scene' }).getByRole('button', { name: 'Dice', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Dice' })).toBeVisible()
    await expect(drawer).toHaveCount(0)
    // A hidden panel is out of the way: nothing in it can be reached.
    await expect(page.getByRole('textbox', { name: 'Call for a roll' })).toHaveCount(0)
    const bar = page.getByRole('searchbox', { name: 'Find, roll or ask' })
    await bar.fill('call for a roll')
    await bar.press('Enter')
    await expect(line).toHaveValue('@all roll perception 15')
    // Closed by its × and opened again: still there.
    await drawer.getByRole('button', { name: 'Close Call for a roll' }).click()
    await expect(drawer).toHaveCount(0)
    expect(await page.evaluate(() => [...document.querySelectorAll('.tonight-drawer input, .tonight-drawer button')].some((el) => (el as HTMLElement).offsetParent !== null))).toBe(false)
    await morePanel(page, 'Call for a roll')
    await expect(line).toHaveValue('@all roll perception 15')
    // Escape from the drawer itself still closes it.
    await drawer.focus()
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('a page name of three words stays on the Lectern, and the Archivist is offered only for a question or when nothing is found (T3)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const w0 = (await getRecord(page, 'worlds', world.id))!
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    const bar = page.getByRole('searchbox', { name: 'Find, roll or ask' })
    await bar.fill('The Last Candle')
    await expect(page.locator('.tonight-answers .lectern-found').getByRole('link', { name: /The Last Candle$/ }).first()).toBeVisible()
    await expect(page.locator('.tonight-answers')).not.toContainText('Ask the Archivist')
    await bar.press('Enter')
    await page.waitForTimeout(300)
    expect(here(page)).toContain('/lectern')
    // A question is still offered, but never the default while pages show.
    await bar.fill('who drinks at the Last Candle?')
    await expect(page.locator('.tonight-answers')).toContainText('Ask the Archivist')
    // Nothing found at all: the Archivist is offered.
    await bar.fill('zzqx wombles of nowhere')
    await expect(page.locator('.tonight-answers')).toContainText('Ask the Archivist')
    // AI tools hidden: never.
    await patchRecord(page, 'worlds', world.id, { hideAi: true })
    await open(page, lecternOf(world))
    await bar.fill('who wants the party dead?')
    await expect(page.locator('.tonight-answers')).toBeVisible()
    await expect(page.locator('.tonight-answers')).not.toContainText('Ask the Archivist')
  } finally {
    await putBack(page, 'worlds', [[world.id, w0]])
    await putBackAll()
    await backToPanels(page)
  }
})

test('Show players’ reveal review opened from the drawer stands above the bars, its buttons in view and clickable (T4, T9a)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const w0 = (await getRecord(page, 'worlds', world.id))!
  const hidden = (world.dump.entities as { name: string; type: string; visibility: string; template?: boolean }[]).find((e) => e.visibility === 'gm' && e.type === 'location' && !e.template)!
  try {
    await patchRecord(page, 'worlds', world.id, { showing: null, spread: null, sceneArt: null })
    await onTonight(page)
    await open(page, lecternOf(world))
    await page.getByRole('navigation', { name: 'Open a panel beside the scene' }).getByRole('button', { name: 'Show players', exact: true }).click()
    const drawer = page.getByRole('dialog', { name: 'Show players' })
    await drawer.getByRole('button', { name: /Show something/ }).click()
    await drawer.getByRole('tab', { name: 'Pages' }).click()
    await drawer.getByRole('combobox', { name: 'Find a page to show' }).fill(hidden.name)
    await drawer.locator('.page-picker-list button', { hasText: hidden.name }).first().click()
    const review = page.getByRole('dialog', { name: `Reveal “${hidden.name}” to players and show it?` })
    await expect(review).toBeVisible()
    await shot(page, 'reveal-from-drawer')
    // Both buttons in view, and the topmost thing at their middle is the button itself (no top bar, no tabs over them).
    for (const name of ['Reveal and show', 'Cancel']) {
      const b = review.getByRole('button', { name, exact: true })
      await expect(b).toBeInViewport({ ratio: 1 })
      expect(await b.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return !!top && el.contains(top)
      })).toBe(true)
    }
    // The dimmed page covers the top bar and the tabs too: the review is above every bar of the app.
    expect(await page.evaluate(() => [[innerWidth / 2, 4], [innerWidth / 2, innerHeight - 4], [4, innerHeight / 2]].every(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.modal-backdrop')))).toBe(true)
    await review.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(review).toHaveCount(0)
    expect(((await getRecord(page, 'worlds', world.id)) as { showing?: unknown }).showing ?? null).toBeNull()
  } finally {
    await putBack(page, 'worlds', [[world.id, w0]])
    await putBackAll()
    await backToPanels(page)
  }
})

test('the two-minute box says truly what players see, and inspiration has its Undo (T5)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  try {
    await patchRecord(page, 'sessions', s1, { visibility: 'gm' })
    await onTonight(page)
    await open(page, lecternOf(world))
    await wrapButton(page, device).click()
    const box = page.getByRole('dialog', { name: 'Wrap up the night' })
    await expect(box).not.toContainText('Nothing here goes to players')
    await expect(box).toContainText('Inspiration reaches players at once')
    await expect(box).not.toContainText('Players can already see this session')
    // Inspiration is given at once, with an Undo.
    const pc = box.locator('.tonight-awards li').first()
    const name = (await pc.locator('.grow').textContent())!.trim()
    const pcId = (world.dump.entities as { id: string; name: string }[]).find((e) => e.name === name)!.id
    const had = ((await getRecord(page, 'entities', pcId)) as Row & { inspiration?: number }).inspiration ?? 0
    await box.getByRole('button', { name: `Give ${name} inspiration` }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', pcId)) as Row & { inspiration?: number }).inspiration ?? 0).toBe(had + 1)
    await expect(toast(page)).toContainText(name)
    await undo(page)
    await expect.poll(async () => ((await getRecord(page, 'entities', pcId)) as Row & { inspiration?: number }).inspiration ?? 0).toBe(had)
    await page.keyboard.press('Escape')
    await expect(box).toHaveCount(0)
    // A session players can already see says so.
    await patchRecord(page, 'sessions', s1, { visibility: 'players' })
    await open(page, lecternOf(world))
    await wrapButton(page, device).click()
    await expect(box).toContainText('Players can already see this session')
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('Enter on a roll notes it in the session this Lectern shows, started or not (T6)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  const s2 = world.session(2).id
  try {
    // Session 1 is under way; the Lectern of session 2 (not started) is open.
    await onTonight(page)
    await open(page, `/w/${world.slug}/s/${s2}/lectern`)
    const bar = page.getByRole('searchbox', { name: 'Find, roll or ask' })
    await bar.fill('3d4+1')
    await expect(page.locator('.tonight-answers .search-answer').first()).toContainText('3d4+1')
    await bar.press('Enter')
    await expect.poll(async () => ((await getRecord(page, 'sessions', s2)) as Sess).happened ?? '').toContain('Rolled 3d4+1')
    expect(((await getRecord(page, 'sessions', s1)) as Sess).happened ?? '').not.toContain('Rolled 3d4+1')
    await expect(toast(page)).toContainText('#2')
    await undo(page)
    await expect.poll(async () => ((await getRecord(page, 'sessions', s2)) as Sess).happened ?? '').not.toContain('Rolled 3d4+1')
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('Finish the night still leaves its Undo when the box’s own writes fail, and says what was not saved (T7)', async ({ page, world, device }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // The database refuses any row holding these words: the box's write fails after the session is marked played.
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      if (JSON.stringify(value ?? null).includes('ZZ-FAIL')) throw new DOMException('refused by the test', 'DataError')
      return key === undefined ? put.call(this, value) : put.call(this, value, key)
    }
  })
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    await wrapButton(page, device).click()
    const box = page.getByRole('dialog', { name: 'Wrap up the night' })
    await box.getByRole('textbox', { name: 'What happened, in a line or two' }).fill('ZZ-FAIL the pay came to nothing.')
    await box.getByRole('button', { name: 'Finish the night' }).click()
    await expect(box).toHaveCount(0)
    await expect(toast(page)).toContainText('#1 marked played')
    await expect(page.locator('.save-warning')).toContainText('ZZ-FAIL the pay came to nothing.')
    expect(((await getRecord(page, 'sessions', s1)) as Sess).playedAt).toBeTruthy()
    await undo(page)
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1)) as Sess).playedAt).toBeFalsy()
    expect(errors).toEqual([])
    await page.locator('.save-warning').getByRole('button', { name: 'Close' }).click()
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('Tonight’s bar reads no maps or pins while it sits idle (T8)', async ({ page, world, device }) => {
  // Counts every read of the pins store from here on.
  await page.addInitScript(() => {
    const w = window as unknown as { pinReads: number }
    w.pinReads = 0
    for (const proto of [IDBObjectStore.prototype, IDBIndex.prototype] as (IDBObjectStore | IDBIndex)[]) {
      for (const m of ['getAll', 'getAllKeys', 'openCursor', 'openKeyCursor', 'count'] as const) {
        const was = (proto as unknown as Record<string, (...a: unknown[]) => unknown>)[m]
        ;(proto as unknown as Record<string, (...a: unknown[]) => unknown>)[m] = function (this: IDBObjectStore | IDBIndex, ...a: unknown[]) {
          const store = 'objectStore' in this ? this.objectStore : this
          if (store.name === 'pins') w.pinReads++
          return was.apply(this, a)
        }
      }
    }
  })
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const pin = (world.dump.pins as { id: string; label: string }[])[0]
  const pin0 = (await getRecord(page, 'pins', pin.id))!
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    await expect(page.getByRole('searchbox', { name: 'Find, roll or ask' })).toBeVisible()
    await page.waitForTimeout(800)
    await page.evaluate(() => ((window as unknown as { pinReads: number }).pinReads = 0))
    // A pin changes (a token moved on a map shown live, say): the idle bar reads nothing.
    // (Written straight into the database, then told to the app as Dexie tells it of another tab's write.)
    const told = () =>
      page.evaluate(() => {
        const all = { from: -Infinity, to: [[]] }
        dispatchEvent(new CustomEvent('x-storagemutated-1', { detail: { 'idb://ttrpg-campaign-manager/pins/': all, 'idb://ttrpg-campaign-manager/pins/worldId': all, 'idb://ttrpg-campaign-manager/pins/mapId': all } }))
      })
    for (let i = 0; i < 3; i++) {
      await patchRecord(page, 'pins', pin.id, { label: `${pin.label} ${i}` })
      await told()
      await page.waitForTimeout(250)
    }
    expect(await page.evaluate(() => (window as unknown as { pinReads: number }).pinReads)).toBe(0)
    // Typed in, it answers (how far between two places needs them).
    const bar = page.getByRole('searchbox', { name: 'Find, roll or ask' })
    await bar.fill('2d6')
    await expect(page.locator('.tonight-answers .search-answer').first()).toContainText('2d6')
    await bar.fill('')
    await page.getByRole('heading', { level: 1, name: /Tonight/ }).click()
    // The check itself works: the top search, open, still watches the pins as before (its behaviour is unchanged).
    if (device === 'phone') await page.getByRole('button', { name: 'Search' }).click()
    else await page.keyboard.press('Control+k')
    await page.getByRole('dialog', { name: 'Search' }).getByRole('textbox').fill('2d6')
    await page.waitForTimeout(800)
    await page.evaluate(() => ((window as unknown as { pinReads: number }).pinReads = 0))
    await told()
    await expect.poll(() => page.evaluate(() => (window as unknown as { pinReads: number }).pinReads)).toBeGreaterThan(0)
    await page.keyboard.press('Escape')
  } finally {
    await putBack(page, 'pins', [[pin.id, pin0]])
    await putBackAll()
    await backToPanels(page)
  }
})

test('Record and Go live from Tonight: the Record chip opens the recorder, which starts and stops; the box’s Finish waits with a Stop button (T9a, T15d)', async ({ page, world, device }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext()
      const tone = ctx.createOscillator()
      const out = ctx.createMediaStreamDestination()
      tone.connect(out)
      tone.start()
      return out.stream
    }
  })
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  const had = (((await getRecord(page, 'sessions', s1))?.recordings ?? []) as { assetId: string }[]).map((r) => r.assetId)
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    await page.getByRole('button', { name: 'Record this session' }).click()
    const drawer = page.getByRole('dialog', { name: 'Recording' })
    await drawer.getByRole('button', { name: /Start recording/ }).click()
    await expect(drawer.getByRole('button', { name: /Stop & save/ })).toBeVisible()
    await page.waitForTimeout(1200)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Recording now: open the recording panel' })).toBeVisible()
    // The two-minute box can't finish while it records: its Stop button is right there.
    await wrapButton(page, device).click()
    const box = page.getByRole('dialog', { name: 'Wrap up the night' })
    await expect(box.getByRole('button', { name: 'Stop the recording first' })).toBeDisabled()
    await box.getByRole('button', { name: 'Stop recording' }).click()
    await expect(box.getByRole('button', { name: 'Finish the night' })).toBeEnabled({ timeout: 15_000 })
    await expect.poll(async () => (((await getRecord(page, 'sessions', s1))?.recordings ?? []) as unknown[]).length, { timeout: 15_000 }).toBe(had.length + 1)
  } finally {
    const after = (((await getRecord(page, 'sessions', s1))?.recordings ?? []) as { assetId: string }[]).filter((r) => !had.includes(r.assetId))
    await putBack(page, 'assets', after.map((r) => [r.assetId, null] as [string, null]))
    await putBackAll()
    await backToPanels(page)
  }
})

test('Finish the night with words, an opener and awards: players get only the awards, and only of a session they can see (T9b)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  const s2 = world.session(2).id
  const finishWith = async (tag: string) => {
    await open(page, lecternOf(world))
    await wrapButton(page, device).click()
    const box = page.getByRole('dialog', { name: 'Wrap up the night' })
    await box.getByRole('textbox', { name: 'What happened, in a line or two' }).fill(`ZZ-SHORT-${tag}`)
    await box.getByRole('textbox', { name: 'An award' }).fill(`ZZ-AWARD-${tag}`)
    await box.getByRole('textbox', { name: 'Next time opens with' }).fill(`ZZ-OPENER-${tag}`)
    await box.getByRole('button', { name: 'Finish the night' }).click()
    await expect(toast(page)).toContainText('#1 marked played')
  }
  /** What a player gets: the session as the server's player_view builds it (src/export/publicCopy.ts is the same list of fields), and the GM's own Player view. */
  const playersGet = async () => {
    const dump = (await readDatabase(page)) as unknown as Record<string, Row[]>
    const rows = { world: dump.worlds.find((w) => w.id === world.id), campaigns: dump.campaigns, entities: dump.entities.filter((e) => e.worldId === world.id), maps: [], pins: [], sessions: dump.sessions.filter((s) => s.worldId === world.id) }
    const copy = JSON.stringify(publicCopy(rows as never).rows.sessions)
    const player = await page.context().newPage()
    await setView(player, world, 'player')
    let seen = ''
    for (const at of [`/w/${world.slug}/s/${s1}`, `/w/${world.slug}/s/${s2}`]) {
      await open(player, at)
      seen += (await player.locator('main').textContent()) ?? ''
    }
    await player.close()
    return copy + seen
  }
  try {
    await onTonight(page)
    // A hidden session: none of it reaches players.
    await patchRecord(page, 'sessions', s1, { visibility: 'gm' })
    await finishWith('HIDDEN')
    let got = await playersGet()
    for (const w of ['ZZ-SHORT-HIDDEN', 'ZZ-AWARD-HIDDEN', 'ZZ-OPENER-HIDDEN']) expect(got).not.toContain(w)
    await putBackAll()
    await open(page, `/w/${world.slug}`)
    await underWay(page, world)
    // A session players already see: the awards, and nothing else.
    await patchRecord(page, 'sessions', s1, { visibility: 'players' })
    await finishWith('SHOWN')
    got = await playersGet()
    expect(got).toContain('ZZ-AWARD-SHOWN')
    for (const w of ['ZZ-SHORT-SHOWN', 'ZZ-OPENER-SHOWN']) expect(got).not.toContain(w)
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('Finish’s Undo takes away the next session it made, and puts back only what the box changed in one already waiting (T9c, T15a, T15b)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  const s2 = world.session(2).id
  const campaignId = world.session(1).campaignId
  const later = (await readDatabase(page)).sessions.filter((s) => s.campaignId === campaignId && s.number > 1)
  const rows = await Promise.all(later.map(async (s) => [s.id, (await getRecord(page, 'sessions', s.id))!] as [string, Row]))
  try {
    await onTonight(page)
    // The clue already waits in #2: the box doesn't count it, as Mark as played doesn't carry it again (T15b).
    const second = (await getRecord(page, 'sessions', s2)) as Sess
    const prep2 = second.prep ?? { scenes: [], clues: [], encounters: [] }
    await patchRecord(page, 'sessions', s2, { prep: { ...prep2, strongStart: '', clues: [...prep2.clues, { id: 'zz-there', text: 'ZZ Sallow pays in new silver (from #1)', done: false }] } })
    await open(page, lecternOf(world))
    await wrapButton(page, device).click()
    let box = page.getByRole('dialog', { name: 'Wrap up the night' })
    await expect(box).toContainText('Carries over to #2')
    await expect(box).not.toContainText('unfound clue')
    // Finish with an opener; the GM then writes in #2's notes; Undo leaves that writing be (T15a).
    await box.getByRole('textbox', { name: 'Next time opens with' }).fill('ZZ Dusk at the Barrow mouth.')
    await box.getByRole('button', { name: 'Finish the night' }).click()
    await expect(toast(page)).toContainText('#1 marked played')
    await expect.poll(async () => ((await getRecord(page, 'sessions', s2)) as Sess).prep?.strongStart).toBe('ZZ Dusk at the Barrow mouth.')
    await patchRecord(page, 'sessions', s2, { notes: 'ZZ written after Finish' })
    await undo(page)
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1)) as Sess).playedAt).toBeFalsy()
    const after = (await getRecord(page, 'sessions', s2)) as Sess
    expect(after.notes).toBe('ZZ written after Finish')
    expect(after.prep?.strongStart ?? '').toBe('')

    // No session waiting: Finish makes #2 afresh, and its Undo takes it away again (T9c).
    await putBack(page, 'sessions', later.map((s) => [s.id, null] as [string, null]))
    await open(page, lecternOf(world))
    await wrapButton(page, device).click()
    box = page.getByRole('dialog', { name: 'Wrap up the night' })
    await box.getByRole('textbox', { name: 'Next time opens with' }).fill('ZZ A new morning.')
    await box.getByRole('button', { name: 'Finish the night' }).click()
    await expect(toast(page)).toContainText('#1 marked played')
    const made = async () => (await readDatabase(page)).sessions.filter((s) => s.campaignId === campaignId && s.number > 1)
    await expect.poll(async () => (await made()).length).toBe(1)
    expect(((await getRecord(page, 'sessions', (await made())[0].id)) as Sess).prep?.strongStart).toBe('ZZ A new morning.')
    await undo(page)
    await expect.poll(async () => (await made()).length).toBe(0)
    expect(((await getRecord(page, 'sessions', s1)) as Sess).playedAt).toBeFalsy()
  } finally {
    const stray = (await readDatabase(page)).sessions.filter((s) => s.campaignId === campaignId && s.number > 1 && !later.some((l) => l.id === s.id))
    await putBack(page, 'sessions', [...stray.map((s) => [s.id, null] as [string, null]), ...rows])
    await putBackAll()
    await backToPanels(page)
  }
})

test('a one-shot’s box finishes and resets (T15c, SESSION-34)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const w0 = (await getRecord(page, 'worlds', world.id))!
  try {
    await patchRecord(page, 'worlds', world.id, { gmScreen: { pages: [], rolls: [], ...((w0.gmScreen as object) ?? {}), oneShot: { on: true } } })
    await onTonight(page)
    await open(page, lecternOf(world))
    await wrapButton(page, device).click()
    const box = page.getByRole('dialog', { name: 'Wrap up the night' })
    await expect(box.getByRole('button', { name: 'Finish and reset for the next table' })).toBeVisible()
    await expect(box.getByRole('button', { name: 'Only finish' })).toBeVisible()
    await expect(box.getByLabel('Next time opens with')).toHaveCount(0)
  } finally {
    await putBack(page, 'worlds', [[world.id, w0]])
    await putBackAll()
    await backToPanels(page)
  }
})

test('starting a fight from the drawer moves to the turn order beside the scene, its add box focused (T11)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    await morePanel(page, 'Initiative')
    const drawer = page.getByRole('dialog', { name: 'Initiative' })
    const add = drawer.getByRole('textbox', { name: /^Add combatants/ })
    await add.fill('ZZ Wolf hp 11')
    await add.press('Enter')
    const side = page.locator('.tonight-side #lectern-initiative')
    await expect(side).toContainText('ZZ Wolf')
    await expect(drawer).toHaveCount(0)
    const sideAdd = side.getByRole('textbox', { name: /^Add combatants/ })
    await expect(sideAdd).toBeFocused()
    await expect(side).toBeInViewport()
    // The next one goes straight in.
    await page.keyboard.type('ZZ Second wolf hp 9')
    await page.keyboard.press('Enter')
    await expect(side).toContainText('ZZ Second wolf')
    expect(await page.locator('#lectern-initiative').count()).toBe(1)
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('“Go to” a panel opens it and never closes it, and is used once: back from Every panel the GM’s closed drawer stays closed (T12)', async ({ page, world, device }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    await page.getByRole('navigation', { name: 'Open a panel beside the scene' }).getByRole('button', { name: 'Dice', exact: true }).click()
    const dice = page.getByRole('dialog', { name: 'Dice' })
    await expect(dice).toBeVisible()
    // Search's “Go to the Lectern › Dice” while Dice is open: it stays open.
    if (device === 'phone') await page.getByRole('button', { name: 'Search' }).click()
    else await page.keyboard.press('Control+k')
    await page.getByRole('dialog', { name: 'Search' }).getByRole('textbox').fill('dice')
    await page.getByRole('dialog', { name: 'Search' }).locator('.search-results button', { hasText: 'Go to the Lectern › Dice' }).first().click()
    await expect.poll(() => here(page)).toContain('lectern')
    await page.waitForTimeout(300)
    await expect(dice).toBeVisible()
    // Closed, then Every panel and back: still closed.
    await dice.getByRole('button', { name: 'Close Dice' }).click()
    await expect(dice).toHaveCount(0)
    await morePanel(page, /^Every panel/)
    await page.getByRole('button', { name: 'Back to Tonight' }).click()
    await expect(page.getByRole('heading', { level: 1, name: /Tonight/ })).toBeVisible()
    await page.waitForTimeout(300)
    await expect(dice).toHaveCount(0)
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('going to Every panel during a fight lands on the Fight layout (T13)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  try {
    await page.evaluate(() => localStorage.setItem('lectern.layout', 'talk'))
    await onTonight(page)
    await open(page, lecternOf(world))
    await page.getByRole('region', { name: 'So far tonight' }).getByRole('button', { name: /ZZ Glass-spiders/ }).click()
    await expect(page.locator('.tonight-side #lectern-initiative')).toBeVisible()
    await morePanel(page, /^Every panel/)
    await expect(page.getByRole('group', { name: 'Lectern layout' }).getByRole('button', { name: 'Fight' })).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await page.evaluate(() => localStorage.setItem('lectern.layout', 'all'))
    await putBackAll()
    await backToPanels(page)
  }
})

test('the scene names its map with Open map, and the strong start stays folded under scene 1 (T14)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  const s1 = world.session(1).id
  const maps = (await page.evaluate(
    () =>
      new Promise<{ id: string; locationId?: string }[]>((resolve) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onsuccess = () => {
          const all = req.result.transaction('maps').objectStore('maps').getAll()
          all.onsuccess = () => resolve((all.result as { id: string; locationId?: string }[]).map((m) => ({ id: m.id, locationId: m.locationId })))
        }
      }),
  )) as { id: string; locationId?: string }[]
  const withMap = maps.find((m) => m.locationId && (world.dump.entities as { id: string; type: string }[]).some((e) => e.id === m.locationId && (e.type === 'location' || e.type === 'shop')))!
  try {
    const rec = (await getRecord(page, 'sessions', s1)) as Sess
    await patchRecord(page, 'sessions', s1, { prep: { ...rec.prep!, strongStart: 'ZZ The bell tolls thirteen.' }, lectern: { ...rec.lectern!, sceneId: withMap.locationId } })
    await onTonight(page)
    await open(page, lecternOf(world))
    const scene = page.getByRole('region', { name: 'The scene' })
    await expect(scene.getByRole('link', { name: /Open map/ })).toHaveAttribute('href', new RegExp(`/maps/${withMap.id}$`))
    await expect(scene.locator('.strong-start')).toContainText('ZZ The bell tolls thirteen.')
    await scene.getByRole('button', { name: 'First scene' }).click()
    await expect(scene.getByRole('heading', { name: 'Scene 1 of 3' })).toBeVisible()
    const folded = scene.locator('details.strong-start')
    await expect(folded.locator('summary')).toHaveText('Strong start')
    await folded.locator('summary').click()
    await expect(folded).toContainText('ZZ The bell tolls thirteen.')
    await scene.getByRole('button', { name: 'Next scene' }).click()
    await expect(scene.locator('.strong-start')).toHaveCount(0)
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('More… closes on a tap outside, on Escape (focus back on More…) and after a choice (T16)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  try {
    await onTonight(page)
    await open(page, lecternOf(world))
    const list = page.getByRole('group', { name: 'More panels' })
    await more(page).click()
    await expect(list).toBeVisible()
    await page.getByRole('heading', { level: 1, name: /Tonight/ }).click()
    await expect(list).toBeHidden()
    await more(page).click()
    await expect(list).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(list).toBeHidden()
    await expect(more(page)).toBeFocused()
    await more(page).click()
    await list.getByRole('button', { name: 'Timers', exact: true }).click()
    await expect(list).toBeHidden()
    await expect(page.getByRole('dialog', { name: 'Timers' })).toBeVisible()
  } finally {
    await putBackAll()
    await backToPanels(page)
  }
})

test('on a touch screen 801 px and up the drawer’s × and More… are 44 px (T17)', async ({ page, world, device }) => {
  test.skip(device !== 'laptop', 'a touch tablet: the laptop browser made touchy')
  await open(page, `/w/${world.slug}`)
  const putBackAll = await underWay(page, world)
  try {
    await onTonight(page)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await page.setViewportSize({ width: 900, height: 1100 })
    await open(page, lecternOf(world))
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    const box = await more(page).boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)
    await page.getByRole('navigation', { name: 'Open a panel beside the scene' }).getByRole('button', { name: 'Dice', exact: true }).click()
    const x = await page.getByRole('button', { name: 'Close Dice' }).boundingBox()
    expect(x!.height).toBeGreaterThanOrEqual(44)
    expect(x!.width).toBeGreaterThanOrEqual(44)
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  } finally {
    await page.setViewportSize({ width: 1366, height: 860 })
    await putBackAll()
    await backToPanels(page)
  }
})

test.describe('with players (the pretend cloud)', () => {
  test.describe.configure({ timeout: 120_000 })
  let context: BrowserContext | undefined
  test.afterEach(async () => context?.close())

  test('Go live from Tonight, and stop it again (T9a)', async ({ browser, device }) => {
    const phone = device === 'phone'
    context = await browser.newContext({
      baseURL: `http://localhost:${PORT}`,
      serviceWorkers: 'block',
      viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 },
      ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } : {}),
    })
    await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const page = await context.newPage()
    // A new world made the way a person makes one, shared, with one session under way.
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('The Toll Road')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = new URL(page.url()).pathname
    const row = (await readDatabase(page)).worlds[0] as unknown as Row
    state.worldId = row.id
    await putRows(page, 'worlds', [{ ...row, cloud: { enabled: true } }])
    await putRows(page, 'campaigns', [{ id: 'tn-campaign', worldId: row.id, name: 'The Toll Road', description: '', system: '', status: 'active', createdAt: Date.now() }])
    await putRows(page, 'sessions', [{ id: 'tn-s1', worldId: row.id, campaignId: 'tn-campaign', number: 1, title: 'The Toll Bridge', date: '', notes: '', happened: '', recap: '', visibility: 'gm', entityIds: [], recordings: [], startedAt: Date.now(), createdAt: Date.now() }])
    const liveNow = () => page.evaluate((k) => sessionStorage.getItem(k), `codex.liveSession.${row.id}`)
    await open(page, `${w}/s/tn-s1/lectern`)
    await expect(page.getByRole('heading', { level: 1, name: /Tonight/ })).toBeVisible()
    await page.getByRole('button', { name: 'Go live to players' }).click()
    await expect.poll(liveNow).toBe('tn-s1')
    await expect(page.locator('.tonight-head')).toContainText('Live to players')
    await page.locator('.tonight-head').getByRole('button', { name: /Stop/ }).click()
    await expect.poll(liveNow).toBeNull()
    await expect(page.getByRole('button', { name: 'Go live to players' })).toBeVisible()
  })
})
