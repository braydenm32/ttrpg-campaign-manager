import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, open, test, mapTool } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { drawn } from './lib/frames'
import { offline } from './lib/playerCopy'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'
import type { FogShape, MapFog, Pin, WorldMap } from '../src/db'
import { pinRevealed } from '../src/fog'
import type { Segment } from '../src/mapLight'
import {
  byHandFog,
  eyeTokens,
  eyeAt,
  groundOf,
  indexWalls,
  isFoe,
  latticeOf,
  MOST_RECTS,
  nextSeen,
  ownLeftOver,
  ownView,
  partyFog,
  partyView,
  seenCells,
  seenShapes,
  sightOf,
  tokenSpots,
  uncoveringOf,
  viewFrom,
  wholeMap,
  withoutOwn,
  type Eye,
  type Lattice,
  type View,
} from '../src/mapSight'
import {
  BY_MOST,
  coverFor,
  coveredHexes,
  eyesOfPlayer,
  forPhone,
  fromRuns,
  gatherOwn,
  latticeFits,
  latticeOut,
  lookOwn,
  MOST_EYES,
  MOST_FOES,
  MOST_PARTS,
  OTHERS,
  ownAfterJoin,
  ownAfterPart,
  ownAfterRules,
  ownMessage,
  ownOf,
  ownParts,
  ownSender,
  playsOf,
  readOwnPart,
  type EyeSight,
  type OwnKept,
  type OwnOut,
  type OwnPart,
  type SentPin,
} from '../src/ownView'
import { readRules, rulesOut } from '../src/tokenMoves'

/**
 * Each their own (round 4, part 2), the sums alone: what each character has seen of its own beside the
 * party's seen cells, what each player's phone covers, the live message (what is in it and what never
 * is, in parts, read with care), and whose eyes a player's are.
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

type XY = [number, number]
const H = 700

/** A 10 × 10 squares map (70 px a square: cells are half squares, 35 px). */
const squares = (id: string, more: Partial<WorldMap> = {}) => ({ id, worldId: 'w', name: id, imageId: 'i', width: 700, height: H, visibility: 'players', createdAt: 1, grid: { size: 70, x: 0, y: 0, lines: true }, ...more }) as WorldMap
/** A picture point as a map point [y up, x]. */
const pt = ([x, y]: XY, h = H): XY => [h - y, x]
/** A rectangle of picture points as a hand-made fog shape. */
const rect = (id: string, mode: FogShape['mode'], x0: number, y0: number, x1: number, y1: number, h = H): FogShape => ({ id, mode, points: [pt([x0, y0], h), pt([x1, y0], h), pt([x1, y1], h), pt([x0, y1], h)] })
const token = (id: string, side: 'pc' | 'ally' | 'foe', at: XY, more: Partial<Pin> = {}) => ({ id, kind: 'point', position: pt(at), visibility: 'players', token: { side }, ...more }) as Pin & { position: XY }

/** Three rooms: a wall across y 350, and one down x 350 below it. Top: room T; bottom left: L; bottom right: R. */
const THREE: Segment[] = [
  [0, 350, 700, 350],
  [350, 350, 350, 700],
]
const roomOf = (x: number, y: number) => (y < 350 ? 'T' : x < 350 ? 'L' : 'R')

/** What each eye sees on its own (as sightNow keeps it), on a map with these walls. */
const eachOf = (map: WorldMap, walls: Segment[], eyes: (Pin & { position: XY })[]): EyeSight[] =>
  eyes.map((p) => ({ id: p.id, sees: sightOf([eyeAt(p, map.height, 0, groundOf(map, p))], walls, wholeMap(map)) }))
const partyOf = (each: EyeSight[]) => (x: number, y: number) => each.some((e) => e.sees(x, y))

/** A cell key's middle, on the half-square cells of a squares map. */
const middle = (k: string): XY => {
  const [c, r] = k.split(',').map(Number)
  return [c * 35 + 17.5, r * 35 + 17.5]
}
const sorted = (s: Iterable<string>) => [...s].sort()
const allCells = (L: Lattice) => {
  const out: string[] = []
  if (L.kind !== 'grid') return out
  for (let r = L.r0; r <= L.r1; r++) for (let c = L.c0; c <= L.c1; c++) out.push(`${c},${r}`)
  return out
}

/** The message as a phone puts it together: built, cut in parts, each read with care, gathered. */
const throughTheAir = (fog: MapFog, L: Lattice, sent: SentPin[], each?: EyeSight[], map?: WorldMap, who?: Parameters<typeof ownMessage>[4]) => {
  const out = ownMessage(fog, L, sent, each && map ? { each, spots: (p) => tokenSpots(map, p) } : undefined, who)
  const parts = out ? ownParts(out, { id: 'msg-1', asset: 'pic', show: 'show-1' }) : []
  const heard = gatherOwn(JSON.parse(JSON.stringify(parts)).map(readOwnPart).filter(Boolean) as OwnPart[])
  return { out, parts, heard }
}
/** The cells a phone covers, as keys. */
const coveredKeys = (cover: ReturnType<typeof coverFor>) => {
  if (!cover || cover.lat.k !== 'g') return []
  const cols = cover.lat.c1 - cover.lat.c0 + 1
  const out: string[] = []
  cover.mask.forEach((v, i) => v === 1 && out.push(`${cover.lat.c0 + (i % cols)},${cover.lat.r0 + Math.floor(i / cols)}`))
  return out.sort()
}

test('two eyes either side of a wall: each one’s own cells are what it sees, and the party’s seen cells are their union', () => {
  const map = squares('own-two')
  const L = latticeOf(map)
  const walls: Segment[] = [[0, 350, 700, 350]]
  const a = token('a', 'pc', [175, 525])
  const b = token('b', 'pc', [175, 175])
  const each = eachOf(map, walls, [a, b])
  const fog: MapFog = { on: true, shapes: [], uncover: 'party', each: true }
  const r = lookOwn(fog, L, each, true)
  expect(r.changed).toBe(true)
  expect(r.shapes).toBeDefined()
  const own = ownOf(r.own, L)
  const seesA = allCells(L).filter((k) => each[0].sees(...middle(k)))
  const seesB = allCells(L).filter((k) => each[1].sees(...middle(k)))
  expect(seesA.length).toBeGreaterThan(50)
  expect(seesB.length).toBeGreaterThan(50)
  // each one's own is exactly what it sees; the wall keeps them apart; the party's is the union
  expect(sorted(own.get('a')!)).toEqual(sorted(seesA))
  expect(sorted(own.get('b')!)).toEqual(sorted(seesB))
  expect(seesA.every((k) => middle(k)[1] > 350)).toBe(true)
  expect(seesB.every((k) => middle(k)[1] < 350)).toBe(true)
  expect(sorted(seenCells(r.shapes!, L))).toEqual(sorted(new Set([...seesA, ...seesB])))
  // the same seen cells as Party's view would write
  expect(r.shapes).toEqual(nextSeen([], L, partyOf(each)))
  // looked at again with nothing new: nothing to write
  const again = lookOwn({ ...fog, shapes: r.shapes!, own: r.own }, L, each, true)
  expect([again.shapes, again.changed]).toEqual([undefined, false])
})

test('switched on, nothing is covered for anyone; once each has moved, each one’s cover is exactly what the other saw and they didn’t', () => {
  const map = squares('own-switch')
  const L = latticeOf(map)
  // Both in the bottom right room; switched on with the fog off, as setUncover does it (the switch's own look keeps no one's own).
  let a = token('a', 'pc', [455, 525], { entityId: 'wren' })
  let b = token('b', 'pc', [595, 595], { entityId: 'bram' })
  const fog0 = partyFog(undefined, 'own')
  const shapes0 = nextSeen(fog0.shapes, L, partyOf(eachOf(map, THREE, [a, b])))!
  let fog: MapFog = { ...fog0, shapes: shapes0 }
  expect(fog.own).toBeUndefined()
  const sam = { uid: 'u-sam', plays: new Set(['wren']) }
  const ash = { uid: 'u-ash', plays: new Set(['bram']) }
  let { heard } = throughTheAir(fog, L, [a, b])
  expect(heard).toBeDefined()
  expect(forPhone(heard, [a, b], [], sam).cover).toBeUndefined()
  expect(forPhone(heard, [a, b], [], ash).cover).toBeUndefined()
  // A while later in the same room: nothing new for anyone, nothing covered.
  let r = lookOwn(fog, L, eachOf(map, THREE, [a, b]), true)
  expect([r.shapes, r.own, r.changed]).toEqual([undefined, undefined, false])

  // Wren goes into the bottom left room, Bram into the top one (the GM drags them anywhere).
  a = { ...a, position: pt([175, 525]) }
  b = { ...b, position: pt([455, 175]) }
  const each = eachOf(map, THREE, [a, b])
  r = lookOwn(fog, L, each, true)
  fog = { ...fog, shapes: r.shapes!, own: r.own }
  const own = ownOf(fog.own, L)
  expect([...own.get('a')!].every((k) => roomOf(...middle(k)) === 'L')).toBe(true)
  expect([...own.get('b')!].every((k) => roomOf(...middle(k)) === 'T')).toBe(true)
  ;({ heard } = throughTheAir(fog, L, [a, b]))
  const samSees = forPhone(heard, [a, b], [], sam)
  const ashSees = forPhone(heard, [a, b], [], ash)
  expect(samSees.mine).toEqual(['a'])
  // Sam's phone covers exactly what Bram saw and Wren didn't, and the other way round
  expect(coveredKeys(samSees.cover)).toEqual(sorted([...own.get('b')!].filter((k) => !own.get('a')!.has(k))))
  expect(coveredKeys(ashSees.cover)).toEqual(sorted([...own.get('a')!].filter((k) => !own.get('b')!.has(k))))
  expect(coveredKeys(samSees.cover).every((k) => roomOf(...middle(k)) === 'T')).toBe(true)
  // the room they both saw at the switch is everyone's: in nobody's cover
  expect(coveredKeys(samSees.cover).concat(coveredKeys(ashSees.cover)).some((k) => roomOf(...middle(k)) === 'R')).toBe(false)
  // both tokens are on both phones (36a)
  expect(samSees.pins.map((p) => p.id)).toEqual(['a', 'b'])
  expect(ashSees.pins.map((p) => p.id)).toEqual(['a', 'b'])

  // Wren walks back through to where Bram is (the GM drags her): what Bram saw becomes hers too, and her cover goes.
  a = { ...a, position: pt([525, 175]) }
  r = lookOwn(fog, L, eachOf(map, THREE, [a, b]), true)
  fog = { ...fog, shapes: r.shapes ?? fog.shapes, own: r.own }
  ;({ heard } = throughTheAir(fog, L, [a, b]))
  expect(coveredKeys(forPhone(heard, [a, b], [], sam).cover)).toEqual([])
  // Bram's phone still covers the room only Wren saw
  expect(coveredKeys(forPhone(heard, [a, b], [], ash).cover).every((k) => roomOf(...middle(k)) === 'L')).toBe(true)
  expect(coveredKeys(forPhone(heard, [a, b], [], ash).cover).length).toBeGreaterThan(0)
})

test('a hand reveal makes ground everyone’s, a hand cover forgets it for everyone, and a token gone (or no longer an eye) drops what it had seen', () => {
  const map = squares('own-hand')
  const L = latticeOf(map)
  const a = token('a', 'pc', [175, 525], { entityId: 'wren' })
  const b = token('b', 'pc', [455, 175], { entityId: 'bram' })
  const each = eachOf(map, THREE, [a, b])
  let r = lookOwn({ on: true, shapes: [], uncover: 'party', each: true }, L, each, true)
  let fog: MapFog = { on: true, uncover: 'party', each: true, shapes: r.shapes!, own: r.own }
  const sam = { uid: 'u-sam', plays: new Set(['wren']) }
  const samCover = () => coveredKeys(forPhone(throughTheAir(fog, L, [a, b]).heard, [a, b], [], sam).cover)
  const before = samCover()
  expect(before.some((k) => middle(k)[0] < 245)).toBe(true)

  // The GM uncovers the top room's left part by hand (after the seen cells, as a new shape goes): everyone's now.
  fog = { ...fog, shapes: [...fog.shapes, rect('hand-open', 'reveal', 0, 0, 245, 350)] }
  r = lookOwn(fog, L, each, false)
  expect(r.changed).toBe(true)
  fog = { ...fog, own: r.own }
  expect([...ownOf(fog.own, L).get('b')!].some((k) => middle(k)[0] < 245)).toBe(false)
  expect(samCover()).toEqual(before.filter((k) => middle(k)[0] > 245))
  // (and before the seen cells too: a shape the GM made before the switch that Bram then saw counts as everyone's)
  const early = lookOwn({ on: true, uncover: 'party', each: true, shapes: [rect('hand-early', 'reveal', 455, 0, 700, 350)] }, L, each, true)
  expect([...ownOf(early.own, L).get('b')!].some((k) => middle(k)[0] > 455)).toBe(false)

  // A hand cover over part of Wren's room: forgotten for everyone (covered for all), not in anyone's cover.
  fog = { ...fog, shapes: [...fog.shapes, rect('hand-cover', 'hide', 0, 350, 175, 700)] }
  r = lookOwn(fog, L, each, false)
  fog = { ...fog, own: r.own }
  expect([...ownOf(fog.own, L).get('a')!].some((k) => middle(k)[0] < 175)).toBe(false)
  const ashCover = coveredKeys(forPhone(throughTheAir(fog, L, [a, b]).heard, [a, b], [], { uid: 'u-ash', plays: new Set(['bram']) }).cover)
  expect(ashCover.length).toBeGreaterThan(0)
  expect(ashCover.some((k) => middle(k)[0] < 175)).toBe(false)
  // ...until Wren sees there again (the sight changed): hers again, and new for the party
  r = lookOwn(fog, L, eachOf(map, THREE, [{ ...a, position: pt([140, 560]) }, b]), true)
  expect(r.shapes).toBeDefined()
  expect([...ownOf(r.own, L).get('a')!].some((k) => middle(k)[0] < 175)).toBe(true)

  // Bram's token gone from the map (or no longer a character's: not among the map's characters' tokens): his entry goes; what only he saw is everyone's now.
  r = lookOwn(fog, L, eachOf(map, THREE, [a]), false, ['a'])
  expect(ownOf(r.own, L).has('b')).toBe(false)
  expect(coveredKeys(forPhone(throughTheAir({ ...fog, own: r.own }, L, [a]).heard, [a], [], sam).cover)).toEqual([])
  // nobody left with anything of their own: nothing kept at all
  expect(lookOwn(fog, L, [], false).own).toBeUndefined()
})

