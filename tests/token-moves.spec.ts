import type { Browser, BrowserContext, Page } from '@playwright/test'
import { expect, open, test, mapTool } from './fixtures'
import { fakeCloud, putRows, type CloudState } from './lib/cloud'
import { offline } from './lib/playerCopy'
import { drawn } from './lib/frames'
import { fakeRealtime } from './lib/realtime'
import { getRecord, patchRecord, putBack, type Row } from './lib/records'
import { PORT } from './lib/server'
import { readPin, tokenOut } from '../src/cloud/livePins'
import type { Combatant, MapFog, Pin, WorldMap } from '../src/db'
import { OPENINGS, TOKENS_PASS } from '../src/mapArt/openings'
import type { Segment } from '../src/mapLight'
import { lentTo, liveHealth, moversOf, playersOf, withLoan } from '../src/mapTokens.ts'
import { lightWalls, tokenWalls, tokenWallsOf, wallsOf } from '../src/mapWalls'
import { fightPlayersSee, judgeMove, listenLimit, MOVE_WHYS, readMove, readNo, readRules, readStop, rulesOut, STOP_WORDS, walkTo, WHY_WORDS, type MoveCase } from '../src/tokenMoves'

/**
 * Players moving their own tokens on a map shown to them (src/tokenMoves.ts), and the map going full
 * screen on a player's own device (src/showing.tsx LiveMapLayer, src/liveMapPlay.tsx), on a laptop.
 *
 * Without a browser: the referee's judging, reason by reason (the map shown and the token players get,
 * the sender among the token's players as the GM's device works them out, never from the try or the
 * pin, Hold still, the turn rule, inside the picture, then its way walked a square at a time, stopped by
 * walls and the fog: a Large or Gargantuan token never stands on a wall, whichever way it was drawn, wall
 * ends a hair apart are one point, and a step into covered map always says fog), doors by their picture
 * (open ones let a token through, light keeps its own walls but for a door drawn open, a failed sum isn't remembered), the snap to the middle of a square, what a try (with its way), a "no", a "stop",
 * the rules and a live pin may hold when they arrive, how often one sender is heard, who may move a
 * token (an approved claim on a player character, or the GM's loan, nothing kept on the pin; a lent token
 * moves on its own turn too), and how hurt a token is on the live link (a foe's word, a played
 * character's hit points, only in a fight players are told about).
 *
 * In the app, the GM's side (a pretend cloud says who plays whom; pretend live rooms): Show this map (live)
 * sends who may move each player character's token (and the rules), never keeping it on the pin; a
 * try heard in the GM's inbox moves the token to the middle of its square (one into the fog only as
 * far as its edge, then a fixed word says so), and every other try is answered in the GM's room with
 * a fixed word; the switches under More in the Tokens panel; a foe's health word and Wren's hit points go out in the
 * fight players are told about (again when a hit point changes what they say), and the card says what
 * players see; Wren lent to Ash on her card, Ash moving her on her own turn, and Undo taking the loan
 * back; at most ten tries a second from one sender; no full-screen map on the GM's own device.
 *
 * In the app, a player's side (a joined player's copy, pretend live rooms): the shown map opens full
 * screen over where they were, their own token (white outline) drags, waits faint, turns solid when the
 * GM's app says so, springs back with a note when turned down or unanswered, Undo asks to put it back;
 * Hold still and the turn rule stop the drag with a note; the turn chip; a foe's health word (and in the
 * strip when tapped) and their own hit points; in their own turn the chip adding up the turn's moves
 * (Undo takes one off, a new turn starts again); Back, the button to go back to
 * it, a new showing opening it again, a banner instead while they're typing, and closing when the GM
 * stops showing.
 *
 * In the app, both sides at once (two browsers, the test passing messages between their pretend live
 * rooms): on a drawn battle map with a wall, a player's drag across it stops at the wall, their phone
 * says so (and showed how far they went, past their speed, while dragging), a try straight at the wall
 * is turned down, and Undo takes it back; the GM's own drag goes anywhere, and Size on the token's card
 * makes it Large; a hireling's token lent to the player on its card is theirs to drag, and lands where
 * they put it. The GM's side alone: on a map drawn with real door pieces, open ones let a try through and
 * closed ones, a portcullis and bars stop it, and a Large token can't pass beside a closed door; a token's
 * Speed goes out only from a page players can see or a mover's own character, and the map screen asks who
 * plays whom only with Tokens open. Each test puts back what it changed (the GM's side has a browser profile of its own).
 */

test.skip(({ device }) => device !== 'laptop', 'the same on a phone')

// ---------- without a browser ----------

type Point = [number, number]
// A 700 × 700 map with squares of 70; only the left part (x below 500) is uncovered.
const FOG = { on: true, shapes: [{ id: 'f', mode: 'reveal', points: [[0, 0], [0, 500], [700, 500], [700, 0]] }] } as unknown as MapFog
const MAP = { id: 'm', visibility: 'players' as const, width: 700, height: 700, grid: { size: 70, x: 0, y: 0, lines: true }, fog: FOG }
const token = (id: string, side: 'pc' | 'ally' | 'foe', position: Point, more: Partial<Pin> = {}) =>
  ({ id, mapId: 'm', kind: 'point', position, visibility: 'players', token: { side }, ...more }) as Pin
const WREN = token('t-wren', 'pc', [595, 105], { entityId: 'wren' })
const FOE = token('t-foe', 'foe', [105, 245], { entityId: 'wren', token: { side: 'foe', movers: ['u-sam'] } as Pin['token'] })
const PLAYERS = new Map([
  ['wren', ['u-sam']],
  ['bram', ['u-sam']],
  ['isolde', ['u-ash']],
])
const base = (more: Partial<MoveCase> = {}): MoveCase => ({
  map: MAP,
  pin: WREN,
  forPlayers: new Set(['t-wren', 't-foe']),
  players: PLAYERS,
  members: new Set(['u-sam', 'u-ash']),
  rules: undefined,
  move: { uid: 'u-sam', to: [400, 300] },
  ...more,
})
const why = (c: MoveCase) => {
  const v = judgeMove(c)
  return v.ok ? 'ok' : v.why
}

test('the referee moves a token to the middle of a square, and only for one of its players', () => {
  expect(judgeMove(base())).toEqual({ ok: true, at: [385, 315] })
  expect(judgeMove(base({ move: { uid: 'u-sam', to: [100, 100] } }))).toEqual({ ok: true, at: [105, 105] })
  // 1. The map shown (to this player, when it's shown to some only), players can see it, and a token on it players get now.
  expect(why(base({ map: undefined }))).toBe('not-shown')
  expect(why(base({ map: { ...MAP, visibility: 'gm' } }))).toBe('not-shown')
  expect(why(base({ shownTo: ['u-ash'] }))).toBe('not-shown')
  expect(why(base({ shownTo: ['u-sam'] }))).toBe('ok')
  expect(why(base({ pin: undefined }))).toBe('gone')
  expect(why(base({ pin: { ...WREN, mapId: 'other' } }))).toBe('gone')
  expect(why(base({ pin: { ...WREN, token: undefined } }))).toBe('gone')
  expect(why(base({ forPlayers: new Set(['t-foe']) }))).toBe('gone')
  expect(why(base({ pin: { ...WREN, visibility: 'gm' } }))).toBe('gone')
  expect(why(base({ pin: { ...WREN, position: [595, 600] } }))).toBe('gone')
  // 2. One of its players, as this device works them out, and a member of the world.
  expect(why(base({ move: { uid: 'u-ash', to: [400, 300] } }))).toBe('not-yours')
  expect(why(base({ members: new Set(['u-ash']) }))).toBe('not-yours')
  expect(why(base({ players: new Map() }))).toBe('not-yours')
  // Who may move a token is never read from the pin: an early test build's list on a foe counts for nothing.
  expect(why(base({ pin: FOE, move: { uid: 'u-sam', to: [100, 100] } }))).toBe('not-yours')
  // 3. Hold still.
  expect(why(base({ rules: { hold: true } }))).toBe('hold')
  // 4. In a fight, only on a turn of a character the sender plays (with or without a token), unless the GM turned that off.
  const fight = (activeId?: string) => ({
    activeId,
    combatants: [
      { id: 'c-foe', name: 'Bandit', init: 18, side: 'foe' as const, conditions: [] },
      { id: 'c-wren', name: 'Wren', init: 15, side: 'pc' as const, conditions: [], entityId: 'wren' },
      { id: 'c-bram', name: 'Bram', init: 12, side: 'pc' as const, conditions: [], entityId: 'bram' },
      { id: 'c-isolde', name: 'Isolde', init: 9, side: 'pc' as const, conditions: [], entityId: 'isolde' },
    ],
  })
  expect(why(base({ fight: fight('c-foe') }))).toBe('turn')
  expect(why(base({ fight: fight('c-isolde') }))).toBe('turn')
  expect(why(base({ fight: fight('c-wren') }))).toBe('ok')
  expect(why(base({ fight: fight('c-bram') }))).toBe('ok')
  expect(why(base({ fight: fight(undefined) }))).toBe('ok')
  expect(why(base({ fight: fight('c-foe'), rules: { anyTurn: true } }))).toBe('ok')
  // Hold still comes first.
  expect(why(base({ fight: fight('c-wren'), rules: { hold: true } }))).toBe('hold')
  // 5. Inside the picture.
  expect(why(base({ move: { uid: 'u-sam', to: [-1, 100] } }))).toBe('outside')
  expect(why(base({ move: { uid: 'u-sam', to: [100, 701] } }))).toBe('outside')
  expect(why(base({ move: { uid: 'u-sam', to: [Number.NaN, 100] } }))).toBe('outside')
  // 6. Its way, walked a square at a time, goes under no fog: it stops at the last square uncovered (x 499
  // is the square whose middle is 525), and is turned down only when its first step would be covered.
  expect(judgeMove(base({ move: { uid: 'u-sam', to: [300, 600] } }))).toEqual({ ok: true, at: [385, 455], stopped: 'fog' })
  expect(judgeMove(base({ move: { uid: 'u-sam', to: [300, 499] } }))).toEqual({ ok: true, at: [385, 455], stopped: 'fog' })
  expect(why(base({ pin: { ...WREN, position: [385, 455] }, move: { uid: 'u-sam', to: [385, 600] } }))).toBe('fog')
  expect(why(base({ map: { ...MAP, fog: { ...FOG, on: false } }, move: { uid: 'u-sam', to: [300, 600] } }))).toBe('ok')
  // Every reason has its sentence, and so has a try that never got an answer.
  for (const w of [...MOVE_WHYS, 'no-answer', 'other'] as const) expect(WHY_WORDS[w]).toMatch(/^[A-Z].+\.$/)
  expect(WHY_WORDS.fog).toBe('You can’t go where the map is still covered.')
  expect(WHY_WORDS.wall).toBe('There’s a wall in the way.')
  expect(STOP_WORDS).toEqual({ wall: 'Stopped at a wall.', fog: 'Stopped at the edge of the covered map.', edge: 'Stopped at the edge of the map.' })
  expect(WHY_WORDS.turn).toBe('It isn’t your turn.')
  expect(WHY_WORDS['no-answer']).toBe('That didn’t reach your GM. Their map may not be open right now.')
})

// Walls in picture pixels (x right, y down); spots are map points [y up, x]. A 700 × 700 map, squares of 70.
const at = (x: number, y: number): Point => [700 - y, x]
const OPEN = { ...MAP, fog: undefined }
const walk = (from: Point, to: Point, walls: Segment[], via: Point[] = [], map: Parameters<typeof walkTo>[0] = OPEN, size?: string) => walkTo(map, from, via, to, walls, size)

test('walls stop a player’s token: it stops just before the wall, never slips through where two walls meet, and gets round a corner by the way it went', () => {
  // A wall right across the map, between the fourth and fifth rows (y 280).
  const across: Segment[] = [[0, 280, 700, 280]]
  // One step into the wall's square stops; a long leg (no way given) is walked a square at a time and stops just before it.
  expect(walk(at(105, 245), at(105, 315), across)).toEqual({ at: at(105, 245), stopped: 'wall' })
  expect(walk(at(105, 105), at(105, 455), across)).toEqual({ at: at(105, 245), stopped: 'wall' })
  expect(walk(at(105, 105), at(455, 595), across)).toMatchObject({ stopped: 'wall' })
  expect(walk(at(105, 105), at(455, 595), across).at[0]).toBeGreaterThan(420)
  // The referee: part of the way is a move (it stands where it got to); not leaving its spot at all is "wall".
  const wren = (x: number, y: number) => ({ pin: { ...WREN, position: at(x, y) } })
  expect(judgeMove(base({ ...wren(105, 105), map: OPEN, walls: across, move: { uid: 'u-sam', to: at(105, 455) } }))).toEqual({ ok: true, at: at(105, 245), stopped: 'wall' })
  expect(why(base({ ...wren(105, 245), map: OPEN, walls: across, move: { uid: 'u-sam', to: at(105, 455) } }))).toBe('wall')
  expect(judgeMove(base({ ...wren(105, 105), map: OPEN, walls: across, move: { uid: 'u-sam', to: at(105, 245) } }))).toEqual({ ok: true, at: at(105, 245) })
  // (on the same side, and along the wall, nothing stops it)
  expect(walk(at(105, 245), at(595, 245), across)).toEqual({ at: at(595, 245) })

  // Two walls meeting at a corner (140, 140), going right and down: the diagonal through that corner is stopped.
  const corner: Segment[] = [
    [140, 140, 280, 140],
    [140, 140, 140, 280],
  ]
  expect(walk(at(105, 105), at(175, 175), corner)).toEqual({ at: at(105, 105), stopped: 'wall' })
  // ... and so it is when the two walls are drawn as one line bending there.
  expect(walk(at(105, 105), at(175, 175), [[280, 140, 140, 140], [140, 140, 140, 280]])).toEqual({ at: at(105, 105), stopped: 'wall' })
  // Round the outside of a corner (the walls going left and down): fine, one way round is clear.
  expect(walk(at(105, 105), at(175, 175), [[0, 140, 140, 140], [140, 140, 140, 280]])).toEqual({ at: at(175, 175) })
  // Past the loose end of a wall (a doorway beside it): fine; but not when both ways round are blocked.
  expect(walk(at(105, 105), at(175, 175), [[0, 140, 140, 140]])).toEqual({ at: at(175, 175) })
  expect(walk(at(105, 105), at(175, 175), [[0, 140, 140, 140], [140, 0, 140, 138]])).toEqual({ at: at(105, 105), stopped: 'wall' })
  // A line that only grazes the end of a wall it runs beside isn't crossing it.
  expect(walk(at(105, 105), at(105, 245), [[105.5, 140, 300, 140]])).toEqual({ at: at(105, 245) })
  // A straight wall in pieces has no gap where they join.
  expect(walk(at(105, 105), at(105, 245), [[0, 140, 105, 140], [105, 140, 300, 140]])).toEqual({ at: at(105, 105), stopped: 'wall' })

  // A wall down the middle with a way round below it (it ends at y 420): straight across stops at the
  // wall; the way the drag went (down, across, up) gets there.
  const middle: Segment[] = [[280, 0, 280, 420]]
  expect(walk(at(105, 105), at(455, 105), middle)).toEqual({ at: at(245, 105), stopped: 'wall' })
  expect(walk(at(105, 105), at(455, 105), middle, [at(105, 455), at(455, 455)])).toEqual({ at: at(455, 105) })
  expect(judgeMove(base({ ...wren(105, 105), map: OPEN, walls: middle, move: { uid: 'u-sam', to: at(455, 105), via: [at(105, 455), at(455, 455)] } }))).toEqual({ ok: true, at: at(455, 105) })
  // A spot of the way off the picture is left out.
  expect(walk(at(105, 105), at(455, 105), middle, [[-500, 105], at(105, 455), at(455, 455)])).toEqual({ at: at(455, 105) })

  // The edge of the picture: on a picture 660 wide the last column's middle (665) is off it, so a token
  // stops a square short of it (told it stopped at the edge of the map, even with a wall there), or is
  // turned down as "off the map" if it can't move at all.
  const narrow = { ...OPEN, width: 660 }
  expect(walk(at(455, 105), at(655, 105), [], [], narrow)).toEqual({ at: at(595, 105), stopped: 'edge' })
  expect(walk(at(455, 105), at(655, 105), [[630, 0, 630, 700]], [], narrow)).toEqual({ at: at(595, 105), stopped: 'edge' })
  expect(judgeMove(base({ ...wren(455, 105), map: narrow, move: { uid: 'u-sam', to: at(655, 105) } }))).toEqual({ ok: true, at: at(595, 105), stopped: 'edge' })
  expect(why(base({ ...wren(595, 105), map: narrow, move: { uid: 'u-sam', to: at(655, 105) } }))).toBe('outside')

  // The fog stops it at its edge (only x below 500 is uncovered here), and a wall still stops it first.
  expect(walk(at(105, 105), at(665, 105), [], [], MAP)).toEqual({ at: at(455, 105), stopped: 'fog' })
  expect(walk(at(105, 105), at(665, 105), middle, [], MAP)).toEqual({ at: at(245, 105), stopped: 'wall' })
  // A Large token's middle stands on corners, and only its middle is looked at.
  expect(walk(at(140, 140), at(140, 420), across, [], OPEN, 'large')).toEqual({ at: at(140, 210), stopped: 'wall' })
  // On a map with no squares, it goes in steps of half a token and stops just short of the wall.
  const plain = { width: 700, height: 700 }
  const free = walk(at(100, 100), at(600, 100), middle, [], plain)
  expect(free.stopped).toBe('wall')
  expect(free.at[1]).toBeLessThan(280)
  expect(free.at[1]).toBeGreaterThan(280 - 700 / 40)
  expect(walk(at(100, 500), at(600, 500), middle, [], plain)).toEqual({ at: at(600, 500) })
})

