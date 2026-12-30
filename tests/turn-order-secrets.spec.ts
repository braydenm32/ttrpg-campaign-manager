import { expect, mapTool, open, test, type Page } from './fixtures'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import type { World } from './lib/world'
import { couldBeNamed, namedForPage, nameNow } from '../src/mapTokens'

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

// ---------- a token and a combatant made apart (the review's blocker) ----------

test('names that are one creature: the same but for capitals, accents, a number, “the” or a plural; a longer name is another creature', () => {
  expect(couldBeNamed('The Cold Captain', 'the cold captain')).toBe(true)
  // (the owner's 1.5: "Wolf and Dire wolf are close but distinct")
  expect(couldBeNamed('Wolf', 'Wolf 2')).toBe(true)
  expect(couldBeNamed('Wolf', 'Dire wolf')).toBe(false)
  expect(couldBeNamed('Dire wolves', 'dire wolf 3')).toBe(true)
  expect(couldBeNamed('The Cold Captain', 'The Cold Captain of the Seventh')).toBe(false)
  expect(couldBeNamed('Cold Captain', 'The Cold Captain')).toBe(true)
  expect(couldBeNamed('Glass-spider', 'Glass-spider 2')).toBe(true)
  expect(couldBeNamed('Glass-spiders', 'Glass-spider')).toBe(true)
  expect(couldBeNamed('Spider', 'Glass-spider')).toBe(false)
  expect(couldBeNamed('Goblin', 'Goblin boss')).toBe(false)
  // Not part of a word, not a scrap of a name, not nothing.
  expect(couldBeNamed('Goblin', 'Hobgoblin')).toBe(false)
  // Accents, a number written on, and one for many.
  expect(couldBeNamed('Élan', 'Elan')).toBe(true)
  expect(couldBeNamed('Zoë the Pale', 'zoe the pale 2')).toBe(true)
  expect(couldBeNamed('Goblin2', 'Goblin')).toBe(true)
  expect(couldBeNamed('Wolves', 'Wolf')).toBe(true)
  expect(couldBeNamed('Witches', 'Witch')).toBe(true)
  expect(couldBeNamed('Slaves', 'Slave')).toBe(true)
  expect(couldBeNamed('Knives', 'Knife')).toBe(true)
  // Signs alone: only the very same.
  expect(couldBeNamed('🕷', '🕷')).toBe(true)
  expect(couldBeNamed('🕷', '🐺')).toBe(false)
  expect(couldBeNamed('', '')).toBe(false)
  expect(couldBeNamed('Ox', 'Ox cart')).toBe(false)
  expect(couldBeNamed('Cutthroat', 'The Cold Captain')).toBe(false)
  expect(couldBeNamed('', 'Anything')).toBe(false)
  expect(couldBeNamed('2', 'Goblin 2')).toBe(false)
})

/** The table screen's turn order, read again from the start. */
async function tableOrder(page: Page, world: World) {
  await open(page, `/screen/${world.slug}`)
  const panel = page.locator('.screen-table')
  await expect(panel.getByRole('heading', { name: /Turn order/ })).toBeVisible()
  return { order: panel.locator('.turn-order li'), html: () => page.locator('.players-screen').innerHTML() }
}

const combatWith = async (page: Page, s: ReturnType<typeof setUp>, combat: object) =>
  patchRecord(page, 'sessions', s.session.id, { lectern: { ...((await getRecord(page, 'sessions', s.session.id))!.lectern as object), combat } })