test('a character’s token hidden for a while keeps what it saw (it doesn’t grow), its cells stay covered for the others under one word that names no one, and shown again everything is as before', () => {
  const map = squares('own-hidden')
  const L = latticeOf(map)
  const a = token('a', 'pc', [175, 525], { entityId: 'wren' })
  const b = token('b', 'pc', [455, 175], { entityId: 'bram' })
  let r = lookOwn({ on: true, shapes: [], uncover: 'party', each: true }, L, eachOf(map, THREE, [a, b]), true, ['a', 'b'])
  let fog: MapFog = { on: true, uncover: 'party', each: true, shapes: r.shapes!, own: r.own }
  const before = ownOf(fog.own, L)
  const sam = { uid: 'u-sam', plays: new Set(['wren']) }
  const ash = { uid: 'u-ash', plays: new Set(['bram']) }
  const samCover0 = coveredKeys(forPhone(throughTheAir(fog, L, [a, b]).heard, [a, b], [], sam).cover)
  expect(samCover0.length).toBeGreaterThan(0)
  expect(samCover0.every((k) => roomOf(...middle(k)) === 'T')).toBe(true)

  // The GM hides Bram's token (not an eye now, not sent to players), and Wren moves about her room meanwhile.
  const hidden = { ...b, visibility: 'gm' } as typeof b
  const a2 = { ...a, position: pt([315, 525]) }
  r = lookOwn(fog, L, eachOf(map, THREE, [a2]), true, eyeTokens([a2, hidden]).map((p) => p.id))
  fog = { ...fog, shapes: r.shapes ?? fog.shapes, own: r.own }
  // Bram's own stays exactly as it was (it doesn't grow while hidden), Wren's only grows
  expect(sorted(ownOf(fog.own, L).get('b')!)).toEqual(sorted(before.get('b')!))
  expect([...before.get('a')!].every((k) => ownOf(fog.own, L).get('a')!.has(k))).toBe(true)
  // What players get: Wren's token only; Bram's cells all together under OTHERS, never his id
  const { out, parts, heard } = throughTheAir(fog, L, [a2])
  expect(out!.eyes.map(([id]) => id)).toEqual(['a', OTHERS])
  expect(JSON.stringify(parts)).not.toContain('"b"')
  // Sam's phone keeps the top room covered all the while; Ash's (his character off the map for now) covers nothing (35a)
  expect(coveredKeys(forPhone(heard, [a2], [], sam).cover)).toEqual(samCover0)
  expect(forPhone(heard, [a2], [], ash).cover).toBeUndefined()
  // a third character's player (Kim's Tam, in the right room) is covered over both: the room Wren saw and the one only Bram did
  const c = token('c', 'pc', [595, 595], { entityId: 'tam' })
  r = lookOwn(fog, L, eachOf(map, THREE, [a2, c]), true, ['a', 'b', 'c'])
  const withTam = { ...fog, shapes: r.shapes ?? fog.shapes, own: r.own }
  const kim = coveredKeys(forPhone(throughTheAir(withTam, L, [a2, c]).heard, [a2, c], [], { uid: 'u-kim', plays: new Set(['tam']) }).cover)
  expect(kim.some((k) => roomOf(...middle(k)) === 'T')).toBe(true)
  expect(kim.some((k) => roomOf(...middle(k)) === 'L')).toBe(true)

  // Shown again where it stood: everything as before
  r = lookOwn(fog, L, eachOf(map, THREE, [a2, b]), true, ['a', 'b'])
  fog = { ...fog, shapes: r.shapes ?? fog.shapes, own: r.own }
  expect(sorted(ownOf(fog.own, L).get('b')!)).toEqual(sorted(before.get('b')!))
  const back = throughTheAir(fog, L, [a2, b])
  expect(back.out!.eyes.map(([id]) => id)).toEqual(['a', 'b'])
  expect(coveredKeys(forPhone(back.heard, [a2, b], [], sam).cover)).toEqual(samCover0)
  expect(coveredKeys(forPhone(back.heard, [a2, b], [], ash).cover).every((k) => roomOf(...middle(k)) === 'L')).toBe(true)

  // A hand cover and a hand reveal prune a kept entry as they prune a live one
  const covered = lookOwn({ ...fog, shapes: [...fog.shapes, rect('hand-cover', 'hide', 350, 0, 700, 350)] }, L, eachOf(map, THREE, [a2]), false, ['a', 'b'])
  expect([...(ownOf(covered.own, L).get('b') ?? [])].some((k) => middle(k)[0] > 350)).toBe(false)
  const opened = lookOwn({ ...fog, shapes: [...fog.shapes, rect('hand-open', 'reveal', 0, 0, 455, 350)] }, L, eachOf(map, THREE, [a2]), false, ['a', 'b'])
  expect([...(ownOf(opened.own, L).get('b') ?? [])].some((k) => middle(k)[0] < 455)).toBe(false)
  // taken off the map (or moved to another map, or no longer a character's): its entry goes
  expect(ownOf(lookOwn(fog, L, eachOf(map, THREE, [a2]), false, ['a']).own, L).has('b')).toBe(false)
})

test('the squares moved or resized: each one’s cells carry over by their middles, never past what the party has seen; hexes start afresh', () => {
  const map = squares('own-moved')
  const L = latticeOf(map)
  const a = token('a', 'pc', [175, 525])
  const b = token('b', 'pc', [455, 175])
  const each = eachOf(map, THREE, [a, b])
  const r = lookOwn({ on: true, shapes: [], uncover: 'party', each: true }, L, each, true)
  const fog: MapFog = { on: true, uncover: 'party', each: true, shapes: r.shapes!, own: r.own }
  const before = ownOf(fog.own, L)
  // The squares moved 10 px right: each cell of the new squares is a character's when its middle was in one of theirs
  const moved = squares('own-moved', { grid: { size: 70, x: 10, y: 0, lines: true } })
  const L2 = latticeOf(moved)
  const carried = ownOf(fog.own, L2)
  expect(carried.get('a')!.size).toBeGreaterThan(0)
  const inOld = (id: string, x: number, y: number) => before.get(id)!.has(`${Math.floor(x / 35)},${Math.floor(y / 35)}`)
  for (const id of ['a', 'b'])
    for (const k of carried.get(id)!) {
      const [c, rr] = k.split(',').map(Number)
      expect(inOld(id, 10 + (c + 0.5) * 35, (rr + 0.5) * 35)).toBe(true)
    }
  // ...and the look then keeps only what the party's seen cells hold (in the new squares)
  const look = lookOwn(fog, L2, eachOf(moved, THREE, [a, b]), false, ['a', 'b'])
  const seen = seenCells(fog.shapes, L2)
  for (const cells of ownOf(look.own, L2).values()) expect([...cells].every((k) => seen.has(k))).toBe(true)
  expect(look.changed).toBe(true)
  expect(look.own!.lattice).not.toBe(fog.own!.lattice)
  // squares of another size (the map resized wider: the same cells' middles)
  expect(ownOf(fog.own, latticeOf(squares('own-moved', { width: 1400 }))).get('a')?.size).toBe(before.get('a')!.size)
  // hexes: nothing carries over
  const hexMap = { ...squares('own-moved'), grid: undefined, hexes: { size: 40, x: 40, y: 40, pointy: false, lines: true, numbers: false } } as WorldMap
  expect(ownOf(fog.own, latticeOf(hexMap)).size).toBe(0)
  // rubbish kept as the lattice: nothing
  expect(ownOf({ ...fog.own, lattice: '{"k":"g","step":"x"}' }, L2).size).toBe(0)
  expect(ownOf({ ...fog.own, lattice: 'not json' }, L2).size).toBe(0)
})

// The rules of the version before this one (72b5290), copied as they were, to show what a GM's tab
// still on it makes of a map in Each their own: src/mapSight.ts `partyView` and `byHandFog`, the in-use
// branch of `partyFog`, src/partySight.ts `watched` and the turn `once` takes for a map not in Party's
// view (`letListedGo`: every listed foe shown again, the fog By hand), and src/cloud/pictureHold.ts
// `partyPictures`'s test.
const old = {
  partyView: (map: { fog?: MapFog }) => !!map?.fog?.on && map.fog.uncover === 'party',
  byHandFog: (fog: MapFog) => {
    const { uncover: _u, unseen: _s, ...rest } = fog
    return rest
  },
  partyFogInUse: (fog: MapFog): MapFog => ({ ...fog, uncover: 'party' }),
  watched: (map: { fog?: MapFog }) => old.partyView(map) || (Array.isArray(map?.fog?.unseen) && map.fog.unseen.length > 0),
  letsListedGo: (map: { fog?: MapFog }) => !!map.fog && old.watched(map) && !old.partyView(map),
  holdsPicture: (fog: { on?: unknown; uncover?: unknown; imageId?: unknown } | undefined) => !!fog?.on && fog.uncover === 'party' && typeof fog.imageId === 'string',
}

test('a GM tab still on the version before reads a map in Each their own as Party’s view (its foes stay out of sight); Each their own counts only on a Party’s view map with its fog on', () => {
  const map = squares('own-old')
  const L = latticeOf(map)
  const a = token('a', 'pc', [175, 525])
  const b = token('b', 'pc', [455, 175])
  const fog0 = partyFog({ on: true, shapes: [rect('hand', 'reveal', 0, 0, 100, 100)], unseen: ['f'] }, 'own')
  expect([fog0.uncover, fog0.each, fog0.own]).toEqual(['party', true, undefined])
  const r = lookOwn(fog0, L, eachOf(map, THREE, [a, b]), true, ['a', 'b'])
  const fog: MapFog = { ...fog0, shapes: r.shapes!, own: r.own, imageId: 'pic' }
  expect(ownView({ fog })).toBe(true)
  expect(uncoveringOf({ fog })).toBe('own')
  // the old rules: Party's view, watched, never let go of its listed foes, its picture held back like any Party's view map's
  expect(old.partyView({ fog })).toBe(true)
  expect(old.watched({ fog })).toBe(true)
  expect(old.letsListedGo({ fog })).toBe(false)
  expect(old.holdsPicture(fog)).toBe(true)
  // what it writes keeps the rest of the fog as it was (it spreads it): `each` and `own` stay
  const oldLook: MapFog = { ...fog, shapes: [...fog.shapes, rect('seen:old', 'reveal', 600, 600, 700, 700)] }
  expect(ownView({ fog: oldLook })).toBe(true)
  expect(oldLook.own).toEqual(fog.own)
  // ...and a cell it added that is in nobody's set is everyone's: the next look here leaves it so
  const next = lookOwn(oldLook, L, eachOf(map, THREE, [a, b]), true, ['a', 'b'])
  expect([...ownOf(next.own, L).values()].some((cells) => cells.has('19,19'))).toBe(false)

  // By hand from the old tab: `each` and `own` are left behind on a By hand map. They count for nothing...
  const byHandOld = old.byHandFog(fog)
  expect([byHandOld.each, !!byHandOld.own]).toEqual([true, true])
  expect(ownView({ fog: byHandOld })).toBe(false)
  expect(partyView({ fog: byHandOld })).toBe(false)
  expect(uncoveringOf({ fog: byHandOld })).toBe('hand')
  expect(ownMessage(byHandOld, L, [a, b])).toBeUndefined()
  // ...and the next look on a device on this version tidies them away (ownLeftOver, withoutOwn)
  expect(ownLeftOver({ fog: byHandOld })).toBe(true)
  expect(withoutOwn(byHandOld)).toEqual(old.byHandFog({ ...fog, each: undefined, own: undefined }))
  expect(Object.keys(withoutOwn(byHandOld))).not.toContain('each')
  // (switched back to Party's view on the old tab before then, it is Each their own again: what each had
  // seen is cut to what is still uncovered by the next look here, and phones only ever cover more)
  expect(ownView({ fog: old.partyFogInUse(byHandOld) })).toBe(true)

  // `each` anywhere but a Party's view map with its fog on is not Each their own
  expect(ownView({ fog: { on: true, shapes: [], each: true } })).toBe(false)
  expect(ownView({ fog: { on: false, shapes: [], uncover: 'party', each: true } })).toBe(false)
  expect(ownView({ fog: { on: true, shapes: [], uncover: 'party' } })).toBe(false)
  expect(ownLeftOver({ fog: { on: false, shapes: [], uncover: 'party', each: true } })).toBe(true)
  expect(ownLeftOver({ fog: { on: true, shapes: [], uncover: 'party' } })).toBe(false)
  expect(ownLeftOver({ fog })).toBe(false)
  // everything here that leaves the mode clears both: By hand, Party's view started afresh
  expect(Object.keys(byHandFog(fog)).filter((k) => ['each', 'own', 'uncover', 'unseen'].includes(k))).toEqual([])
  expect(Object.keys(partyFog(fog, 'party')).filter((k) => ['each', 'own'].includes(k))).toEqual([])
  expect(partyFog(byHandOld, 'own').own).toBeUndefined()
})