test('a Large or Gargantuan token never stands on a wall, so it can’t slip out of a closed room along one, whichever way round the walls were drawn', () => {
  // A closed room, x 0 to 350 and y 210 to 700, drawn one way round and then the other.
  const box: Segment[] = [
    [0, 210, 350, 210],
    [350, 210, 350, 700],
    [350, 700, 0, 700],
    [0, 700, 0, 210],
  ]
  const back = box.map(([ax, ay, bx, by]) => [bx, by, ax, ay] as Segment).reverse()
  const inRoom = (p: Point) => p[1] < 350 && 700 - p[0] > 210
  for (const walls of [box, back])
    for (const size of ['large', 'gargantuan']) {
      // Up onto the top wall, along it to the corner and out: it stops before the wall, still in the room.
      const out = walk(at(280, 420), at(490, 140), walls, [at(280, 210), at(490, 210)], OPEN, size)
      expect(out, `${size}, ${walls === box ? 'one way' : 'the other way'}`).toEqual({ at: at(280, 280), stopped: 'wall' })
      expect(inRoom(out.at)).toBe(true)
      // Straight for the corner and out past it: no further than the room either.
      const corner = walk(at(210, 420), at(490, 70), walls, [at(350, 210)], OPEN, size)
      expect(corner.stopped).toBe('wall')
      expect(inRoom(corner.at)).toBe(true)
      // Inside the room it goes where it likes, and round the room's outside corner too.
      expect(walk(at(140, 420), at(280, 560), walls, [], OPEN, size)).toEqual({ at: at(280, 560) })
      expect(walk(at(280, 140), at(420, 350), walls, [at(350, 140), at(420, 210)], OPEN, size)).toEqual({ at: at(420, 350) })
    }
})

test('a wall beside a door is a wall: ends that meet are one point however their numbers came out, so a Large token can’t pass beside the door', () => {
  // A wall along y 210 cut round a closed door at x 175 (a door's ends and the wall's come from different sums).
  const door: Segment[] = [
    [0, 210, 142.10000000000002, 210],
    [142.1, 210, 207.9, 210],
    [207.89999999999998, 210, 700, 210],
  ]
  expect(walk(at(210, 140), at(210, 280), door, [], OPEN, 'large')).toEqual({ at: at(210, 140), stopped: 'wall' })
  expect(walk(at(140, 140), at(140, 280), door, [], OPEN, 'large')).toEqual({ at: at(140, 140), stopped: 'wall' })
  // The same turned 90 degrees, on a wall down x 210.
  const down: Segment[] = door.map(([ax, ay, bx, by]) => [ay, ax, by, bx])
  expect(walk(at(140, 210), at(280, 210), down, [], OPEN, 'large')).toEqual({ at: at(140, 210), stopped: 'wall' })
  // A wall's loose tip still has its small give (an open doorway a Large token's middle passes by).
  const open: Segment[] = [
    [0, 210, 142.1, 210],
    [207.9, 210, 700, 210],
  ]
  expect(walk(at(210, 140), at(210, 280), open, [], OPEN, 'large')).toEqual({ at: at(210, 280) })
})

test('doors by their picture: one drawn open lets a token through, one drawn closed, a closed gate and bars stop it, and light’s walls stay as they were but for a door drawn open', async () => {
  // What the art library draws (src/mapArt/lib/dg-doors.js), version by version.
  const passes = (asset: string) => [0, 1, 2, 3, 4, 5, 6, 7].filter((v) => TOKENS_PASS[asset](v))
  expect(passes('dg-door')).toEqual([3, 4, 5]) // swung fully open, half open, broken
  expect(passes('dg-double-door')).toEqual([1, 2, 6]) // both open, one open, one broken off
  expect(passes('dg-portcullis')).toEqual([1, 3, 5]) // raised, iron gate swung open, broken bars
  expect(passes('dg-arch')).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  expect(passes('gm-secret-door')).toEqual([])
  // Light's list is as it was: a door is a door for light, however it is drawn (src/mapWalls.ts lets light
  // through one drawn open, as a token, the one exception: see below), a closed portcullis is bars it shines through.
  const light = (asset: string) => [0, 1, 2, 3, 4, 5, 6, 7].map((v) => OPENINGS[asset](v))
  expect(light('dg-door')).toEqual(['door', 'door', 'door', 'door', 'door', 'gap', 'door', 'door'])
  expect(light('dg-double-door')).toEqual(Array(8).fill('door'))
  expect(light('dg-portcullis')).toEqual(['window', 'gap', 'window', 'window', 'window', 'gap', 'window', 'door'])
  expect(light('dg-arch')).toEqual(['gap', 'gap', 'gap', 'gap', 'door', 'gap', 'gap', 'gap'])
  // (anything left as a gap for light is open to a token too)
  for (const asset of Object.keys(OPENINGS)) for (let v = 0; v < 8; v++) if (OPENINGS[asset](v) === 'gap') expect(TOKENS_PASS[asset](v), `${asset} ${v}`).toBe(true)
  expect(Object.keys(TOKENS_PASS).sort()).toEqual(Object.keys(OPENINGS).sort())

  // The two sums over the same parts: a wall, then an open door, a closed door, a closed portcullis and a window of bars.
  const portal = (x: number, closed: boolean, stops: boolean) => ({ at: [x, 210] as [number, number], ends: [[x - 30, 210], [x + 30, 210]] as [number, number][], rotation: 0, closed, stops, freestanding: false })
  const parts = { walls: [[[0, 210], [40, 210]]] as [number, number][][], objects: [], lights: [], portals: [portal(100, true, false), portal(200, true, true), portal(300, false, true), portal(400, false, true)] } as unknown as Parameters<typeof lightWalls>[0]
  expect(lightWalls(parts)).toEqual([[0, 210, 40, 210], [70, 210, 130, 210], [170, 210, 230, 210]])
  expect(tokenWalls(parts)).toEqual([[0, 210, 40, 210], [170, 210, 230, 210], [270, 210, 330, 210], [370, 210, 430, 210]])

  // wallsOf and tokenWallsOf: worked out once for a map, again when its door's picture changes, and never kept when the sum failed.
  let sums = 0
  const fake = async () => ({
    vttParts: (d: { shapes: { asset?: string; at?: [number, number]; variant?: number }[] }) => {
      sums++
      const door = d.shapes.find((s) => s.asset === 'dg-door')!
      const v = door.variant ?? 0
      return { ...parts, portals: [{ ...portal(door.at![0], OPENINGS['dg-door'](v) === 'door', !TOKENS_PASS['dg-door'](v)), id: 'd' }] }
    },
  })
  const drawing = (variant: number) => ({ gridSize: 70, shapes: [{ id: 'd', kind: 'asset', asset: 'dg-door', at: [175, 210], size: 70, variant, seed: 1 }] })
  const map = (d: object) => ({ id: 'test-walls-map', width: 700, height: 700, drawing: d }) as unknown as WorldMap
  const closed = map(drawing(0))
  expect((await wallsOf(closed, fake)).walls).toEqual([[0, 210, 40, 210], [145, 210, 205, 210]])
  expect(await tokenWallsOf(closed, fake)).toEqual([[0, 210, 40, 210], [145, 210, 205, 210]])
  // (the same map again, or as it reads the same: not worked out again)
  await tokenWallsOf(map(drawing(0)), fake)
  expect(sums).toBe(1)
  // The door drawn open: a token goes through, and light too (a door means one thing for both, clicked or not).
  const open = map(drawing(3))
  expect((await wallsOf(open, fake)).walls).toEqual([[0, 210, 40, 210]])
  expect(await tokenWallsOf(open, fake)).toEqual([[0, 210, 40, 210]])
  expect(sums).toBe(2)
  // A sum that failed (the art library didn't load) gives only the fog's walls, and isn't remembered.
  const failing = async () => {
    throw new Error('test: no art library')
  }
  const other = map(drawing(0))
  expect(await tokenWallsOf({ ...other, id: 'test-other' }, failing)).toEqual([])
  expect(await tokenWallsOf({ ...other, id: 'test-other' }, fake)).toEqual([[0, 210, 40, 210], [145, 210, 205, 210]])
})

test('a step into covered map always says fog, wall or no wall behind it, so the fog gives nothing away', () => {
  // Only x below 280 is uncovered.
  const fog = { ...MAP, fog: { on: true, shapes: [{ id: 'f', mode: 'reveal', points: [[0, 0], [0, 280], [700, 280], [700, 0]] }] } as unknown as MapFog }
  const wall: Segment[] = [[280, 0, 280, 700]]
  for (const walls of [[], wall]) {
    expect(walk(at(245, 105), at(315, 105), walls, [], fog)).toEqual({ at: at(245, 105), stopped: 'fog' })
    expect(walk(at(105, 105), at(455, 105), walls, [], fog)).toEqual({ at: at(245, 105), stopped: 'fog' })
    expect(why(base({ pin: { ...WREN, position: at(245, 105) }, map: fog, walls, move: { uid: 'u-sam', to: at(315, 105) } }))).toBe('fog')
  }
  // ... and so does the last step, into the middle of its own square (it stood just off it, uncovered).
  const nearer = { ...MAP, fog: { on: true, shapes: [{ id: 'f', mode: 'reveal', points: [[0, 0], [0, 240], [700, 240], [700, 0]] }] } as unknown as MapFog }
  for (const walls of [[], [[240, 0, 240, 700]] as Segment[]]) expect(walk(at(239, 105), at(239, 105), walls, [], nearer)).toEqual({ at: at(239, 105), stopped: 'fog' })
  // ... and a diagonal step whose one way round goes through a covered square: the walls of that square
  // change nothing. Uncovered: x below 280, and the one square the step goes to (x 280 to 350, y 140 to 210).
  const corner = { ...MAP, fog: { on: true, shapes: [{ id: 'f', mode: 'reveal', points: [[0, 0], [0, 280], [700, 280], [700, 0]] }, { id: 'g', mode: 'reveal', points: [[490, 280], [490, 350], [560, 350], [560, 280]] }] } as unknown as MapFog }
  const hidden: Segment[] = [[280, 70, 280, 140], [280, 140, 350, 140]]
  const below: Segment = [210, 140, 280, 140]
  for (const more of [[], hidden]) {
    // the other way round is open: the step is made
    expect(walk(at(245, 105), at(315, 175), more, [], corner)).toEqual({ at: at(315, 175) })
    // the other way round has a wall players can see: stopped, the same with and without the hidden walls
    expect(walk(at(245, 105), at(315, 175), [below, ...more], [], corner)).toEqual({ at: at(245, 105), stopped: 'wall' })
  }
})

test('the turn rule is judged only on the fight players are told about', () => {
  const combatants = [
    { id: 'c-foe', name: 'Bandit', init: 18, side: 'foe', conditions: [] },
    { id: 'c-wren', name: 'Wren', init: 12, side: 'pc', conditions: [], entityId: 'wren' },
  ]
  const world = { id: 'w' }
  const session = (more: object = {}, combat: object = {}) => ({ worldId: 'w', lectern: { sceneText: '', presentIds: [], rolls: [], timers: [], combat: { round: 1, activeId: 'c-foe', combatants, ...combat }, ...more } }) as unknown as Parameters<typeof fightPlayersSee>[0]
  // The live session's fight, on the foe's turn: not Wren's to move.
  const fight = fightPlayersSee(session(), world)
  expect(fight?.activeId).toBe('c-foe')
  expect(why(base({ fight }))).toBe('turn')
  // Players are told of no fight: no live session, its Lectern shares nothing, the curtain is down,
  // another world's session, a fight not started, or no one left standing. Then a move is a move.
  for (const none of [
    fightPlayersSee(undefined, world),
    fightPlayersSee(session({ share: { off: true } }), world),
    fightPlayersSee(session(), { id: 'w', screen: { curtain: true } } as Parameters<typeof fightPlayersSee>[1]),
    fightPlayersSee(session(), { id: 'other' }),
    fightPlayersSee(session({}, { activeId: undefined }), world),
    fightPlayersSee(session({}, { combatants: combatants.map((c) => ({ ...c, defeated: true })) }), world),
  ]) {
    expect(none).toBeUndefined()
    expect(why(base({ fight: none }))).toBe('ok')
  }
  // (hiding names or conditions still tells them of the fight)
  expect(fightPlayersSee(session({ share: { hideNames: true } }), world)?.activeId).toBe('c-foe')
})

