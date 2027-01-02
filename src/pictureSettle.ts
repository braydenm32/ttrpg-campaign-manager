import { db, type Asset, type WorldMap } from './db'
import { same } from './cloud/mergeParts'
import { renderPlayerFog } from './fog'
import { hasSecrets } from './mapDrawing'
import { COVER, fitOf, fogOver, paintedAt, type Fit } from './pictureFit'
import { changeNow, coverNow, followPicture, inTurn, stamp } from './pictureLayers'
import { picturesOver, shownPictures } from './pictureLayerList'
import { isLiftPicture } from './liftPins'
import { liftedMaps, liftMayGo, liftTrouble, settleLifts } from './pictureLifts'

/**
 * Keeps the picture players get of a map with layers (src/pictureLayers.ts) in step with the GM's list, on
 * every GM device that is running and whatever it shows. One device alone changes both in one write; two
 * don't: the list is merged layer by layer, a picture can't be. So a picture can come back with a layer the
 * merged list calls GM only, or without a roof it says is shown. Three things stand in the way:
 *
 *  - sync looks at every such map after it has read and before it sends (`settleWorld`, src/cloud/sync.ts),
 *    and the open world does whenever one of them changes (src/pictureLayersHost.tsx);
 *  - no painted picture goes up that this device can't vouch for (`mayGo`, asked as each file is about to be sent);
 *  - nothing is painted on a picture that isn't right first (`readyForFog`, src/fog.ts).
 *
 * Where it can't be painted here (a shown layer's file hasn't arrived, or never will), players get a plain
 * dark picture when the last one can't be left up, and the GM is told until it is right (`pictureTroubles`).
 *
 * A picture that came from another device and doesn't fit this one's list is most often the first half of a
 * change made there (files go up before the list): it is given a moment, and another look at the cloud,
 * before this device paints over it (`mine`). That, and a mark worked out the same on every device, is what
 * keeps two of them from painting back and forth.
 */

interface Look {
  map: WorldMap
  /** Players' picture on this device, if there is one. */
  has?: Asset
  fit: Fit
  /** This device made what doesn't fit (or is the only one): it is its own to put right, at once. */
  mine: boolean
  /** What isn't on this device and is needed to paint it: names of layers, '' for the map's own picture. */
  missing: string[]
}

/** Whether this device has changed a file since the cloud last had it. */
export async function changedHere(a: Asset | undefined) {
  if (!a) return false
  const meta = await db.syncMeta.get(`assets:${a.id}`)
  const base = meta && !meta.deleted && !meta.failed ? meta.base : undefined
  return !base || base.updatedAt !== a.updatedAt || base.size !== a.size || base.paintedFrom !== a.paintedFrom
}

/** A map's players' picture beside what the list asks for now. Undefined for a map with nothing of this to look after. */
async function lookAt(mapId: string): Promise<Look | undefined> {
  const map = await db.maps.get(mapId)
  const world = map && (await db.worlds.get(map.worldId))
  if (!map || !world || world.shared) return undefined
  const all = picturesOver(world, mapId)
  const shown = shownPictures(all)
  const has = map.playerImageId ? await db.assets.get(map.playerImageId) : undefined
  if (!shown.length && !has?.paintedFrom) return all.length ? { map, has, fit: 'same', mine: true, missing: [] } : undefined
  const synced = !!world.cloud?.enabled
  // Still on its way to this device: whoever sent it vouches for it. (One the cloud has no more is gone for good, and made again.)
  if (map.playerImageId && !has && synced && !(await db.syncMeta.get(`assets:${map.playerImageId}`))?.deleted) return undefined
  const [own, ...files] = await db.assets.bulkGet([map.imageId, ...shown.map((l) => l.imageId)])
  // Painted from a newer picture of the map than the one here, which this device hasn't changed: that one is on its way.
  const late = synced && !!own && (paintedAt(has?.paintedFrom) ?? 0) > (own.updatedAt ?? own.createdAt) && !(await changedHere(own)) && !(await changedHere(has))
  const fit = fitOf(has && { paintedFrom: has.paintedFrom, size: has.blob.size }, { own: { id: map.imageId, stamp: stamp(own) }, shown: shown.map((layer, i) => ({ layer, stamp: stamp(files[i]) })), secrets: !!map.drawing && hasSecrets(map.drawing) }, late || !own)
  const missing = [...(!own?.blob?.size || late ? [''] : []), ...shown.filter((_, i) => !files[i]?.blob?.size).map((l) => l.name)]
  const base = synced ? (await db.syncMeta.get(`worlds:${map.worldId}`))?.base : undefined
  const mine = !synced || !same(picturesOver(base as typeof world | undefined, mapId), all) || (await changedHere(has)) || (await changedHere(own))
  return { map, has, fit, mine, missing }
}

