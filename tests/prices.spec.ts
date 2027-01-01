import { readFileSync } from 'node:fs'
import { expect, open, setView, test } from './fixtures'
import { getRecord, patchRecord, putBack } from './lib/records'
import { moneyWords, readPriceBefore, readPrices, readsAsBefore } from '../src/purse'
import { TOKEN_SIZES } from '../src/tokenSizes'
import { pagesPlayersRead } from '../src/sessions'
import type { Session } from '../src/db'

/**
 * What the app and the server must work out the same way, on the app's side
 * (the server's side is in supabase/tests): how a shop's price is read, which sizes a token has, and
 * which pages of a session players read.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const here = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const { prices } = JSON.parse(here('../supabase/tests/prices.json')) as { prices: [string, [number, string][] | null][] }

test('prices: the app reads every price on the list it shares with the server as the list says', () => {
  expect(prices.length).toBeGreaterThan(70)
  for (const [text, want] of prices) expect(readPrices(text)?.map((p) => [p.amount, p.coin]) ?? null, text).toEqual(want)
})

test('prices: a server that reads the old way is asked only when both ways agree', () => {
  for (const [text] of prices) {
    const now = readPrices(text)
    const was = readPriceBefore(text)
    // Whatever the old way would have taken is exactly what the player was shown.
    if (readsAsBefore(text)) expect(moneyWords(now!), text).toBe(moneyWords([was!]))
  }
  for (const text of ['25 gp', '1,200 gold', '2.5 gp', '2 gp each', '3 crowns']) expect(readsAsBefore(text), text).toBe(true)
  for (const text of ['2,5 gp', '1 200 gold', '1 gp 5 sp', '5 gp or 60 sp', 'free', '']) expect(readsAsBefore(text), text).toBe(false)
})

test('tokens: the server knows every size the app has', () => {
  const sql = here('../supabase/migrations/20261230110001_token_facts.sql')
  const listed = sql.match(/token->>'size' in \(([^)]*)\)/)?.[1] ?? ''
  for (const size of Object.keys(TOKEN_SIZES)) expect(listed, `player_token in the migration lacks “${size}”`).toContain(`'${size}'`)
})

test('a session: players read the pages that came up, never the rest of the plan', () => {
  const s = (more: Partial<Session>) => ({ id: 's', worldId: 'w', campaignId: 'c', number: 1, title: '', date: '', notes: '', recap: '', visibility: 'players', entityIds: ['planned', 'scene', 'added'], recordings: [], createdAt: Date.parse('2026-12-20'), ...more }) as Session
  const started = { startedAt: 5, playStart: { entityIds: ['planned', 'scene'] }, lectern: { sceneId: 'scene' } } as unknown as Partial<Session>
  expect(pagesPlayersRead(s(started))).toEqual(['scene', 'added'])
  // Nobody pressed Start playing: nothing until it was played, then all of them.
  expect(pagesPlayersRead(s({}))).toEqual([])
  expect(pagesPlayersRead(s({ playedAt: 9 }))).toHaveLength(3)
  expect(pagesPlayersRead(s({ recap: 'They won.' }))).toHaveLength(3)
  // One from before there was a mark for played counts by its day.
  expect(pagesPlayersRead(s({ createdAt: 1, date: '2020-01-01' }), '2026-12-30')).toHaveLength(3)
  expect(pagesPlayersRead(s({ createdAt: 1, date: '2999-01-01' }), '2026-12-30')).toEqual([])
})

test('a session read as a player, on screen and printed, lists who and where came up in play', async ({ page, world }) => {
  const s = world.dump.sessions[0]
  const [planned, scene, added] = world.playerPages.filter((e) => ['npc', 'location'].includes(e.type))
  await open(page, `/w/${world.slug}`)
  const before = (await getRecord(page, 'sessions', s.id))!
  const list = page.locator('.came-up')
  try {
    await patchRecord(page, 'sessions', s.id, {
      visibility: 'players', recap: 'They came home.', entityIds: [planned.id, scene.id, added.id],
      startedAt: 5, playStart: { entityIds: [planned.id, scene.id] }, lectern: { ...((before.lectern as object) ?? {}), sceneId: scene.id, presentIds: [], combat: { combatants: [], round: 1, turn: 0 } },
    })
    await setView(page, world, 'player')
    await open(page, `/w/${world.slug}/s/${s.id}`)
    await expect(list.getByRole('heading', { name: 'Who and where' })).toBeVisible()
    await expect(list.getByRole('link')).toHaveText([scene.name, added.name].map((n) => new RegExp(n)))
    await expect(page.locator('main')).not.toContainText(planned.name)
    await setView(page, world, 'gm')
    await open(page, `/w/${world.slug}/print/s/${s.id}?copy=players`)
    await expect(page.getByRole('heading', { name: 'Who and where' })).toBeVisible()
    await expect(page.locator('article')).toContainText(added.name)
    await expect(page.locator('article')).not.toContainText(planned.name)
    // The GM's own copy keeps the whole plan.
    await open(page, `/w/${world.slug}/print/s/${s.id}`)
    await expect(page.locator('article')).toContainText(planned.name)
  } finally {
    await setView(page, world, 'gm')
    await putBack(page, 'sessions', [[s.id, before]])
  }
})
