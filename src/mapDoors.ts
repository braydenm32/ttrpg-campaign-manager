import type { MapFog, WorldMap } from './db'
import { OPENINGS, TOKENS_PASS } from './mapArt/openings'
import { forPlayers, gmOnly, type Drawing, type Shape } from './mapDrawing'

/**
 * Doors the GM opens and shuts with a click, on the map's own screen (src/mapDoorsLayer.tsx), on any
 * map: a drawn map's door pieces (src/mapArt/openings.ts: the ones light counts as a door, never a gap,
 * bars or the curtained archway), secret ones included, and a .dd2vtt map's doors (MapFog.portals). What
 * the GM set is kept in the fog (MapFog.doors), which never reaches players: an entry only for a door
 * the GM set unlike its picture, by its key (doorKey: the drawn piece's id, with ":gm" for a secret
 * piece, or the portal's number). A door with no entry is as its picture shows it (a portal: shut). A
 * door means one thing for light and a player's token alike (src/mapWalls.ts), clicked or not: open,
 * both pass; shut, both stop. Players are sent only badges, for doors the GM set unlike their picture,
 * where the map is uncovered (and lit, on a dark map: doorsForPlayers in src/cloud/livePins.ts). The
 * sums alone: nothing here writes.
 */

export type DoorState = 'open' | 'shut'
type Point = [number, number]
type Asset = Extract<Shape, { kind: 'asset' }>
type DoorMap = Pick<WorldMap, 'height' | 'drawing' | 'fog'>

/** A door on a map, as the GM's screen draws it. */
export interface MapDoor {
  /** How it is known in MapFog.doors (doorKey): the drawn piece's id (with ":gm" for a secret piece), or a portal's number ("0", "1"…). */
  key: string
  /** Where its badge goes: the middle of the door, a map point [y, x]. */
  at: Point
  /** The way through the door, across its wall: a map point's [y, x] of length 1 (either way round). */
  across: Point
  /** Open as the players' picture shows it: a door or gate drawn open (TOKENS_PASS). A secret door and a .dd2vtt door are shut. */
  drawnOpen: boolean
  /** Open now: as the GM set it, else as drawn. */
  open: boolean
  /** On the GM's drawing only (a secret door, or a door piece ticked GM only): plain wall on the players' picture. */
  secret?: boolean
}

// (as src/mapArt/vtt.ts reads it, so a door here is a door there)
const variantOf = (s: Asset) => ((s.variant % 8) + 8) % 8
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const point = (p: unknown): Point | undefined => (Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]) ? [p[0], p[1]] : undefined)

/**
 * Whether a piece of a drawing is a door the GM can open and shut: one light counts as a door (OPENINGS),
 * not a gap nor bars and windows, and not the curtained archway (a token walks through it and light
 * doesn't, as drawn: no badge, nothing to click).
 */
export const isDoorPiece = (s: Shape): s is Asset => s?.kind === 'asset' && s.asset !== 'dg-arch' && OPENINGS[s.asset]?.(variantOf(s)) === 'door'

/**
 * A drawn door's key in MapFog.doors: its id, and for a secret (GM-only) piece its id with ":gm", so an
 * entry made while a door was ordinary counts for nothing once it is made secret, and the other way round.
 */
export const doorKey = (s: Asset) => (gmOnly(s) ? `${s.id}:gm` : s.id)

/** The GM's entry for a door ('open' or 'shut'), or none (the fog can come from another device or a backup). */
export function doorEntry(doors: unknown, key: string | undefined): DoorState | undefined {
  if (!key || !doors || typeof doors !== 'object' || Array.isArray(doors) || !Object.prototype.hasOwnProperty.call(doors, key)) return undefined
  const v = (doors as Record<string, unknown>)[key]
  return v === 'open' || v === 'shut' ? v : undefined
}

