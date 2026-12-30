import { expect, open, test, type Page } from './fixtures'
import { allText } from './lib/checks'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack } from './lib/records'
import { leaksIn, secretsOf } from './lib/secrets'

/**
 * The TV (the table screen) and the GM's control of it at the top of the Lectern's Show players
 * (laptop only, with a pretend cloud: nothing leaves the machine):
 *  - the curtain: the TV shows the title card, what the GM shows waits behind it (it isn't sent
 *    anywhere), phones get no fight while it's down, the pieces can be arranged behind it with what
 *    waits up on the copy, and opening it puts it all up;
 *  - the pieces: switched on and off, arranged by hand on the live copy (nothing saved until “Use
 *    this layout”), saved as a layout and put
 *    up again, and the TV shows them where they were put;
 *  - with every piece on, the TV (player view) still shows nothing the GM keeps to themselves.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone (the copy waits for a tap there)')

type Sent = { topic: string; event: string; payload: Record<string, unknown> }
type W = { showing?: { title: string } | null; screen?: { curtain?: boolean; on?: Record<string, boolean>; spots?: Record<string, { x: number; y: number; w: number; h: number }>; layoutId?: string }; gmScreen?: { held?: { showing?: { title: string } }; screenLayouts?: { id: string; name: string }[] } }

const lastTable = (sent: Sent[]) => [...sent].reverse().find((m) => m.event === 'table')?.payload as { combat?: unknown; session?: unknown } | undefined
const toast = (page: Page) => page.locator('.undo-toast')
const worldOf = async (page: Page, id: string) => (await getRecord(page, 'worlds', id)) as unknown as W

async function showPanel(page: Page) {
  const panel = page.locator('#lectern-show')
  const unfold = panel.getByRole('button', { name: /^Open Show players/ })
  if (await unfold.count()) await unfold.click()
  await expect(panel.locator('.tv-controls')).toBeVisible()
  const pick = panel.getByRole('button', { name: /^Show something/ })
  if (await pick.count()) await pick.click()
  return panel
}

test('a world with a cover shows it large and still on the title card of the table screen', async ({ page, world }) => {
  await page.goto('/')
  const picture = world.dump.entities.find((e) => (e as { imageId?: string }).imageId && e.visibility === 'players') as unknown as { imageId: string }
  const was = await patchRecord(page, 'worlds', world.id, { coverId: picture.imageId, showing: null, spread: null, screen: undefined, sceneArt: undefined })
  try {
    for (const [w, h] of [
      [1366, 860],
      [1920, 1080],
      [820, 1180],
    ]) {
      await page.setViewportSize({ width: w, height: h })
      await page.goto(`/screen/${world.slug}`)
      const cover = page.locator('.players-screen .title-cover')
      await cover.evaluate((el: HTMLImageElement) => el.decode())
      const got = await cover.evaluate((el) => {
        const s = getComputedStyle(el)
        return { width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height, opacity: s.opacity, moves: s.animationName }
      })
      // The mark of a screen with nothing on it is 120 px at most, faint, and breathes: a cover is none of these.
      expect(got.width, `${w} px wide`).toBeGreaterThan(Math.min(w * 0.55, 850))
      expect(got.height, `${w} px wide`).toBeGreaterThan(200)
      expect([got.opacity, got.moves]).toEqual(['1', 'none'])
    }
  } finally {
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('the curtain: the TV shows the title card, a picture waits behind it, phones get no fight, and opening it puts it all up', async ({ page, world }) => {
  const rt = await fakeRealtime(page)
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const was = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true }, showing: null, spread: null })
  // A fight under way, with one foe (a name no token in the world has: a “Glass-spider” waits hidden on a map, which would keep it from players).
  await patchRecord(page, 'sessions', s1.id, { lectern: { ...(session.lectern as object), combat: { round: 1, activeId: 'foe-1', combatants: [{ id: 'foe-1', name: 'Marsh eel', init: 12, side: 'foe', conditions: [] }] } } })
  const person = world.dump.entities.find((e) => (e as { imageId?: string }).imageId && e.type === 'npc' && e.visibility === 'players' && !e.template)!
  try {
    await page.evaluate(([id, sid]) => sessionStorage.setItem(`codex.liveSession.${id}`, sid), [world.id, s1.id])
    await open(page, `${w}/s/${s1.id}/lectern`)
    await expect.poll(() => [...rt.joined]).toContain(`realtime:gm:${world.id}`)
    await expect.poll(() => !!lastTable(rt.sent)?.combat).toBe(true)
    const panel = await showPanel(page)
    const copy = panel.locator('.tv-copy')
    await expect(copy).toBeVisible()

    // Down: the TV's copy shows the title card, phones get no fight.
    await panel.getByRole('button', { name: /^Curtain$/ }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).screen?.curtain).toBe(true)
    await expect(copy.locator('.title-card')).toContainText(String(world.world.name))
    await expect.poll(() => lastTable(rt.sent)?.combat ?? null).toBeNull()
    await expect(panel.locator('.show-live')).toHaveText('Curtain down')
    // On a laptop's Lectern the banner above the page is left out (SESSION-2): the panel says it, and has Stop showing.
    await expect(page.locator('.showing-banner')).toBeHidden()

    // A picture shown now waits behind it: not on any screen, not sent.
    await panel.getByRole('searchbox', { name: 'Find a picture' }).fill(person.name)
    await panel.locator('.show-pics .show-thumb', { hasText: person.name }).first().click()
    await expect(toast(page)).toContainText('ready behind the curtain')
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.held?.showing?.title).toBe(person.name)
    expect((await worldOf(page, world.id)).showing ?? null).toBeNull()
    await expect(panel.locator('.tv-curtain-note')).toContainText(person.name)
    await expect(copy.locator('.title-card')).toBeVisible()

    // "Stop showing" (the banner's, in the panel on the Lectern) clears what waits and leaves the curtain down; Undo puts it back.
    await panel.locator('.show-curtain-stop').getByRole('button', { name: 'Stop showing' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.held?.showing ?? null).toBeNull()
    expect((await worldOf(page, world.id)).screen?.curtain).toBe(true)
    await expect(toast(page)).toContainText('It stays down')
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.held?.showing?.title).toBe(person.name)
    expect((await worldOf(page, world.id)).screen?.curtain).toBe(true)

    // Arranged behind the curtain: the copy shows the screen as it will be, with the picture up; the curtain stays down.
    await panel.getByRole('button', { name: 'Arrange' }).click()
    await expect(panel.locator('.tv-arrange-note')).toContainText('The curtain stays down')
    await expect(panel.getByRole('button', { name: 'Open the curtain' })).toHaveCount(0)
    await expect(copy.locator('.title-card')).toHaveCount(0)
    await expect(copy.locator('.screen-show')).toContainText(person.name)
    await panel.getByRole('button', { name: /^What you show\. Drag to move it/ }).focus()
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('Shift+ArrowDown')
    expect((await worldOf(page, world.id)).screen?.spots).toBeUndefined()
    await panel.getByRole('button', { name: 'Use this layout' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).screen?.spots?.show).toMatchObject({ x: 7, y: 17 })
    const held = await worldOf(page, world.id)
    expect(held.screen?.curtain).toBe(true)
    expect(held.showing ?? null).toBeNull()
    expect(held.gmScreen?.held?.showing?.title).toBe(person.name)
    await expect(toast(page)).toContainText('ready behind the curtain')
    await expect(copy.locator('.title-card')).toBeVisible()

    // Opened:the picture goes up, the fight goes back to phones.
    await panel.getByRole('button', { name: 'Open the curtain' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).showing?.title).toBe(person.name)
    const after = await worldOf(page, world.id)
    expect(after.screen?.curtain).toBeFalsy()
    expect(after.gmScreen?.held).toBeUndefined()
    await expect(copy.locator('.title-card')).toHaveCount(0)
    await expect(copy.locator('.screen-show')).toContainText(person.name)
    await expect.poll(() => !!lastTable(rt.sent)?.combat).toBe(true)
  } finally {
    await page.evaluate((id) => {
      sessionStorage.removeItem(`codex.liveSession.${id}`)
      localStorage.removeItem(`codex.room.liveSeen.${id}`)
    }, world.id)
    await putBack(page, 'worlds', [[world.id, was]])
    await putBack(page, 'sessions', [[s1.id, session]])
  }
})

test('the pieces: switched on, arranged on the live copy, saved as a layout and put up again, and the TV shows them where they were put', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const was = await patchRecord(page, 'worlds', world.id, { showing: null, spread: null })
  // Under way tonight, so the title line has a session to name.
  const session = await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now(), playedAt: undefined })
  try {
    await open(page, `${w}/s/${s1.id}/lectern`)
    const panel = await showPanel(page)
    const copy = panel.locator('.tv-copy')

    // Switched on: the title line and the party (no hit points unless ticked).
    await panel.locator('.tv-setup summary').click()
    // (Saved first, then shown: so a click, not check().)
    for (const name of [/^Title/, /^The party/]) {
      const box = panel.getByRole('checkbox', { name })
      await box.click()
      await expect(box).toBeChecked()
    }
    await expect.poll(async () => (await worldOf(page, world.id)).screen?.on).toMatchObject({ title: true, party: true })
    await expect(copy.locator('.screen-party li').first()).toBeVisible()
    await expect(copy.locator('.screen-party-hp')).toHaveCount(0)
    await expect(panel.getByRole('checkbox', { name: /With their hit points/ })).not.toBeChecked()

    // Arranged by hand: every piece starts where the screen would put it, then moves, on this screen only.
    await panel.getByRole('button', { name: 'Arrange' }).click()
    await expect(panel.locator('.tv-arrange-note')).toContainText('Only you see this')
    const title = panel.getByRole('button', { name: /^Title\. Drag to move it/ })
    const spotOf = async (name: RegExp) => {
      const b = (await panel.getByRole('button', { name }).boundingBox())!
      const c = (await copy.boundingBox())!
      return { x: ((b.x - c.x) / c.width) * 100, y: ((b.y - c.y) / c.height) * 100 }
    }
    const from = await spotOf(/^Title\. Drag to move it/)
    await title.focus()
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('Shift+ArrowDown')
    await expect.poll(async () => (await spotOf(/^Title\. Drag to move it/)).x).toBeGreaterThan(from.x + 4)
    // Dragged with the mouse: a tenth of the copy's width moves it a tenth of the screen.
    const party = panel.getByRole('button', { name: /^The party\. Drag to move it/ })
    const partyFrom = await spotOf(/^The party\. Drag to move it/)
    const box = (await party.boundingBox())!
    const width = (await copy.boundingBox())!.width
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + width / 10, box.y + box.height / 2 - 20, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => (await spotOf(/^The party\. Drag to move it/)).x).toBeGreaterThan(partyFrom.x + 8)
    // Nothing of it has reached the table screen (or players) yet.
    expect((await worldOf(page, world.id)).screen?.spots).toBeUndefined()
    await panel.getByRole('button', { name: 'Use this layout' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).screen?.spots?.title).toMatchObject({ x: 7, y: 7 })
    expect((await worldOf(page, world.id)).screen!.spots!.party!.x).toBeGreaterThan(10)

    // Saved as a layout, then the screen left to itself, then the layout put up again.
    await panel.getByRole('button', { name: 'Save this layout' }).click()
    await panel.getByRole('textbox', { name: 'Name of the layout' }).fill('Big map')
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.screenLayouts?.map((l) => l.name)).toEqual(['Big map'])
    const spots = (await worldOf(page, world.id)).screen!.spots
    await panel.getByRole('button', { name: 'By itself' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).screen?.spots).toBeUndefined()
    await expect(copy.locator('.tv-stage')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Big map', exact: true }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).screen?.spots).toEqual(spots)
    await expect(panel.getByRole('button', { name: 'Big map', exact: true })).toHaveAttribute('aria-pressed', 'true')

    // The TV itself: each piece where it was put.
    await open(page, `/screen${w.slice(2)}`)
    const piece = page.locator('.tv-stage .tv-piece.piece-title')
    await expect(piece).toContainText(`Session ${s1.number}`)
    const stage = (await page.locator('.tv-stage').boundingBox())!
    const at = (await piece.boundingBox())!
    expect(Math.abs((at.x - stage.x) / stage.width - 0.07)).toBeLessThan(0.01)
    await expect(page.locator('.tv-stage .tv-piece.piece-party .screen-party li').first()).toBeVisible()
  } finally {
    await putBack(page, 'sessions', [[s1.id, session]])
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('a scene card puts its saved layout up when it starts, and Undo puts back the one before', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const layout = { id: 'test-layout', name: 'Big map', on: { party: true }, spots: { show: { x: 0, y: 0, w: 100, h: 86 }, party: { x: 0, y: 86, w: 100, h: 14 } } }
  const before = (await getRecord(page, 'sessions', s1.id))!
  const prep = before.prep as { scenes: Record<string, unknown>[] }
  const was = await getRecord(page, 'worlds', world.id)
  await patchRecord(page, 'worlds', world.id, { screen: undefined, gmScreen: { pages: [], rolls: [], ...((was!.gmScreen as object) ?? {}), screenLayouts: [layout] } })
  // A plain first scene, but for its layout.
  await patchRecord(page, 'sessions', s1.id, { startedAt: undefined, prep: { ...prep, scenes: prep.scenes.map((x, i) => (i === 0 ? { ...x, done: false, encounterId: undefined, revealIds: [], show: undefined, layoutId: layout.id } : x)) } })
  try {
    await open(page, `${w}/s/${s1.id}/lectern`)
    const scene = page.locator('#lectern-scene')
    await scene.getByRole('button', { name: 'First scene' }).click()
    await expect(scene.locator('h2')).toContainText('Scene 1 of')
    await expect.poll(async () => (await worldOf(page, world.id)).screen?.layoutId).toBe(layout.id)
    expect((await worldOf(page, world.id)).screen?.spots).toEqual(layout.spots)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).screen?.layoutId ?? null).toBeNull()
    expect((await worldOf(page, world.id)).screen?.spots).toBeUndefined()
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test.describe(() => {
  test.use({ view: 'player' })
  test('with every piece on (the party’s hit points too), the TV shows nothing the GM keeps to themselves', async ({ page, world }) => {
    await open(page, `/w/${world.slug}`)
    const on = { show: true, turns: true, timers: true, clock: true, title: true, weather: true, party: true, dice: true }
    const was = await patchRecord(page, 'worlds', world.id, { screen: { on, partyHp: true } })
    try {
      for (const screen of [{ on, partyHp: true }, { on, partyHp: true, spots: { title: { x: 2, y: 2, w: 50, h: 8 }, weather: { x: 53, y: 2, w: 19, h: 8 }, party: { x: 2, y: 86, w: 70, h: 12 }, show: { x: 2, y: 12, w: 70, h: 72 } } }, { on, curtain: true }]) {
        await patchRecord(page, 'worlds', world.id, { screen })
        await open(page, `/screen/${world.slug}`)
        await expect(page.locator('.players-screen')).toBeVisible()
        expect(leaksIn(await allText(page), secretsOf(world.dump)).map((s) => `${s.text} (${s.why})`)).toEqual([])
      }
    } finally {
      await putBack(page, 'worlds', [[world.id, was]])
    }
  })
})
