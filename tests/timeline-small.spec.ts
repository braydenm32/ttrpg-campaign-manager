import { expect, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import { toCalendar } from '../src/calendarDates'
import { historyParts } from '../src/timelineScale'
import type { Entity, TimelineAge, WorldCalendar } from '../src/db'

/**
 * The small improvements to the timeline and its calendar (question 23, 13.2 and 13.3), on a laptop.
 * Without a browser: another calendar's months are matched past the feasts between them, and history in no age
 * stands where its years belong, never under the name of an age its reader can't see anything of. In the example
 * world: a month moved in the year takes every date in it along; the Month view goes to any month of any year, back
 * to today, and makes an event on a day; the Line is where it was left after an event's page, and says how many
 * events are each way when none is in view; and an event's page leads back to the Timeline.
 */

test.skip(({ device }) => device !== 'laptop', 'nothing here depends on the size of the screen')

const cal = (months: string[]): WorldCalendar => ({ months: months.map((m) => (m.startsWith('*') ? { name: m.slice(1), days: 1, festival: true } : { name: m, days: 30 })), weekdays: ['a', 'b'], era: '', leapEvery: 0, moons: [] }) as unknown as WorldCalendar

test('another calendar: the second month goes to the second, past the feasts, and a feast to the feast in its gap (HISTORY-11)', () => {
  const plain = cal(['One', 'Two', 'Three'])
  const feasts = cal(['Uno', '*Midwinter', 'Due', '*Greengrass', 'Tre'])
  const there = toCalendar(plain, feasts)
  expect(there({ year: 5, month: 0, day: 9 })).toEqual({ year: 5, month: 0, day: 9 })
  expect(there({ year: 5, month: 1, day: 9 })).toEqual({ year: 5, month: 2, day: 9 })
  expect(there({ year: 5, month: 2, day: 9 })).toEqual({ year: 5, month: 4, day: 9 })
  const back = toCalendar(feasts, plain)
  expect(back({ year: 5, month: 4, day: 9 })).toEqual({ year: 5, month: 2, day: 9 })
  // a feast with no feast to go to: the first day of the month after
  expect(back({ year: 5, month: 1, day: 1 })).toEqual({ year: 5, month: 1, day: 1 })
  expect(toCalendar(feasts, cal(['A', 'B', '*Harvest', 'C']))({ year: 5, month: 3, day: 1 })).toEqual({ year: 5, month: 2, day: 1 })
  // a month past the last: its last day
  expect(toCalendar(plain, cal(['A', 'B']))({ year: 5, month: 2, day: 9 })).toEqual({ year: 5, month: 1, day: 30 })
})

test('history in no age stands between the ages by its year, and an age a reader sees nothing of is never named (HISTORY-15)', () => {
  const ages = [{ id: 'a', name: 'Alpha', span: '0 to 100' }, { id: 'b', name: 'Bravo', span: '300 to 400' }, { id: 'c', name: 'Quillfeather', span: '600 to 700' }] as TimelineAge[]
  const ev = (name: string, eventDate: string, eventAge?: string) => ({ id: name, name, eventDate, eventAge }) as unknown as Entity
  const parts = (list: Entity[]) => historyParts(ages, list, (e) => e.eventAge, undefined).filter((p) => p.items.length).map((p) => [p.title, p.items.map((e) => e.name).join()])
  const list = [ev('in a', '50', 'a'), ev('in b', '350', 'b'), ev('in c', '650', 'c'), ev('gap', '200'), ev('later', '500')]
  expect(parts(list)).toEqual([['Alpha', 'in a'], ['After Alpha', 'gap'], ['Bravo', 'in b'], ['After Bravo', 'later'], ['Quillfeather', 'in c']])
  expect(parts([...list, ev('late', '900')]).at(-1)).toEqual(['Other history', 'late'])
  // one group alone is plainly Other history, in its place
  expect(parts(list.slice(0, 4))[1]).toEqual(['Other history', 'gap'])
  // a reader with nothing of Bravo or Quillfeather gets neither name
  expect(JSON.stringify(parts([ev('in a', '50', 'a'), ev('gap', '200'), ev('later', '500'), ev('late', '900')]))).not.toMatch(/Bravo|Quillfeather/)
})

test('a month moved later takes its dates along, twice when pressed twice, and the other arrow brings all back (HISTORY-30)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/date`)
  const before = await getRecord(page, 'worlds', world.id)
  const event = world.page('The War of the Empty Throne')
  const names = async () => ((await getRecord(page, 'worlds', world.id))!.calendar as WorldCalendar).months.map((m) => m.name)
  const start = async () => {
    const e = (await getRecord(page, 'entities', event.id)) as unknown as Entity
    return `${e.eventWhen!.day} ${(await names())[e.eventWhen!.month]}`
  }
  const was = await start()
  const all = await names()
  const evBefore = await getRecord(page, 'entities', event.id)
  try {
    await page.getByRole('button', { name: 'Edit calendar' }).click()
    await page.locator('summary', { hasText: 'Months and festivals' }).click()
    const name = all[9]
    await page.getByRole('button', { name: `Move ${name} later in the year` }).click()
    await expect.poll(names).toEqual([...all.slice(0, 9), all[10], name, all[11]])
    // the focus went with it: Enter again moves it on, to the end of the year
    await expect(page.getByRole('button', { name: `Move ${name} later in the year` })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect.poll(names).toEqual([...all.slice(0, 9), all[10], all[11], name])
    expect(await start()).toBe(was)
    const earlier = page.getByRole('button', { name: `Move ${name} earlier in the year` })
    await earlier.click()
    await expect.poll(async () => (await names()).indexOf(name)).toBe(10)
    // (the focus goes with it this way too; the list on the screen is then the one that is saved)
    await expect(earlier).toBeFocused()
    await earlier.click()
    await expect.poll(names).toEqual(all)
    expect(await getRecord(page, 'entities', event.id)).toMatchObject({ eventWhen: evBefore!.eventWhen, eventEnd: evBefore!.eventEnd })
  } finally {
    // (should it stop half way, every date goes back with the calendar)
    if (JSON.stringify(await names()) === JSON.stringify(all)) await putBack(page, 'worlds', [[world.id, before]])
  }
})

test('the Month goes to any month of any year, back to today, and makes an event on a day (HISTORY-28)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/timeline?view=month`)
  const today = page.getByRole('button', { name: 'Today', exact: true })
  await expect(page.getByLabel('Year', { exact: true })).toHaveValue('3011')
  await expect(today).toHaveCount(0)
  await page.getByLabel('Year', { exact: true }).fill('2981')
  await page.getByLabel('Year', { exact: true }).press('Enter')
  await page.getByLabel('Month', { exact: true }).selectOption({ label: 'Seedwake' })
  await expect(page.getByLabel('Year', { exact: true })).toHaveValue('2981')
  await today.click()
  await expect(page.getByLabel('Year', { exact: true })).toHaveValue('3011')
  await expect(page.getByLabel('Month', { exact: true })).toHaveValue('8')
  await page.getByLabel('Year', { exact: true }).fill('2981')
  await page.getByLabel('Year', { exact: true }).press('Enter')
  const plus = page.getByRole('button', { name: 'New event on 7 Ashfall' })
  await plus.focus()
  await plus.press('Enter')
  await expect(page.getByLabel('When, in words')).toBeVisible()
  await expect(page.getByLabel(/^(Date on the calendar )?[Yy]ear$/).first()).toHaveValue('2981')
  await page.getByRole('button', { name: 'Cancel' }).last().click()
})

