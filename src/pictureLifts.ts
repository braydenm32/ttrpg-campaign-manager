import { db, type Asset, type Pin, type PictureLayer, type World, type WorldMap } from './db'
import { same, stableStringify } from './cloud/mergeParts'
import { besideOf, digits, isLiftPin, isOwnLiftPin, LIFT_TAGS, LIFTS, liftFileId, liftFileIds, liftPin, liftPinId, ordinaryOf } from './liftPins'
import { hasSecrets } from './mapDrawing'
import { classicBlob } from './pictureBlob'
import { liftFits, paintedAt, stamp } from './pictureFit'
import { canvasOf, changeNow, inTurn, keyOf, paintOver } from './pictureLayers'
import { liftSteps, picturesOver, shownPictures } from './pictureLayerList'
import { changedHere, type Settled } from './pictureSettle'

/**
 * Painting the pictures of a map with its top layers lifted off (src/liftPins.ts says what they are), and keeping
 * them right: written with the GM's list in one write (`changeNow` in src/pictureLayers.ts), and looked at again on
 * every GM device as the players' picture is (src/pictureSettle.ts), since the list merges and a picture can't.
 *
 * Only one whose mark says it was painted from the map as it is, with exactly the layers the list asks for, is ever
 * shown. Any other is painted again; where that can't be done here (a file isn't on this device), or its picture
 * can't reach the cloud, its pin is made GM only until it can: a player then has nothing to lift, and never a
 * picture with something GM only on it, or without a layer that covers something. Its pin is written again whenever
 * the players' ordinary picture is, to say it goes beside that one (`Pin.lift.of`). The mark is that of the players'
 * picture (`Asset.paintedFrom`), and for a map with something GM only drawn on it also a sum of the drawing, so one
 * painted before a piece was marked never passes, even where the map's own picture couldn't be drawn again yet.
 */

/**
 * - `right`: as it should be; `show`: the picture is right, its pin isn't; `paint`: to be painted, then shown;
 * - `hide`: can't be right here; `clear`: not wanted any more: GM only, and its file goes;
 * - `leave`: another device's, which answers for it (its file is on its way here).
 */
type Act = 'right' | 'show' | 'paint' | 'hide' | 'clear' | 'leave'

interface Look {
  map: WorldMap
  acts: Act[]
  steps: ReturnType<typeof liftSteps>
  own?: Asset
  /** Each shown layer's file, by the layer's file id. */
  files: Map<string, Asset>
  has: (Asset | undefined)[]
  /** A sum of the drawing, where something on it is GM only. */
  drawn: string
  /** Pins of this map that carry one and aren't at the id they are given (`isOwnLiftPin`), which players have: made GM only. */
  stray: string[]
  /** What all of this was worked out from: looked at again inside the write. */
  check: string
  /** This device made what isn't right (or is the only one): put right at once. */
  mine: boolean
}

const drawnOf = (map: WorldMap) => (map.drawing && hasSecrets(map.drawing) ? digits(stableStringify(map.drawing)) : '')
const withDrawn = (key: string, drawn: string) => (drawn ? `${key}|#${drawn}` : key)

/** Hidden here once because it couldn't be made right, for this very file and list: shown again since, another device answers for it, and two don't take turns. */
const hidden = new Set<string>()
const hiddenKey = (mapId: string, n: number, file: Asset | undefined, list: readonly PictureLayer[]) => `${liftPinId(mapId, n)}:${stamp(file)}:${JSON.stringify(list)}`

const checkOf = (own: Asset | undefined, files: readonly (Asset | undefined)[], has: readonly (Asset | undefined)[], drawn: string) => [own, ...files, ...has].map(stamp).concat(drawn).join('|')
const pinsOf = (mapId: string) => db.pins.bulkGet(LIFTS.map((n) => liftPinId(mapId, n)))

