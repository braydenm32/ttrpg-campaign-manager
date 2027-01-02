import type { Pin, PictureLayer, WorldMap } from './db'
import { liftSteps, MOST_LIFTS } from './pictureLayerList'

/**
 * The pictures of a map with its top layers lifted off, as players get them: the sums alone. The painting, and
 * keeping them right on several GM devices, is src/pictureLifts.ts.
 *
 * Players have one picture of a map, every shown layer painted in (src/pictureLayers.ts). Where the GM ticks
 * “Players can lift this” on some of those, players get one more whole picture for each: the map with the top one
 * of them off, with the top two off, and so on. Each travels as an earlier picture of a map does
 * (src/mapPictures.ts): a PIN of the map with no place on it, whose note shows the file. That puts it behind every
 * lock a pin is behind on the server as it is: it goes only with a map players can see, it stops when the pin is GM
 * only, and under fog a pin with no place counts as covered, so nothing is ever lifted there (it would show what
 * the fog hides). `Pin.lift` on it tells it from an earlier picture: how many layers are off, and the name of the
 * last one. Nothing else about the GM's layers is on it, and no other layer's name.
 *
 * Its id and its file's are worked out from the map, so every GM device makes the same ones. The pin is never
 * deleted, only made GM only, for the reason src/mapPictures.ts gives.
 */

const MIX = [0x9e3779b1, 0x85ebca77, 0xc2b2ae3d, 0x27d4eb2f]
/** A text as 32 hex digits, the same on every device. Not for secrets: only to name things, and to tell two texts apart. */
export function digits(text: string): string {
  const h = [0x243f6a88, 0x13198a2e, 0xa4093822, 0x299f31d0]
  for (let i = 0; i < text.length; i++) for (let k = 0; k < 4; k++) h[k] = Math.imul(h[k] ^ (text.charCodeAt(i) + k * 131), MIX[k]) ^ (h[(k + 1) % 4] >>> 15)
  for (let round = 0; round < 3; round++)
    for (let k = 0; k < 4; k++) {
      h[k] = Math.imul(h[k] ^ (h[k] >>> 15) ^ h[(k + 3) % 4], MIX[(k + 1) % 4])
      h[k] ^= h[k] >>> 13
    }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('')
}
const idFrom = (text: string) => digits(text).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')

/** The pin that carries a map's picture with `n` layers lifted, and its file: the same on every device. */
export const liftPinId = (mapId: string, n: number) => idFrom(`lift pin ${n} of ${mapId}`)
export const liftFileId = (mapId: string, n: number) => idFrom(`lift picture ${n} of ${mapId}`)
/** Every number of layers that can be off. */
export const LIFTS = Array.from({ length: MOST_LIFTS }, (_, i) => i + 1)
export const liftFileIds = (mapId: string) => LIFTS.map((n) => liftFileId(mapId, n))

/** Whether a file is one of these pictures, by the tags it is made with. */
export const LIFT_TAGS = ['map', 'drawn', 'players', 'lift']
export const isLiftPicture = (a: { tags?: unknown }) => Array.isArray(a.tags) && LIFT_TAGS.every((t) => (a.tags as unknown[]).includes(t))

/** Whether a pin carries one of these, whatever is on it. */
export const isLiftPin = (p: Pick<Pin, 'picture' | 'lift'>) => !!p.picture && p.lift !== undefined

export const liftPin = (map: Pick<WorldMap, 'id' | 'worldId'>, n: number, name: string, visibility: Pin['visibility'] = 'players'): Pin => ({
  id: liftPinId(map.id, n),
  worldId: map.worldId,
  mapId: map.id,
  label: '',
  kind: 'point',
  color: '#000000',
  visibility,
  note: `![](asset:${liftFileId(map.id, n)})`,
  picture: true,
  lift: { n, name },
})

/** One choice in “Lift a layer”: this layer off, and every one above it that can be. */
export interface Lift {
  n: number
  name: string
  imageId: string
}

const NOTE = /^!\[\]\(asset:([0-9a-fA-F-]{36})\)$/

/**
 * What a player can lift on a map, the top layer first, from its pins as this reader has them. Never on a map
 * with fog: the server holds those pins back (fog_pin_revealed), and the GM's view as a player decides the same.
 */
export function liftsOn(pins: readonly Pin[], map: Pick<WorldMap, 'fog'>): Lift[] {
  if (map.fog?.on) return []
  const out = new Map<number, Lift>()
  for (const p of pins) {
    const { n, name } = isLiftPin(p) && p.lift ? p.lift : { n: 0, name: '' }
    const imageId = NOTE.exec((p.note ?? '').trim())?.[1]
    if (imageId && p.visibility === 'players' && !p.secretForYou && LIFTS.includes(n) && typeof name === 'string' && name.trim()) out.set(n, { n, name: name.trim().slice(0, 60), imageId })
  }
  return [...out.values()].sort((a, b) => a.n - b.n)
}

/** Whether going from one list to the other changes a picture players can have by lifting, or a name they read. */
export const touchesLifts = (was: readonly PictureLayer[], next: readonly PictureLayer[]) => {
  const text = (l: readonly PictureLayer[]) => JSON.stringify(liftSteps(l).map((s) => [s.name, s.on.map((x) => [x.imageId, x.opacity ?? 1])]))
  return text(was) !== text(next)
}
