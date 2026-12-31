import { test, expect } from '@playwright/test'
import { mergeGmScreen, mergeLectern, mergeList } from '../src/cloud/mergeParts'

/**
 * The GM's own things on a world (World.gmScreen: stars, bookmarks, margin comments, secret wants,
 * “Something happened” notes, table choices, token loans and about thirty more) changed on two
 * devices since they last agreed are merged each kind on its own (src/cloud/mergeParts.ts), where
 * before one device's whole lot replaced the other's. Pure sums: no browser.
 */

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'laptop', 'sums: once is enough')
})

const base = {
  pages: ['p1', 'p2'],
  rolls: [{ id: 'r1', name: 'Fireball', expr: '8d6' }],
  tools: ['m:generators', 'm:lookup'],
  hooks: { varra: [{ id: 'h1', text: 'Find her brother' }] },
  storyNotes: { ch1: { session: 's1' } },
  tokenRules: { hold: true },
  masterPin: { salt: 'a', hash: 'b', length: 4 },
}

test('a star on one device and a margin comment on the other both stay, with no clash', () => {
  const mine = { ...base, tools: [...base.tools, 't:dress'] }
  const theirs = { ...base, storyNotes: { ...base.storyNotes, ch2: { session: 's2' } }, hooks: { ...base.hooks, osric: [{ id: 'h9', text: 'Owes the guild' }] } }
  const { value, clash } = mergeGmScreen(base, mine, theirs)
  expect(clash).toBe(false)
  expect(value).toEqual({ ...base, tools: [...base.tools, 't:dress'], storyNotes: theirs.storyNotes, hooks: theirs.hooks })
})

test('lists of names merge name by name: both stars stay, and one taken off on either device goes', () => {
  const mine = { ...base, tools: ['m:generators', 't:dress'], pages: ['p2', 'p1', 'p3'] }
  const theirs = { ...base, tools: ['m:generators', 'm:lookup', 't:arms'], pages: ['p1', 'p4'] }
  const { value, clash } = mergeGmScreen(base, mine, theirs) as { value: typeof base; clash: boolean }
  expect(clash).toBe(false)
  // Look it up was unstarred here; the other device's new star is added.
  expect([...value.tools].sort()).toEqual(['m:generators', 't:arms', 't:dress'])
  // This device's new order leads; p2 was taken off over there, p4 added there.
  expect(value.pages).toEqual(['p1', 'p4', 'p3'])
})

test('things kept by id merge entry by entry, and a list with ids inside an entry merges by id', () => {
  const mine = { ...base, hooks: { varra: [...base.hooks.varra, { id: 'h2', text: 'Afraid of the sea' }] } }
  const theirs = { ...base, hooks: { varra: [{ id: 'h1', text: 'Find her brother', done: true }], osric: [{ id: 'h3', text: 'Wants the reeve gone' }] } }
  const { value, clash } = mergeGmScreen(base, mine, theirs) as { value: typeof theirs; clash: boolean }
  expect(clash).toBe(false)
  expect(value.hooks.varra).toEqual([
    { id: 'h1', text: 'Find her brother', done: true },
    { id: 'h2', text: 'Afraid of the sea' },
  ])
  expect(value.hooks.osric).toEqual([{ id: 'h3', text: 'Wants the reeve gone' }])
})

test('a first list with ids made on both devices keeps both entries', () => {
  const mine = { ...base, hooks: { ...base.hooks, pip: [{ id: 'a', text: 'One' }] } }
  const theirs = { ...base, hooks: { ...base.hooks, pip: [{ id: 'b', text: 'Two' }] } }
  const { value, clash } = mergeGmScreen(base, mine, theirs) as { value: typeof mine; clash: boolean }
  expect(clash).toBe(false)
  expect(value.hooks.pip.map((h) => h.id).sort()).toEqual(['a', 'b'])
})

