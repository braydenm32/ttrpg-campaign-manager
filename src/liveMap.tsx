import { underlayOf } from './mapDrawing'
import { useLiveQuery } from 'dexie-react-hooks'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { askForMap, hostLiveMap, onLiveHost, onTableJoined, sayLiveHost, watchLiveMap, onWorldChanged, ownForPlayers, PATCH_MAX_CHARS, pinsForPlayers, usablePatches, useLiveMap, type LivePin, type MapMessage, type MapPatch } from './cloud/liveMap'
import { refreshJoinedWorldNow } from './cloud/share'
import { schedule } from './cloud/sync'
import { forShowing, gmIdOf, holdLiveMap, marksKey, ownTableSession, useLiveSession, useMarksFromOtherWindows, useTable, windowsKey } from './cloud/table'
import { claimedCharacters } from './cloud/players'
import { doorsForPlayers, readDoors } from './cloud/livePins'
import { useCharacterOwners } from './players/owners'
import { playersOf, tokenGround } from './mapTokens.ts'
import { fightPlayersSee, rulesOut, sameSpot, type TokenMove } from './tokenMoves'
import { fightFor, judgeTry, moveToken, type FightFrom } from './tableReferee'
import { PlayableMap, type PlayTools } from './liveMapPlay'
import type { TokenPlay } from './liveMapView'
import { useOwnTable } from './screenTable'
import { db, newId, type Asset, type FogShape, type Showing, type World, type WorldMap } from './db'
import { isBuilding } from './building'
import { ownView } from './mapSight'
import { carriedLights, carriedOf, lit } from './mapLight'
import { coverFor, eyesOfPlayer, latticeFits, ownSender, playsOf, seenOnPhone } from './ownView'
import { useAuthSession } from './cloud/auth'
import { fogChangedElsewhere, fogChangedHere, fogHereSince, fogKey, mapPictureIds, onFogHostChange, onPlayerFogRendered, onPlayerFogRenderedElsewhere, playersCopyId, renderPlayerFog, shapesKeyOf, sightWrote, thisDevice, type FogRenderedElsewhere } from './fog'
import { LIVE_PIN_TABLES, useWritesTo } from './deviceWrites'
import { claimHere, DEAD_GRACE, hostLooksGone, noteClaimHeard, onClaimHeard, releaseWait, takesOverAfterRelease } from './liveHost'
import { rulerWords, type MarkToken, type Point } from './tableMarks'
import type { DrawnOn } from './mapDrawings'
import { worldPath } from './paths'
import { askIfPicturesKept, CANT_KEEP_PICTURES, useCantKeepPictures } from './pictures'
import { readyForPlayers } from './pictureSettle'
import './liveMap.css'

/** The map itself (Leaflet), only loaded when a map is on screen. */
const LiveMapView = lazy(() => import('./liveMapView'))
/** The wavering edge of lights that flicker, on the GM's own table screen (it draws on the map, so it loads with it). */
const Flames = lazy(() => import('./flames').then((m) => ({ default: m.Flames })))

/**
 * A map shown to players ("Show this map (live)" on a map): what players' screens draw, and the GM's side
 * that keeps it live. Players only ever get the players' copy of the picture (the fog painted on,
 * GM-only pieces left out) and the pins they may see; how it travels is in src/cloud/liveMap.ts.
 */

/** Whether something shown is a live map (from a map's own "Show this map (live)"). */
/** Heard by a player's ShowingPopup: open the map that is up, full screen (“See the map” on “Your turn!”). */
export const SEE_THE_MAP = 'atlas-see-the-map'
export const isLiveMap = (showing: Showing | null | undefined) => !!showing && showing.kind === 'image' && (!!showing.mapId || !!showing.live)

/**
 * The map a shown picture is of, on this device: by its id when players can see the map, else (a
 * map that is GM only, whose id players aren't sent) the map that picture belongs to. Null when this
 * device has no such map (a player's, for a map they can't see); undefined while it's being looked up.
 */
/** What a shown map is called when players can't see the map itself (its own name would give it away). */
export const A_MAP = 'A map'

/**
 * A map shown live while it was GM only goes out with no id and under the name the GM gave it (“A map”
 * to start with). Once the map itself is revealed to players while it is up, the showing follows at
 * once: it gets the map's id, so drawing on it and the ruler everyone sees work, and, if it was still
 * called “A map”, the map's own name, which players may know now (a name the GM typed is kept). The
 * handout it made is named the same. Nothing changes while the map is still GM only.
 */
export async function showingFollowsReveal(worldId: string, showingId: string, map: Pick<WorldMap, 'id' | 'name' | 'visibility'>) {
  if (map.visibility !== 'players') return false
  let changed = false
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const s = w.showing
      if (!s || s.id !== showingId || !s.live || s.mapId) return
      const title = s.title === A_MAP ? map.name : s.title
      w.showing = { ...s, mapId: map.id, title }
      if (w.handouts?.some((h) => h.id === s.id)) w.handouts = w.handouts.map((h) => (h.id === s.id ? { ...h, title } : h))
      changed = true
    })
  if (changed) schedule(200)
  return changed
}

export function useShownMap(worldId: string, showing: Showing | null | undefined): WorldMap | null | undefined {
  const live = isLiveMap(showing)
  const mapId = live ? showing!.mapId : undefined
  const assetId = live ? showing!.assetId : undefined
  const key = `${mapId ?? ''}|${assetId ?? ''}`
  const found = useLiveQuery(async () => {
    let map: WorldMap | undefined
    if (mapId) map = await db.maps.get(mapId)
    else if (assetId) map = (await db.maps.where({ worldId }).toArray()).find((m) => mapPictureIds(m).includes(assetId))
    return { key, map: map ?? null }
  }, [worldId, key])
  // (A query answers with what it found last time until it has looked again: nothing of the map shown before is used.)
  if (!live) return null
  return found && found.key === key ? found.map : undefined
}

/** Whether this device keeps that map live (see fogChangedHere in src/fog.ts). */
function useHostHere(mapId: string | undefined) {
  return useSyncExternalStore(onFogHostChange, () => (mapId ? (fogHereSince(mapId) ?? 0) : 0))
}

/** A fog change seen this long after this device last touched it came from another device. */
const ELSEWHERE_AFTER = 5000

