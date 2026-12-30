import { expect, here, open, setView, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import { CALENDAR_PRESETS, toDays } from '../src/calendar'
import { buildLine, dayOn, redate, tOf, uOf, withYears, type Era } from '../src/timelineScale'
import type { Entity, WorldCalendar } from '../src/db'

/**
 * The timeline's later extras (src/timelineLine.tsx, src/timelineScale.ts, MonthGrid in
 * src/calendar.tsx), on a laptop.
 *
 * Without a browser: a written date keeps its words when its years change; a drag re-dates an event
 * by days close in and by whole years further out (a bar whole or by one end, which never crosses
 * the other), and not at all in a part with no dates; true to scale shares the line by time; and a
 * day is found on the line only where a part covers it.
 *
 * In the example world: “Move dates” lets a bar be dragged to other years and one end on its own,
 * each with an Undo, and off it a drag only moves the view; the sessions are marked along the foot
 * of the line and a player gets only the ones they may see; “True to scale” makes a long quiet age
 * wider than a short busy one and is remembered; “Show on timeline” on an event's page opens the
 * line on it; and the Month draws a war across every day it ran. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'dragging dates is for a mouse; a phone keeps “Change its dates” (and opens on the List)')

const calendar: WorldCalendar = { ...CALENDAR_PRESETS[Object.keys(CALENDAR_PRESETS)[0]].calendar, months: Array.from({ length: 12 }, (_, i) => ({ name: ['Hollowfrost', 'Thawmere', 'Seedwake', 'Bloomtide', 'Greenreach', 'Highsun', 'Emberwane', 'Reaping', 'Ashfall', 'Leafrot', 'Frostcall', 'Longnight'][i], days: 30 })), leapEvery: 0, era: 'AW', today: { year: 3011, month: 8, day: 14 } }
const event = (name: string, more: Partial<Entity> = {}) => ({ id: name, name, type: 'event', worldId: 'w', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...more }) as Entity
const day = (year: number, month = 0, d = 1) => toDays(calendar, { year, month, day: d })

const eras: Era[] = [
  { key: 'myth', era: 'pre', title: 'Before the Count', age: { id: 'myth', name: 'Before the Count', span: 'myth' }, items: [event('Godsdawn')] },
  {
    key: 'wards',
    era: 'pre',
    title: 'The Age of Wards',
    age: { id: 'wards', name: 'The Age of Wards', span: '0 to 940 AW' },
    items: [event('Godslaying', { eventDate: '0 AW', eventOrder: 10 }), event('Elves', { eventDate: 'About 690 AW', eventOrder: 20 }), event('Toll War', { eventDate: '700 to 730 AW', eventOrder: 30 }), event('Fall', { eventDate: '940 AW', eventOrder: 40 })],
  },
  {
    key: 'ashen',
    era: 'pre',
    title: 'The Ashen Age',
    age: { id: 'ashen', name: 'The Ashen Age', span: '2981 AW to now' },
    items: [
      event('War', { eventWhen: { year: 2981, month: 11, day: 3 }, eventEnd: { year: 3002, month: 10, day: 20 }, eventDate: '2981 to 3002 AW', eventOrder: 10 }),
      event('Cinders', { eventWhen: { year: 3002, month: 8, day: 14 }, eventDate: 'the night the bells rang', eventOrder: 20 }),
      event('Fire', { eventDate: '3005 AW', eventOrder: 30 }),
      event('Feast', { eventWhen: { year: 3010, month: 5, day: 1 }, eventDate: 'About 3010 AW, at midsummer', eventOrder: 40 }),
    ],
  },
]

test('a written date keeps its words when its years change', () => {
  expect(withYears('About 31 AW', calendar, 45)).toBe('About 45 AW')
  expect(withYears('1224 to 1255 AW', calendar, 1230, 1261)).toBe('1230 to 1261 AW')
  expect(withYears('1224-1255', undefined, 1200, 1231)).toBe('1200-1231')
  expect(withYears('Before 0 AW', calendar, -20)).toBe('Before -20 AW')
  // the 14 of "14 Ashfall" is a day: the year is what changes
  expect(withYears('The night of 14 Ashfall 3002 AW', calendar, 3004)).toBe('The night of 14 Ashfall 3004 AW')
  // no year written: the year goes in front and the words stay
  expect(withYears('Year of Three Ships', calendar, 12)).toBe('12 AW, Year of Three Ships')
  expect(withYears(undefined, calendar, 12)).toBe('12 AW')
  expect(withYears('', undefined, 12)).toBe('12')
})

test('a drag re-dates an event: by days close in, by whole years further out, a bar whole or by one end', () => {
  const line = buildLine(eras, calendar)
  const ashen = line.bands[2]
  const at = (name: string) => line.events.find((x) => x.e.id === name)!

  // Close in (2 pixels to a day) an event dated on the calendar lands on the day under the pointer.
  const cinders = redate(at('Cinders'), ashen, calendar, day(3003, 2, 9) + 0.3, 2, 'all')!
  expect(cinders.eventWhen).toEqual({ year: 3003, month: 2, day: 9 })
  // words that were no year stay as they are
  expect(cinders.eventDate).toBe('the night the bells rang')
  // Its place in the List follows where the Line shows it: still between the War and the Fire, then between the Fire and the Feast.
  expect(cinders.eventOrder).toBe(20)
  expect(redate(at('Cinders'), ashen, calendar, day(3008), 2, 'all')!.eventOrder).toBe(35)
  expect(redate(at('Cinders'), ashen, calendar, day(3011), 2, 'all')!.eventOrder).toBe(41)

  // Far out (a hundredth of a pixel to a day) it moves by whole years and keeps its month and day.
  const far = redate(at('Cinders'), ashen, calendar, day(3006, 1, 1), 0.01, 'all')!
  expect(far.eventWhen).toEqual({ year: 3005, month: 8, day: 14 })
  // Years written beside a calendar date follow it, with their words, so the page never says two things.
  const feast = redate(at('Feast'), ashen, calendar, day(3007, 5, 1), 0.01, 'all')!
  expect(feast.eventWhen).toEqual({ year: 3007, month: 5, day: 1 })
  expect(feast.eventDate).toBe('About 3007 AW, at midsummer')
  expect(redate(at('Feast'), ashen, calendar, day(3008, 1, 2), 2, 'all')!.eventDate).toBe('About 3008 AW, at midsummer')

  // A bar moved whole keeps its length.
  const war = redate(at('War'), ashen, calendar, day(2983, 11, 3), 0.01, 'all')!
  expect(war.eventWhen).toEqual({ year: 2983, month: 11, day: 3 })
  expect(war.eventEnd).toEqual({ year: 3004, month: 10, day: 20 })
  expect(war.eventDate).toBe('2983 to 3004 AW')
  // One end on its own: the other stays, it never crosses it, and its place in the List is left alone.
  const ended = redate(at('War'), ashen, calendar, day(2999, 10, 20), 0.01, 'end')!
  expect(ended.eventWhen).toEqual({ year: 2981, month: 11, day: 3 })
  expect(ended.eventEnd).toEqual({ year: 2999, month: 10, day: 20 })
  expect(ended.eventDate).toBe('2981 to 2999 AW')
  expect(ended.eventOrder).toBe(10)
  expect(redate(at('War'), ashen, calendar, day(2990), 2, 'end')!.eventEnd).toEqual({ year: 2990, month: 0, day: 1 })
  const began = redate(at('War'), ashen, calendar, day(2990, 3, 3), 2, 'start')!
  expect(began.eventWhen).toEqual({ year: 2990, month: 3, day: 3 })
  expect(began.eventEnd).toEqual({ year: 3002, month: 10, day: 20 })
  expect(began.eventDate).toBe('2990 to 3002 AW')
  expect(redate(at('War'), ashen, calendar, day(3005), 2, 'start')).toBeUndefined()
  // the band's own first day is as far back as an end can go, and that is before the start: nothing changes
  expect(redate(at('War'), ashen, calendar, ashen.t0! - 500, 2, 'end')).toBeUndefined()

  // Only a written year. Far out it goes to the nearest year, so a slip of a few days changes nothing; close in it gets a day of its own and the year follows.
  expect(redate(at('Fire'), ashen, calendar, day(3008, 4, 1), 0.01, 'all')!.eventDate).toBe('3008 AW')
  expect(redate(at('Fire'), ashen, calendar, day(3008, 9, 1), 0.01, 'all')!.eventDate).toBe('3009 AW')
  expect(redate(at('Fire'), ashen, calendar, day(3005) - 3, 0.01, 'all')!.eventDate).toBe('3005 AW')
  const fire = redate(at('Fire'), ashen, calendar, day(3008, 4, 2), 2, 'all')!
  expect(fire.eventWhen).toEqual({ year: 3008, month: 4, day: 2 })
  expect(fire.eventDate).toBe('3008 AW')

  // In a part where the List goes by order numbers (written dates), a drag puts the event where the Line shows it.
  const wards = line.bands[1]
  const elves = redate(at('Elves'), wards, calendar, day(702), 0.01, 'all')!
  expect(elves.eventDate).toBe('About 702 AW')
  expect(elves.eventOrder).toBe(35)
  expect(redate(at('Elves'), wards, calendar, day(100), 0.01, 'all')!.eventOrder).toBe(20)
  // close in, among written dates, a calendar date still takes its place by where it lands, not by its day number
  const dated = redate(at('Elves'), wards, calendar, day(800, 3, 3), 2, 'all')!
  expect(dated.eventWhen).toEqual({ year: 800, month: 3, day: 3 })
  expect(dated.eventDate).toBe('About 800 AW')
  expect(dated.eventOrder).toBe(35)
  const toll = at('Toll War')
  expect(redate(toll, wards, calendar, day(300), 0.01, 'all')!.eventDate).toBe('300 to 330 AW')
  expect(redate(toll, wards, calendar, day(710), 0.01, 'start')!.eventDate).toBe('710 to 730 AW')
  // a bar's end is the last day of its last year
  expect(redate(toll, wards, calendar, day(761) - 1, 0.01, 'end')!.eventDate).toBe('700 to 760 AW')
  expect(redate(toll, wards, calendar, day(761) + 3, 0.01, 'end')!.eventDate).toBe('700 to 760 AW')
  expect(redate(toll, wards, calendar, day(650), 0.01, 'end')).toBeUndefined()
  // a drag never leaves the event's own part of the timeline
  const edge = Number.parseInt(redate(at('Elves'), wards, calendar, day(5000), 0.01, 'all')!.eventDate!.replace('About ', ''))
  expect(edge).toBeGreaterThan(900)
  expect(edge).toBeLessThan(1100)

  // A part with no dates has no days to drag to.
  expect(redate(at('Godsdawn'), line.bands[0], calendar, 0, 2, 'all')).toBeUndefined()
})

test('a drag to the edge of an age never leaves it (HISTORY-10)', () => {
  const line = buildLine([{ ...eras[2], items: [event('Hanging', { eventWhen: { year: 2995, month: 10, day: 12 } })] }], calendar)
  const [b] = line.bands
  for (const [t, year] of [
    [b.t0!, 2981],
    [b.t1!, 3011],
  ]) {
    const moved = redate(line.events[0], b, calendar, t, 0.01, 'all')!.eventWhen!
    expect(toDays(calendar, moved)).toBeGreaterThanOrEqual(b.t0!)
    expect(toDays(calendar, moved)).toBeLessThanOrEqual(b.t1!)
    expect(Math.abs(moved.year - year)).toBeLessThanOrEqual(1)
  }
})

test('a whole-year move never writes a day that year does not have', () => {
  // Shieldmeet comes every fourth year: moved three years on, the event lands on a real day.
  const harptos: WorldCalendar = { ...CALENDAR_PRESETS.harptos.calendar, era: 'DR', today: { year: 1492, month: 0, day: 1 } }
  const shieldmeet = harptos.months.findIndex((m) => m.name === 'Shieldmeet')
  const e = event('Moot', { eventWhen: { year: 1372, month: shieldmeet, day: 1 } })
  const line = buildLine([{ key: 'pre', era: 'pre', title: 'History', items: [e, event('Later', { eventWhen: { year: 1400, month: 0, day: 1 } })] }], harptos)
  const start = toDays(harptos, e.eventWhen!)
  const moved = redate(line.events[0], line.bands[0], harptos, start + 3 * 365, 0.01, 'all')!
  expect(moved.eventWhen!.year).toBe(1375)
  expect(moved.eventWhen!.month).not.toBe(shieldmeet)
  // the same date read back from its own day number: it is a real one
  expect(toDays(harptos, moved.eventWhen!)).toBe(toDays(harptos, { year: 1375, month: shieldmeet, day: 1 }))
  expect(redate(line.events[0], line.bands[0], harptos, start + 4 * 365 + 1, 0.01, 'all')!.eventWhen).toEqual({ year: 1376, month: shieldmeet, day: 1 })
})

test('sessions give the campaign its days when no event there has a date yet', () => {
  const only: Era[] = [
    { key: 'pre', era: 'pre', title: 'History', items: [event('Founding', { eventDate: '100 AW' })] },
    { key: 'campaign', era: 'campaign', title: 'During the campaign', items: [event('Somewhere', {})] },
  ]
  const played = [day(3011, 8, 14), day(3011, 8, 20), day(3011, 9, 9)]
  const line = buildLine(only, calendar, false, played)
  const campaign = line.bands[1]
  expect(campaign.t0).toBeLessThanOrEqual(played[0])
  expect(campaign.t1).toBeGreaterThanOrEqual(played[2])
  for (const t of played) expect(dayOn(line.bands, t)?.band.key).toBe('campaign')
  // without them it has no dates at all
  expect(buildLine(only, calendar).bands[1].t0).toBeUndefined()
  // a session dated long before the campaign's first event doesn't drag its part back through history
  const withEvent: Era[] = [only[0], { ...only[1], items: [event('Muster', { eventWhen: { year: 3011, month: 8, day: 14 } })] }]
  const flash = buildLine(withEvent, calendar, false, [day(1200), day(3011, 9, 9)])
  expect(flash.bands[1].t0!).toBeGreaterThan(day(3000))
  expect(flash.bands[1].t1!).toBeGreaterThanOrEqual(day(3011, 9, 9))
})

test('true to scale shares the line by time, and a day is on the line only where a part covers it', () => {
  const busy = buildLine(eras, calendar)
  const scale = buildLine(eras, calendar, true)
  const width = (l: typeof busy, i: number) => l.bands[i].u1 - l.bands[i].u0
  // by how busy: thirty years with four events get as much room as 940 years with four
  expect(width(busy, 2)).toBeCloseTo(width(busy, 1), 6)
  // by time: the Age of Wards (940 years) is far wider, and in step with the days each covers
  expect(width(scale, 1)).toBeGreaterThan(width(scale, 2) * 10)
  const days = (i: number) => scale.bands[i].t1! - scale.bands[i].t0!
  expect(width(scale, 1) / width(scale, 2)).toBeCloseTo(days(1) / days(2), 1)
  // a part with no dates keeps a sliver, and the bands still run end to end
  expect(width(scale, 0)).toBeGreaterThan(0.01)
  expect(scale.bands[1].u0).toBeCloseTo(scale.bands[0].u1, 9)
  expect(scale.events.map((x) => x.e.id)).toEqual(busy.events.map((x) => x.e.id))

  const today = toDays(calendar, calendar.today!)
  expect(dayOn(busy.bands, today)!.band.key).toBe('ashen')
  expect(dayOn(busy.bands, today)!.u).toBeCloseTo(busy.today!.u, 9)
  expect(tOf(busy.bands[2], uOf(busy.bands[2], today))).toBeCloseTo(today, 3)
  // year 1500 falls between the Age of Wards and the Ashen Age: no part covers it
  expect(dayOn(busy.bands, day(1500))).toBeUndefined()
})

const WAR = 'The War of the Empty Throne'
const record = (page: Page, table: string, id: string) => getRecord(page, table, id) as Promise<Record<string, unknown> & { id: string }>

test('“Move dates”: a bar is dragged to other years and one end on its own, each with an Undo; off, a drag only moves the view', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const war = world.page(WAR)
  await open(page, `${w}/timeline`)
  const before = await record(page, 'entities', war.id)
  // every event as it was, in case a drag lands on a neighbour
  const events = await Promise.all(world.dump.entities.filter((e) => e.type === 'event').map((e) => record(page, 'entities', e.id)))
  try {
    const bar = page.locator('.tl-ev.tl-span', { hasText: WAR })
    await expect(bar).toBeVisible()
    // Zoom in on the war until its bar is long enough to have a grip at each end.
    const mid = async () => {
      const b = (await bar.boundingBox())!
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, left: b.x, right: b.x + b.width }
    }
    for (let i = 0; i < 12 && (i < 2 || (await mid()).w < 160); i++) {
      const m = await mid()
      await page.mouse.move(m.x, m.y)
      await page.mouse.wheel(0, -200)
      await page.waitForTimeout(60)
    }
    expect((await mid()).w).toBeGreaterThan(120)
    await expect(page.getByRole('button', { name: 'Fit' })).toBeEnabled()

    // Off: no grips, and a drag that starts on the bar moves the view, not the war.
    await expect(bar.locator('.tl-grip')).toHaveCount(0)
    const showing = await page.locator('.tl-showing').textContent()
    let m = await mid()
    await page.mouse.move(m.x, m.y)
    await page.mouse.down()
    await page.mouse.move(m.x - 60, m.y, { steps: 5 })
    await page.mouse.up()
    await expect(page.locator('.tl-showing')).not.toHaveText(showing!)
    expect((await record(page, 'entities', war.id)).eventWhen).toEqual(before.eventWhen)

    // On: the bar has a grip at each end, and dragging its middle moves it whole by whole years.
    const move = page.getByRole('button', { name: 'Move dates' })
    await move.click()
    await expect(move).toHaveAttribute('aria-pressed', 'true')
    await expect(bar.locator('.tl-grip')).toHaveCount(2)
    m = await mid()
    await page.mouse.move(m.x, m.y)
    await page.mouse.down()
    await page.mouse.move(m.x + 40, m.y, { steps: 4 })
    // while it is carried, the date it would get is written above it
    await expect(page.locator('.tl-ghost-when')).toContainText('Longnight')
    await page.mouse.move(m.x + 80, m.y, { steps: 4 })
    await page.mouse.up()
    await expect(page.locator('.tl-ghost')).toHaveCount(0)
    const toast = page.locator('.undo-toast')
    await expect(toast).toContainText(`“${WAR}” is now`)
    const moved = await record(page, 'entities', war.id)
    const [was, now] = [before.eventWhen as { year: number; month: number; day: number }, moved.eventWhen as { year: number; month: number; day: number }]
    const [wasEnd, nowEnd] = [before.eventEnd as { year: number; month: number; day: number }, moved.eventEnd as { year: number; month: number; day: number }]
    expect(now.year).toBeGreaterThan(was.year)
    expect([now.month, now.day]).toEqual([was.month, was.day])
    expect(nowEnd.year - wasEnd.year).toBe(now.year - was.year)
    // a drag isn't a click: no card opened
    await expect(page.locator('.tl-card')).toHaveCount(0)
    // the List says the same
    await toast.getByRole('button', { name: /Undo/ }).click()
    await expect.poll(async () => (await record(page, 'entities', war.id)).eventWhen).toEqual(before.eventWhen)
    expect((await record(page, 'entities', war.id)).eventEnd).toEqual(before.eventEnd)

    // (the bar is back where it was, and has settled in its row, before the next drag starts)
    await expect.poll(async () => Math.round((await mid()).left)).toBe(Math.round(m.left))
    await page.waitForTimeout(400)

    // One end on its own: the war ends earlier, and starts when it did.
    m = await mid()
    const grip = (await bar.locator('.tl-grip.end').boundingBox())!
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x - m.w * 0.4, grip.y + grip.height / 2, { steps: 6 })
    await page.mouse.up()
    await expect(toast).toContainText(`“${WAR}” is now 3 Longnight 2981 AW to`)
    const ended = await record(page, 'entities', war.id)
    expect(ended.eventWhen).toEqual(before.eventWhen)
    expect((ended.eventEnd as { year: number }).year).toBeLessThan(wasEnd.year)
    expect((ended.eventEnd as { year: number }).year).toBeGreaterThan(was.year)
    await toast.getByRole('button', { name: /Undo/ }).click()
    await expect.poll(async () => (await record(page, 'entities', war.id)).eventEnd).toEqual(before.eventEnd)

    // Off again, and a click still opens the event.
    await move.click()
    await expect(bar.locator('.tl-grip')).toHaveCount(0)
    await bar.click()
    await expect(page.locator('.tl-card')).toContainText('3 Longnight 2981 AW to 20 Frostcall 3002 AW')
  } finally {
    await putBack(page, 'entities', events.filter(Boolean).map((e) => [e.id, e]))
  }
})

test('sessions are marked along the foot of the line, and a player gets only the ones they may see', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const sessions = world.dump.sessions as unknown as { id: string; number: number; title: string; visibility: string; worldDate?: { year: number } }[]
  const dated = sessions.filter((s) => s.worldDate)
  expect(dated.length).toBeGreaterThan(3)
  await open(page, `${w}/timeline`)
  const first = [...dated].sort((a, b) => a.number - b.number)[0]
  const before = await record(page, 'sessions', first.id)
  try {
    // From far out the ones close together share a mark, which lists them underneath. The campaign's
    // part of the line runs on to the last session, so every one of them has a place.
    const marks = page.locator('.tl-played')
    await expect(marks.first()).toBeVisible()
    const far = await marks.count()
    expect(far).toBeLessThan(dated.length)
    const shared = page.locator('button.tl-played').first()
    await expect(shared).toContainText(`#${first.number}–`)
    await shared.click()
    const card = page.locator('.tl-card', { hasText: 'sessions here' })
    await expect(card).toContainText('sessions here')
    await expect(card.getByRole('link', { name: new RegExp(`^Session ${first.number}\\b`) })).toHaveAttribute('href', new RegExp(`/s/${first.id}$`))
    await card.getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('.tl-hint')).toContainText('The numbers along the foot are sessions')
    const numbers = async () => (await marks.evaluateAll((els) => els.map((e) => e.getAttribute('title') ?? ''))).join(' ')
    for (const s of dated) expect(await numbers()).toMatch(new RegExp(`(#|Session )${s.number}\\b`))

    // Zoomed in on them they come apart, each a link to its session.
    const at = (await marks.last().boundingBox())!
    await page.mouse.move(at.x + at.width / 2, at.y - 60)
    for (let i = 0; i < 40 && (await page.locator('a.tl-played').count()) < 3; i++) {
      await page.mouse.wheel(0, -300)
      await page.waitForTimeout(40)
    }
    expect(await page.locator('a.tl-played').count()).toBeGreaterThanOrEqual(3)
    await expect(page.locator('a.tl-played').first()).toHaveAttribute('href', /\/s\//)

    // A player gets a mark only for a session they may see.
    await patchRecord(page, 'sessions', first.id, { visibility: 'players' })
    for (const s of dated) if (s.id !== first.id && s.visibility === 'players') await patchRecord(page, 'sessions', s.id, { visibility: 'gm' })
    await setView(page, world, 'player')
    await open(page, `${w}/timeline?view=line`)
    await expect(page.locator('.tl-box')).toBeVisible()
    await expect(marks).toHaveCount(1)
    await expect(marks).toHaveText(`#${first.number}`)
    await expect(marks).toHaveAttribute('href', new RegExp(`/s/${first.id}$`))
    await expect(page.getByRole('button', { name: 'Move dates' })).toHaveCount(0)
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'sessions', [[first.id, before]])
    for (const s of dated) if (s.id !== first.id && s.visibility === 'players') await patchRecord(page, 'sessions', s.id, { visibility: 'players' })
  }
})

test('“True to scale” makes a long quiet age wider than a short busy one, and is remembered', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/timeline`)
  const band = (name: string) => page.locator('.tl-band', { hasText: name })
  const wide = async (name: string) => (await band(name).boundingBox())!.width
  const toScale = page.getByRole('button', { name: 'True to scale' })
  try {
    await expect(toScale).toHaveAttribute('aria-pressed', 'false')
    const busy = { imperial: await wide('The Imperial Age'), ashen: await wide('The Ashen Age') }
    await toScale.click()
    await expect(toScale).toHaveAttribute('aria-pressed', 'true')
    // 1,241 years against thirty: by time the Imperial Age dwarfs the Ashen Age
    await expect.poll(async () => (await wide('The Imperial Age')) / (await wide('The Ashen Age'))).toBeGreaterThan(8)
    expect(busy.imperial / busy.ashen).toBeLessThan(4)
    // the events are all still there
    await expect(page.locator('.tl-ev.tl-span', { hasText: 'The Toll War' })).toBeVisible()
    // remembered on this device
    await open(page, `${w}/timeline`)
    await expect(page.getByRole('button', { name: 'True to scale' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'True to scale' }).click()
    await expect.poll(async () => (await wide('The Imperial Age')) / (await wide('The Ashen Age'))).toBeLessThan(4)
  } finally {
    await page.evaluate(() => localStorage.removeItem('atlas.timeline.toScale'))
  }
})

test('“Show on timeline” on an event’s page opens the line on that event', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const crowning = world.page('The Crowning of Caedric')
  await open(page, `${w}/p/${world.pageSlug(crowning.name)}`)
  await page.locator('.page-more-toggle').click()
  await page.locator('.page-more').getByRole('link', { name: /Show on timeline/ }).click()
  await expect.poll(() => here(page)).toBe(`${w}/timeline?view=line&event=${crowning.id}`)
  const dot = page.locator('.tl-ev.on', { hasText: crowning.name })
  await expect(dot).toBeVisible()
  await expect(page.locator('.tl-card')).toContainText(crowning.name)
  await expect(page.locator('.tl-card')).toContainText('15 Highsun 1740 AW')
  // its own age fills most of the box
  await expect(page.getByRole('button', { name: 'Fit' })).toBeEnabled()
  const box = (await page.locator('.tl-box').boundingBox())!
  const at = (await dot.boundingBox())!
  expect(at.x).toBeGreaterThan(box.x)
  expect(at.x).toBeLessThan(box.x + box.width)
  // a page that isn't an event has no such link
  await open(page, `${w}/p/${world.pageSlug('Sabe Hallows')}`)
  await page.locator('.page-more-toggle').click()
  await expect(page.locator('.page-more').getByRole('link', { name: /Show on timeline/ })).toHaveCount(0)
})

test('the Month draws an event that lasted across every day it ran', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  // the war's own bars (another event that lasted may run through the same month)
  const bars = `.month-item.lasting[title^="${WAR}:"]`
  // Highsun 2990: the war (3 Longnight 2981 to 20 Frostcall 3002) runs right through it.
  await open(page, `${w}/timeline?view=month&month=2990-6`)
  const grid = page.locator('.month-grid')
  await expect(grid).toBeVisible()
  const days = grid.locator('.month-day')
  const count = await days.count()
  expect(count).toBeGreaterThan(20)
  await expect(grid.locator(bars)).toHaveCount(count)
  // its name on the first day of the month, and only the bar on the next day unless a row starts there
  await expect(days.first().locator(bars)).toHaveText(WAR)
  await expect(grid.locator(bars, { hasText: WAR }).first()).toHaveAttribute('href', new RegExp(`/p/${world.pageSlug(WAR)}$`))
  const named = await grid.locator(bars, { hasText: WAR }).count()
  expect(named).toBeGreaterThan(1)
  expect(named).toBeLessThan(count)
  await expect(grid.locator(`${bars}.from, ${bars}.to`)).toHaveCount(0)

  // Frostcall 3002: it ends on the 20th.
  await open(page, `${w}/timeline?view=month&month=3002-11`)
  await expect(grid.locator(bars).first()).toBeVisible()
  const last = grid.locator('.month-day').nth(19)
  await expect(last.locator(`${bars}.to`)).toHaveCount(1)
  await expect(grid.locator('.month-day').nth(20).locator(bars)).toHaveCount(0)
  // Longnight 2981: it starts on the 3rd, with its name
  await open(page, `${w}/timeline?view=month&month=2981-12`)
  await expect(grid.locator('.month-day').nth(1).locator(bars)).toHaveCount(0)
  await expect(grid.locator('.month-day').nth(2).locator(`${bars}.from`)).toHaveText(WAR)
})

test('a day tapped on the Month lists what is on it under the grid, kept in the address; players get only what they can see (CAMPAIGN-10)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  // Two events on 14 Frostcall 3002 (the war is still going on then): one players know, one GM only.
  const shown = { id: crypto.randomUUID(), worldId: world.id, type: 'event', name: 'ZZ Day list, players know', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], eventEra: 'campaign', eventWhen: { year: 3002, month: 10, day: 14 }, createdAt: Date.now(), updatedAt: Date.now() }
  const secret = { ...shown, id: crypto.randomUUID(), name: 'ZZ Day list, GM only', visibility: 'gm' }
  await open(page, w)
  await putBack(page, 'entities', [[shown.id, shown], [secret.id, secret]])
  try {
    await open(page, `${w}/timeline?view=month&month=3002-11`)
    const list = page.locator('.month-day-list')
    await expect(list).toHaveCount(0)
    await page.getByRole('button', { name: 'What’s on 14 Frostcall' }).click()
    await expect.poll(() => new URL(page.url()).searchParams.get('day')).toBe('14')
    await expect(list).toContainText('14 Frostcall 3002')
    await expect(list.getByRole('link', { name: shown.name })).toBeVisible()
    await expect(list).toContainText(`${secret.name} (GM only)`)
    await expect(list.getByRole('link', { name: WAR })).toBeVisible()
    // Back from an event comes back to the same day.
    await list.getByRole('link', { name: shown.name }).click()
    await expect.poll(() => new URL(page.url()).pathname).toContain('/p/')
    await page.goBack()
    await expect(list.getByRole('link', { name: shown.name })).toBeVisible()
    // Another month lets the day go.
    await page.getByRole('button', { name: 'Next month' }).click()
    await expect(list).toHaveCount(0)
    expect(new URL(page.url()).searchParams.get('day')).toBeNull()

    await setView(page, world, 'player')
    await open(page, `${w}/timeline?view=month&month=3002-11&day=14`)
    await expect(list.getByRole('link', { name: shown.name })).toBeVisible()
    await expect(list).not.toContainText(secret.name)
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'entities', [[shown.id, null], [secret.id, null]])
  }
})
