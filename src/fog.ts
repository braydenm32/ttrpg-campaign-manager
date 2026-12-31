import { db, newId, type Asset, type FogShape, type MapFog, type Pin, type WorldMap } from './db'
import { freshRow, withFresh } from './keptFiles'
import { underlayOf } from './mapDrawing'
import { doorsText } from './mapDoors'
import { isLightColour } from './lightColour'
import { lookColour } from './looks'
import { allLights, carriedLights, carriedOf, FLAME_EDGES, flameOver, lightKey, lit, paintDark, paintGrey, paintTint, TINT_DEEPENS, wavering } from './mapLight'
import { darkPatches, listedFoes, partyView } from './mapSight'
import { wallsOf } from './mapWalls'
import { eyesNow } from './partyEyes'
import { noteClaimHere } from './liveHost'
import { readyForFog } from './pictureSettle'
import { saveFailed } from './undo'

/**
 * Fog of war. The GM uncovers parts of a map as the party explores. Players never get the clean map
 * image: the GM's device paints the fog onto a copy of the picture and that copy is what's shared,
 * so a covered room can't be found by opening the file. Pins under the fog are held back on the
 * server too (public.fog_point_revealed in supabase/migrations, which mirrors pointRevealed, src/fogReveal.ts).
 */

/** Largest side of the players' picture, in pixels; bigger maps are scaled down to keep uploads small. */
const PLAYER_IMAGE_MAX = 4096
/** Largest side of the GM's fog overlay. It only needs to look right on screen. */
const OVERLAY_MAX = 2048
export const FOG_COLOR = '#0d0d12'

// (whether players get a pin under the fog: the sums alone, in src/fogReveal.ts, so the light's sums can ask too)
export { pinRevealed, pointRevealed } from './fogReveal'

export const rectShape = (a: [number, number], b: [number, number], mode: FogShape['mode']): FogShape => ({
  id: newId(),
  mode,
  points: [
    [a[0], a[1]],
    [a[0], b[1]],
    [b[0], b[1]],
    [b[0], a[1]],
  ],
})

export const circleShape = (c: [number, number], r: number, mode: FogShape['mode']): FogShape => ({
  id: newId(),
  mode,
  points: Array.from({ length: 28 }, (_, i) => {
    const t = (i / 28) * Math.PI * 2
    return [c[0] + Math.sin(t) * r, c[1] + Math.cos(t) * r] as [number, number]
  }),
})

