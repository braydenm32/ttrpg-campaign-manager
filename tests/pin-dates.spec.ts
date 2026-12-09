import { expect, open, setView, test, type Page } from './fixtures'
import { getRecord, putBack, type Row } from './lib/records'
import type { Pin, WorldCalendar } from '../src/db'
import { keptBack, playersPin } from '../src/mapTime'

/**
 * What players get of a pin's dates (src/mapTime.ts `playersPin`, the server's `player_pin`), on a laptop.
 *
 * Without a browser: the same pins, calendar and answers as supabase/tests/pin_dates.sql, so the sum
 * on the device and the one on the server can't drift apart. Nothing dated after today in the world
 * goes out (a pin not on the map yet, a last day still to come, a later spot), nor anything marked
 * Private, whenever it is; a world with no today has no "later"; a today that can't be read keeps
 * every dated thing back.
 *
 * In the example world: the GM ticks a last day and a move as their own under "Through time"; in the
 * player view the pin is still on the map where it first stood, its panel and the bar's list say
 * nothing of either, a pin that isn't built yet is nowhere on the screen at any date, and the printed
 * player copy agrees. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone (the map screen itself is checked by screens.spec.ts)')

/** Three months of thirty days; today is 15 Thaw 1400 (months count from 0). */
const CAL = { months: ['Frost', 'Thaw', 'Sun'].map((name) => ({ name, days: 30 })), weekdays: ['One', 'Two'], era: 'AR', today: { year: 1400, month: 1, day: 15 } } as unknown as WorldCalendar
const pin = (over: Record<string, unknown>) => ({ id: 'p', label: 'A pin', kind: 'point', position: [50, 50], visibility: 'players', note: '', ...over }) as unknown as Pin
/** A pin as players get it, down to its dates, its later spots and the Private marks. */
const dates = (over: Record<string, unknown>, cal: WorldCalendar | 'none' = CAL) => {
  const got = playersPin(pin(over), cal === 'none' ? undefined : cal) as (Pin & Record<string, unknown>) | undefined
  if (!got) return null
  return Object.fromEntries(['since', 'until', 'stages', 'sinceGm', 'untilGm'].filter((k) => got[k] !== undefined).map((k) => [k, got[k]]))
}