test('the same entry changed on both devices keeps this device’s and says so, while other entries still merge', () => {
  const mine = { ...base, storyNotes: { ch1: { session: 's2' } }, tools: [...base.tools, 't:dress'] }
  const theirs = { ...base, storyNotes: { ch1: { session: 's3' }, ch5: { session: 's5' } } }
  const { value, clash } = mergeGmScreen(base, mine, theirs) as { value: typeof theirs & typeof mine; clash: boolean }
  expect(clash).toBe(true)
  expect(value.storyNotes).toEqual({ ch1: { session: 's2' }, ch5: { session: 's5' } })
  expect(value.tools).toContain('t:dress')
})

test('a thing whose parts only make sense together stays one piece: never half of each device’s PIN', () => {
  const mine = { ...base, masterPin: { salt: 'm1', hash: 'm2', length: 4 } }
  const theirs = { ...base, masterPin: { salt: 't1', hash: 't2', length: 6 } }
  const { value, clash } = mergeGmScreen(base, mine, theirs) as { value: typeof base; clash: boolean }
  expect(clash).toBe(true)
  expect(value.masterPin).toEqual(mine.masterPin)
  // Changed on one device only, it simply arrives.
  expect((mergeGmScreen(base, base, theirs).value as typeof base).masterPin).toEqual(theirs.masterPin)
  expect((mergeGmScreen(base, { ...base, tools: [] }, theirs) as { value: typeof base; clash: boolean }).clash).toBe(false)
})

test('an entry taken away on one device and left alone on the other goes; changed on the other, this device’s choice is kept and it counts as a clash', () => {
  const gone = { ...base, hooks: {} }
  expect((mergeGmScreen(base, gone, { ...base, tools: [] }).value as typeof gone).hooks).toEqual({})
  const changed = { ...base, hooks: { varra: [{ id: 'h1', text: 'Find her brother, alive' }] } }
  const both = mergeGmScreen(base, gone, changed) as { value: typeof gone; clash: boolean }
  expect(both.clash).toBe(true)
  expect(both.value.hooks).toEqual({})
})

test('a kind of thing this version doesn’t know stays one piece, and what isn’t a GM screen at all is left to this device', () => {
  const b = { ...base, future: { a: 1, b: 1 } }
  const merged = mergeGmScreen(b, { ...b, future: { a: 2, b: 1 } }, { ...b, future: { a: 1, b: 2 } }) as { value: typeof b; clash: boolean }
  expect(merged.clash).toBe(true)
  expect(merged.value.future).toEqual({ a: 2, b: 1 })
  expect(mergeGmScreen(undefined, { pages: ['a'], rolls: [] }, { pages: ['b'], rolls: [] })).toEqual({ value: { pages: ['a'], rolls: [] }, clash: true })
  // Nothing is made up: a list of names with a double in it is one piece.
  const odd = mergeGmScreen({ ...base, usedLines: { t: ['x'] } }, { ...base, usedLines: { t: ['x', 'x'] } }, { ...base, usedLines: { t: ['x', 'y'] } }) as { value: { usedLines: Record<string, string[]> }; clash: boolean }
  expect(odd.clash).toBe(true)
  expect(odd.value.usedLines.t).toEqual(['x', 'x'])
})

test('the list merge it stands on: order follows the device that reordered', () => {
  const b = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  expect(mergeList(b, [{ id: 'c' }, { id: 'a' }, { id: 'b' }], [...b, { id: 'd' }]).list.map((x) => x.id)).toEqual(['c', 'd', 'a', 'b'])
})

const fighter = (id: string, hp: number, more: object = {}) => ({ id, name: id, init: 10, side: 'foe', conditions: [] as string[], hp, ...more })
const fight = { sceneText: 'The mill', presentIds: ['n1'], sceneId: 'p1', combat: { round: 1, activeId: 'goblin', combatants: [fighter('goblin', 7), fighter('orc', 15)] }, rolls: [{ id: 'r1', total: 4 }] }
type Fight = typeof fight

