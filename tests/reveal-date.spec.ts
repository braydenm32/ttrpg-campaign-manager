import { expect, go, open, test, type Page } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'

/**
 * “Reveal on a date…” in the page editor (the pre-publish audit's PAGES-1 and PAGES-2), on a laptop:
 *  - a day in the world picked there is part of the draft: nothing is written until Save, and Cancel
 *    leaves the page with no reveal date (it used to be written the moment it was picked);
 *  - setting a reveal date, a day in the world or a real date and time, opens the same review every
 *    other reveal passes, with the warning that names the GM-only pages players would read of; Cancel
 *    there goes back to the editor with nothing saved, and “Save, with no reveal date” saves the rest;
 *  - a date already set and only kept is not asked about again, unless the edit names a GM-only page
 *    the text didn't name before;
 *  - on the day, a page the date reveals that names GM-only pages is told in a note that stays.
 * Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type W = Row & { calendar: { today: { year: number; month: number; day: number }; months: { name: string }[] }; gmScreen?: { revealOn?: Record<string, { year: number; month: number; day: number }> } }

function pages(world: World) {
  const gm = world.dump.entities.filter((e) => e.visibility === 'gm' && !e.template && e.type === 'npc')
  if (gm.length < 3) throw new Error('The example world needs three GM-only people for this test')
  const [secret, other, third] = gm
  return { secret, other, third }
}

const stored = async (page: Page, world: World, id: string) => ((await getRecord(page, 'worlds', world.id)) as W).gmScreen?.revealOn?.[id]

/** Opens “Reveal on a date…” in the editor and picks a day in the world, next year. */
async function pickDay(page: Page, today: W['calendar']['today']) {
  const field = page.locator('.reveal-on')
  if (await field.getByRole('button', { name: /Reveal on a date/ }).count()) await field.getByRole('button', { name: /Reveal on a date/ }).click()
  // (opened by its address, the editor offers the real date first)
  const world = field.getByRole('button', { name: 'Use a date in the world instead' })
  if (await world.count()) await world.click()
  await expect(field).toContainText('Reveal to players when the world reaches')
  await field.getByLabel('Day').selectOption('3')
  await field.getByLabel('Month').selectOption('1')
  await field.getByLabel('Year').fill(String(today.year + 1))
  await expect(field).toContainText('days of the world’s time')
  return { year: today.year + 1, month: 1, day: 3 }
}

const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).first().click()