test('what players get of a pin’s dates: nothing after today, nothing marked Private (the server’s own cases)', () => {
  // Not on the map yet: not sent at all, a Private first day or not.
  expect(dates({ since: { year: 1400, month: 1, day: 16 } })).toBeNull()
  expect(dates({ since: { year: 1401 } })).toBeNull()
  expect(dates({ since: { year: 1500 }, sinceGm: true })).toBeNull()
  // The past goes out whole.
  expect(dates({ since: { year: 1200 }, until: { year: 1300 }, stages: [{ at: { year: 1250 }, position: [51, 51] }] })).toEqual({ since: { year: 1200 }, until: { year: 1300 }, stages: [{ at: { year: 1250 }, position: [51, 51] }] })
  expect(dates({ since: { year: 1400, month: 1, day: 15 } })).toEqual({ since: { year: 1400, month: 1, day: 15 } })
  // "Until this year" and "until this month" aren't over while they run; a month that is over is the past.
  expect(dates({ since: { year: 1400 }, until: { year: 1400 } })).toEqual({ since: { year: 1400 } })
  expect(dates({ since: { year: 1400, month: 1 }, until: { year: 1400, month: 1 } })).toEqual({ since: { year: 1400, month: 1 } })
  expect(dates({ until: { year: 1400, month: 0 } })).toEqual({ until: { year: 1400, month: 0 } })
  expect(dates({ until: { year: 1400, month: 1, day: 14 } })).toEqual({ until: { year: 1400, month: 1, day: 14 } })
  // Its last day is today: still on the map, and that it goes tomorrow stays back.
  expect(dates({ until: { year: 1400, month: 1, day: 15 } })).toEqual({})
  // Later spots up to today, none after.
  expect(dates({ stages: [{ at: { year: 1399 }, position: [1, 1] }, { at: { year: 1400, month: 1, day: 15 }, position: [2, 2] }, { at: { year: 1400, month: 1, day: 16 }, position: [3, 3] }, { at: { year: 1401 }, position: [4, 4] }] })).toEqual({
    stages: [{ at: { year: 1399 }, position: [1, 1] }, { at: { year: 1400, month: 1, day: 15 }, position: [2, 2] }],
  })
  // A month the calendar doesn't have counts as its year.
  expect(dates({ since: { year: 1400, month: 7, day: 3 }, until: { year: 1399, month: 9 } })).toEqual({ since: { year: 1400, month: 7, day: 3 }, until: { year: 1399, month: 9 } })
  // What the GM marked Private stays back, and no mark says so.
  expect(dates({ since: { year: 1300 }, sinceGm: true, until: { year: 1350 }, untilGm: true, stages: [{ at: { year: 1320 }, position: [7, 7], gm: true }, { at: { year: 1330 }, position: [8, 8] }] })).toEqual({ stages: [{ at: { year: 1330 }, position: [8, 8] }] })
  // Dates that can't be read are no dates; a later spot is only its date and place.
  expect(dates({ since: { year: 'soon' }, until: 'never', stages: [{ at: null, position: [9, 9] }, 'words', { at: { year: 1100.4, month: 0.9, day: 2.9 }, points: [[1, 2]], whisper: 'kept on a stage' }] })).toEqual({
    stages: [{ at: { year: 1100, month: 0, day: 2 }, points: [[1, 2]] }],
  })

  // No calendar, or no today in it: nothing is later. What is Private stays back even then.
  const far = { since: { year: 9999 }, until: { year: 9999 }, stages: [{ at: { year: 9999 }, position: [1, 1] }] }
  expect(dates(far, 'none')).toEqual(far)
  expect(dates({ since: { year: 9999 } }, { ...CAL, today: undefined } as WorldCalendar)).toEqual({ since: { year: 9999 } })
  expect(dates({ since: { year: 5 }, sinceGm: true, until: { year: 6 }, untilGm: true, stages: [{ at: { year: 5 }, gm: true }] }, 'none')).toEqual({})
  // A today that can't be read: every dated thing stays back.
  const broken = { ...CAL, today: { year: 'x' } } as unknown as WorldCalendar
  expect(dates({ since: { year: 1 } }, broken)).toBeNull()
  expect(dates({ until: { year: 1 }, stages: [{ at: { year: 1 }, position: [1, 1] }] }, broken)).toEqual({})
  // The turn of a year, and years before the calendar's first.
  const on = (today: { year: number; month: number; day: number }) => ({ ...CAL, today }) as WorldCalendar
  expect(dates({ since: { year: 1400 } }, on({ year: 1400, month: 0, day: 1 }))).toEqual({ since: { year: 1400 } })
  expect(dates({ until: { year: 1400 } }, on({ year: 1400, month: 2, day: 30 }))).toEqual({})
  expect(dates({ until: { year: 1400 } }, on({ year: 1401, month: 0, day: 1 }))).toEqual({ until: { year: 1400 } })
  expect(dates({ since: { year: -50 }, until: { year: -20 } }, on({ year: -30, month: 0, day: 1 }))).toEqual({ since: { year: -50 } })
  expect(dates({ since: { year: 1400, month: 2 } }, on({ year: 1400, month: 1, day: 30 }))).toBeNull()

  expect(dates({ since: { year: 9999 } }, { ...CAL, today: null } as unknown as WorldCalendar)).toEqual({ since: { year: 9999 } })
  expect(dates({ until: { year: 1 }, stages: [{ at: { year: 1 }, position: [1, 1] }] }, { ...CAL, today: 'tomorrow' } as unknown as WorldCalendar)).toEqual({})
  expect(dates({ since: { year: 1 } }, { ...CAL, today: false } as unknown as WorldCalendar)).toBeNull()
  expect(dates({ until: { year: 1 } }, { ...CAL, today: { year: 1400, month: 1 } } as unknown as WorldCalendar)).toEqual({})
  // A Private mark that isn't a plain yes still keeps back; a plain no, or nothing, keeps nothing back.
  expect(dates({ since: { year: 1 }, sinceGm: 'true' })).toEqual({})
  expect(dates({ since: { year: 1 }, sinceGm: 1, until: { year: 2 }, untilGm: 'yes', stages: [{ at: { year: 3 }, gm: [true], position: [1, 1] }, { at: { year: 4 }, gm: {}, position: [2, 2] }] }, 'none')).toEqual({})
  expect(dates({ since: { year: 1 }, sinceGm: false, until: { year: 2 }, untilGm: null, stages: [{ at: { year: 3 }, gm: false, position: [1, 1] }] }, 'none')).toEqual({ since: { year: 1 }, until: { year: 2 }, stages: [{ at: { year: 3 }, position: [1, 1] }] })
  // Days the calendar doesn't have are compared as written, as on the server: never more than it sends.
  expect(dates({ since: { year: 1400, month: 1, day: 31 } }, on({ year: 1400, month: 1, day: 30 }))).toBeNull()
  expect(dates({ stages: [{ at: { year: 1400, month: 1, day: 31 }, position: [1, 1] }] }, on({ year: 1400, month: 1, day: 30 }))).toEqual({})
  expect(dates({ since: { year: 1400, month: 2, day: 5 } }, on({ year: 1400, month: 1, day: 40 }))).toBeNull()
  // A number too big to be a year, a month or a day is no date.
  expect(dates({ since: { year: 1e300 }, until: { year: 1e16 }, stages: [{ at: { year: 1e300 }, position: [1, 1] }] })).toEqual({})
  expect(dates({ since: { year: 1300, month: 1e300, day: 1e300 }, until: { year: 1300, month: 0, day: 1e300 } })).toEqual({ since: { year: 1300 }, until: { year: 1300, month: 0 } })

  // A pin with nothing dated and nothing marked comes back as it is, the very same.
  const plain = pin({})
  expect(playersPin(plain, CAL)).toBe(plain)
  // Everything else on the pin is untouched, and the pin it was given is too.
  const whole = pin({ label: 'Ashby', note: 'A note', entityId: 'e1', until: { year: 1390 }, untilGm: true })
  expect(playersPin(whole, CAL)).toEqual(pin({ label: 'Ashby', note: 'A note', entityId: 'e1' }))
  expect(whole.untilGm).toBe(true)
  // Going through it twice changes nothing more (a player's own device gets pins that have been through it).
  const once = playersPin(pin({ since: { year: 1200 }, stages: [{ at: { year: 1250 }, position: [5, 5] }, { at: { year: 1500 }, position: [6, 6] }] }), CAL)!
  expect(playersPin(once, CAL)).toEqual(once)
})

