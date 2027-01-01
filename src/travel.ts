import type { MapScale, WorldMap } from './db'

/** Distances and travel paces, for the map's ruler and trips and the journey (no screens here, so the live table can use it). */

/** The scale a map uses: its squares (5 ft each unless set), the GM's, or for a battle map drawn here, 5 ft a square. */
export function scaleOf(map: Pick<WorldMap, 'grid' | 'scale' | 'drawing'>): MapScale | undefined {
  if (map.grid && map.grid.size > 0) return { pixels: map.grid.size, distance: map.grid.feet || 5, unit: 'ft' }
  if (map.scale && map.scale.pixels > 0 && map.scale.distance > 0) return map.scale
  const d = map.drawing
  if (d?.scene === 'battle' && d.gridSize > 0) return { pixels: d.gridSize, distance: 5, unit: 'ft' }
  return scaleBarOf(map)
}

/**
 * What the map builder's scale bar says, by its design (the `variant`): its last number and unit.
 * Keep in step with SCALES in src/mapArt/lib/furniture.js. The bar is 0.86 of the piece's size long.
 */
const SCALE_BARS: [number, string][] = [
  [30, 'leagues'], [15, 'miles'], [100, 'leagues'], [60, 'miles'], [30, 'miles'], [150, 'leagues'], [20, 'leagues'], [300, 'miles'],
]

/** A map drawn here with a scale bar on it measures by that bar, so trips work without setting a scale (UX-3). */
function scaleBarOf(map: Pick<WorldMap, 'drawing'>): MapScale | undefined {
  for (const s of map.drawing?.shapes ?? []) {
    if (s.kind !== 'asset' || s.asset !== 'scale-bar' || !(s.size > 0)) continue
    const [distance, unit] = SCALE_BARS[(((s.variant ?? 0) % 8) + 8) % 8]
    return { pixels: s.size * 0.86, distance, unit }
  }
  return undefined
}

/**
 * On a map with squares (its own, or a battle map drawn here, 5 ft a square: as a token's drag goes by
 * them, dragWayOf in src/mapTokens.ts), a ruler counts squares as the drag does (dragWords): every step
 * to a next square counts once, straight or diagonal, from the square each point is in. Undefined on any
 * other map. Points are [y, x], like pins.
 */
export function squaresAlong(map: Pick<WorldMap, 'grid' | 'drawing' | 'height'>, points: readonly [number, number][]): { squares: number; feet: number; straight: number } | undefined {
  const d = map.drawing
  const g = map.grid && map.grid.size > 0 ? map.grid : d?.scene === 'battle' && d.gridSize > 0 ? { size: d.gridSize, x: 0, y: 0, feet: 5 } : undefined
  if (!g) return undefined
  const feet = typeof g.feet === 'number' && g.feet > 0 ? g.feet : 5
  const cell = ([lat, lng]: [number, number]) => [Math.floor((lng - (g.x || 0)) / g.size), Math.floor((map.height - lat - (g.y || 0)) / g.size)]
  let squares = 0
  for (let i = 1; i < points.length; i++) {
    const [a0, a1] = cell(points[i - 1])
    const [b0, b1] = cell(points[i])
    squares += Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1))
  }
  return { squares, feet: Math.round(squares * feet * 100) / 100, straight: points.length ? (pathPixels([points[0], points[points.length - 1]]) / g.size) * feet : 0 }
}

/**
 * What a ruler says on a map with squares: "15 ft · 3 squares", as a token's drag says it, with the
 * straight distance from its first point to its last after it when the way bends and that is shorter
 * ("35 ft · 7 squares · 25 ft straight"). Undefined on a map with no squares.
 */
export function squaresText(map: Pick<WorldMap, 'grid' | 'drawing' | 'height'>, points: readonly [number, number][]): string | undefined {
  const by = squaresAlong(map, points)
  if (!by) return undefined
  const words = `${distanceText(by.feet, 'ft')} · ${by.squares} ${by.squares === 1 ? 'square' : 'squares'}`
  // (squares counted slantwise come out shorter than the line itself: a straight way longer than the way walked reads as a mistake, so it isn't said then, MAPSPLAY-26)
  return by.straight >= by.feet || distanceText(by.straight, 'ft') === distanceText(by.feet, 'ft') ? words : `${words} · ${distanceText(by.straight, 'ft')} straight`
}

/** Length of a path in image pixels. Points are [y, x], like pins. */
export function pathPixels(points: [number, number][]) {
  let total = 0
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  return total
}

export const toDistance = (pixels: number, scale: MapScale) => (pixels / scale.pixels) * scale.distance

export const UNITS = ['miles', 'km', 'leagues', 'ft', 'm'] as const
/** Units for overland travel, where days on the road make sense. */
export const OVERLAND = ['miles', 'km', 'leagues']
/** "42 miles", "1.5 km", "35 ft". */
export function distanceText(d: number, unit: string) {
  const n = d >= 100 ? Math.round(d) : d >= 10 ? Math.round(d * 10) / 10 : Math.round(d * 100) / 100
  return `${n.toLocaleString()} ${unit === 'miles' && n === 1 ? 'mile' : unit === 'leagues' && n === 1 ? 'league' : unit}`
}

/** Miles in one of each unit. */
const IN_MILES: Record<string, number> = { miles: 1, km: 0.621371, leagues: 3, ft: 1 / 5280, m: 0.000621371 }

/** How far a group goes in a day, in miles (about 8 hours on the road; ships sail on through the night). */
export const PACES = [
  { id: 'foot', label: 'On foot', perDay: 24 },
  { id: 'hurry', label: 'Hurrying', perDay: 30 },
  { id: 'horse', label: 'Riding', perDay: 40 },
  { id: 'wagon', label: 'Wagon', perDay: 18 },
  { id: 'ship', label: 'Sailing ship', perDay: 48 },
  { id: 'flying', label: 'Flying mount', perDay: 80 },
] as const
export type PaceId = (typeof PACES)[number]['id']

/** Days for a distance at a pace, when the map's unit is an overland one. */
export function travelDays(d: number, unit: string, pace: PaceId) {
  if (!OVERLAND.includes(unit)) return undefined
  const miles = d * IN_MILES[unit]
  return miles / PACES.find((p) => p.id === pace)!.perDay
}

/** A day's travel at a pace, in a distance unit (miles, km or leagues). */
export function paceIn(pace: string, unit: string) {
  const p = PACES.find((x) => x.id === pace) ?? PACES[0]
  return p.perDay / (IN_MILES[unit] ?? 1)
}
