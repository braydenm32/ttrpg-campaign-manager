import { db, newId, type Campaign, type Combatant, type Entity, type GmScreen, type MapHexes, type MapLight, type MapScale, type Pin, type PinToken, type Session, type TokenLoans, type WorldMap } from './db'
import { carriedLooksOf, withCarriedLook, type LightLook } from './lightColour'
import { carriedOf, withCarried, type LightKind } from './mapLight'
import { reachesPlayer, withheldCampaigns } from './campaignRule'
import { fogChangedHere } from './fog'
import { hexAt, hexDistance, hexMiddle, readHexes, toPoint } from './hexGrid'
import { drawnWidth, gridOf, tokenSize } from './mapSquares'
import { nowDay, pinAt, playersPin } from './mapTime'
import { foeSeenBy, isFoe, partyView } from './mapSight'
import { putParty, relight } from './partyMarker'
import { lentTo } from './tokenLoans'
import { tokenForPlayers } from './fogReveal'
import { TOKEN_SIZES, type TokenSize } from './tokenSizes'
import { sightNow } from './sightNow'
import { distanceText } from './travel'
import { firstName } from './firstName'

/**
 * Tokens on a map (round 1 of "tokens on shared maps"): someone standing on the map, drawn as a
 * round token with their portrait (or initials) in a coloured ring. A token is an ordinary point pin
 * with `token` (Pin.token), exactly as the party marker is one with `party`, so everything a pin
 * does holds for it: it syncs as its own small row, players get it only when it is marked for them
 * (Hidden from players is GM only), on a map they can see and not under the fog (public.player_view
 * on the server, pinsForPlayers for Show players and the TV), and Undo and Recently deleted know it.
 *
 * Everything on the pin reaches players, so:
 *  - its `label` is the name PLAYERS see: a player character's name, a page they can see by its
 *    name, a page they can't (or any name, while the Lectern hides names) as "Enemy 2" or "Ally 1",
 *    as the turn order does (tableStateFor). The GM's own screen shows the real name (realName);
 *  - its `entityId` is the page it stands for (the server drops it for a player who can't see the page);
 *  - its `color` is its ring.
 * Tokens are table play, not the map's own things: never in the key or its numbers, a printed or
 * exported map, the one web page, the layers, "What is here?", a trip or the time bar.
 *
 * A token stands for a combatant of the fight when it was put down from the fight (`token.fighter`),
 * or by its page when that page is only one combatant's (a player character, a named villain). Where
 * combatants stood before tokens (Combatant.spot) is read once and turned into tokens (convertSpots).
 *
 * Nothing here draws: src/mapTokens.tsx has the layer that draws tokens everywhere a map is drawn,
 * and src/mapTokensPanel.tsx the GM's Tokens panel.
 */

export type TokenSide = PinToken['side']
export const TOKEN_SIDES: readonly TokenSide[] = ['pc', 'ally', 'foe']

type Point = [number, number]
/** What a token's map needs to say where it stands. */
type TokenMap = Pick<WorldMap, 'width' | 'height' | 'grid' | 'drawing' | 'hexes'>

// How big a token can be (src/tokenSizes.ts: one more size is one more line there).
export { TOKEN_SIZES, type TokenSize }
const SIZE_WORDS = Object.keys(TOKEN_SIZES) as TokenSize[]

/** A size as it may be used: one of TOKEN_SIZES' words, anything else (from a backup or over the wire) is one square. */
export const sizeOf = (x: unknown): TokenSize | undefined => (SIZE_WORDS.includes(x as TokenSize) ? (x as TokenSize) : undefined)

/** How many squares across a token covers. */
export const squaresAcross = (size: unknown) => TOKEN_SIZES[sizeOf(size)!]?.squares ?? 1

/** How many times a token's width it is drawn: its squares on a map with squares, else a little bigger. */
export const drawnTimes = (size: unknown, squares: boolean) => {
  const s = sizeOf(size)
  return !s ? 1 : squares ? TOKEN_SIZES[s].squares : TOKEN_SIZES[s].times
}

/** Whether a pin is a token (it is left out of everything that isn't table play). */
export const isToken = (p: Pick<Pin, 'token'>) => !!p.token

/** The tokens among a map's pins: point pins with a spot. */
export const tokensOf = <P extends Pick<Pin, 'token' | 'kind' | 'position'>>(pins: P[]) => pins.filter((p) => !!p.token && p.kind === 'point' && !!p.position)

/** Rings for player characters, easy to tell apart on any map: each character takes the first one free on its map. */
export const PC_COLOURS = ['#4fc3f7', '#ffb74d', '#ba68c8', '#81c784', '#f06292', '#4db6ac', '#fff176', '#f5f5f5']
/** Allies: a pale grey ring. */
export const ALLY_COLOUR = '#cfd8dc'
/** Foes: a soft red ring. */
export const FOE_COLOUR = '#e57373'

const HEX = /^#[0-9a-f]{6}$/i

/** A side as it may be used: only the three, anything else (from a backup or over the wire) is a foe. */
export const sideOf = (x: unknown): TokenSide => (x === 'pc' || x === 'ally' ? x : 'foe')

/** A token's ring colour: its own, when it's a plain #rrggbb colour, else its side's. */
export const ringOf = (side: unknown, colour: unknown) => (typeof colour === 'string' && HEX.test(colour) ? colour.toLowerCase() : sideOf(side) === 'pc' ? PC_COLOURS[0] : sideOf(side) === 'ally' ? ALLY_COLOUR : FOE_COLOUR)

/** The ring a new token gets: a player character the first colour no other character on the map has, an ally grey, a foe red. */
export function colourFor(side: TokenSide, onMap: Pick<Pin, 'token' | 'color'>[]): string {
  if (side === 'foe') return FOE_COLOUR
  if (side === 'ally') return ALLY_COLOUR
  const pcs = onMap.filter((p) => p.token?.side === 'pc')
  const used = new Set(pcs.map((p) => p.color.toLowerCase()))
  return PC_COLOURS.find((c) => !used.has(c)) ?? PC_COLOURS[pcs.length % PC_COLOURS.length]
}

/** "Enemy 2" → "E2", "Wren" → "Wr", "Black Pudding" → "BP". */
export function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  const last = words[words.length - 1]
  if (words.length > 1 && /^\d+$/.test(last)) return `${words[0][0]}${last}`.toUpperCase()
  if (words.length > 1) return `${words[0][0]}${words[1][0]}`.toUpperCase()
  return words[0].slice(0, 2).replace(/^./, (c) => c.toUpperCase())
}

/**
 * A token's own part as the GM's app writes it: its side and its combatant, nothing else. A pin from
 * an early test build may still carry who could move it (`movers`, players' user ids): it is dropped
 * the next time the GM's app writes the token, and never read (see moversOf).
 */
export function cleanToken(t: PinToken | undefined): PinToken | undefined {
  if (!t) return t
  const size = sizeOf(t.size)
  return { side: sideOf(t.side), ...(typeof t.fighter === 'string' && t.fighter ? { fighter: t.fighter } : {}), ...(size ? { size } : {}) }
}

/** A pin's changes as the GM's app writes them: an old token part is cleaned on the way (see cleanToken). */
export const tokenPatch = (p: Pick<Pin, 'token'>, patch: Partial<Pin>): Partial<Pin> => (p.token && 'movers' in p.token ? { ...patch, token: cleanToken(p.token) } : patch)

/**
 * Who may move a token, worked out on the GM's device from who plays whom (an approved claim) and the
 * GM's loans: the players of a player character's token, and anyone the GM lent this token to ("Let …
 * move this" on its card: a pet, a hireling, an absent friend's character), by their user ids. Never
 * read from the pin and never kept on it, because everything on a pin also reaches a stranger with the
 * public link; it goes out only on the live link, whose rooms are the world's members' (src/cloud/liveMap.ts
 * pinsForPlayers). `players` is page id → the user ids of its approved players; `loans` the GM's own
 * (gmScreen.tokenLoans, read on the GM's device only).
 */
export function moversOf(t: Pick<Pin, 'id' | 'token' | 'entityId'>, players: ReadonlyMap<string, readonly string[]> | undefined, loans?: TokenLoans): string[] {
  if (!t.token) return []
  const own = sideOf(t.token.side) === 'pc' && t.entityId ? (players?.get(t.entityId) ?? []) : []
  return [...new Set([...own, ...lentTo(loans, t.id)])]
}

/** The players a token is lent to (src/tokenLoans.ts, where the sight's sums read it too). */
export { lentTo }

/**
 * The GM's loans with one player let move a token (`on`) or not any more: a loan for a pin that is
 * gone (`alive` says which are still there) is dropped on the way, and so is a token lent to no one.
 * None left: undefined (nothing kept).
 */
