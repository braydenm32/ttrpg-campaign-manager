import type { WorldMap } from './db'
import type { VttParts } from './mapArt/vtt'
import { forPlayers, type Drawing } from './mapDrawing'
import { fogWallSegments, segmentsOf, type Segment } from './mapLight'

/**
 * The walls of a map as players get it, in picture pixels (x right, y down), worked out on the GM's
 * device only (phones are never sent them): a .dd2vtt map's walls (kept in the fog), and a drawn map's
 * walls, doors and solid pieces from the drawing as players get it (a GM-only doorway, room or piece
 * mustn't shape the light they see, nor stop their tokens). Two sums from the same parts:
 *  - the light's (wallsOf): walls, solid pieces and every door piece that is a door for light
 *    (OPENINGS in src/mapArt/openings.ts), with the torches and braziers drawn on the map;
 *  - a player's token's (tokenWallsOf, for the referee, src/tokenMoves.ts): the same walls and solid
 *    pieces, but a door or gate drawn open lets a token through and bars stop it (TOKENS_PASS).
 * A .dd2vtt map's doors came in merged into its walls, so they stop a token whatever they show.
 */

type Light = { at: [number, number]; range: number }
type Parts = Pick<VttParts, 'walls' | 'objects' | 'portals' | 'lights'>
type Load = () => Promise<{ vttParts: (d: Drawing, W: number, H: number) => Parts }>

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0)
const across = (p: Parts['portals'][number]): Segment => [p.ends[0][0], p.ends[0][1], p.ends[1][0], p.ends[1][1]]

/** What light stops at, of a drawing's parts: its walls, its solid pieces and every door closed for light. */
export const lightWalls = (parts: Parts): Segment[] => [...segmentsOf(parts.walls), ...segmentsOf(parts.objects, true), ...parts.portals.filter((p) => p.closed).map(across)]

/** What stops a player's token, of a drawing's parts: its walls, its solid pieces, doors and gates drawn closed, and bars. */
export const tokenWalls = (parts: Parts): Segment[] => [...segmentsOf(parts.walls), ...segmentsOf(parts.objects, true), ...parts.portals.filter((p) => p.stops).map(across)]

interface Found {
  walls: Segment[]
  pieces: Light[]
  tokenWalls: Segment[]
}

/**
 * The last walls worked out (the same map is asked about again and again while players move their
 * tokens). It holds for the same map at the same size with the very same drawing and fog walls (the
 * referee passes the map as the live map screen holds it, the same until it changes), else for a
 * drawing and fog walls that read the same as text. A sum that failed isn't kept.
 */
let memo: { id: string; width: number; height: number; drawing: unknown; fogWalls: unknown; text: string; found: Found } | undefined

const textOf = (map: WorldMap) => JSON.stringify([map.drawing ?? null, map.fog?.walls ?? null])

async function wallsFor(map: WorldMap, load: Load): Promise<Found> {
  const m = memo
  if (m && m.id === map.id && m.width === map.width && m.height === map.height) {
    if (m.drawing === map.drawing && m.fogWalls === map.fog?.walls) return m.found
    if (m.text === textOf(map)) {
      m.drawing = map.drawing
      m.fogWalls = map.fog?.walls
      return m.found
    }
  }
  const fogWalls = fogWallSegments(map)
  const found: Found = { walls: [...fogWalls], pieces: [], tokenWalls: [...fogWalls] }
  let failed = false
  if (map.drawing) {
    try {
      const { vttParts } = await load()
      const d = forPlayers(map.drawing)
      const parts = vttParts(d, map.width, map.height)
      found.walls.push(...lightWalls(parts))
      found.tokenWalls.push(...tokenWalls(parts))
      const g = d.gridSize || 70
      found.pieces = parts.lights.map((l) => ({ at: l.at, range: num(l.range) * g }))
    } catch (err) {
      failed = true
      console.warn('Could not work out the walls of a map', err)
    }
  }
  if (!failed) memo = { id: map.id, width: map.width, height: map.height, drawing: map.drawing, fogWalls: map.fog?.walls, text: textOf(map), found }
  return found
}

const loadVtt: Load = () => import('./mapArt/vtt')

/**
 * The light's walls of a map, and the torches and braziers drawn on it that give light (not GM-only
 * ones). Light stops at these (lightOn in src/fog.ts). Never change what it returns: a token's walls are tokenWallsOf.
 */
export async function wallsOf(map: WorldMap, load: Load = loadVtt): Promise<{ walls: Segment[]; pieces: Light[] }> {
  const { walls, pieces } = await wallsFor(map, load)
  return { walls, pieces }
}

/** What stops a player's token on a map (the referee, src/liveMap.tsx): see above. */
export async function tokenWallsOf(map: WorldMap, load: Load = loadVtt): Promise<Segment[]> {
  return (await wallsFor(map, load)).tokenWalls
}