test('a hidden token that isn’t tied to its combatant keeps it out all the same: a name typed twice, a tie left from an earlier fight, a plural and a number, two combatants of one page', async ({ page, world }) => {
  test.setTimeout(180_000)
  const base = setUp(world)
  const [y, x] = [base.map.height / 2, base.map.width / 2]
  const token = (id: string, label: string, visibility: 'gm' | 'players', more: object = {}) => ({ ...base.pins[0], id, label, visibility, position: [y, x + 40 * Number(id.slice(-1))], token: { side: 'foe' }, ...more })
  const pc = { id: 'tos-pc', name: base.pc.name, init: 18, side: 'pc', conditions: [], entityId: base.pc.id }
  const thug = { id: 'tos-thug', name: 'Cutthroat', init: 9, side: 'foe', conditions: [] }
  const fight = (...foes: object[]) => ({ round: 1, activeId: 'tos-pc', combatants: [pc, ...foes, thug] })
  // (a) "The Cold Captain" put down as a quick name, hidden, and the same name typed at the Lectern: nothing ties them.
  const s = { ...base, fight: fight({ id: 'tos-captain', name: CAPTAIN, init: 15, side: 'foe', conditions: [] }), pins: [token('tos-lone-1', CAPTAIN, 'gm')] }
  await open(page, '/')
  const tidy = await begin(page, world, s)
  const extra: string[] = []
  try {
    let t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    expect(await t.html()).not.toContain('Captain')

    // (b) The same with a tie left on the token from an earlier fight.
    await patchRecord(page, 'pins', 'tos-lone-1', { token: { side: 'foe', fighter: 'tos-an-earlier-fight' } })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    expect(await t.html()).not.toContain('Captain')

    // Written another way (capitals, a plural, a number), it is the same creature.
    await combatWith(page, s, fight({ id: 'tos-captain', name: 'the COLD captains 3', init: 15, side: 'foe', conditions: [] }))
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    expect((await t.html()).toLowerCase()).not.toContain('captain')
    // Shown, the token speaks for it: in the order, by the name typed, where it stands.
    await patchRecord(page, 'pins', 'tos-lone-1', { visibility: 'players' })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /the COLD captains 3/, /Cutthroat/])
    // A longer name is someone else (the owner's 1.5): the Captain in hiding says nothing about his sergeant.
    await patchRecord(page, 'pins', 'tos-lone-1', { visibility: 'gm' })
    await combatWith(page, s, fight({ id: 'tos-captain', name: `${CAPTAIN}’s sergeant`, init: 15, side: 'foe', conditions: [] }))
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /sergeant/, /Cutthroat/])

    // (c) One hidden token of a page players know, and two combatants of that page: neither name goes out.
    const two = [
      { id: 'tos-k1', name: base.known.name, init: 14, side: 'foe', conditions: [], entityId: base.known.id },
      { id: 'tos-k2', name: `${base.known.name} 2`, init: 13, side: 'foe', conditions: [], entityId: base.known.id },
    ]
    await combatWith(page, s, fight(...two))
    await putBack(page, 'pins', [['tos-lone-1', token('tos-lone-1', base.known.name, 'gm', { entityId: base.known.id }) as unknown as Row]])
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    expect(await t.html()).not.toContain(base.known.name)

    // One of them in view and one in hiding: the token players see speaks for one combatant, and only one.
    extra.push('tos-lone-2')
    await putBack(page, 'pins', [['tos-lone-2', token('tos-lone-2', base.known.name, 'players', { entityId: base.known.id }) as unknown as Row]])
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), named(base.known.name), /Cutthroat/])
    expect(await t.html()).not.toContain(`${base.known.name} 2`)

    // Nothing hidden: nobody is left out (two tokens in view, two combatants).
    await patchRecord(page, 'pins', 'tos-lone-1', { visibility: 'players' })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), named(base.known.name), named(`${base.known.name} 2`), /Cutthroat/])

    // A looser token in view never speaks for a foe whose closer token is hidden: "Captain" in view,
    // "Ghost Captain" in hiding, and the combatant "Ghost Captain 1".
    await combatWith(page, s, fight({ id: 'tos-ghost', name: 'Ghost Captain 1', init: 15, side: 'foe', conditions: [] }))
    await putBack(page, 'pins', [
      ['tos-lone-1', token('tos-lone-1', 'Captain', 'players', { entityId: undefined }) as unknown as Row],
      ['tos-lone-2', token('tos-lone-2', 'Ghost Captain', 'gm', { entityId: undefined }) as unknown as Row],
    ])
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    expect(await t.html()).not.toContain('Ghost')

    // Nor does an ally in view vouch for a foe: an ally "Wolf" on the map, "Wolves" in hiding, and the foe "Wolf".
    await combatWith(page, s, fight({ id: 'tos-wolf', name: 'Wolf', init: 15, side: 'foe', conditions: [] }))
    await putBack(page, 'pins', [
      ['tos-lone-1', token('tos-lone-1', 'Wolf', 'players', { entityId: undefined, token: { side: 'ally' } }) as unknown as Row],
      ['tos-lone-2', token('tos-lone-2', 'Wolves', 'gm', { entityId: undefined }) as unknown as Row],
    ])
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    // With a "Dire wolf" in hiding instead, the wolf everyone is fighting is in the order: two different creatures.
    await putBack(page, 'pins', [['tos-lone-2', token('tos-lone-2', 'Dire wolf', 'gm', { entityId: undefined }) as unknown as Row]])
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Wolf/, /Cutthroat/])
    expect(await t.html()).not.toContain('Dire')
  } finally {
    await putBack(page, 'pins', extra.map((id) => [id, null]))
    await tidy()
  }
})

