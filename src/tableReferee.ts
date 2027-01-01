import { pinsForPlayers } from './cloud/liveMap'
import { liveSessionOf, ownTableSession } from './cloud/table'
import { db, type Pin, type TokenRules, type WorldMap } from './db'
import { tokenPatch } from './mapTokens.ts'
import { tokenWallsOf } from './mapWalls'
import { sightWrite } from './partySight'
import { fightPlayersSee, judgeMove, type MoveCase, type MoveVerdict, type TokenMove } from './tokenMoves'

/**
 * The referee's judging, in one place for the two screens that judge a move on the GM's own device:
 * LiveMapHost (src/liveMap.tsx), for a player's try heard in the GM's inbox, and the master screen in
 * the middle of the table (src/masterScreen.tsx), for a drag made on it while its GM corner is locked.
 * Everything is read from the GM's own device at the time of the try (the map, the token and the world
 * as stored now, the pins players get, the walls as players get the map), and the sums are judgeMove
 * and walkTo in src/tokenMoves.ts. A move that is allowed is written as the GM's own drag writes it
 * (moveToken: through sightWrite, so Party's view decides every foe in the same write).
 */

/** Which session's fight the turn rule is judged on: the one this tab is live with (as players' phones are told it), or the one the table screen follows (the master screen: ownTableSession). */
export type FightFrom = 'live' | 'table'

/**
 * The fight players are told about, from the session `from` says, as stored now (none while the Lectern
 * shares nothing or the curtain is down). `showNames`: that session is there and doesn't hide the names of
 * foes and allies, so a token called "Enemy 1" goes by its page's name once the page is revealed (nameNow).
 */
export async function fightFor(worldId: string, from: FightFrom) {
  const w = await db.worlds.get(worldId)
  const live = liveSessionOf(worldId)
  const session = from === 'table' ? await ownTableSession(worldId, live) : live ? await db.sessions.get(live) : undefined
  return { fight: fightPlayersSee(session, w), world: w, showNames: !!session && !session.lectern?.share?.hideNames }
}

export interface TryAt {
  worldId: string
  mapId: string
  /** The try: the token, where to, the way it went, and who says they sent it (none at the master screen). */
  move: Pick<TokenMove, 'pin' | 'to' | 'via'> & { uid?: string }
  /** The GM's switches as this screen holds them (gmScreen.tokenRules). */
  rules: TokenRules | undefined
  fightFrom: FightFrom
  /** The map as this screen holds it: its walls are worked out again only when it changes (a door opened a moment ago counts at once). */
  held?: WorldMap | null
  /** A player's try: who plays whom, characters claimed, the world's members, and who the map is shown to. None at the master screen. */
  players?: ReadonlyMap<string, readonly string[]>
  claimed?: ReadonlySet<string>
  members?: ReadonlySet<string>
  shownTo?: readonly string[]
  /** The master screen with its GM corner locked: anyone may move any token players get (MoveCase.table). */
  table?: boolean
}

const NO_ONE: ReadonlyMap<string, readonly string[]> = new Map()
const NOBODY: ReadonlySet<string> = new Set()

/** Judges a try (judgeMove), from everything on this device as it is now; `pin` and `map` are what it was judged on. */
export async function judgeTry(t: TryAt): Promise<{ verdict: MoveVerdict; pin?: Pin; map?: WorldMap }> {
  const [m, pin, { fight, world: w }] = await Promise.all([db.maps.get(t.mapId), db.pins.get(t.move.pin), fightFor(t.worldId, t.fightFrom)])
  const forPlayers = new Set((await pinsForPlayers(m, t.players, t.claimed)).map((p) => p.id))
  // What stops a token on the map as players get it (never the GM's own drawing): phones are never
  // sent it. Worked out from the map as this screen holds it, the same object until the map changes,
  // so the walls are worked out again only then; but a door opened or shut a moment ago (this screen
  // may not have the map again yet) counts at once, from the map as stored now.
  const held = t.held && m && t.held.id === m.id && JSON.stringify(t.held.fog?.doors ?? null) === JSON.stringify(m.fog?.doors ?? null) ? t.held : m
  const walls = held ? await tokenWallsOf(held) : []
  const c: MoveCase = {
    map: m,
    shownTo: t.shownTo,
    pin,
    forPlayers,
    players: t.players ?? NO_ONE,
    members: t.members ?? NOBODY,
    // The tokens the GM lent out, as the GM's own world says now (never from the try).
    loans: w?.gmScreen?.tokenLoans,
    rules: t.rules,
    fight,
    move: { uid: t.move.uid ?? '', to: t.move.to, via: t.move.via },
    walls,
    ...(t.table ? { table: true } : {}),
  }
  return { verdict: judgeMove(c), pin, map: m }
}

/** A token moved as the GM's own drag moves it: one ordinary pin update, through sightWrite (on a Party's view map a foe no character sees there goes out of sight in the same write). */
export const moveToken = (mapId: string, pin: Pin, at: [number, number]) => sightWrite(mapId, () => db.pins.update(pin.id, tokenPatch(pin, { position: at })))
