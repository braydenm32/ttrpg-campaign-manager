import { db, newId, type Asset, type PictureLayer, type WorldMap } from './db'
import { changeScreen } from './changeScreen'
import { mapPictureIds, renderPlayerFog } from './fog'
import { hasSecrets } from './mapDrawing'
import { classicBlob } from './pictureBlob'
import { cleanPictures, picturesOver, shownPictures, solidOf } from './pictureLayerList'

/**
 * Pictures laid over an uploaded map (a floor above, a roof, the GM's key with the secret doors, snow),
 * each GM only or shown to players, in the GM's own order.
 *
 * The list, with every name, is gmScreen.pictureLayers, and the files are GM only: neither ever leaves the
 * GM's devices for a player's. What players get is ONE picture, painted here from the map's own and the
 * layers shown to them, and kept where a drawn map keeps its copy without the secrets
 * (`WorldMap.playerImageId`). That puts it behind every lock that copy is behind already: the server sends
 * it in place of the map's picture and never sends that one (player_view's "fogged"), the fog and the dark
 * are painted on it (playersImageId in src/fog.ts), and the live map, the table screen, the printed players'
 * copy and the one web page draw it. So a shown layer that covers something (a roof, a players' version)
 * really covers it: what is under it isn't in anything they are sent.
 *
 * Every change that touches what players see repaints that picture in the same write, so the list and the
 * picture never disagree. Where they could (two devices, an older tab), `Asset.paintedFrom` on the
 * picture tells, and `settlePictures` paints it again when the map is opened.
 */

/** Largest side of the picture players get of a map with layers, as for a fogged one (src/fog.ts). */
const PAINTED_MAX = 4096

const stamp = (a: Asset | undefined) => (a ? `${a.id}@${a.updatedAt ?? a.createdAt}:${a.size}` : 'gone')

/** What a players' picture with these layers on it depends on: the map's own picture as it is, and each shown layer's, how solid, in order. */
const keyOf = (own: string, shown: readonly PictureLayer[], files: readonly (Asset | undefined)[]) => [own, ...shown.map((l, i) => `${stamp(files[i])}*${solidOf(l)}`)].join('|')
async function paintKey(map: WorldMap, shown: readonly PictureLayer[]) {
  const [own, ...files] = await db.assets.bulkGet([map.imageId, ...shown.map((l) => l.imageId)])
  return keyOf(stamp(own), shown, files)
}
/** The mark on a painted picture: what it was painted from, and its own size, so one an older version drew over since doesn't pass for it. */
const markOf = (key: string, blob: Blob) => `${blob.size};${key}`

function readPicture(blob: Blob) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      resolve(img)
      // (once it is read whole, it no longer needs its address)
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Couldn’t read a picture on this map. Use a JPEG, PNG or WebP.'))
    }
    img.src = url
  })
}

/** Paints the layers over a canvas that already has the map on it, the last of the list first. Answers the names of the ones whose picture isn't on this device. */
export async function paintOver(canvas: HTMLCanvasElement, layers: readonly PictureLayer[]): Promise<string[]> {
  const ctx = canvas.getContext('2d')!
  const missing: string[] = []
  for (const l of [...layers].reverse()) {
    const file = await db.assets.get(l.imageId)
    if (!file?.blob?.size) {
      missing.push(l.name)
      continue
    }
    const img = await readPicture(file.blob)
    ctx.save()
    ctx.globalAlpha = solidOf(l)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    ctx.restore()
  }
  return missing
}

