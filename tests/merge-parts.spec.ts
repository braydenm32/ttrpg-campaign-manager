import { test, expect } from '@playwright/test'
import { mergeLines } from '../src/cloud/mergeLines'
import { told } from '../src/cloud/mergeLectern'
import { mergeGmScreen, mergeList, whoSees } from '../src/cloud/mergeParts'
import { mergeRows } from '../src/cloud/mergeRows'
import { liftTurn } from '../src/pictureLayerList'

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

test('one picture layer changed on both devices merges part by part: GM only on one and renamed on the other is both, and who sees it is told', () => {
  type L = { id: string; name: string; imageId: string; players?: true; off?: true; opacity?: number }
  const shown: L = { id: 'key', name: 'Key', imageId: 'a', players: true }
  const hidden: L = { id: 'key', name: 'Key', imageId: 'a' }
  /** The layer after a merge both ways round (they must agree), and what the GM is told. */
  const merge = (b: L | undefined, m: L | undefined, t: L | undefined) => {
    const world = (l: L | undefined) => ({ ...base, ...(l ? { pictureLayers: { m1: [l] } } : {}) })
    const [one, other] = [
      [m, t],
      [t, m],
    ].map(([x, y]) => {
      const say = told()
      const { value, clash } = mergeGmScreen(world(b), world(x), world(y), say) as { value: { pictureLayers?: { m1?: L[] } }; clash: boolean }
      return { layer: value.pictureLayers?.m1?.[0], clash, said: [...say.layers.values()] }
    })
    expect(one.layer?.players).toBe(other.layer?.players)
    expect(one.said.map((x) => x.players)).toEqual(other.said.map((x) => x.players))
    return one
  }
  // The secret is never brought back by the other device's new name, order or paleness.
  expect(merge(shown, hidden, { ...shown, name: 'Cellar key' })).toEqual({ layer: { ...hidden, name: 'Cellar key' }, clash: false, said: [{ mapId: 'm1', name: 'Cellar key', players: false }] })
  expect(merge(shown, { ...shown, opacity: 0.5 }, hidden).layer).toEqual({ ...hidden, opacity: 0.5 })
  // One shown on one device, through its review, and renamed on the other is shown, and told.
  expect(merge(hidden, shown, { ...hidden, name: 'Roof' })).toEqual({ layer: { ...shown, name: 'Roof' }, clash: false, said: [{ mapId: 'm1', name: 'Roof', players: true }] })
  // Nothing says who came later: GM only wins.
  expect(merge(shown, undefined, { ...shown, name: 'Cellar key' })).toMatchObject({ layer: { ...hidden, name: 'Cellar key' }, said: [{ players: false }] })
  expect(merge(undefined, hidden, shown)).toMatchObject({ layer: hidden, said: [{ players: false }] })
  // The same part changed on both, and nothing about who sees it: this device's, and no note about players.
  expect(merge(shown, { ...shown, name: 'One' }, { ...shown, name: 'Two' })).toEqual({ layer: { ...shown, name: 'One' }, clash: true, said: [] })
})

test('whether players can lift a layer merges part by part too: never on one that is GM only after the merge, and not where nothing says which came later', () => {
  type L = { id: string; name: string; imageId: string; players?: true; lift?: true }
  const gm: L = { id: 'roof', name: 'Roof', imageId: 'a' }
  const plain: L = { ...gm, players: true }
  const lift: L = { ...plain, lift: true }
  /** The layer after a merge, the same both ways round. */
  const merge = (b: L | undefined, m: L | undefined, t: L | undefined) => {
    const world = (l: L | undefined) => ({ ...base, ...(l ? { pictureLayers: { m1: [l] } } : {}) })
    const both = [[m, t], [t, m]].map(([x, y]) => (mergeGmScreen(world(b), world(x), world(y)).value as { pictureLayers?: { m1?: L[] } }).pictureLayers?.m1?.[0])
    expect(both[0]).toEqual(both[1])
    return both[0]
  }
  // Ticked on one, renamed on the other: players would read a name nobody was asked about, so not liftable. Ticked on one and moved or paler on the other: both.
  expect(merge(plain, lift, { ...plain, name: 'Lair of the vampire Vex' })).toEqual({ ...plain, name: 'Lair of the vampire Vex' })
  expect(merge(plain, lift, { ...plain, opacity: 0.5 } as L)).toEqual({ ...lift, opacity: 0.5 })
  // Liftable already, and renamed (the app asks then): under its new name. Ticked and renamed on the same device, or the same new name on both: looked over.
  expect(merge(lift, lift, { ...lift, name: 'Mill roof' })).toEqual({ ...lift, name: 'Mill roof' })
  expect(merge(plain, { ...lift, name: 'Mill roof' }, plain)).toEqual({ ...lift, name: 'Mill roof' })
  expect(merge(plain, { ...lift, name: 'Mill roof' }, { ...plain, name: 'Mill roof' })).toEqual({ ...lift, name: 'Mill roof' })
  // Unticked on one, renamed on the other: off.
  expect(merge(lift, plain, { ...lift, name: 'Mill roof' })).toEqual({ ...plain, name: 'Mill roof' })
  // Ticked on one while the other made it GM only: GM only, and nothing to lift.
  expect(merge(plain, lift, gm)).toEqual(gm)
  expect(merge(lift, { ...lift, name: 'Mill roof' }, gm)).toEqual({ ...gm, name: 'Mill roof' })
  // Nothing says which came later: not liftable.
  expect(merge(undefined, lift, plain)).toEqual(plain)
  expect(merge(undefined, lift, lift)).toEqual(lift)
  expect(merge(lift, undefined, { ...lift, name: 'Mill roof' })).toEqual({ ...gm, name: 'Mill roof' })

  // Sent over by a device that hadn't seen it taken back: off still, unless that one ticked it since.
  type G = { pictureLayers: { m1: L[] }; pictureTurns?: Record<string, { n: number; players: boolean }> }
  const g = (l: L, n?: number, on = false): G => ({ pictureLayers: { m1: [l] }, ...(n ? { pictureTurns: { [liftTurn('roof')]: { n, players: on } } } : {}) })
  const after = (mine: G, theirs: G) => (whoSees(mine, theirs, theirs, told()) as G).pictureLayers.m1[0]
  expect(after(g(plain, 1), g({ ...lift, name: 'Mill roof' }))).toEqual({ ...plain, name: 'Mill roof' })
  expect(after(g(plain, 1), g(lift, 2, true))).toEqual(lift)
  // (ticked here and sent over by one that hadn't: the safe side, not liftable)
  expect(after(g(lift, 1, true), g(plain))).toEqual(plain)
})