test('a try, a “no”, a “stop”, the rules and a live pin are read field by field, and one sender is heard at most ten times a second', () => {
  const ok = { pin: 't-wren', to: [400, 300], uid: 'u-sam', n: 'n1' }
  // Anything else in the message is left behind (it can't say who may move the token).
  expect(readMove({ ...ok, movers: ['u-ash'], why: 'x' })).toEqual(ok)
  // Its way: only pairs of finite numbers, at most 60.
  expect(readMove({ ...ok, via: [[1, 2], [1], ['1', 2], [Infinity, 1], 'x', [1, 2, 3], null, [3, 4], [1e9, 1]] })).toEqual({ ...ok, via: [[1, 2], [3, 4]] })
  expect(readMove({ ...ok, via: [[1], 'x'] })).toEqual(ok)
  expect(readMove({ ...ok, via: 'far' })).toEqual(ok)
  const long = Array.from({ length: 80 }, (_, i) => [i, i])
  expect(readMove({ ...ok, via: long })!.via).toEqual(long.slice(0, 60))
  // (only the first 60 are read at all: a spot after them counts for nothing)
  expect(readMove({ ...ok, via: [...Array(60).fill('x'), [1, 2]] })).toEqual(ok)
  expect(readStop({ n: 'n1', why: 'wall' })).toEqual({ n: 'n1', why: 'wall' })
  expect(readStop({ n: 'n1', why: 'fog', at: [1, 2] })).toEqual({ n: 'n1', why: 'fog' })
  expect(readStop({ n: 'n1', why: 'edge' })).toEqual({ n: 'n1', why: 'edge' })
  for (const bad of [{ n: 'n1', why: 'hold' }, { n: 'n1', why: '<b>Ha</b>' }, { why: 'wall' }, { n: 'x'.repeat(41), why: 'wall' }, null]) expect(readStop(bad), JSON.stringify(bad)).toBeUndefined()
  // A live pin: a token's size only when it is one of the words, its speed only a whole number of feet from 0 to 1000.
  const pin = (token: object) => readPin({ id: 't', label: 'Wren', kind: 'point', position: [1, 2], color: '#4fc3f7', token: { side: 'pc', movers: ['u-sam'], ...token } })?.token
  expect(pin({ size: 'large', speed: 30 })).toEqual({ side: 'pc', size: 'large', movers: ['u-sam'], speed: 30 })
  expect(pin({ size: 'huge', speed: 0 })).toEqual({ side: 'pc', size: 'huge', movers: ['u-sam'], speed: 0 })
  expect(pin({ size: 'gargantuan' })).toEqual({ side: 'pc', size: 'gargantuan', movers: ['u-sam'] })
  for (const bad of [{ size: 'colossal', speed: 30.5 }, { size: '<b>', speed: -5 }, { size: 2, speed: 1001 }, { size: null, speed: '30' }, { speed: Infinity }]) expect(pin(bad), JSON.stringify(bad)).toEqual({ side: 'pc', movers: ['u-sam'] })
  // (a speed goes only with a token someone may move)
  expect(readPin({ id: 't', label: 'E1', kind: 'point', position: [1, 2], color: '#e57373', token: { side: 'foe', speed: 30 } })?.token).toEqual({ side: 'foe' })
  for (const bad of [null, 'move', { ...ok, to: [1] }, { ...ok, to: ['1', 2] }, { ...ok, to: [Infinity, 1] }, { ...ok, to: [1e9, 1] }, { ...ok, pin: 'x'.repeat(81) }, { ...ok, uid: 'x'.repeat(65) }, { ...ok, n: undefined }, { ...ok, uid: 42 }])
    expect(readMove(bad), JSON.stringify(bad)).toBeUndefined()
  expect(readNo({ n: 'n1', why: 'fog' })).toEqual({ n: 'n1', why: 'fog' })
  expect(readNo({ n: 'n1', why: '<b>Ha</b>' })).toEqual({ n: 'n1', why: 'other' })
  expect(readNo({ why: 'fog' })).toBeUndefined()
  expect(readRules({ hold: true, turns: 'yes', extra: 1 })).toEqual({ hold: true })
  expect(readRules({ turns: true })).toEqual({ turns: true })
  expect(readRules(undefined)).toBeUndefined()
  expect(readRules([true])).toBeUndefined()
  // "In a fight, only on their own turn" starts on; Hold still starts off.
  expect(rulesOut(undefined)).toEqual({ turns: true })
  expect(rulesOut({ hold: true, anyTurn: true })).toEqual({ hold: true })
  const hear = listenLimit(10, 40, 1000)
  expect(Array.from({ length: 15 }, () => hear('u-sam', 1000)).filter(Boolean)).toHaveLength(10)
  expect(hear('u-ash', 1000)).toBe(true)
  expect(hear('u-sam', 2001)).toBe(true)
  const all = listenLimit(10, 12, 1000)
  expect(Array.from({ length: 15 }, (_, i) => all(`u-${i}`, 5)).filter(Boolean)).toHaveLength(12)
})

test('who may move a token: the players of a player character, by an approved claim, never anything kept on the pin', () => {
  const players = playersOf([
    { entityId: 'wren', userId: 'u-sam' },
    { entityId: 'wren', userId: 'u-sam' },
    { entityId: 'bram', userId: 'u-ash', pending: true },
    { entityId: 'isolde', userId: 'u-jo', approved: false },
    { entityId: 'tamsin', userId: 'u-kit', approved: true },
  ])
  expect([...players]).toEqual([
    ['wren', ['u-sam']],
    ['tamsin', ['u-kit']],
  ])
  expect(moversOf(WREN, players)).toEqual(['u-sam'])
  expect(moversOf({ ...WREN, entityId: undefined }, players)).toEqual([])
  expect(moversOf(FOE, players)).toEqual([])
  expect(moversOf({ ...WREN, entityId: 'bram' }, players)).toEqual([])
  expect(moversOf(WREN, undefined)).toEqual([])
})

test('a token lent to a player: they may move it as its own players may, on its own turn too, and a loan for a token that is gone counts for nothing', () => {
  // The GM's loans (gmScreen.tokenLoans): the foe lent to Ash, Wren to Kit as well as Sam.
  const loans = { 't-foe': ['u-ash'], 't-wren': ['u-kit', 'u-sam'], 't-gone': ['u-sam'] }
  expect(moversOf(FOE, PLAYERS, loans)).toEqual(['u-ash'])
  expect(moversOf(WREN, PLAYERS, loans)).toEqual(['u-sam', 'u-kit'])
  expect(moversOf(FOE, PLAYERS, undefined)).toEqual([])
  // (only user ids, a few at most, and nothing of an object's own make-up)
  expect(lentTo({ x: ['u-1', 'u-1', 7, '', 'u-2'] } as unknown as Record<string, string[]>, 'x')).toEqual(['u-1', 'u-2'])
  expect(lentTo({ x: Array.from({ length: 20 }, (_, i) => `u-${i}`) }, 'x')).toHaveLength(12)
  expect(lentTo({}, 'constructor')).toEqual([])
  expect(lentTo({ x: 'u-1' } as unknown as Record<string, string[]>, 'x')).toEqual([])
  // Lending and taking back: a loan for a pin that is gone is dropped on the way, and none left keeps nothing.
  const alive = (id: string) => id !== 't-gone'
  expect(withLoan(loans, 't-foe', 'u-sam', true, alive)).toEqual({ 't-foe': ['u-ash', 'u-sam'], 't-wren': ['u-kit', 'u-sam'] })
  expect(withLoan(loans, 't-foe', 'u-ash', false, alive)).toEqual({ 't-wren': ['u-kit', 'u-sam'] })
  expect(withLoan({ 't-foe': ['u-ash'] }, 't-foe', 'u-ash', false, alive)).toBeUndefined()
  expect(withLoan(undefined, 't-gone', 'u-ash', true, alive)).toBeUndefined()
  // (lent twice is lent once)
  expect(withLoan({ 't-foe': ['u-ash'] }, 't-foe', 'u-ash', true, alive)).toEqual({ 't-foe': ['u-ash'] })

  // The referee: the player it is lent to may move it, and no one else; it reads the loans it is handed
  // (the GM's own, at the time of the try), never anything in the try.
  const pet = token('t-pet', 'ally', [105, 105], { entityId: 'pet' })
  const lent = { 't-pet': ['u-ash'] }
  const c = (more: Partial<MoveCase> = {}) => base({ pin: pet, forPlayers: new Set(['t-pet']), loans: lent, move: { uid: 'u-ash', to: [175, 175] }, ...more })
  expect(judgeMove(c())).toEqual({ ok: true, at: [175, 175] })
  expect(why(c({ move: { uid: 'u-sam', to: [175, 175] } }))).toBe('not-yours')
  expect(why(c({ loans: undefined }))).toBe('not-yours')
  expect(why(c({ loans: { 't-gone': ['u-ash'] } }))).toBe('not-yours')
  // (lent to someone who isn't a member: no)
  expect(why(c({ members: new Set(['u-sam']) }))).toBe('not-yours')
  // A lent token players can't see yet still can't be moved.
  expect(why(c({ pin: { ...pet, visibility: 'gm' } }))).toBe('gone')
  expect(why(c({ pin: { ...pet, position: [595, 600] } }))).toBe('gone')
  // The turn rule, both ways: on the turn of a character the sender plays (Ash plays Isolde), or on the
  // pet's own turn (the very combatant it stands for); not on anyone else's.
  const fight = (activeId: string) => ({
    activeId,
    combatants: [
      { id: 'c-foe', name: 'Bandit', init: 18, side: 'foe' as const, conditions: [] },
      { id: 'c-pet', name: 'Pip', init: 16, side: 'ally' as const, conditions: [], entityId: 'pet' },
      { id: 'c-wren', name: 'Wren', init: 15, side: 'pc' as const, conditions: [], entityId: 'wren' },
      { id: 'c-isolde', name: 'Isolde', init: 9, side: 'pc' as const, conditions: [], entityId: 'isolde' },
    ],
  })
  expect(why(c({ fight: fight('c-isolde') }))).toBe('ok')
  expect(why(c({ fight: fight('c-pet') }))).toBe('ok')
  expect(why(c({ fight: fight('c-wren') }))).toBe('turn')
  expect(why(c({ fight: fight('c-foe') }))).toBe('turn')
  // (its own turn lets only someone who may move it: Sam, on the pet's turn, still can't)
  expect(why(c({ fight: fight('c-pet'), move: { uid: 'u-sam', to: [175, 175] } }))).toBe('not-yours')
  // A token put down for one combatant of a page two share stands for that one alone.
  const twin = token('t-pet', 'ally', [105, 105], { entityId: 'pet', token: { side: 'ally', fighter: 'c-pet2' } })
  const twins = { activeId: 'c-pet', combatants: [...fight('c-pet').combatants, { id: 'c-pet2', name: 'Pip', init: 2, side: 'ally' as const, conditions: [], entityId: 'pet' }] }
  expect(why(c({ pin: twin, fight: twins }))).toBe('turn')
  expect(why(c({ pin: twin, fight: { ...twins, activeId: 'c-pet2' } }))).toBe('ok')
  // Sam's own character on a lent token's turn: still Sam's turn rule, as before.
  expect(why(base({ fight: fight('c-pet'), loans: lent }))).toBe('turn')
})

test('how hurt a token is goes only on the live link: a foe’s word, a played character’s own hit points, and only in a fight players are told about', () => {
  const combatants = [
    { id: 'c-foe', name: 'Bandit', init: 18, side: 'foe', conditions: [], hp: 5, maxHp: 20, entityId: 'bandit' },
    { id: 'c-wren', name: 'Wren', init: 12, side: 'pc', conditions: [], hp: 18, maxHp: 24, tempHp: 5, entityId: 'wren' },
    { id: 'c-mule', name: 'Mule', init: 10, side: 'ally', conditions: [], hp: 3, maxHp: 11, entityId: 'mule' },
  ] as Combatant[]
  const world = { id: 'w' }
  const session = (more: object = {}) => ({ worldId: 'w', lectern: { sceneText: '', presentIds: [], rolls: [], timers: [], combat: { round: 1, activeId: 'c-foe', combatants }, ...more } }) as unknown as Parameters<typeof fightPlayersSee>[0]
  // What the GM's app sends of each token (pinsForPlayers: moversOf, then liveHealth on the fight players see).
  const out = (pin: Pin, fight: ReturnType<typeof fightPlayersSee>) => {
    const movers = moversOf(pin, PLAYERS)
    return tokenOut(pin.token, movers, undefined, undefined, liveHealth(pin, fight?.combatants, !!pin.entityId && !!PLAYERS.get(pin.entityId)?.length))
  }
  const foe = token('t-bandit', 'foe', [105, 245], { entityId: 'bandit' })
  const mule = token('t-mule', 'ally', [105, 105], { entityId: 'mule' })
  const unplayed = token('t-tam', 'pc', [175, 105], { entityId: 'tam' })
  const fight = fightPlayersSee(session(), world)
  expect(out(foe, fight)).toEqual({ side: 'foe', health: 'bloodied' })
  expect(out(WREN, fight)).toEqual({ side: 'pc', movers: ['u-sam'], hp: { now: 18, most: 24, temp: 5 } })
  // Foes only get a word; an ally and a character no one plays get nothing.
  expect(out(mule, fight)).toEqual({ side: 'ally' })
  expect(out(unplayed, fight)).toEqual({ side: 'pc' })
  // A token lent out that isn't a player character carries no hit points.
  expect(tokenOut(mule.token, ['u-ash'], undefined, undefined, liveHealth(mule, fight?.combatants, true))).toEqual({ side: 'ally', movers: ['u-ash'] })
  // No fight players are told about (the Lectern sharing nothing, the curtain down): neither.
  for (const none of [fightPlayersSee(session({ share: { off: true } }), world), fightPlayersSee(session(), { id: 'w', screen: { curtain: true } } as Parameters<typeof fightPlayersSee>[1])]) {
    expect(none).toBeUndefined()
    expect(out(foe, none)).toEqual({ side: 'foe' })
    expect(out(WREN, none)).toEqual({ side: 'pc', movers: ['u-sam'] })
  }
  // Arriving: a made-up word or bad hit points are dropped; a word only on a foe, hit points only on a character someone moves.
  const read = (token: object) => readPin({ id: 't', label: 'X', kind: 'point', position: [1, 2], color: '#e57373', token })?.token
  expect(read({ side: 'foe', health: 'bloodied' })).toEqual({ side: 'foe', health: 'bloodied' })
  for (const bad of ['dying', '<b>Down</b>', 3, null, ['down']]) expect(read({ side: 'foe', health: bad }), JSON.stringify(bad)).toEqual({ side: 'foe' })
  expect(read({ side: 'ally', health: 'hurt' })).toEqual({ side: 'ally' })
  expect(read({ side: 'pc', movers: ['u-sam'], health: 'hurt' })).toEqual({ side: 'pc', movers: ['u-sam'] })
  expect(read({ side: 'pc', movers: ['u-sam'], hp: { now: 18, most: 24, temp: 5 } })).toEqual({ side: 'pc', movers: ['u-sam'], hp: { now: 18, most: 24, temp: 5 } })
  for (const bad of [{ now: 18.5, most: 24 }, { now: 18, most: 0 }, { now: '18', most: 24 }, { most: 24 }, 'HP 18 / 24', [18, 24]])
    expect(read({ side: 'pc', movers: ['u-sam'], hp: bad }), JSON.stringify(bad)).toEqual({ side: 'pc', movers: ['u-sam'] })
  expect(read({ side: 'pc', hp: { now: 18, most: 24 } })).toEqual({ side: 'pc' })
  expect(read({ side: 'foe', movers: ['u-sam'], hp: { now: 18, most: 24 } })).toEqual({ side: 'foe', movers: ['u-sam'] })
})

// ---------- in the app: the GM's side ----------

type Sent = { id: string; label: string; position?: Point; token?: { side: string; movers?: string[] } }

/** A plain picture w × h, made in the page, as a PNG. */
const picture = (p: Page, w: number, h: number) =>
  p.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#6b5a45'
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