test.describe('as a player', () => {
  test('the Month has no way to add', async ({ page, world }) => {
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/timeline?view=month`)
    await expect(page.getByLabel('Year', { exact: true })).toBeVisible()
    await expect(page.locator('.month-add')).toHaveCount(0)
  })
})

test('the Line is where it was left after an event’s page, and says where the events are when none is in view (HISTORY-27, -29)', async ({ page, world }) => {
  await open(page, `/w/${world.slug}/timeline`)
  const showing = page.locator('.tl-showing')
  const all = await showing.textContent()
  await page.locator('.tl-ev', { hasText: 'The Conquest of Iskaveth' }).click()
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await page.waitForTimeout(500)
  }
  const near = await showing.textContent()
  expect(near).not.toBe(all)
  await page.locator('.tl-card').getByRole('link', { name: 'Open page' }).click()
  // the page leads to the Timeline, and the Line is as it was
  await page.locator('.crumbs').getByRole('link', { name: 'Timeline' }).click()
  await expect(showing).toHaveText(near!)
  await expect(page.locator('.tl-card')).toContainText('The Conquest of Iskaveth')
  // further in, then along until nothing is in view
  for (let i = 0; i < 4; i++) {
    await page.getByRole('button', { name: 'Zoom in' }).click()
    await page.waitForTimeout(450)
  }
  const line = page.locator('.tl-box')
  const box = (await line.boundingBox())!
  const chips = page.locator('.tl-that-way')
  for (let i = 0; i < 6 && !(await chips.count()); i++) {
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height - 60)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height - 60, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(500)
  }
  await expect(chips).toHaveText([/^← \d+ events?$/, /^\d+ events? →$/])
  await chips.first().click()
  await expect(chips).toHaveCount(0)
})