/** What to do about each lifted picture of a map with this list of layers. Undefined for a map with none and nothing left of any. `changing`: the GM is changing the list now. */
async function lookAt(map: WorldMap, world: World, list: readonly PictureLayer[], changing = false): Promise<Look | undefined> {
  const steps = liftSteps(list)
  const [pins, has] = await Promise.all([pinsOf(map.id), db.assets.bulkGet(liftFileIds(map.id))])
  const stray = (await db.pins.where({ mapId: map.id }).filter((p) => isLiftPin(p) && p.visibility !== 'gm' && !isOwnLiftPin(p)).primaryKeys()) as string[]
  if (!steps.length && !stray.length && !has.some(Boolean) && !pins.some((p) => p?.visibility === 'players')) return undefined
  const shown = shownPictures(list)
  const ordinary = await db.assets.get(ordinaryOf(map))
  const [own, ...found] = await db.assets.bulkGet([map.imageId, ...shown.map((l) => l.imageId)])
  const files = new Map(found.flatMap((f) => (f ? [[f.id, f] as const] : [])))
  const drawn = drawnOf(map)
  const synced = !!world.cloud?.enabled
  const metas = synced ? await db.syncMeta.bulkGet([`worlds:${map.worldId}`, ...LIFTS.flatMap((n) => [`assets:${liftFileId(map.id, n)}`, `pins:${liftPinId(map.id, n)}`])]) : []
  const listMine = changing || !synced || !same(picturesOver(metas[0]?.base as World | undefined, map.id), list)
  const ownMine = synced && (await changedHere(own))
  let mine = listMine || ownMine || !!stray.length || (synced && (await changedHere(ordinary)))
  const acts: Act[] = []
  for (const n of LIFTS) {
    const [pin, file, want] = [pins[n - 1], has[n - 1], steps[n - 1]]
    const [fileMeta, pinMeta] = [metas[n * 2 - 1], metas[n * 2]]
    const fileMine = synced && (await changedHere(file))
    if (fileMine || (synced && pin && !same(pinMeta?.base, pin))) mine = true
    const visible = pin?.visibility === 'players'
    const act = (): Act => {
      if (!want) return visible || file ? 'clear' : 'right'
      // Still on its way to this device (or it couldn't be fetched): whoever sent it answers for it, unless the list was changed here since.
      if (!file && synced && !listMine && visible && !(fileMeta?.deleted && !fileMeta.failed)) return 'leave'
      const late = synced && !!own && !ownMine && !fileMine && (paintedAt(file?.paintedFrom) ?? 0) > (own.updatedAt ?? own.createdAt)
      const fits = liftFits(file && { paintedFrom: file.paintedFrom, size: file.blob.size }, { own: { id: map.imageId, stamp: stamp(own) }, on: want.on, stampOf: (id) => stamp(files.get(id)), drawn }, late || !own)
      if (!fits && own?.blob?.size && !late && want.on.every((l) => files.get(l.imageId)?.blob?.size)) return 'paint'
      // (its picture can't go up: the cloud may still have an older one)
      if (!fits || (fileMeta?.failed && !fileMeta.deleted)) return !visible || (!listMine && hidden.has(hiddenKey(map.id, n, file, list))) ? 'leave' : 'hide'
      // (the map's ordinary picture isn't on this device yet: what the pin says of it can't be told, and stands)
      const beside = besideOf(ordinary) ?? pin?.lift?.of
      return !beside ? 'leave' : same(pin, liftPin(map, n, want.name, beside)) ? 'right' : 'show'
    }
    acts.push(act())
  }
  return { map, acts, steps, own, files, has, drawn, stray, check: checkOf(own, found, has, drawn), mine }
}
const wrong = (look: Look) => look.stray.length > 0 || look.acts.some((a) => a !== 'right' && a !== 'leave')

interface Painted {
  blob: Blob
  mark: string
}
export interface LiftPlan extends Look {
  list: readonly PictureLayer[]
  painted: (Painted | undefined)[]
}

/** The map as the lifted pictures start from it: what the players' picture is painted on, without anything GM only drawn on it. */
async function groundOf(map: WorldMap, own: Asset) {
  return map.drawing && hasSecrets(map.drawing) ? (await import('./mapArt/playersArt')).playersArt(map) : canvasOf(own.blob)
}
const letGo = (c: HTMLCanvasElement | undefined) => void (c && (c.width = c.height = 0))

/** The ground with these layers on it, on a canvas of its own. Undefined when one of them isn't on this device. */
async function paintOn(ground: HTMLCanvasElement, on: readonly PictureLayer[]) {
  const canvas = document.createElement('canvas')
  ;[canvas.width, canvas.height] = [ground.width, ground.height]
  canvas.getContext('2d')!.drawImage(ground, 0, 0)
  const missing = await paintOver(canvas, on)
  const blob = missing.length ? undefined : await classicBlob(canvas)
  letGo(canvas)
  return blob
}