/** A .dd2vtt map's doors as kept in the fog, each with its key (its number in the list): only those with two finite ends. */
export function portalsOf(fog: Pick<MapFog, 'portals'> | undefined): { key: string; ends: [Point, Point] }[] {
  const list = Array.isArray(fog?.portals) ? fog.portals : []
  return list.flatMap((p, i) => {
    const a = Array.isArray(p) && p.length === 2 ? point(p[0]) : undefined
    const b = Array.isArray(p) && p.length === 2 ? point(p[1]) : undefined
    return a && b ? [{ key: String(i), ends: [a, b] as [Point, Point] }] : []
  })
}

/**
 * A drawing's door pieces (the GM's drawing: secret ones too), none while its pieces are hidden in the
 * map builder (`evenHidden`: those too, for knowing which doors are truly gone).
 */
function doorPieces(d: Drawing | undefined, evenHidden = false): Asset[] {
  if (!d || !Array.isArray(d.shapes) || (!evenHidden && d.hidden?.includes('objects'))) return []
  const seen = new Set<string>()
  return d.shapes.filter((s): s is Asset => {
    if (!isDoorPiece(s) || typeof s.id !== 'string' || !s.id || seen.has(s.id) || !point(s.at)) return false
    seen.add(s.id)
    return true
  })
}

/** The way across a drawn door, as a map point's [y, x]: the art library turns a piece by `turn` degrees (src/mapArt/vtt.ts). */
function acrossPiece(s: Asset): Point {
  const a = ((finite(s.turn) ? s.turn % 360 : 0) * Math.PI) / 180
  // along the door in picture pixels (cos, sin), so through it (−sin, cos); a map point's y counts up,
  // so that is [−cos, −sin] as a map point's [y, x], or the other way round (+ 0: never −0)
  return [Math.cos(a) + 0, Math.sin(a) + 0]
}

/** The way across a .dd2vtt door, from its two ends (map points). */
function acrossPortal([a, b]: [Point, Point]): Point {
  const dy = b[0] - a[0]
  const dx = b[1] - a[1]
  const len = Math.hypot(dy, dx)
  return len ? [dx / len + 0, -dy / len + 0] : [1, 0]
}