test('whole squares past 600 rectangles: a square is uncovered whole when its middle is seen, and its quarters are the own of the eyes that see that middle', () => {
  // 3500 × 3500 with squares of 70 (100 × 100 half squares); one eye that sees a checkerboard of whole
  // squares (far past MOST_RECTS rectangles), but in each only three quarters and the square's own middle
  const map = squares('own-whole', { width: 3500, height: 3500 })
  const L = latticeOf(map)
  if (L.kind !== 'grid' || !L.half) throw new Error('not half squares')
  const checker = (x: number, y: number) => (Math.floor(x / 70) + Math.floor(y / 70)) % 2 === 0
  const sees = (x: number, y: number) => checker(x, y) && !(x % 70 < 30 && y % 70 < 30)
  const blind = (x: number, y: number) => x > 3400 && y > 3400
  const r = lookOwn({ on: true, shapes: [], uncover: 'party', each: true }, L, [{ id: 'a', sees }, { id: 'z', sees: blind }], true)
  expect(r.shapes!.length).toBeGreaterThan(MOST_RECTS / 2)
  const seen = seenCells(r.shapes!, L)
  // the seen cells are whole squares (every quarter of every checkerboard square), as Party's view writes them
  expect(r.shapes).toEqual(nextSeen([], L, (x, y) => sees(x, y) || blind(x, y)))
  expect(r.shapes!.length).toBeGreaterThan(MOST_RECTS)
  // (whole squares: the quarter no eye saw is uncovered with its square)
  expect(seen.has('0,0')).toBe(true)
  expect(seenShapes(seen, L)).toEqual(r.shapes)
  const own = ownOf(r.own, L)
  // every seen cell is someone's own; the quarter no eye saw the middle of is the eye's that saw the square's middle
  const union = new Set([...own.values()].flatMap((c) => [...c]))
  expect(sorted(union)).toEqual(sorted(seen))
  expect(own.get('a')!.has('0,0')).toBe(true)
  expect(sees(17.5, 17.5)).toBe(false)
  // and nobody else's: the eye in the far corner sees only its own corner
  expect([...own.get('z')!].every((k) => k.split(',').map(Number).every((n) => n >= 97))).toBe(true)
  expect(own.get('z')!.has('0,0')).toBe(false)
})

test('a map with hexes: each one’s own is whole hexes, and a phone covers the hexes the other saw, in one path of hex outlines', () => {
  const map = { ...squares('own-hex'), grid: undefined, hexes: { size: 40, x: 40, y: 40, pointy: false, lines: true, numbers: false } } as WorldMap
  const L = latticeOf(map)
  expect(L.kind).toBe('hex')
  const a = token('a', 'pc', [175, 525], { entityId: 'wren' })
  const b = token('b', 'pc', [455, 175], { entityId: 'bram' })
  const each = eachOf(map, THREE, [a, b])
  const r = lookOwn({ on: true, shapes: [], uncover: 'party', each: true }, L, each, true)
  const fog: MapFog = { on: true, uncover: 'party', each: true, shapes: r.shapes!, own: r.own }
  const own = ownOf(fog.own, L)
  if (L.kind !== 'hex') throw new Error('no hexes')
  const mid = (k: string) => L.cells.get(k)!
  expect([...own.get('a')!].every((k) => each[0].sees(...mid(k)))).toBe(true)
  expect([...own.get('b')!].every((k) => each[1].sees(...mid(k)))).toBe(true)
  const { heard, parts } = throughTheAir(fog, L, [a, b])
  expect(parts[0].lat.k).toBe('h')
  const sam = forPhone(heard, [a, b], [], { uid: 'u-sam', plays: new Set(['wren']) })
  const lat = sam.cover!.lat
  if (lat.k !== 'h') throw new Error('not hexes')
  const cols = lat.c1 - lat.c0 + 1
  const covered = [...sam.cover!.mask].flatMap((v, i) => (v === 1 ? [`${lat.c0 + (i % cols)},${lat.r0 + Math.floor(i / cols)}`] : []))
  // exactly the hexes Bram saw and Wren didn't
  expect(sorted(covered)).toEqual(sorted([...own.get('b')!].filter((k) => !own.get('a')!.has(k))))
  // a hex's middle is under the cover; one of Wren's is not
  const [bx, by] = mid(covered[0])
  expect(coveredHexes(lat, sam.cover!.mask)).toHaveLength(covered.length)
  expect(forPhone(heard, [a, b, token('p', 'ally', [1, 1])], [], { uid: 'u-sam', plays: new Set(['wren']) }).pins.map((p) => p.id)).toContain('p')
  const pinUnder = { id: 'under', kind: 'point', position: pt([bx, by]) }
  const pinMine = { id: 'mine', kind: 'point', position: pt(mid([...own.get('a')!][0])) }
  expect(forPhone(heard, [a, b, pinUnder, pinMine], [], { uid: 'u-sam', plays: new Set(['wren']) }).pins.map((p) => p.id)).toEqual(['a', 'b', 'mine'])
})

test('the live message: the cells each character players get has seen, only of uncovered ground, and who sees each shown foe; never a user, a hidden token, a GM-only pin, a foe out of sight or covered ground', () => {
  const map = squares('own-message')
  const L = latticeOf(map)
  // a closet in the top right corner that nobody sees into
  const walls: Segment[] = [...THREE, [560, 0, 560, 140], [560, 140, 700, 140]]
  const a = token('ov-a', 'pc', [175, 525], { entityId: 'wren' })
  const b = token('ov-b', 'pc', [455, 175], { entityId: 'bram' })
  const ghost = token('ov-ghost', 'pc', [175, 455], { entityId: 'ghost', visibility: 'gm' })
  const foe = token('ov-foe', 'foe', [245, 105])
  const lurker = token('ov-lurker', 'foe', [630, 70])
  const ally = token('ov-ally', 'ally', [595, 595])
  const secret = { id: 'ov-secret', kind: 'point', position: pt([105, 105]), visibility: 'gm' } as Pin
  const pins: Pin[] = [a, b, ghost, foe, lurker, ally, secret]
  const eyes = [a, b]
  const each = eachOf(map, walls, eyes)
  const r = lookOwn({ on: true, shapes: [], uncover: 'party', each: true }, L, each, true)
  // (a stale entry for the hidden token, and a made-up cell of covered ground for Wren, as a tampered backup might hold)
  const own = { ...r.own!, eyes: { ...r.own!.eyes, 'ov-ghost': [12, 0, 3], 'ov-a': [...r.own!.eyes['ov-a'], 1, 17, 19] } }
  const fog: MapFog = { on: true, uncover: 'party', each: true, shapes: r.shapes!, own, unseen: ['ov-lurker'] }
  // what players get on the live link, as pinsForPlayers sends it: shown, uncovered, a foe only if seen
  const party = partyOf(each)
  const sent: SentPin[] = pins
    .filter((p) => p.visibility === 'players' && pinRevealed(fog, p))
    .filter((p) => !isFoe(p) || tokenSpots(map, p as Pin & { position: XY }).some(([x, y]) => party(x, y)))
    .map((p) => ({ id: p.id, kind: p.kind, position: p.position, entityId: p.entityId, token: p.token ? { side: p.token.side } : undefined }))
  expect(sent.map((p) => p.id).sort()).toEqual(['ov-a', 'ov-b', 'ov-foe'])
  // who plays whom, as the GM's app knows it (approved claims: Sam plays Wren, Ash Bram, Kim the hidden Ghost); no loans here
  // (a token's borrowers join its `by`: tests/sight-answers.spec.ts)
  const players = new Map([
    ['wren', ['u-sam']],
    ['bram', ['u-ash']],
    ['ghost', ['u-kim']],
  ])
  const pages = new Map(eyeTokens(pins).map((p) => [p.id, p.entityId] as const))
  const { out, parts, heard } = throughTheAir(fog, L, sent, each, map, { players, pages })
  // the eyes players get, and the hidden one's cells (the stale ones a tampered backup gave it) all together under OTHERS
  expect(out!.eyes.map(([id]) => id)).toEqual(['ov-a', 'ov-b', OTHERS])
  expect(out!.foes).toEqual([['ov-foe', ['ov-b']]])
  // each eye's players, and nobody else: not Kim (she plays only the hidden token)
  expect(out!.by).toEqual([
    ['ov-a', ['u-sam']],
    ['ov-b', ['u-ash']],
  ])
  const text = JSON.stringify(parts)
  for (const never of ['u-kim', 'ov-ghost', 'ov-secret', 'ov-lurker', 'ov-ally', 'wren', 'bram', 'ghost', 'wall', 'unseen', 'shapes']) expect(text, never).not.toContain(never)
  // the only user ids in it are each eye's own players, beside that eye
  expect(text.match(/u-[a-z]+/g)!.sort()).toEqual(['u-ash', 'u-sam'])
  // only cells the party has uncovered: none in the closet, none made up
  const seen = seenCells(fog.shapes, L)
  for (const [, runs] of out!.eyes) expect([...fromRuns(runs)].every((k) => seen.has(k))).toBe(true)
  expect([...fromRuns(out!.eyes[0][1])].some((k) => k === '17,1' || k === '18,1' || k === '19,1')).toBe(false)
  expect(seen.has('18,1')).toBe(false)
  // every key of every part is one of the fixed ones
  for (const p of parts) expect(Object.keys(p).sort()).toEqual(['asset', 'by', 'eyes', 'foes', 'id', 'lat', 'of', 'part', 'show'])
  expect(Object.keys(parts[0].lat!).sort()).toEqual(['c0', 'c1', 'h', 'k', 'oy', 'ox', 'r0', 'r1', 'step'].sort())
  // put together on the phone, the same as was sent
  expect(heard!.eyes.get('ov-a')).toEqual(out!.eyes[0][1])
  expect(heard!.foes.get('ov-foe')).toEqual(['ov-b'])
  // Wren's phone: the foe isn't drawn (she doesn't see it), Bram's is; both tokens on both
  const wrenPhone = forPhone(heard, sent, [], { uid: 'u-sam', plays: new Set(['wren']) })
  const bramPhone = forPhone(heard, sent, [], { uid: 'u-ash', plays: new Set(['bram']) })
  expect(wrenPhone.pins.map((p) => p.id)).toEqual(['ov-a', 'ov-b'])
  expect(bramPhone.pins.map((p) => p.id)).toEqual(['ov-a', 'ov-b', 'ov-foe'])
  // a player with no character on the map: everything, no cover (35a)
  const kim = forPhone(heard, sent, [], { uid: 'u-kim', plays: new Set() })
  expect([kim.cover, kim.pins.length]).toEqual([undefined, 3])
  // not in Each their own (Party's view, By hand, the fog off): nothing to say
  expect(ownMessage({ ...fog, each: undefined }, L, sent)).toBeUndefined()
  expect(ownMessage({ ...fog, uncover: undefined }, L, sent)).toBeUndefined()
  expect(ownMessage({ ...fog, on: false }, L, sent)).toBeUndefined()
})

