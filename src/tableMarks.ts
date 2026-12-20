import type { WorldMap } from './db'
import { hexAt, hexDistance, readHexes } from './hexGrid'
import { ringOf, sideOf } from './mapTokens.ts'
import { distanceText, pathPixels, scaleOf, squaresText, toDistance } from './travel'

/**
 * Drawing on the map being shown, and the ruler everyone sees (round 3 of "shared maps players can
 * move on"): marks at the table, like pings and spell shapes. Nothing here is ever saved: not in the
 * world, not on a map or a pin, not in player_view, the public copy, print or an exported picture.
 * How they travel is in src/cloud/table.ts (players in the members' room with their user id, the GM in
 * the GM's room); drawing them is src/mapDrawings.tsx. These are the sums alone, with nothing that
 * talks to the cloud or draws, so they can be checked on their own.
 *
 * A line has a pen (a pointer, whose line fades about four seconds after it is finished, or a marker,
 * which stays until wiped) and a way (free, a straight line, or an arrow). It travels growing, as the
 * whole line so far under one id, at most eight times a second, and once more when it is finished.
 * Its colour and the name by a ruler are never taken from a message: each device works them out from
 * who sent it (lookOf). A ruler is its points alone: each device works its words out (rulerWords).
 *
 * Every message is read field by field as it arrives (readStroke, readWipe, readRuler): fixed words for
 * the pen and the way, at most 200 points a line (a long freehand line is thinned evenly before it is
 * sent: thin) and 60 a ruler (never thinned: past 60 clicks the first 59 and the last, rulerPoints),
 * every point a pair of finite numbers kept inside the picture and rounded to a tenth (roundPoints,
 * when it is sent and when it is read), ids of a sensible length. At most 40 lines of each pen a
 * person on a map and 80 in all (past either, that person's own oldest goes), and so many on the
 * device in all (past that, a new line is refused: nobody else's ever goes to make room). Realtime
 * can't prove who sent a message, so a player's app could draw or wipe as another player: nothing
 * worse is possible (nothing crashes, nothing grows without end, nothing is drawn off the map), and
 * only the GM's room can wipe everyone's. A GM's marks go by that GM's own user id (only GMs can send
 * in the GM's room), so two GMs drawing together each keep their own lines and ruler; both are drawn
 * in the GM's gold under "GM".
 */

export type Point = [number, number]
export type Pen = 'pointer' | 'marker'
export type DrawWay = 'free' | 'line' | 'arrow'
export const PENS: readonly Pen[] = ['pointer', 'marker']
export const DRAW_WAYS: readonly DrawWay[] = ['free', 'line', 'arrow']

/** The most points a line may have (a longer freehand line is thinned evenly before it is sent). */
export const MOST_POINTS = 200
/** The most points a ruler may have (never thinned: past it, the first 59 and the last go, rulerPoints). */
export const MOST_RULER_POINTS = 60
/** The most lines of one pen one person may have on a map: past it, their oldest goes. */
export const MOST_LINES_EACH = 40
/** The most lines one person may have on this device, every map and pen together: past it, their oldest goes. */
export const MOST_LINES_PERSON = 2 * MOST_LINES_EACH
/** The most lines a device keeps in all, whoever drew them: past it, a new line is refused (nobody else's goes to make room). */
export const MOST_LINES = 1000
/** How long a pointer's line stays once finished, the last second of it fading. */
export const POINTER_FOR = 4000
export const POINTER_FADE = 1000
/** A ruler (or a line still being drawn) not heard of for this long is dropped. */
export const QUIET_FOR = 10_000
/** How often a line being drawn, or a ruler being moved, is sent: about eight times a second. */
export const SEND_EVERY = 125
/** A ruler held still is said again this often, so no device drops it while it is up. */
export const RULER_AGAIN = 3000

const ID_MAX = 64
const MAP_ID_MAX = 80
const BIG = 1e6

/**
 * Who made a mark: a GM (the GM's room, with that GM's own user id when their app says it), the table's
 * master screen (the GM's room too, with that GM's user id: `table`, a person of its own, src/masterScreen.tsx),
 * or a player by their user id (the members' room).
 */
export interface MarkBy {
  gm?: boolean
  /** Made at the master screen in the middle of the table: never a GM's own mark, never a player's. */
  table?: boolean
  uid?: string
}

