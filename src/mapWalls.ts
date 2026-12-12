import type { MapFog, WorldMap } from './db'
import type { VttParts } from './mapArt/vtt'
import type { Drawing } from './mapDrawing'
import { doorEntry, openedSecrets, portalShut, portalsOf, wallsDrawing } from './mapDoors'
import { fogWallSegments, segmentsOf, type Segment } from './mapLight'

/**
 * The walls of a map as players get it, in picture pixels (x right, y down), worked out on the GM's
 * device only (phones are never sent them): a .dd2vtt map's walls and doors (kept in the fog), and a drawn map's
 * walls, doors and solid pieces from the drawing as players get it (a GM-only doorway, room or piece
 * mustn't shape the light they see, nor stop their tokens). Two sums from the same parts:
 *  - the light's (wallsOf): walls, solid pieces and every door piece that is a door for light
 *    (OPENINGS in src/mapArt/openings.ts), with the torches and braziers drawn on the map;
 *  - a player's token's (tokenWallsOf, for the referee, src/tokenMoves.ts): the same walls and solid
 *    pieces, but a door or gate drawn open lets a token through and bars stop it (TOKENS_PASS).
 * A door the GM opened or shut with a click (MapFog.doors, src/mapDoors.ts) is the same for both: open,
 * light and tokens pass; shut, both stop. A secret door the GM opened is cut into the players' wall. A
 * .dd2vtt map's doors (MapFog.portals) are shut until opened; one brought in before doors could be opened
 * has them merged into its walls, so they stop a token whatever they show.
 */

type Light = { at: [number, number]; range: number }
type Parts = Pick<VttParts, 'walls' | 'objects' | 'portals' | 'lights'>
type Load = () => Promise<{ vttParts: (d: Drawing, W: number, H: number) => Parts }>

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0)
const across = (p: Parts['portals'][number]): Segment => [p.ends[0][0], p.ends[0][1], p.ends[1][0], p.ends[1][1]]

/** What light stops at, of a drawing's parts: its walls, its solid pieces and every door closed for light (or shut by the GM, `doors`). */
export const lightWalls = (parts: Parts, doors?: MapFog['doors']): Segment[] => [
  ...segmentsOf(parts.walls),
  ...segmentsOf(parts.objects, true),
  ...parts.portals.filter((p) => portalShut(p, doors) ?? p.closed).map(across),
]

/** What stops a player's token, of a drawing's parts: its walls, its solid pieces, doors and gates drawn closed (or shut by the GM, `doors`), and bars. */
export const tokenWalls = (parts: Parts, doors?: MapFog['doors']): Segment[] => [
  ...segmentsOf(parts.walls),
  ...segmentsOf(parts.objects, true),
  ...parts.portals.filter((p) => portalShut(p, doors) ?? p.stops).map(across),
]

/** A .dd2vtt map's doors that are shut (all of them until the GM opens one), as walls in picture pixels. */
export const shutPortals = (map: Pick<WorldMap, 'height' | 'fog'>): Segment[] =>
  portalsOf(map.fog).flatMap(({ key, ends: [a, b] }) => (doorEntry(map.fog?.doors, key) === 'open' ? [] : [[a[1], map.height - a[0], b[1], map.height - b[0]] as Segment]))

interface Found {
  walls: Segment[]
  pieces: Light[]
  tokenWalls: Segment[]
}

/**
 * The last walls worked out (the same map is asked about again and again while players move their
 * tokens). It holds for the same map at the same size with the very same drawing and fog walls, doors
 * and door states (the referee passes the map as the live map screen holds it, the same until it
 * changes), else for ones that read the same as text. The drawing's parts are kept apart, so a door
 * opened or shut is a quick sum (only a secret door opened or shut makes the drawing's parts again). A
 * sum that failed isn't kept.
 */
let memo:
  | {
      id: string
      width: number
      height: number
      drawing: unknown
      walls: unknown
      portals: unknown
      doors: unknown
      drawingText: string
      fogText: string
      secrets: string
      parts?: Parts
      found: Found
    }
  | undefined

const fogTextOf = (map: WorldMap) => JSON.stringify([map.fog?.walls ?? null, map.fog?.portals ?? null, map.fog?.doors ?? null])

async function wallsFor(map: WorldMap, load: Load): Promise<Found> {
  const m = memo && memo.id === map.id && memo.width === map.width && memo.height === map.height ? memo : undefined
  if (m && m.drawing === map.drawing && m.walls === map.fog?.walls && m.portals === map.fog?.portals && m.doors === map.fog?.doors) return m.found
  const drawingText = m && m.drawing === map.drawing ? m.drawingText : JSON.stringify(map.drawing ?? null)
  const fogText = fogTextOf(map)
  if (m && m.drawingText === drawingText && m.fogText === fogText) {
    Object.assign(m, { drawing: map.drawing, walls: map.fog?.walls, portals: map.fog?.portals, doors: map.fog?.doors })
    return m.found
  }
  const doors = map.fog?.doors
  // A .dd2vtt map's walls, then its doors that are shut (the order its walls kept them in before doors could be opened).
  const fogWalls = [...fogWallSegments(map), ...shutPortals(map)]
  const found: Found = { walls: [...fogWalls], pieces: [], tokenWalls: [...fogWalls] }
  const secrets = openedSecrets(map.drawing, doors)
  let parts: Parts | undefined
  let failed = false
  if (map.drawing) {
    try {
      const d = wallsDrawing(map.drawing, doors)
      // the same drawing with the same secret doors opened: its parts as they were
      parts = m?.parts && m.drawingText === drawingText && m.secrets === secrets ? m.parts : (await load()).vttParts(d, map.width, map.height)
      found.walls.push(...lightWalls(parts, doors))
      found.tokenWalls.push(...tokenWalls(parts, doors))
      const g = d.gridSize || 70
      found.pieces = parts.lights.map((l) => ({ at: l.at, range: num(l.range) * g }))
    } catch (err) {
      failed = true
      console.warn('Could not work out the walls of a map', err)
    }
  }
  if (!failed)
    memo = { id: map.id, width: map.width, height: map.height, drawing: map.drawing, walls: map.fog?.walls, portals: map.fog?.portals, doors, drawingText, fogText, secrets, parts, found }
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
