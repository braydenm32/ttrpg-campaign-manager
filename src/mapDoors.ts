import type { MapFog, WorldMap } from './db'
import { OPENINGS, TOKENS_PASS } from './mapArt/openings'
import { forPlayers, gmOnly, type Drawing, type Shape } from './mapDrawing'

/**
 * Doors the GM opens and shuts with a click, on the map's own screen (src/mapDoorsLayer.tsx), on any
 * map: a drawn map's door pieces (src/mapArt/openings.ts: the ones light counts as a door, never a gap
 * or bars), secret ones included, and a .dd2vtt map's doors (MapFog.portals). What the GM set is kept
 * in the fog (MapFog.doors), which never reaches players: one entry for each door the GM clicked, by the
 * drawn piece's id or the portal's number. A door with no entry is as its picture shows it (a portal:
 * shut). Light and a player's token go by it alike (src/mapWalls.ts): open, both pass; shut, both stop.
 * Players are sent only badges, for doors the GM clicked whose state differs from their picture, where
 * the map is uncovered (doorsForPlayers in src/cloud/livePins.ts). The sums alone: nothing here writes.
 */

export type DoorState = 'open' | 'shut'
type Point = [number, number]
type Asset = Extract<Shape, { kind: 'asset' }>
type DoorMap = Pick<WorldMap, 'height' | 'drawing' | 'fog'>

/** A door on a map, as the GM's screen draws it. */
export interface MapDoor {
  /** How it is known in MapFog.doors: the drawn piece's id, or a portal's number ("0", "1"…). */
  key: string
  /** Where its badge goes: the middle of the door, a map point [y, x]. */
  at: Point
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

/** Whether a piece of a drawing is a door the GM can open and shut: one light counts as a door (OPENINGS), not a gap nor bars and windows. */
export const isDoorPiece = (s: Shape): s is Asset => s?.kind === 'asset' && OPENINGS[s.asset]?.(variantOf(s)) === 'door'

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

/** A drawing's door pieces (the GM's drawing: secret ones too), none while its pieces are hidden in the map builder. */
function doorPieces(d: Drawing | undefined): Asset[] {
  if (!d || !Array.isArray(d.shapes) || d.hidden?.includes('objects')) return []
  const seen = new Set<string>()
  return d.shapes.filter((s): s is Asset => {
    if (!isDoorPiece(s) || typeof s.id !== 'string' || !s.id || seen.has(s.id) || !point(s.at)) return false
    seen.add(s.id)
    return true
  })
}

/** Every door of a map the GM can open and shut, with how it is drawn and how it is now. */
export function doorsOf(map: DoorMap): MapDoor[] {
  const doors = map.fog?.doors
  const out: MapDoor[] = doorPieces(map.drawing).map((s) => {
    const secret = gmOnly(s)
    const drawnOpen = !secret && !!TOKENS_PASS[s.asset]?.(variantOf(s))
    const e = doorEntry(doors, s.id)
    // (a piece stands at picture pixels, x right and y down; a map point is [y up from the bottom, x])
    return { key: s.id, at: [map.height - s.at[1], s.at[0]] as Point, drawnOpen, open: e ? e === 'open' : drawnOpen, ...(secret ? { secret: true } : {}) }
  })
  for (const { key, ends } of portalsOf(map.fog)) {
    const e = doorEntry(doors, key)
    out.push({ key, at: [(ends[0][0] + ends[1][0]) / 2, (ends[0][1] + ends[1][1]) / 2], drawnOpen: false, open: e === 'open' })
  }
  return out
}

/**
 * The drawing light and tokens are worked out from: as players get it (forPlayers), with the secret
 * doors the GM opened put back in, so their doorway is cut in the wall. With none opened, exactly the
 * players' drawing.
 */
export function wallsDrawing(d: Drawing, doors: unknown): Drawing {
  const theirs = forPlayers(d)
  if (theirs === d || !doors) return theirs
  const opened = doorPieces(d).filter((s) => gmOnly(s) && doorEntry(doors, s.id) === 'open')
  return opened.length ? { ...theirs, shapes: [...theirs.shapes, ...opened] } : theirs
}

/** The secret doors the GM opened, as a short text (what the drawing light and tokens use depends on them). */
export const openedSecrets = (d: Drawing | undefined, doors: unknown) =>
  doorPieces(d)
    .filter((s) => gmOnly(s) && doorEntry(doors, s.id) === 'open')
    .map((s) => s.id)
    .sort()
    .join('|')

/**
 * Whether a door in a drawing's parts is shut, by the GM's entry: open passes light and tokens, shut
 * stops both. Undefined when the GM hasn't set it (or it isn't a door, a window of bars say): as drawn.
 */
export const portalShut = (p: { id?: string; closed: boolean }, doors: unknown): boolean | undefined => {
  const e = p.closed ? doorEntry(doors, p.id) : undefined
  return e === undefined ? undefined : e === 'shut'
}

/**
 * The fog with one door set (or its entry taken away: `state` undefined) and every entry for a door
 * that is gone dropped. A map with no fog gets one, off, as the light does (nothing else about it changes).
 */
export function withDoor(map: DoorMap, key: string, state: DoorState | undefined): MapFog {
  const keys = new Set(doorsOf(map).map((d) => d.key))
  const doors: Record<string, DoorState> = {}
  for (const k of keys) {
    const e = k === key ? state : doorEntry(map.fog?.doors, k)
    if (e) doors[k] = e
  }
  const { doors: _was, ...fog } = map.fog ?? { on: false, shapes: [] }
  return Object.keys(doors).length ? { ...fog, doors } : fog
}

/** A .dd2vtt map's walls and doors together, every door shut, as they were kept before doors could be opened: what the fog's Room tool reads (a room ends at its doors, open or not). */
export const fileWallsOf = (fog: Pick<MapFog, 'walls' | 'portals'> | undefined): [number, number][][] => [...(fog?.walls ?? []), ...(fog?.portals ?? [])]

/** What the players' lit picture depends on of the doors, as text for fogKey (src/fog.ts): nothing at all on a map without them. */
export function doorsText(fog: Pick<MapFog, 'portals' | 'doors'> | undefined) {
  const doors = fog?.doors && typeof fog.doors === 'object' && !Array.isArray(fog.doors) ? Object.entries(fog.doors).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) : []
  if (!fog?.portals?.length && !doors.length) return ''
  return JSON.stringify([fog?.portals ?? [], doors])
}
