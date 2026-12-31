import { expect, test } from '@playwright/test'
import { mergeFields } from '../src/cloud/mergeFields'
import { mergeLectern } from '../src/cloud/mergeLectern'
import type { Combatant, LecternState } from '../src/db'

/**
 * Two devices running one fight (the owner's question 19, DATASAFE-7; src/cloud/mergeLectern.ts): what each
 * did since they last agreed is kept from both, whichever of them hears of the other first. Sums only.
 */

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'laptop', 'sums: once is enough')
})

const f = (id: string, init: number | null, hp: number | null, more: Partial<Combatant> = {}): Combatant => ({ id, name: id, init, hp, maxHp: hp, side: 'foe', conditions: [], ...more })
const fight = (combatants: Combatant[], more: Partial<LecternState['combat']> = {}): LecternState => ({ sceneText: 'The mill.', presentIds: ['a'], rolls: [], combat: { round: 1, activeId: combatants[0]?.id, combatants, ...more } })
const base = fight([f('goblin', 20, 7), f('orc', 15, 15), f('varra', 10, 22, { side: 'pc', entityId: 'p1' })])
const edit = (fn: (l: LecternState) => void, from: LecternState = base) => {
  const l = structuredClone(from)
  fn(l)
  return l
}
const one = (l: LecternState, id: string) => l.combat.combatants.find((c) => c.id === id)!

/** The merge as each of the two devices would make it: they must say the same. */
function both(a: LecternState, b: LecternState, from: LecternState = base) {
  const ab = mergeLectern(from, a, b) as LecternState
  const ba = mergeLectern(from, b, a) as LecternState
  // Only who was added first can differ, which the list never shows (it goes by the numbers).
  const said = (l: LecternState) => ({ ...l.combat, combatants: [...l.combat.combatants].sort((x, y) => x.id.localeCompare(y.id)).map((c) => ({ ...c, conditions: [...c.conditions].sort() })) })
  expect(said(ba)).toEqual(said(ab))
  return ab
}

test('the auditor’s case: a hit and the turn on one device, a hit on the other: all three stay', () => {
  const got = both(
    edit((l) => {
      one(l, 'goblin').hp = 3
      l.combat.activeId = 'orc'
    }),
    edit((l) => void (one(l, 'orc').hp = 9)),
  )
  expect(one(got, 'goblin').hp).toBe(3)
  expect(one(got, 'orc').hp).toBe(9)
  expect(got.combat.activeId).toBe('orc')
})

test('two hits on the same one add up, temporary hit points first, and one that falls to both goes down', () => {
  const got = both(edit((l) => void (one(l, 'orc').hp = 10)), edit((l) => void (one(l, 'orc').hp = 12)))
  expect(one(got, 'orc').hp).toBe(7)
  const temp = edit((l) => void (one(l, 'orc').tempHp = 5))
  const shielded = both(edit((l) => void delete one(l, 'orc').tempHp, temp), edit((l) => void delete one(l, 'orc').tempHp, temp), temp)
  expect(one(shielded, 'orc').hp).toBe(15)
  const more = both(
    edit((l) => {
      delete one(l, 'orc').tempHp
      one(l, 'orc').hp = 14
    }, temp),
    edit((l) => {
      delete one(l, 'orc').tempHp
      one(l, 'orc').hp = 13
    }, temp),
    temp,
  )
  // 6 and 7 against 5 temporary and 15: 13 in all.
  expect(one(more, 'orc').hp).toBe(7)
  const fell = both(edit((l) => void (one(l, 'goblin').hp = 3)), edit((l) => void (one(l, 'goblin').hp = 2)))
  expect(one(fell, 'goblin')).toMatchObject({ hp: 0, defeated: true })
  // Only the most typed in: that is what both hits start from.
  const most = edit((l) => void (one(l, 'orc').hp = null))
  expect(one(both(edit((l) => void (one(l, 'orc').hp = 10), most), edit((l) => void (one(l, 'orc').hp = 12), most), most), 'orc').hp).toBe(7)
  // A character at 0 keeps their turn, as anywhere else.
  const pc = both(edit((l) => void (one(l, 'varra').hp = 10)), edit((l) => void (one(l, 'varra').hp = 11)))
  expect(one(pc, 'varra').hp).toBe(0)
  expect(one(pc, 'varra').defeated).toBeFalsy()
})