test('two devices running one fight keep both people’s changes: hit points, conditions, whose turn it is and rolls (DATASAFE-7)', () => {
  const a: Fight = { ...fight, combat: { round: 1, activeId: 'orc', combatants: [fighter('goblin', 3), fighter('orc', 15)] }, rolls: [{ id: 'r2', total: 9 }, ...fight.rolls] }
  const b: Fight = { ...fight, combat: { ...fight.combat, combatants: [fighter('goblin', 7, { conditions: ['Prone'] }), fighter('orc', 9)] }, rolls: [{ id: 'r3', total: 12 }, ...fight.rolls] }
  for (const merged of [mergeLectern(fight, a, b), mergeLectern(fight, b, a)] as Fight[]) {
    expect(merged.combat.combatants).toEqual([fighter('goblin', 3, { conditions: ['Prone'] }), fighter('orc', 9)])
    expect(merged.combat.activeId).toBe('orc')
    expect(merged.rolls.map((r) => r.id).sort()).toEqual(['r1', 'r2', 'r3'])
  }
})

test('the turn never steps back, a fight ended on one device is over, and a scene moved on takes its words with it (DATASAFE-7)', () => {
  const next = (round: number, activeId: string): Fight => ({ ...fight, combat: { ...fight.combat, round, activeId } })
  for (const [m, t] of [[next(1, 'orc'), next(2, 'goblin')], [next(2, 'goblin'), next(1, 'orc')]]) expect((mergeLectern(fight, m, t) as Fight).combat).toMatchObject({ round: 2, activeId: 'goblin' })
  const ended = { ...fight, combat: { round: 0, combatants: [] } }
  const hit: Fight = { ...fight, combat: { ...fight.combat, combatants: [fighter('goblin', 1), fighter('orc', 15)] } }
  expect((mergeLectern(fight, hit, ended) as Fight).combat).toEqual({ round: 0, combatants: [] })
  expect((mergeLectern(fight, ended, hit) as Fight).combat).toEqual({ round: 0, combatants: [] })
  const moved = { ...fight, sceneId: 'p2', sceneText: 'The weir', presentIds: ['n2'] }
  const wrote = { ...fight, sceneText: 'The mill, at night', presentIds: ['n1', 'n3'] }
  expect(mergeLectern(fight, wrote, moved)).toEqual(moved)
  expect((mergeLectern(fight, wrote, { ...fight, presentIds: ['n1', 'n4'] }) as Fight).presentIds.sort()).toEqual(['n1', 'n3', 'n4'])
  // Two fights begun apart, on a session with none: everyone is in it.
  const one = { sceneText: '', presentIds: [], combat: { round: 0, combatants: [fighter('a', 1)] }, rolls: [] }
  const two = { ...one, combat: { round: 0, combatants: [fighter('b', 2)] } }
  expect((mergeLectern(undefined, one, two) as Fight).combat.combatants.map((c) => c.id).sort()).toEqual(['a', 'b'])
})

test('a roll called on each device stays whole: the answers of one never go under the other (DATASAFE-7)', () => {
  const call = (id: string, answers: { id: string; total: number }[]) => ({ id, label: id, answers })
  const b = { ...fight, rollCall: call('stealth', []) }
  expect((mergeLectern(b, { ...b, rollCall: call('stealth', [{ id: 'x', total: 4 }]) }, { ...b, rollCall: call('stealth', [{ id: 'y', total: 5 }]) }) as { rollCall: { answers: { id: string }[] } }).rollCall.answers.map((x) => x.id).sort()).toEqual(['x', 'y'])
  expect((mergeLectern(b, { ...b, rollCall: call('dex', []) }, { ...b, rollCall: call('con', [{ id: 'y', total: 5 }]) }) as { rollCall: object }).rollCall).toEqual(call('dex', []))
})
