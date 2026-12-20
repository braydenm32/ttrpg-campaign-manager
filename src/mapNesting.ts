import type { Pin, WorldMap } from './db'

/**
 * Maps inside maps (the owner's 17b): a map is inside the map that has a pin opening it (the pin's
 * “Opens map”, or a pin linked to the place the map shows). Worked out from the pins the reader gets,
 * nothing kept (the reader's own pins: `useMapParents` in src/mapUp.tsx): a player sees a map inside another only through a pin and a map they can both see,
 * so a parent kept from them is never named.
 */

type Readable = Pick<Pin, 'mapId' | 'childMapId' | 'entityId' | 'token' | 'party'>

/** Each map's parent (child id → parent id), from these pins of the reader's: the first by the parent's name, never itself, never round in a circle. */
export function parentsOf(maps: Pick<WorldMap, 'id' | 'name' | 'locationId'>[], pins: Readable[]): Map<string, string> {
  const byId = new Map(maps.map((m) => [m.id, m]))
  const byPlace = new Map<string, string[]>()
  for (const m of maps) if (m.locationId) byPlace.set(m.locationId, [...(byPlace.get(m.locationId) ?? []), m.id])
  const found = new Map<string, string[]>()
  for (const p of pins) {
    if (p.token || p.party || !byId.has(p.mapId)) continue
    const children = p.childMapId ? [p.childMapId] : p.entityId ? (byPlace.get(p.entityId) ?? []) : []
    for (const c of children) if (c !== p.mapId && byId.has(c)) found.set(c, [...(found.get(c) ?? []), p.mapId])
  }
  const parents = new Map<string, string>()
  for (const [c, list] of found) parents.set(c, [...new Set(list)].sort((a, b) => byId.get(a)!.name.localeCompare(byId.get(b)!.name))[0])
  // a circle (A inside B inside A) is cut where it closes, so every map is still listed once
  for (const start of [...parents.keys()].sort()) {
    const seen = new Set([start])
    for (let at = parents.get(start); at; at = parents.get(at)) {
      if (seen.has(at)) {
        parents.delete(start)
        break
      }
      seen.add(at)
    }
  }
  return parents
}

/** The maps in list order: each one followed by the maps inside it (by name), with how deep it sits. */
export function nestedOrder<M extends Pick<WorldMap, 'id' | 'name'>>(maps: M[], parents: Map<string, string>): { map: M; depth: number }[] {
  const kids = new Map<string, M[]>()
  for (const m of maps) {
    const p = parents.get(m.id)
    if (p) kids.set(p, [...(kids.get(p) ?? []), m])
  }
  const out: { map: M; depth: number }[] = []
  const walk = (m: M, depth: number) => {
    out.push({ map: m, depth })
    for (const k of kids.get(m.id) ?? []) walk(k, depth + 1)
  }
  for (const m of maps) if (!parents.has(m.id)) walk(m, 0)
  return out
}