export function withLoan(loans: TokenLoans | undefined, pinId: string, userId: string, on: boolean, alive: (pinId: string) => boolean): TokenLoans | undefined {
  const out: TokenLoans = {}
  for (const id of Object.keys(loans ?? {})) {
    const list = lentTo(loans, id)
    if (alive(id) && list.length) out[id] = list
  }
  const now = lentTo(out, pinId).filter((u) => u !== userId)
  if (on && alive(pinId) && userId && now.length < 12) now.push(userId)
  if (now.length) out[pinId] = now
  else delete out[pinId]
  return Object.keys(out).length ? out : undefined
}

/**
 * Lets a player move a token, or takes it back (gmScreen.tokenLoans: the GM's own, never on the pin). A
 * loan for a token that is gone is dropped on the way (withLoan).
 */
export async function setTokenLoan(worldId: string, pinId: string, userId: string, on: boolean) {
  await db.transaction('rw', db.worlds, db.pins, async () => {
    const w = await db.worlds.get(worldId)
    if (!w) return
    const had = w.gmScreen?.tokenLoans
    const alive = new Set((await db.pins.bulkGet([...new Set([...Object.keys(had ?? {}), pinId])])).flatMap((p) => (p ? [p.id] : [])))
    const next = withLoan(had, pinId, userId, on, (id) => alive.has(id))
    await db.worlds
      .where('id')
      .equals(worldId)
      .modify((x) => {
        const screen: GmScreen = { pages: [], rolls: [], ...x.gmScreen }
        if (next) screen.tokenLoans = next
        else delete screen.tokenLoans
        x.gmScreen = screen
        x.updatedAt = Date.now()
      })
  })
}

/**
 * What a token carries ("Carries" on its card): kept in the map's fog (MapLight.carried), never on the
 * pin, and only while it differs from nothing; an entry for a token gone from the map is dropped on the
 * way (withCarried). A light only reaches players while they get the token (carriedLights). Carrying
 * nothing, its light's look (MapLight.carriedLook) goes too; `look`: the look it had, for Undo. Returns
 * what it carried before and how that looked, to put back.
 */
export async function setCarried(mapId: string, pinId: string, kind: LightKind | undefined, look?: LightLook): Promise<{ kind?: LightKind; look?: LightLook }> {
  let was: { kind?: LightKind; look?: LightLook } = {}
  fogChangedHere(mapId)
  await db.transaction('rw', db.maps, db.pins, async () => {
    const m = await db.maps.get(mapId)
    if (!m) return
    const alive = new Set((await db.pins.where({ mapId }).toArray()).map((p) => p.id))
    const had = carriedLooksOf(m.fog?.light).get(pinId)
    was = { kind: carriedOf(m.fog?.light).get(pinId), look: had }
    const next = withCarried(m.fog?.light, pinId, kind, (id) => alive.has(id))
    const looks = withCarriedLook(m.fog?.light, pinId, kind ? (look ?? had) : undefined, (id) => alive.has(id))
    await db.maps
      .where('id')
      .equals(mapId)
      .modify((x) => {
        if (!next && !x.fog?.light?.carried && !x.fog?.light?.carriedLook) return
        const light: MapLight = { level: 'day', lights: [], ...x.fog?.light }
        if (next) light.carried = next
        else delete light.carried
        if (looks) light.carriedLook = looks
        else delete light.carriedLook
        x.fog = { on: false, shapes: [], ...x.fog, light }
      })
  })
  return was
}

/** Who plays whom, from the claims the GM's app knows (only approved ones): page id → user ids. */
export function playersOf(claims: Iterable<{ entityId: string; userId: string; approved?: boolean; pending?: boolean }>): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const c of claims) {
    if (c.approved === false || c.pending || !c.userId || !c.entityId) continue
    const had = out.get(c.entityId) ?? []
    if (!had.includes(c.userId)) out.set(c.entityId, [...had, c.userId])
  }
  return out
}

// ---------- where a token stands ----------

/**
 * The spots a token can stand on, by its size. On a map with squares: the middles of the squares, or
 * for a token an even number of squares across (Large, Gargantuan) the corners where four meet, so it
 * covers whole squares. On a map with hexes and no squares: the middles of the hexes, whatever its size. Else
 * anywhere (a drag is followed and walked in steps of half a token). The sums below work in picture
 * pixels (x right, y down) and give map points (Leaflet's [y up from the bottom, x]), as pins keep them.
 */
export type Spots =
  | { kind: 'squares'; size: number; x0: number; y0: number; height: number }
  | { kind: 'hexes'; hexes: MapHexes; height: number }
  | { kind: 'free'; step: number; height: number }

/** A spot: a square's (or corner's) column and row, a hex's column and row, or a point in the picture itself. */
export type Cell = [number, number]

export function spotsOf(map: TokenMap, size?: unknown): Spots {
  const g = gridOf(map as WorldMap)
  if (g) {
    const half = squaresAcross(size) % 2 ? g.size / 2 : 0
    return { kind: 'squares', size: g.size, x0: g.x + half, y0: g.y + half, height: map.height }
  }
  const hexes = readHexes(map.hexes)
  if (hexes) return { kind: 'hexes', hexes, height: map.height }
  return { kind: 'free', step: tokenSize(map) / 2, height: map.height }
}

/** The spot a map point is on (the nearest middle, or corner). */
export function cellOf(s: Spots, [lat, lng]: Point): Cell {
  const x = lng
  const y = s.height - lat
  // (+ 0: a -0 would name no spot)
  if (s.kind === 'squares') return [Math.round((x - s.x0) / s.size) + 0, Math.round((y - s.y0) / s.size) + 0]
  if (s.kind === 'hexes') {
    const h = hexAt(s.hexes, [x, y])
    return [h.col, h.row]
  }
  return [x, y]
}

/** Where a token on a spot stands, as a map point. */
export function middleOf(s: Spots, [a, b]: Cell): Point {
  if (s.kind === 'squares') return [s.height - (s.y0 + b * s.size), s.x0 + a * s.size]
  if (s.kind === 'hexes') return toPoint(hexMiddle(s.hexes, { col: a, row: b }), s.height)
  return [s.height - b, a]
}

export const sameCell = (a: Cell, b: Cell) => a[0] === b[0] && a[1] === b[1]

/**
 * The spots on the way from one to another, each next to the one before (one of a square's eight
 * neighbours, or a hex's six; on a map with neither, steps of half a token), `a` left out and `b` last.
 */
