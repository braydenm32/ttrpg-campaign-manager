import type { Page } from '@playwright/test'
import { expect, open, test, mapTool } from './fixtures'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * A trip from the map (src/mapTrip.tsx), and the journey on players' phones and the table screen:
 *  - on a map with a scale, the GM's Trip tool takes stops (a pin is a stop by name), shows the
 *    distance and the arrival date; "Set out" opens the Lectern's Travel fold with it filled in;
 *    "Skip to arrival" moves the date on, fills the log and moves the party (the scene) to the last
 *    stop's place, and one Undo takes it all back;
 *  - what the GM's app sends phones has the journey only once "Players see how it's going" is
 *    ticked, and names the place only if players can see its page;
 *  - a phone shows it in the Common Room and on its table screen.
 * Laptop only (the same on a phone). Puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type CalDate = { year: number; month: number; day: number }
type Pin = Row & { mapId: string; label: string; entityId?: string; position?: [number, number] }
type Journey = { to: string; toId?: string; distance: number; travelled: number; days: unknown[] }
type Lectern = Row & { sceneId?: string; journey?: Journey; share?: Record<string, unknown> }
type Sess = Row & { prep?: { trip?: { stops: { name?: string; entityId?: string }[]; toId?: string } }; lectern?: Lectern }
type Sent = { topic: string; event: string; payload: Record<string, unknown> }

const todayOf = async (page: Page, id: string) => ((await getRecord(page, 'worlds', id)) as unknown as { calendar: { today: CalDate } }).calendar.today
const sessionOf = async (page: Page, id: string) => (await getRecord(page, 'sessions', id)) as Sess