/** Paints the fog onto a canvas the size of the map (scaled), black where covered. */
function paintFog(ctx: CanvasRenderingContext2D, map: WorldMap, shapes: FogShape[], scale: number) {
  const { width: w, height: h } = ctx.canvas
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = FOG_COLOR
  ctx.fillRect(0, 0, w, h)
  for (const s of shapes) {
    if (s.points.length < 3) continue
    ctx.globalCompositeOperation = s.mode === 'reveal' ? 'destination-out' : 'source-over'
    ctx.beginPath()
    s.points.forEach(([y, x], i) => {
      // Map coordinates count up from the bottom; the canvas counts down from the top.
      const px = x * scale
      const py = (map.height - y) * scale
      if (i) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
    })
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

function canvasFor(map: WorldMap, max: number) {
  const scale = Math.min(1, max / Math.max(map.width, map.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(map.width * scale))
  canvas.height = Math.max(1, Math.round(map.height * scale))
  return { canvas, ctx: canvas.getContext('2d')!, scale }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t draw the fog'))), type, quality))

/** The GM's overlay: the fog alone, as a picture to lay over the map. */
export async function fogOverlay(map: WorldMap, shapes: FogShape[]) {
  const { canvas, ctx, scale } = canvasFor(map, OVERLAY_MAX)
  paintFog(ctx, map, shapes, scale)
  return toBlob(canvas, 'image/png')
}

function loadImage(blob: Blob) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Couldn’t read the map image'))
    img.src = url
  })
}

/** The map picture players get before any fog: a drawn map with secrets has one of its own, without them. */
export const playersImageId = (map: WorldMap) => map.playerImageId ?? map.imageId

/** Where the party marker stands on a map (a map point), for the light the party carries. */
async function partyAt(mapId: string, pins?: Pin[]) {
  // a party marker players can't see carries no light either (its light would show where it is)
  return partyOf(pins ?? (await db.pins.where({ mapId }).toArray()))
}
const partyOf = (pins: Pin[]) => pins.find((p) => p.party && p.position && p.visibility === 'players')?.position

/**
 * The lights the map's tokens carry that reach players (carriedLights in src/mapLight.ts: only tokens
 * players get now, so a hidden token, a foe out of sight or a token under the fog carries none), in
 * picture pixels. The pins are read only when a token carries something (`pins`: as already read, else
 * read here). `counts`: which carriers count instead (the party's sight, src/sightNow.ts).
 */
async function carriedOn(map: WorldMap, pins?: Pin[], counts?: Parameters<typeof carriedLights>[3]) {
  if (!lit(map.fog) || !carriedOf(map.fog.light).size) return []
  return carriedLights(map, map.fog.light, pins ?? (await db.pins.where({ mapId: map.id }).toArray()), counts)
}

/** A short fingerprint of some text. */
const hashOf = (s: string) => {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return String(h)
}

/**
 * The party's eyes that see in the dark, on a dark map in Party's view (src/mapSight.ts): the players'
 * picture shows the map dim round them. None otherwise.
 */
async function seeInTheDark(map: WorldMap) {
  if (!lit(map.fog) || map.fog.light.level !== 'dark' || !partyView(map)) return []
  return (await eyesNow(map)).filter((e) => e.dark > 0)
}

/**
 * What the players' picture depends on; when this changes it has to be made again. The fog shapes
 * come last (a live map sends only what they changed), with what the party sees in the dark (only
 * where that changed, too); the light is part of the picture before them.
 */
export async function fogKey(map: WorldMap) {
  const id = playersImageId(map)
  const base = await db.assets.get(id)
  const dark = await seeInTheDark(map)
  const shapes = JSON.stringify(map.fog?.shapes ?? []) + (dark.length ? JSON.stringify(dark.map((e) => [e.x, e.y, e.dark])) : '')
  let h = 0
  for (let i = 0; i < shapes.length; i++) h = (h * 31 + shapes.charCodeAt(i)) | 0
  // (doors stop light or let it through: a map with none, none set by the GM and none drawn open keeps the key it had)
  // (and the lights tokens carry: where each carrier stands, so the picture is made again as it moves)
  const light = lit(map.fog) ? lightKey(map.fog.light, map.fog.light.party ? await partyAt(map.id) : undefined, hashOf(JSON.stringify(map.fog.walls ?? []) + doorsText(map.fog, map.drawing)), await carriedOn(map)) : ''
  return `${id}:${base?.updatedAt ?? base?.createdAt ?? 0}:${base?.size ?? 0}${light}:${h}`
}

/**
 * What light needs to know about a lit map, in picture pixels: the walls it stops at (wallsOf) and
 * every light on it. Torches and braziers drawn on the map give light unless they're GM only, and a
 * token carries its light ("Carries" on its card) only while players get it. The players' picture is
 * painted with it, the GM's see-through dark too, the door badges players get on a dark map go by it
 * (doorsForPlayers in src/cloud/livePins.ts), and so does what the party sees on a dark map in Party's
 * view (src/sightNow.ts). (`load`: the art library, for checking without a page.) `dim` (unless
 * `withDim` is false): on a dark map in Party's view, where the party sees in the dark, shown as dim as
 * the dim level shows it (paintDark). `pins`: the map's pins when they are to hand (the sight passes the
 * very pins it is worked out for), else read here; `counts`: which tokens' carried lights count, when not
 * those players get now (the sight's own rule, src/sightNow.ts).
 */
export async function lightOn(map: WorldMap, load?: Parameters<typeof wallsOf>[1], withDim = true, pins?: Pin[], counts?: Parameters<typeof carriedLights>[3]) {
  if (!lit(map.fog)) return undefined
  // (the party marker and the carriers first: read inside a live query, they are watched)
  const party = map.fog.light.party ? await partyAt(map.id, pins) : undefined
  const carried = await carriedOn(map, pins, counts)
  const eyes = withDim ? await seeInTheDark(map) : []
  const { walls, pieces } = await wallsOf(map, load)
  return { level: map.fog.light.level as 'dim' | 'dark', walls, lights: allLights(map, map.fog.light, party, pieces, carried), dim: darkPatches(eyes, walls) }
}

/** A light's colour as a canvas takes it (#rrggbb): the look's variable for a named one, a colour of the GM's own as it is. */
export const lightInk = (c: string) => (isLightColour(c) ? lookColour(`--light-${c}`) : c)

type Light = NonNullable<Awaited<ReturnType<typeof lightOn>>>

/** The tint coloured lights give a map's picture (paintTint), and the grey where someone sees only in the dark (paintGrey), each on a canvas of its own; neither when there is none. */
function coloursOf(map: WorldMap, on: Light, max: number): { tint?: HTMLCanvasElement; grey?: HTMLCanvasElement } {
  const made = (want: boolean, paint: (ctx: CanvasRenderingContext2D, scale: number) => boolean) => {
    if (!want) return undefined
    const { canvas, ctx, scale } = canvasFor(map, max)
    return paint(ctx, scale) ? canvas : undefined
  }
  const tint = made(on.lights.some((l) => l.colour), (ctx, scale) => paintTint(ctx, on.lights, on.walls, scale, lightInk))
  const grey = made(on.level === 'dark' && on.dim.length > 0, (ctx, scale) => paintGrey(ctx, on.level, on.lights, on.walls, scale, on.dim))
  return { ...(tint ? { tint } : {}), ...(grey ? { grey } : {}) }
}

/**
 * The GM's view of the light, as pictures to lay over the map: the dark (lighter than the players', to
 * work under it), and the tint and the grey players' picture has (laid with the same blends by
 * src/index.css), when there is any. Undefined when the map isn't lit.
 */
export async function darkOverlay(map: WorldMap): Promise<{ dark: Blob; tint?: Blob; grey?: Blob } | undefined> {
  const on = await lightOn(map)
  if (!on) return undefined
  const { canvas, ctx, scale } = canvasFor(map, OVERLAY_MAX)
  paintDark(ctx, on.level, on.lights, on.walls, scale, 1, on.dim)
  const { tint, grey } = coloursOf(map, on, OVERLAY_MAX)
  return { dark: await toBlob(canvas, 'image/png'), ...(tint ? { tint: await toBlob(tint, 'image/png') } : {}), ...(grey ? { grey: await toBlob(grey, 'image/png') } : {}) }
}

/** Largest side of the pictures of the edges that waver: they are soft, so small is enough. */
const FLAMES_MAX = 768

/** How strongly the GM's own map lays the dark (DarkLayer in src/mapLightBar.tsx): see-through, to work under it. */
export const GM_DARK = 0.55

/**
 * The pictures of the edges that waver round the lights that flicker, to lay over a map on the GM's own
 * device (src/flames.tsx): none when no light on it flickers. Each is the difference between the dark as
 * it is painted and as it is at one moment of the flicker (wavering, flameOver in src/mapLight.ts). Made
 * from the lights players get (lightOn), so a hidden token's or a hidden party marker's never shows.
 * `forTable`: for a screen players look at, cut to the ground they have been shown (the fog taken out).
 */
export async function flameEdges(map: WorldMap, forTable: boolean): Promise<Blob[]> {
  const on = await lightOn(map)
  if (!on?.lights.some((l) => l.flicker)) return []
  const painted = (lights: Light['lights']) => {
    const { canvas, ctx, scale } = canvasFor(map, FLAMES_MAX)
    paintDark(ctx, on.level, lights, on.walls, scale, 1, on.dim)
    return { canvas, ctx, bytes: ctx.getImageData(0, 0, canvas.width, canvas.height) }
  }
  const steady = painted(on.lights)
  let fog: HTMLCanvasElement | undefined
  if (forTable) {
    const f = canvasFor(map, FLAMES_MAX)
    paintFog(f.ctx, map, map.fog?.shapes ?? [], f.scale)
    fog = f.canvas
  }
  const out: Blob[] = []
  for (let lean = 0; lean < FLAME_EDGES; lean++) {
    const { canvas, ctx, bytes } = painted(wavering(on.lights, lean))
    flameOver(steady.bytes.data, bytes.data, forTable ? 1 : GM_DARK)
    ctx.putImageData(bytes, 0, 0)
    if (fog) {
      ctx.globalCompositeOperation = 'destination-out'
      ctx.drawImage(fog, 0, 0)
    }
    out.push(await toBlob(canvas, 'image/png'))
  }
  return out
}

/** The picture players get of a map right now: the fogged copy when fog is on (nothing until it's been made), else as playersImageId. */
export const playersCopyId = (map: WorldMap) => (map.fog?.on ? map.fog.imageId : playersImageId(map))

/** Every picture of a map: the GM's, the players' copy of a drawn map with secrets, the fogged copy, and the uploaded picture it's drawn on. */
export const mapPictureIds = (m: Pick<WorldMap, 'imageId' | 'playerImageId' | 'fog' | 'drawing'>) =>
  [m.imageId, m.playerImageId, m.fog?.imageId, underlayOf(m)].filter((x): x is string => !!x)

// ---------- which device keeps a shown map live ----------
//
// While a map is on players' screens, one device makes its players' copy at once and tells players
// what changed (src/liveMap.tsx): the one where the GM pressed "Show this map (live)" or last changed the fog.
// Any other device with the world open (the GM's own second device, a co-GM's) leaves it be, so two
// never make and upload the same copy at once. Kept on this device only (never in the world), so a
// reload or a second tab here carries on.

const hostKey = (mapId: string) => `atlas.liveMapHost.${mapId}`
const hostMemory = new Map<string, number>()
const hostListeners = new Set<() => void>()
const tellHosts = () => hostListeners.forEach((l) => l())
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => e.key?.startsWith('atlas.liveMapHost.') && tellHosts())