/** The most players can see of a map with this list, for a review: every layer they can lift off it. Undefined when they can lift none, or it can't be painted here. */
export async function paintAllLifted(map: WorldMap, list: readonly PictureLayer[]): Promise<Blob | undefined> {
  const last = liftSteps(list).at(-1)
  const own = last && (await db.assets.get(map.imageId))
  const ground = own?.blob?.size ? await groundOf(map, own) : undefined
  const blob = last && ground && (await paintOn(ground, last.on))
  letGo(ground)
  return blob
}

/** Everything to write for the lifted pictures of a map with this list, painted already. Undefined when there is nothing to do. `beside`: the players' ordinary picture is painted again in the same write, so every pin says so. */
export async function planLifts(map: WorldMap, world: World, list: readonly PictureLayer[], changing: boolean, beside: boolean): Promise<LiftPlan | undefined> {
  const look = await lookAt(map, world, list, changing)
  if (!look) return undefined
  const painted: LiftPlan['painted'] = []
  const acts = look.acts.map((a, i): Act => (beside && a === 'right' && look.steps[i] ? 'show' : a))
  if (!wrong({ ...look, acts })) return undefined
  let ground: HTMLCanvasElement | undefined
  for (const [i, act] of acts.entries()) {
    if (act !== 'paint') continue
    const on = look.steps[i].on
    try {
      ground ??= await groundOf(map, look.own!)
      const blob = ground && (await paintOn(ground, on))
      if (blob) painted[i] = { blob, mark: withDrawn(`${blob.size};${keyOf(stamp(look.own), on, on.map((l) => look.files.get(l.imageId)))}`, look.drawn) }
    } catch (err) {
      console.warn('A map’s picture with a layer lifted', err)
    }
    if (!painted[i]) acts[i] = 'hide'
  }
  letGo(ground)
  return { ...look, acts, list, painted }
}

/** Inside the write: whether nothing a plan was worked out from has changed since. */
export async function planHolds(plan: LiftPlan): Promise<boolean> {
  const map = await db.maps.get(plan.map.id)
  if (!map || map.imageId !== plan.map.imageId) return false
  const [own, ...files] = await db.assets.bulkGet([map.imageId, ...shownPictures(plan.list).map((l) => l.imageId)])
  return checkOf(own, files, await db.assets.bulkGet(liftFileIds(map.id)), drawnOf(map)) === plan.check
}

const hide = (mapId: string, n: number) => db.pins.where('id').equals(liftPinId(mapId, n)).filter((p) => p.visibility !== 'gm').modify({ visibility: 'gm' })

/** Writes a plan (inside a write that has the maps, the files and the pins, after the players' ordinary picture): each picture, and the pin that carries it. */
export async function keepLifts({ map, acts, steps, has, list, painted, stray }: LiftPlan) {
  await db.pins.where('id').anyOf(stray).modify({ visibility: 'gm' })
  const m = await db.maps.get(map.id)
  const beside = besideOf(m && (await db.assets.get(ordinaryOf(m))))
  for (const [i, act] of acts.entries()) {
    const n = i + 1
    if (act === 'hide' || act === 'clear') await hide(map.id, n)
    if (act === 'hide') hidden.add(hiddenKey(map.id, n, has[i], list))
    if (act === 'clear' && has[i]) await db.assets.delete(has[i]!.id)
    const made = painted[i]
    if (act === 'paint' && made) {
      const { blob, mark } = made
      const now = Math.max(Date.now(), (has[i]?.updatedAt ?? 0) + 1)
      const row = { size: blob.size, mime: blob.type, blob, paintedFrom: mark, updatedAt: now, name: `${map.name} (players’ copy, ${n} lifted).${blob.type === 'image/webp' ? 'webp' : 'jpg'}` }
      if (has[i]) await db.assets.update(has[i]!.id, row)
      // (GM only as a file: it reaches players through its pin alone)
      else await db.assets.add({ ...row, id: liftFileId(map.id, n), worldId: map.worldId, tags: [...LIFT_TAGS], visibility: 'gm', createdAt: now })
    }
    // (with no ordinary picture here there is nothing to say it goes beside: looked at again when that arrives)
    if ((act === 'show' || act === 'paint') && beside) await db.pins.put(liftPin(map, n, steps[i].name, beside))
  }
}

