import { expect, open, setView, test, type Page } from './fixtures'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack } from './lib/records'

/**
 * Scene art and who's speaking (laptop only, with a pretend cloud: nothing leaves the machine):
 *  - scene art from Show players › Scene art goes behind the TV's copy, waits behind the curtain, and
 *    comes down with Take it down (Undo puts it back);
 *  - tapping a face under In this scene (or the same faces inside Show players, 14a) sends who's speaking to phones: someone players can see by
 *    their name and page, someone they haven't met as the name the GM types, never their own name or
 *    page; a line goes with it, Stop takes it down, and nothing about it goes while the curtain is down;
 *  - a planned scene puts up its own scene art when it starts, and Undo takes it down again.
 * The server's side (20261213000000_scene_art.sql) is tested in supabase/tests/scene_art.sql.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')
test.setTimeout(150_000)

type Sent = { topic: string; event: string; payload: Record<string, unknown> }
type Art = { assetId: string; at: number } | null | undefined
type W = { sceneArt?: Art; screen?: { curtain?: boolean }; gmScreen?: { held?: { sceneArt?: Art } } }
type Speaker = { name: string; line?: string; entityId?: string }

const lastTable = (sent: Sent[]) => [...sent].reverse().find((m) => m.event === 'table')?.payload as { speaker?: Speaker; session?: unknown } | undefined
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

test('scene art goes behind the TV and waits behind the curtain; tapping a face shows who is speaking, a stranger only by the name the GM gives', async ({ page, world }) => {
  const rt = await fakeRealtime(page)
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await setView(page, world, 'gm')
  await open(page, w)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const was = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true }, showing: null, spread: null, sceneArt: null, screen: undefined })
  type E = { id: string; name: string; type: string; visibility: string; imageId?: string; template?: boolean }
  const npcs = world.dump.entities as unknown as E[]
  const known = npcs.find((e) => e.imageId && e.type === 'npc' && e.visibility === 'players' && !e.template)!
  const stranger = npcs.find((e) => e.type === 'npc' && e.visibility === 'gm' && !e.template && e.name.length > 4)!
  await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now(), playedAt: undefined, lectern: { ...(session.lectern as object), presentIds: [known.id, stranger.id], speaking: undefined, calledAs: undefined } })
  try {
    await page.evaluate(([id, sid]) => sessionStorage.setItem(`codex.liveSession.${id}`, sid), [world.id, s1.id])
    await open(page, `${w}/s/${s1.id}/lectern`)
    await expect.poll(() => [...rt.joined]).toContain(`realtime:gm:${world.id}`)
    await expect.poll(() => !!lastTable(rt.sent)?.session).toBe(true)
    const panel = await showPanel(page)
    const copy = panel.locator('.tv-copy')

    // Scene art: picked under its own tab, it goes behind the TV.
    await panel.getByRole('tab', { name: 'Scene art' }).click()
    await panel.getByRole('searchbox', { name: 'Find a picture' }).fill(known.name)
    await panel.locator('.show-pics .show-thumb', { hasText: known.name }).first().click()
    await expect(toast(page)).toContainText('scene art is behind the table screen')
    await expect.poll(async () => (await worldOf(page, world.id)).sceneArt?.assetId).toBe(known.imageId)
    await expect(copy.locator('.scene-backdrop')).toHaveCount(1)
    await expect(panel.locator('.scene-art-now')).toContainText('Scene art')

    // Who's speaking: someone players can see goes by their own name and page.
    const present = page.locator('#lectern-present')
    await present.locator('.present', { hasText: known.name }).locator('.speaking-face').click()
    await expect.poll(() => lastTable(rt.sent)?.speaker).toEqual({ id: expect.any(String), name: known.name, entityId: known.id })
    await expect(copy.locator('.speaker-card')).toContainText(known.name)
    // A line they say goes with it.
    await present.getByRole('textbox', { name: `A line ${known.name} says` }).fill('Mind the glass.')
    await present.getByRole('textbox', { name: `A line ${known.name} says` }).press('Enter')
    await expect.poll(() => lastTable(rt.sent)?.speaker?.line).toBe('Mind the glass.')
    await expect(copy.locator('.speaker-card')).toContainText('Mind the glass.')

    // Someone players haven't met: asked for a name first, then a shadow under it, never their own.
    await present.locator('.present', { hasText: stranger.name }).locator('.speaking-face').click()
    await present.getByRole('textbox', { name: `What players call ${stranger.name}` }).fill('the hooded woman')
    await present.getByRole('button', { name: 'Show', exact: true }).click()
    await expect.poll(() => lastTable(rt.sent)?.speaker).toEqual({ id: expect.any(String), name: 'the hooded woman' })
    await expect(copy.locator('.speaker-card.shadow')).toContainText('the hooded woman')
    await expect(copy.locator('.speaker-card')).not.toContainText(stranger.name)
    const everything = JSON.stringify(rt.sent)
    expect(everything).not.toContain(stranger.id)
    expect(everything).not.toContain(stranger.name)
    if (process.env.SHOTS_DIR) {
      const line = present.getByRole('textbox', { name: `A line ${stranger.name} says` })
      await line.fill('You were never meant to find this door.')
      await line.press('Enter')
      await expect.poll(() => lastTable(rt.sent)?.speaker?.line).toBe('You were never meant to find this door.')
      await present.screenshot({ path: `${process.env.SHOTS_DIR}/scene-art-1-in-this-scene.png` })
      await panel.screenshot({ path: `${process.env.SHOTS_DIR}/scene-art-2-show-players.png` })
      const tv = await page.context().newPage()
      await tv.setViewportSize({ width: 1280, height: 720 })
      await tv.goto(`/screen${w.slice(2)}`)
      await expect(tv.locator('.speaker-card')).toContainText('the hooded woman')
      await tv.waitForTimeout(1500)
      await tv.screenshot({ path: `${process.env.SHOTS_DIR}/scene-art-3-tv.png` })
      await tv.close()
    }
    // The name is kept for the next tap, on the GM's own Lectern only.
    await expect.poll(async () => ((await getRecord(page, 'sessions', s1.id))!.lectern as { calledAs?: Record<string, string> }).calledAs?.[stranger.id]).toBe('the hooded woman')

    // The curtain: nobody is speaking on phones, and scene art put up now waits behind it.
    await panel.getByRole('button', { name: /^Curtain$/ }).click()
    await expect.poll(() => lastTable(rt.sent)?.speaker ?? null).toBeNull()
    await panel.getByRole('searchbox', { name: 'Find a picture' }).fill('')
    const other = panel.locator('.show-pics .show-thumb:not(.on)').first()
    await other.click()
    await expect(toast(page)).toContainText('ready behind the curtain')
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.held?.sceneArt?.assetId).toBeTruthy()
    const held = (await worldOf(page, world.id)).gmScreen!.held!.sceneArt!.assetId
    expect((await worldOf(page, world.id)).sceneArt?.assetId).toBe(known.imageId)
    // Tapped again behind the curtain, what waits is taken down (still waiting); Undo puts it back.
    await panel.locator('.show-pics .show-thumb.on').first().click()
    await expect(toast(page)).toContainText('The scene art is down')
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.held?.sceneArt === null).toBe(true)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).gmScreen?.held?.sceneArt?.assetId).toBe(held)
    await panel.getByRole('button', { name: 'Open the curtain' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).sceneArt?.assetId).toBe(held)
    await expect.poll(() => lastTable(rt.sent)?.speaker?.name).toBe('the hooded woman')

    // Stop: nobody is speaking.
    await present.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect.poll(() => lastTable(rt.sent)?.speaker ?? null).toBeNull()
    await expect(copy.locator('.speaker-card')).toHaveCount(0)

    // Take it down, and Undo puts it back.
    await panel.locator('.scene-art-now').getByRole('button', { name: 'Take it down' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).sceneArt ?? null).toBeNull()
    await expect(copy.locator('.scene-backdrop')).toHaveCount(0)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).sceneArt?.assetId).toBe(held)

    // Players' Common Room (the GM previewing it): the art behind the live card, and who's speaking.
    await present.locator('.present', { hasText: known.name }).locator('.speaking-face').click()
    await expect.poll(() => lastTable(rt.sent)?.speaker?.name).toBe(known.name)
    await setView(page, world, 'player')
    await open(page, w)
    const live = page.locator('.room-live')
    await expect(live.locator('.speaker-card')).toContainText(known.name)
    await expect(live.locator('.scene-backdrop')).toHaveCount(1)
    if (process.env.SHOTS_DIR) await live.screenshot({ path: `${process.env.SHOTS_DIR}/scene-art-4-common-room.png` })
  } finally {
    await page.evaluate((id) => {
      sessionStorage.removeItem(`codex.liveSession.${id}`)
      localStorage.removeItem(`codex.room.liveSeen.${id}`)
    }, world.id)
    await putBack(page, 'worlds', [[world.id, was]])
    await putBack(page, 'sessions', [[s1.id, session]])
  }
})

test('the scene’s faces inside Show players (14a) do what In this scene does: a known face by its name, a stranger only by the name the GM gives, a second tap stops', async ({ page, world }) => {
  const rt = await fakeRealtime(page)
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await setView(page, world, 'gm')
  await open(page, w)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const was = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true }, showing: null, spread: null, sceneArt: null, screen: undefined })
  type E = { id: string; name: string; type: string; visibility: string; imageId?: string; template?: boolean }
  const npcs = world.dump.entities as unknown as E[]
  const known = npcs.find((e) => e.imageId && e.type === 'npc' && e.visibility === 'players' && !e.template)!
  const stranger = npcs.find((e) => e.type === 'npc' && e.visibility === 'gm' && !e.template && e.name.length > 4)!
  await patchRecord(page, 'sessions', s1.id, { startedAt: Date.now(), playedAt: undefined, lectern: { ...(session.lectern as object), presentIds: [known.id, stranger.id], speaking: undefined, calledAs: undefined } })
  try {
    await page.evaluate(([id, sid]) => sessionStorage.setItem(`codex.liveSession.${id}`, sid), [world.id, s1.id])
    await open(page, `${w}/s/${s1.id}/lectern`)
    await expect.poll(() => [...rt.joined]).toContain(`realtime:gm:${world.id}`)
    await expect.poll(() => !!lastTable(rt.sent)?.session).toBe(true)
    const panel = page.locator('#lectern-show')
    const unfold = panel.getByRole('button', { name: /^Open Show players/ })
    if (await unfold.count()) await unfold.click()
    const faces = panel.getByRole('group', { name: 'Who’s speaking' })
    await expect(faces.locator('.scene-face')).toHaveText([known.name, stranger.name])
    // “Show something…” sits right under the curtain (15b), and the faces come after it.
    const order = await panel.evaluate((el) => [...el.querySelectorAll('.tv-curtain-button, .show-something, .scene-faces, .tv-copy, .tv-setup')].map((x) => x.className.split(' ')[0]))
    expect(order.filter((c) => c !== 'tv-copy')).toEqual(['tv-curtain-button', 'show-something', 'scene-faces', 'tv-setup'])

    // Someone players can see: their own name and page, the same as In this scene sends.
    await faces.locator('.scene-face', { hasText: known.name }).locator('.speaking-face').click()
    await expect.poll(() => lastTable(rt.sent)?.speaker).toEqual({ id: expect.any(String), name: known.name, entityId: known.id })
    await expect(page.locator('#lectern-present .present', { hasText: known.name }).locator('.speaking-face')).toHaveAttribute('aria-pressed', 'true')
    // A second tap stops.
    await faces.locator('.scene-face', { hasText: known.name }).locator('.speaking-face').click()
    await expect.poll(() => lastTable(rt.sent)?.speaker ?? null).toBeNull()

    // Someone players haven't met: named first, then only a shadow under that name.
    await faces.locator('.scene-face', { hasText: stranger.name }).locator('.speaking-face').click()
    await faces.getByRole('textbox', { name: `What players call ${stranger.name}` }).fill('the hooded woman')
    await faces.getByRole('button', { name: 'Show', exact: true }).click()
    await expect.poll(() => lastTable(rt.sent)?.speaker).toEqual({ id: expect.any(String), name: 'the hooded woman' })
    await expect(faces).toContainText('On screens as the hooded woman')
    const everything = JSON.stringify(rt.sent)
    expect(everything).not.toContain(stranger.id)
    expect(everything).not.toContain(stranger.name)
    await faces.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect.poll(() => lastTable(rt.sent)?.speaker ?? null).toBeNull()
    // In this scene is still where it was, with its own faces.
    await expect(page.locator('#lectern-present .speaking-face')).toHaveCount(2)
  } finally {
    await page.evaluate((id) => sessionStorage.removeItem(`codex.liveSession.${id}`), world.id)
    await putBack(page, 'worlds', [[world.id, was]])
    await putBack(page, 'sessions', [[s1.id, session]])
  }
})

test('a planned scene puts up its own scene art when it starts, and Undo takes it down', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const before = (await getRecord(page, 'sessions', s1.id))!
  const prep = before.prep as { scenes: Record<string, unknown>[] }
  const art = (world.dump.entities as unknown as { imageId?: string; visibility: string }[]).find((e) => e.imageId && e.visibility === 'players')!.imageId!
  const was = await patchRecord(page, 'worlds', world.id, { sceneArt: null, screen: undefined })
  await patchRecord(page, 'sessions', s1.id, { startedAt: undefined, prep: { ...prep, scenes: prep.scenes.map((x, i) => (i === 0 ? { ...x, done: false, encounterId: undefined, revealIds: [], show: undefined, art } : x)) } })
  try {
    await open(page, `${w}/s/${s1.id}/lectern`)
    const scene = page.locator('#lectern-scene')
    await scene.getByRole('button', { name: 'First scene' }).click()
    await expect(scene.locator('h2')).toContainText('Scene 1 of')
    await expect.poll(async () => (await worldOf(page, world.id)).sceneArt?.assetId).toBe(art)
    await toast(page).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await worldOf(page, world.id)).sceneArt ?? null).toBeNull()
  } finally {
    await putBack(page, 'sessions', [[s1.id, before]])
    await putBack(page, 'worlds', [[world.id, was]])
  }
})