test('a trip on the map: stops, distance and arrival date; Set out fills in the Lectern; Skip to arrival moves the date and the party, with one Undo', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, w)
  // A map with two pins of places players know, with names found once on it.
  const pins = world.dump.pins as unknown as Pin[]
  const pages = new Map(world.dump.entities.map((e) => [e.id, e]))
  const onMap = (mapId: string) =>
    pins.filter((p) => {
      const e = p.entityId ? pages.get(p.entityId) : undefined
      const name = p.label || e?.name || ''
      return p.position && e && (e.type === 'location' || e.type === 'shop') && e.visibility === 'players' && !e.template && name && pins.filter((q) => q.mapId === mapId && (q.label || pages.get(q.entityId ?? '')?.name) === name).length === 1
    }).filter((p) => p.mapId === mapId)
  const map = world.dump.maps.find((m) => onMap(m.id).length >= 2)!
  expect(map, 'a map with two place pins').toBeTruthy()
  const [a, b] = onMap(map.id)
  const nameOf = (p: Pin) => p.label || pages.get(p.entityId!)!.name
  const mapBefore = (await getRecord(page, 'maps', map.id))!
  const worldBefore = (await getRecord(page, 'worlds', world.id))!
  const sessions: [string, Row | undefined][] = []
  try {
    await patchRecord(page, 'maps', map.id, { scale: { pixels: Number(mapBefore.width) || 1000, distance: 120, unit: 'miles' } })
    await open(page, `${w}/maps/${map.id}`)
    await (await mapTool(page, 'Trip')).click()
    const bar = page.locator('.trip-bar')
    await expect(bar).toBeVisible()
    // It may start at the party's pin: start afresh, from a place of our own.
    const clear = bar.getByRole('button', { name: 'Clear' })
    if (await clear.isEnabled()) await clear.click()
    await page.locator(`.leaflet-marker-icon[title$="${nameOf(a)}"]`).first().click({ force: true })
    await expect(bar).toContainText(`From ${nameOf(a)}`)
    await page.locator(`.leaflet-marker-icon[title$="${nameOf(b)}"]`).first().click({ force: true })
    await expect(bar.locator('.trip-stops')).toHaveText(`${nameOf(a)} → ${nameOf(b)}`)
    await expect(bar.locator('.measure-total')).toContainText('miles')
    await expect(bar).toContainText(/About .*day/)
    await expect(bar).toContainText('arriving about')

    // Set out: the trip goes with the session in hand, and the Lectern's Travel fold has it filled in.
    await bar.getByRole('button', { name: 'Set out' }).click()
    await expect(page).toHaveURL(/\/s\/[^/]+\/lectern\?at=lectern-journey/)
    const sid = page.url().match(/\/s\/([^/]+)\/lectern/)![1]
    // Set out added only the trip, so the session goes back as it is now without it.
    const now = await sessionOf(page, sid)
    sessions.push([sid, { ...now, prep: now.prep && { ...now.prep, trip: undefined } }])
    expect(now.prep?.trip?.toId).toBe(b.entityId)
    const fold = page.locator('#lectern-journey')
    await expect(fold).toHaveAttribute('open', '')
    await expect(fold.locator('.trip-note')).toContainText(`From the map: ${nameOf(a)} → ${nameOf(b)}`)
    await expect(fold.getByLabel('Where to')).toHaveValue(nameOf(b))
    expect(Number(await fold.getByLabel('How far').inputValue())).toBeGreaterThan(0)
    // Forget this trip: the plan is empty again.
    await fold.getByRole('button', { name: 'Forget this trip' }).click()
    await expect(fold.locator('.trip-note')).toHaveCount(0)
    expect((await sessionOf(page, sid)).prep?.trip).toBeUndefined()

    // Skip to arrival, straight from the map, with the party marker where they set out: the trip starts at it.
    const today = await todayOf(page, world.id)
    const sceneBefore = (await sessionOf(page, sid)).lectern?.sceneId
    await putBack(page, 'pins', [[PARTY, { id: PARTY, worldId: world.id, mapId: map.id, label: 'The party', kind: 'point', position: a.position, color: '#4fc3f7', visibility: 'players', note: '', party: true }]])
    await open(page, `${w}/maps/${map.id}`)
    await (await mapTool(page, 'Trip')).click()
    await expect(bar).toContainText('tap each stop along the way')
    await page.locator(`.leaflet-marker-icon[title$="${nameOf(b)}"]`).first().click({ force: true })
    await bar.getByRole('button', { name: 'Skip to arrival' }).click()
    const note = page.locator('.undo-toast').filter({ hasText: `Arrived at ${nameOf(b)}` }).first()
    await expect(note).toContainText(`The party is at ${nameOf(b)} now`)
    await expect.poll(async () => (await sessionOf(page, sid)).lectern?.sceneId).toBe(b.entityId)
    const j = (await sessionOf(page, sid)).lectern!.journey!
    expect(j.toId).toBe(b.entityId)
    expect(j.travelled).toBeCloseTo(j.distance)
    expect(j.days.length).toBeGreaterThan(0)
    expect(await todayOf(page, world.id)).not.toEqual(today)
    // The party marker went where the trip ended.
    await expect.poll(async () => (await getRecord(page, 'pins', PARTY))?.position).toEqual(b.position)

    // One Undo: the date, the journey, the scene and the marker go back.
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => todayOf(page, world.id)).toEqual(today)
    await expect.poll(async () => (await getRecord(page, 'pins', PARTY))?.position).toEqual(a.position)
    await expect.poll(async () => (await sessionOf(page, sid)).lectern?.journey).toBeUndefined()
    expect((await sessionOf(page, sid)).lectern?.sceneId).toBe(sceneBefore)
  } finally {
    await putBack(page, 'maps', [[map.id, mapBefore]])
    await putBack(page, 'worlds', [[world.id, worldBefore]])
    await putBack(page, 'sessions', sessions)
    await putBack(page, 'pins', [[PARTY, null]])
  }
})

const PARTY = 'test-trip-party'

/** The last live table the GM's app sent. */
const lastTable = (sent: Sent[]) => [...sent].reverse().find((m) => m.event === 'table')?.payload as { journey?: { day: number; progress: number; daysLeft?: number; to?: string } } | undefined