test('a day picked under “Reveal on a date…” is only a draft: Cancel leaves no reveal date, and nothing is written before Save (PAGES-1)', async ({ page, world }) => {
  const { secret } = pages(world)
  const w = `/w/${world.slug}`
  await open(page, w)
  const wasWorld = (await getRecord(page, 'worlds', world.id)) as W
  const wasPage = (await getRecord(page, 'entities', secret.id))!
  try {
    await open(page, `${w}/p/${world.pageSlug(secret.name)}?edit=1`)
    await pickDay(page, wasWorld.calendar.today)
    // Picked, not written.
    await page.waitForTimeout(800)
    expect(await stored(page, world, secret.id)).toBeUndefined()
    // Cancel asks (a date picked is a change), and throwing it away leaves the page as it was.
    await page.getByRole('button', { name: 'Cancel' }).first().click()
    const ask = page.getByRole('dialog', { name: 'Throw away your changes?' })
    await ask.getByRole('button', { name: 'Throw away my changes' }).click()
    await expect(page.getByLabel(/^Name of this/)).toHaveCount(0)
    await page.waitForTimeout(800)
    expect(await stored(page, world, secret.id)).toBeUndefined()
    await expect(page.locator('.reveal-on-chip')).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: secret.name })).toBeVisible()
    await expect(page.locator('.reveal-on-chip')).toHaveCount(0)

    // Left by a link instead, with only the date picked: it isn't set, and a note says so.
    await open(page, `${w}/p/${world.pageSlug(secret.name)}?edit=1`)
    await pickDay(page, wasWorld.calendar.today)
    await go(page, w)
    await expect(page.locator('.undo-toast')).toContainText('Its reveal date wasn’t set')
    expect(await stored(page, world, secret.id)).toBeUndefined()
  } finally {
    await putBack(page, 'entities', [[secret.id, wasPage]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('setting a reveal date opens the reveal review with its warning; a date only kept isn’t asked about again, unless the edit names a new GM-only page; the day itself warns too (PAGES-2)', async ({ page, world }) => {
  test.setTimeout(180_000)
  const { secret, other, third } = pages(world)
  const w = `/w/${world.slug}`
  const edit = `${w}/p/${world.pageSlug(secret.name)}?edit=1`
  await open(page, w)
  const wasWorld = (await getRecord(page, 'worlds', world.id)) as W
  const wasPage = (await getRecord(page, 'entities', secret.id))!
  const today = wasWorld.calendar.today
  const review = page.getByRole('dialog', { name: /^Reveal “.*” to players on / })
  const closed = () => expect(page.getByLabel(/^Name of this/)).toHaveCount(0)
  try {
    // The page names another GM-only page where players would read it.
    await patchRecord(page, 'entities', secret.id, { body: `Test line: [[${other.name}]] knows the way in.`, revealAt: undefined })
    await patchRecord(page, 'worlds', world.id, { gmScreen: { pages: [], rolls: [], ...wasWorld.gmScreen, revealOn: {} } })

    // A day in the world: Save opens the review, with the warning a reveal by hand gives (it may name more:
    // which page this is differs by run, and a detail can name another hidden page, like The Ninth Stone).
    await open(page, edit)
    const day = await pickDay(page, today)
    await save(page)
    await expect(review).toBeVisible()
    await expect(review).toContainText('Players will see')
    await expect(review).toContainText(new RegExp(`These GM-only pages are named in it, so players will read their names: .*${other.name}`))
    await expect(review).toContainText('when you move the world’s date onto or past that day')
    // Cancel: back in the editor, nothing saved.
    await review.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByLabel(/^Name of this/)).toBeVisible()
    expect(await stored(page, world, secret.id)).toBeUndefined()
    // “Save, with no reveal date”: the page is saved, the date isn't.
    await save(page)
    await review.getByRole('button', { name: 'Save, with no reveal date' }).click()
    await closed()
    await page.waitForTimeout(500)
    expect(await stored(page, world, secret.id)).toBeUndefined()
    await expect(page.locator('.reveal-on-chip')).toHaveCount(0)

    // Said yes to: the day is kept, and the page says when.
    await open(page, edit)
    await pickDay(page, today)
    await save(page)
    await review.getByRole('button', { name: 'Save and set the date' }).click()
    await closed()
    await expect.poll(() => stored(page, world, secret.id)).toEqual(day)
    await expect(page.locator('.reveal-on-chip')).toContainText('Appears for players on')
    expect(((await getRecord(page, 'entities', secret.id)) as Row).visibility).toBe('gm')

    // Saved again with the date only kept: no question.
    await open(page, edit)
    // (the editor opens with the day it has in view, not folded away)
    await expect(page.locator('.reveal-on')).toContainText('Reveal to players when the world reaches')
    await expect(page.locator('.reveal-on').getByLabel('Day')).toHaveValue('3')
    await page.getByPlaceholder('One line shown in lists and on map pins').fill('Kept its date.')
    await save(page)
    await closed()
    await expect(review).toHaveCount(0)
    await expect.poll(async () => ((await getRecord(page, 'entities', secret.id)) as Row).summary).toBe('Kept its date.')
    expect(await stored(page, world, secret.id)).toEqual(day)

    // The edit names a GM-only page the text didn't name before: asked again, and the date can come off.
    await open(page, edit)
    await page.getByPlaceholder('One line shown in lists and on map pins').fill(`Ask [[${third.name}]].`)
    await save(page)
    await expect(review).toBeVisible()
    await expect(review).toContainText('This page already reveals itself then')
    await expect(review).toContainText(third.name)
    await review.getByRole('button', { name: 'Save, and take the date off' }).click()
    await closed()
    await expect.poll(() => stored(page, world, secret.id)).toBeUndefined()

    // A real date and time passes the same review.
    await patchRecord(page, 'entities', secret.id, { summary: '' })
    await open(page, edit)
    const field = page.locator('.reveal-on')
    await field.getByRole('button', { name: /Reveal on a date/ }).click()
    const real = field.getByRole('button', { name: 'Use a real date and time instead' })
    if (await real.count()) await real.click()
    await field.locator('input[type=datetime-local]').fill('2031-05-04T19:00')
    await save(page)
    await expect(review).toBeVisible()
    await expect(review).toContainText(new RegExp(`These GM-only pages are named in it, so players will read their names: .*${other.name}`))
    await expect(review).toContainText('even if your app is closed')
    await review.getByRole('button', { name: 'Cancel' }).click()
    expect(((await getRecord(page, 'entities', secret.id)) as Row).revealAt).toBeUndefined()
    await save(page)
    await review.getByRole('button', { name: 'Save and set the date' }).click()
    await closed()
    await expect.poll(async () => ((await getRecord(page, 'entities', secret.id)) as Row).revealAt).toBe(new Date('2031-05-04T19:00').getTime())
    // (kept, it isn't asked about again)
    await open(page, edit)
    await page.getByPlaceholder('One line shown in lists and on map pins').fill('Kept its real date.')
    await save(page)
    await closed()
    await expect(review).toHaveCount(0)

    // On the day: the note says what players can now see, and a second note, which stays, names the GM-only page in it.
    const t = today.year * 360 + today.month * 30 + (today.day - 1) + 1
    const tomorrow = { year: Math.floor(t / 360), month: Math.floor((t % 360) / 30), day: (t % 30) + 1 }
    await patchRecord(page, 'entities', secret.id, { revealAt: undefined })
    await patchRecord(page, 'worlds', world.id, { gmScreen: { pages: [], rolls: [], ...wasWorld.gmScreen, revealOn: { [secret.id]: tomorrow } } })
    await open(page, `${w}/date`)
    await page.locator('.date-today').getByRole('button', { name: '+1 day' }).click()
    await expect(page.locator('.undo-toast')).toContainText(`Players can now see: ${secret.name}.`)
    await expect(page.locator('.save-warning')).toContainText(`“${secret.name}” names ${other.name}`)
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'entities', secret.id)) as Row).visibility).toBe('gm')
    await page.locator('.save-warning').getByRole('button', { name: 'Close' }).click()
  } finally {
    await putBack(page, 'entities', [[secret.id, wasPage]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('a page that is revealed has no reveal date left to wait for, whichever door revealed it, so hiding it again starts clean (the review’s fix 4)', async ({ page, world }) => {
  test.setTimeout(180_000)
  const { secret } = pages(world)
  const w = `/w/${world.slug}`
  const at = `${w}/p/${world.pageSlug(secret.name)}`
  await open(page, w)
  const wasWorld = (await getRecord(page, 'worlds', world.id)) as W
  const wasPage = (await getRecord(page, 'entities', secret.id))!
  const day = { year: wasWorld.calendar.today.year + 1, month: 1, day: 3 }
  const later = new Date('2031-05-04T19:00').getTime()
  /** GM only again, waiting for a day in the world (and, if asked, a real date too). */
  const waiting = async (revealAt?: number) => {
    await patchRecord(page, 'entities', secret.id, { visibility: 'gm', revealAt, revealedTo: undefined })
    await patchRecord(page, 'worlds', world.id, { gmScreen: { pages: [], rolls: [], ...wasWorld.gmScreen, revealOn: { [secret.id]: day } } })
  }
  const visibility = async () => ((await getRecord(page, 'entities', secret.id)) as Row).visibility
  const realDate = async () => ((await getRecord(page, 'entities', secret.id)) as Row).revealAt
  const who = page.getByRole('group', { name: 'Who can read this page' })
  const reveal = page.getByRole('dialog', { name: /^Reveal “.*” to players\?$/ })
  const note = page.locator('.undo-toast')
  try {
    // The editor: the GM takes the day off, switches the page to players and saves. The stored day goes too.
    await waiting()
    await open(page, `${at}?edit=1`)
    await expect(page.locator('.reveal-on')).toContainText('Reveal to players when the world reaches')
    await page.locator('.reveal-on').getByRole('button', { name: 'No reveal date' }).click()
    await who.getByRole('button', { name: /Players (can see this|see it)/ }).click()
    await save(page)
    await reveal.getByRole('button', { name: 'Save and reveal to players' }).click()
    await expect.poll(visibility).toBe('players')
    await expect.poll(() => stored(page, world, secret.id)).toBeUndefined()
    // Undo hides it again, and the day the GM took off stays off: nothing waits to reveal it unasked.
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(visibility).toBe('gm')
    await page.waitForTimeout(500)
    expect(await stored(page, world, secret.id)).toBeUndefined()

    // The editor again, the day left alone: revealed, the day has done its job; Undo puts page and day back.
    await waiting()
    await open(page, `${at}?edit=1`)
    await who.getByRole('button', { name: /Players (can see this|see it)/ }).click()
    await save(page)
    await reveal.getByRole('button', { name: 'Save and reveal to players' }).click()
    await expect.poll(visibility).toBe('players')
    await expect.poll(() => stored(page, world, secret.id)).toBeUndefined()
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(visibility).toBe('gm')
    await expect.poll(() => stored(page, world, secret.id)).toEqual(day)

    // The page's own Reveal: both kinds of date go, and hiding the page again leaves it with none.
    await waiting(later)
    await open(page, at)
    await page.locator('.vis-control').first().click()
    await reveal.getByRole('button', { name: 'Reveal to players' }).click()
    await expect.poll(visibility).toBe('players')
    await expect.poll(() => stored(page, world, secret.id)).toBeUndefined()
    expect(await realDate()).toBeUndefined()
    // (its Undo puts back what it took)
    await note.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(visibility).toBe('gm')
    await expect.poll(() => stored(page, world, secret.id)).toEqual(day)
    expect(await realDate()).toBe(later)
    // Revealed for good, then hidden by hand: clean.
    await page.locator('.vis-control').first().click()
    await reveal.getByRole('button', { name: 'Reveal to players' }).click()
    await expect.poll(visibility).toBe('players')
    await page.locator('.vis-control').first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Make it GM only' }).click()
    await expect.poll(visibility).toBe('gm')
    expect(await stored(page, world, secret.id)).toBeUndefined()
    expect(await realDate()).toBeUndefined()
    await expect(page.locator('.reveal-on-chip')).toHaveCount(0)

    // Any other door (here: the record changed underneath, as a handout shown or another device would): the
    // app tidies it when the world opens.
    await patchRecord(page, 'entities', secret.id, { visibility: 'players', revealAt: later })
    await patchRecord(page, 'worlds', world.id, { gmScreen: { pages: [], rolls: [], ...wasWorld.gmScreen, revealOn: { [secret.id]: day } } })
    await open(page, w)
    await expect.poll(() => stored(page, world, secret.id)).toBeUndefined()
    await expect.poll(realDate).toBeUndefined()
    expect(await visibility()).toBe('players')
  } finally {
    await putBack(page, 'entities', [[secret.id, wasPage]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('a page waiting for a day can still be saved after the world’s own date is taken off, and the review says nothing will happen (the review’s fix 5); leaving after swapping a day for a real date says both', async ({ page, world, pageErrors }) => {
  test.setTimeout(120_000)
  const { secret, third } = pages(world)
  const w = `/w/${world.slug}`
  const edit = `${w}/p/${world.pageSlug(secret.name)}?edit=1`
  await open(page, w)
  const wasWorld = (await getRecord(page, 'worlds', world.id)) as W
  const wasPage = (await getRecord(page, 'entities', secret.id))!
  const day = { year: wasWorld.calendar.today.year + 1, month: 1, day: 3 }
  const review = page.getByRole('dialog', { name: /^Reveal “.*” to players on / })
  try {
    // A stored day, the world's date since cleared, and a GM-only page newly named in the text.
    await patchRecord(page, 'entities', secret.id, { summary: '', body: 'Nothing secret here.', revealAt: undefined, visibility: 'gm' })
    const { today: _gone, ...calendar } = wasWorld.calendar
    await patchRecord(page, 'worlds', world.id, { calendar, gmScreen: { pages: [], rolls: [], ...wasWorld.gmScreen, revealOn: { [secret.id]: day } } })
    await open(page, edit)
    await page.getByPlaceholder('One line shown in lists and on map pins').fill(`Ask [[${third.name}]].`)
    await save(page)
    await expect(review).toBeVisible()
    await expect(review).toContainText('The world has no date of its own now')
    await expect(review).toContainText(third.name)
    await review.getByRole('button', { name: 'Save and keep the date' }).click()
    await expect(page.getByLabel(/^Name of this/)).toHaveCount(0)
    await expect.poll(async () => ((await getRecord(page, 'entities', secret.id)) as Row).summary).toBe(`Ask [[${third.name}]].`)
    expect(await stored(page, world, secret.id)).toEqual(day)
    expect(pageErrors).toEqual([])

    // From a day in the world to a real date, then away by a link: the old day is taken off and the new
    // date isn't set, and the note says both.
    await patchRecord(page, 'worlds', world.id, { calendar: wasWorld.calendar })
    await patchRecord(page, 'entities', secret.id, { summary: '' })
    await open(page, edit)
    const field = page.locator('.reveal-on')
    await expect(field).toContainText('Reveal to players when the world reaches')
    await field.getByRole('button', { name: 'Use a real date and time instead' }).click()
    // (the box stays open on the other kind of date: it used to fold shut here)
    await field.locator('input[type=datetime-local]').fill('2031-05-04T19:00')
    await go(page, w)
    await expect(page.locator('.undo-toast')).toContainText('The day in the world it was to be revealed on was taken off, and the new date wasn’t set')
    await expect.poll(() => stored(page, world, secret.id)).toBeUndefined()
    expect(((await getRecord(page, 'entities', secret.id)) as Row).revealAt).toBeUndefined()
    // (Undo puts the day back)
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => stored(page, world, secret.id)).toEqual(day)
  } finally {
    await putBack(page, 'entities', [[secret.id, wasPage]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})