test('the editor can say when players get less than the GM keeps: something Private, or something still to come', () => {
  expect(keptBack(pin({}), CAL)).toEqual({ marked: false, later: false })
  expect(keptBack(pin({ since: { year: 1200 }, until: { year: 1300 } }), CAL)).toEqual({ marked: false, later: false })
  expect(keptBack(pin({ until: { year: 1500 } }), CAL)).toEqual({ marked: false, later: true })
  expect(keptBack(pin({ stages: [{ at: { year: 1401 }, position: [1, 1] }] }), CAL)).toEqual({ marked: false, later: true })
  expect(keptBack(pin({ until: { year: 1500 }, untilGm: true }), CAL)).toEqual({ marked: true, later: false })
  expect(keptBack(pin({ stages: [{ at: { year: 1300 }, position: [1, 1], gm: true }] }), CAL)).toEqual({ marked: true, later: false })
  // A mark with no date beside it keeps nothing back.
  expect(keptBack(pin({ sinceGm: true }), CAL)).toEqual({ marked: false, later: false })
  expect(keptBack(pin({ until: { year: 9999 } }), undefined)).toEqual({ marked: false, later: false })
})

type PinRow = Row & Partial<Pin>
const bar = (page: Page) => page.getByRole('group', { name: 'The map through time' })
const jumps = (page: Page) => bar(page).getByRole('combobox', { name: 'Jump to a date' }).locator('option').allTextContents()
const marker = (page: Page, name: string) => page.locator(`.leaflet-marker-icon[title*="${name}"]`)