/** `fine`: right as it is; `painted`: put right now; `soon`: another device's, given a moment; `held`: out of date and can't be painted here; `failed`: it can't be left up, and nothing could be put in its place. */
export type Settled = 'fine' | 'painted' | 'soon' | 'held' | 'failed'

/** Maps whose picture this device couldn't paint though it has every file: out of room, or a map pack's piece that can't be had. */
const couldnt = new Set<string>()

/** Puts players' picture of one map right, if it isn't (never the fogged one on top of it: settlePictures). `now`: also one another device made. */
const settlePainted = (mapId: string, now = false): Promise<Settled> =>
  inTurn(mapId, async () => {
    const look = await lookAt(mapId)
    if (!look || look.fit === 'same') return 'fine'
    if (!look.missing.length) {
      if (!look.mine && !now) return 'soon'
      try {
        const painted = await changeNow(mapId, (l) => l, true)
        couldnt.delete(mapId)
        return painted ? 'painted' : 'fine'
      } catch (err) {
        couldnt.add(mapId)
        console.warn('The players’ picture of a map with layers', err)
      }
    }
    if (look.fit === 'cover') return 'fine'
    if (look.fit === 'behind') return 'held'
    if (!look.mine && !now) return 'soon'
    try {
      await coverNow(mapId)
      return 'painted'
    } catch (err) {
      console.warn('The plain picture of a map with layers', err)
      return 'failed'
    }
  })

/** Whether the fogged picture was painted on another version of players' picture than the one here. `mine` as in Look. */
async function fogOff(mapId: string): Promise<{ off: boolean; mine: boolean }> {
  const map = await db.maps.get(mapId)
  const right = { off: false, mine: true }
  if (!map?.fog?.on) return right
  const under = await db.assets.get(map.playerImageId ?? map.imageId)
  const over = map.fog.imageId ? await db.assets.get(map.fog.imageId) : undefined
  const world = await db.worlds.get(map.worldId)
  if (!under || !world || world.shared || (!map.fog.imageId && !map.fog.renderedFrom)) return right
  const age = fogOver(map.fog.renderedFrom, { id: under.id, time: under.updatedAt ?? under.createdAt, size: under.size })
  if (age === 'same') return right
  if (!world.cloud?.enabled) return { off: true, mine: true }
  const base = (await db.syncMeta.get(`maps:${mapId}`))?.base as WorldMap | undefined
  const mine = (await changedHere(under)) || (await changedHere(over)) || base?.fog?.renderedFrom !== map.fog.renderedFrom
  // (painted on a newer one that hasn't reached this device: nothing to do until it has)
  return { off: age === 'older' || mine, mine }
}

/**
 * Puts right what players get of a map with layers: the painted picture, and the fogged one made from it.
 * `now`: without giving a picture another device made its moment.
 */
export async function settlePictures(mapId: string, now = false): Promise<Settled> {
  const out = await settlePainted(mapId, now)
  if (out === 'soon' || out === 'failed') return out
  const fog = await fogOff(mapId)
  if (!fog.off) return out
  if (!fog.mine && !now && out !== 'painted') return 'soon'
  await renderPlayerFog(mapId).catch(() => {})
  return 'painted'
}

/** settlePictures, and then the pictures of the map with a layer lifted off (src/pictureLifts.ts), which are right or wrong by themselves. */
export async function settleMap(mapId: string, now = false): Promise<{ changed: boolean; soon: boolean }> {
  const both = [await settlePictures(mapId, now), await settleLifts(mapId, now)]
  return { changed: both.includes('painted'), soon: both.includes('soon') }
}