export function stepsBetween(s: Spots, a: Cell, b: Cell): Cell[] {
  const out: Cell[] = []
  if (s.kind === 'squares') {
    const di = b[0] - a[0]
    const dj = b[1] - a[1]
    const n = Math.max(Math.abs(di), Math.abs(dj))
    for (let k = 1; k <= n; k++) out.push([a[0] + Math.round((di * k) / n) + 0, a[1] + Math.round((dj * k) / n) + 0])
    return out
  }
  if (s.kind === 'hexes') {
    const from = { col: a[0], row: a[1] }
    const to = { col: b[0], row: b[1] }
    const n = hexDistance(s.hexes, from, to)
    const [ax, ay] = hexMiddle(s.hexes, from)
    const [bx, by] = hexMiddle(s.hexes, to)
    // (a hair to one side, so a line along the edge between two hexes always falls in one of them)
    const e = s.hexes.size * 1e-6
    for (let k = 1; k <= n; k++) {
      const h = hexAt(s.hexes, [ax + ((bx - ax) * k) / n + e, ay + ((by - ay) * k) / n + 2 * e])
      out.push([h.col, h.row])
    }
    return out
  }
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / s.step - 1e-9)
  for (let k = 1; k <= n; k++) out.push(k === n ? b : [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  return out
}

/**
 * Where a token put down at `at` stands: in the middle of that square (a Large or Gargantuan one on the
 * corner where four meet, a Huge one in the middle of its middle square), in the middle of that hex on a map with
 * hexes and no squares, else where it was put.
 */
export function tokenSpot(map: TokenMap, at: Point, size?: unknown): Point {
  const s = spotsOf(map, size)
  return s.kind === 'free' ? at : middleOf(s, cellOf(s, at))
}

/** Where a token stands once its size changes: on a map with squares the square at its top left stays where it is (else it stays put). */
export function resizedSpot(map: TokenMap, at: Point, from: unknown, to: unknown): Point {
  const g = gridOf(map as WorldMap)
  if (!g) return tokenSpot(map, at, to)
  // from the middle of the top left square to the token's middle: right and down in the picture
  const shift = (size: unknown) => ((squaresAcross(size) - 1) / 2) * g.size
  const d = shift(to) - shift(from)
  return tokenSpot(map, [at[0] - d, at[1] + d], to)
}

/**
 * A token's size from its page's "Size" detail (the GM's copy of the page): Large, Huge or Gargantuan
 * (its first word), else none (one square).
 */
export function sizeFromPage(page: Pick<Entity, 'fields'> | undefined): TokenSize | undefined {
  const f = page?.fields?.find((d) => d.key.trim().toLowerCase() === 'size')
  return sizeOf(f?.value.trim().split(/[\s,;(]+/)[0]?.toLowerCase())
}

/** A token's speed when its page doesn't say. */
export const DEFAULT_SPEED = 30
const SPEED_NAMES = ['speed', 'speed (walk)', 'walk speed', 'walking speed']

/**
 * A token's speed, in feet: the first number in its page's "Speed" detail (also "Speed (walk)", "Walk
 * speed" or "Walking speed", any case), as a whole number from 0 to 1000; else none (DEFAULT_SPEED is
 * used). `players` leaves out details marked GM only (what goes on the live link).
 */
export function speedOf(page: Pick<Entity, 'fields'> | undefined, players = false): number | undefined {
  for (const f of page?.fields ?? []) {
    if ((players && f.gm) || !SPEED_NAMES.includes(f.key.trim().replace(/\s+/g, ' ').toLowerCase())) continue
    const n = f.value.match(/\d+(?:\.\d+)?/)
    if (!n) continue
    const feet = Math.round(Number(n[0]))
    return feet >= 0 && feet <= 1000 ? feet : undefined
  }
  return undefined
}

// ---------- a drag: its path, and how far it went ----------

/** How a drag is counted on a map: by its squares (feet a square), by its hexes (miles a hex), by its scale (straight from where it stood), or not at all. */
export type DragWay = { kind: 'squares'; feet: number } | { kind: 'hexes'; miles: number } | { kind: 'scale'; scale: MapScale } | { kind: 'none' }

export function dragWayOf(map: TokenMap & Pick<WorldMap, 'scale'>): DragWay {
  const g = gridOf(map as WorldMap)
  if (g) return { kind: 'squares', feet: typeof g.feet === 'number' && g.feet > 0 ? g.feet : 5 }
  const h = readHexes(map.hexes)
  if (h) return { kind: 'hexes', miles: h.miles ?? 6 }
  const s = map.scale
  if (s && s.pixels > 0 && s.distance > 0 && typeof s.unit === 'string') return { kind: 'scale', scale: s }
  return { kind: 'none' }
}

/**
 * A drag's path with the pointer at `at`: the spots it went through from where the token stood (the
 * middles of the squares or hexes, a Large token's corners). A spot the pointer jumped over is filled
 * in, and going back onto the spot before takes that step off again, so a wiggle adds nothing. On a map
 * with neither, a point each time the pointer has gone half a token further. `size` is the map's
 * [height, width]: the pointer is kept inside the picture.
 */
export function followDrag(s: Spots, path: Point[], at: Point, [h, w]: Point): Point[] {
  const p: Point = [Math.min(h, Math.max(0, at[0])), Math.min(w, Math.max(0, at[1]))]
  if (s.kind === 'free') {
    const last = path[path.length - 1]
    return !last ? [p] : Math.hypot(p[0] - last[0], p[1] - last[1]) >= s.step ? [...path, p] : path
  }
  if (!path.length) return [middleOf(s, cellOf(s, p))]
  const goal = cellOf(s, p)
  const here = cellOf(s, path[path.length - 1])
  if (sameCell(here, goal)) return path
  const out = [...path]
  for (const c of stepsBetween(s, here, goal)) {
    if (out.length > 1 && sameCell(cellOf(s, out[out.length - 2]), c)) out.pop()
    else out.push(middleOf(s, c))
  }
  return out
}

/**
 * The feet a drag counts against a token's speed: this drag on its own, or in the token's own turn in a
 * fight, this drag on top of the feet it has already moved this turn (`before`, from the turn's tally).
 */
export const feetTowardSpeed = (thisDrag: number, before?: number) => (before === undefined ? thisDrag : before + thisDrag)

/**
 * The feet a token's way counts against its speed: on a map with squares each step to a next square
 * once, straight or diagonal (as the chip counts a drag), from one spot of `path` to the next; on any
 * other map nothing (speed is only warned of on squares).
 */
export function feetOf(ground: Pick<TokenGround, 'way' | 'spots'>, path: Point[], size?: unknown): number {
  if (ground.way.kind !== 'squares' || path.length < 2) return 0
  const s = ground.spots(size)
  let steps = 0
  for (let i = 1; i < path.length; i++) {
    const [a0, a1] = cellOf(s, path[i - 1])
    const [b0, b1] = cellOf(s, path[i])
    steps += Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1))
  }
  return Math.round(steps * ground.way.feet * 100) / 100
}

/**
 * How far each token has gone in one turn of a fight ("the round:whose turn it is", turnKey), move by
 * move, as one device counted its own drags (a player's phone, or the GM's screen). Kept in memory
 * only: nothing of it is sent, and the referee never looks at speed. A new turn starts from nothing.
 */
export interface TurnTally {
  turn?: string
  moves: { id: string; pin: string; feet: number }[]
}

export const NO_TALLY: TurnTally = { moves: [] }

/** The turn a tally is kept for: the round and whose turn it is (none outside a fight). */
export const turnKey = (fight: { round?: number; turn?: string } | undefined) => (fight?.turn ? `${fight.round ?? 0}:${fight.turn}` : undefined)

/** A move made in a turn, by its id: it counts in that turn (a move counted in another turn starts the tally again). */
export function tallyMove(t: TurnTally, turn: string, move: TurnTally['moves'][number]): TurnTally {
  const kept = t.turn === turn ? t.moves.filter((m) => m.id !== move.id) : []
  return { turn, moves: [...kept, { ...move, feet: Math.max(0, move.feet) }] }
}

/** A move taken back (Undo): its feet come off again. */
export const untallyMove = (t: TurnTally, id: string): TurnTally => (t.moves.some((m) => m.id === id) ? { ...t, moves: t.moves.filter((m) => m.id !== id) } : t)

/**
 * The feet a token has already moved in this turn, for the chip while it is dragged: none (undefined)
 * when it isn't its turn in a fight (each drag then counts on its own), 0 at the start of its turn.
 */
export function feetThisTurn(t: TurnTally, turn: string | undefined, pin: string): number | undefined {
  if (!turn) return undefined
  if (t.turn !== turn) return 0
  return Math.round(t.moves.filter((m) => m.pin === pin).reduce((n, m) => n + m.feet, 0) * 100) / 100
}

/**
 * What the chip by a dragged token says: "25 ft · 5 squares" (every step to a next square counts once,
 * straight or diagonal), "35 ft · past your speed (30 ft)" (`over`: a warning, never a stop), "3 hexes ·
 * 18 miles", or on a map with a scale the straight distance from where it stood ("12 miles"). Nothing
 * before it has left its spot, or on a map with no way to measure. `whose` is "your" on a player's own
 * token, "its" on the GM's screen. In the token's own turn in a fight (`before`: the feet it has already
 * moved this turn, TurnTally), the feet and squares are the whole turn's: "35 ft this turn · past your
 * speed (30 ft)", "20 ft this turn · 4 squares".
 */
export function dragWords(way: DragWay, path: Point[], at: Point, speed: number | undefined, whose: 'your' | 'its', before?: number): { text: string; over: boolean } | undefined {
  const steps = path.length - 1
  const round = (n: number) => Math.round(n * 100) / 100
  if (way.kind === 'squares') {
    if (steps < 1) return undefined
    const feet = round(feetTowardSpeed(steps * way.feet, before))
    const squares = before === undefined ? steps : Math.round(feet / way.feet)
    const turn = before === undefined ? '' : ' this turn'
    const most = speed ?? DEFAULT_SPEED
    if (feet > most) return { text: `${feet} ft${turn} · past ${whose} speed (${most} ft)`, over: true }
    return { text: `${feet} ft${turn} · ${squares} ${squares === 1 ? 'square' : 'squares'}`, over: false }
  }
  if (way.kind === 'hexes') {
    if (steps < 1) return undefined
    return { text: `${steps} ${steps === 1 ? 'hex' : 'hexes'} · ${distanceText(steps * way.miles, 'miles')}`, over: false }
  }
  if (way.kind === 'scale' && path.length) {
    const px = Math.hypot(at[0] - path[0][0], at[1] - path[0][1])
    if (px < 1e-6) return undefined
    return { text: distanceText((px / way.scale.pixels) * way.scale.distance, way.scale.unit), over: false }
  }
  return undefined
}

/** The spots a player's try goes through (TokenMove.via): its path without where it stood and where it ends, at most 60, evenly picked when longer. */
export function viaOf(path: Point[], most = 60): Point[] {
  const inner = path.slice(1, -1)
  if (inner.length <= most) return inner
  return Array.from({ length: most }, (_, i) => inner[Math.round((i * (inner.length - 1)) / (most - 1))])
}

/**
 * What a screen needs to draw and move tokens on a map: its size, a token's width as drawn (map pixels,
 * or 0 for a fixed size on screen), whether Large, Huge and Gargantuan cover squares, where a token stands, the
 * spots a drag goes through, and how a drag is counted.
 */
export interface TokenGround {
  /** The map's [height, width]. */
  size: Point
  width: number
  squares: boolean
  snap: (at: Point, size?: unknown) => Point
  spots: (size?: unknown) => Spots
  way: DragWay
}