test('one combatant’s different parts: a condition, a hit and a number stay side by side', () => {
  const start = edit((l) => {
    one(l, 'orc').conditions = ['Burning 2', 'Prone']
    one(l, 'goblin').init = null
  })
  const got = both(
    edit((l) => {
      one(l, 'orc').conditions = ['Burning 1', 'Prone', 'Poisoned']
      one(l, 'goblin').init = 12
    }, start),
    edit((l) => {
      one(l, 'orc').conditions = ['Burning 2', 'Blinded']
      one(l, 'orc').hp = 4
      one(l, 'goblin').hp = 6
    }, start),
    start,
  )
  expect([...one(got, 'orc').conditions].sort()).toEqual(['Blinded', 'Burning 1', 'Poisoned'])
  expect(one(got, 'orc').hp).toBe(4)
  expect(one(got, 'goblin')).toMatchObject({ init: 12, hp: 6 })
})

test('the turn: the side further on wins, never onto somebody the other has just brought down', () => {
  const further = both(edit((l) => void (l.combat.activeId = 'orc')), edit((l) => void (l.combat.activeId = 'varra')))
  expect(further.combat).toMatchObject({ round: 1, activeId: 'varra' })
  const round = both(edit((l) => void (l.combat.activeId = 'varra')), edit((l) => void Object.assign(l.combat, { round: 2, activeId: 'goblin' })))
  expect(round.combat).toMatchObject({ round: 2, activeId: 'goblin' })
  // Next pressed on both for the same turn is one Next.
  const next = edit((l) => void (l.combat.activeId = 'orc'))
  expect(both(next, edit((l) => void (one(l, 'orc').hp = 9), next)).combat).toMatchObject({ round: 1, activeId: 'orc' })
  const down = both(edit((l) => void (l.combat.activeId = 'orc')), edit((l) => void Object.assign(one(l, 'orc'), { hp: 0, defeated: true })))
  expect(down.combat).toMatchObject({ round: 1, activeId: 'varra' })
})

test('one adds somebody while the other takes somebody out: both happen; a hit on somebody taken out brings them back', () => {
  const got = both(edit((l) => void l.combat.combatants.push(f('wolf', 5, 11))), edit((l) => void (l.combat.combatants = l.combat.combatants.filter((c) => c.id !== 'orc'))))
  expect(got.combat.combatants.map((c) => c.id).sort()).toEqual(['goblin', 'varra', 'wolf'])
  const back = both(edit((l) => void (one(l, 'orc').hp = 9)), edit((l) => void (l.combat.combatants = l.combat.combatants.filter((c) => c.id !== 'orc'))))
  expect(one(back, 'orc').hp).toBe(9)
})

test('somebody added on each device: both are in; End fight on one ends it, whatever was pressed on the other', () => {
  const added = both(edit((l) => void l.combat.combatants.push(f('wolf', 5, 11))), edit((l) => void l.combat.combatants.push(f('bear', 6, 34))))
  expect(added.combat.combatants.map((c) => c.id).sort()).toEqual(['bear', 'goblin', 'orc', 'varra', 'wolf'])
  const over = both(edit((l) => void (l.combat = { round: 0, combatants: [] })), edit((l) => void (one(l, 'orc').hp = 1)))
  expect(over.combat).toEqual({ round: 0, combatants: [] })
  // And the next fight, begun straight after, is the one that stands.
  const next = both(edit((l) => void (l.combat = { round: 0, combatants: [f('ghoul', null, 22)] })), edit((l) => void (l.combat.activeId = 'orc')))
  expect(next.combat.combatants.map((c) => c.id)).toEqual(['ghoul'])
  // Two fights begun apart, on a session with none: everyone is in it.
  const none = { sceneText: '', presentIds: [], rolls: [] }
  const begun = (c: Combatant) => ({ ...none, combat: { round: 0, combatants: [c] } })
  expect((mergeLectern(undefined, begun(f('a', 1, 5)), begun(f('b', 2, 5))) as LecternState).combat.combatants.map((c) => c.id).sort()).toEqual(['a', 'b'])
})

test('the rest of the Lectern: a new scene on one, a roll, a timer and somebody in the scene on the other', () => {
  const a = edit((l) => Object.assign(l, { planSceneId: 's2', sceneId: 'ford', sceneText: 'The ford.', presentIds: ['b'] }))
  const b = edit((l) => {
    l.sceneText = 'The mill, burning.'
    l.presentIds = ['a', 'c']
    l.rolls = [{ id: 'r1', expr: 'd20', total: 4, detail: '4', at: 5 }]
    l.timers = [{ id: 't1', label: 'The bridge falls', left: 60 }]
  })
  const got = both(a, b)
  expect(got).toMatchObject({ planSceneId: 's2', sceneId: 'ford', sceneText: 'The ford.' })
  // Who is there goes with the scene: somebody put in the old one doesn't walk into the new one.
  expect(got.presentIds).toEqual(['b'])
  expect(got.rolls).toHaveLength(1)
  expect(got.timers).toHaveLength(1)
  // In the same scene everyone added on either device is there.
  expect([...both(b, edit((l) => void (l.presentIds = ['a', 'd']))).presentIds].sort()).toEqual(['a', 'c', 'd'])
})

