import { useEffect, useSyncExternalStore } from 'react'
import { db, type LineKind, type WorldMap } from '../db'
import { pinRevealed } from '../fog'
import { nowDay, pinAt, playersPin } from '../mapTime'
import { moversOf, sideOf, tokensFirst, type TokenSide } from '../mapTokens.ts'
import { listenLimit, readMove, readNo, readRules, type LiveRules, type MoveWhy, type TokenMove } from '../tokenMoves'
import { JOINED, joinRoom, postOnce } from './live'

/**
 * The live map: while the GM shows a map (World.showing with a mapId), players' screens follow its
 * fog and pins within a second, without the GM pressing Show again.
 *
 * The picture players have is always the players' copy of the map (the fog painted on, GM-only
 * pieces left out), which syncs like any other file: that copy is the truth, and it's what a
 * player who opens the app late gets. Syncing a whole picture takes a while though, so in between
 * the GM's app says what changed in the GM's room ("table:<world>", where only a GM can send):
 *  - "map" (GM → players): a small piece of the players' copy, cut out where the fog just changed
 *    (never the clean map: a covered spot inside the piece is as black in it as in the copy), where
 *    it sits, and the pins players may see on the map right now. Each piece says which version of
 *    the copy it makes and which one it was painted over, so an app that missed one knows.
 *  - "map-ask" (player → GM, in the members' room): "this is the version I have", sent when a
 *    player's app opens the map, comes back from sleep, or finds a piece missing. The GM's app
 *    answers with the whole picture, small, if that version is behind.
 *  - "token-move" (player → GM, in the GM's inbox "gm:<world>", where players post and only a GM
 *    listens): a player's try at moving their own token. The GM's app keeping the map live judges it
 *    (src/tokenMoves.ts) and, if it is allowed, moves the token, which the next "map" carries; if not,
 *    "token-no" (GM → players, in the GM's room) says which try and why, by a fixed word.
 * Each "map" with pins also carries who may move each player character's token (their players' user
 * ids, worked out on the GM's device: the rooms are the world's members', unlike the pin itself, which
 * reaches a stranger with the public link too) and the GM's rules for moving tokens.
 * Nothing here is saved: pieces sit over the picture on the player's device until the synced copy
 * catches up with them.
 */

/** A pin as players see it on a shown map: only what's drawn. Never a GM-only pin or one under the fog. */
export interface LivePin {
  id: string
  label: string
  kind: 'point' | 'region' | 'line'
  position?: [number, number]
  points?: [number, number][]
  color: string
  /** How a line is drawn, or 'border' on a region drawn as a realm (src/mapLines.tsx). */
  line?: LineKind
  /** A line's own width (Pin.width). */
  width?: number
  number?: number
  /** A linked piece of a drawn map: only its outline is drawn. */
  piece?: boolean
  /** The party marker (Pin.party). */
  party?: boolean
  /**
   * A token (Pin.token, src/mapTokens.ts): drawn as one, its label the name players see. `movers` is
   * who may move it (players' user ids), worked out by the GM's app as it sends it (moversOf), never
   * read from the pin.
   */
  token?: { side: TokenSide; fighter?: string; movers?: string[] }
  /** A token's page, by the GM's id, only when it is a page players can see (for its picture). */
  entityId?: string
}

/** A piece of the players' copy: where it sits (fractions of the picture, from its top left) and the piece itself. */
export interface MapPatch {
  /** The version of the players' copy this piece brings a player to, and the one it was painted over. */
  v: number
  prev: number
  box: [number, number, number, number]
  /** A JPEG as a data: address. */
  url: string
  /** The whole picture (after a player asked, or when all of it changed). */
  whole?: boolean
  /** Sent smaller than the copy itself, so it looks soft until the synced copy arrives. */
  soft?: boolean
}

export interface LiveMapState {
  /** The GM's id of the picture these belong to. */
  asset: string
  patches: MapPatch[]
  /** The pins to draw, once the GM's app has said (until then, the ones that came with the world). */
  pins?: LivePin[]
  /** The GM's rules for moving tokens, as they came with the pins (an older GM app sends none). */
  rules?: LiveRules
}

/**
 * The pins players see on a map, as public.player_view sends them: none of a map they can't see,
 * only pins marked for players, never one under the fog, and a linked page's name only when that
 * page is revealed to everyone. On a player's own device the world's copy is already filtered, so
 * this changes nothing there. `players` (page id → user ids, the GM's app only, for the live link)
 * says who plays each character, so a player character's token goes out with who may move it.
 *
 * `claimed` (the characters players have claimed, approved: on the GM's device only, for the live
 * link and the table screen) names a claimed character's token whose page is still GM only, as the
 * turn order does (tableStateFor): its pin says "Ally 1", because the pin reaches a stranger with the
 * public link too, but the table knows who it is. Left out, it is who `players` says plays someone.
 *
 * Tokens come first, so a map with more pins than a message carries (PINS_MAX) never loses one.
 */