export function tokenGround(map: TokenMap & Pick<WorldMap, 'scale'>): TokenGround {
  return {
    size: [map.height, map.width],
    width: drawnWidth(map),
    squares: !!gridOf(map as WorldMap),
    snap: (at, size) => tokenSpot(map, at, size),
    spots: (size) => spotsOf(map, size),
    way: dragWayOf(map),
  }
}

/**
 * Where tokens are drawn when several stand on one spot (the same square or hex: the party in one hex,
 * say): fanned a little round it, so each can be seen and picked, in a steady order (by id). Display
 * only: where each is stored doesn't change. `home` is the spot each stands on, `group` names it, and
 * `out` says how far from it a group of n is drawn (in map units). Only the tokens that share a spot are in the answer.
 */
export function fanOut(tokens: { id: string; home: Point; group: string }[], out: (n: number) => number): Map<string, Point> {
  const groups = new Map<string, typeof tokens>()
  for (const t of tokens) groups.set(t.group, [...(groups.get(t.group) ?? []), t])
  const drawn = new Map<string, Point>()
  for (const g of groups.values()) {
    if (g.length < 2) continue
    const r = out(g.length)
    // two side by side; more round the spot from the top
    const start = g.length === 2 ? Math.PI : -Math.PI / 2
    ;[...g]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .forEach((t, k) => {
        const a = start + (2 * Math.PI * k) / g.length
        drawn.set(t.id, [t.home[0] - Math.sin(a) * r, t.home[1] + Math.cos(a) * r])
      })
  }
  return drawn
}

/**
 * How far from its spot a token in a group of n is drawn (fanOut), in map units: a little further the
 * more there are (`out` is a token's width), but always well inside its square or hex (at most 0.4 of
 * the way to the next spot), never on the line between two, where a nudge would snap it into the next.
 */
export function fanRadius(n: number, out: number, spots?: Spots): number {
  const r = out * (n <= 2 ? 0.3 : n <= 4 ? 0.4 : 0.5)
  const apart = spots?.kind === 'squares' ? spots.size : spots?.kind === 'hexes' ? Math.sqrt(3) * spots.hexes.size : Infinity
  return Math.min(r, 0.4 * apart)
}

/**
 * Where a fanned-out token was dropped, as a move of its own spot: on a map with neither squares nor
 * hexes nothing snaps, so the fan's offset (where it was drawn, less its spot) is taken off again and a
 * small drag or a tap doesn't keep it where it was drawn.
 */
export const unfanned = (at: Point, drawnAt: Point, home: Point): Point => [at[0] - (drawnAt[0] - home[0]), at[1] - (drawnAt[1] - home[1])]

/** "Enemy 3": the first number no token on the map is called by already. */
export function numbered(word: 'Enemy' | 'Ally', onMap: Pick<Pin, 'label'>[]): string {
  const taken = new Set(onMap.flatMap((p) => (p.label.startsWith(`${word} `) && /^\d+$/.test(p.label.slice(word.length + 1)) ? [Number(p.label.slice(word.length + 1))] : [])))
  let n = 1
  while (taken.has(n)) n++
  return `${word} ${n}`
}

/**
 * A name typed in for a token with no page and no combatant ("Cutthroat") that a token on the map is
 * called by already: numbered as the Lectern numbers a second one ("Cutthroat 2", then 3), so the table
 * can tell them apart. Anything else keeps the name it was given.
 */
function againNumbered(name: string, who: Pick<TokenWho, 'page' | 'entityId' | 'fighter'>, onMap: Pick<Pin, 'label'>[]) {
  if (who.page || who.entityId || who.fighter || /^(Enemy|Ally) \d+$/.test(name)) return name
  const taken = new Set(onMap.map((p) => p.label))
  if (!taken.has(name)) return name
  let n = 2
  while (taken.has(`${name} ${n}`)) n++
  return `${name.slice(0, 74)} ${n}`
}

/** A world's campaigns as the campaign rule needs them (src/campaignRule.ts). */
export type TokenCampaigns = Pick<Campaign, 'id' | 'visibility'>[]

/**
 * Whether every player (and a stranger with the public link) may be told about a page: revealed to
 * players, and not one the campaign rule holds back from anyone (src/campaignRule.ts, `withheld_campaigns`
 * on the server). The most it holds back is from a player with no character, so a page that reaches
 * them reaches everyone: a page of no campaign, or of one that is gone, is the shared world's; one of a
 * campaign is safe only when the world has fewer than two campaigns players can see and that campaign
 * isn't hidden. A player character always goes (as the rule says). Without the campaigns (not read),
 * a page of a campaign counts as one players can't see.
 */
function seen(page: Entity | undefined, campaigns: TokenCampaigns | undefined) {
  if (!page || page.visibility !== 'players' || page.template) return false
  if (page.type === 'pc' || !page.campaignId) return true
  return !!campaigns && reachesPlayer(page, withheldCampaigns(campaigns, []))
}

/**
 * The name players see on a token, kept on the pin (so it also reaches a stranger with the public
 * link), by the turn order's rule (tableStateFor in src/cloud/table.ts): a player character whose page
 * everyone can see, by the page's name; a page they can't see (on any side), or one the campaign rule
 * keeps from some player, as "Enemy N" or "Ally N", never by its name; any other name as it is, unless
 * the Lectern hides names (then a foe or ally is numbered too). A character a player has claimed whose
 * page is still GM only is "Ally N" here too: its name goes only on the members' live link
 * (pinsForPlayers), never on the pin. `name` is the combatant's name, or the name typed for a quick
 * token. A combatant whose page (`entityId`) can't be found here (not read yet, a template, gone)
 * counts as one players can't see: never named. `campaigns` are the world's (see seen).
 */
export function playersName(f: { side: TokenSide; name: string; page?: Entity; entityId?: string; hideNames?: boolean; campaigns?: TokenCampaigns }, onMap: Pick<Pin, 'label'>[]): string {
  if (f.side === 'pc' && f.page && seen(f.page, f.campaigns)) return f.page.name.trim().slice(0, 80) || 'A hero'
  const secret = (!!f.page && !seen(f.page, f.campaigns)) || (!f.page && !!f.entityId)
  const unnamed = secret || (!!f.hideNames && f.side !== 'pc')
  if (unnamed) return numbered(f.side === 'foe' ? 'Enemy' : 'Ally', onMap)
  return (f.name.trim() || f.page?.name.trim() || 'Token').slice(0, 80)
}

/**
 * The name written under a token on a map: a player character goes by their first name there ("Borrin"
 * for "Borrin Halt"), so a party standing together stays readable; everyone else by the whole name, and
 * so does a name whose last word is a number ("Ally 2", never just "Ally") or that is one word.
 */
export function nameOnMap(t: { name: string; side: TokenSide }) {
  const name = t.name.trim().slice(0, 60)
  const words = name.split(/\s+/)
  const first = firstName(name)
  if (words.length < 2 || /^\d+$/.test(words[words.length - 1])) return name
  return t.side === 'pc' && first.length >= 3 ? first : name
}

/**
 * Whether a token still goes by its page's own name for players: "Dannic Rook" for that page, or
 * "Goblin 2" for the page "Goblin" (a second one, as the Lectern numbers them). A token the GM gave
 * another name under "Players see" ("A stranger in a grey coat") is in disguise: players' screens are
 * then given nothing that leads from the token to the page, not its id on the live link and not its
 * picture inside the token (pinsForPlayers in src/cloud/liveMap.ts, MapView). A player character's
 * token is never in disguise (its name can't be changed on the card).
 */
export function namedForPage(label: string, pageName: string | undefined) {
  const a = label.trim().toLowerCase()
  const b = (pageName ?? '').trim().toLowerCase()
  return !!b && (a === b || (a.startsWith(`${b} `) && /^\d+$/.test(a.slice(b.length + 1))))
}

/** The combatant a token stands for in this fight: by its own combatant, else by its page when that page is one combatant's only. */
export function fighterOf(t: Pick<Pin, 'entityId' | 'token'>, fighters: Combatant[]): Combatant | undefined {
  const own = t.token?.fighter ? fighters.find((c) => c.id === t.token!.fighter) : undefined
  if (own || !t.entityId) return own
  const same = fighters.filter((c) => c.entityId === t.entityId)
  return same.length === 1 ? same[0] : undefined
}

/** The token that stands for a combatant on a map, if it has one there. */
export function tokenFor<P extends Pick<Pin, 'entityId' | 'token'>>(c: Combatant, tokens: P[], fighters: Combatant[]): P | undefined {
  return tokens.find((t) => t.token?.fighter === c.id) ?? tokens.find((t) => fighterOf(t, fighters)?.id === c.id)
}

/** What the GM's own screen calls a token: its page's name, else its combatant's, else what players see. */
export function realName(t: Pick<Pin, 'entityId' | 'token' | 'label'>, pages: Map<string, Entity>, fighters: Combatant[] = []): string {
  return (t.entityId && pages.get(t.entityId)?.name) || fighterOf(t, fighters)?.name || t.label || 'Token'
}

// ---------- putting tokens down ----------