/** A line drawn on a map, as this device keeps it. */
export interface Stroke extends MarkBy {
  id: string
  /** The GM's map id. */
  mapId: string
  pen: Pen
  way: DrawWay
  /** In map points [y, x]: a free line's points, or a line's or arrow's two ends. */
  points: Point[]
  /** Finished (the last message of a line). */
  done?: boolean
  /** When it was last heard, and when it was finished, on this device's clock. */
  time: number
  doneAt?: number
}

/** Someone's ruler on a map, as this device keeps it: one a person. */
export interface Ruler extends MarkBy {
  mapId: string
  points: Point[]
  time: number
}

/** Who made a mark, just that: the table's master screen (with the GM's user id), a GM (with their user id when known) or a player's user id. */
export const markBy = (m: MarkBy): MarkBy => (m.table ? { table: true, ...(m.uid ? { uid: m.uid } : {}) } : m.gm ? { gm: true, ...(m.uid ? { uid: m.uid } : {}) } : { uid: m.uid })

/** One person, whoever they are: the master screen of a GM's account, a GM by their user id (an app that doesn't say it is one more), or a player by theirs. */
export const personOf = (m: MarkBy) => (m.table ? `table:${m.uid ?? ''}` : m.gm ? `gm:${m.uid ?? ''}` : `u:${m.uid ?? ''}`)

// ---------- reading what arrives ----------

/** A word of a sensible length: anything else is nothing (never cut short, so two long ids can't become one). */
const word = (x: unknown, max: number) => (typeof x === 'string' && x.length > 0 && x.length <= max ? x : '')
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
/** A number rounded to a tenth (a tenth of a map point is far finer than any screen draws). */
const tenth = (n: number) => Math.round(n * 10) / 10 || 0

/** Points rounded to a tenth: how a line or a ruler is sent (and read: pointIn), so a message stays small. */
export const roundPoints = (points: readonly Point[]): Point[] => points.map(([y, x]) => [tenth(y), tenth(x)])

/** A request id as it arrived (a catch-up's "hello" and its answer): a word of 64 at most, else nothing. */
export const reqIn = (x: unknown) => word(x, ID_MAX)

/** A point as it arrived: a pair of finite numbers (not absurd), kept inside the picture when its size ([height, width]) is known, rounded to a tenth. */
export function pointIn(v: unknown, size?: Point): Point | undefined {
  if (!Array.isArray(v) || v.length !== 2) return undefined
  const [y, x] = v as unknown[]
  if (typeof y !== 'number' || typeof x !== 'number' || !Number.isFinite(y) || !Number.isFinite(x) || Math.abs(y) > BIG || Math.abs(x) > BIG) return undefined
  return size ? [tenth(clamp(y, 0, size[0])), tenth(clamp(x, 0, size[1]))] : [tenth(y), tenth(x)]
}

/** Points as they arrived: only the first `most` are read, and only those that are points. */
export function pointsIn(v: unknown, most: number, size?: Point): Point[] {
  if (!Array.isArray(v)) return []
  // (each point wrapped: flatMap would spread a bare pair into two numbers)
  return v.slice(0, most).flatMap((p) => {
    const q = pointIn(p, size)
    return q ? [q] : []
  })
}

/** Points kept inside the picture (how every screen draws a mark). */
export const insidePicture = (points: readonly Point[], [h, w]: Point): Point[] => points.map(([y, x]) => [clamp(y, 0, h), clamp(x, 0, w)])

/**
 * A line as it arrived: its id and map id of a sensible length, a pen and a way from the fixed words,
 * and two points or more (only the first 200 read; a straight line or an arrow keeps its two ends).
 * Who drew it is not read here: it is the room it came from and the user id it says.
 */
export function readStroke(p: unknown, size?: Point): Pick<Stroke, 'id' | 'mapId' | 'pen' | 'way' | 'points' | 'done'> | undefined {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return undefined
  const o = p as Record<string, unknown>
  const id = word(o.id, ID_MAX)
  const mapId = word(o.mapId, MAP_ID_MAX)
  const pen = PENS.includes(o.pen as Pen) ? (o.pen as Pen) : undefined
  const way = DRAW_WAYS.includes(o.way as DrawWay) ? (o.way as DrawWay) : undefined
  if (!id || !mapId || !pen || !way) return undefined
  const all = pointsIn(o.points, MOST_POINTS, size)
  const points = way === 'free' || all.length < 2 ? all : [all[0], all[all.length - 1]]
  if (points.length < 2) return undefined
  return { id, mapId, pen, way, points, ...(o.done === true ? { done: true } : {}) }
}

