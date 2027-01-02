import { db, newId, type Asset, type PictureLayer, type WorldMap } from './db'
import { changeScreen } from './changeScreen'
import { mapPictureIds, renderPlayerFog } from './fog'
import { hasSecrets } from './mapDrawing'
import { classicBlob } from './pictureBlob'
import { settleMap } from './pictureSettle'
import { keepLifts, planHolds, planLifts } from './pictureLifts'
import { FOG_COLOR, playersImageId } from './fog'
import { COVER } from './pictureFit'
import { cleanPictures, picturesOver, shownPictures, solidOf, turnsAfter } from './pictureLayerList'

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
 * picture tells, and src/pictureSettle.ts paints it again, whatever screen is open and before it is sent.
 *
 * Where it can't be painted (a shown layer's file isn't on this device) players never get a picture without
 * that layer, which would show what it covers, nor one that still has something GM only on it: they get a
 * plain dark one, the colour of the fog (`coverFor`), until it can.
 */

/** Largest side of the picture players get of a map with layers, as for a fogged one (src/fog.ts). */
const PAINTED_MAX = 4096

export const stamp = (a: Asset | undefined) => (a ? `${a.id}@${a.updatedAt ?? a.createdAt}:${a.size}` : 'gone')

/** What a players' picture with these layers on it depends on: the map's own picture as it is, and each shown layer's, how solid, in order. */
export const keyOf = (own: string, shown: readonly PictureLayer[], files: readonly (Asset | undefined)[]) => [own, ...shown.map((l, i) => `${stamp(files[i])}*${solidOf(l)}`)].join('|')
async function paintKey(map: WorldMap, shown: readonly PictureLayer[]) {
  const [own, ...files] = await db.assets.bulkGet([map.imageId, ...shown.map((l) => l.imageId)])
  return keyOf(stamp(own), shown, files)
}
/** The mark on a painted picture: what it was painted from, and its own size, so one an older version drew over since doesn't pass for it (read by fitOf, src/pictureFit.ts). */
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
    // (the map drawer leaves its own scale on the canvas: a layer lies over the whole of it whatever the size asked for)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = solidOf(l)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    ctx.restore()
  }
  return missing
}

