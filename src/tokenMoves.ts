import type { LecternState, Pin, Session, TokenLoans, TokenRules, World, WorldMap } from './db'
import { pinRevealed } from './fog'
import type { Segment } from './mapLight'
import { cellOf, fighterOf, middleOf, moversOf, sameCell, spotsOf, stepsBetween, tokenForPlayers } from './mapTokens.ts'

/**
 * Players moving their own tokens on a map shown to them (round 1 of "tokens on shared maps", part B).
 * No table and no SQL: a try goes from the player's app to the GM's inbox ("gm:<world>", players post,
 * only a GM listens) as "token-move", and the GM's app that keeps the shown map live (LiveMapHost in
 * src/liveMap.tsx) is the referee. It judges each try here (judgeMove), writes the token's new spot like
 * any GM drag (an ordinary pin update), and the live "map" message carries it to every screen. A try
 * turned down is answered in the GM's room ("table:<world>", only a GM may send there) as "token-no",
 * with one of the reasons below, never words from the message itself; one that went part of the way
 * (a wall, the edge of the covered map, or the edge of the map) is answered there as "token-stop", by
 * one of three words.
 *
 * A try says the way it went (`via`: the spots the drag went through), and the token is walked along
 * it a square at a time (walkTo): walls, doors and gates drawn closed, bars and solid pieces as players
 * get the map stop it (src/mapWalls.ts tokenWallsOf), and so do the edge of the map and the fog. Only a
 * player's move: the GM's own drag goes anywhere. Phones are never sent the walls (walls under the fog
 * would give the covered map away), so only the GM's app checks them.
 *
 * Nothing here is taken on trust: a try is read field by field (readMove), and one sender is heard at
 * most a few times a second (listenLimit). Who may move a token is worked out on the GM's device from
 * who plays whom and the tokens the GM lent out (moversOf, gmScreen.tokenLoans), never from the message
 * and never from the pin.
 */

/** Why a try was turned down: the only words a "token-no" can carry. */
export type MoveWhy = 'not-shown' | 'gone' | 'not-yours' | 'hold' | 'turn' | 'outside' | 'wall' | 'fog'
export const MOVE_WHYS: readonly MoveWhy[] = ['not-shown', 'gone', 'not-yours', 'hold', 'turn', 'outside', 'wall', 'fog']

/** What a player is told when a try is turned down (and when it never got an answer). */
export const WHY_WORDS: Record<MoveWhy | 'no-answer' | 'other', string> = {
  'not-shown': 'Your GM isn’t showing this map now.',
  gone: 'That token isn’t on the map for you now.',
  'not-yours': 'That token isn’t yours to move.',
  hold: 'Your GM is holding tokens still.',
  turn: 'It isn’t your turn.',
  outside: 'That spot is off the map.',
  wall: 'There’s a wall in the way.',
  fog: 'You can’t go where the map is still covered.',
  'no-answer': 'That didn’t reach your GM. Their map may not be open right now.',
  other: 'Your GM’s map didn’t take that move.',
}

/** Why a try stopped short of where it was going: the only words a "token-stop" can carry (a way too long to walk stops at the "edge" too). */
export type StopWhy = 'wall' | 'fog' | 'edge'
export const STOP_WHYS: readonly StopWhy[] = ['wall', 'fog', 'edge']

/** What a player is told when their token stopped on the way (it stands where it got to). */
export const STOP_WORDS: Record<StopWhy, string> = {
  wall: 'Stopped at a wall.',
  fog: 'Stopped at the edge of the covered map.',
  edge: 'Stopped at the edge of the map.',
}

/** The most spots a try's way may go through. */
export const MOST_VIA = 60

/**
 * A try as it travels (player → the GM's inbox): which token, where to ([y, x] in map units), who says
 * they sent it, a made-up id for this try, and the way it went (`via`: the middles of the squares, or
 * hexes, or plain points on a map with neither, that the drag went through, in order, without where it
 * stood and before `to`; none: one straight line).
 */
export interface TokenMove {
  pin: string
  to: [number, number]
  uid: string
  n: string
  via?: [number, number][]
}

