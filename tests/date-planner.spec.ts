import { expect, open, test } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { makePlayerCopy, offline } from './lib/playerCopy'
import { bestDates, fillFromUsual, handNames, nextAnswer, stretch, verdictLine, verdictWords, withHand, type Planner } from '../src/players/datePlanner'
import type { Availability, DateOption } from '../src/db'

/**
 * The session date planner (`src/players/Schedule.tsx`, sums in `src/players/datePlanner.ts`), on
 * a laptop and a phone. Without a browser: a stretch makes one date a ticked weekday and skips days
 * already on offer; hand-kept answers (the GM's own, someone typed in by name) keep the person in
 * the planner; Best dates puts the day everyone can make first, then the one missing one person; the
 * usual days fill only the blanks. In the example world: the GM puts four weeks of Fridays and
 * Saturdays on offer, fills in their own row and a row for someone not in the app, and Best dates
 * says the group can play, and the Desk's Next sessions has the best date so far; a joined player reads everyone's answers, the GM's included, with their
 * own row the one they can change. Each test puts back what it changed.
 */

/** `SHOTS_DIR=<folder>` saves a picture of the planner. */
const shot = async (where: import('@playwright/test').Locator, name: string) => {
  if (process.env.SHOTS_DIR) await where.screenshot({ path: `${process.env.SHOTS_DIR}/date-planner-${name}-${test.info().project.name}.png` })
}

const day = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

test.describe('without a browser', () => {
  test('the sums', () => {
    // A Monday a long way ahead, so every date is still ahead.
    const from = '2040-01-02'
    const two = stretch({ from, weeks: 2, days: [5, 6], time: '18:30' })
    expect(two.map((o) => o.at)).toEqual(['2040-01-06T18:30', '2040-01-07T18:30', '2040-01-13T18:30', '2040-01-14T18:30'])
    expect(stretch({ from, weeks: 2, days: [5, 6], time: '18:30', have: two.slice(0, 2) })).toHaveLength(2)
    expect(stretch({ from, weeks: 12, days: [0, 1, 2, 3, 4, 5, 6], time: '19:00' }).length).toBeLessThanOrEqual(60)
    expect(stretch({ from, weeks: 2, days: [], time: '19:00' })).toEqual([])

    // A typed-in person stays with no answer; the GM's empty answer leaves nothing behind.
    let [a, b] = two
    a = withHand(a, { name: 'Jo' }, undefined)
    expect(handNames([a, b])).toEqual(['Jo'])
    a = withHand(withHand(a, { gm: true }, 'yes'), { gm: true }, undefined)
    expect(a.hand).toEqual([{ name: 'Jo' }])
    expect(nextAnswer(undefined)).toBe('yes')
    expect(nextAnswer('yes')).toBe('maybe')
    expect(nextAnswer('maybe')).toBe('no')
    expect(nextAnswer('no')).toBeUndefined()

    // Best dates: everyone first, then one missing, then the rest; the soonest wins a tie.
    const people: Planner[] = [
      { key: 'gm', name: 'GM', kind: 'gm' },
      { key: 'u:1', name: 'Ash', kind: 'player' },
      { key: 'n:Jo', name: 'Jo', kind: 'hand' },
    ]
    const grid: Record<string, Availability[]> = {
      [two[0].id]: ['yes', 'no', 'yes'],
      [two[1].id]: ['yes', 'yes', 'yes'],
      [two[2].id]: ['yes', 'maybe', 'yes'],
      [two[3].id]: ['yes', 'yes'],
    }
    const of = (o: DateOption, p: Planner) => grid[o.id]?.[people.indexOf(p)]
    const best = bestDates(two, people, of)
    expect(best.map((v) => v.option.id)).toEqual([two[1].id, two[2].id, two[3].id, two[0].id])
    expect(verdictLine(best[0])).toBe('Everyone can make it.')
    expect(verdictLine(best[1])).toBe('No one says no, Ash is a maybe.')
    // The person reading is “you”, a player's GM is “your GM”, and a name keeps its capital inside a sentence.
    const you: Planner = { key: 'u:me', name: 'You', kind: 'player', you: true }
    const yourGM: Planner = { key: 'gm', name: 'GM', kind: 'gm', said: 'your GM' }
    const bart: Planner = { key: 'n:Bartholomew', name: 'Bartholomew', kind: 'hand' }
    const none = { option: two[0], yes: [], no: [], maybe: [], waiting: [], everyone: false }
    expect(verdictLine({ ...none, maybe: [you], waiting: [yourGM, bart] })).toBe('You’re a maybe, waiting on your GM and Bartholomew.')
    expect(verdictLine({ ...none, no: [you] })).toBe('You can’t.')
    expect(verdictWords({ ...none, maybe: [bart], waiting: [you] })).toBe('Bartholomew is a maybe, waiting on you')
    expect(verdictWords({ ...none, everyone: true })).toBe('everyone can make it')
    expect(verdictLine(best[2])).toBe('Waiting on Jo.')
    expect(verdictLine(best[3])).toBe('Ash can’t.')
    // A date gone by isn't counted.
    expect(bestDates([{ id: 'old', at: '2001-01-01T19:00' }], people, of)).toEqual([])

    // The usual days fill only the blanks: yes on a usual day, no on any other.
    const fills = fillFromUsual(two, [6], (o) => (o.id === two[1].id ? 'maybe' : undefined))
    expect(fills.map((f) => [f.option.at.slice(0, 10), f.answer])).toEqual([
      ['2040-01-06', 'no'],
      ['2040-01-13', 'no'],
      ['2040-01-14', 'yes'],
    ])
  })
})