/** A user id as it arrived (the members' room). */
export const uidIn = (x: unknown) => word(x, 64)

/** A wipe as it arrived: the ids it names (a sensible few), the map, and the GM's "all" or anyone's "mine". */
export interface Wipe {
  ids?: string[]
  mapId?: string
  /** Everyone's lines on the map: only the GM's room may say it. */
  all?: boolean
  /** All of the sender's own lines. */
  mine?: boolean
}

export function readWipe(p: unknown): Wipe | undefined {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return undefined
  const o = p as Record<string, unknown>
  const ids = Array.isArray(o.ids) ? o.ids.slice(0, MOST_LINES_EACH).map((x) => word(x, ID_MAX)).filter(Boolean) : []
  const mapId = word(o.mapId, MAP_ID_MAX)
  const w: Wipe = { ...(ids.length ? { ids } : {}), ...(mapId ? { mapId } : {}), ...(o.all === true ? { all: true } : {}), ...(o.mine === true ? { mine: true } : {}) }
  return w.ids || w.all || w.mine ? w : undefined
}

/** A ruler as it arrived: its map and two to sixty points (only the first 60 read, as rulerPoints sends them), or "off" (its owner let go or left the tool). */
export function readRuler(p: unknown, size?: Point): { mapId: string; points: Point[] } | 'off' | undefined {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return undefined
  const o = p as Record<string, unknown>
  if (o.off === true) return 'off'
  const mapId = word(o.mapId, MAP_ID_MAX)
  const points = pointsIn(o.points, MOST_RULER_POINTS, size)
  return mapId && points.length >= 2 ? { mapId, points } : undefined
}

// ---------- keeping them ----------

/** At most `most` points, picked evenly along the line, its two ends kept (a long freehand line before it is sent). */
export function thin(points: readonly Point[], most = MOST_POINTS): Point[] {
  if (points.length <= most) return [...points]
  return Array.from({ length: most }, (_, i) => points[Math.round((i * (points.length - 1)) / (most - 1))])
}

/** Lines still worth keeping: a pointer's goes once it has faded, and a line still being drawn whose sender went quiet goes too. */
export function stillUp(list: readonly Stroke[], now = Date.now()): Stroke[] {
  const out = list.filter((s) => (s.pen === 'pointer' && s.done ? now - (s.doneAt ?? s.time) < POINTER_FOR : s.done || s.pen === 'marker' || now - s.time < QUIET_FOR))
  return out.length === list.length ? (list as Stroke[]) : out
}

/** A ruler's points as they are sent: all of them up to 60 (never thinned, so every screen says the same distance), past that the first 59 and the last. */
export const rulerPoints = (points: readonly Point[]): Point[] => (points.length <= MOST_RULER_POINTS ? [...points] : [...points.slice(0, MOST_RULER_POINTS - 1), points[points.length - 1]])

/** How many lines may be kept: of one pen a person on a map, a person in all, and in all. */
export interface LineCaps {
  each: number
  person: number
  all: number
}
const CAPS: LineCaps = { each: MOST_LINES_EACH, person: MOST_LINES_PERSON, all: MOST_LINES }

/**
 * A line heard (or drawn here) kept: a newer copy of one already here takes its place (only from the
 * same person: someone else's id is left alone), a finished line never grows again, and each person
 * keeps at most MOST_LINES_EACH of each pen on a map and MOST_LINES_PERSON in all (past either, their
 * own oldest goes). Past MOST_LINES on the device the new line is refused: nobody else's line ever
 * goes to make room for it.
 */
export function keepStroke(list: readonly Stroke[], s: Stroke, now = Date.now(), caps: LineCaps = CAPS): Stroke[] {
  const who = personOf(s)
  const had = list.find((x) => x.id === s.id)
  if (had && (personOf(had) !== who || had.mapId !== s.mapId || had.pen !== s.pen)) return list as Stroke[]
  if (had?.done && !s.done) return list as Stroke[]
  const next: Stroke = { ...s, time: now, ...(s.done ? { doneAt: had?.doneAt ?? now } : {}) }
  let out = stillUp(had ? list.map((x) => (x.id === s.id ? next : x)) : [...list, next], now)
  // (only the sender's own lines are ever let go here, the oldest first)
  const theirs = (keep: (x: Stroke) => boolean, most: number) => {
    const same = out.filter((x) => personOf(x) === who && keep(x))
    if (same.length <= most) return
    const gone = new Set(same.slice(0, same.length - most).map((x) => x.id))
    out = out.filter((x) => !gone.has(x.id))
  }
  theirs((x) => x.mapId === s.mapId && x.pen === s.pen, caps.each)
  theirs(() => true, caps.person)
  return out.length > caps.all && !had ? (list as Stroke[]) : out
}