/** A picture on a canvas of its own shape, made smaller when it is very big. */
async function canvasOf(blob: Blob) {
  const img = await readPicture(blob)
  const [w, h] = [img.naturalWidth || 1, img.naturalHeight || 1]
  const scale = Math.min(1, PAINTED_MAX / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas
}

interface Painted {
  /** The picture made for players. Undefined: they get the map's own. */
  blob?: Blob
  /** What to look over in a review: the picture they get, whichever it is. */
  look: Blob
  key: string
  /** Layers left out because their picture isn't on this device. */
  missing: string[]
}

/** The picture players get of a map with this list of layers. Undefined when the map's own picture isn't here to paint on. */
export async function paintForPlayers(map: WorldMap, list: readonly PictureLayer[]): Promise<Painted | undefined> {
  const own = await db.assets.get(map.imageId)
  if (!own?.blob?.size) return undefined
  const shown = shownPictures(list)
  const key = await paintKey(map, shown)
  const secrets = !!map.drawing && hasSecrets(map.drawing)
  if (!shown.length && !secrets) return { look: own.blob, key, missing: [] }
  // (a map drawn on with secrets: never its own picture, which has them)
  const canvas = secrets ? await (await import('./mapArt/playersArt')).playersArt(map) : await canvasOf(own.blob)
  if (!canvas) return undefined
  const missing = await paintOver(canvas, shown)
  const blob = await classicBlob(canvas)
  canvas.width = canvas.height = 0
  return { blob, look: blob, key, missing }
}

/** The map as the GM has it with these layers on it, for the owner's own copies (print and the one web page). Undefined when there are none. */
export async function paintForGm(map: WorldMap, layers: readonly PictureLayer[]): Promise<Blob | undefined> {
  const own = layers.length ? await db.assets.get(map.imageId) : undefined
  if (!own?.blob?.size) return undefined
  const canvas = await canvasOf(own.blob)
  await paintOver(canvas, layers)
  return classicBlob(canvas)
}

/**
 * Puts the picture players get where players get it from (inside a write that has the maps and the files): a new
 * one, just painted, or none (they get the map's own). `paintedFrom`: the mark of one with layers on it.
 */
export async function keepForPlayers(map: Pick<WorldMap, 'id' | 'worldId' | 'name' | 'playerImageId'>, blob: Blob | undefined, paintedFrom?: string) {
  const had = map.playerImageId ? await db.assets.get(map.playerImageId) : undefined
  if (!blob) {
    if (had) await db.assets.delete(had.id)
    if (map.playerImageId) await db.maps.where('id').equals(map.id).modify((m) => void delete m.playerImageId)
    return
  }
  // Each copy is newer than the last, even on a clock that was put back.
  const now = Math.max(Date.now(), (had?.updatedAt ?? 0) + 1)
  if (had) return void (await db.assets.update(had.id, { blob, size: blob.size, mime: blob.type, updatedAt: now, paintedFrom }))
  const id = newId()
  await db.assets.add({
    id,
    worldId: map.worldId,
    name: `${map.name} (players’ copy).${blob.type === 'image/webp' ? 'webp' : 'jpg'}`,
    mime: blob.type,
    size: blob.size,
    blob,
    tags: ['map', 'drawn', 'players'],
    // Only reaches players through the map; never listed for them on its own.
    visibility: 'gm',
    createdAt: now,
    updatedAt: now,
    ...(paintedFrom ? { paintedFrom } : {}),
  })
  await db.maps.update(map.id, { playerImageId: id })
}

/** Whether going from one list to the other changes the picture players get. */
export const touchesPlayers = (was: readonly PictureLayer[], next: readonly PictureLayer[]) => {
  const text = (l: readonly PictureLayer[]) => JSON.stringify(shownPictures(l).map((x) => [x.imageId, solidOf(x)]))
  return text(was) !== text(next)
}

/** One change at a time per map, so two quick presses never paint over each other. */
const turns = new Map<string, Promise<unknown>>()
function inTurn<T>(mapId: string, fn: () => Promise<T>): Promise<T> {
  const next = (turns.get(mapId) ?? Promise.resolve()).then(fn, fn)
  turns.set(mapId, next.catch(() => undefined))
  return next
}

/**
 * Changes a map's list of layers, starting from what is saved, and in the same write the picture players
 * get when the change touches it (then the fogged one is made again too). The painting is done before the
 * write; if the list or the map's picture changed meanwhile, it is done again from what is there now.
 * `always`: paint even when the change by itself touches nothing (the picture is out of date).
 */
export const changePictures = (mapId: string, change: (list: PictureLayer[]) => PictureLayer[], always = false) =>
  inTurn(mapId, async () => {
    for (let tries = 0; tries < 8; tries++) {
      const map = await db.maps.get(mapId)
      const world = map && (await db.worlds.get(map.worldId))
      if (!map || !world) return
      const was = picturesOver(world, mapId)
      const next = cleanPictures(change(was))
      const touched = always || touchesPlayers(was, next)
      const painted = touched ? await paintForPlayers(map, next) : undefined
      if (touched && !painted) throw new Error('This map’s picture isn’t on this device yet, so what players see can’t be painted. Nothing was changed. Try again once it has arrived.')
      if (always && painted?.missing.length) return
      const done = await db.transaction('rw', db.worlds, db.maps, db.assets, async () => {
        const m = await db.maps.get(mapId)
        const w = await db.worlds.get(map.worldId)
        if (!m || !w) return true
        if (JSON.stringify(picturesOver(w, mapId)) !== JSON.stringify(was)) return false
        if (painted) {
          if ((await paintKey(m, shownPictures(next))) !== painted.key || JSON.stringify(m.drawing) !== JSON.stringify(map.drawing)) return false
          await keepForPlayers(m, painted.blob, painted.blob && shownPictures(next).length ? markOf(painted.key, painted.blob) : undefined)
        }
        if (JSON.stringify(next) !== JSON.stringify(was))
          await changeScreen(w.id, (g) => {
            const all = { ...g.pictureLayers }
            if (next.length) all[mapId] = next
            else delete all[mapId]
            g.pictureLayers = all
          })
        return true
      })
      if (!done) continue
      // Under fog players get the fogged picture, which is painted on this one: made again at once.
      if (painted) await renderPlayerFog(mapId).catch(() => {})
      return
    }
    throw new Error('This map is being changed somewhere else at the same time. Wait a moment, then try again.')
  })

/** The list as it is saved now. */
export async function savedPictures(map: Pick<WorldMap, 'id' | 'worldId'>) {
  return picturesOver(await db.worlds.get(map.worldId), map.id)
}

/**
 * Whether players have this map's picture in front of them, or could: a map they can see, or a GM-only one
 * whose picture is up now or in their handouts.
 */
export async function playersHave(map: WorldMap) {
  if (map.visibility === 'players') return true
  const w = await db.worlds.get(map.worldId)
  const ids = mapPictureIds(map)
  return [w?.showing, w?.showingFor, ...(w?.handouts ?? [])].some((s) => !!s?.assetId && ids.includes(s.assetId))
}

/**
 * Whether the picture players get is not the one these layers make: two devices changed the map at once, an
 * older version of the app drew over it, a backup came in with new ids. Not while a picture is still on its
 * way to this device: until then players keep what they have.
 */
export async function picturesStale(mapId: string) {
  const map = await db.maps.get(mapId)
  const world = map && (await db.worlds.get(map.worldId))
  if (!map || !world || world.shared) return false
  const shown = shownPictures(picturesOver(world, mapId))
  const has = map.playerImageId ? await db.assets.get(map.playerImageId) : undefined
  if (map.playerImageId && !has) return false
  if (shown.length ? !!has && has.paintedFrom === markOf(await paintKey(map, shown), has.blob) : !has?.paintedFrom) return false
  return (await db.assets.bulkGet([map.imageId, ...shown.map((l) => l.imageId)])).every((a) => !!a?.blob?.size)
}

/** Paints the picture players get again where it is out of date: watched while the GM has the map open. */
export async function settlePictures(mapId: string) {
  if (await picturesStale(mapId)) await changePictures(mapId, (l) => l, true)
}

/**
 * For whatever draws a map's own picture again (the map builder, a map pack's new pieces, “Take the drawing
 * off”): the picture players get then, from the one that was just drawn for them.
 */
export interface Over {
  /** The picture to keep for players. Undefined: none is needed (they get the map's own). */
  blob?: Blob
  /** A layer's picture isn't on this device: the copy players have stays as it is, never one with that layer missing. */
  leave: boolean
  /** The mark to keep with it (`Asset.paintedFrom`), given when the map's own picture was saved and its size. */
  mark: (at: number, size: number) => string | undefined
  /** After the write: painted again if the layers were changed while it was being made. */
  after: () => Promise<void>
}
export async function withShownPictures(map: Pick<WorldMap, 'id' | 'worldId' | 'imageId'>, own: Blob, forThem: Blob | undefined): Promise<Over> {
  const list = shownPictures(await savedPictures(map))
  if (!list.length) return { blob: forThem, leave: false, mark: () => undefined, after: () => settlePictures(map.id) }
  const files = await db.assets.bulkGet(list.map((l) => l.imageId))
  const canvas = await canvasOf(forThem ?? own)
  const missing = await paintOver(canvas, list)
  const blob = await classicBlob(canvas)
  return {
    blob,
    leave: missing.length > 0,
    mark: (at, size) => markOf(keyOf(`${map.imageId}@${at}:${size}`, list, files), blob),
    after: () => settlePictures(map.id),
  }
}
