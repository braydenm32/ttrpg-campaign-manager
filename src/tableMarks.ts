import type { WorldMap } from './db'
import { hexAt, hexDistance, readHexes } from './hexGrid'
import { ringOf, sideOf } from './mapTokens.ts'
import { distanceText, pathPixels, scaleOf, toDistance } from './travel'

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
 * sent: thin) and 20 a ruler, every point a pair of finite numbers kept inside the picture, ids of a
 * sensible length. At most 40 lines of each pen a person on a map (the oldest goes), and so many in
 * all. Realtime can't prove who sent a message, so a player's app could draw or wipe as another
 * player: nothing worse is possible (nothing crashes, nothing grows without end, nothing is drawn
 * off the map), and only the GM's room can wipe everyone's.
 */

export type Point = [number, number]
export type Pen = 'pointer' | 'marker'
export type DrawWay = 'free' | 'line' | 'arrow'
export const PENS: readonly Pen[] = ['pointer', 'marker']
export const DRAW_WAYS: readonly DrawWay[] = ['free', 'line', 'arrow']

/** The most points a line may have (a longer freehand line is thinned evenly before it is sent). */
export const MOST_POINTS = 200
/** The most points a ruler may have. */
export const MOST_RULER_POINTS = 20
/** The most lines of one pen one person may have on a map: past it, the oldest goes. */
export const MOST_LINES_EACH = 40
/** The most lines a device keeps in all, whoever drew them. */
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