/**
 * Lines taken off. The GM's room: "all" takes everyone's on the map, ids take those lines, "mine" that
 * GM's own (by their user id: another GM's and the master screen's stay). Anyone else (a player, or the
 * master screen, which is the table's and not the GM's): only their own lines (as far as anyone can tell
 * who sent it), by id or all of them; "all" from them counts for nothing.
 */
export function wipe(list: readonly Stroke[], w: Wipe, from: MarkBy): Stroke[] {
  const who = personOf(from)
  const out = list.filter((x) => {
    if (w.mapId && x.mapId !== w.mapId) return true
    if (from.gm && !from.table) {
      if (w.all) return false
      if (w.ids) return !w.ids.includes(x.id)
      return !(w.mine && personOf(x) === who)
    }
    // (the master screen of a world that isn't synced has no user id: it is still one person, the table)
    if ((!from.uid && !from.table) || personOf(x) !== who) return true
    if (w.ids) return !w.ids.includes(x.id)
    return !w.mine
  })
  return out.length === list.length ? (list as Stroke[]) : out
}

/** A ruler heard (or moved here): one a person, the last word standing; "off" takes it away. Rulers not heard of for ten seconds go. */
export function keepRuler(list: readonly Ruler[], by: MarkBy, r: { mapId: string; points: Point[] } | 'off', now = Date.now()): Ruler[] {
  const who = personOf(by)
  const others = list.filter((x) => personOf(x) !== who && now - x.time < QUIET_FOR)
  if (r === 'off') return others
  return [...others, { ...markBy(by), mapId: r.mapId, points: r.points.slice(0, MOST_RULER_POINTS), time: now }]
}

/** The rulers to draw now: none not heard of for ten seconds. */
export const rulersUp = (list: readonly Ruler[], now = Date.now()) => list.filter((r) => now - r.time < QUIET_FOR)

/** How see-through a line is drawn now: a pointer's fades over its last second, then it is gone (0). */
export function strokeOpacity(s: Pick<Stroke, 'pen' | 'done' | 'doneAt' | 'time'>, now = Date.now()) {
  if (s.pen !== 'pointer' || !s.done) return 1
  const left = POINTER_FOR - (now - (s.doneAt ?? s.time))
  return left <= 0 ? 0 : Math.min(1, left / POINTER_FADE)
}

/**
 * The marks drawn on a map: its own lines and rulers, and while the GM has "Can draw" off (`noDraw`)
 * none of players' or the master screen's (their marker lines are kept, and come back when it is on
 * again). The GM's own marks are never hidden.
 */
export function marksOn<M extends MarkBy & { mapId: string }>(list: readonly M[], mapId: string | undefined, noDraw: boolean | undefined): M[] {
  return mapId ? list.filter((m) => m.mapId === mapId && ((m.gm && !m.table) || !noDraw)) : []
}

// ---------- the catch-up, in parts ----------

/** About the most JSON one part of a catch-up holds (a live message is best kept well under a megabyte). */
export const PART_MOST = 150_000

/**
 * A catch-up's lines in parts of at most about `most` characters of JSON each, in order (one part, maybe
 * empty, at the least: an empty list is news too). A line bigger than a part on its own (it can't be: a
 * line is a few kilobytes) would go alone.
 */
export function inParts<T>(lines: readonly T[], most = PART_MOST): T[][] {
  const parts: T[][] = [[]]
  // (a part's JSON: its two brackets, and each line with the comma after it, one comma fewer)
  let size = 1
  for (const x of lines) {
    const n = JSON.stringify(x).length + 1
    if (size + n > most && parts[parts.length - 1].length) {
      parts.push([])
      size = 1
    }
    parts[parts.length - 1].push(x)
    size += n
  }
  return parts
}

// ---------- whose colour, and what a ruler says ----------

/** The GM's marks are gold (as their spell shapes and pings are). */
export const GM_COLOUR = '#d9ad55'
/** The master screen's marks (the table's, whoever's finger): one fixed stone grey, under "Table". */
export const TABLE_COLOUR = '#d6d1c4'
export const TABLE_NAME = 'Table'
const PLAYER_COLOURS = ['#4fc3f7', '#81c784', '#ba68c8', '#ff8a65', '#f06292', '#4db6ac']