export async function pinsForPlayers(map: WorldMap | null | undefined, players?: ReadonlyMap<string, readonly string[]>, claimed?: ReadonlySet<string>): Promise<LivePin[]> {
  if (!map || map.visibility !== 'players') return []
  const fog = map.fog?.on ? map.fog : undefined
  // A shown map is the map as it is today: each thing where it stands now, and nothing that isn't there now.
  const calendar = (await db.worlds.get(map.worldId))?.calendar
  const now = nowDay(calendar)
  const pins = (await db.pins.where({ mapId: map.id }).toArray())
    // (a pin shown to one player alone never goes on a screen the whole table sees: not the GM's GM-only
    // one with its list, nor the copy on that player's own device, which the server marks secretForYou)
    .filter((p) => p.visibility === 'players' && !p.secretForYou && pinRevealed(fog, p))
    .flatMap((p) => {
      // As players have it: nothing still to come, nothing the GM marked Private (so one gone on a Private day is still there for them).
      const theirs = playersPin(p, calendar)
      const q = theirs && pinAt(theirs, calendar, now)
      return q && (q === p || pinRevealed(fog, q)) ? [q] : []
    })
  const linked = await db.entities.bulkGet([...new Set(pins.flatMap((p) => (p.entityId ? [p.entityId] : [])))])
  const pages = new Map(linked.flatMap((e) => (e && e.visibility === 'players' && !e.template ? [[e.id, e.name] as const] : [])))
  // Claimed characters whose pages players can't all see: named on the live link only.
  const known = claimed ?? new Set(players?.keys() ?? [])
  const claimedNames = new Map(linked.flatMap((e) => (e && e.type === 'pc' && !e.template && !pages.has(e.id) && known.has(e.id) && e.name.trim() ? [[e.id, e.name.trim().slice(0, 80)] as const] : [])))
  const isToken = (p: (typeof pins)[number]) => !!p.token && p.kind === 'point' && !!p.position
  const out = tokensFirst(pins, isToken).map((p) => ({
    id: p.id,
    label: (isToken(p) && sideOf(p.token!.side) === 'pc' && p.entityId && claimedNames.get(p.entityId)) || p.label || (p.entityId && pages.get(p.entityId)) || '',
    // A token is all the pin says about it (nothing on it is GM only), and its page only when players have it.
    ...(isToken(p) ? { token: tokenOut(p.token, moversOf(p, players)), ...(p.entityId && pages.has(p.entityId) ? { entityId: p.entityId } : {}) } : {}),
    kind: p.kind,
    position: p.position,
    points: p.points,
    color: p.color,
    line: p.line,
    width: p.width,
    number: map.numbers ? p.number : undefined,
    piece: !!p.pieceId || undefined,
    party: (p.party && !!p.position) || undefined,
  }))
  return out.slice(0, PINS_MAX)
}

const tableRoom = (cloudId: string) => `table:${cloudId}`
const membersRoom = (cloudId: string) => `members:${cloudId}`
const inboxRoom = (cloudId: string) => `gm:${cloudId}`

/** The most a piece may weigh once it's text, so a message stays well inside what a live room carries. */
export const PATCH_MAX_CHARS = 170_000
const PATCHES_KEPT = 60
const PINS_MAX = 400

// ---------- what a player's app has heard ----------

const states = new Map<string, LiveMapState>()
const listeners = new Map<string, Set<() => void>>()
const tell = (cloudId: string) => listeners.get(cloudId)?.forEach((l) => l())

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
const text = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '')
const point = (x: unknown): [number, number] | undefined => (Array.isArray(x) && x.length === 2 && num(x[0]) !== undefined && num(x[1]) !== undefined ? [x[0], x[1]] : undefined)

const LINES: LineKind[] = ['road', 'trail', 'river', 'border', 'route', 'wall']

/**
 * A token's part of a pin, as it goes out and as it arrives: one of the three sides, a short id, and
 * a few movers. Going out, the movers are the ones the GM's app worked out (`movers`), never any kept
 * on the pin; arriving, the ones the message says (from the GM's room only).
 */