/** How often who plays whom is asked again while a map is up, and the least time between asks for a stranger's try. */
const WHO_PLAYS_EVERY = 60_000

/**
 * What the GM's app adds to the live pins besides who plays whom, read from the GM's own world as it is
 * stored now: the tokens lent to players (gmScreen.tokenLoans) and the fight players are told about (the
 * live session's, fightPlayersSee; on the master screen the one the table screen follows: fightFor),
 * for foes' health words and played characters' hit points.
 */
async function liveMore(worldId: string, from: FightFrom = 'live') {
  const { fight, world: w, showNames } = await fightFor(worldId, from)
  return { loans: w?.gmScreen?.tokenLoans, fight, showNames }
}

/** Whether a shown map is in Each their own as players' apps are told (src/ownView.ts): a map players can see, in it, and not in a worldbuilding world. */
const eachHere = (map: WorldMap | null | undefined, building: boolean) => !building && !!map && map.visibility === 'players' && ownView(map)

/** A picture's version: when its file last changed (how a player's app and the GM's tell which copy each has). */
const versionOf = (a: Pick<Asset, 'createdAt' | 'updatedAt'> | undefined) => a?.updatedAt ?? a?.createdAt ?? 0

// ---------- the GM's side ----------

/** How soon after the fog changes the players' copy of a shown map is remade (elsewhere it waits for the GM to pause). */
const LIVE_FOG_DELAY = 250
/** The longest side of a piece, in pixels: a bigger area is sent smaller (and so a little soft) until the synced copy arrives. */
const PIECE_MAX = 1400
/** The whole picture is sent at most this often, however many players ask. */
const WHOLE_EVERY = 2000

/** Cuts a box (in pixels) out of the players' copy as a JPEG small enough to send, scaled down if it has to be. */
function cutPiece(source: CanvasImageSource, width: number, height: number, px: [number, number, number, number]): Pick<MapMessage, 'box' | 'img' | 'soft'> | undefined {
  const [x0, y0, x1, y1] = px
  const w = x1 - x0
  const h = y1 - y0
  if (w < 1 || h < 1) return undefined
  let scale = Math.min(1, PIECE_MAX / Math.max(w, h))
  for (let tries = 0; tries < 8; tries++) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    canvas.getContext('2d')!.drawImage(source, x0, y0, w, h, 0, 0, canvas.width, canvas.height)
    const img = canvas.toDataURL('image/jpeg', 0.8)
    if (img.length <= PATCH_MAX_CHARS)
      return { box: [x0 / width, y0 / height, x1 / width, y1 / height], img, soft: scale < 0.999 || undefined }
    scale *= 0.7
  }
  return undefined
}

/** The part of the picture that differs between two lists of fog shapes, in canvas pixels (`scale` of them a map unit): the box round every shape added or taken away. */
function changedBox(before: FogShape[], after: FogShape[], width: number, height: number, scale: number): [number, number, number, number] | undefined {
  const was = new Set(before.map((s) => s.id))
  const now = new Set(after.map((s) => s.id))
  const changed = [...after.filter((s) => !was.has(s.id)), ...before.filter((s) => !now.has(s.id))]
  if (!changed.length) return undefined
  let x0 = width
  let y0 = height
  let x1 = 0
  let y1 = 0
  for (const s of changed)
    for (const [y, x] of s.points) {
      // Map coordinates count up from the bottom; the picture counts down from the top (as in paintFog).
      const px = x * scale
      const py = height - y * scale
      x0 = Math.min(x0, px)
      x1 = Math.max(x1, px)
      y0 = Math.min(y0, py)
      y1 = Math.max(y1, py)
    }
  // A little more all round, so the soft edge of a JPEG never shows as a seam.
  const pad = 6
  const box: [number, number, number, number] = [Math.max(0, Math.floor(x0 - pad)), Math.max(0, Math.floor(y0 - pad)), Math.min(width, Math.ceil(x1 + pad)), Math.min(height, Math.ceil(y1 + pad))]
  return box[2] > box[0] && box[3] > box[1] ? box : undefined
}

/** A players' copy this window knows what it was painted from: to send only the part the next one changes. */
type Copy = { mapId: string; version: number; shapes: FogShape[]; base: string }
const COPIES_KEPT = 4
const withCopy = (list: Copy[], c: Copy) => [...list.filter((x) => !(x.mapId === c.mapId && x.version === c.version)), c].slice(-COPIES_KEPT)

/**
 * Whether this window is the one of its device that keeps a shown map live (the Web Lock
 * `atlas-live:<map>`): the first window to ask holds it, the others wait in line and the next takes it
 * the moment that one goes (closed, or the map taken down there), so two windows of a device (the GM's
 * own and the master screen's, or two GM tabs) never both send, judge or answer. With no Web Locks in
 * the browser every window does, as before.
 */
function useLiveLock(mapId: string | undefined) {
  const [held, setHeld] = useState<string>()
  useEffect(() => {
    if (!mapId) return
    if (typeof navigator === 'undefined' || !navigator.locks) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHeld(mapId)
      return () => setHeld(undefined)
    }
    let over = false
    let letGo: () => void = () => {}
    const gone = new Promise<void>((r) => (letGo = r))
    const ask = new AbortController()
    navigator.locks
      .request(`atlas-live:${mapId}`, { signal: ask.signal }, async () => {
        if (over) return
        setHeld(mapId)
        await gone
      })
      .catch(() => {})
    return () => {
      over = true
      ask.abort()
      letGo()
      setHeld(undefined)
    }
  }, [mapId])
  return !!mapId && held === mapId
}


/**
 * For the GM, wherever they are in their world, while a map is on players' screens. Draws nothing.
 *  - Remakes the players' copy a moment after the fog changes (the players' screen on this device,
 *    a TV say, reads that copy).
 *  - Keeps what's shown pointing at the picture players get now (fog switched on or off since).
 *  - With cloud sync on: sends joined players the piece of that copy that changed and the pins
 *    they may see, and answers a player's app that is behind with the whole picture, small.
 * Only the players' copy is ever read here, never the GM's picture.
 */