/**
 * This device showed the map, or just changed its fog (or the master screen opened on it or moved
 * something on it): it keeps the map live from now on. The claim's time is noted too (src/liveHost.ts),
 * for the word this device's window keeping the map live says in the GM's room.
 */
export function fogChangedHere(mapId: string) {
  const now = Date.now()
  noteClaimHere(mapId, now)
  hostMemory.set(mapId, now)
  try {
    localStorage.setItem(hostKey(mapId), String(now))
  } catch {
    // Storage blocked: this tab keeps it live until it's left.
  }
  tellHosts()
}

/** When this device last showed the map or changed its fog, or undefined if it isn't the one keeping it live. */
export function fogHereSince(mapId: string): number | undefined {
  try {
    const v = Number(localStorage.getItem(hostKey(mapId)))
    if (v > 0) return v
  } catch {
    // Storage blocked: what this tab remembers.
  }
  return hostMemory.get(mapId)
}

/** The fog was changed somewhere else: that device keeps the map live now, not this one. */
export function fogChangedElsewhere(mapId: string) {
  hostMemory.delete(mapId)
  try {
    localStorage.removeItem(hostKey(mapId))
  } catch {
    // Storage blocked: nothing kept there.
  }
  tellHosts()
}

/** The fog's switch and its shapes, as a key: what LiveMapHost watches to hear a fog change from elsewhere. */
export const shapesKeyOf = (fog: Pick<MapFog, 'on' | 'shapes'> | undefined) => (fog ? `${fog.on ? 1 : 0}:${fog.shapes.map((x) => x.id).join(',')}` : '')