/** What the GM's screen knows when it puts a token down. */
export interface TokenPlace {
  map: Pick<WorldMap, 'id' | 'worldId' | 'width' | 'height' | 'grid' | 'drawing' | 'hexes'>
  /** The tokens on the map now. */
  onMap: Pin[]
  /** The fight in the session in hand (its combatants), if any. */
  fighters: Combatant[]
  /**
   * The world's campaigns, for the campaign rule (see seen). placeToken, placePartyTokens and
   * convertSpots read them again from the database, so a list on screen that hasn't loaded can't name anyone.
   */
  campaigns?: TokenCampaigns
  /** The Lectern's "hide names" (Show players › what players see). */
  hideNames: boolean
  /** New tokens that aren't player characters start Hidden from players (a setting of the device). */
  startHidden: boolean
  /**
   * The fight has started, so players saw its combatants on the map already: only for convertSpots,
   * so a combatant players saw stays in view as a token (one put down from now on follows startHidden).
   */
  started?: boolean
}

/** Who a token is for: a combatant of the fight, a page, or a name typed in. */
export interface TokenWho {
  side: TokenSide
  name: string
  page?: Entity
  /** A combatant's page by id, even when the page itself isn't to hand (then it is never named). */
  entityId?: string
  fighter?: string
}

/** A token's pin, new: what players see named, its ring, shown or hidden. */
export function newToken(cx: TokenPlace, at: [number, number], who: TokenWho, onMap: Pin[] = cx.onMap): Pin {
  // Who may move it is never kept on it (see moversOf). A page whose "Size" says Large, Huge or Gargantuan starts at that size.
  const size = sizeFromPage(who.page)
  const token: PinToken = { side: who.side, ...(who.fighter ? { fighter: who.fighter } : {}), ...(size ? { size } : {}) }
  return {
    id: newId(),
    worldId: cx.map.worldId,
    mapId: cx.map.id,
    label: playersName({ ...who, hideNames: cx.hideNames, campaigns: cx.campaigns }, onMap),
    kind: 'point',
    position: tokenSpot(cx.map, at, size),
    color: colourFor(who.side, onMap),
    // A player character is out in the open; anyone else as the device says (GM only until revealed, unless the GM turned that off).
    visibility: who.side === 'pc' || (cx.started && who.fighter) || !cx.startHidden ? 'players' : 'gm',
    note: '',
    ...(who.page ? { entityId: who.page.id } : {}),
    token,
  }
}

/**
 * The token already on the map for this: a combatant's own (or a token of its page no one else in the
 * fight stands for), or a page's (one token to a page on a map). A name typed in always makes a new one.
 */
export function tokenAlready(cx: Pick<TokenPlace, 'onMap' | 'fighters'>, who: Pick<TokenWho, 'fighter' | 'page'>): Pin | undefined {
  if (who.fighter) {
    const c = cx.fighters.find((x) => x.id === who.fighter)
    const own = c ? tokenFor(c, cx.onMap, cx.fighters) : undefined
    if (own || !who.page) return own
    // a token of the same page that stands for no one else in the fight moves here and stands for this one
    return cx.onMap.find((t) => t.entityId === who.page!.id && !fighterOf(t, cx.fighters))
  }
  return who.page ? cx.onMap.find((t) => t.entityId === who.page!.id) : undefined
}

/** The world's campaigns as they are stored now, for the name players see (see seen). */
const campaignsNow = async (cx: TokenPlace): Promise<TokenPlace> => ({ ...cx, campaigns: await db.campaigns.where({ worldId: cx.map.worldId }).toArray() })

/** Puts a token down at a spot, or moves the one already there for them. Returns how to undo it, and whether one moved. */
export async function placeToken(place: TokenPlace, at: [number, number], who: TokenWho): Promise<{ id: string; moved: boolean; undo: () => Promise<unknown> }> {
  const cx = await campaignsNow(place)
  const had = tokenAlready(cx, who)
  if (had) {
    const was = { position: had.position, token: had.token }
    const token = cleanToken(who.fighter && had.token?.fighter !== who.fighter ? { ...had.token!, fighter: who.fighter } : had.token)
    await db.pins.update(had.id, { position: tokenSpot(cx.map, at, token?.size), token })
    return { id: had.id, moved: true, undo: () => db.pins.update(had.id, was) }
  }
  // (a name typed in again is numbered here, where the GM puts one down: the example worlds keep their own names)
  const made = newToken(cx, at, who)
  const pin = { ...made, label: againNumbered(made.label, who, cx.onMap) }
  await db.pins.add(pin)
  return { id: pin.id, moved: false, undo: () => db.pins.delete(pin.id) }
}

/**
 * The squares (or hexes) round a spot, nearest first: the one it's in, then the eight about it, then the
 * ring after. Spaced for the widest of the tokens going there (`sizes`): a Large one two squares apart,
 * a Gargantuan one four, so no two overlap.
 */
export function spotsAround(cx: Pick<TokenPlace, 'map' | 'onMap'>, at: [number, number], n: number, sizes: unknown[] = []): [number, number][] {
  const g = gridOf(cx.map as WorldMap)
  const hexes = !g ? readHexes(cx.map.hexes) : undefined
  // (on a map with hexes: a hex apart, each spot then put in the middle of its hex)
  const one = g ? g.size : hexes ? Math.sqrt(3) * hexes.size : tokenSize(cx.map)
  const widest = Math.max(1, ...sizes.map((x) => drawnTimes(x, !!g))) * tokenSize(cx.map)
  const step = one * Math.max(1, Math.ceil(widest / one - 1e-9))
  const middle = tokenSpot(cx.map, at)
  const taken = (p: [number, number]) => cx.onMap.some((t) => t.position && Math.abs(t.position[0] - p[0]) < step / 2 && Math.abs(t.position[1] - p[1]) < step / 2)
  const inside = (p: [number, number]) => p[0] >= 0 && p[1] >= 0 && p[0] <= cx.map.height && p[1] <= cx.map.width
  const out: [number, number][] = []
  for (let r = 0; r < 12 && out.length < n; r++) {
    for (let dy = -r; dy <= r && out.length < n; dy++)
      for (let dx = -r; dx <= r && out.length < n; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const p = tokenSpot(cx.map, [middle[0] - dy * step, middle[1] + dx * step])
        if (inside(p) && !taken(p) && !out.some((q) => q[0] === p[0] && q[1] === p[1])) out.push(p)
      }
  }
  return out
}

/** Tokens for every character not on the map yet, on the squares round a spot (shown or hidden as `visibility` says, else as newToken does). */
function partyAround(cx: TokenPlace, at: [number, number], party: Entity[], visibility?: Pin['visibility']): Pin[] {
  const todo = party.filter((pc) => !tokenAlready(cx, { page: pc }))
  const spots = spotsAround(cx, at, todo.length, todo.map((pc) => sizeFromPage(pc)))
  const made: Pin[] = []
  todo.forEach((pc, i) => {
    const spot = spots[i]
    if (spot) made.push({ ...newToken(cx, spot, { side: 'pc', name: pc.name, page: pc }, [...cx.onMap, ...made]), ...(visibility ? { visibility } : {}) })
  })
  return made
}

/** "Put the whole party down": every character not on the map yet, on the squares round a spot. One Undo takes them all off. */
export async function placePartyTokens(place: TokenPlace, at: [number, number], party: Entity[]): Promise<{ count: number; undo: () => Promise<unknown> }> {
  const made = partyAround(await campaignsNow(place), at, party)
  if (made.length) await db.pins.bulkAdd(made)
  return { count: made.length, undo: () => db.pins.bulkDelete(made.map((p) => p.id)) }
}

// ---------- the party: one marker, or everyone on their own token ----------

/** The party's tokens on a map: the player characters' (tokens on the party's side). */
export const partyTokensOf = <P extends Pick<Pin, 'token'>>(tokens: P[]) => tokens.filter((t) => !!t.token && sideOf(t.token.side) === 'pc')

/** Where the party stands, by its tokens: their middle, on the nearest square's (or hex's) middle on a map with them. */
export function partyMiddle(map: TokenMap, tokens: Pick<Pin, 'position'>[]): Point | undefined {
  const at = tokens.flatMap((t) => (t.position ? [t.position] : []))
  if (!at.length) return undefined
  const mid: Point = [at.reduce((n, p) => n + p[0], 0) / at.length, at.reduce((n, p) => n + p[1], 0) / at.length]
  return tokenSpot(map, mid)
}

/**
 * "Their own tokens" (the Tokens panel, under The party): each player character of the campaign not on
 * the map yet gets a token round the party marker's spot, placed as "Put the whole party down" places
 * them and hidden or shown as the marker was, and the marker is taken off the map. One Undo puts
 * everything back. The light the party carries stays with the marker (it isn't carried by tokens).
 */
