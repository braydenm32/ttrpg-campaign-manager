import { db, newId, type Journey, type Pin, type WorldMap } from './db'

/**
 * "The party is here": a marker the GM puts anywhere on a map and drags as the party goes (the
 * Party tool on the map), one to a map. It is an ordinary point pin with `party: true`, so everything
 * a pin does holds for it: it syncs, players get it when it is marked Players see it (and not under
 * the fog), Show players and the TV draw it, Undo and Recently deleted know it. A trip planned on the
 * map that arrives moves it to where the trip ended.
 */

export const PARTY_LABEL = 'The party'
const PARTY_COLOUR = '#4fc3f7'

/** The party marker on this map, if it has one (the first, should a second ever arrive by sync). */
export const partyPinOf = (pins: Pin[]) => pins.find((p) => p.party && p.position)

/**
 * The party carries a light on these maps: their players' picture (with the dark painted on) is made
 * again where it moved, or without it once the marker is taken off (markerToTokens in src/mapTokens.ts).
 */
export async function relight(mapIds: string[]) {
  const maps = (await db.maps.bulkGet([...new Set(mapIds)])).filter((m) => m?.fog?.on && m.fog.light?.party)
  if (!maps.length) return
  const { renderPlayerFog } = await import('./fog')
  for (const m of maps) void renderPlayerFog(m!.id).catch(() => {})
}
const andRelight = <T>(mapIds: string[], step: Promise<T>) => step.then((r) => (void relight(mapIds), r))

/**
 * Puts the party on the map at a spot: moves its marker there, or puts one down. Returns how to undo it.
 * A new marker is shown to players unless `visibility` says it starts GM only (the party's tokens all
 * hidden, turned into one marker: tokensToMarker in src/mapTokens.ts).
 */
export async function putParty(map: Pick<WorldMap, 'id' | 'worldId' | 'visibility'>, at: [number, number], visibility: Pin['visibility'] = 'players'): Promise<() => Promise<unknown>> {
  const had = partyPinOf(await db.pins.where({ mapId: map.id }).toArray())
  if (had) {
    const was = had.position
    await andRelight([map.id], db.pins.update(had.id, { position: at }))
    return () => andRelight([map.id], db.pins.update(had.id, { position: was }))
  }
  const id = newId()
  // Players know where they are: the marker is theirs to see from the start, on a map they can see.
  await andRelight([map.id], db.pins.add({ id, worldId: map.worldId, mapId: map.id, label: PARTY_LABEL, kind: 'point', position: at, color: PARTY_COLOUR, visibility, note: '', party: true }))
  return () => andRelight([map.id], db.pins.delete(id))
}

/**
 * A journey arrived: the party marker moves to where it ended. A trip planned on a map knows its map
 * and the spot; otherwise every map whose marker can go onto the destination's own pin moves there.
 * Returns how to put the markers back, or nothing when none moved.
 */
export async function moveParty(worldId: string, j: Pick<Journey, 'mapId' | 'toAt' | 'toId'>): Promise<(() => Promise<unknown>) | undefined> {
  const markers = (await db.pins.where({ worldId }).toArray()).filter((p) => p.party && p.position)
  const moves: { id: string; from: [number, number]; to: [number, number] }[] = []
  for (const m of markers) {
    let to: [number, number] | undefined
    if (j.mapId && j.toAt && m.mapId === j.mapId) to = j.toAt
    else if (j.toId) {
      const place = (await db.pins.where({ mapId: m.mapId }).toArray()).find((p) => p.entityId === j.toId && !p.party && !p.token && p.kind !== 'line')
      to = place ? pinSpot(place) : undefined
    }
    if (to && (to[0] !== m.position![0] || to[1] !== m.position![1])) moves.push({ id: m.id, from: m.position!, to })
  }
  if (!moves.length) return undefined
  const moved = markers.filter((m) => moves.some((x) => x.id === m.id)).map((m) => m.mapId)
  await andRelight(
    moved,
    db.transaction('rw', db.pins, async () => {
      for (const x of moves) await db.pins.update(x.id, { position: x.to })
    }),
  )
  return () =>
    andRelight(
      moved,
      db.transaction('rw', db.pins, async () => {
        for (const x of moves) await db.pins.update(x.id, { position: x.from })
      }),
    )
}

/** Where a pin stands: its spot, or a region's middle (as pinSpot in src/mapTrip.tsx). */
function pinSpot(p: Pick<Pin, 'position' | 'points'>): [number, number] | undefined {
  if (p.position) return p.position
  if (!p.points?.length) return undefined
  return [p.points.reduce((n, q) => n + q[0], 0) / p.points.length, p.points.reduce((n, q) => n + q[1], 0) / p.points.length]
}