/** Rows written straight in the page, then told to the app as Dexie in another tab tells it (by their ids and the indexes they are found by). */
async function save(p: Page, table: 'pins' | 'sessions', rows: Row[]) {
  await putRows(p, table, rows)
  await p.evaluate(
    ({ table, rows }) => {
      const by = table === 'pins' ? ['mapId', 'worldId', 'entityId'] : ['worldId', 'campaignId', 'number']
      const one = (k: unknown) => ({ from: k, to: k, d: 1, l: null, r: null })
      const bc = new BroadcastChannel('x-storagemutated-1')
      for (const r of rows) bc.postMessage({ [`idb://ttrpg-campaign-manager/${table}/`]: one(r.id), ...Object.fromEntries(by.filter((i) => r[i] !== undefined).map((i) => [`idb://ttrpg-campaign-manager/${table}/${i}`, one(r[i])])) })
      bc.close()
    },
    { table, rows },
  )
}

test('the GM’s app is the referee: a player’s try moves their own token, any other try gets a fixed word back', async ({ browser }) => {
  test.setTimeout(240_000)
  let context: BrowserContext | undefined
  try {
    context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
    await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const page = await context.newPage()
    const gm = await fakeRealtime(page)
    await page.goto('/')
    await page.getByRole('button', { name: /New world/ }).click()
    await page.getByLabel('Name').fill('Test token moves')
    await page.getByLabel(/Just building it for now/).check()
    await page.getByRole('button', { name: 'Create world' }).click()
    await page.waitForURL(/\/w\/[^/]+/)
    const w = new URL(page.url()).pathname.match(/^\/w\/[^/]+/)![0]
    const worldRow = (await readAll<Row>(page, 'worlds'))[0]
    const wid = worldRow.id
    state.worldId = wid
    const now = Date.now()
    const wren = { id: 'test-wren', worldId: wid, type: 'pc', name: 'Wren', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'HP', value: '21' }], createdAt: now, updatedAt: now }
    // Isolde: a player character still GM only, that Ash will play (claimed once the map is up).
    const isolde = { ...wren, id: 'test-isolde', name: 'Isolde', visibility: 'gm', fields: [] }
    await putRows(page, 'entities', [wren, isolde])
    // A campaign, so the game tools (Tokens among them) are there.
    await putRows(page, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
    await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    // Sam plays Wren (approved); Ash has joined too, and plays no one here.
    state.world_members.push(
      { world_id: wid, user_id: 'u-sam', display_name: 'Sam', role: 'player', created_at: '2026-12-01T10:00:00Z' },
      { world_id: wid, user_id: 'u-ash', display_name: 'Ash', role: 'player', created_at: '2026-12-01T10:00:00Z' },
    )
    state.character_claims.push({ world_id: wid, entity_id: wren.id, user_id: 'u-sam', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' })

    // A 700 × 700 battle map with squares of 70, players can see it, and two tokens on it.
    await open(page, `${w}/maps`)
    await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: 'Test barrow.png', mimeType: 'image/png', buffer: Buffer.from(await picture(page, 700, 700), 'base64') })
    await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
    await page.waitForURL(/\/maps\/[^/]+$/)
    const map = (await readAll<Row & { name: string }>(page, 'maps')).find((m) => m.name === 'Test barrow')!
    await patchRecord(page, 'maps', map.id, { visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true } })
    const pin = (id: string, label: string, position: Point, token: object, more: object = {}) => ({ id, worldId: wid, mapId: map.id, label, kind: 'point', position, color: '#4fc3f7', visibility: 'players', note: '', token, ...more })
    await putRows(page, 'pins', [
      pin('test-t-wren', 'Wren', [595, 105], { side: 'pc' }, { entityId: wren.id }),
      // A foe that an early test build marked as Sam's to move: that counts for nothing.
      pin('test-t-foe', 'Enemy 1', [105, 595], { side: 'foe', movers: ['u-sam'] }, { color: '#e57373' }),
      // (a character whose page is GM only is "Ally 1" on its pin, as playersName writes it: the pin reaches strangers too)
      pin('test-t-isolde', 'Ally 1', [595, 385], { side: 'pc' }, { entityId: isolde.id, color: '#81c784' }),
    ])
    await open(page, `${w}/maps/${map.id}`)
    await (await mapTool(page, 'Show this map (live)')).click()
    await expect(page.locator('.map-live-chip')).toBeVisible()

    // Show this map (live): who may move each token goes out with it (Sam, for Wren alone), and the rules.
    const lastMap = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}`).at(-1)?.payload
    const sentPins = () => (lastMap()?.pins as Sent[] | undefined)?.map((x) => [x.label, x.token?.movers ?? null, x.position]).sort()
    await expect.poll(sentPins, { timeout: 20_000 }).toEqual([
      ['Ally 1', null, [595, 385]],
      ['Enemy 1', null, [105, 595]],
      ['Wren', ['u-sam'], [595, 105]],
    ])
    expect(lastMap()?.rules).toEqual({ turns: true })

    // Ash's claim on Isolde is approved while the map is up; the GM shows it again: who plays whom is
    // asked again, so Ash may move her token, and the members' live link names her (never her pin).
    state.character_claims.push({ world_id: wid, entity_id: isolde.id, user_id: 'u-ash', player_notes: '', approved: true, claimed_at: '2026-12-01T11:00:00Z' })
    // (A moment passes before the GM shows it again, as at any table. Parts of the screen that ask the cloud the same thing
    // within 150 ms share one answer, src/cloud/oneAnswer.ts: shown again in the very instant the claim landed, on a busy
    // machine, the app was handed the answer fetched just before it, and Isolde stayed “Ally 1” until the next minute's ask.)
    await page.waitForTimeout(400)
    const shown = (await getRecord(page, 'worlds', wid))!.showing as Row
    await patchRecord(page, 'worlds', wid, { showing: { ...shown, id: 'test-shown-again' } })
    await page.evaluate((id) => {
      const bc = new BroadcastChannel('x-storagemutated-1')
      bc.postMessage({ 'idb://ttrpg-campaign-manager/worlds/': { from: id, to: id, d: 1, l: null, r: null } })
      bc.close()
    }, wid)
    await expect.poll(sentPins, { timeout: 20_000 }).toEqual([
      ['Enemy 1', null, [105, 595]],
      ['Isolde', ['u-ash'], [595, 385]],
      ['Wren', ['u-sam'], [595, 105]],
    ])
    // (her page is GM only: no page id goes with her)
    expect((lastMap()?.pins as (Sent & { entityId?: string })[]).find((x) => x.id === 'test-t-isolde')?.entityId).toBeUndefined()
    expect((await getRecord(page, 'pins', 'test-t-isolde'))!.label).toBe('Ally 1')
    // ... and is never kept on the pin.
    expect((await getRecord(page, 'pins', 'test-t-wren'))!.token).toEqual({ side: 'pc' })
    // No full-screen map on the GM's own device.
    await expect(page.locator('.live-map-layer')).toHaveCount(0)

    await expect.poll(() => [...gm.joined]).toContain(`realtime:gm:${wid}`)
    const tryMove = (n: string, pinId: string, to: Point, uid = 'u-sam', more: object = {}) => gm.say(`gm:${wid}`, 'token-move', { pin: pinId, to, uid, n, ...more })
    const noes = () => gm.sent.filter((x) => x.event === 'token-no').map((x) => [x.topic, x.payload.n, x.payload.why])
    const answered = async (n: string, word: string) => expect.poll(() => noes().filter((x) => x[1] === n)).toEqual([[`realtime:table:${wid}`, n, word]])
    const at = async (id: string) => (await getRecord(page, 'pins', id))!.position

    // Sam moves Wren: to the middle of the square, and the live pins carry it at once.
    await tryMove('t1', 'test-t-wren', [400, 300])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 315])
    await expect.poll(sentPins).toContainEqual(['Wren', ['u-sam'], [385, 315]])
    // No note on the GM's screen for a player's move.
    await expect(page.locator('.undo-toast').filter({ hasText: /moved/ })).toHaveCount(0)

    // Anyone else's try gets one of the fixed words back, in the GM's room only, and moves nothing.
    await tryMove('t2', 'test-t-wren', [100, 100], 'u-ash')
    await answered('t2', 'not-yours')
    // Saying who may move it in the try changes nothing either.
    await tryMove('t3', 'test-t-wren', [100, 100], 'u-ash', { movers: ['u-ash'] })
    await answered('t3', 'not-yours')
    // The foe's old list on the pin counts for nothing.
    await tryMove('t4', 'test-t-foe', [300, 300])
    await answered('t4', 'not-yours')
    await tryMove('t5', 'test-t-wren', [-10, 300])
    await answered('t5', 'outside')
    await tryMove('t6', 'no-such-token', [100, 100])
    await answered('t6', 'gone')
    // Only the left part uncovered: a try into the fog stops at its edge (the live pins go at once, then
    // a fixed word saying why, in the GM's room only), and one that can't take a step into it is turned down.
    const fogged = await patchRecord(page, 'maps', map.id, { fog: { on: true, shapes: [{ id: 'test-fog', mode: 'reveal', points: [[0, 0], [0, 500], [700, 500], [700, 0]] }] } })
    const stops = () => gm.sent.filter((x) => x.event === 'token-stop')
    await tryMove('t7', 'test-t-wren', [300, 600])
    await expect.poll(() => at('test-t-wren')).toEqual([315, 455])
    await expect.poll(() => stops().map((x) => [x.topic, x.payload])).toEqual([[`realtime:table:${wid}`, { n: 't7', why: 'fog' }]])
    await expect.poll(sentPins).toContainEqual(['Wren', ['u-sam'], [315, 455]])
    expect(noes().filter((x) => x[1] === 't7')).toEqual([])
    await tryMove('t7b', 'test-t-wren', [315, 600])
    await answered('t7b', 'fog')
    expect(await at('test-t-wren')).toEqual([315, 455])
    expect(JSON.stringify(gm.sent.filter((x) => x.event === 'token-no' || x.event === 'token-stop').map((x) => x.payload))).not.toMatch(/u-ash|u-sam|movers/)

    // The switches under More in the Tokens panel: Hold still (off to start with) and "only on their own turn" (on).
    await (await mapTool(page, 'Tokens')).click()
    // (under More in the Tokens panel: the bar above the map is one row)
    const more = page.locator('.tokens-panel .tokens-more')
    if ((await more.getAttribute('open')) === null) await more.locator('summary').click()
    const hold = more.getByRole('switch', { name: 'Hold still' })
    const turns = more.getByRole('switch', { name: 'In a fight, only on their own turn' })
    await expect(hold).toHaveAttribute('aria-checked', 'false')
    await expect(turns).toHaveAttribute('aria-checked', 'true')
    await hold.click()
    await expect(hold).toHaveAttribute('aria-checked', 'true')
    expect(((await getRecord(page, 'worlds', wid))!.gmScreen as { tokenRules?: object }).tokenRules).toEqual({ hold: true })
    await expect.poll(() => lastMap()?.rules).toEqual({ hold: true, turns: true })
    await tryMove('t8', 'test-t-wren', [400, 100])
    await answered('t8', 'hold')
    await hold.click()
    await expect.poll(() => lastMap()?.rules).toEqual({ turns: true })

    // A fight in the session the GM is live with, on the foe's turn.
    const campaignId = 'test-campaign'
    const fight = (activeId: string) => ({
      round: 1,
      activeId,
      combatants: [
        { id: 'c-foe', name: 'Bandit', init: 18, side: 'foe', conditions: [] },
        { id: 'c-wren', name: 'Wren', init: 12, side: 'pc', conditions: [], entityId: wren.id },
      ],
    })
    const session = { id: 'test-fight', worldId: wid, campaignId, number: 99, title: 'Test fight', date: '', notes: '', recap: '', visibility: 'gm', entityIds: [], recordings: [], startedAt: now, lectern: { sceneText: '', presentIds: [], rolls: [], timers: [], combat: fight('c-foe') } }
    await putRows(page, 'sessions', [session])
    // Not live yet (only in hand): players are told of no fight, so it isn't anyone's turn for them.
    await tryMove('t9a', 'test-t-wren', [400, 100])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 105])
    await page.evaluate(([w, s]) => sessionStorage.setItem(`codex.liveSession.${w}`, s), [wid, session.id])
    await tryMove('t9', 'test-t-wren', [400, 300])
    await answered('t9', 'turn')
    // The Lectern sharing nothing, or the curtain down: no fight for players, so no turn rule either.
    await putRows(page, 'sessions', [{ ...session, lectern: { ...session.lectern, share: { off: true } } }])
    await tryMove('t9b', 'test-t-wren', [400, 300])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 315])
    await putRows(page, 'sessions', [session])
    const curtainUp = await patchRecord(page, 'worlds', wid, { screen: { curtain: true } })
    await tryMove('t9c', 'test-t-wren', [100, 100])
    await expect.poll(() => at('test-t-wren')).toEqual([105, 105])
    await putBack(page, 'worlds', [[wid, curtainUp]])
    await tryMove('t9d', 'test-t-wren', [400, 300])
    await answered('t9d', 'turn')
    // Off: any time.
    await turns.click()
    await expect(turns).toHaveAttribute('aria-checked', 'false')
    expect(((await getRecord(page, 'worlds', wid))!.gmScreen as { tokenRules?: object }).tokenRules).toEqual({ anyTurn: true })
    await expect.poll(() => lastMap()?.rules).toEqual({})
    await tryMove('t10', 'test-t-wren', [400, 100])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 105])
    // On again, and Wren's turn.
    await turns.click()
    await putRows(page, 'sessions', [{ ...session, lectern: { ...session.lectern, combat: fight('c-wren') } }])
    await tryMove('t11', 'test-t-wren', [400, 300])
    await expect.poll(() => at('test-t-wren')).toEqual([385, 315])
    expect(noes().filter((x) => ['t1', 't7', 't9a', 't9b', 't9c', 't10', 't11'].includes(String(x[1])))).toEqual([])
    expect(stops()).toHaveLength(1)

    // In the fight players are told about, the live pins say how hurt the foe looks (its token stands for
    // it) and Wren's own hit points, and go again when a hit point changes what they say; never on the pin.
    const hurt = (foeHp: number, activeId = 'c-wren', more: object = {}) => ({
      ...session,
      lectern: { ...session.lectern, ...more, combat: { ...fight(activeId), combatants: fight(activeId).combatants.map((c) => (c.id === 'c-foe' ? { ...c, hp: foeHp, maxHp: 20 } : { ...c, hp: 18, maxHp: 24 })) } },
    })
    const sentToken = (id: string) => (lastMap()?.pins as (Sent & { token?: object })[] | undefined)?.find((x) => x.id === id)?.token
    await save(page, 'pins', [{ ...(await getRecord(page, 'pins', 'test-t-foe'))!, token: { side: 'foe', fighter: 'c-foe' } }])
    await save(page, 'sessions', [hurt(8)])
    await expect.poll(() => sentToken('test-t-foe')).toEqual({ side: 'foe', fighter: 'c-foe', health: 'bloodied' })
    await expect.poll(() => sentToken('test-t-wren')).toEqual({ side: 'pc', movers: ['u-sam'], hp: { now: 18, most: 24 } })
    // (Isolde has a player but isn't in the fight: no hit points for her)
    expect(sentToken('test-t-isolde')).toEqual({ side: 'pc', movers: ['u-ash'] })
    // A change that says nothing new sends nothing.
    const mapsSent = () => gm.sent.filter((x) => x.event === 'map' && Array.isArray(x.payload.pins)).length
    const sendsBefore = mapsSent()
    await save(page, 'sessions', [hurt(9)])
    await page.waitForTimeout(1000)
    expect(mapsSent()).toBe(sendsBefore)
    // The Lectern sharing nothing: no fight for players, so neither goes.
    await save(page, 'sessions', [hurt(8, 'c-wren', { share: { off: true } })])
    await expect.poll(() => sentToken('test-t-foe')).toEqual({ side: 'foe', fighter: 'c-foe' })
    expect(sentToken('test-t-wren')).toEqual({ side: 'pc', movers: ['u-sam'] })
    await save(page, 'sessions', [hurt(20)])
    await expect.poll(() => sentToken('test-t-foe')).toEqual({ side: 'foe', fighter: 'c-foe', health: 'unhurt' })
    expect((await getRecord(page, 'pins', 'test-t-foe'))!.token).toEqual({ side: 'foe', fighter: 'c-foe' })
    expect((await getRecord(page, 'pins', 'test-t-wren'))!.token).toEqual({ side: 'pc' })
    // The foe's card says what players see.
    const panel = page.locator('.tokens-panel')
    const card = panel.locator('.token-card')
    await panel.locator('.token-row').filter({ hasText: /Bandit|Enemy 1/ }).getByRole('button').first().click()
    // (with its hit points, which are the GM's own: only on this screen)
    await expect(card.locator('.token-health-note')).toHaveText('20 of 20 · players see Unhurt')
    // The GM's own map says it under the foe, as players see it.
    await expect(page.locator('.map-token.side-foe .map-token-health')).toHaveText('Unhurt')
    // The party list's short note: who moves Wren.
    await expect(panel.locator('.token-row').filter({ hasText: 'Wren' }).locator('.token-row-note')).toHaveText('moved by Sam')

    // Lending: Wren's card says who moves her, and lets the GM lend her to Ash too (never on the pin).
    await panel.locator('.token-row').filter({ hasText: 'Wren' }).getByRole('button').first().click()
    await expect(card.locator('.token-movers')).toHaveText('Moved by: Sam')
    await expect(card.getByRole('checkbox', { name: 'Let Sam move this' })).toHaveCount(0)
    // (a click: the box follows the saved loan a moment later)
    await card.getByRole('checkbox', { name: 'Let Ash move this' }).click()
    await expect(card.getByRole('checkbox', { name: 'Let Ash move this' })).toBeChecked()
    await expect(card.locator('.token-movers')).toHaveText('Moved by: Sam, and lent to Ash')
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/token-lent-gm.png` })
    await expect.poll(async () => ((await getRecord(page, 'worlds', wid))!.gmScreen as { tokenLoans?: object }).tokenLoans).toEqual({ 'test-t-wren': ['u-ash'] })
    await expect.poll(() => sentToken('test-t-wren')).toEqual({ side: 'pc', movers: ['u-sam', 'u-ash'], hp: { now: 18, most: 24 } })
    expect((await getRecord(page, 'pins', 'test-t-wren'))!.token).toEqual({ side: 'pc' })
    // Ash moves her on her own turn (the very combatant her token stands for), not on the foe's.
    await tryMove('t13', 'test-t-wren', [400, 100], 'u-ash')
    await expect.poll(() => at('test-t-wren')).toEqual([385, 105])
    await save(page, 'sessions', [hurt(20, 'c-foe')])
    await tryMove('t14', 'test-t-wren', [400, 300], 'u-ash')
    await answered('t14', 'turn')
    await save(page, 'sessions', [hurt(20)])
    // Undo takes the loan back: Ash can't move her any more.
    await page.locator('.undo-toast').filter({ hasText: 'Ash can move “Wren” now.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => ((await getRecord(page, 'worlds', wid))!.gmScreen as { tokenLoans?: object }).tokenLoans).toBeUndefined()
    await expect(card.locator('.token-movers')).toHaveText('Moved by: Sam')
    await expect.poll(() => sentToken('test-t-wren')).toEqual({ side: 'pc', movers: ['u-sam'], hp: { now: 18, most: 24 } })
    await tryMove('t15', 'test-t-wren', [400, 300], 'u-ash')
    await answered('t15', 'not-yours')
    expect(await at('test-t-wren')).toEqual([385, 105])

    // Made-up senders are dropped before they count: forty-five of them don't stop Sam's next try, and get no answer.
    await page.waitForTimeout(1100)
    for (let i = 0; i < 45; i++) await tryMove(`x${i}`, 'test-t-wren', [100, 100], `u-made-up-${i}`)
    await tryMove('t12', 'test-t-wren', [100, 300])
    await expect.poll(() => at('test-t-wren')).toEqual([105, 315])
    expect(noes().filter((x) => String(x[1]).startsWith('x'))).toEqual([])

    // Fifteen tries at once from one sender: ten are heard.
    await page.waitForTimeout(1100)
    for (let i = 0; i < 15; i++) await tryMove(`r${i}`, 'test-t-wren', [100, 100], 'u-ash')
    await expect.poll(() => noes().filter((x) => String(x[1]).startsWith('r')).length).toBe(10)
    await page.waitForTimeout(800)
    expect(noes().filter((x) => String(x[1]).startsWith('r'))).toHaveLength(10)
    await putBack(page, 'maps', [[map.id, { ...fogged }]])
  } finally {
    await context?.close()
  }
})

