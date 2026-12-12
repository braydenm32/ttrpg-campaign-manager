/**
 * The party's eyes on a map as the GM's device reads them (Party's view, src/partySight.ts): the player
 * characters' tokens players can see (eyesOf, src/mapSight.ts), each with how far it sees in the dark
 * (the GM's own number in gmScreen.tokenDark, else the first number in its page's Darkvision detail).
 * Apart from src/partySight.ts so the players' picture (src/fog.ts) can read them too.
 */
import { db, type Entity, type Pin, type WorldMap } from './db'
import { pixelsPerFoot } from './mapLight'
import { darkFeetOf, eyeAt, eyesOf, groundOf, type Eye } from './mapSight'

/** The pages of the player characters' tokens on a map (for their Darkvision), by id. */
export async function pagesOf(pins: Pin[]): Promise<Map<string, Entity>> {
  const ids = [...new Set(eyesOf(pins).flatMap((p) => (p.entityId ? [p.entityId] : [])))]
  const pages = await db.entities.bulkGet(ids)
  return new Map(pages.flatMap((e) => (e ? [[e.id, e] as const] : [])))
}

/** How far each eye sees in the dark, in feet, by pin id. */
export const darkFeet = (pins: Pin[], mine: Record<string, number> | undefined, pages: Map<string, Entity>) =>
  new Map(eyesOf(pins).map((p) => [p.id, darkFeetOf(mine, p.id, p.entityId ? pages.get(p.entityId) : undefined)]))

/** The party's eyes on a map, in picture pixels, with how far each sees in the dark and the ground each stands on (always seen). */
export function eyesFor(map: WorldMap, pins: Pin[], mine: Record<string, number> | undefined, pages: Map<string, Entity>): Eye[] {
  const ft = pixelsPerFoot(map)
  const feet = darkFeet(pins, mine, pages)
  return eyesOf(pins).map((p) => eyeAt(p, map.height, (feet.get(p.id) ?? 0) * ft, groundOf(map, p)))
}

/** The party's eyes on a map as stored now. */
export async function eyesNow(map: WorldMap): Promise<Eye[]> {
  const pins = await db.pins.where({ mapId: map.id }).toArray()
  const world = await db.worlds.get(map.worldId)
  return eyesFor(map, pins, world?.gmScreen?.tokenDark, await pagesOf(pins))
}