const wroteKey = (mapId: string) => `atlas.sightWrote.${mapId}`
const wroteMemory = new Map<string, string>()

/**
 * Party's view wrote these shapes on this device (src/partySight.ts). An automatic write claims nothing
 * (it never calls fogChangedHere), and this device's own LiveMapHost must not take it for a fog change
 * from elsewhere: it asks sightWrote first. Kept on the device, for whichever tab of it wrote.
 */
export function sightWroteHere(mapId: string, fog: Pick<MapFog, 'on' | 'shapes'>) {
  const key = hashOf(shapesKeyOf(fog))
  wroteMemory.set(mapId, key)
  try {
    localStorage.setItem(wroteKey(mapId), key)
  } catch {
    // Storage blocked: this tab remembers.
  }
}

/** Whether these are the shapes Party's view last wrote on this device for the map (see sightWroteHere). */
export function sightWrote(mapId: string, shapesKey: string) {
  let had: string | undefined
  try {
    had = localStorage.getItem(wroteKey(mapId)) ?? undefined
  } catch {
    had = wroteMemory.get(mapId)
  }
  return had === hashOf(shapesKey)
}

const DEVICE_KEY = 'atlas.deviceId'
let deviceMemory: string | undefined

/**
 * This device's own made-up id, kept on the device only (never in a world): the master screen says it
 * when it takes over keeping a map live (src/masterScreen.tsx), so the GM's other windows on this same
 * device, which share its localStorage and so already count as this device, don't step down.
 */
