import { test, expect } from '@playwright/test'
import { mergeLines } from '../src/cloud/mergeLines'
import { mergeGmScreen, mergeList } from '../src/cloud/mergeParts'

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

test('a map’s picture layers merge layer by layer: one added there and one hidden from players here both stand', () => {
  const roof = { id: 'roof', name: 'Roof', imageId: 'a', players: true }
  const was = { ...base, pictureLayers: { m1: [roof] } }
  const mine = { ...was, pictureLayers: { m1: [{ id: 'roof', name: 'Roof', imageId: 'a' }] } }
  const theirs = { ...was, pictureLayers: { m1: [{ id: 'key', name: 'Key', imageId: 'b' }, roof], m2: [{ id: 'snow', name: 'Snow', imageId: 'c' }] } }
  const { value, clash } = mergeGmScreen(was, mine, theirs) as { value: typeof theirs; clash: boolean }
  expect(clash).toBe(false)
  expect(value.pictureLayers.m1.find((l) => l.id === 'roof')).toEqual({ id: 'roof', name: 'Roof', imageId: 'a' })
  expect(value.pictureLayers.m1.map((l) => l.id).sort()).toEqual(['key', 'roof'])
  expect(value.pictureLayers.m2).toHaveLength(1)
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

test('What happened written on two devices keeps every line of both, and only the same line reworded twice is a clash', () => {
  const was = '- 19:02 They reached the mill\n- 19:40 The door was locked'
  // Added on both: by the clock when every new line starts with its time.
  expect(mergeLines(was, `${was}\n- 20:10 Wren picked it`, `${was}\n- 20:05 A dog barked\n- 20:30 Silas fell`)).toBe(`${was}\n- 20:05 A dog barked\n- 20:10 Wren picked it\n- 20:30 Silas fell`)
  // The first words of the night on both, and plain lines: this device's first.
  expect(mergeLines('', 'We began', 'It rained')).toBe('We began\nIt rained')
  // A line still being typed when the other device's note came in, a line taken out, one put in the middle.
  expect(mergeLines(`${was}\nThe d`, `${was}\nThe dog bit Silas`, `${was}\nThe d\n- 20:05 Rain`)).toBe(`${was}\nThe dog bit Silas\n- 20:05 Rain`)
  expect(mergeLines('a\nb\nc', 'a\nc', 'a\nb\nx\nc')).toBe('a\nx\nc')
  // The same line on both (one device had already merged) is there once.
  expect(mergeLines(was, `${was}\none\ntwo`, `${was}\ntwo\none`)?.split('\n').sort()).toEqual([...was.split('\n'), 'one', 'two'].sort())
  // The same line in two different wordings: not guessed at.
  expect(mergeLines(was, was.replace('locked', 'barred'), was.replace('locked', 'open'))).toBeUndefined()
  // Every line either device added is always there.
  let seed = 7
  const roll = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  for (let round = 0; round < 300; round++) {
    const base = Array.from({ length: roll(6) }, (_, i) => `line ${i % 4}`)
    const add = (who: string) => {
      const lines = [...base]
      for (let k = 0; k < 1 + roll(4); k++) lines.splice(roll(lines.length + 1), 0, `${who}${k}`)
      return lines
    }
    const [m, t] = [add('m'), add('t')]
    const both = mergeLines(base.join('\n'), m.join('\n'), t.join('\n'))!.split('\n')
    for (const line of [...m, ...t]) expect(both).toContain(line)
    expect(both.length).toBe(m.length + t.length - base.length)
  }
})