// ---------- in the app: a player's side ----------

const CLOUD = 'feedc0de-2222-4222-8222-222222222222'
const TAIL = '@mfeedc0de'
const COPY = 'member-tokenmoves'
const SHOW = (id: string) => ({ id, kind: 'image', title: 'The Glass Barrow', assetId: `tm-picture${TAIL}`, mapId: `tm-map${TAIL}`, live: true, at: Date.now() })

/** A joined player's copy of a world with a battle map up: Sam plays Wren. */
async function makeCopy(page: Page, base: Row) {
  const { cloud: _c, showing: _s, handouts: _h, spread: _p, gmScreen: _g, ...rest } = base
  const shared = {
    memberOf: CLOUD,
    fetchedAt: Date.now(),
    me: 'u-sam',
    members: [
      { userId: 'u-sam', name: 'Sam', role: 'player' },
      { userId: 'u-ash', name: 'Ash', role: 'player' },
    ],
    claims: [{ entityId: `tm-wren${TAIL}`, userId: 'u-sam', notes: '', approved: true }],
    notes: [],
    questions: [],
  }
  const now = Date.now()
  await putBack(page, 'worlds', [[COPY, { ...rest, id: COPY, shared, showing: SHOW('test-show-1'), handouts: [SHOW('test-show-1')] } as Row]])
  await putBack(page, 'maps', [[`tm-map${TAIL}`, { id: `tm-map${TAIL}`, worldId: COPY, name: 'The Glass Barrow', imageId: `tm-picture${TAIL}`, width: 700, height: 700, visibility: 'players', grid: { size: 70, x: 0, y: 0, lines: true }, createdAt: now }]])
  await putBack(page, 'entities', [[`tm-wren${TAIL}`, { id: `tm-wren${TAIL}`, worldId: COPY, type: 'pc', name: 'Wren Ashdown', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'HP', value: '21 of 27' }], createdAt: now, updatedAt: now }]])
  await page.evaluate(
    async ({ id, worldId, png }) => {
      const blob = await (await fetch(`data:image/png;base64,${png}`)).blob()
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('ttrpg-campaign-manager')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const tx = req.result.transaction('assets', 'readwrite')
          tx.objectStore('assets').put({ id, worldId, name: 'The Glass Barrow.png', mime: 'image/png', size: blob.size, blob, tags: [], visibility: 'players', createdAt: 1 })
          tx.oncomplete = () => {
            req.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      })
    },
    { id: `tm-picture${TAIL}`, worldId: COPY, png: await picture(page, 700, 700) },
  )
  return async () => {
    await putBack(page, 'worlds', [[COPY, null]])
    await putBack(page, 'maps', [[`tm-map${TAIL}`, null]])
    await putBack(page, 'entities', [[`tm-wren${TAIL}`, null]])
    await putBack(page, 'assets', [[`tm-picture${TAIL}`, null]])
  }
}

/** A new showing, saved as the GM's copy arriving would save it (and Dexie in another tab says so). */
async function showNow(page: Page, showing: Row | null) {
  await patchRecord(page, 'worlds', COPY, { showing })
  await page.evaluate((id) => {
    const one = { from: id, to: id, d: 1, l: null, r: null }
    const bc = new BroadcastChannel('x-storagemutated-1')
    bc.postMessage({ 'idb://ttrpg-campaign-manager/worlds/': one })
    bc.close()
  }, COPY)
}

/** Where a spot on the map ([y up from the bottom, x], map units) is on the screen. */
async function onScreen(page: Page, [y, x]: Point) {
  await drawn(page)
  const box = (await page.locator('.live-map-layer .leaflet-image-layer').first().boundingBox())!
  return { x: box.x + (x / 700) * box.width, y: box.y + ((700 - y) / 700) * box.height }
}

async function drag(page: Page, from: Point, to: Point) {
  const a = await onScreen(page, from)
  const b = await onScreen(page, to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 })
  await page.mouse.move(b.x, b.y, { steps: 5 })
  await page.mouse.up()
}