/** A player's own colour where they have no token to take it from: the same one their spell shapes get (from their user id). */
export function memberColour(key: string) {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return PLAYER_COLOURS[Math.abs(h) % PLAYER_COLOURS.length]
}

/** The GM's shapes are gold, the master screen's stone grey; each player's have a colour of their own (from who placed them). */
export function shapeColour(s: { gm?: boolean; table?: boolean; from?: { uid?: string }; who: string }) {
  return s.table ? TABLE_COLOUR : s.gm ? GM_COLOUR : memberColour(s.from?.uid ?? s.who)
}

/** Who's who at the table, as this device knows it: each member's name (by user id) and the characters they play (page ids). */
export interface MarkPeople {
  names: ReadonlyMap<string, string>
  plays: ReadonlyMap<string, readonly string[]>
}

/** A token on the map, as far as a mark's colour and name need it. */
export interface MarkToken {
  side: unknown
  color: string
  label: string
  entityId?: string
}

/** A page's GM id, from its id on this device (as gmIdOf in src/cloud/table.ts). */
const gmId = (id: string) => id.replace(/@m[0-9a-f]{8}$/, '')
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''

/**
 * A mark's colour and the name by a ruler, worked out by the device that draws it, never taken from the
 * message. The master screen's: stone grey, "Table". A GM's: gold, "GM". A player's: the ring of the player-character token on this map of a
 * character they play themselves (the roster's `plays`: never one merely lent to them), by that
 * character's first name; with none, the colour their spell shapes get and their name at the table.
 */
export function lookOf(m: MarkBy, tokens: readonly MarkToken[], people?: MarkPeople): { colour: string; name: string } {
  if (m.table) return { colour: TABLE_COLOUR, name: TABLE_NAME }
  if (m.gm) return { colour: GM_COLOUR, name: 'GM' }
  const uid = m.uid ?? ''
  const pcs = tokens.filter((t) => sideOf(t.side) === 'pc')
  const plays = new Set((people?.plays.get(uid) ?? []).map(gmId))
  const t = uid ? pcs.find((x) => !!x.entityId && plays.has(gmId(x.entityId))) : undefined
  const name = (t && firstName(t.label)) || people?.names.get(uid) || 'A player'
  return { colour: t ? ringOf('pc', t.color) : memberColour(uid), name: name.slice(0, 40) }
}

type Measured = Pick<WorldMap, 'grid' | 'scale' | 'drawing' | 'hexes' | 'height'>

/**
 * What a ruler says, from its points alone: the same sum as the GM's ruler (src/mapMeasure.tsx), by the
 * map's squares counted as a token's drag counts them (squaresText: "15 ft · 3 squares", the straight
 * distance after it when it differs), else its scale (scaleOf), else by its hexes ("3 hexes · 18 miles"); nothing on a map with
 * none of them (only the line is drawn).
 */
export function rulerWords(map: Measured, points: readonly Point[]): string | undefined {
  if (points.length < 2) return undefined
  const s = scaleOf(map)
  // on squares, counted as a token's drag counts them, with the straight distance after it
  const sq = squaresText(map, [...points])
  if (sq) return sq
  if (s) return distanceText(toDistance(pathPixels([...points]), s), s.unit)
  const h = readHexes(map.hexes)
  if (!h) return undefined
  const pic = (p: Point): Point => [p[1], map.height - p[0]]
  let n = 0
  for (let i = 1; i < points.length; i++) n += hexDistance(h, hexAt(h, pic(points[i - 1])), hexAt(h, pic(points[i])))
  return `${n} ${n === 1 ? 'hex' : 'hexes'} · ${distanceText(n * (h.miles ?? 6), 'miles')}`
}

/** The chip by a ruler: "Bram · 30 ft" (none on a map that can't be measured). */
export const rulerChip = (name: string, words: string | undefined) => (words ? `${name} · ${words}` : undefined)

// ---------- the device's own choice ----------

const SHARE_KEY = 'atlas.rulerShared'

/** "Everyone sees it" for this device's ruler (on unless turned off here). */
export function rulerShared() {
  try {
    return localStorage.getItem(SHARE_KEY) !== '0'
  } catch {
    return true
  }
}

export function setRulerShared(on: boolean) {
  try {
    if (on) localStorage.removeItem(SHARE_KEY)
    else localStorage.setItem(SHARE_KEY, '0')
  } catch {
    // Storage blocked: it lasts until the page reloads.
  }
}
