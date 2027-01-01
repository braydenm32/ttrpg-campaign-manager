/**
 * The party's eyes on a map as the GM's device reads them (Party's view, src/partySight.ts): the player
 * characters' tokens, and the tokens the GM lent to a player, that players can see (eyesOf,
 * src/mapSight.ts), each with how far it sees in the dark (the GM's own number in gmScreen.tokenDark, else
 * the first number in its page's Darkvision detail). Apart from src/partySight.ts so the players'
 * picture (src/fog.ts) can read them too. `loans`: the GM's gmScreen.tokenLoans.
 */
import { db, type Entity, type Pin, type TokenLoans, type WorldMap } from './db'
import { pixelsPerFoot } from './mapLight'
import { darkFeetOf, eyeAt, eyesOf, groundOf, seesFar, seesOf, squareFeet, type Eye } from './mapSight'
import { wallsOf } from './mapWalls'

/** The pages of the eyes' tokens on a map (for their Darkvision), by id. */
export async function pagesOf(pins: Pin[], loans?: TokenLoans): Promise<Map<string, Entity>> {
  const ids = [...new Set(eyesOf(pins, loans).flatMap((p) => (p.entityId ? [p.entityId] : [])))]
  const pages = await db.entities.bulkGet(ids)
  return new Map(pages.flatMap((e) => (e ? [[e.id, e] as const] : [])))
}

/** How far each eye sees in the dark, in feet, by pin id. */
export const darkFeet = (pins: Pin[], mine: Record<string, number> | undefined, pages: Map<string, Entity>, loans?: TokenLoans, square?: number) =>
  new Map(eyesOf(pins, loans).map((p) => [p.id, darkFeetOf(mine, p.id, p.entityId ? pages.get(p.entityId) : undefined, square)]))

/**
 * The party's eyes on a map, in picture pixels, with how far each sees in the dark and the ground each
 * stands on (always seen). `far`: "They see" on a map with no walls (seesFar), past which nobody sees,
 * in the dark either.
 */
export function eyesFor(map: WorldMap, pins: Pin[], mine: Record<string, number> | undefined, pages: Map<string, Entity>, loans?: TokenLoans, far?: number): Eye[] {
  const ft = pixelsPerFoot(map)
  const feet = darkFeet(pins, mine, pages, loans, squareFeet(map))
  return eyesOf(pins, loans).map((p) => eyeAt(p, map.height, Math.min((feet.get(p.id) ?? 0) * ft, far ?? Infinity), groundOf(map, p)))
}

/** The party's eyes on a map as stored now. */
export async function eyesNow(map: WorldMap): Promise<Eye[]> {
  const pins = await db.pins.where({ mapId: map.id }).toArray()
  const world = await db.worlds.get(map.worldId)
  const loans = world?.gmScreen?.tokenLoans
  // ("They see" only on a map with no walls: the walls are read only when a number is set)
  const far = seesOf(map.fog) !== undefined ? seesFar(map, (await wallsOf(map)).walls) : undefined
  return eyesFor(map, pins, world?.gmScreen?.tokenDark, await pagesOf(pins, loans), loans, far)
}