test('on a player’s own device a shown map opens full screen, and they move their own token through the GM’s app', async ({ page, world }) => {
  test.setTimeout(150_000)
  await offline(page)
  const rt = await fakeRealtime(page)
  // A try goes to the GM's inbox over a plain web request: kept here, and taken (or not).
  const posted: { topic: string; event: string; payload: Record<string, unknown> }[] = []
  let take = true
  await page.route(/\/realtime\/v1\/api\/broadcast\//, async (r) => {
    const m = new URL(r.request().url()).pathname.match(/broadcast\/([^/]+)\/events\/([^/]+)$/)
    posted.push({ topic: decodeURIComponent(m?.[1] ?? ''), event: decodeURIComponent(m?.[2] ?? ''), payload: r.request().postDataJSON() })
    await r.fulfill({ status: take ? 202 : 500, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/')
  const remove = await makeCopy(page, world.world as Row)
  try {
    await open(page, `/w/${COPY}`)
    // Straight to the map, full screen: Back, its title as players know it, and Live.
    const layer = page.locator('.live-map-layer')
    await expect(layer).toBeVisible()
    // A box of its own for a screen reader, with the focus on Back.
    await expect(page.getByRole('dialog', { name: 'Map: The Glass Barrow' })).toBeVisible()
    await expect(layer.getByRole('heading', { name: 'The Glass Barrow' })).toBeVisible()
    await expect(layer.getByRole('button', { name: 'Back' })).toBeVisible()
    await expect(layer.getByRole('button', { name: 'Back' })).toBeFocused()
    await expect(layer.locator('.live-map-live')).toHaveText('Live')
    await expect(layer.locator('.live-picture')).toBeVisible()
    const box = (await layer.boundingBox())!
    expect(box.width).toBe(1366)
    expect(box.height).toBe(860)

    // The GM's app says what's on the map, and who may move what: Wren is Sam's.
    await expect.poll(() => [...rt.joined]).toContain(`realtime:table:${CLOUD}`)
    // (in a fight the GM's app also sends how hurt the foe looks, and the hit points of each played character)
    const pins = (wren: Point, rules: object = { turns: true }, hurt = false) =>
      rt.say(`table:${CLOUD}`, 'map', {
        asset: 'tm-picture',
        v: 1,
        rules,
        pins: [
          { id: 'tm-t-wren', label: 'Wren', kind: 'point', position: wren, color: '#4fc3f7', token: { side: 'pc', movers: ['u-sam'], ...(hurt ? { hp: { now: 18, most: 24, temp: 5 } } : {}) }, entityId: 'tm-wren' },
          { id: 'tm-t-isolde', label: 'Isolde', kind: 'point', position: [595, 245], color: '#81c784', token: { side: 'pc', movers: ['u-ash'], ...(hurt ? { hp: { now: 3, most: 30 } } : {}) } },
          { id: 'tm-t-foe', label: 'Enemy 1', kind: 'point', position: [105, 595], color: '#e57373', token: { side: 'foe', ...(hurt ? { health: 'bloodied' } : {}) } },
        ],
      })
    pins([595, 105])
    await expect(layer.locator('.map-token')).toHaveCount(3)
    const mine = layer.locator('.map-token.mine')
    await expect(mine).toHaveCount(1)
    await expect(mine.locator('.map-token-name')).toHaveText('Wren')
    // Only their own token takes a drag.
    await expect(layer.locator('.leaflet-marker-draggable')).toHaveCount(1)
    // The strip: their character, the hit points from their own page, and Undo (nothing to undo yet).
    const strip = layer.locator('.play-strip')
    await expect(strip).toContainText('Wren')
    await expect(strip.locator('.you-hp')).toHaveText('21 of 27')
    const undo = strip.getByRole('button', { name: 'Undo' })
    await expect(undo).toBeDisabled()
    await expect(layer.locator('.turn-chip')).toHaveCount(0)
    // Its words are the page's ink, never the dark bar's pale one (cream on cream in Parchment).
    const inks = await undo.evaluate((e) => {
      const was = document.documentElement.dataset.theme
      document.documentElement.dataset.theme = 'parchment'
      const [ink, bar] = [getComputedStyle(e).color, getComputedStyle(e.closest('.play-strip')!).color]
      document.documentElement.dataset.theme = was
      return { ink, bar }
    })
    expect(inks.ink).not.toBe(inks.bar)

    // A drag: it stands there at once, faint, and the try goes to the GM's inbox, already in the middle of its square.
    const moves = () => posted.filter((x) => x.event === 'token-move')
    // (once the map has settled into its box, the tools along the bottom taking their room: the whole of it in view)
    await expect.poll(async () => {
      const [pic, box] = await Promise.all([layer.locator('.leaflet-image-layer').first().boundingBox(), layer.locator('.leaflet-container').first().boundingBox()])
      return !!pic && !!box && pic.y >= box.y - 1 && pic.y + pic.height <= box.y + box.height + 1
    }).toBe(true)
    await drag(page, [595, 105], [385, 315])
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(1)
    await expect.poll(() => moves().length).toBe(1)
    expect(moves()[0]).toMatchObject({ topic: `gm:${CLOUD}`, payload: { pin: 'tm-t-wren', to: [385, 315], uid: 'u-sam' } })
    expect(Object.keys(moves()[0].payload).sort()).toEqual(['n', 'pin', 'to', 'uid', 'via'])
    // The way it went: the squares between, diagonally (a pointer exactly on a corner may add one).
    const via = moves()[0].payload.via as Point[]
    expect(via[0]).toEqual([525, 175])
    expect(via.length).toBeGreaterThanOrEqual(2)
    expect(via.length).toBeLessThanOrEqual(3)
    // The GM's app moved it: solid again, and Undo can put it back.
    pins([385, 315])
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    await expect(undo).toBeEnabled()
    // Undo asks the same way, to where it stood before.
    await undo.click()
    await expect.poll(() => moves().length).toBe(2)
    expect(moves()[1].payload).toMatchObject({ pin: 'tm-t-wren', to: [595, 105], uid: 'u-sam' })
    pins([595, 105])
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    await expect(undo).toBeDisabled()

    // Turned down: back where it was, with the reason (only the GM's room is believed).
    await drag(page, [595, 105], [385, 595])
    await expect.poll(() => moves().length).toBe(3)
    const n3 = String(moves()[2].payload.n)
    rt.say(`members:${CLOUD}`, 'token-no', { n: n3, why: 'hold' })
    await page.waitForTimeout(400)
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(1)
    rt.say(`table:${CLOUD}`, 'token-no', { n: n3, why: 'fog' })
    await expect(layer.locator('.live-map-note')).toHaveText('You can’t go where the map is still covered.')
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    const back = await onScreen(page, [595, 105])
    const now = (await mine.boundingBox())!
    expect(Math.abs(now.x + now.width / 2 - back.x)).toBeLessThan(4)
    expect(Math.abs(now.y + now.height / 2 - back.y)).toBeLessThan(4)

    // No answer within a few seconds: back, and a note says so.
    await drag(page, [595, 105], [385, 105])
    await expect.poll(() => moves().length).toBe(4)
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(1)
    await expect(layer.locator('.live-map-note')).toHaveText('That didn’t reach your GM. Their map may not be open right now.', { timeout: 8000 })
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    // One that couldn't be sent at all goes back at once.
    take = false
    await drag(page, [595, 105], [385, 105])
    await expect(layer.locator('.live-map-note')).toHaveText('That didn’t reach your GM. Their map may not be open right now.')
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0, { timeout: 3000 })
    take = true

    // Without a drag (question 25, A11Y-3): the arrow keys carry it a square at a time and Enter puts it down, or
    // Move and a press where it goes. Either is the very same try to the GM's app, with the way it went.
    const carrying = layer.locator('.carry-bar')
    let sofar = moves().length
    await layer.locator('[data-moves="tm-t-wren"]').focus()
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight']) await page.keyboard.press(key)
    await expect(carrying).toContainText('Moving Wren')
    await expect(carrying.getByRole('status')).toContainText('15 ft')
    await page.screenshot({ path: `${process.env.SHOTS_DIR ?? 'test-results'}/move-player-keys.png` })
    expect(moves()).toHaveLength(sofar)
    await page.keyboard.press('Enter')
    await expect.poll(() => moves().length).toBe(sofar + 1)
    expect(moves()[sofar]).toMatchObject({ topic: `gm:${CLOUD}`, payload: { pin: 'tm-t-wren', to: [455, 175], uid: 'u-sam', via: [[525, 105], [455, 105]] } })
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(1)
    pins([455, 175])
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    // (Escape while carrying leaves it, and the map stays up)
    await layer.locator('[data-moves="tm-t-wren"]').focus()
    await page.keyboard.press('ArrowUp')
    await expect(carrying).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(carrying).toHaveCount(0)
    await expect(layer).toBeVisible()
    await strip.getByRole('button', { name: 'Move', exact: true }).click()
    await expect(carrying).toBeVisible()
    const spot = await onScreen(page, [595, 105])
    await page.mouse.click(spot.x, spot.y)
    await expect.poll(() => moves().length).toBe(sofar + 2)
    expect(moves()[sofar + 1].payload).toMatchObject({ pin: 'tm-t-wren', to: [595, 105], uid: 'u-sam' })
    pins([595, 105])
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    // Someone else's token, and a foe's, are never taken up.
    sofar = moves().length
    for (const id of ['tm-t-isolde', 'tm-t-foe']) {
      await layer.locator(`[data-moves="${id}"]`).focus()
      await page.keyboard.press('ArrowDown')
      await page.waitForTimeout(200)
      await expect(carrying).toHaveCount(0)
    }
    expect(moves()).toHaveLength(sofar)

    // Hold still: their token doesn't drag, and the strip says why.
    pins([595, 105], { hold: true, turns: true })
    await expect(strip).toContainText('Your GM is holding tokens still.')
    await layer.locator('[data-moves="tm-t-wren"]').focus()
    await page.keyboard.press('ArrowDown')
    await expect(carrying).toHaveCount(0)
    await expect(layer.locator('.leaflet-marker-draggable')).toHaveCount(0)
    const tries = moves().length
    await drag(page, [595, 105], [385, 105])
    await page.waitForTimeout(500)
    expect(moves()).toHaveLength(tries)

    // A fight: the foe's turn (named as players know it), then Wren's, with Wren's conditions.
    pins([595, 105])
    const table = (turnId: string) =>
      rt.say(`table:${CLOUD}`, 'table', {
        session: { id: 's1', number: 3, title: 'Into the barrow', campaignId: '' },
        combat: {
          round: 2,
          turnId,
          order: [
            { id: 'c-foe', name: 'Enemy 1', side: 'foe', tokens: ['tm-t-foe'] },
            { id: 'c-wren', name: 'Wren Ashdown', side: 'pc', entityId: 'tm-wren', conditions: ['Poisoned'], tokens: ['tm-t-wren'] },
          ],
        },
        sentAt: Date.now(),
      })
    table('c-foe')
    await expect(layer.locator('.turn-chip')).toHaveText('Enemy 1’s turn')
    await expect(layer.locator('.turn-chip')).not.toHaveClass(/yours/)
    await expect(strip).toContainText('You can move on your turn.')
    await expect(strip.locator('.tag')).toHaveText('Poisoned')
    await expect(layer.locator('.leaflet-marker-draggable')).toHaveCount(0)
    table('c-wren')
    await expect(layer.locator('.turn-chip.yours')).toHaveText('Your turn, Wren')
    await expect(layer.locator('.leaflet-marker-draggable')).toHaveCount(1)
    await expect(strip).not.toContainText('You can move on your turn.')

    // How hurt the foe looks: a word under its name (never only a colour), and in the strip when tapped.
    // Their own character's hit points in the strip; nobody else's is drawn.
    await expect(layer.locator('.map-token-health')).toHaveCount(0)
    pins([595, 105], { turns: true }, true)
    const word = layer.locator('.map-token-health')
    await expect(word).toHaveCount(1)
    await expect(word).toHaveText('Bloodied')
    await expect(word).toHaveClass(/health-bloodied/)
    await expect(strip.locator('.you-hp')).toHaveText('HP 18 / 24 +5')
    await expect(strip.locator('.tag')).toHaveText('Poisoned')
    await expect(layer).not.toContainText('3 / 30')
    await layer.locator('.map-token-icon.has-health').click()
    const looked = strip.locator('.play-strip-looked')
    await expect(looked).toContainText('Enemy 1')
    await expect(looked).toContainText('Bloodied')
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/foe-health-phone.png` })
    await looked.getByRole('button', { name: 'Put Enemy 1 away' }).click()
    await expect(looked).toHaveCount(0)

    // In Wren's own turn her moves add up toward her speed: 10 ft, then 10 more is 20 ft this turn.
    const chip = layer.locator('.token-drag-chip')
    const dragOpen = async (from: Point, to: Point) => {
      const a = await onScreen(page, from)
      const b = await onScreen(page, to)
      await page.mouse.move(a.x, a.y)
      await page.mouse.down()
      await page.mouse.move(b.x, b.y, { steps: 6 })
    }
    const turnTries = moves().length
    await dragOpen([595, 105], [455, 105])
    await expect(chip).toHaveText('10 ft this turn · 2 squares')
    await page.mouse.up()
    await expect.poll(() => moves().length).toBe(turnTries + 1)
    pins([455, 105], { turns: true }, true)
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    await dragOpen([455, 105], [315, 105])
    await expect(chip).toHaveText('20 ft this turn · 4 squares')
    await page.mouse.up()
    await expect.poll(() => moves().length).toBe(turnTries + 2)
    pins([315, 105], { turns: true }, true)
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    // Undo takes the last move's feet off again.
    await strip.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => moves().length).toBe(turnTries + 3)
    pins([455, 105], { turns: true }, true)
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    await dragOpen([455, 105], [385, 105])
    await expect(chip).toHaveText('15 ft this turn · 3 squares')
    await page.mouse.up()
    await expect.poll(() => moves().length).toBe(turnTries + 4)
    pins([385, 105], { turns: true }, true)
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    // A new turn starts from nothing (the foe's, then Wren's again next round).
    table('c-foe')
    await expect(layer.locator('.turn-chip')).toHaveText('Enemy 1’s turn')
    rt.say(`table:${CLOUD}`, 'table', {
      session: { id: 's1', number: 3, title: 'Into the barrow', campaignId: '' },
      combat: { round: 3, turnId: 'c-wren', order: [{ id: 'c-foe', name: 'Enemy 1', side: 'foe', tokens: ['tm-t-foe'] }, { id: 'c-wren', name: 'Wren Ashdown', side: 'pc', entityId: 'tm-wren', tokens: ['tm-t-wren'] }] },
      sentAt: Date.now(),
    })
    await expect(layer.locator('.turn-chip.yours')).toHaveText('Your turn, Wren')
    await dragOpen([385, 105], [315, 105])
    await expect(chip).toHaveText('5 ft this turn · 1 square')
    await page.mouse.up()
    await expect.poll(() => moves().length).toBe(turnTries + 5)
    pins([315, 105], { turns: true }, true)
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    // Out of the fight: a word and hit points no more, and each drag on its own.
    pins([595, 105])
    await expect(layer.locator('.map-token-health')).toHaveCount(0)

    // Back: where they were, with a way back to the map while it's up; a reload doesn't bring it up again.
    await layer.getByRole('button', { name: 'Back' }).click()
    await expect(layer).toHaveCount(0)
    const reopen = page.locator('.showing-reopen')
    await expect(reopen).toHaveText(/Your GM is showing: The Glass Barrow/)
    await page.reload()
    await expect(reopen).toBeVisible()
    await expect(layer).toHaveCount(0)
    await reopen.click()
    await expect(layer).toBeVisible()
    await layer.getByRole('button', { name: 'Back' }).click()
    await expect(layer).toHaveCount(0)

    // Shown again (a new showing): straight back to it, and the focus goes back where it was when it closes.
    await page.locator('#main-content').focus()
    await showNow(page, SHOW('test-show-2'))
    await expect(layer).toBeVisible()
    await expect(layer.getByRole('button', { name: 'Back' })).toBeFocused()
    // A help tip pinned open: Escape closes the tip first, then the map. (The pins again: the reload forgot them.)
    pins([595, 105])
    await layer.locator('.play-strip .help-button').first().click()
    await expect(layer.locator('.help-bubble')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(layer.locator('.help-bubble')).toHaveCount(0)
    await expect(layer).toBeVisible()
    // Escape is Back too.
    await page.keyboard.press('Escape')
    await expect(layer).toHaveCount(0)
    await expect(page.locator('#main-content')).toBeFocused()

    // Typing when the next one arrives: a banner offers it instead of taking them away.
    await page.keyboard.press('Control+k')
    const search = page.getByRole('dialog', { name: 'Search' }).getByRole('textbox')
    await expect(search).toBeFocused()
    await search.fill('Wren')
    await showNow(page, SHOW('test-show-3'))
    const banner = page.locator('.map-up-banner')
    await expect(banner).toContainText('Your GM put a map up.')
    await expect(layer).toHaveCount(0)
    await expect(search).toHaveValue('Wren')
    await page.keyboard.press('Escape')
    await banner.getByRole('button', { name: 'Open the map' }).click()
    await expect(layer).toBeVisible()
    await layer.getByRole('button', { name: 'Back' }).click()
    await expect(layer).toHaveCount(0)

    // Later: the banner goes for that showing, and the button brings the map back while it's up.
    await page.keyboard.press('Control+k')
    await search.fill('Wren')
    await showNow(page, SHOW('test-show-4'))
    await expect(banner).toContainText('Your GM put a map up.')
    await page.keyboard.press('Escape')
    await banner.getByRole('button', { name: 'Later' }).click()
    await expect(banner).toHaveCount(0)
    await expect(layer).toHaveCount(0)
    await reopen.click()
    await expect(layer).toBeVisible()

    // The GM stops showing: it closes by itself.
    await showNow(page, null)
    await expect(layer).toHaveCount(0)
    await expect(reopen).toHaveCount(0)
  } finally {
    await page.goto('/').catch(() => {})
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.includes('member-tokenmoves')) localStorage.removeItem(k)
    })
    await remove()
  }
})

// ---------- in the app: both sides at once ----------

/** A battle map drawn with one wall straight across it, between the fourth and fifth rows (picture y 280). */
const WALLED = {
  background: 'stone',
  grid: 'square',
  gridSize: 70,
  scene: 'battle',
  style: 'classic',
  outside: 'ground',
  groundBase: 'stone',
  ground: [],
  shapes: [{ id: 'test-wall', kind: 'line', style: 'wall', points: [[0, 280], [700, 280]], smooth: false }],
}

/** Where a spot on the GM's map ([y up from the bottom, x], map units) is on the GM's screen. */
async function onGmScreen(page: Page, [y, x]: Point) {
  const box = (await page.locator('.leaflet-image-layer').first().boundingBox())!
  return { x: box.x + (x / 700) * box.width, y: box.y + ((700 - y) / 700) * box.height }
}

test('on a drawn battle map a player’s drag across a wall stops at the wall and their phone says so; the GM’s own drag goes anywhere', async ({ browser, page, world }) => {
  test.setTimeout(240_000)
  // The player's side: their copy (the battle map's squares, as players get them, and no drawing), pretend live rooms.
  await offline(page)
  const rt = await fakeRealtime(page)
  const posted: { topic: string; event: string; payload: Record<string, unknown> }[] = []
  // (the test passes each try on to the GM's inbox, as the server would)
  let toGm: ((payload: Record<string, unknown>) => void) | undefined
  await page.route(/\/realtime\/v1\/api\/broadcast\//, async (r) => {
    const m = new URL(r.request().url()).pathname.match(/broadcast\/([^/]+)\/events\/([^/]+)$/)
    const x = { topic: decodeURIComponent(m?.[1] ?? ''), event: decodeURIComponent(m?.[2] ?? ''), payload: r.request().postDataJSON() }
    posted.push(x)
    if (x.event === 'token-move') toGm?.(x.payload)
    await r.fulfill({ status: 202, contentType: 'application/json', body: '{}' })
  })
  await page.goto('/')
  const remove = await makeCopy(page, world.world as Row)
  let context: BrowserContext | undefined
  let relay: ReturnType<typeof setInterval> | undefined
  try {
    // The GM's side, in a browser of its own: Sam plays Wren, whose page says "Speed: 20 ft".
    context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
    await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
    const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
    await fakeCloud(context, state)
    const host = await context.newPage()
    const gm = await fakeRealtime(host)
    await host.goto('/')
    await host.getByRole('button', { name: /New world/ }).click()
    await host.getByLabel('Name').fill('Test walls')
    await host.getByLabel(/Just building it for now/).check()
    await host.getByRole('button', { name: 'Create world' }).click()
    await host.waitForURL(/\/w\/[^/]+/)
    const w = new URL(host.url()).pathname.match(/^\/w\/[^/]+/)![0]
    const worldRow = (await readAll<Row>(host, 'worlds'))[0]
    const wid = worldRow.id
    state.worldId = wid
    const now = Date.now()
    await putRows(host, 'entities', [{ id: 'tm-wren', worldId: wid, type: 'pc', name: 'Wren Ashdown', summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [{ key: 'HP', value: '21' }, { key: 'Speed', value: '20 ft' }], createdAt: now, updatedAt: now }])
    await putRows(host, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
    await putRows(host, 'worlds', [{ ...worldRow, cloud: { enabled: true } }])
    state.world_members.push({ world_id: wid, user_id: 'u-sam', display_name: 'Sam', role: 'player', created_at: '2026-12-01T10:00:00Z' })
    state.character_claims.push({ world_id: wid, entity_id: 'tm-wren', user_id: 'u-sam', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' })
    await open(host, `${w}/maps`)
    await host.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: 'Test walls.png', mimeType: 'image/png', buffer: Buffer.from(await picture(host, 700, 700), 'base64') })
    await host.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
    await host.waitForURL(/\/maps\/[^/]+$/)
    const map = (await readAll<Row & { name: string }>(host, 'maps')).find((m) => m.name === 'Test walls')!
    // Drawn as a battle map, so its squares come from the drawing (the map keeps none of its own).
    await patchRecord(host, 'maps', map.id, { visibility: 'players', drawing: WALLED })
    await putRows(host, 'pins', [{ id: 'tm-t-wren', worldId: wid, mapId: map.id, label: 'Wren', kind: 'point', position: [595, 105], color: '#4fc3f7', visibility: 'players', note: '', token: { side: 'pc' }, entityId: 'tm-wren' }])
    await open(host, `${w}/maps/${map.id}`)
    await (await mapTool(host, 'Show this map (live)')).click()
    await expect(host.locator('.map-live-chip')).toBeVisible()

    // Show this map (live): Wren's speed goes with her token on the live link (she has a player), never on the pin.
    const maps = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}` && Array.isArray(x.payload.pins))
    const sentWren = () => (maps().at(-1)?.payload.pins as Sent[] | undefined)?.find((x) => x.id === 'tm-t-wren')
    await expect.poll(() => sentWren()?.token, { timeout: 20_000 }).toEqual({ side: 'pc', movers: ['u-sam'], speed: 20 })
    expect((await getRecord(host, 'pins', 'tm-t-wren'))!.token).toEqual({ side: 'pc' })
    await expect.poll(() => [...gm.joined]).toContain(`realtime:gm:${wid}`)
    toGm = (payload) => gm.say(`gm:${wid}`, 'token-move', payload)

    // The player opens the world: the map, full screen.
    await open(page, `/w/${COPY}`)
    const layer = page.locator('.live-map-layer')
    await expect(layer).toBeVisible()
    await expect.poll(() => [...rt.joined]).toContain(`realtime:table:${CLOUD}`)
    // From now on what the GM's app says in its room reaches the phone (the picture is the one the phone has).
    let passed = Math.max(0, gm.sent.indexOf(maps().at(-1)!))
    relay = setInterval(() => {
      for (; passed < gm.sent.length; passed++) {
        const x = gm.sent[passed]
        if (x.topic !== `realtime:table:${wid}`) continue
        if (x.event === 'map' && Array.isArray(x.payload.pins)) rt.say(`table:${CLOUD}`, 'map', { asset: 'tm-picture', v: 1, pins: x.payload.pins, rules: x.payload.rules })
        if (x.event === 'token-no' || x.event === 'token-stop') rt.say(`table:${CLOUD}`, x.event, x.payload)
      }
    }, 50)
    const mine = layer.locator('.map-token.mine')
    await expect(mine).toHaveCount(1)
    const gmAt = async () => (await getRecord(host, 'pins', 'tm-t-wren'))!.position
    const standsAt = async (spot: Point) => {
      const s = await onScreen(page, spot)
      // (asked again while the token is being drawn again: no box for a moment)
      const b = await mine.boundingBox()
      return !!b && Math.abs(b.x + b.width / 2 - s.x) < 4 && Math.abs(b.y + b.height / 2 - s.y) < 4
    }

    // Sam drags Wren down the map, across the wall: the line and the chip say how far, then that it's past her speed.
    const chip = layer.locator('.token-drag-chip')
    const start = await onScreen(page, [595, 105])
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    const two = await onScreen(page, [455, 105])
    await page.mouse.move(two.x, two.y, { steps: 6 })
    await expect(chip).toHaveText('10 ft · 2 squares')
    await expect(chip).not.toHaveClass(/over/)
    await expect(layer.locator('.token-drag-path')).toHaveCount(1)
    const six = await onScreen(page, [175, 105])
    await page.mouse.move(six.x, six.y, { steps: 8 })
    await expect(chip).toHaveText('30 ft · past your speed (20 ft)')
    await expect(chip).toHaveClass(/over/)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/wall-drag-phone.png` })
    await page.mouse.up()
    await expect(chip).toHaveCount(0)
    // The try names the squares it went through; the GM's app stops it just before the wall.
    const moves = () => posted.filter((x) => x.event === 'token-move')
    await expect.poll(() => moves().length).toBe(1)
    expect(moves()[0].payload).toMatchObject({ pin: 'tm-t-wren', to: [175, 105], uid: 'u-sam', via: [[525, 105], [455, 105], [385, 105], [315, 105], [245, 105]] })
    await expect.poll(gmAt).toEqual([455, 105])
    // The phone: it stands where it got to, and a note says why.
    await expect(layer.locator('.live-map-note')).toHaveText('Stopped at a wall.')
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    await expect.poll(() => standsAt([455, 105])).toBe(true)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/wall-stopped-phone.png` })

    // Straight at the wall again: it can't take a step, so it's turned down and springs back.
    await drag(page, [455, 105], [315, 105])
    await expect.poll(() => moves().length).toBe(2)
    await expect(layer.locator('.live-map-note')).toHaveText('There’s a wall in the way.')
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    await expect.poll(() => standsAt([455, 105])).toBe(true)
    expect(await gmAt()).toEqual([455, 105])

    // Undo: back where it stood before that drag, the way it came, through the GM's app.
    const undo = layer.locator('.play-strip').getByRole('button', { name: 'Undo' })
    await expect(undo).toBeEnabled()
    await undo.click()
    await expect.poll(() => moves().length).toBe(3)
    expect(moves()[2].payload).toMatchObject({ pin: 'tm-t-wren', to: [595, 105], via: [[525, 105]] })
    await expect.poll(gmAt).toEqual([595, 105])
    await expect.poll(() => standsAt([595, 105])).toBe(true)
    await expect(undo).toBeDisabled()
    // Nothing the phone was told named anyone or a wall.
    expect(JSON.stringify(gm.sent.filter((x) => x.event === 'token-stop' || x.event === 'token-no').map((x) => x.payload))).not.toMatch(/u-sam|test-wall|movers/)

    // The GM's own drag goes anywhere, walls or not, and their screen shows how far too ("its" speed).
    await (await mapTool(host, 'Tokens')).click()
    await expect(host.locator('.tokens-panel')).toBeVisible()
    const wide = async () => (await host.locator('.leaflet-image-layer').first().boundingBox())!.width
    const before = await wide()
    await host.locator('.leaflet-control-zoom-out').click()
    await expect.poll(wide).toBeLessThan(before * 0.7)
    await host.waitForTimeout(300)
    const a = await onGmScreen(host, [595, 105])
    const b = await onGmScreen(host, [175, 105])
    await host.mouse.move(a.x, a.y)
    await host.mouse.down()
    await host.mouse.move(b.x, b.y, { steps: 10 })
    await expect(host.locator('.token-drag-chip')).toHaveText('30 ft · past its speed (20 ft)')
    if (process.env.SHOTS_DIR) await host.screenshot({ path: `${process.env.SHOTS_DIR}/wall-drag-gm.png` })
    await host.mouse.up()
    await expect.poll(gmAt).toEqual([175, 105])

    const normal = (await mine.boundingBox())!.width
    // Size on its card: Large covers 2 × 2 squares (its top-left square stays), standing on their middle corner; Undo puts it back.
    await host.locator('.tokens-panel .token-row').filter({ hasText: 'Wren' }).getByRole('button').first().click()
    const card = host.locator('.token-card')
    await card.getByRole('combobox', { name: 'Size' }).selectOption({ label: 'Large (2 × 2 squares)' })
    await expect.poll(async () => (await getRecord(host, 'pins', 'tm-t-wren'))!.token).toEqual({ side: 'pc', size: 'large' })
    expect(await gmAt()).toEqual([140, 140])
    // (players get its size with it, and draw it twice as wide)
    await expect.poll(() => sentWren()?.token).toEqual({ side: 'pc', size: 'large', movers: ['u-sam'], speed: 20 })
    await expect.poll(async () => (await mine.boundingBox())?.width ?? 0).toBeGreaterThan(normal * 1.8)
    await host.locator('.undo-toast').filter({ hasText: 'is Large now' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(async () => (await getRecord(host, 'pins', 'tm-t-wren'))!.token).toEqual({ side: 'pc' })
    expect(await gmAt()).toEqual([175, 105])

    // Lending: a hireling's token, lent to Sam on its card ("Let Sam move this"), is Sam's to drag too.
    await save(host, 'pins', [{ id: 'tm-t-pip', worldId: wid, mapId: map.id, label: 'Pip', kind: 'point', position: [595, 385], color: '#cfd8dc', visibility: 'players', note: '', token: { side: 'ally' } }])
    const pipRow = host.locator('.tokens-panel .token-row').filter({ hasText: 'Pip' })
    await pipRow.getByRole('button').first().click()
    await expect(card.getByRole('heading')).toHaveText('Pip')
    await expect(card.locator('.token-movers')).toHaveText('Only you can move it.')
    await card.getByRole('checkbox', { name: 'Let Sam move this' }).click()
    await expect(card.getByRole('checkbox', { name: 'Let Sam move this' })).toBeChecked()
    await expect(card.locator('.token-movers')).toHaveText('Lent to Sam')
    const sentPip = () => (maps().at(-1)?.payload.pins as Sent[] | undefined)?.find((x) => x.id === 'tm-t-pip')
    await expect.poll(() => sentPip()?.token).toEqual({ side: 'ally', movers: ['u-sam'] })
    expect((await getRecord(host, 'pins', 'tm-t-pip'))!.token).toEqual({ side: 'ally' })
    // Sam's phone: Pip is theirs to move now, said to be lent in the strip.
    await expect(mine).toHaveCount(2)
    await expect(layer.locator('.play-strip')).toContainText('lent to you')
    const pipAt = async () => (await getRecord(host, 'pins', 'tm-t-pip'))!.position
    await drag(page, [595, 385], [455, 385])
    await expect.poll(() => moves().at(-1)?.payload.pin).toBe('tm-t-pip')
    // The GM's app lets it go there, and the phone shows it standing there.
    await expect.poll(pipAt).toEqual([455, 385])
    await expect(layer.locator('.map-token.mine.waiting')).toHaveCount(0)
    await expect.poll(() => sentPip()?.position).toEqual([455, 385])
    // Taken back (unticked): Pip isn't Sam's to move any more.
    await card.getByRole('checkbox', { name: 'Let Sam move this' }).click()
    await expect(card.getByRole('checkbox', { name: 'Let Sam move this' })).not.toBeChecked()
    await expect(card.locator('.token-movers')).toHaveText('Only you can move it.')
    await expect.poll(() => sentPip()?.token).toEqual({ side: 'ally' })
    await expect(mine).toHaveCount(1)
  } finally {
    clearInterval(relay)
    await context?.close()
    await page.goto('/').catch(() => {})
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.includes('member-tokenmoves')) localStorage.removeItem(k)
    })
    await remove()
  }
})

