/**
 * Reading a Universal VTT file (.dd2vtt from Dungeondraft, .uvtt, .df2vtt) as a new map: its
 * picture, its squares (pixels per square, so the ruler and shapes know 5 ft) and its walls and
 * doors (for the fog's Room tool, light and tokens; the GM can open a door). Lights and the rest are left out. The file is someone else's,
 * so every number is checked and anything odd is skipped rather than trusted.
 */
import type { MapGrid } from '../db'

export interface VttMap {
  picture: Blob
  width: number
  height: number
  grid: MapGrid
  /** In map points [y up from the bottom, x], like fog shapes. */
  walls: [number, number][][]
  /** The file's doors and windows (its portals), apart from the walls: each its two ends, in map points. */
  portals: [number, number][][]
}

/** Whether a file is one of these by its name. */
export const isVttFile = (name: string) => /\.(dd2vtt|uvtt|df2vtt)$/i.test(name)

/** The picture's type, from its first bytes. */
function pictureType(bytes: Uint8Array) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp'
  return undefined
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
const point = (p: unknown) => {
  const o = p as { x?: unknown; y?: unknown } | null
  const x = num(o?.x)
  const y = num(o?.y)
  return x === undefined || y === undefined ? undefined : ([x, y] as [number, number])
}

const wrap = (n: number, size: number) => Math.round((((n % size) + size) % size) * 10) / 10

/** Most walls a map keeps (a huge cave can have tens of thousands of tiny ones). */
const MAX_WALLS = 20000

/**
 * Reads the file. `size` measures the picture (the app's imageSize); it's passed in so this file
 * needs no page to run. Throws with a message for the GM when the file isn't one of these.
 */
export async function readVtt(text: string, size: (b: Blob) => Promise<{ width: number; height: number }>): Promise<VttMap> {
  let file: Record<string, unknown>
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error('That file couldn’t be read as a Dungeondraft (.dd2vtt) map.')
  }
  const res = (file?.resolution ?? {}) as Record<string, unknown>
  const image = typeof file?.image === 'string' ? file.image.replace(/^data:[^,]*,/, '').replace(/\s+/g, '') : ''
  if (!image) throw new Error('That file has no map picture in it.')
  let bytes: Uint8Array
  try {
    const raw = atob(image)
    bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  } catch {
    throw new Error('The map picture in that file couldn’t be read.')
  }
  const type = pictureType(bytes)
  if (!type) throw new Error('The map picture in that file isn’t a PNG, JPEG or WebP.')
  const picture = new Blob([bytes as BlobPart], { type })
  const { width, height } = await size(picture)
  const cols = num(point(res.map_size)?.[0]) ?? 0
  const rows = num(point(res.map_size)?.[1]) ?? 0
  const ppg = num(res.pixels_per_grid) ?? 0
  // The picture's own pixels to a square: from its width and the squares across, else as the file says.
  const sq = cols > 0 ? width / cols : ppg > 0 ? ppg : 70
  const sqY = rows > 0 ? height / rows : sq
  const [ox, oy] = point(res.map_origin) ?? [0, 0]
  const toMap = (p: [number, number]): [number, number] => [height - (p[1] - oy) * sqY, (p[0] - ox) * sq]
  const line = (pts: unknown) =>
    Array.isArray(pts)
      ? pts
          .map(point)
          .filter((p): p is [number, number] => !!p)
          .map(toMap)
      : []
  const walls: [number, number][][] = []
  for (const key of ['line_of_sight', 'objects_line_of_sight'])
    for (const w of Array.isArray(file[key]) ? (file[key] as unknown[]) : []) {
      const pts = line(w)
      if (pts.length > 1) walls.push(pts)
    }
  // Doors and windows fill the gaps left in the walls. They are kept apart from the walls, so the GM can
  // open one (src/mapDoors.ts); shut, as they start, each one closes its doorway for the Room tool, light
  // and tokens, as when they were walls.
  const portals: [number, number][][] = []
  for (const p of Array.isArray(file.portals) ? (file.portals as Record<string, unknown>[]) : []) {
    const ends = line(p?.bounds)
    if (ends.length === 2) portals.push(ends)
  }
  const round = (w: [number, number][]) => w.map(([y, x]) => [Math.round(y * 10) / 10, Math.round(x * 10) / 10] as [number, number])
  // (the walls first, then the doors, and no more of both together than a map keeps)
  const kept = walls.slice(0, MAX_WALLS)
  return {
    picture,
    width,
    height,
    // squares start where the file's origin falls (almost always the picture's corner)
    grid: { size: Math.round(sq * 1000) / 1000, x: wrap(-ox * sq, sq), y: wrap(-oy * sqY, sq), lines: false },
    walls: kept.map(round),
    portals: portals.slice(0, MAX_WALLS - kept.length).map(round),
  }
}
