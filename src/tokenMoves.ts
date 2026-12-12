import type { LecternState, Pin, Session, TokenRules, World, WorldMap } from './db'
import { pinRevealed } from './fog'
import { moversOf, tokenForPlayers, tokenSpot } from './mapTokens.ts'

/**
 * Players moving their own tokens on a map shown to them (round 1 of "tokens on shared maps", part B).
 * No table and no SQL: a try goes from the player's app to the GM's inbox ("gm:<world>", players post,
 * only a GM listens) as "token-move", and the GM's app that keeps the shown map live (LiveMapHost in
 * src/liveMap.tsx) is the referee. It judges each try here (judgeMove), writes the token's new spot like
 * any GM drag (an ordinary pin update), and the live "map" message carries it to every screen. A try
 * turned down is answered in the GM's room ("table:<world>", only a GM may send there) as "token-no",
 * with one of the reasons below, never words from the message itself.
 *
 * Nothing here is taken on trust: a try is read field by field (readMove), and one sender is heard at
 * most a few times a second (listenLimit). Who may move a token is worked out on the GM's device from
 * who plays whom (moversOf), never from the message and never from the pin.
 */

/** Why a try was turned down: the only words a "token-no" can carry. */
export type MoveWhy = 'not-shown' | 'gone' | 'not-yours' | 'hold' | 'turn' | 'outside' | 'fog'
export const MOVE_WHYS: readonly MoveWhy[] = ['not-shown', 'gone', 'not-yours', 'hold', 'turn', 'outside', 'fog']

/** What a player is told when a try is turned down (and when it never got an answer). */
export const WHY_WORDS: Record<MoveWhy | 'no-answer' | 'other', string> = {
  'not-shown': 'Your GM isn’t showing this map now.',
  gone: 'That token isn’t on the map for you now.',
  'not-yours': 'That token isn’t yours to move.',
  hold: 'Your GM is holding tokens still.',
  turn: 'It isn’t your turn.',
  outside: 'That spot is off the map.',
  fog: 'You can’t go where the map is still covered.',
  'no-answer': 'That didn’t reach your GM. Their map may not be open right now.',
  other: 'Your GM’s map didn’t take that move.',
}

/** A try as it travels (player → the GM's inbox): which token, where to ([y, x] in map units), who says they sent it, and a made-up id for this try. */
export interface TokenMove {
  pin: string
  to: [number, number]
  uid: string
  n: string
}

/** The rules as players' apps hear them with the live map ("map" message): "Hold still", and "only on their own turn" in a fight. */
export interface LiveRules {
  hold?: boolean
  turns?: boolean
}

/** The GM's switches as they go out: "In a fight, only on their own turn" is on unless the GM turned it off. */
export const rulesOut = (r: TokenRules | undefined): LiveRules => ({ ...(r?.hold ? { hold: true } : {}), ...(r?.anyTurn ? {} : { turns: true }) })

/** The rules as they arrive: only two yes-or-no answers, anything else is no. */
export function readRules(x: unknown): LiveRules | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined
  const o = x as Record<string, unknown>
  return { ...(o.hold === true ? { hold: true } : {}), ...(o.turns === true ? { turns: true } : {}) }
}

const text = (x: unknown, max: number) => (typeof x === 'string' && x.length <= max ? x : '')
const BIG = 1e7

/** A try as it arrived at the GM's app: every field the right kind and size, or nothing at all. */
export function readMove(p: unknown): TokenMove | undefined {
  if (!p || typeof p !== 'object') return undefined
  const o = p as Record<string, unknown>
  const pin = text(o.pin, 80)
  const uid = text(o.uid, 64)
  const n = text(o.n, 40)
  const to = o.to
  if (!pin || !uid || !n || !Array.isArray(to) || to.length !== 2) return undefined
  const [y, x] = to as unknown[]
  if (typeof y !== 'number' || typeof x !== 'number' || !Number.isFinite(y) || !Number.isFinite(x) || Math.abs(y) > BIG || Math.abs(x) > BIG) return undefined
  return { pin, to: [y, x], uid, n }
}

