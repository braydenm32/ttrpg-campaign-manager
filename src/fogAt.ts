import { db, newId, type FogShape, type WorldMap } from './db'
import { fogChangedHere } from './fog'
import { fileWallsOf } from './mapDoors'
import { toClassic, underlayOf } from './mapDrawing'

/**
 * The fog's own writes, shared by the GM's Fog tool on the map (src/pages/MapView.tsx) and the master
 * screen's GM corner (src/gmCorner.tsx): shapes added in one go, and the room under a spot as fog
 * shapes. Ordinary fog shapes, so the players' picture, the server, the referee and print need nothing new.
 */

/**
 * Adds fog shapes to a map. Several made in one go (a room, a dragged trail) share an id prefix, so one
 * Undo takes them all back. This device keeps the map live on players' screens from now on (see
 * fogChangedHere). Returns the ids added.
 */
export async function addFogShapes(mapId: string, shapes: FogShape[]) {
  const group = newId()
  const added = shapes.length > 1 ? shapes.map((s, i) => ({ ...s, id: `${group}:${i}` })) : shapes
  fogChangedHere(mapId)
  await db.maps
    .where('id')
    .equals(mapId)
    .modify((m) => {
      m.fog = { on: true, ...m.fog, shapes: [...(m.fog?.shapes ?? []), ...added] }
    })
  return added.map((s) => s.id)
}

/** Takes fog shapes off a map by id (an Undo of addFogShapes): every other shape stays, Party's view's own included. */
export async function takeFogShapes(mapId: string, ids: readonly string[]) {
  if (!ids.length) return
  fogChangedHere(mapId)
  await db.maps
    .where('id')
    .equals(mapId)
    .modify((m) => {
      if (m.fog) m.fog = { ...m.fog, shapes: m.fog.shapes.filter((s) => !ids.includes(s.id)) }
    })
}

/** Whether a map has rooms the Room tool can find: a drawn battle map's rooms, or the walls of a map brought in from a .dd2vtt file. */
export function roomsOf(map: Pick<WorldMap, 'drawing' | 'fog' | 'imageId' | 'playerImageId'>) {
  const drawing = map.drawing ? toClassic(map.drawing) : undefined
  const drawn = !!drawing?.rooms?.length && drawing.scene === 'battle'
  // (the Room tool takes every door as shut: a room ends at its doors)
  const fileWalls = fileWallsOf({ walls: map.fog?.walls, portals: map.fog?.portals })
  return { drawing, drawn, fileWalls, any: drawn || ((!map.drawing || !!underlayOf(map)) && fileWalls.length > 0) }
}

/**
 * The room under a spot as fog shapes (the Room tool): its floor, stopping at walls and doors. 'none':
 * the spot isn't inside a room; 'secret': a secret room players haven't found; 'open': the walls don't
 * close the spot in; 'no-rooms': the map has none to find.
 */
export async function roomShapesAt(map: WorldMap, pos: [number, number], mode: FogShape['mode'], rooms = roomsOf(map)): Promise<FogShape[] | 'none' | 'secret' | 'open' | 'no-rooms'> {
  if (!rooms.drawn && rooms.fileWalls.length) {
    const { wallFogShapes } = await import('./mapArt/roomFog')
    return wallFogShapes(rooms.fileWalls, map.width, map.height, pos, mode, map.grid?.size)
  }
  if (!rooms.drawing) return 'no-rooms'
  const { roomFogShapes } = await import('./mapArt/roomFog')
  return roomFogShapes(rooms.drawing, map.width, map.height, pos, mode)
}
