import type { Asset, Pin, PictureLayer, WorldMap } from './db'
import { stamp } from './pictureFit'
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
 * It also says which ordinary picture of the map it was made beside (`of`), and counts for nothing once that is
 * painted again: a GM's other device on a version of the app from before all this makes a layer GM only, paints
 * the ordinary picture again and leaves these as they were. The app refuses such a one here (liftsOn), and the
 * server too once supabase/migrations/20270102100000_lift_guard.sql is live; until then the app doesn't offer
 * “Players can lift this” at all (src/liftsAllowed.ts).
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

/** `of`: the stamp of the picture players get of the map now (`besideOf`), which this one was made beside. */
export const liftPin = (map: Pick<WorldMap, 'id' | 'worldId'>, n: number, name: string, of: string): Pin => ({
  id: liftPinId(map.id, n),
  worldId: map.worldId,
  mapId: map.id,
  label: '',
  kind: 'point',
  color: '#000000',
  visibility: 'players',
  note: `![](asset:${liftFileId(map.id, n)})`,
  picture: true,
  lift: { n, name, of },
})

/** The file players have as a map's picture, fog aside (in a player's own copy the map names it itself). */
export const ordinaryOf = (map: Pick<WorldMap, 'imageId' | 'playerImageId'>) => map.playerImageId || map.imageId
/** An id as the GM's devices have it: a player's copy adds a tail to each (copyTail in src/paths.ts). */
const gmId = (id: string) => id.replace(/@[\w-]+$/, '')
/** What a lifted picture has to be made beside to count: that file as it is. Undefined while it isn't here. */
export const besideOf = (file: Omit<Asset, 'blob'> | undefined) => file && stamp({ ...file, id: gmId(file.id) })

/** Whether a pin that carries one is at the very id it is given for its map. One at any other (an older version of the app gives every pin of a backup a new id) is nobody's to keep right. */
export const isOwnLiftPin = (p: Pick<Pin, 'id' | 'mapId' | 'lift'>) => LIFTS.some((n) => p.lift?.n === n && gmId(p.id) === liftPinId(gmId(p.mapId), n))

/** A player's copy as it arrives: the pins without lifted pictures that no longer go with the map's (the new one may take a while to download, and until then the copy still has the one from before). */
export function withoutOldLifts(pins: Pin[], maps: readonly Pick<WorldMap, 'id' | 'imageId'>[], files: readonly Omit<Asset, 'blob'>[]): Pin[] {
  if (!pins.some(isLiftPin)) return pins
  const imageOf = new Map(maps.map((m) => [m.id, m.imageId]))
  return pins.filter((p) => !isLiftPin(p) || (!!p.lift?.of && p.lift.of === besideOf(files.find((f) => f.id === imageOf.get(p.mapId)))))
}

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
 * `beside`: the picture players have of the map now (`besideOf`): one made beside any other isn't offered.
 */
export function liftsOn(pins: readonly Pin[], map: Pick<WorldMap, 'fog'>, beside: string | undefined): Lift[] {
  if (map.fog?.on || !beside) return []
  const out = new Map<number, Lift>()
  for (const p of pins) {
    const { n, name } = isLiftPin(p) && p.lift ? p.lift : { n: 0, name: '' }
    const imageId = NOTE.exec((p.note ?? '').trim())?.[1]
    if (imageId === liftFileId(gmId(p.mapId), n) && isOwnLiftPin(p) && p.lift?.of === beside && p.visibility === 'players' && !p.secretForYou && typeof name === 'string' && name.trim()) out.set(n, { n, name: name.trim().slice(0, 60), imageId })
  }
  return [...out.values()].sort((a, b) => a.n - b.n)
}

/** Whether going from one list to the other changes a picture players can have by lifting, or a name they read. */
export const touchesLifts = (was: readonly PictureLayer[], next: readonly PictureLayer[]) => {
  const text = (l: readonly PictureLayer[]) => JSON.stringify(liftSteps(l).map((s) => [s.name, s.on.map((x) => [x.imageId, x.opacity ?? 1])]))
  return text(was) !== text(next)
}
