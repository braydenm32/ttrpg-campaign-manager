import { expect, here, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import { CALENDAR_PRESETS, toDays } from '../src/calendar'
import { atParam, changeDays, changeList, endOf, eventAt, existsAt, hasTime, movePatch, moveWhen, nowDay, pinAt, readAt, readWhen, shapeAt, snapDay, spanText, stageAt, startOf, timeRange, whenOfDay, whenText, withStage } from '../src/mapTime'
import type { Entity, Pin, WorldCalendar } from '../src/db'

/**
 * Maps through time (src/mapTime.ts, src/mapTimeBar.tsx), on a laptop.
 *
 * Without a browser: a date covers a year, a month or a day; a thing is on the map from its first
 * date to its last; its stages take over one after another, and moving it changes only the stage
 * showing; the days things change, the stretch the bar covers (never past today for a reader), the
 * date in the address, and what the timeline says about a day.
 *
 * In the example world: the continent's borders move with the bar (the Regency holds the ash country
 * until the Treaty of Ashes, the Rent isn't there before the night of Cinders), the bar steps from
 * change to change and keeps its date in the address, and a pin can be given dates and a move, which
 * dragging then changes for that date alone. In the player view a GM-only thing's dates never mark
 * the bar, the bar stops at today, and a pin that isn't there yet isn't drawn or printed.
 *
 * Each test puts back what it changed (straight in the database), since tests in one worker share
 * the world.
 */

test.skip(({ device }) => device !== 'laptop', 'the time bar is the same on a phone (the map screen itself is checked by screens.spec.ts)')

const pin = (over: Partial<Pin>): Pin => ({ id: 'p', worldId: 'w', mapId: 'm', label: 'A pin', kind: 'point', position: [1, 1], color: '#e0b354', visibility: 'players', note: '', ...over })

/** Twelve months of thirty days, like the example's. */
const CAL: WorldCalendar = { months: Array.from({ length: 12 }, (_, i) => ({ name: `Month${i + 1}`, days: 30 })), weekdays: ['One', 'Two'], era: 'AW', moons: [], today: { year: 3011, month: 8, day: 14 } } as unknown as WorldCalendar

test('a date covers a year, a month or a day, with a calendar and without one', () => {
  expect(startOf(CAL, { year: 2994 })).toBe(2994 * 360)
  expect(endOf(CAL, { year: 2994 })).toBe(2995 * 360 - 1)
  expect(startOf(CAL, { year: 2994, month: 2 })).toBe(2994 * 360 + 60)
  expect(endOf(CAL, { year: 2994, month: 2 })).toBe(2994 * 360 + 89)
  expect(startOf(CAL, { year: 2994, month: 2, day: 14 })).toBe(2994 * 360 + 73)
  expect(endOf(CAL, { year: 2994, month: 2, day: 14 })).toBe(2994 * 360 + 73)
  // a month the calendar no longer has counts as the whole year; a day past the month's end as its last
  expect(startOf(CAL, { year: 2994, month: 40, day: 3 })).toBe(2994 * 360)
  expect(startOf(CAL, { year: 2994, month: 0, day: 99 })).toBe(2994 * 360 + 29)
  // no calendar: years of 360 days, as on the timeline, and only the year counts
  expect(startOf(undefined, { year: 10, month: 3, day: 4 })).toBe(3600)
  expect(endOf(undefined, { year: 10 })).toBe(3959)
  expect(whenText(CAL, { year: 2994 })).toBe('2994 AW')
  expect(whenText(CAL, { year: 2994, month: 2 })).toBe('Month3 2994 AW')
  expect(whenText(CAL, { year: 2994, month: 2, day: 14 })).toBe('14 Month3 2994 AW')
  expect(whenText(undefined, { year: 2994, month: 2, day: 14 })).toBe('2994')
  expect(whenOfDay(CAL, 2994 * 360)).toEqual({ year: 2994 })
  expect(whenOfDay(CAL, 2994 * 360 + 73)).toEqual({ year: 2994, month: 2, day: 14 })
  expect(nowDay(CAL)).toBe(toDays(CAL, CAL.today!))
  expect(nowDay(undefined)).toBe(Infinity)
  // a real calendar with leap years reads the same way
  const earth = CALENDAR_PRESETS.earth?.calendar ?? Object.values(CALENDAR_PRESETS)[0].calendar
  expect(endOf(earth, { year: 2024 }) - startOf(earth, { year: 2024 })).toBeGreaterThanOrEqual(359)
})

test('a thing is on the map from its first date to its last, and its stages take over in turn', () => {
  const town = pin({ since: { year: 1742 }, until: { year: 2994, month: 2 }, stages: [{ at: { year: 2500 }, position: [5, 5] }, { at: { year: 2000 }, position: [3, 3] }] })
  const at = (year: number, day = 0) => year * 360 + day
  expect(existsAt(town, CAL, at(1741, 359))).toBe(false)
  expect(existsAt(town, CAL, at(1742))).toBe(true)
  // "until Month3 2994" lasts to the end of that month
  expect(existsAt(town, CAL, at(2994, 89))).toBe(true)
  expect(existsAt(town, CAL, at(2994, 90))).toBe(false)
  expect(pinAt(town, CAL, at(1700))).toBeUndefined()
  expect(pinAt(town, CAL, at(1800))?.position).toEqual([1, 1])
  // stages are read oldest first, whatever order they were saved in
  expect(pinAt(town, CAL, at(2100))?.position).toEqual([3, 3])
  expect(pinAt(town, CAL, at(2600))?.position).toEqual([5, 5])
  expect(stageAt(town, CAL, at(1800))).toBe(-1)
  expect(stageAt(town, CAL, at(2100))).toBe(1)
  expect(stageAt(town, CAL, at(2600))).toBe(0)
  // off the map it still has a shape (drawn faint while it is being edited)
  expect(shapeAt(town, CAL, at(3000)).position).toEqual([5, 5])
  // a pin with no dates is always there, untouched
  const plain = pin({})
  expect(pinAt(plain, CAL, -1e9)).toBe(plain)
  expect(pinAt(plain, CAL, Infinity)).toBe(plain)
  expect(hasTime(plain)).toBe(false)
  expect(hasTime(town)).toBe(true)
  // dates that came from elsewhere in the wrong shape are no dates
  expect(hasTime(pin({ since: 'soon' as never, stages: [{ at: {} as never }] }))).toBe(false)
  expect(pinAt(pin({ since: { year: 'x' } as never }), CAL, 0)).toBeTruthy()
  expect(spanText(CAL, town)).toBe('1742 AW to Month3 2994 AW')
  expect(spanText(CAL, pin({ since: { year: 2981 } }))).toBe('Since 2981 AW')
  expect(spanText(CAL, pin({ until: { year: 2981 } }))).toBe('Until 2981 AW')
  expect(spanText(CAL, plain)).toBe('')
})

test('moving it changes only the stage showing, and a new stage starts as a copy', () => {
  const realm = pin({ kind: 'region', position: undefined, points: [[0, 0], [0, 9], [9, 9]], stages: [{ at: { year: 3002 }, points: [[0, 0], [0, 5], [5, 5]] }] })
  const before = 2990 * 360
  const after = 3005 * 360
  // before its first stage: its own points change
  expect(movePatch(realm, CAL, before, { points: [[1, 1], [1, 2], [2, 2]] })).toEqual({ points: [[1, 1], [1, 2], [2, 2]] })
  // on a later date: that stage changes, and how it starts stays
  const patch = movePatch(realm, CAL, after, { points: [[7, 7], [7, 8], [8, 8]] })
  expect(patch.points).toBeUndefined()
  expect(patch.stages).toEqual([{ at: { year: 3002 }, points: [[7, 7], [7, 8], [8, 8]] }])
  // a new stage is a copy of how it stands then, in date order; the same date twice adds nothing
  const more = withStage(realm, CAL, { year: 2995 })
  expect(more.map((s) => s.at.year)).toEqual([2995, 3002])
  expect(more[0].points).toEqual(realm.points)
  expect(more[0].points).not.toBe(realm.points)
  expect(withStage(realm, CAL, { year: 3002 })).toBe(realm.stages)
  const later = withStage(realm, CAL, { year: 3010 })
  expect(later[1]).toEqual({ at: { year: 3010 }, points: [[0, 0], [0, 5], [5, 5]] })
  const moved = withStage(pin({ position: [4, 4] }), CAL, { year: 5 })
  expect(moved).toEqual([{ at: { year: 5 }, position: [4, 4] }])
})

test('the bar: the days things change, the stretch it covers, where a drag lands, the address', () => {
  const pins = [
    pin({ id: 'a', label: 'The Regency', kind: 'region', since: { year: 2981 }, stages: [{ at: { year: 3002 } }] }),
    pin({ id: 'b', label: 'Fort Mercy', since: { year: 2996 }, until: { year: 3005, month: 6, day: 20 } }),
    pin({ id: 'c', label: 'Always' }),
  ]
  const gone = 3005 * 360 + 6 * 30 + 20
  expect(changeDays(pins, CAL)).toEqual([2981 * 360, 2996 * 360, 3002 * 360, gone])
  expect(changeList(pins, CAL, (p) => p.label).map((x) => x.text)).toEqual(['The Regency appears', 'Fort Mercy appears', 'The Regency changes shape', 'Fort Mercy is gone'])
  const range = timeRange(pins, CAL)!
  expect(range.lo).toBeLessThan(2981 * 360)
  expect(range.hi).toBeGreaterThan(nowDay(CAL))
  // nothing dated: no bar to draw
  expect(timeRange([pins[2]], CAL)).toBeUndefined()
  // a reader's bar stops at today, even when something they can see is dated after it
  const ahead = [...pins, pin({ id: 'd', until: { year: 3050 } })]
  expect(timeRange(ahead, CAL)!.hi).toBeGreaterThan(3050 * 360)
  expect(timeRange(ahead, CAL, [], nowDay(CAL))!.hi).toBe(nowDay(CAL))
  // a drag lands on whole years over a long stretch, and on a change when one is close
  expect(snapDay(CAL, 2990 * 360 + 100, range, [])).toBe(2990 * 360)
  expect(snapDay(CAL, gone + 40, range, changeDays(pins, CAL))).toBe(gone)
  expect(snapDay(CAL, 100.4, { lo: 0, hi: 400 }, [])).toBe(100)
  // the address
  expect(atParam({ year: 2994 })).toBe('2994')
  expect(atParam({ year: 2994, month: 8, day: 14 })).toBe('2994.9.14')
  expect(readAt('2994.9.14')).toEqual({ year: 2994, month: 8, day: 14 })
  expect(readAt('-200')).toEqual({ year: -200 })
  expect(readAt('2994.9')).toEqual({ year: 2994, month: 8 })
  expect(readAt('next tuesday')).toBeUndefined()
  expect(readAt(null)).toBeUndefined()
  // dates written by hand (the example world's maps)
  expect(readWhen('2981', CAL)).toEqual({ year: 2981 })
  expect(readWhen('Month11 2981', CAL)).toEqual({ year: 2981, month: 10 })
  expect(readWhen('14 month11 2981', CAL)).toEqual({ year: 2981, month: 10, day: 14 })
  expect(readWhen('14 Smarch 2981', CAL)).toBeUndefined()
  // a month taken out of the calendar: later months move up, a date inside it keeps its year
  // the third month taken out
  const without = (d: { year: number; month: number; day: number }) => (d.month === 2 ? undefined : d.month > 2 ? { ...d, month: d.month - 1 } : d)
  expect(moveWhen({ year: 5, month: 4, day: 2 }, without)).toEqual({ year: 5, month: 3, day: 2 })
  expect(moveWhen({ year: 5, month: 2, day: 2 }, without)).toEqual({ year: 5 })
  expect(moveWhen({ year: 5, month: 1, day: 2 }, without)).toEqual({ year: 5, month: 1, day: 2 })
  expect(moveWhen({ year: 5 }, gone)).toEqual({ year: 5 })
})

test('what the timeline says about a day: the event of that day, the one going on, or the last before', () => {
  const ev = (name: string, t: number, t2?: number) => ({ e: { id: name, name } as Entity, t, t2 })
  const events = [ev('The War', 100, 900), ev('The Siege', 300, 400), ev('The Treaty', 900), ev('The Fire', 1200)]
  expect(eventAt(events, 350)).toMatchObject({ how: 'during', event: { e: { name: 'The Siege' } } })
  expect(eventAt(events, 500)).toMatchObject({ how: 'during', event: { e: { name: 'The War' } } })
  expect(eventAt(events, 900.5)).toMatchObject({ how: 'day', event: { e: { name: 'The Treaty' } } })
  expect(eventAt(events, 1000)).toMatchObject({ how: 'after', event: { e: { name: 'The Treaty' } } })
  expect(eventAt(events, 50)).toBeUndefined()
})

type PinRow = Row & Partial<Pin>

function pinsOf(page: Page, mapId: string) {
  return page.evaluate(async (mapId) => {
    const req = indexedDB.open('ttrpg-campaign-manager')
    const idb: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const all: { mapId: string }[] = await new Promise((r) => {
      const g = idb.transaction('pins').objectStore('pins').getAll()
      g.onsuccess = () => r(g.result)
    })
    idb.close()
    return all.filter((p) => p.mapId === mapId)
  }, mapId) as Promise<PinRow[]>
}

const bar = (page: Page) => page.getByRole('group', { name: 'The map through time' })
const jumps = (page: Page) => bar(page).getByRole('combobox', { name: 'Jump to a date' }).locator('option').allTextContents()

test('the example’s borders move with the bar: the Regency holds the ash country until the Treaty', async ({ page, world }) => {
  const map = world.map('Vael Ardith')
  const w = `/w/${world.slug}`
  const pins = (world.dump.pins as unknown as PinRow[]).filter((p) => p.mapId === map.id)
  const regency = pins.find((p) => p.label === 'The Regency of Ardith')!
  expect(regency).toMatchObject({ since: { year: 2981, month: 10, day: 14 }, stages: [{ at: { year: 3002, month: 10, day: 20 } }] })
  expect(regency.stages![0].points!.length).toBeGreaterThan(3)

  // Today: both realms, the Rent, and the bar on today's date.
  await open(page, `${w}/maps/${map.id}`)
  await expect(bar(page)).toBeVisible()
  await expect(bar(page).locator('.time-date')).toHaveText('Today, 14 Ashfall 3011 AW')
  await expect(page.locator('path.realm-pin')).toHaveCount(2)
  await expect(page.locator('.leaflet-marker-icon[title*="The Rent"]')).toHaveCount(1)
  // (the timeline's events arrive a moment after the pins)
  await expect.poll(() => jumps(page)).toContain('14 Frostcall 2981 AW: The Kingslaying')
  // The arrow keys on the bar go from change to change, as ‹ and › do, and don't stick at the first (MAPSBUILD-12).
  {
    const slider = bar(page).getByLabel('The date the map shows')
    const seen = new Set<string>()
    for (let i = 0; i < 3; i++) {
      await slider.press('ArrowLeft')
      await expect.poll(async () => seen.has((await bar(page).locator('.time-date').textContent()) ?? '')).toBe(false)
      seen.add((await bar(page).locator('.time-date').textContent()) ?? '')
    }
    expect(seen.size).toBe(3)
    for (let i = 0; i < 4; i++) {
      await slider.press('ArrowRight')
      await page.waitForTimeout(300)
    }
    await expect(bar(page).locator('.time-date')).toHaveText('Today, 14 Ashfall 3011 AW')
  }
  const list = await jumps(page)
  expect(list).toContain('14 Frostcall 2981 AW: The Regency of Ardith appears')
  expect(list).toContain('14 Ashfall 3002 AW: The Rent appears')
  expect(list.some((x) => x.startsWith('20 Frostcall 3002 AW: ') && x.includes('The Regency of Ardith changes shape') && x.includes('The Ashenreach appears'))).toBe(true)
  // the timeline's events are offered too, and only inside the bar's stretch
  expect(list).toContain('14 Frostcall 2981 AW: The Kingslaying')
  expect(list.some((x) => x.includes('The Conquest of Iskaveth'))).toBe(false)
  await expect(bar(page).getByRole('button', { name: 'Today' })).toHaveCount(0)

  // Back a change at a time: before the Treaty the Ashenreach isn't a realm and the Regency reaches further.
  const now = await page.locator('path.realm-pin').first().getAttribute('d')
  await bar(page).getByRole('button', { name: 'Back to the change before' }).click()
  await expect(bar(page).locator('.time-date')).toHaveText('20 Frostcall 3002 AW')
  await expect(bar(page).locator('.time-caption')).toContainText('The Treaty of Ashes')
  await expect.poll(() => here(page)).toContain('at=3002.11.20')
  await expect(page.locator('path.realm-pin')).toHaveCount(2)
  await bar(page).getByRole('button', { name: 'Back to the change before' }).click()
  await expect(bar(page).locator('.time-date')).toHaveText('14 Ashfall 3002 AW')
  await expect(page.locator('path.realm-pin')).toHaveCount(1)
  expect(await page.locator('path.realm-pin').first().getAttribute('d')).not.toBe(now)
  await expect(page.locator('.leaflet-marker-icon[title*="The Rent"]')).toHaveCount(1)
  // the address opens the same date again (a link, or Back)
  await open(page, `${w}/maps/${map.id}?at=2990`)
  await expect(bar(page).locator('.time-date')).toHaveText('2990 AW')
  await expect(bar(page).locator('.time-caption')).toContainText('During The War of the Empty Throne')
  await expect(page.locator('path.realm-pin')).toHaveCount(1)
  await expect(page.locator('.leaflet-marker-icon[title*="The Rent"]')).toHaveCount(0)
  await open(page, `${w}/maps/${map.id}?at=2975`)
  await expect(page.locator('path.realm-pin')).toHaveCount(0)
  // a realm that isn't there yet says so when it's opened from a link, and is drawn faint
  await open(page, `${w}/maps/${map.id}?at=2975&pin=${regency.id}`)
  await expect(page.locator('.map-panel .pin-dates')).toContainText('Since 14 Frostcall 2981 AW. Not on the map on 2975 AW.')
  await expect(page.locator('path.realm-pin')).toHaveCount(1)
  // Jump to a change, and Today brings the map back as it is now
  await open(page, `${w}/maps/${map.id}?at=2975`)
  await bar(page).getByRole('combobox', { name: 'Jump to a date' }).selectOption({ label: '14 Ashfall 3002 AW: The Rent appears' })
  await expect(bar(page).locator('.time-date')).toHaveText('14 Ashfall 3002 AW')
  await bar(page).getByRole('button', { name: 'Today' }).click()
  await expect(bar(page).locator('.time-date')).toHaveText('Today, 14 Ashfall 3011 AW')
  await expect(page.locator('path.realm-pin')).toHaveCount(2)
  await expect.poll(() => here(page)).not.toContain('at=')
  // the printed copy is the map as it stood on the bar's date
  await open(page, `${w}/print/m/${map.id}?at=2990`)
  await expect(page.locator('.print-map')).toContainText('as it stood in 2990 AW')
  await expect(page.locator('.print-map-lines path')).toHaveCount(1)
  await open(page, `${w}/print/m/${map.id}`)
  await expect(page.locator('.print-map-lines path')).toHaveCount(2)
})

test('a map with nothing dated has no bar until the Time button opens it, and says how to begin', async ({ page, world }) => {
  const map = world.map('Cinderford')
  await open(page, `/w/${world.slug}/maps/${map.id}`)
  await expect(bar(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Time', exact: true }).click()
  await expect(bar(page)).toContainText('Nothing on this map has dates yet')
  await page.getByRole('button', { name: 'Time', exact: true }).click()
  await expect(bar(page)).toHaveCount(0)
})

test('a pin is given dates and a move; dragging it then changes that date alone', async ({ page, world }) => {
  const map = world.map('The Ashenreach')
  const w = `/w/${world.slug}`
  await open(page, `${w}/maps/${map.id}`)
  const before = new Set((await pinsOf(page, map.id)).map((p) => p.id))
  try {
    await page.getByRole('button', { name: 'Pin', exact: true }).click()
    const box = (await page.locator('.leaflet-map').boundingBox())!
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.12)
    // “What is here?” comes first (tests/place-prompt.spec.ts); this pin stays plain
    await page.getByRole('dialog', { name: 'What is here?' }).getByRole('button', { name: 'Just a pin' }).click()
    const editor = page.locator('.pin-editor')
    await expect(editor.getByRole('heading', { name: 'Edit pin' })).toBeVisible()
    await expect.poll(async () => (await pinsOf(page, map.id)).filter((p) => !before.has(p.id)).length).toBe(1)
    const made = (await pinsOf(page, map.id)).find((p) => !before.has(p.id))!
    const start = made.position!

    // "Through time" is folded away until it's wanted
    const times = editor.locator('.pin-times')
    await expect(times.getByLabel('On the map from: year')).toBeHidden()
    await times.locator('summary').click()
    const from = times.getByLabel('On the map from: year')
    await from.fill('3000')
    await from.blur()
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.since).toEqual({ year: 3000 })
    // a month and a day can be said too
    await times.getByLabel('On the map from: month').selectOption({ label: 'Ashfall' })
    await times.getByLabel('On the map from: day').selectOption('14')
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.since).toEqual({ year: 3000, month: 8, day: 14 })
    // the bar shows up as soon as something is dated
    await expect(bar(page).locator('.time-date')).toHaveText('Today, 14 Ashfall 3011 AW')

    // it moves in 3005: the map jumps there, and a drag now changes its spot from then on
    const moves = times.getByLabel('It moves from: year')
    await moves.fill('3005')
    await moves.blur()
    await times.getByRole('button', { name: 'Add this move' }).click()
    await expect(bar(page).locator('.time-date')).toHaveText('3005 AW')
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.stages).toEqual([{ at: { year: 3005 }, position: start }])
    const marker = page.locator('.leaflet-marker-icon:has(.map-pin.active)')
    const mb = (await marker.boundingBox())!
    await page.mouse.move(mb.x + mb.width / 2, mb.y + mb.height / 2)
    await page.mouse.down()
    await page.mouse.move(mb.x + mb.width / 2 + 90, mb.y + mb.height / 2 + 60, { steps: 6 })
    await page.mouse.up()
    await expect.poll(async () => ((await getRecord(page, 'pins', made.id))?.stages as Pin['stages'])?.[0].position).not.toEqual(start)
    const after = (await getRecord(page, 'pins', made.id)) as PinRow
    expect(after.position).toEqual(start)
    expect(after.stages![0].position![1]).toBeGreaterThan(start[1])
    await expect(times.locator('.stage-list li.on')).toContainText('From 3005 AW')

    // "Show" on how it starts goes back to before the move, where it still stands on its first spot
    await times.getByRole('button', { name: 'Show how it starts' }).click()
    await expect(times.locator('.stage-list li.on')).toContainText('From 14 Ashfall 3000 AW')
    const then = (await marker.boundingBox())!
    expect(Math.abs(then.x - mb.x)).toBeLessThan(3)
    // before it appears it is drawn faint while it's open, and gone once it's closed
    await open(page, `${w}/maps/${map.id}?at=2999&pin=${made.id}`)
    await expect(page.locator('.map-pin.active.away')).toHaveCount(1)
    await page.locator('.map-panel').getByRole('button', { name: 'Close' }).click()
    await expect(page.locator(`.leaflet-marker-icon[title="New pin"]`)).toHaveCount(0)
    // its review before revealing says its dates go with it
    await open(page, `${w}/maps/${map.id}?pin=${made.id}`)
    await page.getByRole('button', { name: 'Edit pin' }).click()
    await editor.locator('.vis-control').click()
    await expect(page.getByRole('dialog')).toContainText('Its dates')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    // removing the move leaves how it starts
    await editor.locator('.pin-times').getByRole('button', { name: 'Remove the move of 3005 AW' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', made.id))?.stages).toEqual([])
  } finally {
    const now = await pinsOf(page, map.id)
    await putBack(page, 'pins', now.filter((p) => !before.has(p.id)).map((p) => [p.id, null]))
  }
})

test('reshaping a realm on a date changes its shape from then on, not the shape it began with', async ({ page, world }) => {
  const map = world.map('Vael Ardith')
  const w = `/w/${world.slug}`
  const regency = (world.dump.pins as unknown as PinRow[]).find((p) => p.mapId === map.id && p.label === 'The Regency of Ardith')!
  await open(page, `${w}/maps/${map.id}?pin=${regency.id}`)
  try {
    await page.getByRole('button', { name: 'Edit realm' }).click()
    const editor = page.locator('.pin-editor')
    await expect(editor.locator('.stage-list li.on')).toContainText('From 20 Frostcall 3002 AW')
    await editor.getByRole('button', { name: 'Reshape' }).click()
    const bends = regency.stages![0].points!.length
    await expect(page.locator('.shape-bend:not(.add)')).toHaveCount(bends)
    // (its dots sit close together, so the click goes straight to the small dot, not to whatever is on top at that spot)
    await page.locator('.shape-bend.add').first().dispatchEvent('click')
    await expect.poll(async () => ((await getRecord(page, 'pins', regency.id))?.stages as Pin['stages'])![0].points!.length).toBe(bends + 1)
    expect(((await getRecord(page, 'pins', regency.id)) as PinRow).points).toEqual(regency.points)
    await editor.getByRole('button', { name: 'Put it back' }).click()
    await expect.poll(async () => ((await getRecord(page, 'pins', regency.id))?.stages as Pin['stages'])![0].points!.length).toBe(bends)
    // on a date before the Treaty, the dots are the older outline's
    await editor.locator('.pin-times').getByRole('button', { name: 'Show how it starts' }).click()
    await expect(editor.locator('.stage-list li.on')).toContainText('From 14 Frostcall 2981 AW')
    await expect(page.locator('.shape-bend')).toHaveCount(0)
    await editor.getByRole('button', { name: 'Reshape' }).click()
    await expect(page.locator('.shape-bend:not(.add)')).toHaveCount(regency.points!.length)
  } finally {
    await putBack(page, 'pins', [[regency.id, regency]])
  }
})

test('the timeline’s “Show on map” opens a map that changes with time on the event’s own date', async ({ page, world }) => {
  const map = world.map('Vael Ardith')
  await open(page, `/w/${world.slug}/timeline?view=line`)
  const event = page.locator('.tl-ev', { hasText: 'The Conquest of Iskaveth' })
  await expect(event).toBeVisible()
  await event.click()
  const link = page.locator('.tl-card').getByRole('link', { name: 'Show on map' })
  await expect(link).toHaveAttribute('href', new RegExp(`/maps/${map.id}\\?pin=[^&]+&at=2390\\.9\\.22$`))
})

test.describe('as a player', () => {
  test('a GM-only thing’s dates never mark the bar, the bar stops at today, and what isn’t there yet isn’t drawn or printed', async ({ page, world }) => {
    const map = world.map('Vael Ardith')
    const w = `/w/${world.slug}`
    const base = { worldId: world.id, mapId: map.id, kind: 'point', note: '', color: '#e0b354' }
    const secret: PinRow = { ...base, id: 'test-time-secret', label: 'The Cult’s first altar', position: [300, 300], visibility: 'gm', since: { year: 2500 }, until: { year: 2650 } }
    const shown: PinRow = { ...base, id: 'test-time-shown', label: 'Old Saltmarket', position: [320, 420], visibility: 'players', since: { year: 2700 }, stages: [{ at: { year: 2900 }, position: [420, 520] }] }
    const doomed: PinRow = { ...base, id: 'test-time-doomed', label: 'Bridge of Sighs', position: [360, 640], visibility: 'players', until: { year: 3050 } }
    await open(page, w)
    await putBack(page, 'pins', [
      [secret.id, secret],
      [shown.id, shown],
      [doomed.id, doomed],
    ])
    try {
      // The GM's bar marks every one of them, and reaches past today to the end that is planned.
      await open(page, `${w}/maps/${map.id}`)
      await expect.poll(() => jumps(page)).toContain('2500 AW: The Cult’s first altar appears')
      let list = await jumps(page)
      expect(list).toContain('2700 AW: Old Saltmarket appears')
      expect(list).toContain('3051 AW: Bridge of Sighs is gone')

      // A player: nothing of the secret pin, on the bar or anywhere in the page, and no look past today.
      await setView(page, world, 'player')
      await open(page, `${w}/maps/${map.id}`)
      await expect(bar(page).locator('.time-date')).toHaveText('Today, 14 Ashfall 3011 AW')
      await expect.poll(() => jumps(page)).toContain('2700 AW: Old Saltmarket appears')
      list = await jumps(page)
      expect(list).toContain('2900 AW: Old Saltmarket moves')
      expect(list.some((x) => x.includes('2500') || x.includes('2651') || x.includes('altar'))).toBe(false)
      expect(list.some((x) => x.includes('3051'))).toBe(false)
      await expect(page.getByRole('button', { name: 'Time', exact: true })).toHaveCount(0)
      let all = await page.evaluate(() => document.documentElement.outerHTML)
      expect(all).not.toContain('altar')
      await expect(page.locator('.leaflet-marker-icon[title*="Old Saltmarket"]')).toHaveCount(1)
      // the secret pin's dates don't stretch the bar either: its first mark is the player's own first change
      const first = await bar(page).locator('.time-change').first().evaluate((el) => (el as HTMLElement).style.left)
      expect(Number.parseFloat(first)).toBeLessThan(12)

      // Before it was built it isn't drawn; the secret pin isn't there at its own dates either.
      await open(page, `${w}/maps/${map.id}?at=2600`)
      await expect(bar(page).locator('.time-date')).toHaveText('2600 AW')
      await expect(page.locator('.leaflet-marker-icon[title*="Old Saltmarket"]')).toHaveCount(0)
      await expect(page.locator('.leaflet-marker-icon[title*="Bridge of Sighs"]')).toHaveCount(1)
      all = await page.evaluate(() => document.documentElement.outerHTML)
      expect(all).not.toContain('altar')
      await open(page, `${w}/maps/${map.id}?at=2600&pin=${secret.id}`)
      await expect(page.locator('.map-panel')).toHaveCount(0)
      // a player can read when a thing they see was there, but can't change it
      await open(page, `${w}/maps/${map.id}?pin=${shown.id}`)
      await expect(page.locator('.map-panel .pin-dates')).toContainText('Since 2700 AW')
      await expect(page.locator('.map-panel').getByRole('button', { name: /Edit/ })).toHaveCount(0)
      // The printed player copy follows the date too.
      await open(page, `${w}/print/m/${map.id}?copy=players&at=2600`)
      await expect(page.locator('.print-map')).toContainText('as it stood in 2600 AW')
      await expect(page.locator('.print-map')).not.toContainText('altar')
    } finally {
      await putBack(page, 'pins', [
        [secret.id, null],
        [shown.id, null],
        [doomed.id, null],
      ])
    }
  })
})