test('the journey goes to phones only when ticked, with the place named only if players know it', async ({ page, world }) => {
  const rt = await fakeRealtime(page)
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const session = (await getRecord(page, 'sessions', s1.id))!
  const known = world.playerPages.find((e) => e.type === 'location')!
  const hidden = world.dump.entities.find((e) => e.type === 'location' && e.visibility === 'gm' && !e.template)!
  const was = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  const journey = (to: { id: string; name: string }) => ({ to: to.name, toId: to.id, distance: 60, unit: 'miles', pace: 'foot', travelled: 24, days: [{ n: 1, went: 12, weather: 'Clear' }, { n: 2, went: 12, weather: 'Rain' }] })
  await patchRecord(page, 'sessions', s1.id, { lectern: { ...(session.lectern as object), journey: journey(known), share: { ...((session.lectern as Lectern)?.share ?? {}), journey: undefined } } })
  try {
    await page.evaluate(([id, sid]) => sessionStorage.setItem(`codex.liveSession.${id}`, sid), [world.id, s1.id])
    await open(page, `${w}/s/${s1.id}/lectern?at=lectern-journey`)
    await expect.poll(() => [...rt.joined]).toContain(`realtime:gm:${world.id}`)
    await expect.poll(() => !!lastTable(rt.sent)).toBe(true)
    // Not ticked: nothing of the journey goes.
    expect(lastTable(rt.sent)!.journey).toBeUndefined()

    const fold = page.locator('#lectern-journey')
    const tick = fold.getByRole('checkbox', { name: /Players see how it’s going/ })
    await tick.click()
    await expect(tick).toBeChecked()
    await expect.poll(() => lastTable(rt.sent)?.journey).toEqual({ day: 2, progress: 0.4, daysLeft: expect.any(Number), to: known.name })
    expect(JSON.stringify(lastTable(rt.sent))).not.toMatch(/Rain|encounter/i)

    // A place players haven't seen goes without its name.
    await patchRecord(page, 'sessions', s1.id, { lectern: { ...((await getRecord(page, 'sessions', s1.id))!.lectern as object), journey: journey(hidden) } })
    await open(page, `${w}/s/${s1.id}/lectern?at=lectern-journey`)
    await expect.poll(() => lastTable(rt.sent)?.journey?.day).toBe(2)
    await expect.poll(() => JSON.stringify(rt.sent.filter((m) => m.event === 'table').slice(-1))).not.toContain(hidden.name)
    expect(lastTable(rt.sent)!.journey!.to).toBeUndefined()

    // End journey asks nothing: it goes at once, and the note's Undo puts it back with its log.
    const journeyNow = async () => ((await getRecord(page, 'sessions', s1.id))!.lectern as Lectern).journey
    await fold.getByRole('button', { name: 'End journey' }).click()
    await expect.poll(journeyNow).toBeUndefined()
    await page.locator('.undo-toast').filter({ hasText: 'Journey ended and its log cleared.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await journeyNow())?.days.length).toBe(2)
  } finally {
    await putBack(page, 'sessions', [[s1.id, session]])
    await putBack(page, 'worlds', [[world.id, was]])
  }
})

test('on a player’s phone: how the journey is going, in the Common Room and on the table screen', async ({ page, world }) => {
  await offline(page)
  const rt = await fakeRealtime(page)
  await page.goto('/')
  const copy = await makePlayerCopy(page, world, 'member')
  const say = () =>
    rt.say('table:testcopy', 'table', {
      session: { id: 's-live', number: 7, title: 'The Drowned Bell', campaignId: '' },
      journey: { day: 3, progress: 0.6, daysLeft: 2, to: 'Hollowmere' },
      sentAt: Date.now(),
    })
  try {
    await open(page, `/w/${copy.id}`)
    await expect.poll(() => [...rt.joined]).toContain('realtime:table:testcopy')
    say()
    await expect(page.locator('.room-live .journey-line')).toContainText('Day 3 on the road to Hollowmere, about 2 days to go')

    await open(page, `/screen/${copy.id}`)
    await expect.poll(() => [...rt.joined]).toContain('realtime:table:testcopy')
    say()
    await expect(page.locator('.players-screen .journey-line')).toContainText('Day 3 on the road to Hollowmere')
  } finally {
    await page.evaluate((id) => localStorage.removeItem(`codex.room.liveSeen.${id}`), copy.id)
    await copy.remove()
  }
})
