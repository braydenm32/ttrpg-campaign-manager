import { expect, mapTool, open, test, type Page } from './fixtures'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'
import { namedForPage } from '../src/mapTokens'

/**
 * The turn order players get never tells them of a creature they can't see, and never calls anyone by
 * a name the map hides (the pre-publish audit's MAPSPLAY-1 and MAPSPLAY-2), on a laptop:
 *  - a foe or ally whose token on a map is hidden, under the fog, or on a map that is GM only is not in
 *    the turn order at all (not its name, not its place, not a number that counts it), on the table
 *    screen and in what is sent to phones; in its turn nobody's turn is named and nobody is "next";
 *  - it joins the order by itself when players can see its token;
 *  - a combatant with no token on any map is in the order as always, and so is a player character;
 *  - a combatant whose token has a "Players see" name goes by that name, never the Lectern's own;
 *  - the Lectern marks the rows players aren't shown, "Players don’t see".
 *  - a token in disguise is sent with no page id, so players' screens draw no portrait that gives it away.
 * The live rooms are pretend (lib/realtime.ts): nothing leaves the machine. Each test puts back what it changed.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

const MAP = 'The Ashenreach'
const CAPTAIN = 'The Cold Captain'
const DISGUISE = 'A stranger in a grey coat'

type SessionRow = Row & { number: number; playedAt?: number; lectern?: object }

/** A fight with someone of every kind, and the tokens that stand for two of them on a map players can see. */
function setUp(world: World) {
  const real = (e: { template?: boolean }) => e.template !== true
  const tokened = new Set((world.dump.pins as unknown as { token?: object; entityId?: string }[]).flatMap((p) => (p.token && p.entityId ? [p.entityId] : [])))
  const sessions = world.dump.sessions as unknown as SessionRow[]
  const session = [...sessions].sort((a, b) => b.number - a.number).find((s) => !s.playedAt) ?? sessions[0]
  const pc = world.dump.entities.find((e) => e.type === 'pc' && e.visibility === 'players' && real(e))!
  // Someone players know, standing on the map in disguise.
  const known = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'players' && real(e) && !tokened.has(e.id))!
  const secret = world.dump.entities.find((e) => e.type === 'npc' && e.visibility === 'gm' && real(e) && !tokened.has(e.id))!
  const map = world.map(MAP) as unknown as Row & { width: number; height: number }
  const fight = {
    round: 2,
    activeId: 'tos-captain',
    combatants: [
      { id: 'tos-pc', name: pc.name, init: 18, side: 'pc', conditions: [], entityId: pc.id },
      // A foe typed in by name, its token hidden: players have no way of knowing it is there.
      { id: 'tos-captain', name: CAPTAIN, init: 15, side: 'foe', conditions: [] },
      // A page players can see, its token called something else for them.
      { id: 'tos-known', name: known.name, init: 12, side: 'foe', conditions: [], entityId: known.id },
      // No token on any map: in the order as always, by the name typed, or "Enemy N" for a page players can't see.
      { id: 'tos-thug', name: 'Cutthroat', init: 9, side: 'foe', conditions: [] },
      { id: 'tos-secret', name: secret.name, init: 6, side: 'foe', conditions: [], entityId: secret.id },
    ],
  }
  const pin = (id: string, label: string, at: [number, number], visibility: 'gm' | 'players', fighter: string, more: object = {}) => ({
    id,
    worldId: world.id,
    mapId: map.id,
    label,
    kind: 'point',
    position: at,
    color: '#e57373',
    visibility,
    note: '',
    token: { side: 'foe', fighter },
    ...more,
  })
  const pins = [
    pin('tos-t-captain', CAPTAIN, [map.height / 2, map.width / 2], 'gm', 'tos-captain'),
    pin('tos-t-known', DISGUISE, [map.height / 2 + 60, map.width / 2 + 60], 'players', 'tos-known', { entityId: known.id }),
  ]
  return { session, pc, known, secret, map, fight, pins }
}

const named = (name: string) => new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

/** Puts the fight in the session and the tokens on the map (a map players can see, with no fog), and gives back how to undo it. */
async function begin(page: Page, world: World, s: ReturnType<typeof setUp>) {
  const wasSession = (await getRecord(page, 'sessions', s.session.id))!
  const wasMap = (await getRecord(page, 'maps', s.map.id))!
  const lectern = { sceneText: '', presentIds: [], rolls: [], timers: [], ...(wasSession.lectern as object | undefined) }
  await patchRecord(page, 'sessions', s.session.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...lectern, combat: s.fight } })
  await patchRecord(page, 'maps', s.map.id, { visibility: 'players', fog: undefined })
  await putBack(page, 'pins', s.pins.map((p) => [p.id, p as unknown as Row]))
  return async () => {
    await putBack(page, 'pins', s.pins.map((p) => [p.id, null]))
    await putBack(page, 'maps', [[s.map.id, wasMap]])
    await putBack(page, 'sessions', [[s.session.id, wasSession]])
  }
}