function tokenOut(t: unknown, movers: unknown): NonNullable<LivePin['token']> {
  const o = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>
  const fighter = text(o.fighter, 80)
  const who = Array.isArray(movers) ? [...new Set(movers.slice(0, 12).map((m) => text(m, 64)).filter(Boolean))] : []
  return { side: sideOf(o.side), ...(fighter ? { fighter } : {}), ...(who.length ? { movers: who } : {}) }
}

/** A pin as it arrived: nothing is taken on trust, not even from the GM's room. */
function readPin(p: Record<string, unknown>): LivePin | undefined {
  if (!p || typeof p !== 'object' || !text(p.id, 80)) return undefined
  const position = point(p.position)
  const points = Array.isArray(p.points) ? p.points.slice(0, 400).map(point).filter((x): x is [number, number] => !!x) : undefined
  const kind = p.kind === 'region' ? 'region' : p.kind === 'line' ? 'line' : 'point'
  // a line needs two points, an outline three
  const least = kind === 'line' ? 2 : 3
  if (!position && !(points && points.length >= least)) return undefined
  return {
    id: text(p.id, 80),
    label: text(p.label, 120),
    kind,
    position,
    points: points && points.length >= least ? points : undefined,
    color: text(p.color, 12),
    line: LINES.includes(p.line as LineKind) ? (p.line as LineKind) : undefined,
    width: num(p.width),
    number: num(p.number),
    piece: p.piece === true || undefined,
    party: (p.party === true && !!position) || undefined,
    ...(p.token && kind === 'point' && position ? { token: tokenOut(p.token, (p.token as Record<string, unknown>).movers), ...(text(p.entityId, 80) ? { entityId: text(p.entityId, 80) } : {}) } : {}),
  }
}

function readPatch(p: Record<string, unknown>): MapPatch | undefined {
  const v = num(p.v)
  const box = Array.isArray(p.box) && p.box.length === 4 ? p.box.map(num) : undefined
  const url = typeof p.img === 'string' && p.img.length <= PATCH_MAX_CHARS * 2 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p.img) ? p.img : undefined
  if (v === undefined || !url || !box || box.some((n) => n === undefined || n < 0 || n > 1)) return undefined
  const [x0, y0, x1, y1] = box as number[]
  if (x1 <= x0 || y1 <= y0) return undefined
  return { v, prev: num(p.prev) ?? 0, box: [x0, y0, x1, y1], url, whole: p.whole === true || undefined, soft: p.soft === true || undefined }
}

function hear(cloudId: string, p: Record<string, unknown>) {
  const asset = text(p.asset, 80)
  if (!asset) return
  const had = states.get(cloudId)
  const state: LiveMapState = had?.asset === asset ? { ...had } : { asset, patches: [] }
  if (Array.isArray(p.pins)) {
    state.pins = (p.pins as Record<string, unknown>[]).slice(0, PINS_MAX).map(readPin).filter((x): x is LivePin => !!x)
    // The rules come with every list of pins (none from an older GM app).
    state.rules = readRules(p.rules)
  }
  const patch = readPatch(p)
  const last = state.patches.at(-1)?.v ?? 0
  // The same piece twice, or an older one arriving late, adds nothing.
  if (patch && patch.v > last) state.patches = patch.whole ? [patch] : [...state.patches, patch].slice(-PATCHES_KEPT)
  states.set(cloudId, state)
  tell(cloudId)
}

/**
 * The pieces that can be laid over a player's picture, given the version of the picture they have:
 * those newer than it, as long as each follows on from the one before. `gap` says a piece is
 * missing (the rest can't be trusted to add up), so the app should ask for the whole picture.
 */
export function usablePatches(patches: MapPatch[], have: number) {
  const use: MapPatch[] = []
  let at = have
  for (const p of patches) {
    if (p.v <= at) continue
    if (!p.whole && p.prev > at) return { use, at, gap: true }
    use.push(p)
    at = p.v
  }
  return { use, at, gap: false }
}

/**
 * A player's side: listens for the live map of a joined world while something that shows it is on
 * screen. Gives what's been heard for this picture (the GM's id of it), or undefined.
 */
export function useLiveMap(cloudId: string | undefined, asset: string | undefined) {
  useEffect(() => {
    if (!cloudId) return
    const table = joinRoom(tableRoom(cloudId))
    table.on('map', (p) => hear(cloudId, p))
    // After a dropped connection the pins said before may be out of date: back to the world's own until the GM's app answers.
    table.on(JOINED, () => {
      const s = states.get(cloudId)
      if (s?.pins) {
        states.set(cloudId, { ...s, pins: undefined, rules: undefined })
        tell(cloudId)
      }
    })
    return () => table.leave()
  }, [cloudId])
  const state = useSyncExternalStore(
    (l) => {
      if (!cloudId) return () => {}
      const set = listeners.get(cloudId) ?? new Set()
      listeners.set(cloudId, set)
      set.add(l)
      return () => set.delete(l)
    },
    () => (cloudId ? states.get(cloudId) : undefined),
  )
  return state && state.asset === asset ? state : undefined
}