/** Puts the lifted pictures of one map right, if they aren't: `now` as in settlePictures (src/pictureSettle.ts). */
export const settleLifts = (mapId: string, now = false): Promise<Settled> =>
  inTurn(mapId, async () => {
    const look = await lookNow(mapId)
    if (!look || !wrong(look)) return 'fine'
    if (!look.mine && !now) return 'soon'
    try {
      await changeNow(mapId, (l) => l)
    } catch (err) {
      console.warn('A map’s pictures with layers lifted', err)
      // (out of room, say: nothing was written, so none that isn't right stays shown)
      await db.transaction('rw', db.pins, async () => {
        for (const [i, act] of look.acts.entries()) if (act !== 'right' && act !== 'leave') await hide(mapId, i + 1)
        await db.pins.where('id').anyOf(look.stray).modify({ visibility: 'gm' })
      })
    }
    return 'painted'
  })

async function lookNow(mapId: string) {
  const map = await db.maps.get(mapId)
  const world = map && (await db.worlds.get(map.worldId))
  return map && world && !world.shared ? lookAt(map, world, picturesOver(world, mapId)) : undefined
}

/** For src/pictureSettle.ts: whether a map's lifted pictures want looking at, and whose they are to put right. */
export async function liftTrouble(mapId: string): Promise<'mine' | 'soon' | undefined> {
  const look = await lookNow(mapId)
  return !look || !wrong(look) ? undefined : look.mine ? 'mine' : 'soon'
}

/** Maps (of one world) with a lifted picture, or a pin of one that players still have: looked at also when the list of layers is gone. */
export async function liftedMaps(maps: readonly WorldMap[]): Promise<string[]> {
  const of = new Map(maps.flatMap((m) => LIFTS.map((n) => [liftFileId(m.id, n), m.id] as const)))
  const here = new Set(maps.map((m) => m.id))
  const files = await db.assets.where('id').anyOf([...of.keys()]).primaryKeys()
  const pins = maps.length ? await db.pins.where({ worldId: maps[0].worldId }).filter((p) => isLiftPin(p) && p.visibility === 'players' && here.has(p.mapId)).toArray() : []
  return [...new Set([...files.map((id) => of.get(id)!), ...pins.map((p) => p.mapId)])]
}

/** Whether a lifted picture may be sent as it is (mayGo in src/pictureSettle.ts has made sure it is the newest here): only while the list asks for exactly it. One of no map, or not wanted, is let go of. */
export async function liftMayGo(maps: readonly WorldMap[], file: Asset): Promise<boolean> {
  for (const map of maps)
    for (const n of LIFTS) {
      if (liftFileId(map.id, n) !== file.id) continue
      const act = (await lookNow(map.id))?.acts[n - 1]
      return act === 'right' || act === 'show' || (act !== 'paint' && act !== 'clear' && (await fitsNow(map.id, n)))
    }
  if (!file.paintedFrom) return true
  await db.assets.delete(file.id)
  return false
}
/** (one hidden only because it couldn't be sent before is right, and is tried again) */
async function fitsNow(mapId: string, n: number) {
  const map = (await db.maps.get(mapId))!
  const want = liftSteps(picturesOver(await db.worlds.get(map.worldId), mapId))[n - 1]
  const file = await db.assets.get(liftFileId(mapId, n))
  if (!want || !file) return false
  const files = new Map((await db.assets.bulkGet(want.on.map((l) => l.imageId))).flatMap((f) => (f ? [[f.id, f] as const] : [])))
  const own = await db.assets.get(map.imageId)
  return liftFits({ paintedFrom: file.paintedFrom, size: file.blob.size }, { own: { id: map.imageId, stamp: stamp(own) }, on: want.on, stampOf: (id) => stamp(files.get(id)), drawn: drawnOf(map) }, !own)
}

/** These files (by their sync keys) couldn't be sent: the cloud still has the picture from before in the place of a lifted one, so its pin is taken back from players, until it can. */
export async function liftsNotSent(worldId: string, keys: readonly string[]) {
  if (!keys.length) return
  for (const map of await db.maps.where({ worldId }).toArray()) for (const n of LIFTS) if (keys.includes(`assets:${liftFileId(map.id, n)}`)) await hide(map.id, n)
}

/** Whether the pin of a lifted picture may be sent: one players get goes only once its picture is in the cloud, or they could fetch the one from before by it. */
export async function liftPinMayGo(pin: Pick<Pin, 'visibility' | 'mapId' | 'lift'>): Promise<boolean> {
  if (pin.visibility !== 'players') return true
  const file = pin.lift && (await db.assets.get(liftFileId(pin.mapId, pin.lift.n)))
  return !!file && !(await changedHere(file))
}