/** Fogged pictures not made because the one under them wasn't right yet: tried again in a while. */
const waiting = new Set<string>()
/** Whether players' picture of a map may be painted on (the fog and the dark, src/fog.ts): put right first. No: it is tried again by itself. */
export async function readyForFog(mapId: string): Promise<boolean> {
  const out = await settlePainted(mapId)
  if (out !== 'soon' && out !== 'failed') return true
  if (!waiting.has(mapId)) {
    waiting.add(mapId)
    setTimeout(() => {
      waiting.delete(mapId)
      void renderPlayerFog(mapId).catch(() => {})
    }, 4000)
  }
  return false
}

/**
 * The maps of a world this looks after: those with layers, those whose picture was painted with layers that
 * are gone since, and those whose fogged picture was made on another picture than players get now (their
 * last layer, or last secret, was taken off or put on somewhere else), and those with a picture to lift a layer
 * to. `all` reads every map for the last three.
 */
export async function layeredMaps(worldId: string, all: boolean): Promise<string[]> {
  const world = await db.worlds.get(worldId)
  if (!world || world.shared) return []
  const ids = new Set(Object.keys(world.gmScreen?.pictureLayers ?? {}))
  const maps = all ? await db.maps.where({ worldId }).toArray() : []
  if (all) {
    for (const id of await liftedMaps(maps)) ids.add(id)
    for (const m of maps) {
      if (ids.has(m.id)) continue
      if (m.fog?.on && m.fog.renderedFrom && !m.fog.renderedFrom.startsWith(`${m.playerImageId ?? m.imageId}:`)) ids.add(m.id)
      else if (m.playerImageId && (await db.assets.get(m.playerImageId))?.paintedFrom) ids.add(m.id)
    }
  }
  return [...ids]
}

/** settleMap for a whole world. Answers whether anything was put right, and which maps are waiting for another device. */
export async function settleWorld(worldId: string, all: boolean, now = false) {
  let changed = false
  const soon: string[] = []
  for (const id of await layeredMaps(worldId, all)) {
    const out = await settleMap(id, now)
    if (out.changed) changed = true
    if (out.soon) soon.push(id)
  }
  return { changed, soon }
}

/** Whether a file is one of the pictures the app paints for players (their copy of a map, the fogged one, or one with a layer lifted off). */
export const isPlayersPicture = (a: { tags?: unknown }) => Array.isArray(a.tags) && a.tags.includes('map') && (a.tags.includes('players') || a.tags.includes('fog'))

/**
 * Whether a players' picture may be sent as it is (`sent`: the version in hand), asked in the moment before:
 * only the newest one here, and only while it fits the list as it stands. One no map points at any more
 * (its last layer was taken off on another device while this one painted it) is let go of instead.
 */
export async function mayGo(worldId: string, assetId: string, sent: { updatedAt?: unknown; size?: unknown }): Promise<boolean> {
  const a = await db.assets.get(assetId)
  if (!a || a.updatedAt !== sent.updatedAt || a.size !== sent.size) return false
  const maps = await db.maps.where({ worldId }).toArray()
  if (isLiftPicture(a)) return liftMayGo(maps, a)
  const map = maps.find((m) => m.playerImageId === assetId || m.fog?.imageId === assetId)
  if (!map) {
    if (!a.paintedFrom) return true
    await dropOrphan(worldId, a)
    return false
  }
  const look = await lookAt(map.id)
  // (a fogged picture made on another picture than players get now: their last layer, or last secret, was changed since)
  if (!look) return map.playerImageId === assetId || !map.fog?.renderedFrom || map.fog.renderedFrom.startsWith(`${map.playerImageId ?? map.imageId}:`)
  if (look.fit === 'unsafe') return false
  return map.playerImageId === assetId ? look.fit !== 'behind' : !(await fogOff(map.id)).off
}

/** A painted picture no map points at: gone, with whatever the GM had shown of it pointing at what players get of that map now. */
async function dropOrphan(worldId: string, a: Asset) {
  const own = a.paintedFrom!.slice(a.paintedFrom!.indexOf(';') + 1).split('@')[0]
  await db.transaction('rw', db.worlds, db.maps, db.assets, async () => {
    const maps = await db.maps.where({ worldId }).toArray()
    if (maps.some((m) => m.playerImageId === a.id)) return
    await db.assets.delete(a.id)
    const map = own === COVER ? undefined : maps.find((m) => m.imageId === own)
    if (map) await followPicture(worldId, a.id, (map.fog?.on && map.fog.imageId) || (map.playerImageId ?? map.imageId))
  })
}