const asked = new Map<string, { asset: string; have: number; at: number }>()

/** A player's app tells the GM's which version of the picture it has (so it's sent the whole one if that's behind). */
export function askForMap(cloudId: string, asset: string, have: number) {
  // The same map is often on screen twice (the pop-up and the Now tab): one ask does for both.
  const was = asked.get(cloudId)
  if (was && was.asset === asset && was.have === have && Date.now() - was.at < 1000) return Promise.resolve(false)
  asked.set(cloudId, { asset, have, at: Date.now() })
  const room = joinRoom(membersRoom(cloudId))
  return room.send('map-ask', { asset, have }).finally(() => room.leave())
}

/** Calls fn each time a player's app connects to the GM's room (when the app opens, and again after the phone slept). */
export function onTableJoined(cloudId: string, fn: () => void) {
  const table = joinRoom(tableRoom(cloudId))
  table.on(JOINED, fn)
  if (table.connected()) fn()
  return () => table.leave()
}

/**
 * A player's try at moving their own token: to the GM's inbox, where only a GM listens, tried twice.
 * False if it couldn't be sent (then it went nowhere else).
 */
export async function sendTokenMove(cloudId: string, move: TokenMove) {
  return (await postOnce(inboxRoom(cloudId), 'token-move', move)) || postOnce(inboxRoom(cloudId), 'token-move', move)
}

/** Calls fn when the GM's app turns down a try (heard from the GM's room only, read field by field). */
export function onTokenNo(cloudId: string, fn: (n: string, why: MoveWhy | 'other') => void) {
  const table = joinRoom(tableRoom(cloudId))
  table.on('token-no', (p) => {
    const no = readNo(p)
    if (no) fn(no.n, no.why)
  })
  return () => table.leave()
}

/** Calls fn when the GM's app says the world changed in the cloud (a newer copy of the picture may be there). */
export function onWorldChanged(cloudId: string, fn: () => void) {
  const room = joinRoom(membersRoom(cloudId))
  room.on('changed', fn)
  return () => room.leave()
}

// ---------- the GM's side ----------

/** What the GM's app says about the map it's showing: see the top of this file. Only ever cut from the players' copy. */
export interface MapMessage {
  asset: string
  v: number
  prev?: number
  box?: [number, number, number, number]
  img?: string
  whole?: boolean
  soft?: boolean
  pins: LivePin[]
  /** The GM's rules for moving tokens, as players need them (src/tokenMoves.ts rulesOut). */
  rules?: LiveRules
}

/**
 * The GM's side of a shown map: `send` says something to every player, `onAsk` is called when a
 * player's app says which version of a picture it has, and `onMove` with each player's try at moving
 * a token (read field by field, and at most a few a second from one sender: see listenLimit), which
 * `no` turns down. A try from someone `who.member` doesn't know is dropped before it is counted (so
 * made-up ids can't use up what everyone together may send) and goes to `who.stranger` instead, with
 * no answer. Returns a function that closes it.
 */
export function hostLiveMap(
  cloudId: string,
  onAsk: (asset: string, have: number) => void,
  onMove?: (move: TokenMove) => void,
  who?: { member: (uid: string) => boolean; stranger: (uid: string) => void },
) {
  const table = joinRoom(tableRoom(cloudId))
  const members = joinRoom(membersRoom(cloudId))
  // Only GMs may listen in the inbox (a server without it just doesn't let anyone in).
  const inbox = onMove ? joinRoom(inboxRoom(cloudId)) : undefined
  members.on('map-ask', (p) => {
    const asset = text(p.asset, 80)
    if (asset) onAsk(asset, num(p.have) ?? 0)
  })
  const hear = listenLimit()
  inbox?.on('token-move', (p) => {
    const move = readMove(p)
    if (!move) return
    if (who && !who.member(move.uid)) return who.stranger(move.uid)
    if (hear(move.uid)) onMove!(move)
  })
  return {
    send: (m: MapMessage) => table.send('map', m),
    /** Turns a try down: its id and why, by one of the fixed words (never anything from the try). */
    no: (n: string, why: MoveWhy) => table.send('token-no', { n: n.slice(0, 40), why }),
    close: () => {
      table.leave()
      members.leave()
      inbox?.leave()
    },
  }
}