test('the GM puts weeks of days on offer, fills in rows, and Best dates finds the day', async ({ page, world }) => {
  const campaign = world.dump.campaigns[0]
  await open(page, `/w/${world.slug}`)
  const before = await getRecord(page, 'campaigns', campaign.id)
  try {
    await putBack(page, 'campaigns', [[campaign.id, { ...(before as Row), schedule: [], booked: undefined }]])
    await open(page, `/w/${world.slug}/c/${campaign.id}`)
    const planner = page.locator('.scheduler')
    await planner.scrollIntoViewIfNeeded()
    await expect(planner.getByText('No dates on offer yet')).toBeVisible()

    // Four weeks of Fridays and Saturdays from tomorrow (the form starts there).
    await expect(planner.locator('.offer-dates')).toHaveAttribute('open', '')
    await planner.getByRole('button', { name: /^Offer these \d+ days$/ }).click()
    const rows = planner.locator('table.planner tbody tr')
    await expect(rows).toHaveCount(8)
    await expect(planner.getByText('No answers yet.')).toBeVisible()

    // Someone who isn't in the app gets a row of their own.
    await planner.getByLabel('Name of someone not in the app').fill('Jo')
    await planner.getByRole('button', { name: '+ Add a person' }).click()
    await expect(planner.locator('thead th', { hasText: 'Jo' })).toBeVisible()
    await planner.getByLabel('Name of someone not in the app').fill('jo')
    await expect(planner.getByText('jo is already in the planner.')).toBeVisible()
    await planner.getByLabel('Name of someone not in the app').fill('')

    // The GM and Jo can both make the second date; one tap is can make it.
    const second = rows.nth(1)
    await second.getByRole('button', { name: /^You \(GM\),/ }).click()
    await second.getByRole('button', { name: /^Jo,/ }).click()
    await expect(second.locator('td.cell.yes')).toHaveCount(2)
    await expect(planner.locator('.best-dates')).toContainText('The group can play on')
    await expect(planner.locator('.best-list li').first()).toContainText('Everyone can make it.')
    await expect(planner.locator('.best-list li').first().getByRole('button', { name: 'Book it' })).toBeVisible()

    // A second tap is maybe, and the date drops out of everyone.
    await second.getByRole('button', { name: /^Jo,/ }).click()
    await expect(second.locator('td.cell.maybe')).toHaveCount(1)
    await expect(planner.locator('.best-dates')).toContainText('No date suits everyone yet')
    await expect(planner.locator('.best-list li').first()).toContainText('Jo is a maybe')

    // The usual days fill the GM's blanks (Saturdays yes, the rest no) and leave the answered one.
    await planner.getByRole('group', { name: 'Days you’re usually free' }).getByRole('button', { name: 'Sat' }).click()
    await planner.getByRole('button', { name: 'Fill in my blanks' }).click()
    await expect(page.getByText(/^7 dates filled in\.$/)).toBeVisible()
    const saved = (await getRecord(page, 'campaigns', campaign.id)) as Row & { schedule: DateOption[] }
    const gm = saved.schedule.map((o) => o.hand?.find((h) => h.gm)?.answer)
    expect(gm.every(Boolean)).toBe(true)
    await shot(planner, 'gm')
    // Nothing on the campaign but the dates: the answers ride on them.
    expect(Object.keys(saved).filter((k) => !['schedule', 'booked', ...Object.keys(before as Row)].includes(k))).toEqual([])

    // The Desk has the best date so far, linking to the planner.
    await open(page, `/w/${world.slug}`)
    const line = page.locator('.coming-up .best-so-far')
    await expect(line).toContainText(`Finding a date: ${campaign.name}`)
    await expect(line).toContainText('Best so far')
    await expect(line).toContainText('Jo is a maybe')
    await line.getByRole('link').click()
    await expect(page).toHaveURL(new RegExp(`/c/${campaign.id}$`))
    await planner.scrollIntoViewIfNeeded()

    // A whole table with a long name among them: the planner slides inside its own box, and the page
    // (with a phone's bottom bar) stays the width of the screen (SESSION-2).
    for (const name of ['Bartholomew Featherstonehaugh', 'Sam', 'Alexandrina']) {
      await planner.getByLabel('Name of someone not in the app').fill(name)
      await planner.getByRole('button', { name: '+ Add a person' }).click()
      await expect(planner.locator('thead th', { hasText: name })).toBeVisible()
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

    // Quick taps in one square, and in two at once, all count.
    const third = rows.nth(2)
    const sam = third.getByRole('button', { name: /^Sam,/ })
    await sam.evaluate((b: HTMLButtonElement) => {
      b.click()
      b.click()
      b.click()
    })
    await third.getByRole('button', { name: /^Jo,/ }).click()
    await expect(third.locator('td.cell.no')).toHaveCount(1)
    await expect
      .poll(async () => ((await getRecord(page, 'campaigns', campaign.id)) as Row & { schedule: DateOption[] }).schedule[2].hand?.filter((h) => !h.gm).map((h) => `${h.name} ${h.answer}`).sort())
      .toEqual(['Jo yes', 'Sam no'])

    // Taking Jo out has Undo.
    await planner.getByRole('button', { name: 'Take Jo out of the planner' }).click()
    await expect(planner.locator('thead th', { hasText: 'Jo' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(planner.locator('thead th', { hasText: 'Jo' })).toBeVisible()
  } finally {
    await putBack(page, 'campaigns', [[campaign.id, before]])
  }
})

test('a joined player reads everyone’s answers and changes only their own row', async ({ page, world }) => {
  await offline(page)
  await open(page, `/w/${world.slug}`)
  const copy = await makePlayerCopy(page, world, 'member')
  const campaign = world.dump.campaigns[0] as unknown as Row
  const id = `${campaign.id}@mtestcop`
  const schedule: DateOption[] = [
    { id: 'd1', at: `${day(3)}T19:00`, hand: [{ name: '', gm: true, answer: 'yes' }] },
    { id: 'd2', at: `${day(4)}T19:00`, hand: [{ name: '', gm: true, answer: 'yes' }] },
  ]
  try {
    await putBack(page, 'campaigns', [[id, { ...campaign, id, worldId: copy.id, status: 'active', visibility: 'players', schedule, booked: undefined }]])
    const w = (await getRecord(page, 'worlds', copy.id)) as Row & { shared: Record<string, unknown> }
    await putBack(page, 'worlds', [
      [
        copy.id,
        {
          ...w,
          shared: {
            ...w.shared,
            availability: [
              { optionId: 'd1', userId: 'u-ash', answer: 'no' },
              { optionId: 'd2', userId: 'u-ash', answer: 'yes' },
              { optionId: 'd2', userId: 'u-sam', answer: 'yes' },
            ],
          },
        },
      ],
    ])
    // The GM's link names the world by its id on the server, and opens the copy right at the planner.
    await open(page, `/w/testcopy?at=when`)
    await expect(page.locator('#when')).toBeInViewport()
    const planner = page.locator('.scheduler').first()
    await planner.scrollIntoViewIfNeeded()
    await expect(planner.locator('.best-dates')).toContainText('The group can play on')
    await expect(planner.locator('.best-list li').first()).toContainText('Everyone can make it.')
    await expect(planner.getByRole('button', { name: 'Book it' })).toHaveCount(0)
    // Your own row is buttons; the GM's and Ash's are only read.
    const first = planner.locator('table.planner tbody tr').first()
    await expect(first.getByRole('button')).toHaveCount(1)
    await expect(first.getByRole('button', { name: /^You,/ })).toBeVisible()
    await expect(first.getByRole('img', { name: /^GM, .*Can make it$/ })).toBeVisible()
    await expect(first.getByRole('img', { name: /^Ash, .*Can’t make it$/ })).toBeVisible()
    await expect(planner.getByRole('button', { name: 'Fill in my blanks' })).toBeVisible()
    await expect(planner.getByText('Put dates on offer')).toHaveCount(0)
    await shot(planner, 'player')
    // Three quick taps on a slow line: the square answers at once, and what the server ends with is the last of them (LIVE-4).
    const sent: unknown[] = []
    await page.route(/\/rpc\/set_availability/, async (r) => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
      sent.push((r.request().postDataJSON() as { answer: unknown }).answer)
      await new Promise((done) => setTimeout(done, 700))
      await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: 'null' })
    })
    const own = first.getByRole('button', { name: /^You,/ })
    await own.click()
    await own.click()
    await own.click()
    await expect(own).toHaveAccessibleName(/Can’t make it/)
    await expect.poll(() => sent.at(-1)).toBe('no')
    await expect
      .poll(async () => ((await getRecord(page, 'worlds', copy.id)) as unknown as { shared: { availability: { optionId: string; userId: string; answer: string }[]; me: string } }).shared.availability.find((a) => a.optionId === 'd1' && !/ash|sam/.test(a.userId))?.answer)
      .toBe('no')
    await expect(own).toHaveAccessibleName(/Can’t make it/)
    // One that can't be kept goes back, and says so.
    await page.unroute(/\/rpc\/set_availability/)
    await own.click()
    await expect(planner.locator('.error')).toBeVisible()
    await expect(own).toHaveAccessibleName(/Can’t make it/)
    // The room's Next session label sits beside its answer, never on top of it (search's answer rows once took its class).
    const chip = await page.locator('.room-answers .answer-row').first().locator('.stage-chip').boundingBox()
    const said = await page.locator('.room-answers .answer-row').first().locator('.answer-text').boundingBox()
    expect(chip && said).toBeTruthy()
    if (test.info().project.name === 'phone') expect(said!.y).toBeGreaterThanOrEqual(chip!.y + chip!.height - 1)
    else expect(said!.x).toBeGreaterThanOrEqual(chip!.x + chip!.width - 1)
  } finally {
    await putBack(page, 'campaigns', [[id, null]])
    await copy.remove()
  }
})

test('Send to your players offers the group chat a link that opens at the planner', async ({ page, world }) => {
  const campaign = world.dump.campaigns[0]
  await offline(page)
  await open(page, `/w/${world.slug}`)
  const before = await getRecord(page, 'campaigns', campaign.id)
  const wasWorld = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  try {
    const schedule: DateOption[] = [
      { id: 'send-1', at: `${day(3)}T19:00` },
      { id: 'send-2', at: `${day(4)}T19:00` },
    ]
    await putBack(page, 'campaigns', [[campaign.id, { ...(before as Row), schedule, booked: undefined }]])
    await open(page, `/w/${world.slug}/c/${campaign.id}`)
    await page.getByRole('button', { name: 'Send to your players' }).click()
    const card = page.getByRole('complementary', { name: 'Post a link for the group' })
    await expect(card).toContainText(`Your GM has 2 dates on offer for ${campaign.name}: mark the ones you can make.`)
    await expect(card).toContainText(`/w/${world.id}?at=when`)
    // Putting more dates on offer offers it again, with the new count.
    await card.getByRole('button', { name: 'Close' }).click()
    await page.getByText('Put dates on offer').click()
    await page.getByLabel('One date and time').fill(`${day(5)}T19:00`)
    await page.getByRole('button', { name: '+ One date' }).click()
    await expect(card).toContainText('3 dates on offer')
    await card.getByRole('button', { name: 'Close' }).click()
  } finally {
    await putBack(page, 'campaigns', [[campaign.id, before]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('a link to a world this device hasn’t got asks a player to sign in', async ({ page }) => {
  await open(page, '/w/0b7f6c1e-1111-4222-8333-944455556666?at=when')
  await expect(page.getByText('If you play in it, sign in and it opens here.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  // Any other address that names no world says what it always said.
  await open(page, '/w/no-such-world')
  await expect(page.getByText('This world isn’t on this device. It may have been deleted')).toBeVisible()
})