/** Who made a mark: the GM (the GM's room), or a player by their user id (the members' room). */
export interface MarkBy {
  gm?: boolean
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

/** One person, whoever they are: the GM, or a player's user id. */
export const personOf = (m: MarkBy) => (m.gm ? 'gm' : `u:${m.uid ?? ''}`)

// ---------- reading what arrives ----------

/** A word of a sensible length: anything else is nothing (never cut short, so two long ids can't become one). */
const word = (x: unknown, max: number) => (typeof x === 'string' && x.length > 0 && x.length <= max ? x : '')
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** A point as it arrived: a pair of finite numbers (not absurd), kept inside the picture when its size ([height, width]) is known. */
export function pointIn(v: unknown, size?: Point): Point | undefined {
  if (!Array.isArray(v) || v.length !== 2) return undefined
  const [y, x] = v as unknown[]
  if (typeof y !== 'number' || typeof x !== 'number' || !Number.isFinite(y) || !Number.isFinite(x) || Math.abs(y) > BIG || Math.abs(x) > BIG) return undefined
  return size ? [clamp(y, 0, size[0]), clamp(x, 0, size[1])] : [y, x]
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

/** A ruler as it arrived: its map and two to twenty points, or "off" (its owner let go or left the tool). */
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

/**
 * A line heard (or drawn here) kept: a newer copy of one already here takes its place (only from the
 * same person: someone else's id is left alone), a finished line never grows again, and each person
 * keeps at most MOST_LINES_EACH of each pen on a map (the oldest goes), MOST_LINES in all.
 */
export function keepStroke(list: readonly Stroke[], s: Stroke, now = Date.now()): Stroke[] {
  const who = personOf(s)
  const had = list.find((x) => x.id === s.id)
  if (had && (personOf(had) !== who || had.mapId !== s.mapId || had.pen !== s.pen)) return list as Stroke[]
  if (had?.done && !s.done) return list as Stroke[]
  const next: Stroke = { ...s, time: now, ...(s.done ? { doneAt: had?.doneAt ?? now } : {}) }
  let out = stillUp(had ? list.map((x) => (x.id === s.id ? next : x)) : [...list, next], now)
  const same = out.filter((x) => x.mapId === s.mapId && x.pen === s.pen && personOf(x) === who)
  if (same.length > MOST_LINES_EACH) {
    const gone = new Set(same.slice(0, same.length - MOST_LINES_EACH).map((x) => x.id))
    out = out.filter((x) => !gone.has(x.id))
  }
  return out.length > MOST_LINES ? out.slice(-MOST_LINES) : out
}

/**
 * Lines taken off. The GM's room: "all" takes everyone's on the map, ids take those lines, "mine" the
 * GM's own. Anyone else: only their own lines (as far as anyone can tell who sent it), by id or all of
 * them; "all" from them counts for nothing.
 */
export function wipe(list: readonly Stroke[], w: Wipe, from: MarkBy): Stroke[] {
  const out = list.filter((x) => {
    if (w.mapId && x.mapId !== w.mapId) return true
    if (from.gm) {
      if (w.all) return false
      if (w.ids) return !w.ids.includes(x.id)
      return !(w.mine && x.gm)
    }
    if (x.gm || !from.uid || x.uid !== from.uid) return true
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
  return [...others, { ...(by.gm ? { gm: true } : { uid: by.uid }), mapId: r.mapId, points: r.points.slice(0, MOST_RULER_POINTS), time: now }]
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
 * none of players' (their marker lines are kept, and come back when it is on again). The GM's own
 * marks are never hidden.
 */
export function marksOn<M extends MarkBy & { mapId: string }>(list: readonly M[], mapId: string | undefined, noDraw: boolean | undefined): M[] {
  return mapId ? list.filter((m) => m.mapId === mapId && (m.gm || !noDraw)) : []
}

// ---------- whose colour, and what a ruler says ----------

/** The GM's marks are gold (as their spell shapes and pings are). */
export const GM_COLOUR = '#d9ad55'
const PLAYER_COLOURS = ['#4fc3f7', '#81c784', '#ba68c8', '#ff8a65', '#f06292', '#4db6ac']

/** A player's own colour where they have no token to take it from: the same one their spell shapes get (from their user id). */
export function memberColour(key: string) {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return PLAYER_COLOURS[Math.abs(h) % PLAYER_COLOURS.length]
}

/** The GM's shapes are gold; each player's have a colour of their own (from who placed them). */
export function shapeColour(s: { gm?: boolean; from?: { uid?: string }; who: string }) {
  return s.gm ? GM_COLOUR : memberColour(s.from?.uid ?? s.who)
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
  /** Who may move it, as the GM's app worked it out (the live pins; on the GM's own screen, the tokens lent out). */
  movers?: readonly string[]
}

/** A page's GM id, from its id on this device (as gmIdOf in src/cloud/table.ts). */
const gmId = (id: string) => id.replace(/@m[0-9a-f]{8}$/, '')
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''

/**
 * A mark's colour and the name by a ruler, worked out by the device that draws it, never taken from the
 * message. The GM's: gold, "GM". A player's: the ring of the player-character token they play on this
 * map (a character of theirs, else one they may move), by that character's first name; with none, the
 * colour their spell shapes get and their name at the table.
 */
export function lookOf(m: MarkBy, tokens: readonly MarkToken[], people?: MarkPeople): { colour: string; name: string } {
  if (m.gm) return { colour: GM_COLOUR, name: 'GM' }
  const uid = m.uid ?? ''
  const pcs = tokens.filter((t) => sideOf(t.side) === 'pc')
  const plays = new Set((people?.plays.get(uid) ?? []).map(gmId))
  const t = uid ? (pcs.find((x) => !!x.entityId && plays.has(gmId(x.entityId))) ?? pcs.find((x) => !!x.movers?.includes(uid))) : undefined
  const name = (t && firstName(t.label)) || people?.names.get(uid) || 'A player'
  return { colour: t ? ringOf('pc', t.color) : memberColour(uid), name: name.slice(0, 40) }
}

type Measured = Pick<WorldMap, 'grid' | 'scale' | 'drawing' | 'hexes' | 'height'>

/**
 * What a ruler says, from its points alone: the same sum as the GM's ruler (src/mapMeasure.tsx), by the
 * map's squares or scale (scaleOf), else by its hexes ("3 hexes · 18 miles"); nothing on a map with
 * none of them (only the line is drawn).
 */
export function rulerWords(map: Measured, points: readonly Point[]): string | undefined {
  if (points.length < 2) return undefined
  const s = scaleOf(map)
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
