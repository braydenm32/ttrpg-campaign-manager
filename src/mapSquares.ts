/**
 * A map's squares and how big a token is on it. Kept apart from the Leaflet map files so the TV and
 * first screens can use them without loading the map engine.
 */
import type { MapGrid, WorldMap } from './db'
import { readHexes } from './hexGrid'

/** A map's squares: set on an uploaded map, or a battle map drawn here (whose squares start at its corner). */
export function gridOf(map: WorldMap): MapGrid | undefined {
  if (map.grid && map.grid.size > 0) return map.grid
  const d = map.drawing
  if (d?.scene === 'battle' && d.gridSize > 0) return { size: d.gridSize, x: 0, y: 0, lines: true }
  return undefined
}

/** The square a point is in, as its middle, in map points (Leaflet's [y up from the bottom, x]). */
export function squareMiddle(grid: MapGrid, height: number, [lat, lng]: [number, number]): [number, number] {
  const [x, y] = [lng, height - lat]
  const cx = grid.x + (Math.floor((x - grid.x) / grid.size) + 0.5) * grid.size
  const cy = grid.y + (Math.floor((y - grid.y) / grid.size) + 0.5) * grid.size
  return [height - cy, cx]
}

type Sized = Pick<WorldMap, 'width' | 'height' | 'grid' | 'drawing' | 'hexes'>

/**
 * How wide a token is, in map pixels: a square on a map with squares, about 0.6 of a hex across (corner
 * to corner) on a map with hexes and no squares, else a small share of the map. The one place that says so.
 */
export function tokenSize(map: Sized) {
  const g = gridOf(map as WorldMap)
  if (g) return g.size
  const h = readHexes(map.hexes)
  if (h) return 0.6 * 2 * h.size
  return Math.max(map.width, map.height) / 40
}

/**
 * A token's width as a screen draws it: in map pixels on a map with squares or hexes (it grows and
 * shrinks as the map zooms), else 0, for a fixed size on screen.
 */
export const drawnWidth = (map: Sized) => (gridOf(map as WorldMap) || readHexes(map.hexes) ? tokenSize(map) : 0)