export function thisDevice() {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = newId()
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return (deviceMemory ??= newId())
  }
}

/** Calls fn when which device keeps a map live may have changed. */
export function onFogHostChange(fn: () => void) {
  hostListeners.add(fn)
  return () => void hostListeners.delete(fn)
}

/** A players' copy that was just made: what a live map (src/liveMap.tsx) needs to send players only the part that changed. */
export interface FogRendered {
  mapId: string
  /** The players' copy (an asset). */
  imageId: string
  /** Its version now and before (the asset's updatedAt; 0 when it's brand new). */
  version: number
  prev: number
  /** The copy itself, as drawn: the map with the fog painted on. Only ever read from, straight away. */
  canvas: HTMLCanvasElement
  /** Canvas pixels per map unit. */
  scale: number
  /** The fog shapes painted on it. */
  shapes: FogShape[]
  /** What it was made from apart from the shapes (the map picture and its version). */
  base: string
}

const renderedListeners = new Set<(r: FogRendered) => void>()

/** Calls fn each time this tab makes a players' copy of a fogged map. Returns a function that stops it. */
export function onPlayerFogRendered(fn: (r: FogRendered) => void) {
  renderedListeners.add(fn)
  return () => void renderedListeners.delete(fn)
}

/** A players' copy made in another window of this device: all but the picture itself, which is read from the database. */
export type FogRenderedElsewhere = Omit<FogRendered, 'canvas'>

/**
 * Copies made here are said to this device's other windows (all but the picture), so the one window
 * that keeps the map live for the device (src/liveMap.tsx, the Web Lock atlas-live) sends players the
 * part that changed wherever the copy was made (a fog tool, Party's view, a light that moved).
 */
const RENDERED_CHANNEL = 'atlas.fogRendered'
const renderedOut = typeof BroadcastChannel === 'function' ? new BroadcastChannel(RENDERED_CHANNEL) : undefined
/** This window's own mark on what it says (a channel opened in this same window hears it too). */
const thisWindow = Math.random().toString(36).slice(2)

/** Calls fn each time another window of this device makes a players' copy of a fogged map. Returns a function that stops it. */
export function onPlayerFogRenderedElsewhere(fn: (r: FogRenderedElsewhere) => void) {
  if (typeof BroadcastChannel !== 'function') return () => {}
  const ch = new BroadcastChannel(RENDERED_CHANNEL)
  ch.onmessage = (e) => {
    const r = e.data as (Partial<FogRenderedElsewhere> & { from?: string }) | null
    if (!r || r.from === thisWindow || typeof r.mapId !== 'string' || typeof r.imageId !== 'string' || typeof r.version !== 'number' || typeof r.prev !== 'number' || typeof r.scale !== 'number' || !Array.isArray(r.shapes) || typeof r.base !== 'string') return
    const { from: _from, ...told } = r
    fn(told as FogRenderedElsewhere)
  }
  return () => ch.close()
}

/** One at a time per map, across this device's tabs too, so two never make the same copy at once. */
const rendering = new Map<string, Promise<unknown>>()
function oneAtATime<T>(mapId: string, fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(`atlas-fog:${mapId}`, fn) as Promise<T>
  const next = (rendering.get(mapId) ?? Promise.resolve()).then(fn, fn)
  rendering.set(mapId, next.catch(() => undefined))
  return next
}

/** Maps whose players' copy was refused and said so: said once, not again at every stroke, until one is kept. */
const refused = new Set<string>()

/**
 * Makes (or remakes) the players' copy of a fogged map: the map picture with the fog painted on.
 * Does nothing when the copy is already up to date. When the device won't keep it (no room, or the browser
 * refuses the picture) a note says so here, as every caller lets the failure go: the copy from before stays,
 * so players would go on seeing the old fog without the GM knowing. It is made again when the fog next changes
 * or the map is opened.
 */
