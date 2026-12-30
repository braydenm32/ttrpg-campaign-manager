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
  const ab = mergeLectern(from, a, b).value as LecternState
  const ba = mergeLectern(from, b, a).value as LecternState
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
  const down = both(edit((l) => void (l.combat.activeId = 'orc')), edit((l) => void Object.assign(one(l, 'orc'), { hp: 0, defeated: true })))
  expect(down.combat).toMatchObject({ round: 1, activeId: 'varra' })
})

test('somebody added on each device: both are in; End fight on one ends it, whatever was pressed on the other', () => {
  const added = both(edit((l) => void l.combat.combatants.push(f('wolf', 5, 11))), edit((l) => void l.combat.combatants.push(f('bear', 6, 34))))
  expect(added.combat.combatants.map((c) => c.id).sort()).toEqual(['bear', 'goblin', 'orc', 'varra', 'wolf'])
  const over = both(edit((l) => void (l.combat = { round: 0, combatants: [] })), edit((l) => void (one(l, 'orc').hp = 1)))
  expect(over.combat).toEqual({ round: 0, combatants: [] })
  // And the next fight, begun straight after, is the one that stands.
  const next = both(edit((l) => void (l.combat = { round: 0, combatants: [f('ghoul', null, 22)] })), edit((l) => void (l.combat.activeId = 'orc')))
  expect(next.combat.combatants.map((c) => c.id)).toEqual(['ghoul'])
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
  expect([...got.presentIds].sort()).toEqual(['b', 'c'])
  expect(got.rolls).toHaveLength(1)
  expect(got.timers).toHaveLength(1)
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