/** Every door of a map the GM can open and shut, with how it is drawn and how it is now. */
export function doorsOf(map: DoorMap, evenHidden = false): MapDoor[] {
  const doors = map.fog?.doors
  const out: MapDoor[] = doorPieces(map.drawing, evenHidden).map((s) => {
    const secret = gmOnly(s)
    const drawnOpen = !secret && !!TOKENS_PASS[s.asset]?.(variantOf(s))
    const key = doorKey(s)
    const e = doorEntry(doors, key)
    // (a piece stands at picture pixels, x right and y down; a map point is [y up from the bottom, x])
    return { key, at: [map.height - s.at[1], s.at[0]] as Point, across: acrossPiece(s), drawnOpen, open: e ? e === 'open' : drawnOpen, ...(secret ? { secret: true } : {}) }
  })
  for (const { key, ends } of portalsOf(map.fog)) {
    const e = doorEntry(doors, key)
    out.push({ key, at: [(ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2], across: acrossPortal(ends), drawnOpen: false, open: e === 'open' })
  }
  return out
}

/**
 * How each drawn door is now, by its piece's id (as src/mapArt/vtt.ts names a door in the drawing's
 * parts): as the GM set it, else as drawn (a door drawn open is open). What light and a player's token
 * go by alike (src/mapWalls.ts); a piece that isn't a door here (bars, a window, the curtain) isn't in
 * it, and stays as drawn for each.
 */
export function doorStates(map: DoorMap): Map<string, DoorState> {
  const doors = map.fog?.doors
  const out = new Map<string, DoorState>()
  for (const s of doorPieces(map.drawing)) {
    const e = doorEntry(doors, doorKey(s))
    out.set(s.id, e ?? (!gmOnly(s) && TOKENS_PASS[s.asset]?.(variantOf(s)) ? 'open' : 'shut'))
  }
  return out
}

/** The secret pieces the GM opened (by their ":gm" key). */
const openedSecretPieces = (d: Drawing | undefined, doors: unknown) => doorPieces(d).filter((s) => gmOnly(s) && doorEntry(doors, doorKey(s)) === 'open')

/**
 * The drawing light and tokens are worked out from: as players get it (forPlayers), with the secret
 * doors the GM opened put back in, so their doorway is cut in the wall. With none opened, exactly the
 * players' drawing.
 */
export function wallsDrawing(d: Drawing, doors: unknown): Drawing {
  const theirs = forPlayers(d)
  if (theirs === d || !doors) return theirs
  const opened = openedSecretPieces(d, doors)
  return opened.length ? { ...theirs, shapes: [...theirs.shapes, ...opened] } : theirs
}

/** The secret doors the GM opened, as a short text (what the drawing light and tokens use depends on them). */
export const openedSecrets = (d: Drawing | undefined, doors: unknown) =>
  openedSecretPieces(d, doors)
    .map((s) => s.id)
    .sort()
    .join('|')

/**
 * Whether a door in a drawing's parts is shut, by how it is now (doorStates): open passes light and
 * tokens, shut stops both. Undefined for anything that isn't a door here (a window of bars, the curtain,
 * a doorway in tiled walls): as drawn.
 */
export const portalShut = (p: { id?: string; closed: boolean }, states: Map<string, DoorState> | undefined): boolean | undefined => {
  const e = p.closed && p.id ? states?.get(p.id) : undefined
  return e === undefined ? undefined : e === 'shut'
}

/**
 * The fog with one door set (or its entry taken away: `state` undefined). An entry is kept only for a
 * door set unlike its picture (so putting it back as drawn leaves none), and every entry for a door that
 * is truly gone is dropped: a door piece hidden in the map builder for now (Objects hidden) isn't gone.
 * A map with no fog gets one, off, as the light does (nothing else about it changes).
 */
export function withDoor(map: DoorMap, key: string, state: DoorState | undefined): MapFog {
  const doors: Record<string, DoorState> = {}
  for (const d of doorsOf(map, true)) {
    const e = d.key === key ? state : doorEntry(map.fog?.doors, d.key)
    if (e && e !== (d.drawnOpen ? 'open' : 'shut')) doors[d.key] = e
  }
  const { doors: _was, ...fog } = map.fog ?? { on: false, shapes: [] }
  return Object.keys(doors).length ? { ...fog, doors } : fog
}

/** A .dd2vtt map's walls and doors together, every door shut, as they were kept before doors could be opened: what the fog's Room tool reads (a room ends at its doors, open or not). */
export const fileWallsOf = (fog: Pick<MapFog, 'walls' | 'portals'> | undefined): [number, number][][] => [...(fog?.walls ?? []), ...(fog?.portals ?? [])]

/**
 * What the players' lit picture depends on of the doors, as text for fogKey (src/fog.ts): nothing at all
 * on a map without them. A map with doors drawn open holds them too (light goes through them now, as a
 * token does: such a map's lit picture is made again once).
 */
export function doorsText(fog: Pick<MapFog, 'portals' | 'doors'> | undefined, drawing?: Drawing) {
  const doors = fog?.doors && typeof fog.doors === 'object' && !Array.isArray(fog.doors) ? Object.entries(fog.doors).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) : []
  const drawnOpen = doorPieces(drawing)
    .filter((s) => !gmOnly(s) && TOKENS_PASS[s.asset]?.(variantOf(s)))
    .map((s) => s.id)
    .sort()
  if (!fog?.portals?.length && !doors.length && !drawnOpen.length) return ''
  return JSON.stringify(drawnOpen.length ? [fog?.portals ?? [], doors, drawnOpen] : [fog?.portals ?? [], doors])
}
