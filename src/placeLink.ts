import type { Entity, WorldMap } from './db'
import { fromAbove } from './mapDrawing'
import { isPlace } from './nesting'

/*
 * "What is here?": the sums behind the box that opens when a pin is put down on a map, a region, road
 * or other line is drawn on it, or a town is placed in the map builder. It finds the place or the map the pin stands for, or says that the
 * name typed is a new one. Nothing here is kept on the pin beyond what a pin already has: the page
 * it links (`entityId`) and the map it opens (`childMapId`).
 */

/** One line of the list: a page, a map, or a place with the map that shows it. */
export interface PlacePick {
  entity?: Entity
  map?: WorldMap
  /** Already on this map as a pin (shown last, and said so). */
  taken: boolean
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

/** How well a name answers what was typed: 0 the same, 1 starts with it, 2 a word starts with it, 3 holds it; undefined if not at all. */
function rank(name: string, typed: string) {
  const n = fold(name)
  if (!typed) return 3
  if (n === typed) return 0
  if (n.startsWith(typed)) return 1
  if (n.split(/[\s\-–,:]+/).some((w) => w.startsWith(typed))) return 2
  return n.includes(typed) ? 3 : undefined
}

/**
 * What to offer for the text typed. With nothing typed: the places, then maps no place has. With a
 * name: every page and map whose name fits, places first, best fit first. A place that has a map
 * of its own comes with it, so the map isn't listed twice. Things already on this map are said to
 * be, and come last until a name is typed.
 */
export function placePicks(
  text: string,
  entities: Entity[],
  maps: WorldMap[],
  /** `first`: pages offered before the places, and with nothing typed too (a realm's factions). */
  here: { mapId: string; taken: Set<string>; takenMaps: Set<string>; first?: (e: Entity) => boolean },
  most = 8,
): PlacePick[] {
  const typed = fold(text)
  const mapOf = new Map<string, WorldMap>()
  for (const m of maps) if (m.id !== here.mapId && m.locationId && !mapOf.has(m.locationId)) mapOf.set(m.locationId, m)
  const shown = new Set(entities.map((e) => e.id))
  const lines: { pick: PlacePick; fit: number; group: number; name: string }[] = []
  for (const e of entities) {
    // with nothing typed only places are offered; other pages are found by name
    const wanted = !!here.first?.(e)
    if (!typed && !isPlace(e) && !wanted) continue
    const fit = rank(e.name, typed)
    if (fit === undefined) continue
    lines.push({ pick: { entity: e, map: mapOf.get(e.id), taken: here.taken.has(e.id) }, fit, group: wanted ? -1 : isPlace(e) ? 0 : 1, name: e.name })
  }
  for (const m of maps) {
    if (m.id === here.mapId) continue
    // a map that shows a place on the list goes with that place
    if (m.locationId && shown.has(m.locationId) && mapOf.get(m.locationId) === m) continue
    const fit = rank(m.name, typed)
    if (fit === undefined) continue
    lines.push({ pick: { map: m, taken: here.takenMaps.has(m.id) }, fit, group: 2, name: m.name })
  }
  // a name typed is answered best fit first; with nothing typed, what isn't on this map yet comes first
  const taken = (l: (typeof lines)[number]) => Number(l.pick.taken)
  lines.sort((a, b) => (typed ? a.fit - b.fit || a.group - b.group || taken(a) - taken(b) : taken(a) - taken(b) || a.group - b.group) || a.name.localeCompare(b.name))
  return lines.slice(0, most).map((l) => l.pick)
}

/** Whether the name typed is one to make: something is typed, and no place (or page of the kind to make) already has exactly that name. */
export const isNewName = (text: string, entities: Entity[], same: (e: Entity) => boolean = isPlace) => {
  const typed = fold(text)
  return !!typed && !entities.some((e) => same(e) && fold(e.name) === typed)
}

/** What a pin takes from a pick: its name, the page it links and the map it opens. */
export function pinLink(pick: { entity?: Entity; map?: WorldMap }, was?: string): { label?: string; entityId?: string; childMapId?: string } {
  // a name the pin was given by hand stays; "New pin" and the like give way to the place's name
  const named = !!was?.trim() && !/^New /.test(was)
  return {
    ...(named ? {} : { label: pick.entity?.name ?? pick.map?.name ?? '' }),
    ...(pick.entity ? { entityId: pick.entity.id } : {}),
    // a map that shows the linked place opens from the pin anyway; one that doesn't has to be named
    ...(pick.map && (!pick.entity || pick.map.locationId !== pick.entity.id) ? { childMapId: pick.map.id } : {}),
  }
}

/** What a map drawn for something on this map starts as: on a town or battle map it's a building to walk through; on anything wider, a town. */
export const mapKindUnder = (map: Pick<WorldMap, 'drawing'>): 'town' | 'battle' => (map.drawing && fromAbove(map.drawing) ? 'battle' : 'town')

const ASK = 'atlas.askOnPlace'
/** Whether "What is here?" opens when a pin is put down (on this device; it does until told not to). */
export function askOnPlace() {
  try {
    return localStorage.getItem(ASK) !== 'off'
  } catch {
    return true
  }
}
export function setAskOnPlace(on: boolean) {
  try {
    if (on) localStorage.removeItem(ASK)
    else localStorage.setItem(ASK, 'off')
  } catch {
    /* private mode: it keeps asking */
  }
}