export async function markerToTokens(place: TokenPlace, marker: Pick<Pin, 'id'>, party: Entity[]): Promise<{ count: number; undo: () => Promise<unknown> } | undefined> {
  const stored = await db.pins.get(marker.id)
  if (!stored?.party || !stored.position) return undefined
  const made = partyAround(await campaignsNow(place), stored.position, party, stored.visibility)
  await db.transaction('rw', db.pins, async () => {
    if (made.length) await db.pins.bulkAdd(made)
    await db.pins.delete(stored.id)
  })
  // (the light the party carried goes with the marker: players' picture is made again without it, and with it on Undo)
  void relight([stored.mapId])
  return {
    count: made.length,
    undo: async () => {
      await db.transaction('rw', db.pins, async () => {
        await db.pins.bulkDelete(made.map((p) => p.id))
        await db.pins.put(stored)
      })
      void relight([stored.mapId])
    },
  }
}

/**
 * "One marker" (the Tokens panel, under The party): the party marker goes where the player characters'
 * tokens stand (their middle, on the nearest square or hex middle: partyMiddle) through putParty, hidden
 * when every one of them was, and those tokens are taken off the map. One Undo puts everything back.
 */
export async function tokensToMarker(map: TokenMap & Pick<WorldMap, 'id' | 'worldId' | 'visibility'>, tokens: Pick<Pin, 'id'>[]): Promise<(() => Promise<unknown>) | undefined> {
  const stored = (await db.pins.bulkGet(tokens.map((t) => t.id))).filter((p): p is Pin => !!p?.token && !!p.position)
  const at = partyMiddle(map, stored)
  if (!at) return undefined
  const back = await putParty(map, at, stored.every((t) => t.visibility === 'gm') ? 'gm' : 'players')
  await db.pins.bulkDelete(stored.map((t) => t.id))
  return async () => {
    await db.pins.bulkPut(stored)
    await back()
  }
}

/**
 * Tokens moved together onto one spot (the hexcrawl's "Move the party here" on a map where the party is
 * on its own tokens): each stands there as its size does (tokenSpot), and those sharing it are fanned
 * out on screen. Returns how to put them all back.
 */
export async function moveTokensTo(map: TokenMap, tokens: Pick<Pin, 'id'>[], at: Point): Promise<() => Promise<unknown>> {
  const stored = (await db.pins.bulkGet(tokens.map((t) => t.id))).filter((p): p is Pin => !!p?.token && !!p.position)
  await db.transaction('rw', db.pins, async () => {
    for (const t of stored) await db.pins.update(t.id, tokenPatch(t, { position: tokenSpot(map, at, t.token?.size) }))
  })
  return () =>
    db.transaction('rw', db.pins, async () => {
      for (const t of stored) await db.pins.update(t.id, { position: t.position })
    })
}

/**
 * Once, when the GM opens a map: a combatant of the session in hand still standing on it the old way
 * (Combatant.spot, before tokens) gets a token there instead, and the old spot is cleared. One a
 * token already stands for just loses the old spot. Returns how many tokens it made.
 *
 * What to make is decided inside the transaction, from the session and the map's tokens as they are
 * stored then, so two tabs or devices opening the map at once never make two tokens for one combatant
 * (the second finds the spots cleared, or the tokens there).
 */
export async function convertSpots(place: TokenPlace, session: Pick<Session, 'id'>): Promise<number> {
  if (!place.fighters.some((c) => c.spot?.mapId === place.map.id && Array.isArray(c.spot.at))) return 0
  return db.transaction('rw', [db.pins, db.sessions, db.entities, db.campaigns], async () => {
    const stored = await db.sessions.get(session.id)
    const fighters = stored?.lectern?.combat?.combatants ?? []
    const old = fighters.filter((c) => c.spot?.mapId === place.map.id && Array.isArray(c.spot.at))
    if (!old.length) return 0
    const onMap = tokensOf(await db.pins.where({ mapId: place.map.id }).toArray())
    const cx: TokenPlace = { ...place, onMap, fighters, campaigns: await db.campaigns.where({ worldId: place.map.worldId }).toArray() }
    // Their pages as they are stored (so a page is never missed because a list on screen hasn't loaded yet).
    const ids = [...new Set(old.flatMap((c) => (c.entityId ? [c.entityId] : [])))]
    const pages = new Map((await db.entities.bulkGet(ids)).flatMap((e) => (e ? [[e.id, e] as const] : [])))
    const made: Pin[] = []
    for (const c of old) {
      const page = c.entityId ? pages.get(c.entityId) : undefined
      if (tokenAlready({ onMap: [...onMap, ...made], fighters }, { fighter: c.id, page })) continue
      made.push(newToken(cx, c.spot!.at, { side: sideOf(c.side), name: c.name, page, entityId: c.entityId, fighter: c.id }, [...onMap, ...made]))
    }
    if (made.length) await db.pins.bulkAdd(made)
    await db.sessions
      .where('id')
      .equals(session.id)
      .modify((s) => {
        for (const c of s.lectern?.combat?.combatants ?? []) if (c.spot?.mapId === place.map.id) delete c.spot
      })
    return made.length
  })
}

// ---------- what players get ----------

/** Whether players get this token as it stands: marked for them, not one player's alone, and not under the fog (src/fogReveal.ts, where the light's sums read it too). */
export { tokenForPlayers }

/**
 * A name as a token's and a combatant's are compared: no capitals, one kind of quote mark, single
 * spaces, punctuation as a space ("Glass-spider" is "glass spider"), no number at the end ("Goblin 2"),
 * no "the" or "a" in front, and no plural "s" ("Goblins").
 */