/** Whether the picture players could be fetching of this map now (`paintedFrom` and size as the cloud last had them) holds something it shouldn't. */
export async function unsafeInCloud(worldId: string, assetId: string): Promise<boolean> {
  const map = (await db.maps.where({ worldId }).toArray()).find((m) => m.playerImageId === assetId || m.fog?.imageId === assetId)
  const world = map && (await db.worlds.get(worldId))
  if (!map?.playerImageId || !world) return false
  const base = (await db.syncMeta.get(`assets:${map.playerImageId}`))?.base as { paintedFrom?: string; size?: number } | undefined
  if (!base?.paintedFrom) return false
  const shown = shownPictures(picturesOver(world, map.id))
  const [own, ...files] = await db.assets.bulkGet([map.imageId, ...shown.map((l) => l.imageId)])
  return fitOf({ paintedFrom: base.paintedFrom, size: base.size ?? 0 }, { own: { id: map.imageId, stamp: stamp(own) }, shown: shown.map((layer, i) => ({ layer, stamp: stamp(files[i]) })), secrets: !!map.drawing && hasSecrets(map.drawing) }) === 'unsafe'
}

/** A live map about to send players their picture (src/liveMap.tsx): whether it is right, after putting it right. */
export async function readyForPlayers(mapId: string): Promise<boolean> {
  const out = await settlePictures(mapId)
  return out !== 'soon' && out !== 'failed'
}

export interface Trouble {
  mapId: string
  name: string
  /** The layers whose pictures aren't here. */
  missing: string[]
  /** Every file is here, and it still couldn't be painted. */
  here: boolean
  /** Players have the plain dark picture (or none of the last one can be left up); else the one from before the change. */
  covered: boolean
}

/** Where this device can't make the picture players should have, for a note that stays while it is so; with the maps to look at now (`mine`) and those to give another device a moment for. */
export async function pictureTroubles(worldId: string) {
  const troubles: Trouble[] = []
  const mine: string[] = []
  const soon: string[] = []
  for (const id of await layeredMaps(worldId, false)) {
    const lifts = await liftTrouble(id)
    if (lifts) (lifts === 'mine' ? mine : soon).push(id)
    const look = await lookAt(id)
    if (!look) continue
    if (look.fit !== 'same') {
      if (look.missing.length || couldnt.has(id)) troubles.push({ mapId: id, name: look.map.name, missing: look.missing.filter(Boolean), here: !look.missing.length, covered: look.fit !== 'behind' })
      if (!look.missing.length || look.fit === 'unsafe') (look.mine ? mine : soon).push(id)
      continue
    }
    const fog = await fogOff(id)
    if (fog.off) (fog.mine ? mine : soon).push(id)
  }
  return { troubles, mine: [...new Set(mine)], soon: [...new Set(soon)] }
}

/** What a trouble says to the GM. `building`: a worldbuilding world's words. */
export function troubleWords(t: Trouble, building: boolean): string {
  const Them = building ? 'Readers' : 'Players'
  const one = t.missing.length < 2
  const why = t.here
    ? 'This device couldn’t paint theirs just now (it may be out of room, or a map piece hasn’t arrived)'
    : t.missing.length
      ? `The ${one ? 'picture of the layer' : 'pictures of the layers'} ${t.missing.map((n) => `“${n}”`).join(', ')} ${one ? 'isn’t' : 'aren’t'} on this device, so theirs can’t be painted here`
      : 'Its own picture isn’t on this device yet, so theirs can’t be painted here'
  const then = t.here ? 'when you next open the app or change the map' : t.missing.length > 1 ? 'once they have arrived' : 'once it has arrived'
  const sooner = t.missing.length ? ` To do it sooner, open the map and hide ${one ? 'that layer' : 'those layers'} from ${Them.toLowerCase()} under Layers.` : ''
  return t.covered
    ? `${Them} get a plain dark picture instead of the map “${t.name}” for now. ${why}, and the old one could show them something it shouldn’t. The map comes back by itself ${then}.${sooner}`
    : `${Them} still have the picture of the map “${t.name}” from before it was changed. ${why}. It is painted by itself ${then}.${sooner}`
}
