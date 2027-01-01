import { publicCopy, type WorldRows } from '../src/export/publicCopy'
import { bookedFor, datePlayersSee } from '../src/playDate'
import { lastPlanner, plannerMemory } from '../src/players/bookDate'
import { nextSession } from '../src/players/roomStage'
import type { Campaign, DateOption, Session, World } from '../src/db'
import type { Page } from '@playwright/test'
import { expect, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'

/**
 * The date players read (digest 1's question 6; src/playDate.ts, src/players/bookDate.ts): the play date set
 * on the Desk or in Session details is booked for the players too, day only, and goes when the session is
 * played or deleted; Book it in the planner has one Undo, and the next planner starts from the same people,
 * days and hour, which are kept with the GM's own settings, never on the campaign. Then the ways a player's
 * character comes in: “Can players see it?”, “+ Add characters” and Import a character sheet by New.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const day = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const session = (number: number, date: string, more: Partial<Session> = {}) => ({ id: `s${number}`, campaignId: 'c', number, title: `Session ${number}`, date, recap: '', recordings: [], ...more }) as unknown as Session
const dayOnly = (at: string): DateOption => ({ id: 'b', at })
const at7 = (d: string): DateOption => ({ id: 'p', at: `${d}T19:00`, utc: new Date(`${d}T19:00`).toISOString(), note: 'Online' })

test.describe('what players read as the next game', () => {
  test('is the soonest dated session not begun; the planner’s hour stays and moves with it', () => {
    const today = day(0)
    expect(bookedFor({}, [session(1, day(6)), session(2, day(3))], '')?.at).toBe(day(3))
    expect(bookedFor({}, [session(1, day(2), { startedAt: 1 }), session(2, day(3))], '')?.at).toBe(day(3))
    expect(bookedFor({}, [session(1, day(-4))], '')).toBeUndefined()
    // Booked in the planner for that very day: left as it is, hour and all.
    const booked = at7(day(3))
    expect(bookedFor({ booked }, [session(1, day(3))], day(3))).toBe(booked)
    // The day moves: the hour and the note go with it.
    expect(bookedFor({ booked }, [session(1, day(9))], day(3))).toMatchObject({ at: `${day(9)}T19:00`, note: 'Online' })
    // Taken away: players read none. Another session's date taken away: the booking stays.
    expect(bookedFor({ booked }, [session(1, '')], day(3))).toBeUndefined()
    expect(bookedFor({ booked }, [session(1, '')], day(5))).toBe(booked)

    expect(datePlayersSee(session(1, today), { booked: dayOnly(today), visibility: 'players' })).toBe('yes')
    expect(datePlayersSee(session(1, day(3)), { booked: dayOnly(day(3)), visibility: 'gm' })).toBe('hidden')
    expect(datePlayersSee(session(2, day(9)), { booked: dayOnly(day(3)), visibility: 'players' })).toBe('sooner')
    expect(datePlayersSee(session(1, day(3)), { visibility: 'players' })).toBe('no')
    expect(datePlayersSee(session(1, day(-3)), { visibility: 'players' })).toBeUndefined()
  })

  test('a day with no hour holds for that whole day, and not the next', () => {
    const c = (at: string) => [{ id: 'c', booked: dayOnly(at) } as unknown as Campaign]
    const late = new Date(`${day(0)}T23:30`).getTime()
    expect(nextSession(c(day(0)), [], late).kind).toBe('booked')
    expect(nextSession(c(day(-1)), [], late).kind).toBe('unset')
  })

  test('what the planner remembers is names, days and the hour, read defensively', () => {
    const memory = plannerMemory([
      { id: 'a', at: '2040-01-06T18:30', hand: [{ name: '', gm: true, answer: 'yes' }, { name: 'Jo', answer: 'no' }] },
      { id: 'b', at: '2040-01-07T18:30', hand: [{ name: 'Kim' }] },
    ])
    expect(memory).toEqual({ people: ['Jo', 'Kim'], days: [5, 6], time: '18:30' })
    expect(plannerMemory([])).toBeUndefined()
    const kept = (planners: unknown) => ({ gmScreen: { pages: [], rolls: [], planners } }) as unknown as World
    expect(lastPlanner(kept({ c: memory }), 'c')).toEqual(memory)
    expect(lastPlanner(kept({ c: { people: [3, 'Jo', ''], days: [9, 'x', 2], time: '<b>' } }), 'c')).toEqual({ people: ['Jo'], days: [2], time: '' })
    expect(lastPlanner(kept('odd'), 'c')).toBeUndefined()
  })
})

const campaignRow = async (page: Page, id: string) => (await getRecord(page, 'campaigns', id)) as Row & { booked?: DateOption; schedule?: DateOption[] }

test('the play date set on the Desk is the one players read, with Undo; Session details says so; it goes once the session is deleted', async ({ page, world }) => {
  const s1 = world.session(1)
  const w = `/w/${world.slug}`
  await open(page, w)
  const wasSession = await getRecord(page, 'sessions', s1.id)
  const cid = (wasSession as unknown as Session).campaignId
  const was = await patchRecord(page, 'campaigns', cid, { booked: undefined, schedule: [], visibility: 'players' })
  const toast = page.locator('.undo-toast')
  try {
    await open(page, w)
    await page.locator('.needs-you').getByRole('button', { name: 'Set the play date' }).click()
    await expect(page.locator('.set-date')).toContainText('Players see this date.')
    await page.getByLabel('Date of #1').fill(day(6))
    await expect(toast).toContainText('Players see this date.')
    // On the road players already have: booked on the campaign, the day alone, and nothing else new on it.
    let c = await campaignRow(page, cid)
    expect(c.booked).toEqual({ id: expect.any(String), at: day(6) })
    expect(Object.keys(c).filter((k) => !(k in (was as Row)) && !['booked', 'schedule', 'visibility'].includes(k))).toEqual([])
    await toast.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await campaignRow(page, cid)).booked).toBeUndefined()
    expect(((await getRecord(page, 'sessions', s1.id)) as unknown as Session).date).toBe('')

    await open(page, `${w}/s/${s1.id}?tab=prep`)
    const details = page.locator('#details')
    await details.getByLabel(/The date you play/).fill(day(8))
    await expect(details.locator('.date-seen')).toHaveText('Players see this date.')
    await expect.poll(async () => (await campaignRow(page, cid)).booked?.at).toBe(day(8))
    // A date from before the app told anyone: one press tells them.
    await patchRecord(page, 'campaigns', cid, { booked: undefined })
    await page.reload()
    await expect(details.locator('.date-seen')).toContainText('Players don’t see this date yet.')
    await details.getByRole('button', { name: 'Let players see it' }).click()
    await expect(details.locator('.date-seen')).toHaveText('Players see this date.')

    // Players: the day, with no made-up hour.
    await setView(page, world, 'player')
    await open(page, w)
    const answer = page.locator('.room-answers .answer-row').first()
    await expect(answer).toContainText('in 8 days')
    await expect(answer).not.toContainText(/\d:\d\d/)
    await setView(page, world, 'gm')

    // Deleted: players don't go on reading the day of a game that isn't there. Undo brings both back.
    await open(page, `${w}/s/${s1.id}?tab=prep`)
    await details.getByRole('button', { name: 'Delete session' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete session' }).click()
    await expect.poll(async () => (await campaignRow(page, cid)).booked).toBeUndefined()
    await toast.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await campaignRow(page, cid)).booked?.at).toBe(day(8))
    c = await campaignRow(page, cid)
  } finally {
    await setView(page, world, 'gm')
    await open(page, '/')
    await putBack(page, 'sessions', [[s1.id, wasSession]])
    await putBack(page, 'campaigns', [[cid, was]])
  }
})

test('Book it says what was booked, with one Undo; the next planner starts from the same people, days and hour, kept where players and strangers never get them', async ({ page, world }) => {
  const s1 = world.session(1)
  const w = `/w/${world.slug}`
  const PERSON = 'Zanzibar Seven'
  await open(page, w)
  const wasSession = await getRecord(page, 'sessions', s1.id)
  const wasWorld = await getRecord(page, 'worlds', world.id)
  const cid = (wasSession as unknown as Session).campaignId
  const schedule: DateOption[] = [
    { id: 'd1', at: `${day(3)}T18:30`, hand: [{ name: PERSON, answer: 'yes' }] },
    { id: 'd2', at: `${day(4)}T18:30` },
  ]
  const was = await patchRecord(page, 'campaigns', cid, { booked: undefined, schedule, visibility: 'players' })
  const toast = page.locator('.undo-toast')
  const planner = page.locator('.scheduler')
  const book = async () => {
    await open(page, `${w}/c/${cid}`)
    await planner.locator('table.planner tbody tr').first().getByRole('button', { name: /^Book/ }).click()
    const ask = page.getByRole('dialog')
    await expect(ask).toContainText('This puts the date on session #1')
    await ask.getByRole('button', { name: 'Book it', exact: true }).click()
    await expect(toast).toContainText(/Booked: .+, for #1\./)
  }
  try {
    await book()
    let c = await campaignRow(page, cid)
    expect(c.booked?.at).toBe(`${day(3)}T18:30`)
    expect(c.schedule).toEqual([])
    await toast.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await campaignRow(page, cid)).schedule).toEqual(schedule)
    c = await campaignRow(page, cid)
    expect(c.booked).toBeUndefined()
    expect(((await getRecord(page, 'sessions', s1.id)) as unknown as Session).date).toBe('')

    await book()
    await open(page, `${w}/c/${cid}`)
    const same = planner.locator('.same-people')
    await expect(same).toContainText(`With the same people as last time: ${PERSON}`)
    await expect(same.getByRole('checkbox')).toBeChecked()
    await expect(planner.locator('.offer-stretch input[type=time]')).toHaveValue('18:30')
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    for (const n of [3, 4]) await expect(planner.getByRole('group', { name: 'Days of the week to offer' }).getByRole('button', { name: names[new Date(`${day(n)}T12:00`).getDay()] })).toHaveAttribute('aria-pressed', 'true')

    // Kept with the GM's own settings; nothing of it on the campaign, nor in what strangers get.
    const now = (await getRecord(page, 'worlds', world.id)) as unknown as World
    expect(now.gmScreen?.planners?.[cid]).toMatchObject({ people: [PERSON], time: '18:30' })
    expect(JSON.stringify(await campaignRow(page, cid))).not.toContain(PERSON)
    const d = world.dump
    const rows = { world: now, campaigns: [await campaignRow(page, cid)], entities: d.entities, sessions: d.sessions, maps: d.maps, pins: d.pins, assets: [], stories: [] } as unknown as WorldRows
    expect(JSON.stringify(publicCopy(rows).rows)).not.toContain(PERSON)

    await planner.getByRole('button', { name: /^Offer these \d+ days$/ }).click()
    await expect(planner.locator('thead th', { hasText: PERSON.split(' ')[0] })).toBeVisible()
  } finally {
    await open(page, '/')
    await putBack(page, 'sessions', [[s1.id, wasSession]])
    await putBack(page, 'campaigns', [[cid, was]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('Book it is all or nothing: when a part of it can’t be written, the session has no date and the planner is as it was (N3)', async ({ page, world }) => {
  const s1 = world.session(1)
  // The database refuses a campaign with a day booked, once the session has its date.
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      if (this.name === 'campaigns' && (value as { booked?: unknown })?.booked) throw new DOMException('refused by the test', 'DataError')
      return key === undefined ? put.call(this, value) : put.call(this, value, key)
    }
  })
  await open(page, `/w/${world.slug}`)
  const wasSession = await getRecord(page, 'sessions', s1.id)
  const cid = (wasSession as unknown as Session).campaignId
  const schedule: DateOption[] = [{ id: 'd1', at: `${day(3)}T18:30` }]
  const was = await patchRecord(page, 'campaigns', cid, { booked: undefined, schedule })
  const dates = () => page.evaluate(() => new Promise<string[]>((done) => { const r = indexedDB.open('ttrpg-campaign-manager'); r.onsuccess = () => { const q = r.result.transaction('sessions').objectStore('sessions').getAll(); q.onsuccess = () => (r.result.close(), done(q.result.map((s: Session) => s.date))) } }))
  const before = await dates()
  try {
    const failed = page.waitForEvent('pageerror')
    await open(page, `/w/${world.slug}/c/${cid}`)
    await page.locator('.scheduler table.planner tbody tr').first().getByRole('button', { name: /^Book/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Book it', exact: true }).click()
    await failed
    expect(await dates()).toEqual(before)
    const c = await campaignRow(page, cid)
    expect(c.schedule).toEqual(schedule)
    expect(c.booked).toBeUndefined()
  } finally {
    await open(page, '/')
    await putBack(page, 'sessions', [[s1.id, wasSession]])
    await putBack(page, 'campaigns', [[cid, was]])
  }
})

test('Book it with no session waiting makes one, in the same go, and Undo takes it away again and fills the planner back in (N3)', async ({ page, world }) => {
  const cid = 'pd-campaign'
  const schedule: DateOption[] = [{ id: 'd1', at: `${day(3)}T18:30` }]
  await open(page, '/')
  const wasWorld = await getRecord(page, 'worlds', world.id)
  await putBack(page, 'campaigns', [[cid, { id: cid, worldId: world.id, name: 'The Empty Chair', description: '', system: '', status: 'planning', visibility: 'gm', createdAt: 1, schedule } as unknown as Row]])
  const sessions = () => page.evaluate((cid) => new Promise<Session[]>((done) => { const r = indexedDB.open('ttrpg-campaign-manager'); r.onsuccess = () => { const q = r.result.transaction('sessions').objectStore('sessions').getAll(); q.onsuccess = () => (r.result.close(), done(q.result.filter((s: Session) => s.campaignId === cid))) } }), cid)
  const toast = page.locator('.undo-toast')
  try {
    await open(page, `/w/${world.slug}/c/${cid}`)
    await page.locator('.scheduler table.planner tbody tr').first().getByRole('button', { name: /^Book/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Book it', exact: true }).click()
    await expect(toast).toContainText(/Booked: .+, for #1\./)
    expect((await sessions()).map((s) => s.date)).toEqual([day(3)])
    expect((await campaignRow(page, cid)).booked?.at).toBe(`${day(3)}T18:30`)
    await toast.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await sessions()).length).toBe(0)
    const c = await campaignRow(page, cid)
    expect(c.schedule).toEqual(schedule)
    expect(c.booked).toBeUndefined()
  } finally {
    await open(page, '/')
    await putBack(page, 'sessions', (await sessions()).map((s) => [s.id, null] as [string, null]))
    await putBack(page, 'campaigns', [[cid, null]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('characters come in: Import a character sheet by New player character asks “Can players see it?”, and + Add characters stays under the party (question 5)', async ({ page, world }) => {
  const w = `/w/${world.slug}`
  const made = async (name: string) =>
    page.evaluate(
      ([worldId, name]) =>
        new Promise<{ id: string; type: string; visibility: string; campaignId?: string }[]>((done) => {
          const r = indexedDB.open('ttrpg-campaign-manager')
          r.onsuccess = () => {
            const q = r.result.transaction('entities').objectStore('entities').getAll()
            q.onsuccess = () => (r.result.close(), done(q.result.filter((e: { worldId: string; name: string; heldBy?: string }) => e.worldId === worldId && e.name.startsWith(name))))
          }
        }),
      [world.id, name] as const,
    )
  const sheet = (name: string) => JSON.stringify({ name, type: 'character', system: { attributes: { hp: { value: 12, max: 20 } } }, items: [{ name: `${name}’s rope`, type: 'equipment', system: { quantity: 1 } }] })
  const bring = async (name: string, visible: boolean) => {
    await open(page, `${w}/type/pc`)
    await page.getByRole('button', { name: 'Import a character sheet' }).click()
    const box = page.getByRole('dialog', { name: 'Import a character sheet' })
    await box.locator('textarea').fill(sheet(name))
    await box.getByRole('button', { name: 'Read it' }).click()
    const ask = box.getByRole('checkbox', { name: 'Can players see it?' })
    await expect(ask).toBeChecked()
    if (!visible) await ask.click()
    await expect(box).toContainText(visible ? 'The player can find and claim it' : 'It starts GM only, with its gear, until you reveal it.')
    await box.getByRole('button', { name: 'Add the character' }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  }
  try {
    await bring('Testa Fen', true)
    expect((await made('Testa')).map((e) => [e.type, e.visibility]).sort()).toEqual([['item', 'players'], ['pc', 'players']])
    await bring('Quieta Fen', false)
    expect((await made('Quieta')).map((e) => [e.type, e.visibility]).sort()).toEqual([['item', 'gm'], ['pc', 'gm']])
    // Bringing it in again never changes who can see it.
    await open(page, `${w}/type/pc`)
    await page.getByRole('button', { name: 'Import a character sheet' }).click()
    const box = page.getByRole('dialog', { name: 'Import a character sheet' })
    await box.locator('textarea').fill(sheet('Quieta Fen'))
    await box.getByRole('button', { name: 'Read it' }).click()
    await expect(box.getByRole('checkbox', { name: 'Can players see it?' })).toHaveCount(0)
    await box.getByRole('button', { name: 'Update the character' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Quieta Fen' })).toBeVisible()
    expect((await made('Quieta')).map((e) => e.visibility)).toEqual(['gm', 'gm'])

    // The party has characters already, and more can still be added in one go.
    const cid = world.dump.campaigns[0].id
    await open(page, `${w}/c/${cid}`)
    await page.getByRole('button', { name: '+ Add characters' }).click()
    await page.locator('.add-party textarea').fill('Testb Orrin\nTestc Orrin')
    await page.getByRole('button', { name: 'Add player characters (2)' }).click()
    await expect(page.locator('.party-glance')).toContainText('Testc Orrin')
    await expect(page.locator('.add-party')).toHaveCount(0)
    expect((await made('Testb')).map((e) => [e.visibility, e.campaignId])).toEqual([['players', cid]])
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('.party-glance')).not.toContainText('Testc Orrin')
  } finally {
    await open(page, '/')
    const ids = [...(await made('Test')), ...(await made('Quieta'))].filter((e) => !world.dump.entities.some((x) => x.id === e.id)).map((e) => e.id)
    await putBack(page, 'entities', ids.map((id) => [id, null] as [string, null]))
  }
})
