import { expect, here, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import { CALENDAR_PRESETS, formatDate, formatSpan, toDays } from '../src/calendar'
import { ageOfDate, buildLine, dateForNew, eventDays, inTimeOrder, ticks, yearsIn, type Era } from '../src/timelineScale'
import type { Entity, WorldCalendar } from '../src/db'
import { LOOKS } from '../src/looks'
import { faintEdges } from './lib/paint'

/**
 * The timeline's Line view (src/timelineLine.tsx, src/timelineScale.ts), on a laptop.
 *
 * Without a browser: the years read from a written date ("1224 to 1255 AW", never the 14 of
 * "14 Ashfall"), and the line itself: bands in the list's order, an event with an end as a span, an
 * undated event between its neighbours, a ruler that goes from centuries to days.
 *
 * In the example world: the Line is the first view, ages are bands, the War of the Empty Throne is a
 * bar and says both its dates, zooming changes what the ruler covers and Fit brings it all back, a
 * double-click on an empty spot opens a new event in that age with a date, and "Until" on an
 * event's page turns it into a bar. In the player view the line has no way to add and shows no
 * GM-only event. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the Line is the same on a phone, where the List comes first (atlas.spec.ts)')

const calendar: WorldCalendar = { ...CALENDAR_PRESETS[Object.keys(CALENDAR_PRESETS)[0]].calendar, months: Array.from({ length: 12 }, (_, i) => ({ name: ['Hollowfrost', 'Thawmere', 'Seedwake', 'Bloomtide', 'Greenreach', 'Highsun', 'Emberwane', 'Reaping', 'Ashfall', 'Leafrot', 'Frostcall', 'Longnight'][i], days: 30 })), leapEvery: 0, era: 'AW', today: { year: 3011, month: 8, day: 14 } }
const event = (name: string, more: Partial<Entity> = {}) => ({ id: name, name, type: 'event', worldId: 'w', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: 1, updatedAt: 1, ...more }) as Entity

test('years are read from a written date, and day numbers are left alone', () => {
  expect(yearsIn('690 AW')).toEqual({ from: 690 })
  expect(yearsIn('About 31 AW')).toEqual({ from: 31 })
  expect(yearsIn('1224 to 1255 AW')).toEqual({ from: 1224, to: 1255 })
  expect(yearsIn('2981 AW to 3002')).toEqual({ from: 2981, to: 3002 })
  expect(yearsIn('1224-1255')).toEqual({ from: 1224, to: 1255 })
  expect(yearsIn('2981 AW to now')).toEqual({ from: 2981 })
  expect(yearsIn('Before 0 AW')).toEqual({ to: 0 })
  expect(yearsIn('1,020 AR, in spring')).toEqual({ from: 1020 })
  expect(yearsIn('-300 to -120')).toEqual({ from: -300, to: -120 })
  expect(yearsIn('myth, tens of thousands of years')).toEqual({})
  expect(yearsIn('Before the Count')).toEqual({})
  // The 14 is a day and the 3rd a day too: the year is what's left.
  expect(yearsIn('The night of 14 Ashfall 3002 AW', calendar)).toEqual({ from: 3002 })
  expect(yearsIn('the 3rd night of harvest, 1020')).toEqual({ from: 1020 })
})

test('an event’s days come from its calendar dates, or failing that the years written on it', () => {
  const start = { year: 2994, month: 3, day: 6 }
  const end = { year: 2994, month: 10, day: 7 }
  expect(eventDays(event('Siege', { eventWhen: start, eventEnd: end }), calendar)).toEqual({ t: toDays(calendar, start), t2: toDays(calendar, end) })
  // An end on or before the start is no span.
  expect(eventDays(event('Odd', { eventWhen: end, eventEnd: start }), calendar).t2).toBeUndefined()
  // With a calendar date, the written date isn't read for an end ("Born 3002, recognised 3004" is one day).
  expect(eventDays(event('Born', { eventWhen: start, eventDate: '2994 to 3004 AW' }), calendar).t2).toBeUndefined()
  const war = eventDays(event('Toll War', { eventDate: '1224 to 1255 AW' }), calendar)
  expect(war.t).toBe(toDays(calendar, { year: 1224, month: 0, day: 1 }))
  expect(war.t2).toBe(toDays(calendar, { year: 1256, month: 0, day: 1 }) - 1)
  // No calendar: years of 360 days.
  expect(eventDays(event('Founding', { eventDate: '12' }), undefined)).toEqual({ t: 12 * 360, t2: undefined })
  expect(eventDays(event('Myth', { eventDate: 'Before the Count' }), calendar)).toEqual({})
  expect(formatSpan(calendar, start, end)).toBe('6 Bloomtide to 7 Frostcall 2994 AW')
  expect(formatSpan(calendar, start, { year: 3002, month: 10, day: 20 })).toBe('6 Bloomtide 2994 AW to 20 Frostcall 3002 AW')
  expect(formatSpan(calendar, start, undefined)).toBe('6 Bloomtide 2994 AW')
})

test('the line: bands in order, spans, undated events between their neighbours, and a ruler from centuries to days', () => {
  const eras: Era[] = [
    { key: 'myth', era: 'pre', title: 'Before the Count', age: { id: 'myth', name: 'Before the Count', span: 'myth' }, items: [event('Godsdawn'), event('Long Dreaming')] },
    { key: 'wards', era: 'pre', title: 'The Age of Wards', age: { id: 'wards', name: 'The Age of Wards', span: '0 to 940 AW' }, items: [event('Godslaying', { eventDate: '0 AW' }), event('Sometime'), event('Elves', { eventDate: '690 AW' })] },
    {
      key: 'ashen',
      era: 'pre',
      title: 'The Ashen Age',
      age: { id: 'ashen', name: 'The Ashen Age', span: '2981 AW to now' },
      items: [event('War', { eventWhen: { year: 2981, month: 11, day: 3 }, eventEnd: { year: 3002, month: 10, day: 20 } }), event('Cinders', { eventWhen: { year: 3002, month: 8, day: 14 } })],
    },
  ]
  const line = buildLine(eras, calendar)
  expect(line.bands.map((b) => b.key)).toEqual(['myth', 'wards', 'ashen'])
  // Bands sit side by side, left to right, and stop short of the end of the line.
  for (let i = 1; i < line.bands.length; i++) expect(line.bands[i].u0).toBeCloseTo(line.bands[i - 1].u1)
  expect(line.bands[0].u0).toBe(0)
  expect(line.bands[2].u1).toBeLessThan(1)
  // An age with no years has no dates: its events sit evenly, in order, as guesses.
  expect(line.bands[0].t0).toBeUndefined()
  expect(line.bands[0].items.every((x) => x.guess)).toBe(true)
  expect(line.bands[0].items[0].u).toBeLessThan(line.bands[0].items[1].u)
  // An age that says its years starts and ends exactly there.
  expect(line.bands[1].t0).toBe(0)
  expect(line.bands[1].t1).toBe(toDays(calendar, { year: 940, month: 0, day: 1 }))
  const [slaying, sometime, elves] = line.bands[1].items
  expect(slaying.u).toBeCloseTo(line.bands[1].u0)
  expect(sometime.guess).toBe(true)
  expect(sometime.u).toBeGreaterThan(slaying.u)
  expect(sometime.u).toBeLessThan(elves.u)
  // The war is a span, and the newest age runs up to today.
  const [war, cinders] = line.bands[2].items
  expect(war.u2).toBeGreaterThan(cinders.u)
  expect(line.today).toBeDefined()
  expect(line.today!.u).toBeGreaterThan(war.u2!)
  expect(line.today!.u).toBeLessThanOrEqual(line.bands[2].u1)
  // Everything is on the line, in its own band.
  for (const x of line.events) {
    expect(x.u).toBeGreaterThanOrEqual(line.bands[x.band].u0 - 1e-9)
    expect(x.u2 ?? x.u).toBeLessThanOrEqual(line.bands[x.band].u1 + 1e-9)
  }

  const ashen = line.bands[2]
  const far = ticks(ashen, calendar, 0.02, ashen.t0!, ashen.t1!)
  expect(far.map((t) => t.label)).toEqual(['2990', '3000', '3010'])
  expect(far[0].full).toBe('2990 AW')
  const day = toDays(calendar, { year: 3002, month: 8, day: 12 })
  const months = ticks(ashen, calendar, 3, day, day + 70)
  expect(months.map((t) => t.label)).toEqual(['Leafrot', 'Frostcall'])
  expect(months[0].full).toBe('Leafrot 3002 AW')
  const days = ticks(ashen, calendar, 40, day, day + 3)
  expect(days.map((t) => t.label)).toEqual(['12', '13', '14', '15'])
  expect(days[0].full).toBe('12 Ashfall 3002 AW')

  // A new event made close in gets the day; from far out, just the year. In an age with no dates, none.
  expect(dateForNew(ashen, calendar, cinders.u, 30)).toEqual({ eventWhen: { year: 3002, month: 8, day: 14 } })
  expect(dateForNew(ashen, calendar, cinders.u, 0.01)).toEqual({ eventDate: '3002 AW' })
  expect(dateForNew(line.bands[0], calendar, 0.01, 30)).toEqual({})
})

test('the Line is the first view: ages are bands, a war is a bar that says both its dates, and zooming changes what the ruler covers', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/timeline`)
  const line = page.locator('.tl-box')
  await expect(line).toBeVisible()
  await expect(page.locator('.segmented').getByRole('button', { name: 'Line' })).toHaveClass(/\bon\b/)
  await expect(page.locator('.tl-band-name').filter({ hasText: 'The Age of Wards' })).toBeVisible()
  await expect(page.locator('.tl-band-name').filter({ hasText: 'The Ashen Age' })).toBeVisible()
  await expect(page.locator('.tl-today')).toBeVisible()

  // An event with an end is a bar; one with only "1224 to 1255 AW" written on it is a bar too.
  const war = page.locator('.tl-ev.tl-span', { hasText: 'The War of the Empty Throne' })
  await expect(war).toBeVisible()
  await expect(page.locator('.tl-ev.tl-span', { hasText: 'The Toll War' })).toBeVisible()
  // An undated myth is a hollow dot.
  await expect(page.locator('.tl-ev.guess', { hasText: 'The Godsdawn' })).toBeVisible()

  await war.click()
  const card = page.locator('.tl-card')
  await expect(card).toContainText('3 Longnight 2981 AW to 20 Frostcall 3002 AW')
  await expect(card.getByRole('link', { name: 'Open page' })).toHaveAttribute('href', new RegExp(`/p/${world.pageSlug('The War of the Empty Throne')}$`))
  await card.getByRole('button', { name: 'Close' }).click()
  await expect(card).toHaveCount(0)

  // Zooming: the wheel, the buttons and the keyboard all narrow what's shown; Fit shows it all again.
  const showing = page.locator('.tl-showing')
  const all = await showing.textContent()
  expect(all).toContain('Before the Count')
  const box = (await line.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.72, box.y + box.height / 2)
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -240)
  await expect(showing).not.toHaveText(all!)
  await expect(showing).toContainText('AW')
  const wheeled = await showing.textContent()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(showing).not.toHaveText(wheeled!)
  await page.getByRole('button', { name: 'Fit' }).click()
  await expect(showing).toHaveText(all!)
  await line.focus()
  await page.keyboard.press('+')
  await expect(showing).not.toHaveText(all!)
  await page.keyboard.press('0')
  await expect(showing).toHaveText(all!)

  // Dragging moves along the line, and isn't a click on the event it started on.
  await page.keyboard.press('+')
  await page.keyboard.press('+')
  await expect(page.getByRole('button', { name: 'Fit' })).toBeEnabled()
  await page.waitForTimeout(500)
  const before = await showing.textContent()
  // A dot well inside the box, to start the drag on.
  const from = await line.evaluate((el) => {
    const box = el.getBoundingClientRect()
    for (const dot of el.querySelectorAll('.tl-ev:not(.tl-span) .tl-dot')) {
      const r = dot.getBoundingClientRect()
      if (r.left > box.left + 250 && r.right < box.right - 100) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }
    return null
  })
  expect(from).not.toBeNull()
  await page.mouse.move(from!.x, from!.y)
  await page.mouse.down()
  await page.mouse.move(from!.x - 150, from!.y, { steps: 6 })
  await page.mouse.up()
  await expect(showing).not.toHaveText(before!)
  await expect(page.locator('.tl-card')).toHaveCount(0)

  // The List and the Month are still there, and the address says which.
  await page.locator('.segmented').getByRole('button', { name: 'List' }).click()
  await expect.poll(() => here(page)).toBe(`${w}/timeline?view=list`)
  await expect(page.locator('.timeline-era').first()).toBeVisible()
  await expect(page.locator('ol.timeline .when', { hasText: '3 Longnight 2981 AW to 20 Frostcall 3002 AW' })).toBeVisible()
  await expect(line).toHaveCount(0)
})

test('a double-click on an empty spot of the line opens a new event in that age, with a date', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  await open(page, `${w}/timeline`)
  const line = page.locator('.tl-box')
  const band = (await page.locator('.tl-band', { has: page.locator('.tl-band-name', { hasText: 'The Imperial Age' }) }).boundingBox())!
  const box = (await line.boundingBox())!
  // The bottom row of the band is empty at this zoom.
  await page.mouse.dblclick(band.x + band.width / 2, box.y + box.height - 75)
  await page.waitForURL(/[?&]new=1/)
  const form = page.locator('form.editor')
  await expect(form.locator('label', { hasText: 'Age of history' }).locator('select')).toHaveValue((world.world.ages as { id: string; name: string }[]).find((a) => a.name === 'The Imperial Age')!.id)
  // From this far out the event gets a year, somewhere in the Imperial Age (1740 to 2981).
  const written = await form.getByLabel('Or describe when').inputValue()
  expect(written).toMatch(/^\d+ AW$/)
  expect(Number.parseInt(written)).toBeGreaterThan(1740)
  expect(Number.parseInt(written)).toBeLessThan(2981)
  // Cancel drops it: nothing was saved.
  const id = decodeURIComponent(new URL(page.url()).pathname.split('/').pop()!)
  await form.getByRole('button', { name: 'Cancel' }).first().click()
  await expect.poll(() => getRecord(page, 'entities', id)).toBeUndefined()
})

test('“Until” on an event’s page makes it a bar on the line, and the page says both dates', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const crowning = world.page('The Crowning of Caedric')
  const before = await (async () => {
    await open(page, `${w}/p/${world.pageSlug(crowning.name)}?edit=1`)
    return getRecord(page, 'entities', crowning.id)
  })()
  try {
    const until = page.locator('form.editor label', { hasText: 'Until, if it lasted a while' })
    await expect(until).toBeVisible()
    // Picking a day starts from the event's own month and year, not from today.
    await until.getByLabel('Day').selectOption('28')
    await expect(until.getByLabel('Year')).toHaveValue('1740')
    await page.locator('form.editor').getByRole('button', { name: 'Save', exact: true }).first().click()
    await expect(page.locator('.entity-head .kicker')).toContainText('15 Highsun to')
    await expect(page.locator('.entity-head .kicker')).toContainText('28 Highsun 1740 AW')
    await expect.poll(async () => (await getRecord(page, 'entities', crowning.id))?.eventEnd).toEqual({ year: 1740, month: 5, day: 28 })

    // Thirteen days is a sliver from this far out, so give it a reign's length; it's a bar on the line.
    await patchRecord(page, 'entities', crowning.id, { eventEnd: { year: 1900, month: 5, day: 28 } })
    await open(page, `${w}/timeline`)
    const bar = page.locator('.tl-ev.tl-span', { hasText: 'The Crowning of Caedric' })
    await expect(bar).toBeVisible()
    await bar.click()
    await expect(page.locator('.tl-card')).toContainText('15 Highsun 1740 AW to 28 Highsun 1900 AW')
  } finally {
    await putBack(page, 'entities', [[crowning.id, before]])
  }
})

test.describe('as a player', () => {
  test('the line shows what players know, with no way to add and no GM-only event', async ({ page, world }) => {
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/timeline`)
    const line = page.locator('.tl-box')
    await expect(line).toBeVisible()
    await expect(page.locator('.tl-ev.tl-span', { hasText: 'The War of the Empty Throne' })).toBeVisible()
    await expect(page.getByRole('button', { name: '+ New event' })).toHaveCount(0)
    await expect(page.locator('.tl-ev.gm')).toHaveCount(0)
    const hidden = world.dump.entities.filter((e) => e.type === 'event' && e.visibility === 'gm' && !e.template)
    expect(hidden.length).toBeGreaterThan(0)
    const html = await page.locator('.tl').innerHTML()
    for (const e of hidden) expect(html).not.toContain(e.name)
    // A double-click adds nothing.
    const box = (await line.boundingBox())!
    await page.mouse.dblclick(box.x + box.width * 0.4, box.y + box.height - 75)
    await page.waitForTimeout(300)
    expect(here(page)).toBe(`/w/${world.slug}/timeline`)
    // A picked event says when, and offers its page but not its dates to change.
    await page.locator('.tl-ev.tl-span', { hasText: 'The War of the Empty Throne' }).click()
    await expect(page.locator('.tl-card')).toContainText('3 Longnight 2981 AW to 20 Frostcall 3002 AW')
    await expect(page.locator('.tl-card').getByRole('link', { name: 'Change its dates' })).toHaveCount(0)
  })
})

test('Ages of history fits its dialog; a dated event sits in the age of its date; a new event starts on today; a year alone stays a year (CAMPAIGN-1, -9, WORLDBUILDING-4)', async ({ page, world }) => {
  for (const w of [1440, 390]) {
    await page.setViewportSize({ width: w, height: 800 })
    await open(page, `/w/${world.slug}/timeline?view=list`)
    await page.getByRole('button', { name: 'Ages of history' }).click()
    const bad = await page.evaluate(() => {
      const d = document.querySelector('.modal, [role=dialog]')!.getBoundingClientRect()
      return [...document.querySelectorAll<HTMLElement>('.ages-list input, .ages-list textarea, .ages-list button')].filter((el) => el.getBoundingClientRect().right > d.right + 1).length
    })
    expect(bad).toBe(0)
    await page.keyboard.press('Escape')
  }
  await page.setViewportSize({ width: 1366, height: 860 })
  const ev = world.page('The First Imperial Loan')
  const was = await getRecord(page, 'entities', ev.id)
  try {
    await patchRecord(page, 'entities', ev.id, { eventWhen: { year: 3005, month: 2, day: 4 }, eventDate: '2720 AW' })
    await open(page, `/w/${world.slug}/timeline?view=list`)
    const sec = page.locator('section.timeline-era', { has: page.getByRole('link', { name: ev.name, exact: true }) })
    await expect(sec.locator('h2')).toContainText('Ashen')
    await open(page, `/w/${world.slug}/timeline`)
    await page.locator('.page-header').getByRole('button', { name: '+ New event' }).click()
    await expect(page.locator('form.editor')).toBeVisible()
    const d = await page.locator('form.editor label', { hasText: 'Date on the calendar' }).getByLabel('Year').inputValue()
    expect(d).toBe('3011')
    await page.locator('form.editor').getByRole('button', { name: 'Cancel' }).first().click()
    // A year alone stays a year alone.
    await open(page, `/w/${world.slug}/timeline?view=list`)
    await page.locator('.page-header').getByRole('button', { name: '+ New event' }).click()
    const date = page.locator('form.editor label', { hasText: 'Date on the calendar' })
    // Clearing the day keeps the month and the year, in the boxes and in the words (JOURNEYS-13).
    await date.getByLabel('Day').selectOption('')
    await expect(date.getByLabel('Year')).toHaveValue('3011')
    await expect(date.getByLabel('Month')).toHaveValue('8')
    await expect(page.locator('form.editor').getByPlaceholder(/3011 AW, Year/)).toHaveValue('Ashfall 3011 AW')
    await date.getByLabel('Month').selectOption('')
    await date.getByLabel('Year').fill('2900')
    await expect(date.getByLabel('Day')).toHaveValue('')
    await expect(page.locator('form.editor').getByPlaceholder(/3011 AW, Year/)).toHaveValue('2900 AW')
    await page.locator('form.editor').getByRole('button', { name: 'Cancel' }).first().click()
  } finally {
    await putBack(page, 'entities', [[ev.id, was!]])
  }
})

test('the List’s order is the Line’s: a day or a written year by when it was, one with no date where its number fits (HISTORY-3)', () => {
  const e = (name: string, more: Partial<Entity>) => ({ id: name, name, type: 'event', createdAt: 1, ...more }) as Entity
  // As Meridew ships: a rising with a day (331) and toll years only written down (262 to 331), numbered the other way round.
  const list = [
    e('Rising', { eventWhen: { year: 331, month: 2, day: 4 }, eventOrder: 10 }),
    e('Tolls', { eventDate: '262 to 331 AW', eventOrder: 20 }),
    e('Myth', { eventOrder: 5 }),
    e('After the rising', { eventOrder: 11 }),
    e('Last', { eventOrder: 99 }),
    e('Old', { eventDate: '12', eventOrder: 1 }),
  ]
  const names = (es: Entity[]) => es.map((x) => x.name)
  expect(names(inTimeOrder(list, calendar))).toEqual(['Old', 'Myth', 'Tolls', 'Rising', 'After the rising', 'Last'])
  expect(names(inTimeOrder([...list].reverse(), calendar))).toEqual(['Old', 'Myth', 'Tolls', 'Rising', 'After the rising', 'Last'])
  // The Line, handed them in that order, draws them in it.
  const line = buildLine([{ key: 'pre', era: 'pre', title: 'History', items: inTimeOrder(list, calendar) }], calendar)
  expect(names([...line.events].sort((a, b) => a.u - b.u).map((x) => x.e))).toEqual(['Old', 'Myth', 'Tolls', 'Rising', 'After the rising', 'Last'])
  // A loose event after a long bar and before a short one stays between them on the Line too.
  const bars = inTimeOrder([e('Reign', { eventDate: '100 to 160', eventOrder: 1 }), e('Rumour', { eventOrder: 2 }), e('Fire', { eventDate: '120', eventOrder: 3 })], undefined)
  const drawn = buildLine([{ key: 'pre', era: 'pre', title: 'History', items: bars }], undefined)
  expect(names([...drawn.events].sort((a, b) => a.u - b.u).map((x) => x.e))).toEqual(['Reign', 'Rumour', 'Fire'])
})

test('a day the calendar doesn’t have reads as the real day it falls on (HISTORY-11)', () => {
  const realms = CALENDAR_PRESETS.harptos.calendar
  const shieldmeet = realms.months.findIndex((m) => m.name === 'Shieldmeet')
  expect(formatDate(realms, { year: 1372, month: shieldmeet, day: 1 }, false)).toBe('Shieldmeet 1372 DR')
  expect(formatDate(realms, { year: 1373, month: shieldmeet, day: 1 }, false)).toBe('1 Eleasis 1373 DR')
  const greyhawk = CALENDAR_PRESETS.greyhawk.calendar
  expect(formatDate(greyhawk, { year: 576, month: 8, day: 22 }, false)).toBe('15 Reaping 576 CY')
  expect(formatDate(greyhawk, { year: 576, month: 8, day: 3 }, false)).toBe('3rd day of Richfest 576 CY')
})

test('nothing on the Line is printed over anything else: names, Today, session marks, and the ages’ names in full on a phone (HISTORY-8, -12, PAINT-6)', async ({ page, world }) => {
  const clashes = () =>
    page.locator('.tl-box').evaluate((box) => {
      const b = box.getBoundingClientRect()
      const rows = [...box.querySelectorAll<HTMLElement>('.tl-name, .tl-today span, .tl-played, .tl-band-name')]
        .map((el) => ({ text: el.textContent ?? '', r: el.getBoundingClientRect() }))
        .filter((x) => x.r.width > 1 && x.r.right > b.left && x.r.left < b.right)
        // the line box of a name is taller than its letters
        .map((x) => ({ text: x.text, l: Math.max(x.r.left, b.left) + 1, t: x.r.top + 2, r: Math.min(x.r.right, b.right) - 1, b: x.r.bottom - 2 }))
      return rows.flatMap((x, i) => rows.slice(i + 1).flatMap((y) => (x.l < y.r && x.r > y.l && x.t < y.b && x.b > y.t ? [`${x.text} / ${y.text}`] : [])))
    })
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width: w, height: h })
    await open(page, `/w/${world.slug}/timeline?view=line`)
    await expect(page.locator('.tl-ev').first()).toBeVisible()
    await expect(page.locator('.tl-band-name')).toHaveCount(6)
    // Whole, but for a word that is longer by itself than its age is wide.
    await expect.poll(() => page.locator('.tl-band-name').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2).map((el) => el.textContent))).toEqual([])
    expect(await clashes()).toEqual([])
    for (let i = 0; i < 4; i++) {
      await page.getByRole('button', { name: 'Zoom in' }).click()
      await page.waitForTimeout(350)
      expect(await clashes()).toEqual([])
    }
  }
})

test('a name on the Line lies on its own ground, so no age’s edge or Today line crosses its letters', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/timeline?view=line`)
  await expect(page.locator('.tl-ev').first()).toBeVisible()
  // (a name written inside its own bar has the bar behind it)
  const bare = () => page.locator('.tl-ev:not(.label-in) > .tl-name').evaluateAll((els) => els.filter((el) => /^(transparent|rgba\(.*, 0\))$/.test(getComputedStyle(el).backgroundColor)).map((el) => el.textContent))
  for (const id of LOOKS.map((l) => l.id)) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), id)
    expect(await bare(), id).toEqual([])
  }
  // And it lies over the edges, not under them.
  const under = await page.locator('.tl-ev:not(.label-in) > .tl-name').evaluateAll((els) =>
    els.flatMap((el) => {
      const r = el.getBoundingClientRect()
      const box = el.closest('.tl-box')!.getBoundingClientRect()
      const x = r.left + r.width / 2
      if (r.width < 4 || x < box.left || x > box.right || r.bottom > innerHeight) return []
      return document.elementFromPoint(x, r.top + r.height / 2)?.closest('.tl-ev') ? [] : [el.textContent]
    }),
  )
  expect(under).toEqual([])
})

test('“Today” is a whole line in the blue of “here” in every look, unlike what is GM only and unlike the accent; and a session’s mark has an edge one can see', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/timeline?view=line`)
  await expect(page.locator('.tl-today')).toBeVisible()
  await expect(page.locator('.tl-played').first()).toBeVisible()
  for (const { id } of LOOKS) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), id)
    const got = await page.locator('.tl-today').evaluate((el) => {
      const probe = el.appendChild(document.createElement('i'))
      const colour = (v: string) => ((probe.style.color = v), getComputedStyle(probe).color)
      const line = getComputedStyle(el), here = colour('var(--here)')
      // How far apart two colours are to the eye (CIE76, from Lab): 2 can just be told apart, 20 is another colour.
      const lab = (c: string) => {
        const [r, g, b] = c.match(/[\d.]+/g)!.map((x) => ((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))(+x / 255))
        const [x, y, z] = [(0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883].map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116))
        return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
      }
      const near = ['--ward', '--secret-ink', '--accent'].filter((v) => Math.hypot(...lab(here).map((n, i) => n - lab(colour(`var(${v})`))[i])) < 20)
      const out = { style: line.borderLeftStyle, line: line.borderLeftColor === here, word: getComputedStyle(el.querySelector('span')!).color === here, near }
      probe.remove()
      return out
    })
    expect(got, id).toEqual({ style: 'solid', line: true, word: true, near: [] })
    expect((await faintEdges(page)).filter((x) => x.includes('tl-played')), id).toEqual([])
  }
})

test('on a phone the timeline keeps to the page with a very long place name in its list, and “+ New event” is in sight', async ({ page, world }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const place = world.dump.entities.find((e) => e.type === 'location' && !(e as { template?: boolean }).template)!
  const was = await patchRecord(page, 'entities', place.id, { name: 'The Long Wet Causeway of the Seventh Lantern Keeper and All Her Many Sisters' })
  try {
    for (const view of ['line', 'list']) {
      await open(page, `/w/${world.slug}/timeline?view=${view}`)
      await expect(page.locator('.timeline-controls select').first()).toBeVisible()
      expect(await page.locator('.content, .app-shell').evaluateAll((els) => els.map((e) => e.scrollWidth - e.clientWidth).filter((d) => d > 1)), view).toEqual([])
      const wide = await page.locator('.timeline-controls, .timeline-controls select, main .page-header button.primary').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.width && (r.right > innerWidth + 1 || r.left < -1)).length)
      expect(wide, view).toBe(0)
      await expect(page.getByRole('button', { name: /New event/ }).first()).toBeInViewport({ ratio: 1 })
    }
  } finally {
    await putBack(page, 'entities', [[place.id, was]])
  }
})

test('removing an age has an Undo that puts it back in its place (HISTORY-15)', async ({ page, world }) => {
  const before = await (async () => {
    await open(page, `/w/${world.slug}/timeline?view=list`)
    return getRecord(page, 'worlds', world.id)
  })()
  const names = async () => ((await getRecord(page, 'worlds', world.id))!.ages as { name: string }[]).map((a) => a.name)
  const all = await names()
  try {
    await page.getByRole('button', { name: 'Ages of history' }).click()
    await page.locator('.ages-list li').nth(2).getByRole('button', { name: 'Remove' }).click()
    await page.locator('.modal, [role=dialog]').getByRole('button', { name: 'Save' }).click()
    await expect.poll(names).toEqual(all.filter((_, i) => i !== 2))
    await expect(page.locator('.undo-toast')).toContainText(`Removed “${all[2]}”`)
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(names).toEqual(all)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('naming the first month of a calendar of your own never folds the months shut, and a number being typed is left alone (HISTORY-4, CODE-12)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/date`)
  const before = await getRecord(page, 'worlds', world.id)
  try {
    await patchRecord(page, 'worlds', world.id, { calendar: { ...CALENDAR_PRESETS.custom.calendar, preset: 'custom' } })
    await open(page, `/w/${world.slug}/date`)
    await page.getByRole('button', { name: 'Edit calendar' }).click()
    const month = page.getByLabel('Month name').first()
    await expect(month).toBeVisible()
    await month.click()
    await month.press('ControlOrMeta+a')
    await page.keyboard.type('Frostmonth', { delay: 40 })
    await expect(month).toBeVisible()
    await expect(month).toHaveValue('Frostmonth')
    const months = async () => ((await getRecord(page, 'worlds', world.id))!.calendar as WorldCalendar).months[0]
    await expect.poll(months).toMatchObject({ name: 'Frostmonth' })
    const days = page.locator('.cal-row').first().getByLabel('Days', { exact: true })
    await days.fill('')
    await expect(days).toHaveValue('')
    await days.pressSequentially('28')
    await expect(days).toHaveValue('28')
    await expect.poll(months).toMatchObject({ days: 28 })
    await days.fill('300000')
    await days.blur()
    await expect(days).toHaveValue('1000')
    // On a phone every month's name is in sight in full (HISTORY-6), and the page is no wider than the phone.
    await month.fill('The Long Month of the Drowned Bell')
    await page.setViewportSize({ width: 390, height: 844 })
    expect((await month.boundingBox())!.width).toBeGreaterThan(220)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  } finally {
    await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('a dated event’s age is the one its year falls in (ageOfDate)', () => {
  const ages = [
    { id: 'myth', name: 'Myth', span: 'myth, long ago' },
    { id: 'crowns', name: 'Crowns', span: '940 to 1740 AW' },
    { id: 'imperial', name: 'Imperial', span: '1740 to 2981 AW' },
    { id: 'ashen', name: 'Ashen', span: '2981 AW to now' },
  ]
  const at = (e: Partial<Entity>) => ageOfDate({ eventEra: 'pre', ...e }, ages, undefined)?.id
  expect(at({ eventWhen: { year: 3011, month: 8, day: 14 }, eventAge: 'imperial' })).toBe('ashen')
  expect(at({ eventDate: '1200 AW', eventAge: 'imperial' })).toBe('crowns')
  // On the year one age ends and the next begins, the one it was filed under.
  expect(at({ eventDate: '1740 AW', eventAge: 'crowns' })).toBe('crowns')
  expect(at({ eventDate: '1740 AW' })).toBe('imperial')
  // No year, no age from the date.
  expect(at({ eventDate: 'Before the Count', eventAge: 'myth' })).toBeUndefined()
  // A campaign event moves only into an age that has ended.
  expect(ageOfDate({ eventEra: 'campaign', eventWhen: { year: 3011, month: 0, day: 1 } }, ages, undefined)).toBeUndefined()
  expect(ageOfDate({ eventEra: 'campaign', eventWhen: { year: 2720, month: 0, day: 1 } }, ages, undefined)?.id).toBe('imperial')
})