test('a token goes by its page’s name (or that name and a number), or it is in disguise', () => {
  expect(namedForPage('Dannic Rook', 'Dannic Rook')).toBe(true)
  expect(namedForPage(' dannic rook ', 'Dannic Rook')).toBe(true)
  expect(namedForPage('Goblin 2', 'Goblin')).toBe(true)
  expect(namedForPage('A stranger in a grey coat', 'Dannic Rook')).toBe(false)
  expect(namedForPage('Goblin chief', 'Goblin')).toBe(false)
  expect(namedForPage('Enemy 1', 'Dannic Rook')).toBe(false)
  expect(namedForPage('Anything', undefined)).toBe(false)
  expect(namedForPage('', '')).toBe(false)
})

test('the table screen’s turn order leaves out a foe whose token players can’t see, names nobody in its turn, and calls a disguised token by its “Players see” name', async ({ page, world }) => {
  test.setTimeout(120_000)
  const s = setUp(world)
  await open(page, '/')
  const tidy = await begin(page, world, s)
  try {
    await open(page, `/screen/${world.slug}`)
    const panel = page.locator('.screen-table')
    await expect(panel.getByRole('heading', { name: /Turn order/ })).toContainText('Round 2')
    const order = panel.locator('.turn-order li')
    // The hidden foe is not there, and nothing counts it: the page players can't see is "Enemy 3" (the third foe they know of).
    await expect(order).toHaveText([named(s.pc.name), named(DISGUISE), /Cutthroat/, /Enemy 3/])
    // It is the hidden foe's turn: nobody's turn is named, and nobody is "next".
    await expect(panel.locator('.turn-order li.active')).toHaveCount(0)
    await expect(panel.locator('.turn-order')).not.toContainText('now')
    await expect(panel.locator('.turn-order')).not.toContainText('next')
    const html = async () => page.locator('.players-screen').innerHTML()
    // Neither the hidden foe, nor who the stranger is, nor either combatant's id, is on the page at all.
    for (const hiddenThing of [CAPTAIN, 'Captain', s.known.name, s.secret.name, 'tos-captain']) expect(await html()).not.toContain(hiddenThing)

    // Shown but under the fog: still not theirs to know.
    await patchRecord(page, 'pins', 'tos-t-captain', { visibility: 'players' })
    const [y, x] = s.pins[1].position
    await patchRecord(page, 'maps', s.map.id, { fog: { on: true, shapes: [{ id: 'f1', mode: 'reveal', points: [[y - 20, x - 20], [y - 20, x + 20], [y + 20, x + 20], [y + 20, x - 20]] }] } })
    await page.reload()
    await expect(order).toHaveText([named(s.pc.name), named(DISGUISE), /Cutthroat/, /Enemy 3/])
    expect(await html()).not.toContain('Captain')

    // Out from under the fog: it joins the order where it stands, and its turn is named.
    await patchRecord(page, 'maps', s.map.id, { fog: undefined })
    await page.reload()
    await expect(order).toHaveText([named(s.pc.name), named(CAPTAIN), named(DISGUISE), /Cutthroat/, /Enemy 4/])
    await expect(order.nth(1)).toHaveClass(/active/)
    await expect(order.nth(1)).toContainText('now')
    await expect(order.nth(2)).toContainText('next')
    expect(await html()).not.toContain(s.known.name)

    // A map players can't see at all: nobody standing on it as a token is theirs to know (the safest reading).
    await patchRecord(page, 'maps', s.map.id, { visibility: 'gm' })
    await page.reload()
    await expect(order).toHaveText([named(s.pc.name), /Cutthroat/, /Enemy 2/])
    for (const hiddenThing of ['Captain', DISGUISE, s.known.name]) expect(await html()).not.toContain(hiddenThing)

    // Only ones players can't see left standing with the party gone: no fight is told of at all.
    await patchRecord(page, 'sessions', s.session.id, { lectern: { ...((await getRecord(page, 'sessions', s.session.id))!.lectern as object), combat: { ...s.fight, combatants: s.fight.combatants.filter((c) => c.id === 'tos-captain' || c.id === 'tos-known') } } })
    await page.reload()
    await expect(page.locator('.players-screen')).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(panel.locator('.turn-order li')).toHaveCount(0)
  } finally {
    await tidy()
  }
})

