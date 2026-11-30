import { expect, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * The one date step (src/worldDate.ts), on a laptop and a phone: moving the world's date brings the
 * day's weather (the same again when you come back to that day), the GM's own words for the weather
 * reach players word for word, a progress clock that fills by itself fills, a page set to reveal on a
 * world day reveals, one Undo takes it all back, and "Ahead in the world" keeps GM-only events to the
 * GM. Then the Lectern's Date and time panel: the old In-game time and Journey addresses land in it,
 * and Next morning moves the clock and the date. Puts back what it changed.
 */

type CalDate = { year: number; month: number; day: number }
type W = Row & { calendar: { today: CalDate; dailyWeather?: boolean }; weather?: { text: string; on?: CalDate; own?: boolean }; gmScreen?: Record<string, unknown> }
type Clock = { id: string; name: string; segments: number; filled: number; known?: boolean }

/** The next day on the example's calendar (twelve months of thirty days). */
const nextDay = (d: CalDate, n = 1): CalDate => {
  const t = d.year * 360 + d.month * 30 + (d.day - 1) + n
  return { year: Math.floor(t / 360), month: Math.floor((t % 360) / 30), day: (t % 30) + 1 }
}

test('moving the date brings its weather, fills clocks, reveals pages on their day, all with one Undo, and keeps GM-only days to the GM', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/date`)
  const before = (await getRecord(page, 'worlds', world.id)) as W
  const today = before.calendar.today
  // A GM-only page to reveal on tomorrow, an event page (GM only) three days on, and a clock that fills every day.
  const secret = world.dump.entities.find((e) => e.visibility === 'gm' && !e.template && e.type !== 'event')!
  const event = world.dump.entities.find((e) => e.type === 'event' && e.visibility === 'gm' && !e.template)!
  const owner = world.page('Dannic Rook')
  const pages: [string, Row | undefined][] = []
  for (const id of new Set([secret.id, event.id, owner.id])) pages.push([id, await getRecord(page, 'entities', id)])
  const clock: Clock = { id: 'test-ritual', name: 'Test ritual', segments: 4, filled: 0 }
  try {
    await patchRecord(page, 'entities', owner.id, { clocks: [...(((pages.find(([id]) => id === owner.id)![1]!.clocks as Clock[]) ?? [])), clock] })
    await patchRecord(page, 'entities', event.id, { eventWhen: nextDay(today, 3) })
    await patchRecord(page, 'worlds', world.id, {
      calendar: { ...before.calendar, dailyWeather: true },
      gmScreen: { pages: [], rolls: [], ...before.gmScreen, weatherDays: {}, revealOn: { [secret.id]: nextDay(today) } },
    })
    await open(page, `${w}/date`)
    const strip = page.locator('.date-today')

    // Ahead in the world: the GM-only event, marked as the GM's.
    await expect(strip.locator('.ahead-line')).toContainText(event.name)
    await expect(strip.locator('.ahead-line')).toContainText('(GM only) in 3 days')

    // The clock fills a slice every day (set on the Progress clocks page).
    await open(page, `${w}/clocks`)
    await page.getByLabel('How often “Test ritual” fills by itself').selectOption('1')
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as W).gmScreen?.clockFills).toBeTruthy()
    await open(page, `${w}/date`)

    // +1 day: the date, the day's weather, the clock and the reveal, said in one note.
    await strip.getByRole('button', { name: '+1 day' }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as W).calendar.today).toEqual(nextDay(today))
    const after = (await getRecord(page, 'worlds', world.id)) as W
    expect(after.weather?.on).toEqual(nextDay(today))
    const weather = after.weather!.text
    expect(weather.length).toBeGreaterThan(5)
    const note = page.locator('.undo-toast').filter({ hasText: 'It’s now' }).first()
    await expect(note).toContainText('Test ritual: 1 of 4')
    await expect(note).toContainText(`Players can now see: ${secret.name}`)
    expect(((await getRecord(page, 'entities', secret.id)) as Row).visibility).toBe('players')
    expect((((await getRecord(page, 'entities', owner.id)) as Row).clocks as Clock[]).find((c) => c.id === clock.id)!.filled).toBe(1)

    // One Undo: the date, the weather, the clock and the page go back.
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as W).calendar.today).toEqual(today)
    await expect.poll(async () => ((await getRecord(page, 'entities', secret.id)) as Row).visibility).toBe('gm')
    expect((((await getRecord(page, 'entities', owner.id)) as Row).clocks as Clock[]).find((c) => c.id === clock.id)!.filled).toBe(0)

    // The same day again brings the same weather (worked out from the world and the date).
    await strip.getByRole('button', { name: '+1 day' }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as W).calendar.today).toEqual(nextDay(today))
    expect(((await getRecord(page, 'worlds', world.id)) as W).weather!.text).toBe(weather)

    // The GM's own words: kept for the day, and players see them word for word.
    await strip.getByRole('button', { name: 'Write my own' }).click()
    await strip.getByLabel('Today’s weather, in your words').fill('A red mist hangs over the river')
    await strip.getByRole('button', { name: 'Save' }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as W).weather?.text).toBe('A red mist hangs over the river')
    const days = ((await getRecord(page, 'worlds', world.id)) as W).gmScreen!.weatherDays as Record<string, unknown>
    expect(Object.keys(days)).toHaveLength(1)

    const player = await page.context().newPage()
    await setView(player, world, 'player')
    await open(player, w)
    const today2 = player.locator('.today-in-world')
    await expect(today2).toContainText('A red mist hangs over the river')
    // The GM-only event is never in a player's list.
    await expect(player.locator('body')).not.toContainText(event.name)
    await player.close()
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
    await putBack(page, 'entities', pages)
  }
})

test('the Lectern’s Date and time panel: old addresses land in it, Next morning moves the clock and the date', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const s1 = world.session(1)
  await open(page, w)
  const before = (await getRecord(page, 'worlds', world.id)) as W
  try {
    // 20:00, stopped.
    await patchRecord(page, 'worlds', world.id, { gmScreen: { pages: [], rolls: [], ...before.gmScreen, gameClock: { secs: 20 * 3600, at: Date.now(), rate: 1, running: false, look: 'digital', place: 'br' } } })
    await open(page, `${w}/s/${s1.id}/lectern?at=lectern-gametime`)
    await expect(page).toHaveURL(/at=lectern-datetime/)
    const panel = page.locator('#lectern-datetime')
    await expect(panel.getByRole('heading', { name: /Date and time/ })).toBeVisible()
    await expect(panel.locator('.game-clock-mini')).toHaveText('20:00')

    await panel.getByRole('button', { name: 'Next morning' }).click()
    await expect(panel.locator('.game-clock-mini')).toHaveText('08:00')
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as W).calendar.today).toEqual(nextDay(before.calendar.today))
    // Its note offers one Undo, for the clock and the date together.
    const note = page.locator('.undo-toast').filter({ hasText: 'It’s now' }).first()
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', world.id)) as W).calendar.today).toEqual(before.calendar.today)
    await expect(panel.locator('.game-clock-mini')).toHaveText('20:00')

    // The old Journey address opens the Travel fold.
    await open(page, `${w}/s/${s1.id}/lectern?at=lectern-journey`)
    await expect(page.locator('#lectern-journey')).toHaveAttribute('open', '')
    await expect(page.locator('#lectern-journey').getByRole('button', { name: 'Set off' })).toBeVisible()
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})