export function LiveMapHost({ world, table }: { world: World; /** On the master screen (src/masterScreen.tsx): a device with no session live in it, so the fight is the one the table screen follows (fightFor). */ table?: boolean }) {
  const fightFrom: FightFrom = table ? 'table' : 'live'
  const showing = isLiveMap(world.showing) && !world.spread ? world.showing! : undefined
  const showingId = showing?.id
  const shownAsset = showing?.assetId
  const cloud = !!world.cloud?.enabled
  const map = useShownMap(world.id, showing)
  const mapId = map?.id
  // Drawings and rulers belong to the showing: stopping it or showing another lets them go everywhere
  // (each device does so as it hears), and only a map players can see (its id is sent) can be drawn on.
  const marksAt = marksKey(world.id, cloud ? world.id : undefined)
  const drawOn = showing?.mapId
  useEffect(() => forShowing(marksAt, showingId, drawOn), [marksAt, showingId, drawOn])
  // Only the device that showed the map or last changed its fog keeps it live, so two GM devices
  // never make and upload the same copy at once; and of its windows only one does the work (holder: the
  // Web Lock atlas-live:<map>), the others standing by to take over when it goes (src/liveHost.ts).
  const since = useHostHere(mapId)
  const here = since > 0
  const holder = useLiveLock(mapId)
  const hosting = here && holder
  // Revealed to players while it is up: the showing takes the map's id and name at once (showingFollowsReveal),
  // written by the window doing the work on this device.
  const revealedWhileUp = !!showing && !showing.mapId && map?.visibility === 'players'
  const mapName = map?.name
  useEffect(() => {
    if (!revealedWhileUp || !showingId || !mapId || !holder || mapName === undefined) return
    void showingFollowsReveal(world.id, showingId, { id: mapId, name: mapName, visibility: 'players' })
  }, [revealedWhileUp, showingId, mapId, holder, mapName, world.id])
  // The window holding the lock answers an app's catch-up of the lines and shapes (src/cloud/table.ts).
  useEffect(() => (holder && mapId ? holdLiveMap(marksAt, mapId) : undefined), [holder, mapId, marksAt])

  // The fog changed on another device (it came in by sync): that device keeps the map live now. (Not
  // what Party's view wrote on this device: an automatic write claims nothing, src/partySight.ts.)
  const shapesKey = shapesKeyOf(map?.fog)
  const seenShapes = useRef<{ mapId?: string; key: string }>({ key: '' })
  useEffect(() => {
    const was = seenShapes.current
    seenShapes.current = { mapId, key: shapesKey }
    if (!mapId || was.mapId !== mapId || was.key === shapesKey) return
    if (here && Date.now() - since > ELSEWHERE_AFTER && !sightWrote(mapId, shapesKey)) fogChangedElsewhere(mapId)
  }, [mapId, shapesKey, here, since])

  // This device's claim on the map (src/liveHost.ts: the GM showed it or changed its fog here, or the
  // master screen opened on it or moved something on it, in whichever window) is said in the GM's room
  // by the window doing the work: when it begins keeping the map live (as soon as the room has joined,
  // however long that takes) and again each time the room connects after a dropped connection, so the
  // GM's other devices step down at once rather than when a fog change reaches them by sync seconds
  // later. Never for each move: a device already keeping the map live has nothing new to say.
  useEffect(() => {
    if (!cloud || !mapId || !hosting) return
    const me = thisDevice()
    let saying: (() => void) | undefined
    const stop = onTableJoined(world.id, () => {
      const at = claimHere(mapId)
      if (!at) return
      saying?.()
      saying = sayLiveHost(world.id, { mapId, device: me, at })
    })
    return () => {
      stop()
      saying?.()
    }
  }, [cloud, mapId, hosting, world.id])
  // What another of the GM's devices says (only GMs can send in that room; another window of this very
  // device shares this device's note): a claim that outranks this device's own steps it down, one that
  // doesn't (that device never heard this one's, or its clock is behind) has this device's said once
  // more; and a device letting the map go has this one take it over after a random wait, unless another
  // claims it meanwhile. Heard by the window doing the work for this device, keeping the map live or not.
  const claimHeard = useRef(0)
  useEffect(() => {
    if (!cloud || !mapId || !holder) return
    const me = thisDevice()
    const show = showingId
    let wait: ReturnType<typeof setTimeout> | undefined
    let again: (() => void) | undefined
    const keptHere = () => (fogHereSince(mapId) ?? 0) > 0
    const stop = onLiveHost(world.id, (w) => {
      if (w.mapId !== mapId || w.device === me) return
      if (w.at !== undefined) noteClaimHeard(mapId, w.at)
      if (w.released) {
        if (keptHere() || wait) return
        const heardAt = Date.now()
        wait = setTimeout(() => {
          wait = undefined
          if (now.current.showingId !== show) return
          if (takesOverAfterRelease({ here: keptHere(), releaseHeard: heardAt, claimHeard: claimHeard.current })) fogChangedHere(mapId)
        }, releaseWait())
        return
      }
      claimHeard.current = Date.now()
      const mine = keptHere() ? { at: claimHere(mapId), device: me } : undefined
      const what = onClaimHeard(keptHere(), mine, { at: w.at ?? Number.POSITIVE_INFINITY, device: w.device })
      if (what === 'down') fogChangedElsewhere(mapId)
      else if (what === 'again' && mine) {
        again?.()
        again = sayLiveHost(world.id, { mapId, device: me, at: mine.at })
      }
    })
    return () => {
      stop()
      clearTimeout(wait)
      again?.()
    }
  }, [cloud, mapId, holder, world.id, showingId])
  // Not keeping the map live, while it is shown: if no device has sent players a list of it for
  // HOST_QUIET and a player's try arrives or the pins this device would send change, the device keeping
  // it live has gone to sleep or lost its connection, and this one takes it over (after DEAD_GRACE, if
  // still nothing is heard). Only by the window doing the work for this device.
  const suspect = useRef<() => void>(undefined)
  useEffect(() => {
    if (!cloud || !mapId || !holder || here || !showingId) return
    let heardMap = Date.now()
    let grace: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      if (grace || !hostLooksGone(heardMap, Date.now())) return
      grace = setTimeout(() => {
        grace = undefined
        if (now.current.showingId === showingId && hostLooksGone(heardMap, Date.now()) && !((fogHereSince(mapId) ?? 0) > 0)) fogChangedHere(mapId)
      }, DEAD_GRACE)
    }
    suspect.current = check
    const stop = watchLiveMap(world.id, { map: () => (heardMap = Date.now()), tried: check })
    return () => {
      stop()
      clearTimeout(grace)
      suspect.current = undefined
    }
  }, [cloud, mapId, holder, here, showingId, world.id])
  // (the pins as this device has them: a change made here, or by sync, while nobody is heard keeping the map live)
  const pinsHere = useLiveQuery(
    async () => (cloud && mapId && holder && !here ? JSON.stringify((await db.pins.where({ mapId }).toArray()).map((p) => [p.id, p.position, p.points, p.visibility, p.label])) : ''),
    [cloud, mapId, holder, here],
  )
  const pinsBefore = useRef<string>(undefined)
  useEffect(() => {
    const was = pinsBefore.current
    pinsBefore.current = pinsHere
    if (was && pinsHere && was !== pinsHere) suspect.current?.()
  }, [pinsHere])

  // The fog changed: the players' copy is remade at once, not when the GM next pauses. So it is when a
  // token carrying a light moves, is hidden or shown (read only while one carries a light; fogKey holds them).
  const carriesLight = hosting && !!map && lit(map.fog) && carriedOf(map.fog.light).size > 0
  const carriedAt = useLiveQuery(async () => (carriesLight && map ? JSON.stringify(carriedLights(map, map.fog?.light, await db.pins.where({ mapId: map.id }).toArray())) : ''), [carriesLight, map])
  useEffect(() => {
    if (!hosting || !map?.fog?.on) return
    let gone = false
    let timer: ReturnType<typeof setTimeout> | undefined
    void fogKey(map).then((key) => {
      if (gone || (map.fog?.imageId && map.fog.renderedFrom === key)) return
      timer = setTimeout(() => void renderPlayerFog(map.id).catch(() => {}), LIVE_FOG_DELAY)
    })
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [map, hosting, carriedAt])

  // Fog switched on or off (or the first GM-only piece drawn) since it went up: what's shown follows to the picture players get now.
  const want = map ? playersCopyId(map) : undefined
  useEffect(() => {
    if (!showingId || !want || want === shownAsset) return
    void db.worlds
      .where('id')
      .equals(world.id)
      .modify((w) => {
        if (w.showing?.id !== showingId) return
        w.showing = { ...w.showing, assetId: want }
        w.handouts = (w.handouts ?? []).filter((h) => h.id === showingId || !(h.kind === 'image' && h.assetId === want)).map((h) => (h.id === showingId ? { ...h, assetId: want } : h))
      })
      .then(() => schedule(200))
  }, [world.id, showingId, shownAsset, want])

  // Who plays whom (approved claims) and who has joined, as the cloud last said: the players of a
  // character's token may move it. Offline, or before the cloud answers, no one but the GM may.
  const { owners, members, reload: askWhoPlays } = useCharacterOwners(cloud ? world : undefined)
  const playersKey = JSON.stringify([...playersOf([...owners].map(([entityId, o]) => ({ entityId, userId: o.userId, pending: o.pending })))].sort())
  const players = useMemo(() => new Map<string, string[]>(JSON.parse(playersKey)), [playersKey])
  // Characters players have claimed, named on the live link even while their pages are GM only (as
  // the turn order names them: TableHost): as the cloud said, else as this device last heard.
  const claimedKey = players.size ? [...players.keys()].sort().join(',') : [...claimedCharacters(world.id)].sort().join(',')
  const claimed = useMemo(() => new Set(claimedKey ? claimedKey.split(',') : []), [claimedKey])
  // The GM's switches, as players' apps need them: they go with every list of pins, and so does whether
  // the map is in Each their own (src/ownView.ts; never in a worldbuilding world, where Party's view
  // isn't worked out either).
  const tokenRules = world.gmScreen?.tokenRules
  const campaigns = useLiveQuery(() => db.campaigns.where({ worldId: world.id }).count(), [world.id])
  const building = campaigns === undefined || isBuilding(world, campaigns)
  const rulesKey = JSON.stringify(rulesOut(tokenRules, eachHere(map, building)))
  // What the referee reads when a player's try arrives (kept fresh without opening the rooms again).
  const now = useRef({ players, claimed, members, tokenRules, shownTo: showing?.to, showingId, askWhoPlays, asked: 0, map, building })
  useEffect(() => {
    now.current = { ...now.current, players, claimed, members, tokenRules, shownTo: showing?.to, showingId, askWhoPlays, map, building }
  })
  // Who plays whom is asked again each time a map goes up (a claim approved, or a player who joined,
  // since the last time), and every minute while it's up, so they can move their token without a reload.
  const askedFor = useRef(showingId)
  useEffect(() => {
    if (!cloud || !showingId || !hosting) return
    if (askedFor.current !== showingId) {
      askedFor.current = showingId
      void askWhoPlays()
    }
    const again = setInterval(() => void now.current.askWhoPlays(), WHO_PLAYS_EVERY)
    return () => clearInterval(again)
  }, [cloud, showingId, hosting, askWhoPlays])

  // What the last few copies were painted from (made in this window or another of this device), to know which part the next one changes.
  const copies = useRef<Copy[]>([])
  const host = useRef<ReturnType<typeof hostLiveMap>>(undefined)
  // Each their own (src/ownView.ts): what each character has seen goes out as it changes (ownSender),
  // the latest kept here for a host opened later.
  const own = useRef<ReturnType<typeof ownSender>>(undefined)
  const ownLatest = useRef<{ key: string; asset: string; show: string }>(undefined)
  useEffect(() => {
    if (!cloud || !mapId || !hosting) return
    let sentWhole = 0
    let sentVersion = 0
    let waiting: ReturnType<typeof setTimeout> | undefined
    // Closed (the map taken down, or another shown): a judgement still under way writes and says nothing.
    let closed = false
    const pinsNow = async () => pinsForPlayers(await db.maps.get(mapId), now.current.players, now.current.claimed, await liveMore(world.id, fightFrom))
    const rulesNow = (m: WorldMap | undefined) => rulesOut(now.current.tokenRules, eachHere(m, now.current.building))
    // The doors the GM opened or shut that players see a badge for (they go with every list of pins).
    const doorsNow = async () => doorsForPlayers(await db.maps.get(mapId))
    const sendWhole = async () => {
      sentWhole = Date.now()
      // (never one with a layer on it that is GM only since, or without a roof: src/pictureSettle.ts)
      if (!(await readyForPlayers(mapId))) return
      const m = await db.maps.get(mapId)
      const id = m && playersCopyId(m)
      const asset = id ? await db.assets.get(id) : undefined
      if (!asset) return
      const bitmap = await createImageBitmap(asset.blob)
      try {
        const piece = cutPiece(bitmap, bitmap.width, bitmap.height, [0, 0, bitmap.width, bitmap.height])
        if (piece) await host.current?.send({ asset: asset.id, v: versionOf(asset), prev: 0, ...piece, whole: true, pins: await pinsNow(), rules: rulesNow(m), doors: await doorsNow() })
      } finally {
        bitmap.close()
      }
    }
    const h = hostLiveMap(world.id, async (askedFor, have) => {
      const m = await db.maps.get(mapId)
      const id = m && playersCopyId(m)
      // Another picture: they get the one shown now with the world, like anything else shown.
      if (!id || id !== askedFor) return
      // (and what each character has seen, once more, for an app that has just opened or woken)
      sayOwn.again()
      const v = versionOf(await db.assets.get(id))
      if (have >= v) return void h.send({ asset: id, v, pins: await pinsNow(), rules: rulesNow(m), doors: await doorsNow() })
      // Behind: the whole picture, small. Several players asking at once get one answer between them.
      // (One that asked a moment before the last answer went out has it already: everyone hears each answer.)
      if (waiting || (v === sentVersion && Date.now() - sentWhole < 1500)) return
      waiting = setTimeout(() => {
        waiting = undefined
        sentVersion = v
        void sendWhole().catch(() => {})
      }, Math.max(0, sentWhole + WHOLE_EVERY - Date.now()))
    }, (move) => void referee(move).catch(() => {}), {
      member: (uid) => now.current.members.has(uid),
      // Someone this app hasn't heard of (a player who joined since?): not answered and not counted, but
      // the cloud is asked again (at most once a minute), for their next try.
      stranger: () => {
        if (Date.now() - now.current.asked < WHO_PLAYS_EVERY) return
        now.current.asked = Date.now()
        void now.current.askWhoPlays()
      },
    })
    // A player's try at moving their own token: this app keeps the map live, so it judges it
    // (src/tokenMoves.ts). Realtime can't prove who sent it: the user id is only what the sender's app
    // says, so a player's app could put another player's on. Who may move the token is worked out
    // here (never taken from the try or the pin), and the GM sees every move and can drag it back.
    const referee = async (move: TokenMove) => {
      const r = now.current
      const shown = r.showingId
      // Judged on everything as this device has it now (src/tableReferee.ts, the master screen's referee
      // too): the fight players are told about (the live session's only, and none while its Lectern shares
      // nothing or the curtain is down, as tableStateFor sends it), the walls as players get the map, and
      // the tokens the GM lent out as the GM's own world says now (never from the try).
      const { verdict, pin, map: m } = await judgeTry({ worldId: world.id, mapId, move, rules: r.tokenRules, fightFrom, held: r.map, players: r.players, claimed: r.claimed, members: r.members, shownTo: r.shownTo })
      // (taken down, or another showing, while it was being judged: nothing more)
      const gone = () => closed || now.current.showingId !== shown
      if (!verdict.ok) return gone() ? undefined : void h.no(move.n, verdict.why)
      // Already standing there: the pins go out again, so their app knows it's done.
      if (sameSpot(pin!.position, verdict.at, 1e-6)) {
        const id = m && playersCopyId(m)
        if (!id) return
        const v = versionOf(await db.assets.get(id))
        const pins = await pinsNow()
        const doors = await doorsNow()
        if (!gone()) void h.send({ asset: id, v, pins, rules: rulesNow(m), doors })
        return
      }
      if (gone()) return
      // An ordinary move, as the GM's own drag makes it: the next "map" carries it to every screen. (On a
      // Party's view map a lent foe that no character sees there goes out of sight in the same write.)
      await moveToken(mapId, pin!, verdict.at)
      // Only part of the way: the pins go out now (when the players' picture is known here; else with
      // the next "map"), then their app is told why it stopped there.
      if (verdict.stopped) {
        const id = m && playersCopyId(m)
        if (id) {
          const v = versionOf(await db.assets.get(id))
          const pins = await pinsNow()
          const doors = await doorsNow()
          if (gone()) return
          await h.send({ asset: id, v, pins, rules: rulesNow(await db.maps.get(mapId)), doors })
        }
        if (!gone()) void h.stopped(move.n, verdict.stopped)
      }
    }
    host.current = h
    const sayOwn = ownSender((part) => h.own(part), newId)
    own.current = sayOwn
    const latest = ownLatest.current
    if (latest && latest.key !== 'off') sayOwn.set(JSON.parse(latest.key), latest.key, { asset: latest.asset, show: latest.show })
    // A new players' copy: the part that changed goes to players at once, with the pins.
    const sendCopy = (r: FogRenderedElsewhere, source: CanvasImageSource, width: number, height: number) => {
      // Only when the copy before this one is one whose shapes are remembered here (another device may have made one since).
      const before = copies.current.find((c) => c.mapId === mapId && c.base === r.base && c.version === r.prev)?.shapes
      copies.current = withCopy(copies.current, { mapId, version: r.version, shapes: r.shapes, base: r.base })
      // The piece is cut now, while the copy is in hand; without the shapes it was last made from (or
      // with a new map picture under it), all of it counts as changed.
      const box = before ? changedBox(before, r.shapes, width, height, r.scale) : undefined
      // Nearly all of it changed: all of it is sent, so nothing heard before has to be kept under it.
      const px = box && (box[2] - box[0]) * (box[3] - box[1]) <= 0.9 * width * height ? box : undefined
      const piece = cutPiece(source, width, height, px ?? [0, 0, width, height])
      void (async () => {
        const ok = piece && (await h.send({ asset: r.imageId, v: r.version, prev: px ? r.prev : 0, ...piece, whole: !px || undefined, pins: await pinsNow(), rules: rulesNow(await db.maps.get(mapId)), doors: await doorsNow() }))
        // A soft piece (or none that arrived) is put right by the copy itself, so that goes up now.
        if (!ok || piece?.soft) schedule(200)
      })()
    }
    const stop = onPlayerFogRendered((r) => {
      if (r.mapId === mapId) sendCopy(r, r.canvas, r.canvas.width, r.canvas.height)
    })
    // One made in another window of this device (a fog tool there, Party's view worked out there, a
    // light that moved): read from the database, as long as it is still the newest.
    const stopElsewhere = onPlayerFogRenderedElsewhere((r) => {
      if (r.mapId !== mapId) return
      void (async () => {
        const asset = await db.assets.get(r.imageId)
        if (closed || !asset || versionOf(asset) !== r.version) return
        const bitmap = await createImageBitmap(asset.blob)
        try {
          if (!closed) sendCopy(r, bitmap, bitmap.width, bitmap.height)
        } finally {
          bitmap.close()
        }
      })().catch(() => {})
    })
    return () => {
      closed = true
      stop()
      stopElsewhere()
      clearTimeout(waiting)
      // (nothing is said to players' apps: what they heard belongs to this showing, and whether the map is
      // in Each their own goes with every list of pins, from whichever device keeps it live next)
      sayOwn.stop()
      own.current = undefined
      h.close()
      host.current = undefined
    }
  }, [cloud, mapId, world.id, hosting, fightFrom])

  // A copy made elsewhere (before the map went up, or in another tab): if it's up to date, the shapes it was made from are the ones on the map.
  useEffect(() => {
    const imageId = map?.fog?.on ? map.fog.imageId : undefined
    if (!map?.fog || !imageId) return
    let gone = false
    void Promise.all([fogKey(map), db.assets.get(imageId)]).then(([key, asset]) => {
      const version = versionOf(asset)
      if (gone || map.fog?.renderedFrom !== key || copies.current.some((c) => c.mapId === map.id && c.version >= version)) return
      copies.current = withCopy(copies.current, { mapId: map.id, version, shapes: map.fog.shapes, base: key.slice(0, key.lastIndexOf(':')) })
    })
    return () => {
      gone = true
    }
  }, [map])

  // A pin revealed, hidden, moved or renamed reaches players' screens at once too (a token a player
  // moved among them), and so does a change to who may move a token (a claim, a loan) or to the GM's
  // rules for it, and a hit point or a fight that changes a foe's health word or a character's hit
  // points (the session and the world are read here, so a change to them is looked at again; only a
  // change to what players would get is sent), and a door opened or shut that changes the badges they see
  // (on a dark map, a light put down, moved or taken away, or the party marker carrying a light moving,
  // since only doors players see lit get a badge: the map and its pins are read here).
  const liveId = useLiveSession(world.id)
  const wrote = useWritesTo(LIVE_PIN_TABLES, hosting)
  const pins = useLiveQuery(
    async () =>
      // (not before it is known whether this is a worldbuilding world: the rules say whether the map is in Each their own)
      // (looked at again when the session this tab is live with changes: liveId)
      cloud && hosting && map && campaigns !== undefined ? JSON.stringify({ pins: await pinsForPlayers(map, players, claimed, await liveMore(world.id, fightFrom)), rules: JSON.parse(rulesKey), doors: await doorsForPlayers(map) }) : '',
    [cloud, hosting, map, players, claimed, rulesKey, liveId, world.id, campaigns, fightFrom, wrote],
  )
  useEffect(() => {
    if (!pins || !map) return
    const t = setTimeout(async () => {
      const id = playersCopyId(map)
      if (id) void host.current?.send({ asset: id, v: versionOf(await db.assets.get(id)), ...JSON.parse(pins) })
    }, 200)
    return () => clearTimeout(t)
    // Only when the list players would see changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins])

  // Each their own (src/ownView.ts): who has seen what of the uncovered map, who plays each character,
  // and who sees each foe now, worked out from exactly the pins players get (so every pin id in it is
  // one they have) and the sight kept on this device. Nothing in a worldbuilding world.
  const ownWant = useLiveQuery(async () => {
    if (!pins || !map || !eachHere(map, building)) return 'off'
    const out = await ownForPlayers(map, (JSON.parse(pins) as { pins: LivePin[] }).pins, players)
    return out ? JSON.stringify(out) : 'off'
  }, [pins, map, building, players])
  useEffect(() => {
    if (!ownWant || !want || !showingId) return
    ownLatest.current = { key: ownWant, asset: want, show: showingId }
    own.current?.set(ownWant === 'off' ? undefined : JSON.parse(ownWant), ownWant, { asset: want, show: showingId })
  }, [ownWant, want, showingId])
  return null
}

// ---------- on players' screens ----------

/** A stored picture once the browser has read it: its address, size and version. The one before stays up until the next is ready. */
export function useLoadedPicture(asset: Asset | undefined) {
  const [loaded, setLoaded] = useState<{ id: string; file: Asset; url: string; version: number; size: [number, number] }>()
  const urls = useRef(new Set<string>())
  useEffect(() => {
    if (!asset) return
    let gone = false
    const made = urls.current
    const url = URL.createObjectURL(asset.blob)
    const drop = (u: string) => {
      URL.revokeObjectURL(u)
      made.delete(u)
    }
    made.add(url)
    const img = new Image()
    img.onload = () => {
      if (gone) return drop(url)
      setLoaded((was) => {
        // The address before is let go once the new picture has had time to take its place.
        if (was && was.url !== url) setTimeout(() => drop(was.url), 3000)
        return { id: asset.id, file: asset, url, version: versionOf(asset), size: [img.naturalHeight, img.naturalWidth] }
      })
    }
    img.onerror = () => drop(url)
    img.src = url
    return () => {
      gone = true
    }
  }, [asset])
  // Leaving the screen lets them all go.
  useEffect(() => {
    const made = urls.current
    return () => made.forEach((u) => URL.revokeObjectURL(u))
  }, [])
  return asset && loaded?.id === asset.id ? loaded : undefined
}

/** The height and width of a picture given as an address (a piece sent live), once read. */
function useImageSize(url: string | undefined) {
  const [size, setSize] = useState<{ url: string; size: [number, number] }>()
  useEffect(() => {
    if (!url) return
    const img = new Image()
    img.onload = () => setSize({ url, size: [img.naturalHeight, img.naturalWidth] })
    img.src = url
  }, [url])
  return size && size.url === url ? size.size : undefined
}

const EMPTY: MapPatch[] = []

/** When a phone asks the GM's app again for what each character has seen, when the map is in Each their own and nothing came for this showing. */
const OWN_ASK_AFTER = [2000, 6000]

/**
 * A shown map as players see it: their copy of the picture with the pins they may see. On a phone
 * it can be dragged and pinched; `big` (the players' TV screen) keeps the whole map in view.
 * On the GM's own device (a TV window, the player preview) the picture is the players' copy as the
 * map stands now, never the GM's. On a joined player's device it's the copy the server sent, with
 * the pieces heard live laid over it until the synced copy catches up.
 */
export function LiveMap({ showing, worldId, big, play }: { showing: Showing; worldId: string; big?: boolean; /** The full-screen map on a player's own device: it fills its box, and their own tokens move (src/liveMapPlay.tsx). */ play?: boolean }) {
  const world = useLiveQuery(async () => (await db.worlds.get(worldId)) ?? null, [worldId])
  const memberOf = world?.shared?.memberOf
  const own = !!world && !world.shared
  const map = useShownMap(worldId, showing)
  // Where tokens stand on it and how big they are (none: a map this device doesn't have).
  const ground = useMemo(() => (map ? tokenGround(map) : undefined), [map])
  const assetId = world === undefined || map === undefined ? undefined : own && map ? playersCopyId(map) : showing.assetId
  const asset = useLiveQuery(
    async () =>
      (assetId &&
        (await db.assets.get(assetId).catch(() => {
          void askIfPicturesKept()
          return undefined
        }))) ||
      null,
    [assetId],
  )
  const cantKeep = useCantKeepPictures()
  const picture = useLoadedPicture(asset && asset.id === assetId ? asset : undefined)
  const gmAsset = memberOf && showing.assetId ? gmIdOf(showing.assetId) : undefined
  const live = useLiveMap(memberOf, gmAsset)
  const { use, at, gap } = usablePatches(live?.patches ?? EMPTY, picture?.version ?? 0)
  // (on the GM's own device, a table screen say, a claimed character is named as the live link names it,
  // and a foe's health word comes from the fight the table screen follows, as players are told of it)
  const liveId = useLiveSession(worldId)
  const ownPins = useLiveQuery(async () => {
    const session = own ? await ownTableSession(worldId, liveId) : undefined
    const fight = own ? fightPlayersSee(session, await db.worlds.get(worldId)) : undefined
    return pinsForPlayers(map, undefined, own ? claimedCharacters(worldId) : undefined, { fight, showNames: !!session && !session.lectern?.share?.hideNames })
  }, [map, own, worldId, liveId])
  const livePins = live?.pins
  const allPins = useMemo(() => livePins ?? ownPins ?? [], [livePins, ownPins])
  // Before the picture itself has arrived (a slow connection), the whole of it sent live will do.
  const wholeSize = useImageSize(!map && !picture ? use.find((p) => p.whole)?.url : undefined)
  const size: [number, number] | undefined = map ? [map.height, map.width] : (picture?.size ?? wholeSize)
  // Badges for the doors the GM opened or shut (src/mapDoors.ts): as the GM's app sent them on a player's
  // device (only those inside the picture), the same sum on the GM's own (a TV, the table screen, the preview).
  const liveDoors = live?.doors
  const sizeKey = size ? `${size[0]},${size[1]}` : ''
  // (on a dark map, only the doors players see lit: the map and its pins are read here, so a light or the party moving counts)
  const ownDoors = useLiveQuery(async () => (own && map ? doorsForPlayers(map) : []), [own, map])
  const allDoors = useMemo(() => {
    if (!sizeKey) return []
    if (memberOf) return readDoors(liveDoors, sizeKey.split(',').map(Number) as [number, number])
    return ownDoors ?? []
  }, [memberOf, liveDoors, sizeKey, ownDoors])
  // Each their own (src/ownView.ts), on a joined player's own screen (never a TV): what the GM's app
  // said each character has seen, for this showing; covered, what others saw and their own character
  // didn't, and nothing on it drawn but the characters and allies (and the table's own marks). With no
  // character of their own on the map, they see what the party has seen.
  const { user } = useAuthSession()
  const uid = memberOf ? (user?.id ?? world?.shared?.me) : undefined
  const heard = memberOf && !big && size && live?.own?.show === showing.id && latticeFits(live.own.lat, size) ? live.own : undefined
  const claims = world?.shared?.claims
  const plays = useMemo(() => playsOf({ claims }, uid), [claims, uid])
  const mineKey = heard ? eyesOfPlayer(allPins, { uid, plays }, heard.by).join('\n') : ''
  const cover = useMemo(() => coverFor(heard, mineKey ? mineKey.split('\n') : []), [heard, mineKey])
  const seen = useMemo(() => seenOnPhone(heard, allPins, allDoors, mineKey ? mineKey.split('\n') : [], cover, uid), [heard, allPins, allDoors, mineKey, cover, uid])
  const pins = seen.pins
  const doors = seen.doors
  const isNow = world?.showing?.id === showing.id
  // Spell shapes and pings on this map: from the live table on a player's device, from the GM's other
  // windows on the GM's (the table screen is a window of its own). Only for a map this device knows.
  const room = useTable(memberOf)
  const windows = useMarksFromOtherWindows(worldId, own)
  const gmMap = map ? gmIdOf(map.id) : undefined
  const marks = memberOf ? room : windows
  const shapes = gmMap ? marks.shapes.filter((x) => x.mapId === gmMap) : []
  const pings = gmMap ? marks.pings.filter((x) => x.mapId === gmMap) : []
  // Whose turn it is, for the ring round their token: from the turn order players get (the GM's app
  // sends it, or on the GM's device the same filter).
  const ownFight = useOwnTable(world ?? ({ id: worldId, shared: { memberOf: '' } } as unknown as World))
  const combat = memberOf ? room.table?.combat : ownFight?.combat
  // Lines drawn and rulers on this map (src/tableMarks.ts), each in the colour this device works out for
  // whoever made it; players' hidden while the GM has "Players can draw" off (heard with the map, or on the GM's
  // own device from the world).
  // Only the drawings layer hears the drawings themselves (StoreDrawings: the live table's on a player's
  // device, the GM's other windows' on the GM's), so a line being drawn doesn't redraw this whole map.
  const noDraw = own ? !!world?.gmScreen?.tokenRules?.noDraw : !!live?.rules?.noDraw
  const me = memberOf ? world?.shared?.me : undefined
  const markTokens = useMemo<MarkToken[]>(
    () => (livePins ?? ownPins ?? []).flatMap((p) => (p.token ? [{ side: p.token.side, color: p.color, label: p.label, entityId: p.entityId }] : [])),
    [livePins, ownPins],
  )
  const drawn = useMemo<DrawnOn | undefined>(() => {
    if (!gmMap || !map) return undefined
    return { source: memberOf ?? windowsKey(worldId), mapId: gmMap, noDraw, me, tokens: markTokens, words: (points: readonly Point[]) => rulerWords(map, points) }
  }, [gmMap, map, markTokens, noDraw, me, memberOf, worldId])

  // Joining the GM's room (the app opening, the phone waking) and a missing piece each say which version this device has.
  const have = useRef(at)
  useEffect(() => {
    have.current = at
  }, [at])
  // Not before this device's own copy has been read (or has had a moment to be), so a copy that's already here isn't asked for.
  const [waited, setWaited] = useState<string>()
  useEffect(() => {
    const t = setTimeout(() => setWaited(showing.id), 1500)
    return () => clearTimeout(t)
  }, [showing.id])
  const ready = !!picture || waited === showing.id
  useEffect(() => {
    if (!memberOf || !gmAsset || !isNow || !ready) return
    return onTableJoined(memberOf, () => void askForMap(memberOf, gmAsset, have.current))
  }, [memberOf, gmAsset, isNow, ready])
  useEffect(() => {
    if (!memberOf || !gmAsset || !gap) return
    void askForMap(memberOf, gmAsset, have.current)
    const again = setInterval(() => void askForMap(memberOf, gmAsset, have.current), 4000)
    return () => clearInterval(again)
  }, [memberOf, gmAsset, gap])
  // Each their own (src/ownView.ts): the map is in it, as the last list of pins said, and nothing was
  // heard for this showing yet (opened late, a lost message, a device that has just taken over keeping
  // the map live still working the sight out): the party's view meanwhile, and the GM's app is asked
  // again, a little later and once more after that.
  const ownMissing = !!memberOf && !big && !!gmAsset && isNow && !!live?.rules?.each && live.own?.show !== showing.id
  useEffect(() => {
    if (!ownMissing || !memberOf || !gmAsset) return
    const asks = OWN_ASK_AFTER.map((ms) => setTimeout(() => void askForMap(memberOf, gmAsset, have.current), ms))
    return () => asks.forEach(clearTimeout)
  }, [ownMissing, memberOf, gmAsset])
  // A soft piece is up: once the GM's app says the cloud has changed, the sharp copy is fetched straight away.
  const soft = use.some((p) => p.soft)
  useEffect(() => {
    if (!memberOf || !soft) return
    let asked = 0
    return onWorldChanged(memberOf, () => {
      if (Date.now() - asked < 5000) return
      asked = Date.now()
      refreshJoinedWorldNow(memberOf)
    })
  }, [memberOf, soft])

  // A picture that never arrives says so, rather than "Loading" forever.
  const [slow, setSlow] = useState<string>()
  const waiting = !size || (!picture && !use.length)
  useEffect(() => {
    if (!waiting) return
    const t = setTimeout(() => setSlow(showing.id), 8000)
    return () => clearTimeout(t)
  }, [waiting, showing.id])
  if (waiting) return <p className="muted">{cantKeep ? CANT_KEEP_PICTURES : slow === showing.id ? 'This map hasn’t reached this device. Ask your GM to show it again.' : 'Loading the map…'}</p>
  const canOpen = !!map && (own || map.visibility === 'players')
  const view = (more: { play?: TokenPlay; fill?: boolean; catcher?: PlayTools['catcher']; onTapMap?: PlayTools['onTapMap']; extra?: PlayTools['extra'] } = {}) => (
    <Suspense fallback={<p className="muted">Loading the map…</p>}>
      <LiveMapView url={picture?.url} file={picture?.file} size={size} patches={use} pins={pins} doors={doors} cover={cover} big={big} title={showing.title} grid={map?.grid?.lines && (!map.drawing || !!underlayOf(map)) ? map.grid : undefined} shapes={shapes} pings={pings} combat={combat} memberOf={memberOf} ground={ground} hexMap={map?.hexes ? map : undefined} drawn={drawn} fillSeen={!!big && !!world?.screen?.fillMap && (!own || !!map?.fog?.on)} extra={big && own && map ? <Suspense fallback={null}><Flames map={map} forTable /></Suspense> : undefined} {...more} />
    </Suspense>
  )
  // Full screen on a player's own phone: their own tokens move (never on the TV, nor the GM's preview).
  // (which "own" message this screen goes by, if any: for the tests, which wait for a message to be heard)
  const ownMark = heard ? heard.id : undefined
  if (play)
    return (
      <div className="live-map-wrap fill" data-own={ownMark}>
        {memberOf && world && !big ? (
          <PlayableMap world={world} pins={pins} rules={live?.rules} combat={combat} square={ground?.width ?? 0} ground={ground} draw={gmMap && map && drawn ? { mapId: gmMap, size: [map.height, map.width], tokens: markTokens } : undefined}>
            {(moves, tools) => view({ play: moves, fill: true, ...tools })}
          </PlayableMap>
        ) : (
          view({ fill: true })
        )}
      </div>
    )
  return (
    <div className={`live-map-wrap ${big ? 'big' : ''}`} data-own={ownMark}>
      {view()}
      {!big && (
        <p className="live-map-foot muted small">
          {isNow ? 'Live: it changes as your GM uncovers the map. ' : ''}Drag to move about, pinch or use + and − to zoom{pins.length > 1 ? ' in for more names' : ''}.
          {canOpen && (
            <>
              {' '}
              <Link to={`${worldPath(worldId)}/maps/${map.id}`}>Open the map</Link>
            </>
          )}
        </p>
      )}
    </div>
  )
}