test('what phones are sent: no word of a hidden foe until its token is shown, the token’s own name for a disguise, and the Lectern marks who players don’t see', async ({ page, world }) => {
  test.setTimeout(150_000)
  const s = setUp(world)
  const gm = await fakeRealtime(page)
  await open(page, '/')
  const wasWorld = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  const tidy = await begin(page, world, s)
  type Sent = { combat?: { round: number; turnId?: string; order: { id: string; name: string; tokens?: string[] }[] } }
  const lastTable = () => gm.sent.filter((x) => x.event === 'table' && x.topic === `realtime:table:${world.id}`).at(-1)?.payload as Sent | undefined
  try {
    await page.evaluate(({ w, id }) => sessionStorage.setItem(`codex.liveSession.${w}`, id), { w: world.id, id: s.session.id })
    await open(page, `/w/${world.slug}/s/${s.session.id}/lectern`)

    // Sent to every phone: the order without the hidden foe, no turn named in its turn, the stranger by the token's name.
    await expect.poll(() => lastTable()?.combat?.order.map((t) => [t.name, t.tokens ?? null])).toEqual([
      [s.pc.name, null],
      [DISGUISE, ['tos-t-known']],
      ['Cutthroat', null],
      ['Enemy 3', null],
    ])
    expect(lastTable()!.combat!.turnId).toBeUndefined()
    expect(lastTable()!.combat!.round).toBe(2)
    // Nothing sent since the fight began says a word of it, in any room.
    const everything = () => JSON.stringify(gm.sent)
    for (const hiddenThing of [CAPTAIN, 'Captain', 'tos-captain', 'tos-t-captain', s.known.name, s.secret.name]) expect(everything()).not.toContain(hiddenThing)

    // The GM's own list still has everyone, by their real names, and marks the one players aren't shown.
    const list = page.locator('#lectern-initiative ol.initiative')
    const row = (name: string) => list.locator('li.combatant').filter({ hasText: name })
    await expect(row(CAPTAIN)).toContainText('Players don’t see')
    await expect(row(CAPTAIN)).toHaveClass(/active/)
    for (const name of [s.pc.name, s.known.name, 'Cutthroat', s.secret.name]) await expect(row(name)).not.toContainText('Players don’t see')
    await expect(page.locator('#lectern-initiative .unseen-note')).toContainText('left out of the turn order they get')
    // (the mark doesn't push the row sideways or hide the name)
    await expect(row(CAPTAIN).locator('.combatant-name')).toBeVisible()

    // The GM shows the token: it joins the order by itself, where it stands, under the name its token has, and its turn is named.
    await open(page, `/w/${world.slug}/maps/${s.map.id}`)
    await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
    await (await mapTool(page, 'Tokens')).click()
    const panel = page.locator('.tokens-panel')
    await expect(panel).toBeVisible()
    await panel.getByRole('button', { name: named(CAPTAIN) }).first().click()
    const card = page.locator('.token-card')
    await expect(card).toBeVisible()
    // (a click: the box follows the saved token a moment later)
    await card.getByRole('checkbox', { name: 'Hidden from players' }).click()
    await expect.poll(() => lastTable()?.combat?.order.map((t) => [t.name, t.tokens ?? null])).toEqual([
      [s.pc.name, null],
      [CAPTAIN, ['tos-t-captain']],
      [DISGUISE, ['tos-t-known']],
      ['Cutthroat', null],
      ['Enemy 4', null],
    ])
    expect(lastTable()!.combat!.turnId).toBe('tos-captain')
    // Who the stranger is has still gone nowhere.
    expect(everything()).not.toContain(s.known.name)

    // Shown live, the stranger's token carries nothing that leads to the page of who it is (no page id, so no portrait).
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    const lastPins = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${world.id}`).at(-1)?.payload.pins as { id: string; label: string; entityId?: string }[] | undefined
    await expect.poll(() => lastPins()?.find((p) => p.id === 'tos-t-known')?.label).toBe(DISGUISE)
    expect(lastPins()!.find((p) => p.id === 'tos-t-known')!.entityId).toBeUndefined()
    expect(JSON.stringify(gm.sent.filter((x) => x.event === 'map').map((x) => x.payload.pins))).not.toContain(s.known.id)

    // Hidden again (the token's own box): out of the order again, and nobody's turn.
    await expect(card.getByRole('checkbox', { name: 'Hidden from players' })).not.toBeChecked()
    await card.getByRole('checkbox', { name: 'Hidden from players' }).click()
    await expect.poll(() => lastTable()?.combat?.order.map((t) => t.name)).toEqual([s.pc.name, DISGUISE, 'Cutthroat', 'Enemy 3'])
    expect(lastTable()!.combat!.turnId).toBeUndefined()
  } finally {
    await page.evaluate((w) => sessionStorage.removeItem(`codex.liveSession.${w}`), world.id)
    await tidy()
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})