const plainName = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BC`\u00B4']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/(\p{L})(?=\p{N})|(\p{N})(?=\p{L})/gu, '$1$2 ')
    .trim()
/**
 * One of a kind for many: "wolves" is "wolf", "witches" is "witch", "goblins" is "goblin". Only a key
 * to compare by, the same for both names, so "knife" and "knives" are both "knif", "slave" and
 * "slaves" both "slaf".
 */
const oneOf = (w: string) =>
  w.length > 4 && w.endsWith('ves')
    ? `${w.slice(0, -3)}f`
    : w.length > 3 && (w.endsWith('fe') || w.endsWith('ve'))
      ? `${w.slice(0, -2)}f`
      : w.length > 4 && /(ch|sh|x|ss)es$/.test(w)
        ? w.slice(0, -2)
        : w.length > 3 && w.endsWith('s') && !w.endsWith('ss')
          ? w.slice(0, -1)
          : w
const bareName = (s: string) =>
  plainName(s)
    .replace(/ \d+$/, '')
    .replace(/^(the|an|a) (?=.)/, '')
    .split(' ')
    .map(oneOf)
    .join(' ')

/**
 * Whether a token put down under one name and a combatant typed in under another are the same creature:
 * the same name but for capitals, accents, a plural, a number at the end or "the" in front (bareName),
 * so "Wolf 2" and "Wolves" are "Wolf". A longer name is another creature (the owner's answer to 1.5,
 * December 2026: "Wolf and Dire wolf are close but distinct"), so "Dire wolf" is not "Wolf" and
 * "Glass-spider" is not "Spider". Only fightForPlayers asks, and only about a token players can't see
 * that is tied to nobody.
 */
export function couldBeNamed(a: string, b: string) {
  const x = bareName(a)
  const y = bareName(b)
  // (a name of signs alone, "🕷": only the very same signs)
  if (!x || !y) return !plainName(a) && !plainName(b) && !!a.trim() && a.trim() === b.trim()
  return x === y
}

/** Whether a token goes by the number it was given while players could know no better ("Enemy 1", "Ally 2"), not by a name of its own. */
const justNumbered = (label: string) => /^(Enemy|Ally) \d+$/.test(label.trim())

/**
 * What players read for a token now. One put down while its page was still GM only is called "Enemy 1" on
 * the pin, and goes on being called so there; once that page is revealed to everyone (and the campaign rule
 * holds it back from nobody: see seen), the number gives way to the page's name, or to its combatant's
 * when that is the page's name and a number ("Goblin 2"). The owner's answer to 1.3: a revealed page is no
 * disguise any more. A name the GM typed is always kept, and so is the number while the Lectern hides the
 * names of foes and allies. It is worked out each time and never written on the pin, so hiding the page
 * again (or Undo) takes the name away at once. Used for the turn order (fightForPlayers) and the pins of a
 * live map (pinsForPlayers), so the two tell one story.
 */
export function nameNow(t: Pick<Pin, 'label' | 'token'>, page: Entity | undefined, cx: { hideNames?: boolean; campaigns?: TokenCampaigns; fighters?: Combatant[] }): string {
  const label = t.label.trim()
  if (!justNumbered(label) || !page || !seen(page, cx.campaigns) || (cx.hideNames && sideOf(t.token?.side) !== 'pc')) return label
  const own = t.token?.fighter ? cx.fighters?.find((c) => c.id === t.token!.fighter)?.name.trim() : undefined
  return ((own && namedForPage(own, page.name) ? own : page.name.trim()) || label).slice(0, 80)
}

/**
 * What a session's fight is to players, by its tokens (for the turn order they get, tableStateFor):
 *  - `tokens`: which tokens stand for each combatant, by the GM's ids, and only tokens players get (on
 *    a map they can see, marked for them, outside the fog, a foe in Party's view only while a character
 *    sees it: foeSeenBy), so their screens can ring whoever's turn it is and never learn of a token
 *    they don't have;
 *  - `names`: what players call a combatant that has such a token: the token's own name (its "Players
 *    see" box), never the combatant's, so a disguise on the map is the same disguise in the turn order;
 *  - `unseen`: the foes and allies players have no way of knowing are there, so the turn order leaves
 *    them out. Never a player character (its player is at the table), and never a combatant with no
 *    token anywhere that could be it. Each with where and why, for the GM's own screen (the Lectern
 *    says so in words). Two ways in:
 *      1. it stands on a map as its own token (tied: see below) and has no token players get (ticked
 *         Hidden, under the fog, out of sight, a day that hasn't come, on a map that is GM only);
 *      2. it has no token of its own, and a token players can't get that is tied to nobody could be it
 *         (`loose`): the same page, or the same name (couldBeNamed, against the token's "Players
 *         see" name and its page's name). A token and a combatant made apart are not tied (a name
 *         typed on the map and typed again at the Lectern, a `token.fighter` left from an earlier
 *         fight, two combatants of one page), and "not tied" must never read as "no token". Each
 *         such token players DO get speaks for one combatant it could be (the same name first, then
 *         the others in the fight's order), so two goblins in view and one in hiding leave one of
 *         three out, and a table with nothing hidden leaves nobody out.
 *
 * Tied: by the token's own `token.fighter` (it was put down for this very combatant), or by a page only
 * one combatant has. Every tie, and the loose match, counts on every map, a GM-only one that isn't shown
 * too (the owner's answer to 1.4: the safe side), so showing a map, another map, or taking one down never
 * brings a hidden foe into the order. What that leaves out by mistake (a wolf on tonight's table, and a
 * wolf's token forgotten on a private map) the GM puts back with a tick on its row:
 *
 *  - `anyway`: those that would be in `unseen` but for "Show in players' order anyway" (Combatant.anyway,
 *    in the session, which no player is ever sent; never on a pin). They are in the order like anyone
 *    else, by the name their own token has for players ("Enemy 1" while its page is GM only, its
 *    disguise), else by the Lectern's rule for a foe with no token. No token's id goes with them.
 *
 * `without`: as it would be with those tokens, or that map, gone (wouldBeNamed).
 */
export type UnseenWhy = 'map' | 'hidden' | 'sight' | 'fog' | 'day'
export interface Unseen {
  /** The map the token is on, by its name. */
  map: string
  why: UnseenWhy
  /** Not its own token: one tied to nobody that could be it. */
  loose?: boolean
}
export interface FightSeen {
  tokens: Map<string, string[]>
  names: Map<string, string>
  unseen: Map<string, Unseen>
  anyway: Map<string, Unseen>
}

const WHY_NOT: Record<UnseenWhy, string> = {
  map: 'a map that is GM only',
  hidden: 'ticked Hidden from players',
  sight: 'out of the party’s sight',
  fog: 'under the fog',
  day: 'not there for players today',
}

/** Why a combatant is left out of the players' turn order, for the GM (the Lectern's line): the map by name and the true reason. */
export const unseenWords = (u: Unseen) =>
  u.loose ? `no token of its own, and one on “${u.map}” that could be it is tied to nobody in this fight (${WHY_NOT[u.why]})` : `token on “${u.map}”, ${WHY_NOT[u.why]}`

export async function fightForPlayers(
  session: Pick<Session, 'worldId' | 'lectern'> | undefined | null,
  without: { pins?: ReadonlySet<string>; mapId?: string } = {},
): Promise<FightSeen> {
  const out: FightSeen = { tokens: new Map(), names: new Map(), unseen: new Map(), anyway: new Map() }
  const fighters = session?.lectern?.combat?.combatants ?? []
  if (!session || !fighters.length) return out
  const all = (await db.pins.where({ worldId: session.worldId }).toArray()).filter((p) => !without.pins?.has(p.id) && p.mapId !== without.mapId)
  const tokens = tokensOf(all)
  if (!tokens.length) return out
  const maps = new Map((await db.maps.bulkGet([...new Set(tokens.map((t) => t.mapId))])).flatMap((m) => (m ? [[m.id, m] as const] : [])))
  const world = await db.worlds.get(session.worldId)
  const calendar = world?.calendar
  const now = nowDay(calendar)
  const pages = new Map((await db.entities.bulkGet([...new Set(tokens.flatMap((t) => (t.entityId ? [t.entityId] : [])))])).flatMap((e) => (e ? [[e.id, e] as const] : [])))
  // (what players read for a token now: its "Enemy 1" gives way once its page is revealed, see nameNow)
  const cx = { hideNames: !!session.lectern?.share?.hideNames, campaigns: await db.campaigns.where({ worldId: session.worldId }).toArray(), fighters }
  const called = (t: Pin) => nameNow(t, t.entityId ? pages.get(t.entityId) : undefined, cx).slice(0, 80)
  const tied = <P extends Pin>(c: Combatant, list: P[]) => list.find((t) => t.token?.fighter === c.id) ?? list.find((t) => fighterOf(t, fighters)?.id === c.id)
  // What its own token would be called, for a combatant shown although players can't see that token.
  const calledUnseen = new Map<string, string>()
  // Every combatant that stands on some map as its own token, whoever may see it (where, and why players can't).
  const onAMap = new Map<string, Unseen>()
  // The tokens tied to nobody: each could be a combatant made apart from it.
  const lone: { t: Pin; got: boolean; at: Unseen }[] = []
  for (const [mapId, m] of maps) {
    const there = tokens.filter((t) => t.mapId === mapId)
    // On a Party's view map, as the live pins have them: a shown foe in uncovered map that no character
    // sees isn't one players get (pinsForPlayers in src/cloud/liveMap.ts); if it can't be worked out, no foe.
    const open = m.visibility === 'players'
    const sight = open && partyView(m) ? await sightNow(m, all.filter((p) => p.mapId === mapId)).catch(() => null) : undefined
    const unseen = (t: Pin) => sight !== undefined && isFoe(t) && !(sight && foeSeenBy(sight, m.fog)(t))
    // As players have them today (a token is no different from any pin there).
    const here = !open
      ? []
      : there.flatMap((t) => {
          if (!tokenForPlayers(t, m.fog) || unseen(t)) return []
          const q = playersPin(t, calendar)
          const at = q && pinAt(q, calendar, now)
          return at && tokenForPlayers(at, m.fog) ? [t] : []
        })
    const got = new Set(here.map((t) => t.id))
    // Why players don't get a token, in the order a GM would look for it.
    const why = (t: Pin): UnseenWhy =>
      !open ? 'map' : t.visibility !== 'players' ? (m.fog?.unseen?.includes(t.id) ? 'sight' : 'hidden') : unseen(t) ? 'sight' : !tokenForPlayers(t, m.fog) ? 'fog' : 'day'
    const taken = new Set<string>()
    for (const c of fighters) {
      const any = tied(c, there)
      if (any) {
        taken.add(any.id)
        if (!calledUnseen.has(c.id) && called(any)) calledUnseen.set(c.id, called(any))
      }
      // (a reason on a map players can see comes before "the map is GM only" on another)
      if (any && !got.has(any.id) && (!onAMap.has(c.id) || (onAMap.get(c.id)!.why === 'map' && open))) onAMap.set(c.id, { map: m.name, why: why(any) })
      const t = tied(c, here)
      if (!t) continue
      taken.add(t.id)
      out.tokens.set(c.id, [...(out.tokens.get(c.id) ?? []), t.id])
      const name = called(t)
      if (name && !out.names.has(c.id)) out.names.set(c.id, name)
    }
    // (a second token of a page whose combatant already has one here stands for nobody either)
    const own = (t: Pin) => !!t.token?.fighter && fighters.some((c) => c.id === t.token!.fighter)
    for (const t of there) if (sideOf(t.token?.side) !== 'pc' && !own(t) && !taken.has(t.id)) lone.push({ t, got: got.has(t.id), at: { map: m.name, why: got.has(t.id) ? 'day' : why(t), loose: true } })
  }
  for (const c of fighters) if (c.side !== 'pc' && onAMap.has(c.id) && !out.tokens.has(c.id)) out.unseen.set(c.id, onAMap.get(c.id)!)
  // Last, those the GM ticked "Show in players' order anyway": in the order after all, by the name their own token has for players.
  const letIn = () => {
    for (const c of fighters) {
      const u = c.anyway === true ? out.unseen.get(c.id) : undefined
      if (!u) continue
      out.unseen.delete(c.id)
      out.anyway.set(c.id, u)
      const name = u.loose ? undefined : calledUnseen.get(c.id)
      if (name) out.names.set(c.id, name)
    }
    return out
  }
  // The combatants with no token of their own (a defeated one too: its token may still lie there, and
  // must not speak for another), against the tokens tied to nobody.
  const apart = fighters.filter((c) => c.side !== 'pc' && !out.tokens.has(c.id) && !out.unseen.has(c.id))
  if (!apart.length || !lone.some((l) => !l.got)) return letIn()
  const namesOf = (t: Pin) => [t.label, t.entityId ? pages.get(t.entityId)?.name : undefined].filter((n): n is string => !!n?.trim())
  const same = (c: Combatant, t: Pin) => namesOf(t).some((n) => (plainName(n) ? plainName(n) === plainName(c.name) : n.trim() === c.name.trim()))
  // The same page, or the same name but for a number, "the" or a plural ("Ghost Captain 1" and "Ghost Captain").
  const close = (c: Combatant, t: Pin) => (!!c.entityId && t.entityId === c.entityId) || namesOf(t).some((n) => couldBeNamed(n, c.name))
  const free = new Set(lone.filter((l) => l.got))
  const spoken = new Set<string>()
  const speakFor = (test: (c: Combatant, t: Pin) => boolean) => {
    for (const c of apart) {
      if (spoken.has(c.id) || out.unseen.has(c.id)) continue
      // (a token speaks only for its own side: an ally in view never vouches for a foe)
      const l = [...free].find((x) => sideOf(x.t.token?.side) === c.side && test(c, x.t))
      if (!l) continue
      free.delete(l)
      spoken.add(c.id)
    }
  }
  const leftOut = (test: (c: Combatant, t: Pin) => boolean) => {
    for (const c of apart) {
      if (spoken.has(c.id) || out.unseen.has(c.id)) continue
      const l = lone.find((x) => !x.got && test(c, x.t))
      if (l) out.unseen.set(c.id, l.at)
    }
  }
  // By the very name first (a token players get speaks for its namesake; a namesake of one they don't
  // get is left out, whatever else is in view), then by page or the name but for a number.
  speakFor(same)
  leftOut(same)
  speakFor(close)
  leftOut(close)
  return letIn()
}

/** "Ada", "Ada and Bran", "Ada, Bran and Cole". */
const listed = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/**
 * What to say before something that would name them is done (see wouldBeNamed): what players will then
 * read, and the safe way out. `gone`: a token taken off the map, or a whole map deleted.
 */
export function namedWords(names: string[], gone: 'token' | 'map') {
  const it = names.length === 1 ? 'it' : 'them'
  const read = `players read ${it} in the turn order at once, on their phones and the table screen (by name, or as “Enemy 2” when ${names.length === 1 ? 'its page is' : 'their pages are'} GM only)`
  return gone === 'token'
    ? {
        warn: `Players can’t see this token, and that is all that keeps ${listed(names)} out of the turn order they get. With it off the map, ${read}.`,
        safe: `To keep ${it} secret, leave the token where it is until the fight is over, or mark ${it} defeated at the Lectern first.`,
      }
    : {
        warn: `Tokens on this map that players can’t see are all that keeps ${listed(names)} out of the turn order they get. With the map deleted, ${read}.`,
        safe: `To keep ${it} secret, delete the map after the fight is over, or mark ${it} defeated at the Lectern first.`,
      }
}

/** A fight players are being told of: started, not marked played, someone still standing. */
const fightIsOn = (s: Session) => !s.playedAt && !!s.lectern?.combat?.activeId && !!s.lectern.combat.combatants?.some((c) => !c.defeated)

/**
 * Before a token is taken off a map, or a map deleted: the combatants of a running fight that players
 * aren't told of now (unseen: only that token keeps them out of the turn order) and would be once it
 * is gone, because a combatant with no token is in the order as always. By the names the GM knows
 * them by, for the question asked first (askFirst): nothing is changed here.
 */
export async function wouldBeNamed(worldId: string, without: { pins?: ReadonlySet<string>; mapId?: string }): Promise<string[]> {
  const names: string[] = []
  for (const s of (await db.sessions.where({ worldId }).toArray()).filter(fightIsOn)) {
    const before = (await fightForPlayers(s)).unseen
    if (!before.size) continue
    const after = (await fightForPlayers(s, without)).unseen
    for (const c of s.lectern!.combat.combatants) if (!c.defeated && before.has(c.id) && !after.has(c.id)) names.push(c.name.trim() || 'A combatant')
  }
  return [...new Set(names)]
}

// ---------- how hurt a token is (the live link only) ----------

/** A rough word for how hurt a foe is: all players ever learn of a foe's hit points. */
export type Health = 'unhurt' | 'hurt' | 'bloodied' | 'down'
export const HEALTHS: readonly Health[] = ['unhurt', 'hurt', 'bloodied', 'down']
export const HEALTH_WORDS: Record<Health, string> = { unhurt: 'Unhurt', hurt: 'Hurt', bloodied: 'Bloodied', down: 'Down' }

/** A health word as it may be used: one of the four, anything else (over the wire) none. */
export const healthIn = (x: unknown): Health | undefined => (HEALTHS.includes(x as Health) ? (x as Health) : undefined)

/**
 * How hurt a combatant is, in one rough word: Down when marked defeated or at 0 hit points or less,
 * Bloodied at half its most or less, Hurt below its most, Unhurt at its most or above. No word without
 * both its hit points and its most typed in (unless marked defeated). Temporary hit points don't count.
 */
export function healthOf(c: Pick<Combatant, 'hp' | 'maxHp' | 'defeated'>): Health | undefined {
  if (c.defeated) return 'down'
  const { hp, maxHp: most } = c
  if (typeof hp !== 'number' || !Number.isFinite(hp) || typeof most !== 'number' || !Number.isFinite(most) || most <= 0) return undefined
  if (hp <= 0) return 'down'
  if (hp <= most / 2) return 'bloodied'
  return hp < most ? 'hurt' : 'unhurt'
}

/** A player character's hit points as its players' devices get them on the live link: now, most, and temporary ones. */
export interface TokenHp {
  now: number
  most: number
  temp?: number
}

const BIG_HP = 99_999
const wholeIn = (x: unknown, least: number) => (typeof x === 'number' && Number.isInteger(x) && x >= least && x <= BIG_HP ? x : undefined)

/** Hit points as they may go out or be read: whole numbers (now from -99,999, most from 1, temporary from 1), or none. */
export function hpIn(x: unknown): TokenHp | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined
  const o = x as Record<string, unknown>
  const now = wholeIn(o.now, -BIG_HP)
  const most = wholeIn(o.most, 1)
  if (now === undefined || most === undefined) return undefined
  const temp = wholeIn(o.temp, 1)
  return { now, most, ...(temp !== undefined ? { temp } : {}) }
}

/** A combatant's hit points, rounded to whole numbers: none without both its hit points and its most. */
export function hpOf(c: Pick<Combatant, 'hp' | 'maxHp' | 'tempHp'>): TokenHp | undefined {
  const r = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : undefined)
  return hpIn({ now: r(c.hp), most: r(c.maxHp), temp: r(c.tempHp) })
}

/**
 * What the live link adds to a token about how hurt it is, worked out on the GM's device as it sends
 * (pinsForPlayers), never kept on the pin: only in the fight players are told about (`fighters`: its
 * combatants, from fightPlayersSee) and only for a token that stands for one of them (fighterOf). A
 * foe's token (a foe ring standing for a foe) gets its rough word; a player character's token gets its
 * hit points when the character has players (`played`): sent with the live map to every player's
 * device in the room, and drawn only on the devices of the players who play it. Nothing for
 * an ally, nor for a token lent out that isn't a player character.
 */
export function liveHealth(t: Pick<Pin, 'token' | 'entityId'>, fighters: Combatant[] | undefined, played: boolean): { health?: Health; hp?: TokenHp } {
  const c = t.token && fighters?.length ? fighterOf(t, fighters) : undefined
  if (!c) return {}
  const side = sideOf(t.token!.side)
  if (side === 'foe' && c.side === 'foe') {
    const health = healthOf(c)
    return health ? { health } : {}
  }
  if (side === 'pc' && c.side === 'pc' && played) {
    const hp = hpOf(c)
    return hp ? { hp } : {}
  }
  return {}
}

/** Tokens before everything else (each keeping its order), so a cap on how many pins go out never cuts a token. */
export function tokensFirst<P>(pins: P[], isToken: (p: P) => boolean): P[] {
  return [...pins.filter(isToken), ...pins.filter((p) => !isToken(p))]
}

// ---------- a setting of the device ----------

const START_HIDDEN = 'atlas.tokensStartHidden'

/** "New tokens start hidden" (on unless the GM turned it off on this device): GM only until revealed, as everything else. */
export function tokensStartHidden() {
  try {
    return localStorage.getItem(START_HIDDEN) !== '0'
  } catch {
    return true
  }
}

export function setTokensStartHidden(on: boolean) {
  try {
    if (on) localStorage.removeItem(START_HIDDEN)
    else localStorage.setItem(START_HIDDEN, '0')
  } catch {
    // private window or blocked storage: it just isn't remembered
  }
}