/** A "token-no" as it arrived at a player's app: the try's id and one of the reasons (another word is just "no"). */
export function readNo(p: unknown): { n: string; why: MoveWhy | 'other' } | undefined {
  if (!p || typeof p !== 'object') return undefined
  const o = p as Record<string, unknown>
  const n = text(o.n, 40)
  if (!n) return undefined
  return { n, why: MOVE_WHYS.includes(o.why as MoveWhy) ? (o.why as MoveWhy) : 'other' }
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

/** Everything the referee knows when a try arrives, all of it from the GM's own device. */
export interface MoveCase {
  /** The map shown to players now (none: nothing is shown, or not a map this device has). */
  map?: Pick<WorldMap, 'id' | 'visibility' | 'width' | 'height' | 'grid' | 'drawing' | 'fog'>
  /** Shown to some players only (Showing.to): their user ids. */
  shownTo?: readonly string[]
  /** The token, as stored here. */
  pin?: Pick<Pin, 'id' | 'mapId' | 'kind' | 'position' | 'points' | 'token' | 'entityId' | 'visibility' | 'secretForYou'>
  /** The pins players get on the map right now, by id (pinsForPlayers: marked for them, outside the fog, there today). */
  forPlayers: ReadonlySet<string>
  /** Who plays whom: page id → the user ids of its approved players. */
  players: ReadonlyMap<string, readonly string[]>
  /** The world's members, by user id. */
  members: ReadonlySet<string>
  rules: TokenRules | undefined
  /** The fight players are told about (fightPlayersSee), if there is one. */
  fight?: Pick<LecternState['combat'], 'activeId' | 'combatants'>
  /** The try: who says they sent it, and where to. Its pin is `pin` above. */
  move: Pick<TokenMove, 'uid' | 'to'>
}

export type MoveVerdict = { ok: true; at: [number, number] } | { ok: false; why: MoveWhy }

/**
 * Whether a player may move a token where they asked, and where it stands if so (the middle of its
 * square, as the GM's own drag puts it). In order:
 *  1. the map is the one shown (to this player, if it is shown to some only), players can see it, and
 *     the token is on it, a token players get right now (marked for them, not under the fog);
 *  2. the sender is one of the token's players as this device works them out (moversOf: never from the
 *     message, never from the pin) and a member of the world;
 *  3. "Hold still" is off;
 *  4. in a fight with "only on their own turn" on, whoever's turn it is is a character the sender plays;
 *  5. the spot is inside the map's picture;
 *  6. the spot is not under the fog (a token there would vanish from players' screens).
 * Walls don't stop a token (a later round).
 *
 * Realtime can't prove who sent a message: `uid` is only what the sender's app says, so a player's app
 * could put another player's id on a try. This check is as good as it can be; the GM sees every move
 * on their own map and can drag the token back.
 */
export function judgeMove(c: MoveCase): MoveVerdict {
  const { map, pin, move } = c
  if (!map || map.visibility !== 'players' || (c.shownTo?.length && !c.shownTo.includes(move.uid))) return { ok: false, why: 'not-shown' }
  if (!pin?.token || pin.mapId !== map.id || pin.kind !== 'point' || !pin.position || !c.forPlayers.has(pin.id) || !tokenForPlayers(pin, map.fog)) return { ok: false, why: 'gone' }
  if (!moversOf(pin, c.players).includes(move.uid) || !c.members.has(move.uid)) return { ok: false, why: 'not-yours' }
  if (c.rules?.hold) return { ok: false, why: 'hold' }
  const turn = c.fight?.activeId ? c.fight.combatants.find((x) => x.id === c.fight!.activeId) : undefined
  if (turn && !c.rules?.anyTurn) {
    const theirs = !!turn.entityId && !!c.players.get(turn.entityId)?.includes(move.uid)
    if (!theirs) return { ok: false, why: 'turn' }
  }
  const [y, x] = move.to
  if (!Number.isFinite(y) || !Number.isFinite(x) || y < 0 || x < 0 || y > map.height || x > map.width) return { ok: false, why: 'outside' }
  const at = tokenSpot(map, [y, x])
  if (!pinRevealed(map.fog?.on ? map.fog : undefined, { position: at })) return { ok: false, why: 'fog' }
  return { ok: true, at }
}

/** Whether two spots are the same one (a little either way, as numbers that went through the wire). */
export const sameSpot = (a: [number, number] | undefined, b: [number, number] | undefined, by = 0.5) => !!a && !!b && Math.abs(a[0] - b[0]) <= by && Math.abs(a[1] - b[1]) <= by