test('a foe whose token stands on any map players can’t see it on stays out of the order, whatever map is on their screens: one the GM keeps private too, by its page alone, until the GM ticks “Show in players’ order anyway”', async ({ page, world }) => {
  test.setTimeout(150_000)
  const base = setUp(world)
  const other = world.dump.maps.find((m) => m.id !== base.map.id)!
  const foe = { id: 'tos-known', name: base.known.name, init: 12, side: 'foe', conditions: [], entityId: base.known.id }
  const s = {
    ...base,
    fight: { round: 1, activeId: 'tos-known', combatants: [{ id: 'tos-pc', name: base.pc.name, init: 18, side: 'pc', conditions: [], entityId: base.pc.id }, foe, { id: 'tos-thug', name: 'Cutthroat', init: 9, side: 'foe', conditions: [] }] },
    // Hidden, of the same page, on another map, tied to nobody.
    pins: [{ ...base.pins[0], id: 'tos-forgotten', mapId: other.id, label: 'Enemy 1', position: [40, 40], visibility: 'gm', entityId: base.known.id, token: { side: 'foe' } }],
  }
  await open(page, '/')
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  const wasOther = (await getRecord(page, 'maps', other.id))!
  const tidy = await begin(page, world, s)
  try {
    // The other map is one the GM keeps private; the fight's map is on players' screens.
    await patchRecord(page, 'maps', other.id, { visibility: 'gm' })
    const map = (await getRecord(page, 'maps', base.map.id))!
    await patchRecord(page, 'worlds', world.id, { showing: { id: 'tos-showing', kind: 'image', title: MAP, live: true, mapId: base.map.id, assetId: map.playerImageId ?? map.imageId, at: Date.now() }, spread: null })
    let t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    expect(await t.html()).not.toContain(base.known.name)
    // The GM says the table knows it is there: in the order, by its page's name (the page is revealed, so its token's "Enemy 1" has given way).
    await combatWith(page, s, { ...s.fight, combatants: s.fight.combatants.map((c) => (c.id === foe.id ? { ...c, anyway: true } : c)) })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), named(base.known.name), /Cutthroat/])
    await expect(t.order.nth(1)).toHaveClass(/active/)
    await expect(t.order.nth(1)).toContainText('now')
    await combatWith(page, s, s.fight)

    // Put down for this very combatant, a token counts wherever it is: hidden there, the foe is left out.
    await patchRecord(page, 'pins', 'tos-forgotten', { token: { side: 'foe', fighter: 'tos-known' } })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    await expect(t.order.filter({ hasText: 'now' })).toHaveCount(0)

    // A map players can open themselves counts (they may be looking at it), with no map on their screens…
    await patchRecord(page, 'pins', 'tos-forgotten', { token: { side: 'foe' } })
    await patchRecord(page, 'worlds', world.id, { showing: null })
    await patchRecord(page, 'maps', other.id, { visibility: 'players', fog: undefined })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    // …and with ANOTHER map on them: showing a map mid-fight must never bring a hidden foe into the order.
    await patchRecord(page, 'worlds', world.id, { showing: { id: 'tos-showing-2', kind: 'image', title: MAP, live: true, mapId: base.map.id, assetId: map.playerImageId ?? map.imageId, at: Date.now() }, spread: null })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    await patchRecord(page, 'worlds', world.id, { showing: null })
    // …and on a map the GM keeps private and isn't showing it is out just the same, by a name typed as by a page.
    await patchRecord(page, 'maps', other.id, { visibility: 'gm' })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), /Cutthroat/])
    await patchRecord(page, 'pins', 'tos-forgotten', { label: 'Cutthroats', entityId: undefined })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([named(base.pc.name), named(base.known.name)])
    expect(await t.html()).not.toContain('Cutthroat')
  } finally {
    await tidy()
    await putBack(page, 'maps', [[other.id, wasOther]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('taking a hidden token off the map in a fight, or deleting its map, asks first: players would read its combatant’s name; Cancel keeps it', async ({ page, world }) => {
  test.setTimeout(150_000)
  const s = setUp(world)
  await open(page, '/')
  // The example world's own Captain, on his GM-only barrow, would keep his namesake out by himself (1.4a): put away here, so this token is all that does.
  const his = (world.dump.pins as unknown as (Row & { token?: object; label: string; entityId?: string })[]).filter((p) => p.token && (p.label === CAPTAIN || world.dump.entities.find((e) => e.id === p.entityId)?.name === CAPTAIN))
  await putBack(page, 'pins', his.map((p) => [p.id, null] as [string, null]))
  const tidy = await begin(page, world, s)
  try {
    await open(page, `/w/${world.slug}/maps/${s.map.id}`)
    await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
    await (await mapTool(page, 'Tokens')).click()
    const panel = page.locator('.tokens-panel')
    await expect(panel).toBeVisible()
    await panel.getByRole('button', { name: named(CAPTAIN) }).first().click()
    const card = page.locator('.token-card')
    await card.getByRole('button', { name: 'Take off the map' }).click()
    const ask = page.getByRole('dialog', { name: `Take “${CAPTAIN}” off the map?` })
    await expect(ask).toBeVisible()
    await expect(ask).toContainText(`that is all that keeps ${CAPTAIN} out of the turn order they get`)
    await expect(ask).toContainText('players read it in the turn order at once')
    await expect(ask).toContainText('leave the token where it is until the fight is over, or mark it defeated at the Lectern first')
    // Enter or a stray tap keeps things as they are.
    await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await expect(ask).toHaveCount(0)
    expect(await getRecord(page, 'pins', 'tos-t-captain')).toBeTruthy()
    await expect(card).toBeVisible()

    // A token that hides nobody goes at once, as before (the note's Undo puts it back).
    await panel.getByRole('button', { name: named(s.known.name) }).first().click()
    await page.locator('.token-card').getByRole('button', { name: 'Take off the map' }).click()
    await expect(page.locator('.undo-toast')).toContainText('is off the map.')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => getRecord(page, 'pins', 'tos-t-known')).toBeTruthy()

    // Deleting the map says the same in its own question.
    await (await mapTool(page, 'Map settings')).click()
    await page.getByRole('button', { name: 'Delete map' }).click()
    const del = page.getByRole('dialog', { name: `Delete the map “${MAP}”?` })
    await expect(del).toContainText(`Tokens on this map that players can’t see are all that keeps ${CAPTAIN} out of the turn order they get`)
    await del.getByRole('button', { name: 'Cancel' }).click()
    expect(await getRecord(page, 'maps', s.map.id)).toBeTruthy()

    // Marked defeated first (the safe way the question gives), the token goes with no question.
    await combatWith(page, s, { ...s.fight, activeId: 'tos-pc', combatants: s.fight.combatants.map((c) => (c.id === 'tos-captain' ? { ...c, defeated: true } : c)) })
    await open(page, `/w/${world.slug}/maps/${s.map.id}`)
    await (await mapTool(page, 'Tokens')).click()
    await page.locator('.tokens-panel').getByRole('button', { name: named(CAPTAIN) }).first().click()
    await page.locator('.token-card').getByRole('button', { name: 'Take off the map' }).click()
    await expect(page.locator('.undo-toast')).toContainText(`“${CAPTAIN}” is off the map.`)
    await page.locator('.undo-toast').getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => getRecord(page, 'pins', 'tos-t-captain')).toBeTruthy()
  } finally {
    await putBack(page, 'pins', his.map((p) => [p.id, p] as [string, Row]))
    await tidy()
  }
})

test('the example world’s own fights under the Glass Barrow: players read the spiders their characters see and not the Captain they don’t, though its tokens are tied to nobody', async ({ page, world }) => {
  test.setTimeout(180_000)
  type Prep = { encounters?: { id: string; name: string; foes: { name: string; count: number }[] }[] }
  const barrow = world.map('The Glass Barrow')
  await open(page, '/')
  const all = await page.evaluate(
    (worldId) =>
      new Promise<Row[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const get = req.result.transaction('sessions', 'readonly').objectStore('sessions').getAll()
          get.onsuccess = () => (req.result.close(), resolve((get.result as Row[]).filter((s) => s.worldId === worldId)))
        }
      }),
    world.id,
  )
  const session = all.find((s) => (s.prep as Prep | undefined)?.encounters?.some((e) => e.name === 'Glass-spiders'))!
  const wasSession = (await getRecord(page, 'sessions', session.id))!
  const wasMap = (await getRecord(page, 'maps', barrow.id))!
  const wasWorld = (await getRecord(page, 'worlds', world.id))!
  const pins = (world.dump.pins as unknown as (Row & { mapId: string; label: string; token?: { side: string; fighter?: string }; entityId?: string })[]).filter((p) => p.mapId === barrow.id && p.token)
  const foes = pins.filter((p) => p.token!.side === 'foe')
  // As shipped: two Glass-spiders and the Captain, put down by name, tied to nobody.
  expect(foes.map((p) => p.label).sort()).toEqual(['Glass-spider', 'Glass-spider', 'The Cold Captain'])
  for (const p of foes) expect(p.token!.fighter ?? p.entityId).toBeUndefined()
  const wasPins = await Promise.all(foes.map((p) => getRecord(page, 'pins', p.id)))
  const pcs = pins.filter((p) => p.token!.side === 'pc')
  try {
    // The GM shows the map to the table (revealed, on players' screens) and runs the two prepared fights.
    // The tokens stand as Party's view leaves them once the map has been opened (set by hand here, with
    // the fog off, so nothing depends on when the sight is worked out): the spiders in the bakery in
    // view from the street, the Captain a hundred feet below out of sight.
    const [spiderA, spiderB] = foes.filter((p) => p.label === 'Glass-spider')
    const cold = foes.find((p) => p.label === 'The Cold Captain')!
    await patchRecord(page, 'maps', barrow.id, { visibility: 'players', fog: undefined })
    for (const p of [spiderA, spiderB]) await patchRecord(page, 'pins', p.id, { visibility: 'players' })
    await patchRecord(page, 'pins', cold.id, { visibility: 'gm' })
    await patchRecord(page, 'worlds', world.id, { showing: { id: 'tos-showing', kind: 'image', title: barrow.name, live: true, mapId: barrow.id, assetId: wasMap.playerImageId ?? wasMap.imageId, at: Date.now() }, spread: null })
    const lectern = { sceneText: '', presentIds: [], rolls: [], timers: [], ...(wasSession.lectern as object | undefined) }
    await patchRecord(page, 'sessions', session.id, { playedAt: undefined, startedAt: Date.now(), lectern: { ...lectern, combat: { round: 1, combatants: [] } } })
    await page.evaluate(({ w, id }) => sessionStorage.setItem(`codex.liveSession.${w}`, id), { w: world.id, id: session.id })
    await open(page, `/w/${world.slug}/s/${session.id}/lectern`)
    const init = page.locator('#lectern-initiative')
    await init.getByRole('button', { name: /Glass-spiders/ }).click()
    await expect(init.locator('li.combatant')).toHaveCount(2)
    // (the second prepared fight and the party, as the Lectern adds them)
    const now = (await getRecord(page, 'sessions', session.id))!.lectern as { combat: { combatants: { id: string; name: string }[] } }
    expect(now.combat.combatants.map((c) => c.name)).toEqual(['Glass-spider', 'Glass-spider 2'])
    const party = pcs.map((p, i) => ({ id: `tos-pc-${i}`, name: world.dump.entities.find((e) => e.id === p.entityId)!.name, init: 20 - i, side: 'pc', conditions: [], entityId: p.entityId }))
    // (his row in session 1's prepared fight carries his token's own name)
    const prepared = (session.prep as Prep).encounters!.find((e) => e.name === 'The Cold Captain of the Seventh')!
    expect(prepared.foes.map((f) => f.name)).toEqual(['The Cold Captain'])
    const captain = { id: 'tos-seventh', name: prepared.foes[0].name, init: 3, side: 'foe', conditions: [] }
    const combat = { ...now.combat, round: 1, activeId: party[0].id, combatants: [...party, ...now.combat.combatants.map((c, i) => ({ ...c, init: 10 - i })), captain] }
    await patchRecord(page, 'sessions', session.id, { lectern: { ...((await getRecord(page, 'sessions', session.id))!.lectern as object), combat } })

    // What the table reads: the party and the two spiders they can see. Not the Captain, who before this
    // was named here the moment his fight was added.
    let t = await tableOrder(page, world)
    await expect(t.order).toHaveText([...party.map((c) => named(c.name)), /^Glass-spider(?! 2)/, /^Glass-spider 2/])
    for (const hiddenThing of ['Captain', 'Seventh']) expect(await t.html()).not.toContain(hiddenThing)

    // A spider goes into hiding (ticked Hidden): one spider is left in the order, and no more.
    await patchRecord(page, 'pins', spiderB.id, { visibility: 'gm' })
    t = await tableOrder(page, world)
    await expect(t.order).toHaveText([...party.map((c) => named(c.name)), /^Glass-spider(?! 2)/])
    for (const hiddenThing of ['Glass-spider 2', 'Captain', 'Seventh']) expect(await t.html()).not.toContain(hiddenThing)

    // The GM's own list says why, with the map's name, in words under the list.
    await open(page, `/w/${world.slug}/s/${session.id}/lectern`)
    const note = page.locator('#lectern-initiative .unseen-note')
    await expect(note).toContainText('The Cold Captain')
    await expect(note).toContainText('Glass-spider 2')
    await expect(note).toContainText('“The Glass Barrow”')
    await expect(note).toContainText('tied to nobody in this fight')
    await expect(note).toContainText('Put the tokens here into the fight')
  } finally {
    await page.evaluate((w) => sessionStorage.removeItem(`codex.liveSession.${w}`), world.id)
    await putBack(page, 'pins', foes.map((p, i) => [p.id, wasPins[i]]))
    await putBack(page, 'sessions', [[session.id, wasSession]])
    await putBack(page, 'maps', [[barrow.id, wasMap]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('“Show in players’ order anyway”: a foe on a map only the GM sees joins the order phones get, under its disguise and never by its page’s name; the tick stays on the GM’s side, and off it goes again', async ({ page, world }) => {
  test.setTimeout(150_000)
  const base = setUp(world)
  const SECRET = base.secret.name
  // A token put down for the secret page's combatant on a GM-only map: "Enemy 1" to players, whatever the Lectern calls it.
  const s = {
    ...base,
    fight: { ...base.fight, activeId: 'tos-secret' },
    pins: [
      { ...base.pins[0], label: 'A hooded figure' },
      { ...base.pins[0], id: 'tos-t-secret', label: 'Enemy 1', position: [80, 80] as [number, number], entityId: base.secret.id, token: { side: 'foe', fighter: 'tos-secret' } },
    ],
  }
  const gm = await fakeRealtime(page)
  await open(page, '/')
  const wasWorld = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  const tidy = await begin(page, world, s)
  await patchRecord(page, 'maps', s.map.id, { visibility: 'gm' })
  type Sent = { combat?: { turnId?: string; order: { name: string; tokens?: string[] }[] } }
  const lastTable = () => gm.sent.filter((x) => x.event === 'table' && x.topic === `realtime:table:${world.id}`).at(-1)?.payload as Sent | undefined
  const names = () => lastTable()?.combat?.order.map((t) => t.name)
  const everything = () => JSON.stringify(gm.sent)
  try {
    await page.evaluate(({ w, id }) => sessionStorage.setItem(`codex.liveSession.${w}`, id), { w: world.id, id: s.session.id })
    await open(page, `/w/${world.slug}/s/${s.session.id}/lectern`)
    await expect.poll(names).toEqual([base.pc.name, base.known.name, 'Cutthroat'])
    const row = (name: string) => page.locator('#lectern-initiative li.combatant').filter({ hasText: name })
    const tick = (name: string) => page.getByRole('checkbox', { name: `Show ${name} in players’ order anyway` })
    // Only the rows players aren't shown have the tick.
    await expect(tick(CAPTAIN)).toBeVisible()
    await expect(tick(SECRET)).toBeVisible()
    await expect(page.locator('#lectern-initiative .anyway-tick')).toHaveCount(2)
    // The Captain's token is in disguise: that is the name the table reads.
    await tick(CAPTAIN).click()
    await expect(tick(CAPTAIN)).toBeChecked()
    await expect(row(CAPTAIN)).not.toContainText('Players don’t see')
    await expect.poll(names).toEqual([base.pc.name, 'A hooded figure', base.known.name, 'Cutthroat'])
    // The page players can't see: by its number, and its turn is named now.
    await tick(SECRET).click()
    await expect.poll(names).toEqual([base.pc.name, 'A hooded figure', base.known.name, 'Cutthroat', 'Enemy 1'])
    expect(lastTable()!.combat!.turnId).toBe('tos-secret')
    // No token's id goes with them, no tick, and neither real name was ever said.
    for (const hiddenThing of ['Captain', SECRET, 'tos-t-', 'anyway']) expect(everything()).not.toContain(hiddenThing)
    // Kept in the session's fight, never on the pin.
    expect(JSON.stringify(await getRecord(page, 'pins', 'tos-t-secret'))).not.toContain('anyway')
    // Unticked: out of the order again.
    await tick(SECRET).click()
    await expect.poll(names).toEqual([base.pc.name, 'A hooded figure', base.known.name, 'Cutthroat'])
    expect(lastTable()!.combat!.turnId).toBeUndefined()
    await expect(row(SECRET)).toContainText('Players don’t see')
  } finally {
    await page.evaluate((w) => sessionStorage.removeItem(`codex.liveSession.${w}`), world.id)
    await tidy()
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('“Enemy 1” gives way to the real name once its page is revealed, in the turn order and on the live map, and comes back when the page is hidden again; a typed name, hidden names and a hidden campaign keep it', async ({ page, world }) => {
  test.setTimeout(180_000)
  const base = setUp(world)
  const SECRET = base.secret.name
  const s = {
    ...base,
    fight: { ...base.fight, activeId: 'tos-secret' },
    pins: [{ ...base.pins[0], id: 'tos-t-secret', label: 'Enemy 1', visibility: 'players' as const, entityId: base.secret.id, token: { side: 'foe', fighter: 'tos-secret' } }],
  }
  const gm = await fakeRealtime(page)
  await open(page, '/')
  const wasPage = (await getRecord(page, 'entities', base.secret.id))!
  const wasWorld = await patchRecord(page, 'worlds', world.id, { cloud: { enabled: true } })
  const tidy = await begin(page, world, s)
  const wasMap = (await getRecord(page, 'maps', s.map.id))!
  type Sent = { combat?: { order: { id: string; name: string }[] } }
  const inOrder = () => (gm.sent.filter((x) => x.event === 'table' && x.topic === `realtime:table:${world.id}`).at(-1)?.payload as Sent | undefined)?.combat?.order.find((t) => t.id === 'tos-secret')?.name
  const onMap = () => (gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${world.id}`).at(-1)?.payload.pins as { id: string; label: string; entityId?: string }[] | undefined)?.find((p) => p.id === 'tos-t-secret')
  const everything = () => JSON.stringify(gm.sent)
  try {
    await page.evaluate(({ w, id }) => sessionStorage.setItem(`codex.liveSession.${w}`, id), { w: world.id, id: s.session.id })
    await open(page, `/w/${world.slug}/maps/${s.map.id}`)
    await expect(page.locator('.leaflet-image-layer').first()).toBeVisible()
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    // Its page is GM only: a number in both places, and not a word of who it is.
    await expect.poll(inOrder).toBe('Enemy 1')
    await expect.poll(() => onMap()?.label).toBe('Enemy 1')
    expect(everything()).not.toContain(SECRET)
    expect(everything()).not.toContain(base.secret.id)

    // A page of a campaign players are kept from: the number stays on the map every player sees.
    // The names of foes hidden on the Lectern: it stays too.
    const lectern = (await getRecord(page, 'sessions', s.session.id))!.lectern as object
    await patchRecord(page, 'sessions', s.session.id, { lectern: { ...lectern, share: { hideNames: true } } })
    await patchRecord(page, 'entities', base.secret.id, { visibility: 'players', campaignId: undefined })
    await page.reload()
    await expect(page.locator('.map-live-chip')).toBeVisible()
    await page.waitForTimeout(2500)
    expect([inOrder(), onMap()?.label]).toEqual(['Enemy 1', 'Enemy 1'])
    expect(everything()).not.toContain(SECRET)

    // Names shown, and the page revealed: the real name in both places at once.
    await patchRecord(page, 'sessions', s.session.id, { lectern })
    await page.reload()
    await expect.poll(inOrder).toBe(SECRET)
    await expect.poll(() => onMap()?.label).toBe(SECRET)
    // Nothing was written: the pin itself still says "Enemy 1", and the card tells the GM what players read.
    expect((await getRecord(page, 'pins', 'tos-t-secret'))!.label).toBe('Enemy 1')
    await (await mapTool(page, 'Tokens')).click()
    await page.locator('.tokens-panel').getByRole('button', { name: named(SECRET) }).first().click()
    await expect(page.locator('.token-name-now')).toContainText(`players read “${SECRET}”`)

    // Hidden again: the number is back, in both.
    await patchRecord(page, 'entities', base.secret.id, { visibility: 'gm' })
    await page.reload()
    await expect.poll(inOrder).toBe('Enemy 1')
    await expect.poll(() => onMap()?.label).toBe('Enemy 1')

    // A name the GM typed is a disguise and stays one, whatever the page does.
    await patchRecord(page, 'pins', 'tos-t-secret', { label: DISGUISE })
    await patchRecord(page, 'entities', base.secret.id, { visibility: 'players' })
    await page.reload()
    await expect.poll(inOrder).toBe(DISGUISE)
    await expect.poll(() => onMap()?.label).toBe(DISGUISE)
    expect(onMap()!.entityId).toBeUndefined()
  } finally {
    await page.evaluate((w) => sessionStorage.removeItem(`codex.liveSession.${w}`), world.id)
    await tidy()
    await putBack(page, 'maps', [[s.map.id, wasMap]])
    await putBack(page, 'entities', [[base.secret.id, wasPage]])
    await putBack(page, 'worlds', [[world.id, wasWorld]])
  }
})

test('nameNow: a hidden campaign’s page, a template and a page that isn’t here never lend their name', () => {
  const page = { name: 'PLANTED-NAME', visibility: 'players', type: 'npc' } as unknown as Parameters<typeof nameNow>[1]
  const token = { label: 'Enemy 1', token: { side: 'foe' as const } }
  const camps = [{ id: 'c1', visibility: 'gm' as const }]
  expect(nameNow(token, page, { campaigns: camps })).toBe('PLANTED-NAME')
  expect(nameNow(token, { ...page!, campaignId: 'c1' }, { campaigns: camps })).toBe('Enemy 1')
  expect(nameNow(token, { ...page!, campaignId: 'c1' }, {})).toBe('Enemy 1')
  expect(nameNow(token, { ...page!, visibility: 'gm' }, { campaigns: camps })).toBe('Enemy 1')
  expect(nameNow(token, { ...page!, template: true }, { campaigns: camps })).toBe('Enemy 1')
  expect(nameNow(token, undefined, { campaigns: camps })).toBe('Enemy 1')
  expect(nameNow(token, page, { campaigns: camps, hideNames: true })).toBe('Enemy 1')
  expect(nameNow({ ...token, label: 'A stranger' }, page, { campaigns: camps })).toBe('A stranger')
  // The combatant's own number, so two of a kind stay two.
  const goblin = { ...page!, name: 'Goblin' }
  expect(nameNow({ label: 'Enemy 2', token: { side: 'foe', fighter: 'g2' } }, goblin, { campaigns: camps, fighters: [{ id: 'g2', name: 'Goblin 2' } as never] })).toBe('Goblin 2')
  expect(nameNow({ label: 'Enemy 2', token: { side: 'foe', fighter: 'g2' } }, goblin, { campaigns: camps, fighters: [{ id: 'g2', name: 'The traitor' } as never] })).toBe('Goblin')
})