/**
 * The rules as players' apps hear them with the live map ("map" message): "Hold still", "only on their
 * own turn" in a fight, "Players can draw" switched off (`noDraw`: players' drawings and rulers are left out
 * everywhere, src/tableMarks.ts), and whether the map shown is in Each their own (`each`, src/ownView.ts:
 * a phone keeps a cover only while the last list of pins says so).
 */
export interface LiveRules {
  hold?: boolean
  turns?: boolean
  noDraw?: boolean
  each?: boolean
}

/** The GM's switches as they go out: "In a fight, only on their own turn" is on unless the GM turned it off, and so is "Players can draw"; `each`: the map shown is in Each their own. */
export const rulesOut = (r: TokenRules | undefined, each = false): LiveRules => ({ ...(r?.hold ? { hold: true } : {}), ...(r?.anyTurn ? {} : { turns: true }), ...(r?.noDraw ? { noDraw: true } : {}), ...(each ? { each: true } : {}) })

/** The rules as they arrive: only four yes-or-no answers, anything else is no. */
export function readRules(x: unknown): LiveRules | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined
  const o = x as Record<string, unknown>
  return { ...(o.hold === true ? { hold: true } : {}), ...(o.turns === true ? { turns: true } : {}), ...(o.noDraw === true ? { noDraw: true } : {}), ...(o.each === true ? { each: true } : {}) }
}

const text = (x: unknown, max: number) => (typeof x === 'string' && x.length <= max ? x : '')
const BIG = 1e7

/** A spot as it arrived: two finite numbers, not absurd, or nothing. */
const spot = (v: unknown): [number, number] | undefined => {
  if (!Array.isArray(v) || v.length !== 2) return undefined
  const [y, x] = v as unknown[]
  return typeof y === 'number' && typeof x === 'number' && Number.isFinite(y) && Number.isFinite(x) && Math.abs(y) <= BIG && Math.abs(x) <= BIG ? [y, x] : undefined
}

/**
 * A try as it arrived at the GM's app: every field the right kind and size, or nothing at all. Its way
 * is read only as far as its first MOST_VIA spots, and keeps only those that are two finite numbers.
 */
export function readMove(p: unknown): TokenMove | undefined {
  if (!p || typeof p !== 'object') return undefined
  const o = p as Record<string, unknown>
  const pin = text(o.pin, 80)
  const uid = text(o.uid, 64)
  const n = text(o.n, 40)
  const to = spot(o.to)
  if (!pin || !uid || !n || !to) return undefined
  // (cut to MOST_VIA before anything is read of it: a try's way is never read further than that)
  const via = Array.isArray(o.via) ? o.via.slice(0, MOST_VIA).map(spot).filter((v): v is [number, number] => !!v) : []
  return { pin, to, uid, n, ...(via.length ? { via } : {}) }
}

/** A "token-no" as it arrived at a player's app: the try's id and one of the reasons (another word is just "no"). */
export function readNo(p: unknown): { n: string; why: MoveWhy | 'other' } | undefined {
  if (!p || typeof p !== 'object') return undefined
  const o = p as Record<string, unknown>
  const n = text(o.n, 40)
  if (!n) return undefined
  return { n, why: MOVE_WHYS.includes(o.why as MoveWhy) ? (o.why as MoveWhy) : 'other' }
}

/** A "token-stop" as it arrived at a player's app: the try's id and one of the two words, or nothing. */
export function readStop(p: unknown): { n: string; why: StopWhy } | undefined {
  if (!p || typeof p !== 'object') return undefined
  const o = p as Record<string, unknown>
  const n = text(o.n, 40)
  return n && STOP_WHYS.includes(o.why as StopWhy) ? { n, why: o.why as StopWhy } : undefined
}

/**
 * How often the GM's app listens: at most `each` tries a second from one sender, and `all` from
 * everyone together (a sender can say they are anyone). Returns a function that says whether to hear this one.
 */
export function listenLimit(each = 10, all = 40, span = 1000) {
  const heard = new Map<string, number[]>()
  let everyone: number[] = []
  return (uid: string, now = Date.now()) => {
    everyone = everyone.filter((t) => now - t < span)
    const mine = (heard.get(uid) ?? []).filter((t) => now - t < span)
    if (everyone.length >= all || mine.length >= each) {
      heard.set(uid, mine)
      return false
    }
    everyone.push(now)
    heard.set(uid, [...mine, now])
    // (an id not heard from for a while is let go, so the list can't grow without end)
    if (heard.size > 200) for (const [k, v] of heard) if (!v.some((t) => now - t < span)) heard.delete(k)
    return true
  }
}