test('dice cleared on one device stay cleared; a countdown renamed on one and paused on the other is both; two journeys are never mixed', () => {
  const roll = (id: string, at: number) => ({ id, expr: 'd20', total: 4, detail: '4', at })
  const start = edit((l) => {
    l.rolls = [roll('r2', 2), roll('r1', 1)]
    l.timers = [{ id: 't1', label: 'The bridge', endsAt: 1000 }]
    l.journey = { to: 'The Weir', distance: 10, unit: 'miles', pace: 'normal', travelled: 0, days: [] }
  })
  const got = both(
    edit((l) => {
      l.rolls = []
      l.timers = [{ id: 't1', label: 'The bridge falls', endsAt: 1000 }]
      l.journey!.pace = 'fast'
    }, start),
    edit((l) => {
      l.rolls = [roll('r3', 3), ...l.rolls]
      l.timers = [{ id: 't1', label: 'The bridge', left: 400 }]
      l.journey!.travelled = 5
    }, start),
    start,
  )
  expect(got.rolls.map((r) => r.id)).toEqual(['r3'])
  expect(got.timers).toEqual([{ id: 't1', label: 'The bridge falls', left: 400 }])
  expect(got.journey).toMatchObject({ pace: 'fast', travelled: 5 })
  // Paused here and made longer there: the time is one thing, never running and paused at once.
  const time = (l: LecternState) => edit((x) => void (x.timers = l.timers), start)
  const paused = time({ ...start, timers: [{ id: 't1', label: 'The bridge', left: 400 }] })
  const longer = time({ ...start, timers: [{ id: 't1', label: 'The bridge', endsAt: 9000 }] })
  expect((mergeLectern(start, paused, longer) as LecternState).timers).toEqual(paused.timers)
  expect((mergeLectern(start, longer, paused) as LecternState).timers).toEqual(longer.timers)
  const to = (place: string, more: object) => edit((l) => void (l.journey = { ...l.journey!, to: place, ...more }), start)
  expect((mergeLectern(start, to('The Ford', {}), to('The Keep', { toId: 'keep' })) as LecternState).journey).toEqual({ ...start.journey, to: 'The Ford' })
})

test('a roll called on each device stays whole: the answers of one never go under the other', () => {
  type Call = { id: string; label: string; at: number; answers: { id: string; total: number }[] }
  const call = (id: string, at: number, answers: Call['answers']): Call => ({ id, label: id, at, answers })
  const asked = (c: Call) => edit((l) => void Object.assign(l, { rollCall: c }))
  const start = asked(call('stealth', 1, []))
  const of = (l: LecternState) => l.rollCall as unknown as Call
  // The same call answered on both: every answer. Another one asked on each: the newer, with its own answers only.
  const got = both(asked(call('stealth', 1, [{ id: 'x', total: 4 }])), asked(call('stealth', 1, [{ id: 'y', total: 5 }])), start)
  expect(of(got).answers.map((x) => x.id).sort()).toEqual(['x', 'y'])
  expect(of(both(asked(call('dex', 3, [])), asked(call('con', 2, [{ id: 'y', total: 5 }])), start))).toEqual(call('dex', 3, []))
})

test('a character’s page counts both hits too, so it still agrees with the fight, and says nothing of a clash', () => {
  const hp = (value: string) => [{ key: 'HP', value }, { key: 'AC', value: '15' }]
  expect(mergeFields(hp('22 / 22'), hp('10 / 22'), hp('17 / 22'))).toEqual({ value: hp('5 / 22'), clash: false })
  expect(mergeFields(hp('13'), hp('9 / 13'), hp('12 / 13'))).toEqual({ value: hp('8 / 13'), clash: false })
  // The most changed as well: that is somebody's edit, kept and told as before.
  expect(mergeFields(hp('22 / 22'), hp('10 / 22'), hp('30 / 30')).clash).toBe(true)
  const secret = (value: string) => [{ key: 'HP', value, gm: true }]
  expect(mergeFields(secret('22 / 22'), secret('10 / 22'), secret('17 / 22')).clash).toBe(true)
})