test('two devices that send in the same moment write over each other: a layer made GM only, or deleted, is not shown again by the one that hadn’t seen it', () => {
  type L = { id: string; name: string; imageId: string; players?: true }
  type G = { pictureLayers: { m1: L[] }; pictureTurns?: Record<string, { n: number; players: boolean }> }
  const l = (players?: true, name = 'Key'): L => ({ id: 'key', name, imageId: 'a', ...(players ? { players } : {}) })
  const g = (list: L[], n?: number, players = false): G => ({ pictureLayers: { m1: list }, ...(n ? { pictureTurns: { key: { n, players } } } : {}) })
  /** What this device keeps when the other's world comes down whole, over what was sent from here. */
  const after = (mine: G, theirs: G) => {
    const say = told()
    const out = whoSees(mine, theirs, theirs, say) as G
    return { seen: !!out.pictureLayers.m1[0]?.players, name: out.pictureLayers.m1[0]?.name, said: [...say.layers.values()].map((x) => x.players), same: out === theirs }
  }
  // Hidden here, and sent over by a device that only renamed it: hidden, under its new name, and told.
  expect(after(g([l()], 1), g([l(true, 'Cellar key')]))).toEqual({ seen: false, name: 'Cellar key', said: [false], same: false })
  expect(after(g([], 1), g([l(true)])).seen, 'deleted here').toBe(false)
  // Shown again there by somebody who had seen it hidden: shown, and nothing to say.
  expect(after(g([l()], 1), g([l(true)], 2, true))).toMatchObject({ seen: true, said: [], same: true })
  // Shown here, sent over: shown still. As many changes on both, and they differ: GM only.
  expect(after(g([l(true)], 1, true), g([l()]))).toMatchObject({ seen: true, said: [true] })
  expect(after(g([l(true)], 3, true), g([l()], 1))).toMatchObject({ seen: false })
  // Nothing about it here, or nothing came of it: left as it came.
  expect(after(g([l()]), g([l(true)]))).toMatchObject({ seen: true, same: true })
  // The counts merge with no clash, the later one kept.
  expect(mergeGmScreen({ ...base }, { ...base, ...g([l()], 2) }, { ...base, ...g([l()], 1, true) })).toMatchObject({ clash: false, value: { pictureTurns: { key: { n: 2, players: false } } } })
})

test('a map’s fog: a device that only painted the picture again takes the other’s fog, and paints once more; two that changed the fog clash as before', () => {
  const fog = { on: true, shapes: [{ id: 's1', points: [] }], imageId: 'f', renderedFrom: 'p:1:9' }
  const was = { id: 'm', fog }
  const painted = { id: 'm', fog: { ...fog, renderedFrom: 'p:2:9' } }
  const more = { id: 'm', fog: { ...fog, shapes: [...fog.shapes, { id: 's2', points: [] }], renderedFrom: 'p:1:9b' } }
  // (a mark that names no picture, so it is made again from the merged fog before anything is sent)
  expect(mergeRows(was, painted, more, 'maps')).toMatchObject({ merged: { fog: { shapes: more.fog.shapes, renderedFrom: 'merged' } }, clash: false })
  expect(mergeRows(was, more, painted, 'maps')).toMatchObject({ merged: { fog: more.fog }, clash: false })
  expect(mergeRows(was, painted, { id: 'm', fog: { ...fog, renderedFrom: 'p:3:9' } }, 'maps')).toMatchObject({ merged: { fog: { ...fog, renderedFrom: 'merged' } }, clash: false })
  expect(mergeRows(was, { id: 'm', fog: { ...fog, on: false } }, more, 'maps')).toMatchObject({ merged: { fog: { on: false } }, clash: true, clashed: ['fog'] })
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