/** A picture on a canvas of its own shape, made smaller when it is very big. */
export async function canvasOf(blob: Blob) {
  const img = await readPicture(blob)
  const [w, h] = [img.naturalWidth || 1, img.naturalHeight || 1]
  const scale = Math.min(1, PAINTED_MAX / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas
}

/**
 * The plain picture players get where theirs can't be painted: the size of the map and the colour of the fog
 * from edge to edge. The whole map, not only where the missing layer lies: without its file nobody knows where that is.
 */
async function coverFor(map: Pick<WorldMap, 'width' | 'height'>) {
  const scale = Math.min(1, PAINTED_MAX / Math.max(map.width, map.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(map.width * scale))
  canvas.height = Math.max(1, Math.round(map.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = FOG_COLOR
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const blob = await classicBlob(canvas)
  canvas.width = canvas.height = 0
  return blob
}

interface Painted {
  /** The picture made for players. Undefined: they get the map's own. */
  blob?: Blob
  /** What to look over in a review: the picture they get, whichever it is. */
  look: Blob
  key: string
  /** Shown layers whose picture isn't on this device: `blob` is the plain dark picture then. */
  missing: string[]
  /** What to keep with it (`Asset.paintedFrom`). */
  mark?: string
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
  const blob = missing.length ? await coverFor(map) : await classicBlob(canvas)
  canvas.width = canvas.height = 0
  return { blob, look: blob, key, missing, mark: missing.length ? markOf(COVER, blob) : shown.length ? markOf(key, blob) : undefined }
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
 * What the GM has shown that pointed at one of a map's pictures points at the one players get now: a handout
 * of a picture that is gone shows nothing, and one of a picture that is kept back is never sent. The same as a
 * map up live follows its picture (src/liveMap.tsx). Inside a write that has the worlds.
 */
export async function followPicture(worldId: string, from: string, to: string) {
  const w = await db.worlds.get(worldId)
  if (!w || !JSON.stringify([w.showing, w.showingFor, w.sceneArt, w.handouts, w.gmScreen?.held]).includes(from)) return
  const move = <T extends { assetId?: string } | null | undefined>(s: T): T => (s?.assetId === from ? { ...s, assetId: to } : s)
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((x) => {
      if (x.showing) x.showing = move(x.showing)
      if (x.showingFor) x.showingFor = move(x.showingFor)
      if (x.sceneArt) x.sceneArt = move(x.sceneArt)
      if (x.handouts) x.handouts = x.handouts.map(move)
      const held = x.gmScreen?.held
      if (held) x.gmScreen!.held = { ...held, showing: move(held.showing), showingFor: move(held.showingFor), handouts: held.handouts.map(move), ...(held.sceneArt ? { sceneArt: move(held.sceneArt) } : {}) }
    })
}

/**
 * Puts the picture players get where players get it from (inside a write that has the worlds, the maps and the
 * files): a new one, just painted, or none (they get the map's own). `paintedFrom`: the mark of one with layers on it.
 */
export async function keepForPlayers(map: Pick<WorldMap, 'id' | 'worldId' | 'name' | 'playerImageId'>, blob: Blob | undefined, paintedFrom?: string) {
  const had = map.playerImageId ? await db.assets.get(map.playerImageId) : undefined
  if (!blob) {
    if (had) await db.assets.delete(had.id)
    if (map.playerImageId) {
      await db.maps.where('id').equals(map.id).modify((m) => void delete m.playerImageId)
      const now = await db.maps.get(map.id)
      if (now) await followPicture(map.worldId, map.playerImageId, (now.fog?.on && now.fog.imageId) || playersImageId(now))
    }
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
  const m = await db.maps.get(map.id)
  if (m) for (const from of [map.playerImageId, m.imageId]) if (from) await followPicture(map.worldId, from, id)
}

/** Whether going from one list to the other changes the picture players get. */
export const touchesPlayers = (was: readonly PictureLayer[], next: readonly PictureLayer[]) => {
  const text = (l: readonly PictureLayer[]) => JSON.stringify(shownPictures(l).map((x) => [x.imageId, solidOf(x)]))
  return text(was) !== text(next)
}

/** One change at a time per map, across this device's windows too, so two never paint over each other. Never waits for the fog's own turn inside it (src/fog.ts waits for this one). */
const turns = new Map<string, Promise<unknown>>()
export function inTurn<T>(mapId: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(`atlas-layers:${mapId}`, fn) as Promise<T>
  const next = (turns.get(mapId) ?? Promise.resolve()).then(fn, fn)
  turns.set(mapId, next.catch(() => undefined))
  return next
}

/**
 * Changes a map's list of layers, starting from what is saved, and in the same write the picture players
 * get when the change touches it (then the fogged one is made again too). The painting is done before the
 * write; if the list or the map's picture changed meanwhile, it is done again from what is there now.
 */
export async function changePictures(mapId: string, change: (list: PictureLayer[]) => PictureLayer[]) {
  // Under fog players get the fogged picture, which is painted on this one: made again at once.
  if (await inTurn(mapId, () => changeNow(mapId, change))) await renderPlayerFog(mapId).catch(() => {})
}

/** The change itself, in this map's turn (inTurn). Answers whether players' picture was painted. `always`: paint even when the change by itself touches nothing (the picture is out of date). */
export async function changeNow(mapId: string, change: (list: PictureLayer[]) => PictureLayer[], always = false): Promise<boolean> {
  for (let tries = 0; tries < 8; tries++) {
    const map = await db.maps.get(mapId)
    const world = map && (await db.worlds.get(map.worldId))
    if (!map || !world) return false
    const was = picturesOver(world, mapId)
    const next = cleanPictures(change(was))
    const touched = always || touchesPlayers(was, next)
    const painted = touched ? await paintForPlayers(map, next) : undefined
    if (touched && !painted) throw new Error('This map’s picture isn’t on this device yet, so what players see can’t be painted. Nothing was changed. Try again once it has arrived.')
    const changed = JSON.stringify(next) !== JSON.stringify(was)
    // The pictures with a layer lifted off go in the same write (src/pictureLifts.ts).
    const lifts = await planLifts(map, world, next, changed)
    const done = await db.transaction('rw', db.worlds, db.maps, db.assets, db.pins, async () => {
      const m = await db.maps.get(mapId)
      const w = await db.worlds.get(map.worldId)
      if (!m || !w) return true
      if (JSON.stringify(picturesOver(w, mapId)) !== JSON.stringify(was)) return false
      if (lifts && !(await planHolds(lifts))) return false
      if (painted) {
        if ((await paintKey(m, shownPictures(next))) !== painted.key || JSON.stringify(m.drawing) !== JSON.stringify(map.drawing)) return false
        await keepForPlayers(m, painted.blob, painted.mark)
      }
      if (changed)
        await changeScreen(w.id, (g) => {
          const all = { ...g.pictureLayers }
          if (next.length) all[mapId] = next
          else delete all[mapId]
          g.pictureLayers = all
          const turns = turnsAfter(g.pictureTurns, was, next)
          if (turns) g.pictureTurns = turns
        })
      if (lifts) await keepLifts(lifts)
      return true
    })
    if (done) return !!painted
  }
  throw new Error('This map is being changed somewhere else at the same time. Wait a moment, then try again.')
}

/** Puts the plain dark picture in place of the one players have of a map (coverFor), in this map's turn. */
export async function coverNow(mapId: string) {
  const map = await db.maps.get(mapId)
  if (!map) return
  const blob = await coverFor(map)
  await db.transaction('rw', db.worlds, db.maps, db.assets, async () => {
    const m = await db.maps.get(mapId)
    if (m) await keepForPlayers(m, blob, markOf(COVER, blob))
  })
}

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
 * For whatever draws a map's own picture again (the map builder, a map pack's new pieces, “Take the drawing
 * off”): the picture players get then, from the one that was just drawn for them.
 */
export interface Over {
  /** The picture to keep for players. Undefined: none is needed (they get the map's own). */
  blob?: Blob
  /** A shown layer's picture isn't on this device, and nothing on the map is GM only: the copy players have stays as it is, never one with that layer missing. (With something GM only, or no copy yet, `blob` is the plain dark picture: a secret wins over a roof.) */
  leave: boolean
  /** The mark to keep with it (`Asset.paintedFrom`), given when the map's own picture was saved and its size. */
  mark: (at: number, size: number) => string | undefined
  /** After the write: painted again if the layers were changed while it was being made. */
  after: () => Promise<void>
}
export async function withShownPictures(map: Pick<WorldMap, 'id' | 'worldId' | 'imageId'>, own: Blob, forThem: Blob | undefined): Promise<Over> {
  const after = async () => void (await settleMap(map.id))
  const list = shownPictures(await savedPictures(map))
  if (!list.length) return { blob: forThem, leave: false, mark: () => undefined, after }
  const files = await db.assets.bulkGet(list.map((l) => l.imageId))
  const canvas = await canvasOf(forThem ?? own)
  const missing = await paintOver(canvas, list)
  const now = await db.maps.get(map.id)
  const leave = missing.length > 0 && !forThem && !!now?.playerImageId && !!(await db.assets.get(now.playerImageId))
  const blob = missing.length && now ? await coverFor(now) : await classicBlob(canvas)
  canvas.width = canvas.height = 0
  return {
    blob,
    leave,
    mark: (at, size) => markOf(missing.length ? COVER : keyOf(`${map.imageId}@${at}:${size}`, list, files), blob),
    after,
  }
}