/**
 * A battle map with real door pieces. A wall along picture y 210 (x 385 to 0) with, from the left, bars,
 * a door drawn closed and one swung open; one along y 490 (x 0 to 420) with a portcullis down and an
 * iron gate swung open; and two walls down x 490 and x 630 with a closed door in each at y 175, turned
 * 90 and 270 degrees. (A door's ends and the ends of the wall cut round it come out a hair apart: 142.1
 * against 142.09999999999997 by the closed door across, 207.9 against 207.89999999999998 by the turned ones.)
 */
const DOORS = {
  ...WALLED,
  shapes: [
    { id: 'test-wall-1', kind: 'line', style: 'wall', points: [[385, 210], [0, 210]], smooth: false },
    { id: 'test-wall-2', kind: 'line', style: 'wall', points: [[0, 490], [420, 490]], smooth: false },
    { id: 'test-wall-3', kind: 'line', style: 'wall', points: [[490, 0], [490, 700]], smooth: false },
    { id: 'test-wall-4', kind: 'line', style: 'wall', points: [[630, 0], [630, 700]], smooth: false },
    ...(
      [
        ['dg-portcullis', 4, 35, 210, 0],
        ['dg-door', 0, 175, 210, 0],
        ['dg-door', 3, 315, 210, 0],
        ['dg-portcullis', 0, 105, 490, 0],
        ['dg-portcullis', 3, 245, 490, 0],
        ['dg-door', 0, 490, 175, 90],
        ['dg-door', 0, 630, 175, 270],
      ] as const
    ).map(([asset, variant, x, y, turn], i) => ({ id: `test-door-${i}`, kind: 'asset', asset, variant, at: [x, y], size: 70, seed: i + 1, turn })),
  ],
}

/**
 * The GM's side alone, in a browser of its own: a new world (pretend cloud and live rooms) where Sam has
 * joined and plays Wren (or the characters in `plays`), these pages and the GM's own screen, and a 700 × 700 map players can see,
 * drawn as `drawing`, with these tokens on it, shown to players (after `beforeShow`, on the map's page).
 */
