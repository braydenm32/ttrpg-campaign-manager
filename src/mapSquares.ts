/**
 * A map's squares and how big a token is on it. Kept apart from the Leaflet map files so the TV and
 * first screens can use them without loading the map engine.
 */
import type { MapGrid, WorldMap } from './db'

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

/** How wide a token is, in map pixels: a square on a map with squares, else a small share of the map. */
export function tokenSize(map: Pick<WorldMap, 'width' | 'height' | 'grid' | 'drawing'>) {
  const g = gridOf(map as WorldMap)
  return g ? g.size : Math.max(map.width, map.height) / 40
}