/**
 * The fight the turn rule is judged on: exactly the one players are told about (tableStateFor in
 * src/cloud/table.ts), so nobody is ever refused "It isn't your turn" for a fight they can't see. Only
 * the session the GM is live with (never one merely in hand), and none while its Lectern shares nothing
 * (`share.off`), the curtain is down (`World.screen.curtain`), or the fight hasn't started or has no one
 * left standing.
 */
export function fightPlayersSee(session: Pick<Session, 'worldId' | 'lectern'> | undefined, world: Pick<World, 'id' | 'screen'> | undefined): MoveCase['fight'] {
  if (!session || !world || session.worldId !== world.id || session.lectern?.share?.off || world.screen?.curtain) return undefined
  const fight = session.lectern?.combat
  return fight?.activeId && fight.combatants?.some((c) => !c.defeated) ? fight : undefined
}

// ---------- walking a token along its way ----------

type XY = [number, number]
type Point = [number, number]

/** A wall ready to be tested: its ends, its length, and whether each end is loose (no other wall meets it there). */
interface Wall {
  ax: number
  ay: number
  bx: number
  by: number
  len: number
  looseA: boolean
  looseB: boolean
}

/** A point where walls may meet, to a thousandth of a pixel. */
const endKey = (x: number, y: number) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`

/**
 * Walls ready to test steps against, and for each point where walls meet, the far ends of the walls that
 * meet there. Wall ends closer together than `tol` are one point: a door's ends and the ends of the wall
 * cut round it come from different sums (207.89999999999998 against 207.9), and two ends that close
 * leave no way through, so neither is a loose end.
 */
function prepareWalls(walls: readonly Segment[], tol: number) {
  const ok = walls.filter((w) => Array.isArray(w) && w.length === 4 && w.every((n) => typeof n === 'number' && Number.isFinite(n)) && Math.hypot(w[2] - w[0], w[3] - w[1]) > 1e-9)
  // each end is moved onto the first end already seen within tol of it (looked up in squares of tol)
  const cell = Math.max(tol, 1e-3)
  const seen = new Map<string, XY[]>()
  const snap = (x: number, y: number): XY => {
    const cx = Math.floor(x / cell)
    const cy = Math.floor(y / cell)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of seen.get(`${cx + i},${cy + j}`) ?? []) if (Math.hypot(e[0] - x, e[1] - y) <= tol) return e
    const e: XY = [x, y]
    seen.set(`${cx},${cy}`, [...(seen.get(`${cx},${cy}`) ?? []), e])
    return e
  }
  const snapped = ok.map(([ax, ay, bx, by]) => [...snap(ax, ay), ...snap(bx, by)] as Segment).filter((w) => Math.hypot(w[2] - w[0], w[3] - w[1]) > 1e-9)
  const meet = new Map<string, XY[]>()
  for (const [ax, ay, bx, by] of snapped) {
    meet.set(endKey(ax, ay), [...(meet.get(endKey(ax, ay)) ?? []), [bx, by]])
    meet.set(endKey(bx, by), [...(meet.get(endKey(bx, by)) ?? []), [ax, ay]])
  }
  const list: Wall[] = snapped.map(([ax, ay, bx, by]) => ({ ax, ay, bx, by, len: Math.hypot(bx - ax, by - ay), looseA: (meet.get(endKey(ax, ay))?.length ?? 0) < 2, looseB: (meet.get(endKey(bx, by))?.length ?? 0) < 2 }))
  return { list, meet }
}

/**
 * Whether the straight line from p to q (picture pixels) crosses a wall, the same whichever way round
 * the wall was drawn. A step may never end on a wall (on its own line, between its ends or where it
 * meets another; a loose tip aside): a Large token's middle stands on grid corners and walls run on grid
 * lines, so it could otherwise step onto a wall, slide along it and step off on the far side. A step
 * that starts on a wall's line (only where the token was put down) may leave it either way. A line that
 * only touches the loose end of a wall (within `tol`, at most a quarter of the wall) isn't crossing it;
 * one through a point where walls meet is, when the walls there go off on both sides of it (so it can't
 * slip through a joint, nor be stopped by grazing a room's outside corner).
 */
function crosses(p: XY, q: XY, walls: ReturnType<typeof prepareWalls>, tol: number) {
  const [x0, x1] = p[0] < q[0] ? [p[0], q[0]] : [q[0], p[0]]
  const [y0, y1] = p[1] < q[1] ? [p[1], q[1]] : [q[1], p[1]]
  const joints: XY[] = []
  for (const w of walls.list) {
    if (Math.max(w.ax, w.bx) < x0 || Math.min(w.ax, w.bx) > x1 || Math.max(w.ay, w.by) < y0 || Math.min(w.ay, w.by) > y1) continue
    const ux = w.bx - w.ax
    const uy = w.by - w.ay
    const d1 = ux * (p[1] - w.ay) - uy * (p[0] - w.ax)
    const d2 = ux * (q[1] - w.ay) - uy * (q[0] - w.ax)
    // which side of the wall's line each end is on: a millionth of a pixel from it is on it (0)
    const eps = w.len * 1e-6
    const side1 = d1 > eps ? 1 : d1 < -eps ? -1 : 0
    const side2 = d2 > eps ? 1 : d2 < -eps ? -1 : 0
    const joint = 1e-6 * Math.max(1, w.len)
    const loose = Math.min(tol, w.len / 4)
    if (side2 === 0) {
      // it would end on the wall's line: on the wall itself (its loose tips aside) it can't stand
      const s = ((q[0] - w.ax) * ux + (q[1] - w.ay) * uy) / w.len
      if (s > (w.looseA ? loose : -joint) && s < w.len - (w.looseB ? loose : -joint)) return true
      continue
    }
    if (side1 === 0 || side1 === side2) continue
    const t = d1 / (d1 - d2)
    // how far along the wall the line meets it
    const s = ((p[0] + (q[0] - p[0]) * t - w.ax) * ux + (p[1] + (q[1] - p[1]) * t - w.ay) * uy) / w.len
    if (s < -joint || s > w.len + joint) continue
    if (s <= (w.looseA ? loose : joint)) {
      if (!w.looseA) joints.push([w.ax, w.ay])
      continue
    }
    if (w.len - s <= (w.looseB ? loose : joint)) {
      if (!w.looseB) joints.push([w.bx, w.by])
      continue
    }
    return true
  }
  const len = Math.hypot(q[0] - p[0], q[1] - p[1])
  for (const [vx, vy] of joints) {
    let left = false
    let right = false
    for (const [x, y] of walls.meet.get(endKey(vx, vy)) ?? []) {
      const o = (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])
      if (o > len * 1e-7) left = true
      else if (o < -len * 1e-7) right = true
    }
    if (left && right) return true
  }
  return false
}

/** The most steps a try is walked (2,000 ft on a map with 5 ft squares): past them it stops. */
const MOST_STEPS = 400

/** What a token's way is walked on: the map's size, its squares or hexes, and its fog. */
export type WalkMap = Pick<WorldMap, 'width' | 'height' | 'grid' | 'drawing' | 'hexes' | 'fog'>

/**
 * A player's token walked from where it stands (`from`), through the spots of its way (`via`, any off
 * the picture left out), to `to`, one step at a time: a square (or hex) to the next, on a map with
 * neither half a token. A long leg (no way given, or spots not next to each other) is walked step by
 * step too, so a token stops just before a wall, not back where it started. A step is stopped by the
 * edge of the picture when it would end outside it ('edge': a square at the edge whose middle is off the
 * picture; so is a way too long to walk), by the fog where it would end, and only then by a wall its
 * straight line crosses (`walls`: picture pixels, as players get the map: tokenWallsOf in
 * src/mapWalls.ts), so a step into covered map always says fog and never tells a wall under the fog
 * from open floor. A diagonal step between squares needs one of the two ways round the corner
 * (across then up, or up then across) clear as well, so it can't slip between two walls that meet
 * there; a way round through a covered square never counts, whatever walls it has. Only the token's middle is looked at, whatever its size (a Large token's middle is on a corner).
 * Returns where it stands at the end, and what stopped it, if anything did.
 */
export function walkTo(map: WalkMap, from: Point, via: readonly Point[], to: Point, walls: readonly Segment[], size?: unknown): { at: Point; stopped?: StopWhy } {
  const s = spotsOf(map, size)
  const fog = map.fog?.on ? map.fog : undefined
  // a loose wall end this close is only touched, and wall ends this close meet: a twentieth of a square (or hex, or token)
  const tol = 0.05 * (s.kind === 'squares' ? s.size : s.kind === 'hexes' ? Math.sqrt(3) * s.hexes.size : 2 * s.step)
  const prepared = prepareWalls(walls, tol)
  const pic = (p: Point): XY => [p[1], map.height - p[0]]
  const blocked = (a: Point, b: Point) => prepared.list.length > 0 && crosses(pic(a), pic(b), prepared, tol)
  const inside = (p: Point) => p[0] >= 0 && p[1] >= 0 && p[0] <= map.height && p[1] <= map.width
  let here = from
  let cell = cellOf(s, from)
  let left = MOST_STEPS
  for (const goal of [...via.filter(inside), to]) {
    for (const next of stepsBetween(s, cell, cellOf(s, goal))) {
      if (left-- <= 0) return { at: here, stopped: 'edge' }
      const there = middleOf(s, next)
      // The edge and the fog first: a step into covered map says so whether or not a wall is there.
      if (!inside(there)) return { at: here, stopped: 'edge' }
      if (!pinRevealed(fog, { position: there })) return { at: here, stopped: 'fog' }
      let wall = blocked(here, there)
      if (!wall && s.kind === 'squares' && next[0] !== cell[0] && next[1] !== cell[1]) {
        // A way round through a covered square (or off the picture) is no way at all, walls or none:
        // looking for walls there would tell a wall under the fog from open floor.
        const shut = (mid: Point) => !inside(mid) || !pinRevealed(fog, { position: mid }) || blocked(here, mid) || blocked(mid, there)
        wall = shut(middleOf(s, [next[0], cell[1]])) && shut(middleOf(s, [cell[0], next[1]]))
      }
      if (wall) return { at: here, stopped: 'wall' }
      here = there
      cell = next
    }
  }
  // Put down on its own spot without leaving it (it stood a little off the middle): into the middle.
  const middle = s.kind === 'free' ? here : middleOf(s, cell)
  if (!sameCell(middle, here)) {
    if (!inside(middle)) return { at: here, stopped: 'edge' }
    if (!pinRevealed(fog, { position: middle })) return { at: here, stopped: 'fog' }
    if (blocked(here, middle)) return { at: here, stopped: 'wall' }
    here = middle
  }
  return { at: here }
}

/** Everything the referee knows when a try arrives, all of it from the GM's own device. */
export interface MoveCase {
  /** The map shown to players now (none: nothing is shown, or not a map this device has). */
  map?: Pick<WorldMap, 'id' | 'visibility' | 'width' | 'height' | 'grid' | 'drawing' | 'hexes' | 'fog'>
  /** Shown to some players only (Showing.to): their user ids. */
  shownTo?: readonly string[]
  /** The token, as stored here. */
  pin?: Pick<Pin, 'id' | 'mapId' | 'kind' | 'position' | 'points' | 'token' | 'entityId' | 'visibility' | 'secretForYou'>
  /** The pins players get on the map right now, by id (pinsForPlayers: marked for them, outside the fog, there today). */
  forPlayers: ReadonlySet<string>
  /** Who plays whom: page id → the user ids of its approved players. */
  players: ReadonlyMap<string, readonly string[]>
  /** The tokens the GM lent to players (gmScreen.tokenLoans), as the GM's own world says at the time of the try. */
  loans?: TokenLoans
  /** The world's members, by user id. */
  members: ReadonlySet<string>
  rules: TokenRules | undefined
  /** The fight players are told about (fightPlayersSee), if there is one. */
  fight?: Pick<LecternState['combat'], 'activeId' | 'combatants'>
  /** The try: who says they sent it, where to, and the way it went. Its pin is `pin` above. */
  move: Pick<TokenMove, 'uid' | 'to' | 'via'>
  /** The map's walls as players get it, in picture pixels (tokenWallsOf in src/mapWalls.ts); none: nothing stops it but the fog. */
  walls?: readonly Segment[]
  /**
   * A drag at the master screen in the middle of the table (src/masterScreen.tsx), with its GM corner
   * locked: anyone there may move any token players get, so there is no sender to check (no showing's
   * list, no movers, no members), and in a fight only the token whose turn it is moves (fighterOf).
   * Every other step is the same.
   */
  table?: boolean
}

/** Allowed: where the token stands now (`stopped`: it went only part of the way), or turned down, and why. */
export type MoveVerdict = { ok: true; at: [number, number]; stopped?: StopWhy } | { ok: false; why: MoveWhy }

/**
 * Whether a player may move a token where they asked, and where it stands if so (the middle of its
 * square, or a Large token's corner, as the GM's own drag puts it). In order:
 *  1. the map is the one shown (to this player, if it is shown to some only), players can see it, and
 *     the token is on it, a token players get right now (marked for them, not under the fog);
 *  2. the sender may move the token as this device works it out (moversOf: one of its character's
 *     players, or someone the GM lent it to; never from the message, never from the pin) and is a member
 *     of the world;
 *  3. "Hold still" is off;
 *  4. in a fight with "only on their own turn" on, whoever's turn it is is a character the sender plays,
 *     or is the very combatant this token stands for (fighterOf: a lent pet or hireling moves on its own
 *     turn too, by whoever may move it);
 *  5. the spot is inside the map's picture;
 *  6. its way there, walked a step at a time (walkTo), crosses no wall, stays on the picture and goes
 *     under no fog (a token there would vanish from players' screens): it stops at the last spot it
 *     reached ("wall", "fog" or "edge"), and is turned down ("wall",
 *     "outside" or "fog") only when it couldn't leave its spot at all.
 * Speed is never looked at: going past it is only a warning on the player's screen.
 *
 * Realtime can't prove who sent a message: `uid` is only what the sender's app says, so a player's app
 * could put another player's id on a try. This check is as good as it can be; the GM sees every move
 * on their own map and can drag the token back.
 */
export function judgeMove(c: MoveCase): MoveVerdict {
  const { map, pin, move } = c
  if (!map || map.visibility !== 'players' || (!c.table && c.shownTo?.length && !c.shownTo.includes(move.uid))) return { ok: false, why: 'not-shown' }
  if (!pin?.token || pin.mapId !== map.id || pin.kind !== 'point' || !pin.position || !c.forPlayers.has(pin.id) || !tokenForPlayers(pin, map.fog)) return { ok: false, why: 'gone' }
  if (!c.table && (!moversOf(pin, c.players, c.loans).includes(move.uid) || !c.members.has(move.uid))) return { ok: false, why: 'not-yours' }
  if (c.rules?.hold) return { ok: false, why: 'hold' }
  const turn = c.fight?.activeId ? c.fight.combatants.find((x) => x.id === c.fight!.activeId) : undefined
  if (turn && !c.rules?.anyTurn) {
    // (at the master screen nobody is the sender: only the token's own turn counts)
    const theirs = !c.table && !!turn.entityId && !!c.players.get(turn.entityId)?.includes(move.uid)
    // (the sender may move this token: step 2)
    const its = fighterOf(pin, c.fight!.combatants)?.id === turn.id
    if (!theirs && !its) return { ok: false, why: 'turn' }
  }
  const [y, x] = move.to
  if (!Number.isFinite(y) || !Number.isFinite(x) || y < 0 || x < 0 || y > map.height || x > map.width) return { ok: false, why: 'outside' }
  const walk = walkTo(map, pin.position, move.via ?? [], [y, x], c.walls ?? [], pin.token.size)
  if (walk.stopped && sameSpot(walk.at, pin.position, 1e-6)) return { ok: false, why: walk.stopped === 'edge' ? 'outside' : walk.stopped }
  return { ok: true, at: walk.at, ...(walk.stopped ? { stopped: walk.stopped } : {}) }
}

/** Whether two spots are the same one (a little either way, as numbers that went through the wire). */
export const sameSpot = (a: [number, number] | undefined, b: [number, number] | undefined, by = 0.5) => !!a && !!b && Math.abs(a[0] - b[0]) <= by && Math.abs(a[1] - b[1]) <= by