test('a phone: under its cover no pin, region or door badge is drawn, a foe only while one of its own sees it, and the other characters, allies and the party always', () => {
  const map = squares('own-phone')
  const L = latticeOf(map)
  const a = token('a', 'pc', [175, 525], { entityId: 'wren@mfeedc0de' })
  const b = token('b', 'pc', [455, 175], { entityId: 'bram' })
  const each = eachOf(map, THREE, [a, b])
  const r = lookOwn({ on: true, shapes: [], uncover: 'party', each: true }, L, each, true)
  const fog: MapFog = { on: true, uncover: 'party', each: true, shapes: r.shapes!, own: r.own }
  const heard = throughTheAir(fog, L, [a, b]).heard!
  heard.foes.set('f-seen', ['a'])
  heard.foes.set('f-other', ['b'])
  const pins: SentPin[] = [
    a,
    b,
    token('ally', 'ally', [455, 105]),
    token('f-seen', 'foe', [175, 455]),
    token('f-other', 'foe', [525, 105]),
    token('f-unsaid', 'foe', [105, 455]),
    token('f-lent', 'foe', [595, 105], { token: { side: 'foe', movers: ['u-sam'] } } as Partial<Pin>),
    { id: 'party', kind: 'point', position: pt([455, 105]), party: true },
    { id: 'pin-under', kind: 'point', position: pt([455, 105]) },
    { id: 'pin-mine', kind: 'point', position: pt([105, 595]) },
    { id: 'region-half', kind: 'region', points: [pt([300, 300]), pt([300, 400]), pt([400, 400]), pt([400, 300])] },
    { id: 'region-under', kind: 'region', points: [pt([400, 50]), pt([400, 200]), pt([500, 200]), pt([500, 50])] },
  ]
  const doors = [{ at: pt([455, 140]) }, { at: pt([175, 455]) }, { at: pt([350, 525]) }]
  const sam = forPhone(heard, pins, doors, { uid: 'u-sam', plays: playsOf({ claims: [{ entityId: 'wren@mfeedc0de', userId: 'u-sam', approved: true }] }, 'u-sam') })
  expect(sam.mine).toEqual(['a'])
  expect(sam.pins.map((p) => p.id)).toEqual(['a', 'b', 'ally', 'f-seen', 'f-lent', 'party', 'pin-mine', 'region-half'])
  // the door in the top room is under the cover; the one in her room and the one on the wall between her room and the room both saw stay
  expect(sam.doors).toEqual([doors[1], doors[2]])
  // no cover at all, everything drawn: the GM's app said nothing yet, or a player with no character of their own here
  expect(forPhone(undefined, pins, doors, { uid: 'u-sam', plays: new Set(['wren']) }).pins).toHaveLength(pins.length)
  expect(forPhone(heard, pins, doors, { uid: 'u-kim', plays: new Set() })).toEqual({ pins, doors, cover: undefined, mine: [] })
})

test('“Mine” is what the GM’s app says (the approved players and the borrowers of each eye), else the characters a player plays themselves by an approved claim: never someone else’s', () => {
  const claims = [
    { entityId: 'wren@mfeedc0de', userId: 'u-sam', approved: true },
    { entityId: 'tam@mfeedc0de', userId: 'u-sam', approved: false },
    { entityId: 'bram@mfeedc0de', userId: 'u-ash' },
  ]
  const plays = playsOf({ claims }, 'u-sam')
  expect([...plays]).toEqual(['wren'])
  expect([...playsOf({ claims }, undefined)]).toEqual([])
  const pins: SentPin[] = [
    { id: 'tw', kind: 'point', position: [1, 1], entityId: 'wren', token: { side: 'pc', movers: ['u-sam'] } },
    { id: 'tt', kind: 'point', position: [1, 1], entityId: 'tam', token: { side: 'pc', movers: [] } },
    // Bram's token lent to Sam: he may move it; with nothing said by the GM's app the roster's claims alone decide, so not his
    { id: 'tb', kind: 'point', position: [1, 1], entityId: 'bram', token: { side: 'pc', movers: ['u-ash', 'u-sam'] } },
    // a hireling lent to him
    { id: 'th', kind: 'point', position: [1, 1], token: { side: 'ally', movers: ['u-sam'] } },
    // a second token of Wren's (a copy on the map) is hers too
    { id: 'tw2@mfeedc0de', kind: 'point', position: [1, 1], entityId: 'wren@mfeedc0de', token: { side: 'pc' } },
  ]
  expect(eyesOfPlayer(pins, { uid: 'u-sam', plays })).toEqual(['tw', 'tw2'])
  expect(eyesOfPlayer(pins, { uid: 'u-ash', plays: playsOf({ claims }, 'u-ash') })).toEqual(['tb'])

  // What the GM's app said (each eye's approved players) goes first: a character whose page is GM only
  // comes without its page, and counts by it; an eye it said nothing about goes by the roster's claims.
  const hal: SentPin = { id: 'th2', kind: 'point', position: [1, 1], token: { side: 'pc', movers: ['u-kim'] } }
  const by = new Map([
    ['th2', ['u-kim']],
    ['tb', ['u-ash']],
  ])
  expect(eyesOfPlayer([...pins, hal], { uid: 'u-kim', plays: new Set() }, by)).toEqual(['th2'])
  expect(eyesOfPlayer([...pins, hal], { uid: 'u-kim', plays: new Set() })).toEqual([])
  // the GM's app says Ash plays Bram and names nobody else: not Sam's, whatever his device thinks he plays
  expect(eyesOfPlayer([...pins, hal], { uid: 'u-sam', plays: new Set(['wren', 'bram']) }, by)).toEqual(['tw', 'tw2'])
  // no user id on this device: only what the roster says, never what the GM's app said
  expect(eyesOfPlayer([...pins, hal], { uid: undefined, plays: new Set(['wren']) }, by)).toEqual(['tw', 'tw2'])

  // 32a: a token lent to a player is one of their eyes when the GM's app says so (its `by` names the borrowers
  // beside the approved players): Bram's token lent to Sam, and the hireling lent to him, are his; still Ash's too.
  const lent = new Map([
    ['th2', ['u-kim']],
    ['tb', ['u-ash', 'u-sam']],
    ['th', ['u-sam']],
  ])
  expect(eyesOfPlayer([...pins, hal], { uid: 'u-sam', plays }, lent)).toEqual(['tw', 'tb', 'th', 'tw2'])
  expect(eyesOfPlayer([...pins, hal], { uid: 'u-ash', plays: playsOf({ claims }, 'u-ash') }, lent)).toEqual(['tb'])
  // and never Kim's, who plays only Hal
  expect(eyesOfPlayer([...pins, hal], { uid: 'u-kim', plays: new Set() }, lent)).toEqual(['th2'])
  // a hireling the GM's app said nothing about is nobody's eye, whoever may move it
  expect(eyesOfPlayer([...pins, hal], { uid: 'u-sam', plays }, by)).not.toContain('th')
})

test('the message in parts of about 150 KB of JSON that add up to the whole, in any order; one part missing or disagreeing makes nothing', () => {
  // a big map (latticeOf keeps it to whole squares) with a checkerboard of seen cells: as many runs as can be
  const map = squares('own-big', { width: 7000, height: 7000 })
  const L = latticeOf(map)
  expect(L.kind === 'grid' && (L.c1 - L.c0 + 1) * (L.r1 - L.r0 + 1)).toBeGreaterThan(30_000)
  const cells = new Set<string>()
  if (L.kind === 'grid') for (let r = L.r0; r <= L.r1; r++) for (let c = L.c0 + (r % 2); c <= L.c1; c += 2) cells.add(`${c},${r}`)
  const eyes = ['e1', 'e2', 'e3', 'e4', 'e5']
  const each: EyeSight[] = eyes.map((id) => ({ id, sees: () => true }))
  const r = lookOwn({ on: true, shapes: [], uncover: 'party', each: true }, L, each, true)
  // (everything, every eye: then a checkerboard each, kept as the fog keeps it)
  const runs = (k: number) => [...cells].filter((_, i) => i % 5 === k)
  const fakeOwn = { lattice: r.own!.lattice, eyes: Object.fromEntries(eyes.map((id, k) => [id, toRunsOf(runs(k))])) }
  const fog: MapFog = { on: true, uncover: 'party', each: true, shapes: r.shapes!, own: fakeOwn }
  const sent: SentPin[] = eyes.map((id) => ({ id, kind: 'point', position: [10, 10], token: { side: 'pc' } }))
  const out = ownMessage(fog, L, sent)!
  const parts = ownParts(out, { id: 'big', asset: 'pic', show: 's' })
  expect(parts.length).toBeGreaterThan(1)
  expect(parts.length).toBeLessThanOrEqual(MOST_PARTS)
  for (const p of parts) expect(JSON.stringify(p).length).toBeLessThan(155_000)
  const read = (ps: OwnPart[]) => gatherOwn(JSON.parse(JSON.stringify(ps)).map(readOwnPart).filter(Boolean) as OwnPart[])
  const whole = read([...parts].reverse())
  if (!whole) throw new Error('no message')
  for (const [id, sentRuns] of out.eyes) expect(sorted(fromRuns(whole.eyes.get(id)!))).toEqual(sorted(fromRuns(sentRuns)))
  expect(read(parts.slice(1))).toBeUndefined()
  expect(read([parts[0], { ...parts[1], show: 'another' }, ...parts.slice(2)])).toBeUndefined()
  expect(read([parts[0], { ...parts[1], id: 'other' }, ...parts.slice(2)])).toBeUndefined()
})

test('how big it gets: a 50 × 50 squares map of rooms, five characters walking about; and what a step costs on top of Party’s view', () => {
  // 3500 × 3500 px, squares of 70 (cells of 35: 100 × 100), five by five rooms of ten squares with a doorway of two in each wall
  const map = squares('own-sizes', { width: 3500, height: 3500 })
  const L = latticeOf(map)
  const walls: Segment[] = []
  for (let k = 1; k < 5; k++)
    for (let j = 0; j < 5; j++) {
      const [a, b] = [j * 700, (j + 1) * 700]
      walls.push([k * 700, a, k * 700, a + 280], [k * 700, a + 420, k * 700, b], [a, k * 700, a + 280, k * 700], [a + 420, k * 700, b, k * 700])
    }
  const ix = indexWalls(walls, [0, 0, 3500, 3500])
  const reach = wholeMap(map)
  const views = new Map<string, View | undefined>()
  const viewOf = (e: Eye) => {
    const k = `${e.x},${e.y}`
    if (!views.has(k)) views.set(k, viewFrom(e.x, e.y, reach, ix))
    return views.get(k)
  }
  // five characters from the first room, each its own way through the doorways, a square a step
  const routes: XY[][] = [
    [[1, 1], [1, 4], [1, 7], [1, 10], [1, 13], [1, 16], [1, 19], [1, 22], [1, 25], [4, 25], [7, 25]],
    [[2, 2], [5, 2], [8, 2], [11, 5], [14, 5], [17, 5], [20, 5], [23, 5], [26, 5], [29, 5], [32, 5]],
    [[3, 3], [5, 5], [8, 8], [11, 11], [14, 14], [17, 17], [20, 20], [23, 23], [26, 26], [29, 29], [32, 32]],
    [[4, 1], [4, 5], [9, 5], [13, 5], [15, 9], [15, 13], [15, 17], [15, 21], [15, 25], [15, 29], [15, 33]],
    [[1, 6], [5, 6], [5, 12], [5, 15], [9, 15], [12, 15], [15, 15], [18, 15], [22, 15], [25, 15], [25, 19]],
  ]
  const at = (sq: XY): XY => [sq[0] * 70 + 35, sq[1] * 70 + 35]
  let fog: MapFog = { on: true, shapes: [], uncover: 'party', each: true }
  let partyShapes: FogShape[] = []
  let party = 0
  let own = 0
  // the map row written: in Party's view when the seen cells grow; in Each their own also when someone's own grows (and never else)
  let partyWrites = 0
  let ownWrites = 0
  let needless = 0
  const eyesAt = (step: number) => routes.map((r, i) => token(`eye-${i}`, 'pc', at(r[Math.min(step, r.length - 1)]), { position: pt(at(r[Math.min(step, r.length - 1)]), 3500) }))
  for (let step = 0; step < routes[0].length; step++) {
    // one character moves at a time
    for (let who = 0; who < routes.length; who++) {
      const eyes = eyesAt(step).map((p, i) => (i <= who ? p : eyesAt(Math.max(0, step - 1))[i]))
      const asEyes = eyes.map((p) => eyeAt(p, 3500, 0, groundOf(map, p)))
      let t = performance.now()
      const sees = sightOf(asEyes, ix, reach, undefined, viewOf)
      const grown = nextSeen(partyShapes, L, sees)
      if (grown) partyWrites++
      partyShapes = grown ?? partyShapes
      party += performance.now() - t
      t = performance.now()
      sightOf(asEyes, ix, reach, undefined, viewOf)
      const each = asEyes.map((e) => ({ id: e.id, sees: sightOf([e], ix, reach, undefined, viewOf) }))
      const r = lookOwn(fog, L, each, true, asEyes.map((e) => e.id))
      own += performance.now() - t
      if (r.shapes || r.changed) {
        ownWrites++
        const was = ownOf(fog.own, L)
        const grew = [...ownOf(r.own, L)].some(([id, cells]) => [...cells].some((k) => !was.get(id)?.has(k)))
        if (!r.shapes && !grew) needless++
      }
      fog = { ...fog, shapes: r.shapes ?? fog.shapes, own: r.own }
    }
  }
  // the party's seen cells are what Party's view would have seen
  expect(sorted(seenCells(fog.shapes, L))).toEqual(sorted(seenCells(partyShapes, L)))
  const kept = JSON.stringify(fog.own)
  const sent = eyesAt(99).map((p) => ({ id: p.id, kind: 'point', position: p.position, token: { side: 'pc' } }))
  let t = performance.now()
  const out = ownMessage(fog, L, sent)!
  const parts = ownParts(out, { id: 'm', asset: 'pic', show: 's' })
  const building = performance.now() - t
  t = performance.now()
  const heard = gatherOwn(JSON.parse(JSON.stringify(parts)).map(readOwnPart).filter(Boolean) as OwnPart[])
  const cover = coverFor(heard, ['eye-0'])
  const reading = performance.now() - t
  expect(cover).toBeDefined()
  const said = parts.reduce((n, p) => n + JSON.stringify(p).length, 0)
  const runs = Object.values(fog.own!.eyes).reduce((n, r) => n + r.length / 3, 0)
  const cells = [...ownOf(fog.own, L).values()].reduce((n, c) => n + c.size, 0)
  const steps = routes.length * routes[0].length
  const partyRow = JSON.stringify({ ...map, fog: { on: true, shapes: partyShapes, uncover: 'party' } }).length
  const ownRow = JSON.stringify({ ...map, fog }).length
  const sizes = `${seenCells(fog.shapes, L).size} of ${(L.kind === 'grid' && (L.c1 - L.c0 + 1) * (L.r1 - L.r0 + 1)) || 0} cells seen; kept: ${cells} cells of their own in ${runs} runs, ${kept.length} characters of JSON; sent: ${parts.length} part(s), ${said} characters; a step: Party's view ${(party / steps).toFixed(1)} ms, Each their own ${(own / steps).toFixed(1)} ms; the message made in ${building.toFixed(1)} ms, read and its cover worked out on a phone in ${reading.toFixed(1)} ms; the map row over ${steps} steps: written ${partyWrites} times in Party's view (${partyRow} characters at the end), ${ownWrites} in Each their own (${ownRow} characters), ${needless} of those with nothing new for anyone`
  test.info().annotations.push({ type: 'sizes', description: sizes })
  console.log(sizes)
  expect(parts.length).toBe(1)
  expect(said).toBeLessThan(60_000)
  expect(steps).toBe(55)
  // a write only when the seen cells or someone's own grew
  expect(needless).toBe(0)
  expect(ownWrites).toBeGreaterThanOrEqual(partyWrites)
})