test('the GM keeps a last day and a move to themselves; players still see the pin where it first stood, and nothing of one not built yet', async ({ page, world }) => {
  test.setTimeout(120_000)
  const map = world.map('Vael Ardith')
  const w = `/w/${world.slug}`
  const base = { worldId: world.id, mapId: map.id, kind: 'point', note: '', color: '#e0b354', visibility: 'players' }
  // Today in the example is 14 Ashfall 3011 AW.
  const ashby: PinRow = { ...base, id: 'test-dates-ashby', label: 'Ashby-on-the-Rent', number: 901, position: [320, 420], since: { year: 2700 }, until: { year: 3000 }, stages: [{ at: { year: 2900 }, position: [520, 620] }] }
  const keep: PinRow = { ...base, id: 'test-dates-keep', label: 'The Usurper’s Keep', number: 902, position: [360, 640], note: 'Raised after the coup', since: { year: 3020 } }
  await open(page, w)
  await putBack(page, 'pins', [
    [ashby.id, ashby],
    [keep.id, keep],
  ])
  let mapWas: Row | undefined
  try {
    // The GM ticks the last day and the move as their own, on the pin as it stood in 2950. (A tick is
    // written to the database and drawn from it a moment later, so these click and wait for the record.)
    await open(page, `${w}/maps/${map.id}?at=2950&pin=${ashby.id}`)
    await page.locator('.map-panel').getByRole('button', { name: /Edit/ }).click()
    const times = page.locator('.pin-editor .pin-times')
    await expect(times.getByLabel('Until: year')).toBeVisible()
    await expect(times).toContainText('What players get')
    await expect(times).toContainText('Only what has happened by today (14 Ashfall 3011 AW)')
    await times.getByRole('checkbox', { name: 'GM only: its last day' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', ashby.id))?.untilGm).toBe(true)
    await expect(times).toContainText('Players aren’t told it is gone: for them it is still there.')
    await times.getByRole('checkbox', { name: 'GM only: the move of 2900 AW' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', ashby.id))?.stages).toEqual([{ at: { year: 2900 }, position: [520, 620], gm: true }])
    await expect(times.locator('summary')).toContainText('some GM only')
    // The first day can be kept back and given again; clearing a date clears its mark with it.
    await times.getByRole('checkbox', { name: 'GM only: the day it appears' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', ashby.id))?.sinceGm).toBe(true)
    await expect(times.getByRole('checkbox', { name: 'GM only: the day it appears' })).toBeChecked()
    await times.getByRole('checkbox', { name: 'GM only: the day it appears' }).click()
    await expect.poll(async () => (await getRecord(page, 'pins', ashby.id))?.sinceGm).toBeUndefined()

    // For the GM it is gone today, and the keep isn't built.
    await open(page, `${w}/maps/${map.id}`)
    await expect.poll(() => jumps(page)).toContain('3001 AW: Ashby-on-the-Rent is gone')
    expect(await jumps(page)).toContain('3020 AW: The Usurper’s Keep appears')
    await expect(marker(page, 'Ashby-on-the-Rent')).toHaveCount(0)

    // A player: Ashby is still on the map, where it first stood, and nothing says it moved or ended.
    await setView(page, world, 'player')
    await open(page, `${w}/maps/${map.id}`)
    await expect(marker(page, 'Ashby-on-the-Rent')).toHaveCount(1)
    await expect.poll(() => jumps(page)).toContain('2700 AW: Ashby-on-the-Rent appears')
    const list = await jumps(page)
    expect(list.some((x) => x.includes('2900') || x.includes('3001') || x.includes('3020') || x.includes('Usurper'))).toBe(false)
    let all = await page.evaluate(() => document.documentElement.outerHTML)
    expect(all).not.toContain('Usurper')
    expect(all).not.toContain('Raised after the coup')
    await open(page, `${w}/maps/${map.id}?pin=${ashby.id}`)
    await expect(page.locator('.map-panel .pin-dates')).toContainText('Since 2700 AW')
    await expect(page.locator('.map-panel .pin-dates')).not.toContainText('3000')
    // Not at the date it is built either, nor by asking for it by name.
    await open(page, `${w}/maps/${map.id}?at=3020&pin=${keep.id}`)
    await expect(page.locator('.map-panel')).toHaveCount(0)
    all = await page.evaluate(() => document.documentElement.outerHTML)
    expect(all).not.toContain('Usurper')
    // In 2950 a player's Ashby has not moved.
    await open(page, `${w}/maps/${map.id}?at=2950`)
    const theirs = await marker(page, 'Ashby-on-the-Rent').boundingBox()
    await setView(page, world, 'gm')
    await open(page, `${w}/maps/${map.id}?at=2950`)
    const mine = await marker(page, 'Ashby-on-the-Rent').boundingBox()
    expect(Math.abs(theirs!.x - mine!.x) + Math.abs(theirs!.y - mine!.y)).toBeGreaterThan(20)

    // The printed player copy agrees: at the keep's own date it still isn't there, and Ashby is.
    // (A printed map names only its numbered pins, in its key, so both pins have a number and the key is switched on for this.)
    mapWas = await getRecord(page, 'maps', map.id)
    await putBack(page, 'maps', [[map.id, { ...mapWas, numbers: true }]])
    await open(page, `${w}/print/m/${map.id}?copy=players&at=3020`)
    await expect(page.locator('.print-map-key')).toContainText('Ashby-on-the-Rent')
    all = await page.evaluate(() => document.documentElement.outerHTML)
    expect(all).not.toContain('Usurper')
    // The GM's own copy of that date has the keep, and no Ashby.
    await open(page, `${w}/print/m/${map.id}?at=3020`)
    await expect(page.locator('.print-map-key')).toContainText('Usurper')
    await expect(page.locator('.print-map-key')).not.toContainText('Ashby-on-the-Rent')
  } finally {
    await setView(page, world, 'gm')
    if (mapWas) await putBack(page, 'maps', [[map.id, mapWas]])
    await putBack(page, 'pins', [
      [ashby.id, null],
      [keep.id, null],
    ])
  }
})