async function gmShowing(browser: Browser, name: string, drawing: object | undefined, pages: Row[], tokens: Row[], gmScreen?: Row, plays = ['test-wren'], beforeShow?: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ baseURL: `http://localhost:${PORT}`, serviceWorkers: 'block', viewport: { width: 1366, height: 860 } })
  await context.route((url) => url.host !== `localhost:${PORT}`, (route) => route.abort())
  const state: CloudState = { worldId: '', world_members: [], player_questions: [], downtime_actions: [], character_claims: [], character_requests: [], writes: [] }
  await fakeCloud(context, state)
  const page = await context.newPage()
  const gm = await fakeRealtime(page)
  await page.goto('/')
  await page.getByRole('button', { name: /New world/ }).click()
  await page.getByLabel('Name').fill(name)
  await page.getByLabel(/Just building it for now/).check()
  await page.getByRole('button', { name: 'Create world' }).click()
  await page.waitForURL(/\/w\/[^/]+/)
  const w = new URL(page.url()).pathname.match(/^\/w\/[^/]+/)![0]
  const worldRow = (await readAll<Row>(page, 'worlds'))[0]
  const wid = worldRow.id as string
  state.worldId = wid
  const now = Date.now()
  await putRows(page, 'entities', pages.map((x) => ({ worldId: wid, summary: '', body: '', gmNotes: '', visibility: 'players', tags: [], fields: [], createdAt: now, updatedAt: now, ...x })))
  await putRows(page, 'campaigns', [{ id: 'test-campaign', worldId: wid, name: 'Test road', description: '', system: '', status: 'active', createdAt: now }])
  await putRows(page, 'worlds', [{ ...worldRow, cloud: { enabled: true }, ...(gmScreen ? { gmScreen: { ...(worldRow.gmScreen as Row), ...gmScreen } } : {}) }])
  state.world_members.push({ world_id: wid, user_id: 'u-sam', display_name: 'Sam', role: 'player', created_at: '2026-12-01T10:00:00Z' })
  for (const id of plays) state.character_claims.push({ world_id: wid, entity_id: id, user_id: 'u-sam', player_notes: '', approved: true, claimed_at: '2026-12-01T10:00:00Z' })
  await open(page, `${w}/maps`)
  await page.locator('input[type=file][accept*="dd2vtt"]').setInputFiles({ name: `${name}.png`, mimeType: 'image/png', buffer: Buffer.from(await picture(page, 700, 700), 'base64') })
  await page.getByRole('dialog').getByRole('button', { name: 'Add the map' }).click()
  await page.waitForURL(/\/maps\/[^/]+$/)
  const map = (await readAll<Row & { name: string }>(page, 'maps')).find((m) => m.name === name)!
  await patchRecord(page, 'maps', map.id, { visibility: 'players', ...(drawing ? { drawing } : { grid: { size: 70, x: 0, y: 0, lines: true } }) })
  await putRows(page, 'pins', tokens.map((x) => ({ worldId: wid, mapId: map.id, kind: 'point', color: '#4fc3f7', visibility: 'players', note: '', ...x })))
  await open(page, `${w}/maps/${map.id}`)
  await beforeShow?.(page)
  await (await mapTool(page, 'Show this map (live)')).click()
  await expect(page.locator('.map-live-chip')).toBeVisible()
  const lastMap = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}` && Array.isArray(x.payload.pins)).at(-1)?.payload
  const sent = () => lastMap()?.pins as (Sent & { token?: { speed?: number } })[] | undefined
  await expect.poll(() => sent()?.length, { timeout: 20_000 }).toBe(tokens.length)
  return { context, page, gm, wid, sent }
}

test('on a drawn map a door drawn open lets a player’s token through and one drawn closed, a portcullis or bars stop it; a Large token can’t pass beside a closed door', async ({ browser }) => {
  test.setTimeout(240_000)
  let context: BrowserContext | undefined
  try {
    // Sam's tokens (all Wren's, so all Sam's to move): one above or below each piece in a wall, and Large ones beside the closed doors.
    const tokens: [string, number, number, string?][] = [
      ['bars', 35, 175],
      ['closed-door', 175, 175],
      ['open-door', 315, 175],
      ['portcullis', 105, 455],
      ['open-gate', 245, 455],
      ['large-across', 140, 140, 'large'],
      ['large-turned-90', 420, 210, 'large'],
      ['large-turned-270', 560, 210, 'large'],
    ]
    const it = await gmShowing(
      browser,
      'Test doors',
      DOORS,
      [{ id: 'test-wren', type: 'pc', name: 'Wren' }],
      tokens.map(([id, x, y, size]) => ({ id: `test-t-${id}`, label: 'Wren', position: [700 - y, x], token: { side: 'pc', ...(size ? { size } : {}) }, entityId: 'test-wren' })),
    )
    context = it.context
    const { page, gm, wid } = it
    await expect.poll(() => it.sent()?.filter((x) => x.token?.movers?.includes('u-sam')).length).toBe(tokens.length)
    await expect.poll(() => [...gm.joined]).toContain(`realtime:gm:${wid}`)
    const at = async (id: string) => (await getRecord(page, 'pins', `test-t-${id}`))!.position
    const noFor = (n: string) => gm.sent.find((x) => x.event === 'token-no' && x.payload.n === n)?.payload.why
    // A try from where it stands to picture (x, y): where it ends up, or the word it was turned down with.
    const tryTo = async (id: string, x: number, y: number) => {
      const n = `test-${id}`
      const from = await at(id)
      await gm.say(`gm:${wid}`, 'token-move', { pin: `test-t-${id}`, to: [700 - y, x], uid: 'u-sam', n })
      await expect.poll(async () => noFor(n) ?? (JSON.stringify(await at(id)) !== JSON.stringify(from) ? 'moved' : undefined), { timeout: 10_000 }).toBeTruthy()
      return noFor(n) ?? (await at(id))
    }
    // Across a wall: through the door drawn open and the gate swung open, never the bars, the closed door or the portcullis.
    expect(await tryTo('bars', 35, 245)).toBe('wall')
    expect(await tryTo('closed-door', 175, 245)).toBe('wall')
    expect(await tryTo('open-door', 315, 245)).toEqual([455, 315])
    expect(await tryTo('portcullis', 105, 525)).toBe('wall')
    expect(await tryTo('open-gate', 245, 525)).toEqual([175, 245])
    // A Large token's middle on the corner just beside the closed door: the wall there stops it, the door turned any way.
    expect(await tryTo('large-across', 140, 280)).toBe('wall')
    expect(await tryTo('large-turned-90', 560, 210)).toBe('wall')
    expect(await tryTo('large-turned-270', 700, 210)).toBe('wall')
  } finally {
    await context?.close()
  }
})

/**
 * A battle map with a wall along picture y 210 and, in it, a door drawn shut at x 175, a secret door
 * (on the GM's drawing only) at x 315 and another door drawn shut at x 525.
 */
const CLICKED = {
  ...WALLED,
  shapes: [
    { id: 'test-wall-1', kind: 'line', style: 'wall', points: [[0, 210], [700, 210]], smooth: false },
    { id: 'test-door-a', kind: 'asset', asset: 'dg-door', variant: 0, at: [175, 210], size: 70, seed: 1, turn: 0 },
    { id: 'test-secret', kind: 'asset', asset: 'gm-secret-door', variant: 0, at: [315, 210], size: 70, seed: 2, turn: 0 },
    { id: 'test-door-b', kind: 'asset', asset: 'dg-door', variant: 0, at: [525, 210], size: 70, seed: 3, turn: 0 },
  ],
}

/** The GM's badge on the door at a spot of the map ([y up from the bottom, x]). */
async function badgeAt(page: Page, spot: Point) {
  const s = await onGmScreen(page, spot)
  const all = page.locator('.leaflet-marker-icon:has(.door-badge)')
  const middles = await all.evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().x + e.getBoundingClientRect().width / 2, e.getBoundingClientRect().y + e.getBoundingClientRect().height / 2]))
  const far = middles.map(([x, y]) => Math.hypot(x - s.x, y - s.y))
  const i = far.indexOf(Math.min(...far))
  expect(far[i], `a badge at ${spot}`).toBeLessThan(8)
  return all.nth(i)
}

test('the GM opens and shuts a door with a click: the badge flips, Undo puts it back, a player’s try goes through while it is open and is stopped once it is shut, and players see a badge only for a door unlike its picture where the map is uncovered', async ({ browser, page, world }) => {
  test.setTimeout(240_000)
  // The player's side: their copy, pretend live rooms.
  await offline(page)
  const rt = await fakeRealtime(page)
  await page.route(/\/realtime\/v1\/api\/broadcast\//, (r) => r.fulfill({ status: 202, contentType: 'application/json', body: '{}' }))
  await page.goto('/')
  const remove = await makeCopy(page, world.world as Row)
  let context: BrowserContext | undefined
  let relay: ReturnType<typeof setInterval> | undefined
  try {
    // The GM's side: Wren just above the first door, and the fog on with only the left part (x below 420) uncovered.
    const it = await gmShowing(
      browser,
      'Test opening doors',
      CLICKED,
      [{ id: 'test-wren', type: 'pc', name: 'Wren' }],
      [{ id: 'test-t-wren', label: 'Wren', position: [525, 175], token: { side: 'pc' }, entityId: 'test-wren' }],
      undefined,
      ['test-wren'],
      async (p) => {
        const id = new URL(p.url()).pathname.split('/').pop()!
        await patchRecord(p, 'maps', id, { fog: { on: true, shapes: [{ id: 'test-left', mode: 'reveal', points: [[0, 0], [0, 420], [700, 420], [700, 0]] }] } })
        await open(p, new URL(p.url()).pathname)
      },
    )
    context = it.context
    const { page: host, gm, wid } = it
    const mapId = new URL(host.url()).pathname.split('/').pop()!
    const maps = () => gm.sent.filter((x) => x.event === 'map' && x.topic === `realtime:table:${wid}` && Array.isArray(x.payload.pins))
    const doorsSent = () => maps().at(-1)?.payload.doors
    await expect.poll(() => [...gm.joined]).toContain(`realtime:gm:${wid}`)
    const doors = async () => ((await getRecord(host, 'maps', mapId))!.fog as MapFog | undefined)?.doors
    const at = async () => (await getRecord(host, 'pins', 'test-t-wren'))!.position
    const noFor = (n: string) => gm.sent.find((x) => x.event === 'token-no' && x.payload.n === n)?.payload.why
    let tries = 0
    const tryTo = async (to: Point) => {
      const n = `test-door-try-${++tries}`
      const from = await at()
      await gm.say(`gm:${wid}`, 'token-move', { pin: 'test-t-wren', to, uid: 'u-sam', n })
      await expect.poll(async () => noFor(n) ?? (JSON.stringify(await at()) !== JSON.stringify(from) ? 'moved' : undefined), { timeout: 10_000 }).toBeTruthy()
      return noFor(n) ?? (await at())
    }

    // A badge on each door, the secret one dashed; nothing is sent to players about any of them.
    await expect(host.locator('.door-badge.for-gm')).toHaveCount(3)
    await expect(host.locator('.door-badge.for-gm.secret-door')).toHaveCount(1)
    expect(doorsSent()).toEqual([])
    // Shut, the door stops Wren.
    expect(await tryTo([455, 175])).toBe('wall')

    // A click opens it, and Undo shuts it again.
    const a = () => badgeAt(host, [490, 175])
    await expect(await a()).toHaveAttribute('title', 'Door: shut. Click to open.')
    await (await a()).click()
    await expect.poll(doors).toEqual({ 'test-door-a': 'open' })
    await expect(await a()).toHaveAttribute('title', 'Door: open. Click to shut.')
    await expect(host.locator('.door-badge.for-gm.open')).toHaveCount(1)
    // (nothing written to the pins, and no pin editor)
    expect((await readAll<Row>(host, 'pins')).length).toBe(1)
    await expect(host.locator('.pin-editor')).toHaveCount(0)
    await expect.poll(doorsSent).toEqual([{ at: [490, 175], open: true }])
    await host.locator('.undo-toast').filter({ hasText: 'Door opened.' }).getByRole('button', { name: 'Undo' }).click()
    await expect.poll(doors).toBeUndefined()
    await expect(await a()).toHaveAttribute('title', 'Door: shut. Click to open.')
    await expect.poll(doorsSent).toEqual([])
    expect((await getRecord(host, 'maps', mapId))!.fog).toMatchObject({ on: true })

    // Opened again: Wren walks through it.
    await (await a()).click()
    await expect.poll(doors).toEqual({ 'test-door-a': 'open' })
    expect(await tryTo([455, 175])).toEqual([455, 175])

    // The door under the fog, opened: players aren't told. The secret door, opened: they get its badge.
    await (await badgeAt(host, [490, 525])).click()
    await expect.poll(doors).toEqual({ 'test-door-a': 'open', 'test-door-b': 'open' })
    await host.waitForTimeout(600)
    expect(doorsSent()).toEqual([{ at: [490, 175], open: true }])
    await (await badgeAt(host, [490, 315])).click()
    await expect.poll(doorsSent).toEqual([
      { at: [490, 175], open: true },
      { at: [490, 315], open: true },
    ])
    // Never which door, nor anything of the GM's drawing.
    expect(JSON.stringify(maps().map((x) => x.payload.doors))).not.toMatch(/test-|secret|key/)

    // The player opens the world: the shown map, with a badge on each of the two doors (what the GM's app says reaches the phone).
    await open(page, `/w/${COPY}`)
    const layer = page.locator('.live-map-layer')
    await expect(layer).toBeVisible()
    await expect.poll(() => [...rt.joined]).toContain(`realtime:table:${CLOUD}`)
    let passed = 0
    relay = setInterval(() => {
      for (; passed < gm.sent.length; passed++) {
        const x = gm.sent[passed]
        if (x.topic === `realtime:table:${wid}` && x.event === 'map' && Array.isArray(x.payload.pins)) rt.say(`table:${CLOUD}`, 'map', { asset: 'tm-picture', v: 1, pins: x.payload.pins, rules: x.payload.rules, doors: x.payload.doors })
      }
    }, 50)
    const theirs = layer.locator('.door-badge')
    await expect(theirs).toHaveCount(2)
    await expect(layer.locator('.door-badge.open[aria-label="Door: open."]')).toHaveCount(2)
    await expect(layer.locator('.door-badge.for-gm')).toHaveCount(0)
    const spots = await layer.locator('.leaflet-marker-icon:has(.door-badge)').evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().x + e.getBoundingClientRect().width / 2, e.getBoundingClientRect().y + e.getBoundingClientRect().height / 2]))
    const want = [await onScreen(page, [490, 175]), await onScreen(page, [490, 315])]
    for (const w of want) expect(Math.min(...spots.map(([x, y]) => Math.hypot(x - w.x, y - w.y)))).toBeLessThan(6)
    // (none on the door under the fog)
    const hidden = await onScreen(page, [490, 525])
    expect(Math.min(...spots.map(([x, y]) => Math.hypot(x - hidden.x, y - hidden.y)))).toBeGreaterThan(100)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/doors-player.png` })

    // The GM shuts the first door: its badge goes from players' screens (as drawn again), and Wren can't go back through it.
    await (await a()).click()
    // (shut as drawn: no entry for it; the secret door's entry under its own key)
    await expect.poll(doors).toEqual({ 'test-door-b': 'open', 'test-secret:gm': 'open' })
    await expect.poll(doorsSent).toEqual([{ at: [490, 315], open: true }])
    await expect(theirs).toHaveCount(1)
    expect(await tryTo([525, 175])).toBe('wall')
    if (process.env.SHOTS_DIR) await host.screenshot({ path: `${process.env.SHOTS_DIR}/doors-gm.png` })
  } finally {
    if (relay) clearInterval(relay)
    await context?.close()
    await remove()
  }
})

test('a token’s Speed goes on the live link only from a page players can see, or from the character one of its movers plays; the map screen asks who plays whom only with Tokens open', async ({ browser }) => {
  test.setTimeout(240_000)
  let context: BrowserContext | undefined
  try {
    const it = await gmShowing(
      browser,
      'Test speeds',
      undefined,
      [
        // Wren: Sam's character, players can see her page.
        { id: 'test-wren', type: 'pc', name: 'Wren', fields: [{ key: 'Speed', value: '25 ft' }] },
        // Bram: a character still GM only, that Sam plays too (his own sheet's speed).
        { id: 'test-bram', type: 'pc', name: 'Bram', visibility: 'gm', fields: [{ key: 'Speed', value: '35 ft' }] },
        // A hireling the GM keeps private, lent to Sam: its Speed says nothing to the room.
        { id: 'test-hireling', type: 'npc', name: 'Grell the Unseen', visibility: 'gm', fields: [{ key: 'Speed', value: '40 ft' }] },
      ],
      [
        { id: 'test-t-wren', label: 'Wren', position: [595, 105], token: { side: 'pc' }, entityId: 'test-wren' },
        { id: 'test-t-bram', label: 'Ally 1', position: [595, 245], token: { side: 'pc' }, entityId: 'test-bram' },
        { id: 'test-t-hireling', label: 'Ally 2', position: [595, 385], token: { side: 'ally' }, entityId: 'test-hireling' },
      ],
      { tokenLoans: { 'test-t-hireling': ['u-sam'] } },
      ['test-wren', 'test-bram'],
      // Opening a map doesn't ask the cloud who plays whom for the map screen; opening the Tokens panel does.
      async (page) => {
        let asked = 0
        page.on('request', (r) => {
          if (r.url().includes('/rest/v1/world_members')) asked++
        })
        await page.waitForTimeout(1500)
        const before = asked
        await (await mapTool(page, 'Tokens')).click()
        await expect(page.locator('.tokens-panel')).toBeVisible()
        await expect.poll(() => asked).toBe(before + 1)
        await (await mapTool(page, 'Tokens')).click()
        await expect(page.locator('.tokens-panel')).toHaveCount(0)
      },
    )
    context = it.context
    const token = (id: string) => it.sent()?.find((x) => x.id === id)?.token
    await expect.poll(() => token('test-t-wren')).toEqual({ side: 'pc', movers: ['u-sam'], speed: 25 })
    await expect.poll(() => token('test-t-bram')).toEqual({ side: 'pc', movers: ['u-sam'], speed: 35 })
    // The hireling: Sam may move it, and their phone counts 30 ft for it.
    expect(token('test-t-hireling')).toEqual({ side: 'ally', movers: ['u-sam'] })
    expect(JSON.stringify(it.sent())).not.toMatch(/"speed":40|Grell|"entityId":"test-hireling"/)
  } finally {
    await context?.close()
  }
})