/** Cell keys as runs (for a made-up record). */
function toRunsOf(keys: string[]) {
  const out: number[] = []
  for (const k of keys) {
    const [c, r] = k.split(',').map(Number)
    out.push(r, c, c)
  }
  return out
}

test('a part is read with care: wrong types, NaN, numbers past the cells, too many, ids too long and a shape of cells too big are left out, and nothing throws', () => {
  const lat = { k: 'g', ox: 0, oy: 0, step: 35, c0: 0, c1: 19, r0: 0, r1: 19, h: 700 }
  const ok = { id: 'm', part: 0, of: 1, asset: 'pic', show: 's', lat, eyes: [['a', [0, 0, 3]]], foes: [['f', ['a']]], by: [['a', ['u-sam']]] }
  expect(readOwnPart(ok)).toEqual(ok)
  // who plays an eye: ids of 64 at most, BY_MOST at most an eye, MOST_EYES eyes at most, never under OTHERS, none empty
  const by = readOwnPart({
    ...ok,
    by: [
      ['a', ['u-sam', 'x'.repeat(65), 7, null, 'u-sam', ...Array.from({ length: 20 }, (_, i) => `u-${i}`)]],
      ['b', []],
      ['c', 'u-ash'],
      [OTHERS, ['u-kim']],
      ['x'.repeat(81), ['u-kim']],
      ['d'],
      ...Array.from({ length: MOST_EYES + 10 }, (_, i) => [`e${i}`, ['u-lou']]),
    ],
  })!.by
  // (only the first BY_MOST it is given are looked at, so the work is bounded: of those, the good ones once each)
  expect(by[0]).toEqual(['a', ['u-sam', 'u-0', 'u-1', 'u-2']])
  expect(readOwnPart({ ...ok, by: [['a', Array.from({ length: 20 }, (_, i) => `u-${i}`)]] })!.by).toEqual([['a', Array.from({ length: BY_MOST }, (_, i) => `u-${i}`)]])
  expect(by.length).toBeLessThanOrEqual(MOST_EYES)
  expect(by.some(([id]) => id === 'b' || id === 'c' || id === OTHERS || id === 'd' || id.length > 80)).toBe(false)
  // an old part saying "off" (the version this replaced): nothing
  expect(readOwnPart({ id: 'm', part: 0, of: 1, asset: 'pic', show: 's', off: true, eyes: [], foes: [] })).toBeUndefined()
  const rubbish: unknown[] = [
    null,
    7,
    'own',
    [],
    { ...ok, id: 5 },
    { ...ok, id: 'x'.repeat(81) },
    { ...ok, asset: '' },
    { ...ok, show: ['s'] },
    { ...ok, part: 1 },
    { ...ok, part: -1 },
    { ...ok, part: 0.5 },
    { ...ok, of: 0 },
    { ...ok, of: MOST_PARTS + 1 },
    { ...ok, of: NaN },
    { ...ok, lat: undefined },
    { ...ok, lat: { ...lat, k: 'x' } },
    { ...ok, lat: { ...lat, step: 0 } },
    { ...ok, lat: { ...lat, step: NaN } },
    { ...ok, lat: { ...lat, ox: Infinity } },
    { ...ok, lat: { ...lat, h: -1 } },
    { ...ok, lat: { ...lat, c1: -5 } },
    { ...ok, lat: { ...lat, c0: 0.5 } },
    { ...ok, lat: { ...lat, c1: 100_000, r1: 100_000 } },
    { ...ok, lat: { ...lat, k: 'h', size: 1, x: 0, y: 0 } },
  ]
  for (const x of rubbish) expect(readOwnPart(x), JSON.stringify(x)).toBeUndefined()
  const odd = readOwnPart({
    ...ok,
    eyes: [
      ['a', [0, 0, 3, 1, 'x', 2, 2, NaN, 4, 3, 1e9, 1e9, 4, -50, 2, 5, 18, 400, 50, 1, 2, 6, 5, 2]],
      ['x'.repeat(81), [0, 0, 1]],
      [7, [0, 0, 1]],
      ['b', 'runs'],
      ['c'],
      'd',
      ...Array.from({ length: MOST_EYES + 20 }, (_, i) => [`e${i}`, [0, 0, 0]]),
    ],
    foes: [['f', ['a', 'x'.repeat(81), 7, null, 'a']], ['g', 'a'], [5, ['a']], ['h', Array.from({ length: 200 }, (_, i) => `e${i}`)], ...Array.from({ length: MOST_FOES + 50 }, (_, i) => [`f${i}`, []])],
  })!
  // runs: whole numbers in threes, inside the cells (cut at the edge), the rest left out
  expect(odd.eyes[0]).toEqual(['a', [0, 0, 3, 4, 0, 2, 5, 18, 19]])
  expect(odd.eyes.length).toBeLessThanOrEqual(MOST_EYES)
  expect(odd.eyes.some(([id]) => id.length > 80)).toBe(false)
  expect(odd.foes[0]).toEqual(['f', ['a']])
  expect(odd.foes.find(([id]) => id === 'h')![1]).toHaveLength(MOST_EYES)
  expect(odd.foes.length).toBeLessThanOrEqual(MOST_FOES)
  // a run of every cell of a big shape of cells, many times over: kept to what the cells hold, once each
  const big = { ...ok, lat: { ...lat, c1: 399, r1: 399 }, eyes: [['a', Array.from({ length: 3 * 5000 }, (_, i) => [i % 400, -1e6, 1e6][i % 3])]] }
  const read = readOwnPart(big)!
  expect(read.eyes[0][1].length).toBeLessThanOrEqual(3 * 5000)
  expect(read.eyes[0][1].every((n, i) => (i % 3 === 0 ? n >= 0 && n <= 399 : n >= 0 && n <= 399))).toBe(true)
  // the cells' shape must fit the picture it is drawn on
  expect(latticeFits(lat as never, [700, 700])).toBe(true)
  expect(latticeFits(lat as never, [600, 700])).toBe(false)
  expect(latticeFits({ ...lat, ox: -500 } as never, [700, 700])).toBe(false)
  expect(latticeFits(latticeOut(latticeOf(squares('fit', { grid: { size: 70, x: 30, y: 12, lines: true } }))), [700, 700])).toBe(true)
})

test('sent as it changes: the latest only, soon after and a little apart; again when an app asks; never anything to take a cover off', async () => {
  const said: OwnPart[] = []
  let n = 0
  const s = ownSender(
    async (p) => void said.push(p),
    () => `m${++n}`,
    20,
    80,
  )
  const head = { asset: 'pic', show: 's' }
  const out = (k: number): OwnOut => ({ lat: { k: 'g' as const, ox: 0, oy: 0, step: 35, c0: 0, c1: 19, r0: 0, r1: 19, h: 700 }, eyes: [['a', [0, 0, k]]], foes: [], by: [['a', ['u-sam']]] })
  // not in Each their own: nothing said, asked or not
  s.set(undefined, 'off', head)
  s.again()
  await new Promise((r) => setTimeout(r, 60))
  expect(said).toEqual([])
  // three changes in a row: one message, the last
  s.set(out(1), 'k1', head)
  s.set(out(2), 'k2', head)
  s.set(out(3), 'k3', head)
  await expect.poll(() => said.length).toBe(1)
  expect(said[0].eyes).toEqual([['a', [0, 0, 3]]])
  expect(said[0].by).toEqual([['a', ['u-sam']]])
  // the same again: nothing; asked again: the same once more, under a new id
  s.set(out(3), 'k3', head)
  await new Promise((r) => setTimeout(r, 120))
  expect(said).toHaveLength(1)
  s.again()
  await expect.poll(() => said.length).toBe(2)
  expect([said[1].id, said[1].eyes]).toEqual(['m2', said[0].eyes])
  // a change right after: not before 80 ms from the last
  const t = Date.now()
  s.set(out(4), 'k4', head)
  await expect.poll(() => said.length).toBe(3)
  expect(Date.now() - t).toBeGreaterThanOrEqual(60)
  // out of Each their own: nothing said (every list of pins says so itself); back in it with the same: said again
  s.set(undefined, 'off', head)
  await new Promise((r) => setTimeout(r, 120))
  expect(said).toHaveLength(3)
  s.set(out(4), 'k4', head)
  await expect.poll(() => said.length).toBe(4)
  expect(said[3].eyes).toEqual(said[2].eyes)
  // the end (the showing stops, or another device keeps the map live): nothing more, not even a word to take the cover off
  s.set(out(5), 'k5', head)
  s.stop()
  await new Promise((r) => setTimeout(r, 120))
  expect(said).toHaveLength(4)
  expect(said.some((p) => 'off' in p)).toBe(false)
})

