/** Distances and travel paces, for the map's ruler and trips and the journey (no screens here, so the live table can use it). */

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