export const renderPlayerFog = (mapId: string) => oneAtATime(mapId, () => renderFogNow(mapId))

async function renderFogNow(mapId: string) {
  if (!(await db.maps.get(mapId))?.fog?.on) return
  // The picture under it first: painted on one with a layer that is GM only since, the ground uncovered next would show it.
  if (!(await readyForFog(mapId))) return
  const map = await db.maps.get(mapId)
  if (!map?.fog?.on) return
  const key = await fogKey(map)
  const had = map.fog.imageId ? await db.assets.get(map.fog.imageId) : undefined
  if (map.fog.renderedFrom === key && had) return void refused.delete(mapId)
  const base = await db.assets.get(playersImageId(map))
  if (!base) return
  const img = await loadImage(base.blob)
  try {
    const { canvas, ctx, scale } = canvasFor(map, PLAYER_IMAGE_MAX)
    // (not read with createImageBitmap first, though that would hold the page still for less long: a big JPEG comes out a shade different)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    // the dark goes on before the fog: what's in the dark never leaves this device either
    const light = await lightOn(map)
    if (light) {
      // (the light's colours first; nothing at all is laid when no light has one and nobody sees in the dark)
      const { tint, grey } = coloursOf(map, light, PLAYER_IMAGE_MAX)
      const lay = (what: HTMLCanvasElement, blend: GlobalCompositeOperation, alpha = 1) => {
        ctx.save()
        ctx.globalCompositeOperation = blend
        ctx.globalAlpha = alpha
        ctx.drawImage(what, 0, 0)
        ctx.restore()
      }
      if (grey) lay(grey, 'color')
      if (tint) {
        lay(tint, 'color')
        lay(tint, 'multiply', TINT_DEEPENS)
      }
      const dark = canvasFor(map, PLAYER_IMAGE_MAX)
      paintDark(dark.ctx, light.level, light.lights, light.walls, scale, 1, light.dim)
      ctx.drawImage(dark.canvas, 0, 0)
      // (let go of at once, as the fog's below: on a big map each is 64 MB, and a phone holds only so much canvas)
      dark.canvas.width = dark.canvas.height = 0
    }
    // what the party sees in the dark counts as shapes for the part of the picture a live map sends
    // (one moved: where it was and where it is now)
    const seenDark = (light?.dim ?? []).map((p): FogShape => {
      const points = p.map(([x, y]) => [map.height - y, x] as [number, number])
      return { id: `dim:${hashOf(JSON.stringify(points))}`, mode: 'reveal', points }
    })
    const fog = canvasFor(map, PLAYER_IMAGE_MAX)
    paintFog(fog.ctx, map, map.fog.shapes, scale)
    ctx.drawImage(fog.canvas, 0, 0)
    fog.canvas.width = fog.canvas.height = 0
    const blob = await toBlob(canvas, 'image/jpeg', 0.85)
    // Each copy is newer than the last, even on a clock that was put back.
    const now = Math.max(Date.now(), (had?.updatedAt ?? 0) + 1)
    // Only the picture and the two fields this owns are written, on the map as it is now: a fog change
    // made while the picture was being painted (a Cover, an Undo) stays, and its own render follows.
    let imageId: string | undefined
    const kept = db.transaction('rw', db.assets, db.maps, async () => {
      const latest = await db.maps.get(mapId)
      if (!latest?.fog?.on) return
      let id = latest.fog.imageId
      if (id && (await db.assets.get(id))) {
        await db.assets.update(id, { blob, size: blob.size, mime: 'image/jpeg', updatedAt: now })
      } else {
        id = newId()
        await db.assets.add({
          id,
          worldId: map.worldId,
          name: `${map.name} (players’ view).jpg`,
          mime: 'image/jpeg',
          size: blob.size,
          blob,
          tags: ['map', 'fog'],
          // Only reaches players through the map; never listed for them on its own.
          visibility: 'gm',
          createdAt: now,
          updatedAt: now,
        })
      }
      const made = id
      await db.maps
        .where('id')
        .equals(mapId)
        .modify((m) => {
          if (!m.fog) return
          m.fog.imageId = made
          m.fog.renderedFrom = key
        })
      imageId = made
    })
    try {
      await kept
      refused.delete(mapId)
    } catch (err) {
      if (!refused.has(mapId)) saveFailed(`the picture of “${map.name}” that others get, so they ${had ? 'still see the fog as it was' : 'don’t see this map yet'}`, err)
      refused.add(mapId)
      throw err
    }
    if (!imageId) return
    const rendered: FogRendered = { mapId, imageId, version: now, prev: imageId === had?.id ? (had.updatedAt ?? 0) : 0, canvas, scale, shapes: [...map.fog.shapes, ...seenDark], base: key.slice(0, key.lastIndexOf(':')) }
    for (const fn of [...renderedListeners]) {
      try {
        fn(rendered)
      } catch (e) {
        console.error(e)
      }
    }
    try {
      const { canvas: _canvas, ...told } = rendered
      renderedOut?.postMessage({ ...told, from: thisWindow })
    } catch {
      // (a window closing: the copy itself syncs, and the next change sends the part)
    }
  } finally {
    URL.revokeObjectURL(img.src)
  }
}