test('a phone lets go of its cover the moment a list of pins says the map isn’t in Each their own (whatever device said it, no “off” needed), keeps it through a change of device, and takes no late message after', () => {
  const lat = { k: 'g' as const, ox: 0, oy: 0, step: 35, c0: 0, c1: 19, r0: 0, r1: 19, h: 700 }
  const part = (id: string, k: number, show = 's'): OwnPart => ({ id, part: 0, of: 1, asset: 'pic', show, lat, eyes: [['a', [0, 0, k]], ['b', [5, 0, 19]]], foes: [], by: [['a', ['u-sam']]] })
  const each = (said: { each?: boolean } | undefined) => !!readRules(JSON.parse(JSON.stringify(said)))?.each
  // the GM's laptop keeps the map live: its rules say Each their own, its message arrives
  let k: OwnKept = { parts: [] }
  k = ownAfterRules(k, each(rulesOut(undefined, true)))
  k = ownAfterPart(k, part('m1', 3))
  expect(k.heard?.id).toBe('m1')
  expect(coverFor(k.heard, ['a'])).toBeDefined()

  // The GM switches the map to Party's view on the tablet, and the laptop never says "off": the next
  // list of pins (from the tablet now keeping it live, or the laptop) says it isn't, and the cover goes.
  k = ownAfterRules(k, each(rulesOut({ noDraw: true })))
  expect(k.heard).toBeUndefined()
  // a message sent before the switch that arrives late is not taken
  k = ownAfterPart(k, part('m2', 4))
  expect(k.heard).toBeUndefined()
  // back in Each their own: the next message is taken
  k = ownAfterRules(k, true)
  k = ownAfterPart(k, part('m3', 5))
  expect(k.heard?.id).toBe('m3')

  // A change of device keeping it live (the laptop let go, the tablet took over, still working the
  // sight out): what was heard stays through its first list of pins, until its own message comes.
  k = ownAfterRules(k, true)
  expect(k.heard?.id).toBe('m3')
  k = ownAfterPart(k, part('t1', 6))
  expect(k.heard?.id).toBe('t1')
  // The phone slept and joined again: what was heard stays, a message heard before the next list of pins is taken (and judged by that list)
  k = ownAfterJoin(k)
  expect(k.heard?.id).toBe('t1')
  k = ownAfterPart(k, part('t2', 7))
  expect(k.heard?.id).toBe('t2')
  expect(ownAfterRules(k, false).heard).toBeUndefined()
  // rubbish, or a part heard twice, changes nothing
  expect(ownAfterPart(k, { id: 't3' })).toBe(k)
  // parts of a message put together across hearing, in any order; another message's part starts again
  const two = ownParts({ lat, eyes: [['a', Array.from({ length: 3 * 6000 }, (_, i) => [i % 20, 0, 0][i % 3])]], foes: [], by: [] }, { id: 'big', asset: 'pic', show: 's' }, 30_000)
  expect(two.length).toBeGreaterThan(1)
  let j: OwnKept = { parts: [], each: true }
  for (const p of [...two].reverse().slice(0, -1)) j = ownAfterPart(j, p)
  expect(j.heard).toBeUndefined()
  expect(ownAfterPart(j, two[0]).heard?.id).toBe('big')
})

// ---------- in the app ----------

/**
 * The map in the app: 700 × 700 with squares of 70, drawn with three rooms (a wall across y 350, one
 * down x 350 below it: the top room T, bottom left L, bottom right R) and a closet in T's top right
 * corner that no one sees into.
 */
const THREE_ROOMS = {
  background: 'stone',
  grid: 'square',
  gridSize: 70,
  scene: 'battle',
  style: 'classic',
  outside: 'ground',
  groundBase: 'stone',
  ground: [],
  shapes: [
    { id: 'ov-wall-across', kind: 'line', style: 'wall', points: [[0, 350], [700, 350]], smooth: false },
    { id: 'ov-wall-down', kind: 'line', style: 'wall', points: [[350, 350], [350, 700]], smooth: false },
    { id: 'ov-closet-side', kind: 'line', style: 'wall', points: [[560, 0], [560, 140]], smooth: false },
    { id: 'ov-closet-foot', kind: 'line', style: 'wall', points: [[560, 140], [700, 140]], smooth: false },
  ],
}

const CLOUD = 'feedc0de-5555-4555-8555-555555555555'
const TAIL = '@mfeedc0de'
const COPY = `member-${CLOUD}`
const SHOW_ID = 'test-show-own'

/** A plain picture w × h with squares drawn on, made in the page, as a PNG. */
const plainPicture = (p: Page, w: number, h: number) =>
  p.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#b8a888'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#3a3026'
      for (let x = 0; x <= w; x += 70) ctx.strokeRect(x, 0, 70, h)
      for (let y = 0; y <= h; y += 70) ctx.strokeRect(0, y, w, 70)
      return c.toDataURL('image/png').replace(/^data:[^,]*,/, '')
    },
    [w, h],
  )

/** Everything in a store of the app's database, read in the page. */
const readAll = <T,>(p: Page, store: string) =>
  p.evaluate(
    (store) =>
      new Promise<unknown[]>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const all = req.result.transaction(store, 'readonly').objectStore(store).getAll()
          all.onsuccess = () => {
            req.result.close()
            resolve(all.result)
          }
        }
      }),
    store,
  ) as Promise<T[]>

/** How bright a spot of a file's picture is on average (0 to 255), the 16 px round picture pixel (x, y) of a 700-wide map. */
function brightness(page: Page, id: string, [x, y]: XY) {
  return page.evaluate(
    ({ id, x, y }) =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const idb = req.result
          const get = idb.transaction('assets', 'readonly').objectStore('assets').get(id)
          get.onerror = () => reject(get.error)
          get.onsuccess = async () => {
            idb.close()
            if (!get.result) return resolve(-1)
            const bmp = await createImageBitmap((get.result as { blob: Blob }).blob)
            const k = bmp.width / 700
            const c = document.createElement('canvas')
            c.width = c.height = 16
            const ctx = c.getContext('2d')!
            ctx.drawImage(bmp, (x - 8) * k, (y - 8) * k, 16 * k, 16 * k, 0, 0, 16, 16)
            const d = ctx.getImageData(0, 0, 16, 16).data
            let sum = 0
            for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3
            resolve(Math.round(sum / 256))
          }
        }
      }),
    { id, x, y },
  )
}

/** Tells the app in a page that a record changed under it (as another tab would), so it reads it again. */
const tell = (p: Page, table: string, id: string, by?: [index: string, key: string]) =>
  p.evaluate(
    ([table, id, by]) => {
      const bc = new BroadcastChannel('x-storagemutated-1')
      const one = (key: string) => ({ from: key, to: key, d: 1, l: null, r: null })
      bc.postMessage({ [`idb://ttrpg-campaign-manager/${table}/`]: one(id), ...(by ? { [`idb://ttrpg-campaign-manager/${table}/${by[0]}`]: one(by[1]) } : {}) })
      bc.close()
    },
    [table, id, by] as const,
  )

/** Whether a player's screen covers these picture points (its cover is a picture a few pixels to a square, over the whole 700 × 700 map). */
const coveredOn = (p: Page, pts: XY[]) =>
  p.evaluate(async (pts) => {
    const el = document.querySelector<HTMLImageElement>('.live-map-layer img.own-cover')
    if (!el) return pts.map(() => false)
    const im = new Image()
    im.src = el.src
    await im.decode()
    const c = document.createElement('canvas')
    c.width = im.width
    c.height = im.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(im, 0, 0)
    return pts.map(([x, y]) => ctx.getImageData(Math.floor((x / 700) * im.width), Math.floor((y / 700) * im.height), 1, 1).data[3] > 0)
  }, pts)

/** The names of the tokens on a player's screen. */
const tokensOn = (p: Page) => p.locator('.live-map-layer .map-token').evaluateAll((els) => els.map((e) => e.getAttribute('title') ?? '').sort())

/**
 * A player's phone (a browser of its own): their copy of the GM's world with the map up, as `me` has
 * it (Sam plays Wren, Ash plays Bram, Kim plays Hal, whose page the GM keeps to themselves, so it isn't
 * in her copy), offline, with pretend live rooms.
 */
async function phoneOf(browser: Browser, gmMapId: string, me: string) {
  const ctx = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 390, height: 844 } })
  await ctx.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  const page = await ctx.newPage()
  await offline(page)
  const rt = await fakeRealtime(page)
  await page.goto('/')
  // (the app has made its database: written into before that, it would wait for this page's write)
  await expect(page.getByRole('button', { name: /New world/ }).first()).toBeVisible({ timeout: 30_000 })
  const now = Date.now()
  const show = { id: SHOW_ID, kind: 'image', title: 'Test own view', assetId: `ov-picture${TAIL}`, mapId: `${gmMapId}${TAIL}`, live: true, at: now }
  const shared = {
    memberOf: CLOUD,
    fetchedAt: now,
    me,
    members: [
      { userId: 'u-sam', name: 'Sam', role: 'player' },
      { userId: 'u-ash', name: 'Ash', role: 'player' },
      { userId: 'u-kim', name: 'Kim', role: 'player' },
    ],
    claims: [
      { entityId: `ov-wren${TAIL}`, userId: 'u-sam', notes: '', approved: true },
      { entityId: `ov-bram${TAIL}`, userId: 'u-ash', notes: '', approved: true },
      { entityId: `ov-hal${TAIL}`, userId: 'u-kim', notes: '', approved: true },
    ],
    notes: [],
    questions: [],
  }
  await putBack(page, 'worlds', [[COPY, { id: COPY, name: 'Test own view', description: '', system: '', createdAt: now, updatedAt: now, shared, showing: show, handouts: [show] } as Row]])
  await putBack(page, 'maps', [[`${gmMapId}${TAIL}`, { id: `${gmMapId}${TAIL}`, worldId: COPY, name: 'Test own view', imageId: `ov-picture${TAIL}`, width: 700, height: 700, visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true }, createdAt: now }]])
  const pc = (id: string, name: string) => [`${id}${TAIL}`, { id: `${id}${TAIL}`, worldId: COPY, type: 'pc', name, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now }] as [string, Row]
  await putBack(page, 'entities', [pc('ov-wren', 'Wren'), pc('ov-bram', 'Bram')])
  await page.evaluate(
    async ({ id, worldId, png }) => {
      const blob = await (await fetch(`data:image/png;base64,${png}`)).blob()
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction('assets', 'readwrite')
          tx.objectStore('assets').put({ id, worldId, name: 'Test own view.png', mime: 'image/png', size: blob.size, blob, tags: [], visibility: 'players', createdAt: 1 })
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      })
    },
    { id: `ov-picture${TAIL}`, worldId: COPY, png: await plainPicture(page, 700, 700) },
  )
  return { ctx, page, rt }
}

