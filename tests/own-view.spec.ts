import { expect, test } from './fixtures'
import type { FogShape, MapFog, Pin, WorldMap } from '../src/db'
import { pinRevealed } from '../src/fog'
import type { Segment } from '../src/mapLight'
import { eyeAt, groundOf, isFoe, latticeOf, nextSeen, partyFog, seenCells, sightOf, tokenSpots, wholeMap, type Lattice } from '../src/mapSight'
import {
  coverFor,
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
  ownMessage,
  ownOf,
  ownParts,
  ownSender,
  playsOf,
  readOwnPart,
  type EyeSight,
  type OwnPart,
  type SentPin,
} from '../src/ownView'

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
const throughTheAir = (fog: MapFog, L: Lattice, sent: SentPin[], each?: EyeSight[], map?: WorldMap) => {
  const out = ownMessage(fog, L, sent, each && map ? { each, spots: (p) => tokenSpots(map, p) } : undefined)
  const parts = ownParts(out, { id: 'msg-1', asset: 'pic', show: 'show-1' })
  const heard = gatherOwn(JSON.parse(JSON.stringify(parts)).map(readOwnPart).filter(Boolean) as OwnPart[])
  return { out, parts, heard: heard === 'off' ? undefined : heard }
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
  const fog: MapFog = { on: true, shapes: [], uncover: 'own' }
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
  let r = lookOwn({ on: true, shapes: [], uncover: 'own' }, L, each, true)
  let fog: MapFog = { on: true, uncover: 'own', shapes: r.shapes!, own: r.own }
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
  const early = lookOwn({ on: true, uncover: 'own', shapes: [rect('hand-early', 'reveal', 455, 0, 700, 350)] }, L, each, true)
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

  // Bram's token gone (or hidden: no longer an eye): his entry goes; what only he saw is everyone's now.
  r = lookOwn(fog, L, eachOf(map, THREE, [a]), false)
  expect(ownOf(r.own, L).has('b')).toBe(false)
  expect(coveredKeys(forPhone(throughTheAir({ ...fog, own: r.own }, L, [a]).heard, [a], [], sam).cover)).toEqual([])
  // nobody left with anything of their own: nothing kept at all
  expect(lookOwn(fog, L, [], false).own).toBeUndefined()

  // Kept for other cells (the squares moved, the map resized): counts for nothing.
  expect(ownOf(fog.own, latticeOf(squares('own-hand', { grid: { size: 70, x: 10, y: 0, lines: true } }))).size).toBe(0)
  expect(ownOf(fog.own, latticeOf(squares('own-hand', { width: 1400 }))).size).toBe(0)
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
  const r = lookOwn({ on: true, shapes: [], uncover: 'own' }, L, each, true)
  // (a stale entry for the hidden token, and a made-up cell of covered ground for Wren, as a tampered backup might hold)
  const own = { ...r.own!, eyes: { ...r.own!.eyes, 'ov-ghost': [12, 0, 3], 'ov-a': [...r.own!.eyes['ov-a'], 1, 17, 19] } }
  const fog: MapFog = { on: true, uncover: 'own', shapes: r.shapes!, own, unseen: ['ov-lurker'] }
  // what players get on the live link, as pinsForPlayers sends it: shown, uncovered, a foe only if seen
  const party = partyOf(each)
  const sent: SentPin[] = pins
    .filter((p) => p.visibility === 'players' && pinRevealed(fog, p))
    .filter((p) => !isFoe(p) || tokenSpots(map, p as Pin & { position: XY }).some(([x, y]) => party(x, y)))
    .map((p) => ({ id: p.id, kind: p.kind, position: p.position, entityId: p.entityId, token: p.token ? { side: p.token.side } : undefined }))
  expect(sent.map((p) => p.id).sort()).toEqual(['ov-a', 'ov-b', 'ov-foe'])
  const { out, parts, heard } = throughTheAir(fog, L, sent, each, map)
  expect(out!.eyes.map(([id]) => id)).toEqual(['ov-a', 'ov-b'])
  expect(out!.foes).toEqual([['ov-foe', ['ov-b']]])
  const text = JSON.stringify(parts)
  for (const never of ['u-sam', 'u-ash', 'ov-ghost', 'ov-secret', 'ov-lurker', 'ov-ally', 'wren', 'bram', 'wall', 'unseen', 'shapes']) expect(text, never).not.toContain(never)
  // only cells the party has uncovered: none in the closet, none made up
  const seen = seenCells(fog.shapes, L)
  for (const [, runs] of out!.eyes) expect([...fromRuns(runs)].every((k) => seen.has(k))).toBe(true)
  expect([...fromRuns(out!.eyes[0][1])].some((k) => k === '17,1' || k === '18,1' || k === '19,1')).toBe(false)
  expect(seen.has('18,1')).toBe(false)
  // every key of every part is one of the fixed ones
  for (const p of parts) expect(Object.keys(p).sort()).toEqual(['asset', 'eyes', 'foes', 'id', 'lat', 'of', 'part', 'show'])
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
  // not in Each their own (Party's view, By hand, the fog off): nothing to say but "off"
  expect(ownMessage({ ...fog, uncover: 'party' }, L, sent)).toBeUndefined()
  expect(ownMessage({ ...fog, on: false }, L, sent)).toBeUndefined()
  expect(ownParts(undefined, { id: 'm', asset: 'pic', show: 's' })).toEqual([{ id: 'm', asset: 'pic', show: 's', part: 0, of: 1, off: true, eyes: [], foes: [] }])
  expect(gatherOwn([readOwnPart(ownParts(undefined, { id: 'm', asset: 'pic', show: 's' })[0])!])).toBe('off')
})