/**
 * Turns fog off and removes the players' copy of the picture (a .dd2vtt map keeps its walls and doors,
 * and every map the doors the GM opened or shut, for next time). Gives back an Undo that puts back
 * everything it changed, in one write: the fog as it was (its shapes, Party's view and Each their own
 * with what each character had seen, the light, the list of foes out of sight), the players' picture,
 * and the foes it showed again, out of sight once more if nobody has shown or hidden them since.
 */
export async function removeFog(map: WorldMap): Promise<(() => Promise<void>) | undefined> {
  // One write, on the map as it is now: Party's view's foes out of sight are shown again and their list
  // goes with the fog, so nothing worked out meanwhile can hide one again with no list left to show it.
  let was: { fog: NonNullable<WorldMap['fog']>; picture?: Asset; shown: string[] } | undefined
  // The players' picture is read before it goes, for Undo to put back (src/keptFiles.ts).
  const pictureId = (await db.maps.get(map.id))?.fog?.imageId
  const kept = pictureId ? await db.assets.get(pictureId) : undefined
  const fresh = kept && (await freshRow(kept))
  await db.transaction('rw', db.maps, db.pins, db.assets, async () => {
    const m = await db.maps.get(map.id)
    if (!m) return
    const listed = m.fog?.unseen?.length ? listedFoes(await db.pins.where({ mapId: m.id }).toArray(), m.fog.unseen) : []
    for (const id of listed) await db.pins.update(id, { visibility: 'players' })
    const there = m.fog?.imageId ? await db.assets.get(m.fog.imageId) : undefined
    const picture = there && withFresh(there, fresh)
    if (m.fog?.imageId) await db.assets.delete(m.fog.imageId)
    if (m.fog) was = { fog: m.fog, picture, shown: listed }
    const { walls, portals, doors } = m.fog ?? {}
    const kept = { ...(walls?.length ? { walls } : {}), ...(portals?.length ? { portals } : {}), ...(doors && Object.keys(doors).length ? { doors } : {}) }
    await db.maps.update(m.id, { fog: Object.keys(kept).length ? { on: false, shapes: [], ...kept } : undefined })
  })
  if (!was) return undefined
  const before = was
  return async () => {
    fogChangedHere(map.id)
    await db.transaction('rw', db.maps, db.pins, db.assets, async () => {
      const m = await db.maps.get(map.id)
      // Switched on again meanwhile: that fog is the GM's newer choice, and stays.
      if (!m || m.fog?.on) return
      if (before.picture && !(await db.assets.get(before.picture.id))) await db.assets.put(before.picture)
      // The doors and walls as they are now (a door opened or shut since stays as it is).
      const { walls, portals, doors } = m.fog ?? {}
      await db.maps.update(m.id, { fog: { ...before.fog, ...(walls ? { walls } : {}), ...(portals ? { portals } : {}), ...(doors ? { doors } : {}) } })
      const pins = new Map((await db.pins.where({ mapId: m.id }).toArray()).map((p) => [p.id, p]))
      // A foe shown again by Remove fog and left alone since goes back out of sight; one the GM changed since stays.
      for (const id of before.shown) if (pins.get(id)?.visibility === 'players') await db.pins.update(id, { visibility: 'gm' })
    })
  }
}