test('in the app: Each their own: each player’s phone covers the room the other’s character saw and theirs didn’t (a token lent to a player counting as theirs), a foe shows only to whoever sees it, a late phone gets its cover, a character hidden for a while keeps its own, one whose page is GM only gets its player a cover, and a map out of Each their own takes it off with no word but the rules', async ({ browser }) => {
  test.setTimeout(300_000)
  const contexts: BrowserContext[] = []
  let relay: ReturnType<typeof setInterval> | undefined
  try {
    // ---- the GM's side: a synced world where Sam plays Wren, Ash plays Bram and Kim plays Hal (approved), and Bram is lent to Kim ----
    const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
    contexts.push(context)
    await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const host = await context.newPage()
    const gm = await fakeRealtime(host)
    await host.goto('/')
    await host.getByRole('button', { name: /New world/ }).click()
    await host.getByLabel('Name').fill('Test own view')
    await host.getByLabel(/Just building it for now/).check()
    await host.getByRole('button', { name: 'Create world' }).click()
    await host.waitForURL(/\/w\/[^/]+/)
    const w = new URL(host.url()).pathname.match(/^\/w\/[^/]+/)![0]
    const worldRow = (await readAll<Row>(host, 'worlds'))[0]
    const wid = worldRow.id
    state.worldId = wid
    const now = Date.now()
    const page0 = { worldId: wid, type: 'pc', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now }
    await putRows(host, 'entities', [
      { ...page0, id: 'ov-wren', name: 'Wren' },
      { ...page0, id: 'ov-bram', name: 'Bram' },
      { ...page0, id: 'ov-ghost', name: 'Ghost', visibility: 'gm' },
      { ...page0, id: 'ov-hal', name: 'Hal', visibility: 'gm' },
    ])
    await putRows(host, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
    const screen = (worldRow.gmScreen as Record<string, unknown> | undefined) ?? { pages: [], rolls: [] }
    await putRows(host, 'worlds', [{ ...worldRow, cloud: { enabled: true }, gmScreen: { ...screen, tokenLoans: { 'ov-t-bram': ['u-kim'] } } }])
    for (const [uid, name] of [['u-sam', 'Sam'], ['u-ash', 'Ash'], ['u-kim', 'Kim']]) state.world_members.push({ world_id: wid, user_id: uid, display_name: name, role: 'player', created_at: '2026-12-01T10:00:00Z' })
    state.character_claims.push(
      { world_id: wid, entity_id: 'ov-wren', user_id: 'u-sam', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' },
      { world_id: wid, entity_id: 'ov-bram', user_id: 'u-ash', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' },
      { world_id: wid, entity_id: 'ov-hal', user_id: 'u-kim', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' },
    )
    await open(host, `${w}/maps`)
    await host.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: 'Test own view.png', mimeType: 'image/png', buffer: Buffer.from(await plainPicture(host, 700, 700), 'base64') })
    await host.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
    await host.waitForURL(/\/maps\/[^/]+$/)
    const map = (await readAll<Row & { name: string }>(host, 'maps')).find((m) => m.name === 'Test own view')!
    const mapId = map.id
    await patchRecord(host, 'maps', mapId, { visibility: 'players', drawing: THREE_ROOMS })
    // Both characters in the bottom right room; a foe in the top room; one in the closet; Ghost (a
    // character the GM keeps hidden) in the bottom left; a GM-only trap and a chest players may see in the top room.
    const pin = (id: string, at: XY, more: Row | Record<string, unknown>) => ({ id, worldId: wid, mapId, kind: 'point', position: pt(at), color: '#4fc3f7', visibility: 'players', note: '', ...more })
    await putRows(host, 'pins', [
      pin('ov-t-wren', [455, 525], { label: 'Wren', token: { side: 'pc' }, entityId: 'ov-wren' }),
      pin('ov-t-bram', [595, 595], { label: 'Bram', token: { side: 'pc' }, entityId: 'ov-bram', color: '#81c784' }),
      pin('ov-t-foe', [245, 105], { label: 'Enemy 1', token: { side: 'foe' }, color: '#e57373' }),
      pin('ov-t-lurker', [630, 70], { label: 'Enemy 2', token: { side: 'foe' }, color: '#e57373' }),
      pin('ov-t-ghost', [105, 455], { label: 'Ally 1', token: { side: 'pc' }, entityId: 'ov-ghost', visibility: 'gm' }),
      pin('ov-secret', [105, 105], { label: 'Trap', visibility: 'gm' }),
      pin('ov-chest', [175, 245], { label: 'Chest' }),
    ] as Row[])
    await open(host, `${w}/maps/${mapId}`)
    const fog = async () => (await getRecord(host, 'maps', mapId))!.fog as MapFog | undefined
    const L = latticeOf(squares(mapId))

    // "Each their own" before the map goes up: the fog comes on, everything covered but the room they're in.
    await (await mapTool(host, 'What players see')).click()
    const bar = host.locator('.players-see')
    const own = bar.getByRole('radio', { name: 'Each their own' })
    const partys = bar.getByRole('radio', { name: 'Party’s view' })
    await expect(bar.getByRole('radio', { name: 'By hand' })).toHaveAttribute('aria-checked', 'true')
    await own.click()
    await expect(own).toHaveAttribute('aria-checked', 'true')
    // (kept as Party's view with `each` beside it, so a tab on the version before reads Party's view)
    await expect.poll(async () => [(await fog())?.uncover, (await fog())?.each]).toEqual(['party', true])
    await expect.poll(async () => roomsOpen(await fog())).toEqual({ T: false, L: false, R: true })
    expect((await fog())!.own).toBeUndefined()
    // (the fog was off: the toast says what it does now)
    await expect(host.locator('.undo-toast')).toContainText('Each their own is on: the map is covered but for what the characters can see now')

    await (await mapTool(host, 'Show this map (live)')).click()
    await expect(host.locator('.map-live-chip')).toBeVisible()
    const maps = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}` && Array.isArray(x.payload.pins))
    const owns = () => gm.sent.filter((x) => x.event === 'own' && x.topic === `realtime:table:${wid}`)
    await expect.poll(() => maps().at(-1)?.payload.asset ?? '', { timeout: 20_000 }).not.toBe('')
    // every list of pins says the map is in Each their own
    expect((maps().at(-1)!.payload.rules as { each?: boolean }).each).toBe(true)
    // what the GM's app says each character has seen: nothing of their own yet; and who plays each (approved
    // claims, and since 32a the members a token is lent to: Kim beside Ash for Bram)
    await expect.poll(() => owns().at(-1)?.payload.eyes, { timeout: 20_000 }).toEqual([
      ['ov-t-bram', []],
      ['ov-t-wren', []],
    ])
    await expect.poll(() => owns().at(-1)?.payload.by, { timeout: 20_000 }).toEqual([
      ['ov-t-bram', ['u-ash', 'u-kim']],
      ['ov-t-wren', ['u-sam']],
    ])

    // ---- the phones: Sam's (Wren), Ash's (Bram), Kim's (Bram lent to her; Hal, not on the map yet) ----
    type Phone = Awaited<ReturnType<typeof phoneOf>> & { toPhone: number; toGm: number; deafUntil: number; asks: number }
    const phones: Phone[] = []
    // (a phone hears from the last whole picture the GM's app sent on: as if it had been there for it)
    const lastWhole = () => gm.sent.findLastIndex((x) => x.event === 'map' && x.payload.whole === true)
    // (`deafFor`: for so long after it is added, no "own" message reaches it, as if they were lost)
    const addPhone = async (me: string, deafFor = 0) => {
      const made = await phoneOf(browser, mapId, me)
      contexts.push(made.ctx)
      await open(made.page, `/w/${COPY}`)
      await expect(made.page.locator('.live-map-layer')).toBeVisible({ timeout: 30_000 })
      // (passed on to once it is in the GM's room; its ask for the map, said as it joined, goes then too)
      await expect.poll(() => [...made.rt.joined]).toContain(`realtime:table:${CLOUD}`)
      const ph = { ...made, toPhone: Math.max(0, lastWhole()), toGm: 0, deafUntil: Date.now() + deafFor, asks: 0 }
      phones.push(ph)
      return ph
    }
    // What each says reaches the other, as the server would pass it on: the GM's room to the phones (the
    // picture and showing as each phone has them), a phone's ask for the map to the GM's app (as one
    // whose copy of the picture is behind, so it is sent the players' picture with the fog painted on).
    relay = setInterval(() => {
      for (const ph of phones) {
        for (; ph.toPhone < gm.sent.length; ph.toPhone++) {
          const x = gm.sent[ph.toPhone]
          if (x.topic !== `realtime:table:${wid}`) continue
          if (x.event === 'map' && Array.isArray(x.payload.pins)) ph.rt.say(`table:${CLOUD}`, 'map', { ...x.payload, asset: 'ov-picture' })
          if (x.event === 'own' && Date.now() >= ph.deafUntil) ph.rt.say(`table:${CLOUD}`, 'own', { ...x.payload, asset: 'ov-picture', show: SHOW_ID })
        }
        for (; ph.toGm < ph.rt.sent.length; ph.toGm++) {
          const x = ph.rt.sent[ph.toGm]
          const asset = maps().at(-1)?.payload.asset
          if (x.topic === `realtime:members:${CLOUD}` && x.event === 'map-ask' && asset) {
            ph.asks++
            gm.say(`members:${wid}`, 'map-ask', { asset, have: 0 })
          }
        }
      }
    }, 50)
    // Which "own" message a phone's screen goes by (a mark the screen keeps for this): the GM's latest one.
    const heardLatest = (ph: Phone) => expect.poll(async () => (await ph.page.locator('.live-map-wrap').first().getAttribute('data-own')) === owns().at(-1)?.payload.id, { timeout: 20_000 }).toBe(true)
    const sam = await addPhone('u-sam')
    const ash = await addPhone('u-ash')
    const kim = await addPhone('u-kim')
    // Switched on: once each phone has heard what the GM's app said, nothing covered anywhere, both characters on every phone, no foe (it is under the fog).
    for (const ph of [sam, ash, kim]) await heardLatest(ph)
    for (const ph of [sam, ash, kim]) await expect.poll(() => tokensOn(ph.page), { timeout: 20_000 }).toEqual(['Bram', 'Wren'])
    await expect(sam.page.locator('.live-map-layer .map-token.mine')).toHaveCount(1)
    for (const ph of [sam, ash, kim]) await expect(ph.page.locator('.own-cover')).toHaveCount(0)

    // From here, on Sam's phone, every frame: a cover picture shown that isn't ready to draw (the ground under it would show).
    await sam.page.evaluate(() => {
      const w = window as unknown as { coverGaps: number; coverFrames: number }
      w.coverGaps = 0
      w.coverFrames = 0
      let seen = false
      const look = () => {
        const img = document.querySelector<HTMLImageElement>('.live-map-layer img.own-cover')
        if (img) {
          w.coverFrames++
          const ready = img.complete && img.naturalWidth > 0
          if (seen && !ready) w.coverGaps++
          seen ||= ready
        } else seen = false
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })

    // ---- each goes their own way: Wren into the bottom left room, Bram into the top one (the GM drags them) ----
    await patchRecord(host, 'pins', 'ov-t-wren', { position: pt([175, 525]) })
    await patchRecord(host, 'pins', 'ov-t-bram', { position: pt([455, 175]) })
    await tell(host, 'pins', 'ov-t-wren')
    await tell(host, 'pins', 'ov-t-bram')
    await expect.poll(async () => roomsOpen(await fog()), { timeout: 20_000 }).toEqual({ T: true, L: true, R: true })
    await expect.poll(async () => Object.keys((await fog())?.own?.eyes ?? {}).sort(), { timeout: 20_000 }).toEqual(['ov-t-bram', 'ov-t-wren'])
    const kept = ownOf((await fog())!.own, L)
    expect([...kept.get('ov-t-wren')!].every((k) => roomOf(...middle(k)) === 'L')).toBe(true)
    expect([...kept.get('ov-t-bram')!].every((k) => roomOf(...middle(k)) === 'T')).toBe(true)
    // the closet stays covered for everyone, and the foe in it with it
    expect(seenCells((await fog())!.shapes, L).has('18,1')).toBe(false)

    const T: XY = [455, 245]
    const LEFT: XY = [175, 455]
    const R: XY = [595, 455]
    // Sam's phone covers the top room (only Bram saw it), not his own room nor the one both saw; no foe, no chest
    await expect.poll(() => coveredOn(sam.page, [T, LEFT, R]), { timeout: 20_000 }).toEqual([true, false, false])
    await expect.poll(() => tokensOn(sam.page)).toEqual(['Bram', 'Wren'])
    await expect(sam.page.locator('.live-map-layer [title="Chest"]')).toHaveCount(0)
    // Ash's the bottom left room; the foe Bram sees, and the chest, are on his
    await expect.poll(() => coveredOn(ash.page, [T, LEFT, R]), { timeout: 20_000 }).toEqual([false, true, false])
    await expect.poll(() => tokensOn(ash.page)).toEqual(['Bram', 'Enemy 1', 'Wren'])
    await expect(ash.page.locator('.live-map-layer [title="Chest"]')).toHaveCount(1)
    // Kim has no character of her own on the map, but Bram is lent to her (32a): his eyes are hers, so her
    // phone covers what only Wren saw, as Ash's does, and the foe Bram sees is on it; Sam's still covers Bram's room
    await heardLatest(kim)
    await expect.poll(() => coveredOn(kim.page, [T, LEFT, R]), { timeout: 20_000 }).toEqual([false, true, false])
    await expect.poll(() => tokensOn(kim.page)).toEqual(['Bram', 'Enemy 1', 'Wren'])
    // The cover lies over the picture exactly, under the tokens.
    await drawn(sam.page)
    const pictureBox = (await sam.page.locator('.live-map-layer img.live-picture').boundingBox())!
    const coverBox = (await sam.page.locator('.live-map-layer img.own-cover').boundingBox())!
    for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(coverBox[k] - pictureBox[k])).toBeLessThan(2)
    // A token's drag line is drawn over the cover (its own pane, over the cover's), the chip over everything.
    {
      const onScreen = async ([x, y]: XY) => {
        await drawn(sam.page)
        return { x: pictureBox.x + (x / 700) * pictureBox.width, y: pictureBox.y + (y / 700) * pictureBox.height }
      }
      const from = await onScreen([175, 525])
      const to = await onScreen([315, 525])
      await sam.page.mouse.move(from.x, from.y)
      await sam.page.mouse.down()
      await sam.page.mouse.move(to.x, to.y, { steps: 6 })
      await expect(sam.page.locator('.live-map-layer .token-drag-path')).toHaveCount(1)
      const z = await sam.page.evaluate(() => {
        const zOf = (el: Element | null | undefined) => Number(el ? getComputedStyle(el).zIndex : NaN)
        const line = document.querySelector('.live-map-layer .token-drag-path')
        return { line: zOf(line?.closest('.leaflet-pane:not(.leaflet-overlay-pane)')), cover: zOf(document.querySelector('.live-map-layer img.own-cover')?.closest('.leaflet-pane')) }
      })
      expect(z.cover).toBe(401)
      expect(z.line).toBeGreaterThan(z.cover)
      // (back where it stood: no move)
      await sam.page.mouse.move(from.x, from.y, { steps: 6 })
      await sam.page.mouse.up()
      await expect(sam.page.locator('.live-map-layer .token-drag-path')).toHaveCount(0)
    }
    // The players' picture (the TV's, the preview's, the table screen's) is the party's: both rooms uncovered, the closet not.
    await expect.poll(async () => { const f = await fog(); return f?.renderedFrom && f.imageId ? await brightness(host, f.imageId, [455, 245]) : -1 }, { timeout: 20_000 }).toBeGreaterThan(100)
    const pic = (await fog())!.imageId!
    expect(await brightness(host, pic, [175, 455])).toBeGreaterThan(100)
    expect(await brightness(host, pic, [630, 70])).toBeLessThan(40)
    // and the GM's own map has no cover of anyone's
    await expect(host.locator('.own-cover')).toHaveCount(0)
    if (process.env.SHOTS_DIR) {
      await host.screenshot({ path: `${process.env.SHOTS_DIR}/own-view-gm.png` })
      await sam.page.screenshot({ path: `${process.env.SHOTS_DIR}/own-view-phone-a.png` })
      await ash.page.screenshot({ path: `${process.env.SHOTS_DIR}/own-view-phone-b.png` })
    }

    // ---- a phone that opens late (Sam's tablet) gets its cover with the map ----
    const late = await addPhone('u-sam')
    await expect.poll(() => coveredOn(late.page, [T, LEFT, R]), { timeout: 20_000 }).toEqual([true, false, false])
    await expect.poll(() => tokensOn(late.page)).toEqual(['Bram', 'Wren'])
    phones.splice(phones.indexOf(late), 1)
    await late.ctx.close()

    // ---- one that opens late and misses every "own" message for its first 3.5 s (Ash's tablet): the party's view meanwhile, it asks again by itself, and gets its cover ----
    const deaf = await addPhone('u-ash', 3500)
    await expect.poll(() => tokensOn(deaf.page), { timeout: 20_000 }).toEqual(['Bram', 'Enemy 1', 'Wren'])
    expect(await coveredOn(deaf.page, [T, LEFT, R])).toEqual([false, false, false])
    await expect.poll(() => coveredOn(deaf.page, [T, LEFT, R]), { timeout: 30_000 }).toEqual([false, true, false])
    // (its ask as it joined, and at least one more of its own after the messages it missed)
    expect(deaf.asks).toBeGreaterThanOrEqual(2)
    phones.splice(phones.indexOf(deaf), 1)
    await deaf.ctx.close()

    // ---- the GM hides Bram's token for a while: what only he saw stays covered on Sam's phone, before, during and after ----
    await patchRecord(host, 'pins', 'ov-t-bram', { visibility: 'gm' })
    await tell(host, 'pins', 'ov-t-bram')
    // (his own stays in the fog as it was; players are sent his cells only all together, never his id)
    await expect.poll(() => (owns().at(-1)?.payload.eyes as [string, number[]][] | undefined)?.map(([id]) => id), { timeout: 20_000 }).toEqual(['ov-t-wren', OTHERS])
    expect(ownOf((await fog())!.own, L).get('ov-t-bram')).toEqual(kept.get('ov-t-bram'))
    await heardLatest(sam)
    await expect.poll(() => tokensOn(sam.page)).toEqual(['Wren'])
    expect(await coveredOn(sam.page, [T, LEFT, R])).toEqual([true, false, false])
    // Ash's character is off the map for now: he sees all the party has seen (35a), and so does Kim, who borrows it
    await heardLatest(ash)
    await expect(ash.page.locator('.own-cover')).toHaveCount(0)
    await heardLatest(kim)
    await expect(kim.page.locator('.own-cover')).toHaveCount(0)
    // shown again: everything as before
    await patchRecord(host, 'pins', 'ov-t-bram', { visibility: 'players' })
    await tell(host, 'pins', 'ov-t-bram')
    await expect.poll(() => (owns().at(-1)?.payload.eyes as [string, number[]][] | undefined)?.map(([id]) => id), { timeout: 20_000 }).toEqual(['ov-t-bram', 'ov-t-wren'])
    await heardLatest(sam)
    await expect.poll(() => tokensOn(sam.page)).toEqual(['Bram', 'Wren'])
    expect(await coveredOn(sam.page, [T, LEFT, R])).toEqual([true, false, false])
    await expect.poll(() => coveredOn(ash.page, [T, LEFT, R]), { timeout: 20_000 }).toEqual([false, true, false])

    // ---- back to Party's view: the cover goes, nothing seen is lost; Undo puts each one's own back ----
    const before = (await fog())!
    await partys.click()
    await expect.poll(async () => [(await fog())?.uncover, (await fog())?.each ?? null]).toEqual(['party', null])
    expect((await fog())!.own).toBeUndefined()
    expect((await fog())!.shapes).toEqual(before.shapes)
    await expect(sam.page.locator('.own-cover')).toHaveCount(0, { timeout: 20_000 })
    await expect.poll(() => tokensOn(sam.page)).toEqual(['Bram', 'Enemy 1', 'Wren'])
    await host.locator('.undo-toast').filter({ hasText: 'Party’s view' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await fog())?.each).toBe(true)
    expect((await fog())!.own).toEqual(before.own)
    expect((await fog())!.shapes).toEqual(before.shapes)
    await expect.poll(() => coveredOn(sam.page, [T, LEFT, R]), { timeout: 20_000 }).toEqual([true, false, false])
    await expect.poll(() => tokensOn(sam.page)).toEqual(['Bram', 'Wren'])

    // ---- the mode switched off elsewhere (another device's write arriving by sync), no word said to take covers off: the next list of pins does ----
    const fromHere = gm.sent.length
    await patchRecord(host, 'maps', mapId, { fog: { ...(await fog())!, each: undefined, own: undefined } })
    await tell(host, 'maps', mapId)
    await expect.poll(() => maps().at(-1)?.payload.rules, { timeout: 20_000 }).toEqual({ turns: true })
    await expect(sam.page.locator('.own-cover')).toHaveCount(0, { timeout: 20_000 })
    await expect(ash.page.locator('.own-cover')).toHaveCount(0)
    await expect.poll(() => tokensOn(sam.page)).toEqual(['Bram', 'Enemy 1', 'Wren'])
    // ...and back in it: said again (the sender forgets what it said once the map left it), and the covers come back
    await patchRecord(host, 'maps', mapId, { fog: { ...(await fog())!, each: true, own: before.own } })
    await tell(host, 'maps', mapId)
    await expect.poll(() => coveredOn(sam.page, [T, LEFT, R]), { timeout: 20_000 }).toEqual([true, false, false])
    expect(gm.sent.slice(fromHere).some((x) => x.event === 'own')).toBe(true)

    // ---- Hal, Kim's character whose page the GM keeps to themselves, put down in the bottom right room: Kim's phone covers what only Wren saw (Bram, lent to her, saw the top room) ----
    await putRows(host, 'pins', [pin('ov-t-hal', [595, 595], { label: 'Ally 1', token: { side: 'pc' }, entityId: 'ov-hal', color: '#ba68c8' })] as Row[])
    // (a new row: what reads the map's pins by its id is told too)
    await tell(host, 'pins', 'ov-t-hal', ['mapId', mapId])
    // (the live link sends Hal's token without its page; the GM's app says who plays it)
    await expect.poll(() => (maps().at(-1)?.payload.pins as { id: string; entityId?: string }[] | undefined)?.find((p) => p.id === 'ov-t-hal'), { timeout: 20_000 }).toMatchObject({ id: 'ov-t-hal' })
    expect((maps().at(-1)!.payload.pins as { id: string; entityId?: string }[]).find((p) => p.id === 'ov-t-hal')!.entityId).toBeUndefined()
    await expect.poll(() => owns().at(-1)?.payload.by, { timeout: 20_000 }).toEqual([
      ['ov-t-bram', ['u-ash', 'u-kim']],
      ['ov-t-hal', ['u-kim']],
      ['ov-t-wren', ['u-sam']],
    ])
    await heardLatest(kim)
    await expect.poll(() => coveredOn(kim.page, [T, LEFT, R]), { timeout: 20_000 }).toEqual([false, true, false])
    // the foe Bram sees is on hers (Bram's eyes are hers); the three characters are
    await expect.poll(() => tokensOn(kim.page)).toEqual(['Bram', 'Enemy 1', 'Hal', 'Wren'])

    // ---- no frame on Sam's phone showed a cover picture not ready to draw while covers came and changed ----
    const frames = await sam.page.evaluate(() => (window as unknown as { coverGaps: number; coverFrames: number }).coverFrames)
    expect(frames).toBeGreaterThan(10)
    expect(await sam.page.evaluate(() => (window as unknown as { coverGaps: number }).coverGaps)).toBe(0)

    // ---- nothing GM-only in anything the GM's app said, in any room, ever; nothing said to take a cover off ----
    const everything = JSON.stringify(gm.sent)
    for (const secret of ['ov-t-ghost', 'ov-ghost', 'ov-hal', 'ov-secret', 'Trap', 'ov-t-lurker', 'Enemy 2']) expect(everything, secret).not.toContain(secret)
    const ownSaid = owns()
    expect(ownSaid.length).toBeGreaterThan(4)
    const seenNow = seenCells((await fog())!.shapes, L)
    const players: Record<string, string[]> = { 'ov-t-wren': ['u-sam'], 'ov-t-bram': ['u-ash', 'u-kim'], 'ov-t-hal': ['u-kim'] }
    for (const x of ownSaid) {
      const text = JSON.stringify(x.payload)
      const part = readOwnPart(x.payload)
      expect(part, text.slice(0, 200)).toBeDefined()
      expect(Object.keys(x.payload).every((k) => ['id', 'part', 'of', 'asset', 'show', 'lat', 'eyes', 'foes', 'by'].includes(k))).toBe(true)
      for (const [id, runs] of part!.eyes) {
        expect(['ov-t-wren', 'ov-t-bram', 'ov-t-hal', OTHERS]).toContain(id)
        // only ground the party had uncovered (it only grew here)
        expect([...fromRuns(runs)].every((k) => seenNow.has(k))).toBe(true)
      }
      // who plays an eye: exactly its approved players and the members it is lent to, beside that eye
      for (const [id, uids] of part!.by) expect(uids).toEqual(players[id])
      // the only user ids anywhere in it are those
      const ids = text.match(/u-[a-z]+/g) ?? []
      expect(ids.every((u) => part!.by.some(([, list]) => list.includes(u)))).toBe(true)
      for (const [id, by] of part!.foes) {
        expect(id).toBe('ov-t-foe')
        expect(by).toEqual(['ov-t-bram'])
      }
    }
  } finally {
    clearInterval(relay)
    for (const c of contexts) await c.close().catch(() => {})
  }
})

test('in the app: the three choices of Uncovering fit How it lifts in What players see on a laptop 1100 and 1366 px wide, and the phone’s sheet at 390 px, nothing cut off or overlapping', async ({ page, world }) => {
  test.setTimeout(120_000)
  // (the example world's first map: the panel is the same on every map)
  const mapId = world.dump.maps[0].id
  const check = async (width: number) => {
    await page.setViewportSize({ width, height: width < 800 ? 844 : 860 })
    await open(page, `/w/${world.slug}/maps/${mapId}`)
    if (width < 800) await page.getByRole('navigation', { name: 'Map tools' }).getByRole('button', { name: 'What players see' }).click()
    else await (await mapTool(page, 'What players see')).click()
    // (on a phone the panel sits in the tool's sheet)
    const holder = (width < 800 ? page.getByRole('region', { name: 'What players see' }) : page).locator('.players-see .see-lifts')
    const radios = holder.getByRole('radiogroup', { name: 'Uncovering' }).getByRole('radio')
    await expect(radios).toHaveCount(3)
    await radios.last().scrollIntoViewIfNeeded()
    await drawn(page)
    const outer = (await holder.boundingBox())!
    const boxes = await Promise.all([0, 1, 2].map(async (i) => (await radios.nth(i).boundingBox())!))
    const words = await radios.allTextContents()
    expect(words).toEqual(['By hand', 'Party’s view', 'Each their own'])
    for (const [i, b] of boxes.entries()) {
      // inside the bar (or sheet) and the screen
      expect(b.x, `${width}: ${words[i]}`).toBeGreaterThanOrEqual(Math.max(0, outer.x) - 1)
      expect(b.x + b.width, `${width}: ${words[i]}`).toBeLessThanOrEqual(Math.min(width, outer.x + outer.width) + 1)
      // its words not cut off
      expect(await radios.nth(i).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      // no two overlapping
      for (const c of boxes.slice(i + 1)) expect(b.x + b.width <= c.x + 0.5 || c.x + c.width <= b.x + 0.5 || b.y + b.height <= c.y + 0.5 || c.y + c.height <= b.y + 0.5, `${width}: ${words[i]}`).toBe(true)
    }
    // nothing else in the part overlaps the choice
    const choice = (await holder.getByRole('radiogroup', { name: 'Uncovering' }).boundingBox())!
    const others = await holder.locator(':scope > *:not([role="radiogroup"])').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as { x: number; y: number; width: number; height: number }))
    for (const o of others) {
      if (!o.width || !o.height) continue
      const apart = o.x + o.width <= choice.x + 0.5 || choice.x + choice.width <= o.x + 0.5 || o.y + o.height <= choice.y + 0.5 || choice.y + choice.height <= o.y + 0.5
      expect(apart, `${width}: ${JSON.stringify(o)}`).toBe(true)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  for (const width of [1100, 1366, 390]) await check(width)
})

/** Which of the three rooms the fog shows (by a spot in the middle of each). */
const roomsOpen = (fog: MapFog | undefined) => {
  const open = (at: XY) => !!fog?.on && pinRevealed(fog, { position: pt(at) })
  return { T: open([455, 245]), L: open([175, 525]), R: open([525, 525]) }
}