test('a phone: under its cover no pin, region or door badge is drawn, a foe only while one of its own sees it, and the other characters, allies and the party always', () => {
  const map = squares('own-phone')
  const L = latticeOf(map)
  const a = token('a', 'pc', [175, 525], { entityId: 'wren@mfeedc0de' })
  const b = token('b', 'pc', [455, 175], { entityId: 'bram' })
  const each = eachOf(map, THREE, [a, b])
  const r = lookOwn({ on: true, shapes: [], uncover: 'own' }, L, each, true)
  const fog: MapFog = { on: true, uncover: 'own', shapes: r.shapes!, own: r.own }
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

test('“Mine” is the characters a player plays themselves, by an approved claim: never a token lent to them, nor someone else’s', () => {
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
    // Bram's token lent to Sam: he may move it, but it isn't his character's eyes
    { id: 'tb', kind: 'point', position: [1, 1], entityId: 'bram', token: { side: 'pc', movers: ['u-ash', 'u-sam'] } },
    // a hireling lent to him
    { id: 'th', kind: 'point', position: [1, 1], token: { side: 'ally', movers: ['u-sam'] } },
    // a second token of Wren's (a copy on the map) is hers too
    { id: 'tw2@mfeedc0de', kind: 'point', position: [1, 1], entityId: 'wren@mfeedc0de', token: { side: 'pc' } },
  ]
  expect(eyesOfPlayer(pins, { uid: 'u-sam', plays })).toEqual(['tw', 'tw2'])
  expect(eyesOfPlayer(pins, { uid: 'u-ash', plays: playsOf({ claims }, 'u-ash') })).toEqual(['tb'])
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
  const r = lookOwn({ on: true, shapes: [], uncover: 'own' }, L, each, true)
  // (everything, every eye: then a checkerboard each, kept as the fog keeps it)
  const runs = (k: number) => [...cells].filter((_, i) => i % 5 === k)
  const fakeOwn = { lattice: r.own!.lattice, eyes: Object.fromEntries(eyes.map((id, k) => [id, toRunsOf(runs(k))])) }
  const fog: MapFog = { on: true, uncover: 'own', shapes: r.shapes!, own: fakeOwn }
  const sent: SentPin[] = eyes.map((id) => ({ id, kind: 'point', position: [10, 10], token: { side: 'pc' } }))
  const out = ownMessage(fog, L, sent)!
  const parts = ownParts(out, { id: 'big', asset: 'pic', show: 's' })
  expect(parts.length).toBeGreaterThan(1)
  expect(parts.length).toBeLessThanOrEqual(MOST_PARTS)
  for (const p of parts) expect(JSON.stringify(p).length).toBeLessThan(155_000)
  const read = (ps: OwnPart[]) => gatherOwn(JSON.parse(JSON.stringify(ps)).map(readOwnPart).filter(Boolean) as OwnPart[])
  const whole = read([...parts].reverse())
  expect(whole).not.toBe('off')
  if (whole === 'off' || !whole) throw new Error('no message')
  for (const [id, sentRuns] of out.eyes) expect(sorted(fromRuns(whole.eyes.get(id)!))).toEqual(sorted(fromRuns(sentRuns)))
  expect(read(parts.slice(1))).toBeUndefined()
  expect(read([parts[0], { ...parts[1], show: 'another' }, ...parts.slice(2)])).toBeUndefined()
  expect(read([parts[0], { ...parts[1], id: 'other' }, ...parts.slice(2)])).toBeUndefined()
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
  const ok = { id: 'm', part: 0, of: 1, asset: 'pic', show: 's', lat, eyes: [['a', [0, 0, 3]]], foes: [['f', ['a']]] }
  expect(readOwnPart(ok)).toEqual(ok)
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

test('sent as it changes: the latest only, soon after and a little apart; again when an app asks; “off” only after something else, and at the end', async () => {
  const said: OwnPart[] = []
  let n = 0
  const s = ownSender(
    async (p) => void said.push(p),
    () => `m${++n}`,
    20,
    80,
  )
  const head = { asset: 'pic', show: 's' }
  const out = (k: number) => ({ lat: { k: 'g' as const, ox: 0, oy: 0, step: 35, c0: 0, c1: 19, r0: 0, r1: 19, h: 700 }, eyes: [['a', [0, 0, k]] as [string, number[]]], foes: [] })
  // "off" before anything else was said: nothing (an app that never heard anything has nothing to take off)
  s.set(undefined, 'off', head)
  await new Promise((r) => setTimeout(r, 60))
  expect(said).toEqual([])
  // three changes in a row: one message, the last
  s.set(out(1), 'k1', head)
  s.set(out(2), 'k2', head)
  s.set(out(3), 'k3', head)
  await expect.poll(() => said.length).toBe(1)
  expect(said[0].eyes).toEqual([['a', [0, 0, 3]]])
  // the same again: nothing; asked again: the same once more, under a new id
  s.set(out(3), 'k3', head)
  await new Promise((r) => setTimeout(r, 120))
  expect(said).toHaveLength(1)
  s.again(false)
  await expect.poll(() => said.length).toBe(2)
  expect([said[1].id, said[1].eyes]).toEqual(['m2', said[0].eyes])
  // a change right after: not before 80 ms from the last
  const t = Date.now()
  s.set(out(4), 'k4', head)
  await expect.poll(() => said.length).toBe(3)
  expect(Date.now() - t).toBeGreaterThanOrEqual(60)
  // out of Each their own: "off"
  s.set(undefined, 'off', head)
  await expect.poll(() => said.length).toBe(4)
  expect(said[3].off).toBe(true)
  // the end, after something was said: "off" once more
  s.set(out(5), 'k5', head)
  await expect.poll(() => said.length).toBe(5)
  s.stop()
  await expect.poll(() => said.length).toBe(6)
  expect(said[5].off).toBe(true)
  s.set(out(6), 'k6', head)
  await new Promise((r) => setTimeout(r, 120))
  expect(said).toHaveLength(6)
  // a new app asking about a map in Party's view, on a host that never said anything: "off", in case it missed it
  const said2: OwnPart[] = []
  const s2 = ownSender(async (p) => void said2.push(p), () => 'x', 10, 10)
  s2.set(undefined, 'off', head)
  s2.again(true)
  await expect.poll(() => said2.length).toBe(1)
  expect(said2[0].off).toBe(true)
  s2.stop()
})
