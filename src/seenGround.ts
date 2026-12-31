import { useEffect, useState } from 'react'
import type { MapPatch } from './cloud/liveMap'

/**
 * “Fill the screen with what's uncovered” (World.screen.fillMap, 8.5a): the table screen comes in on the
 * ground players can see, instead of fitting the whole map and leaving them a small strip in the dark.
 *
 * What the zoom gives away: nothing, because it is worked out from the players' own picture as it stands
 * on this screen (and the pins drawn on it), never from the fog, the walls or the lights. Ground that is
 * uncovered but lies in the dark is as black as the cover on that picture, so it doesn't count: a screen
 * that made room for it would tell the table there is something there. So the frame can only ever be
 * drawn round what anyone in the room could already draw a line round.
 */

/** A box on the picture, in fractions of it from its top left: left, top, right, bottom. */
export type Box = [number, number, number, number]

/** How light a spot must be to count as seen: the cover is #0d0d12, unlit ground darker still (a JPEG's own noise stays well under this). */
const SEEN = 44
/** The picture is looked at this many pixels wide (or high), so a sweep of it costs nothing. */
const LOOK = 256
/** Room left round what's seen, as a part of its longer side. */
const ROOM = 0.06
/** The closest it comes: a frame never narrower than this part of the map, so one torch doesn't fill a wall. */
const CLOSEST = 0.28
/** Seen ground this wide and this high is the whole map, near enough. */
const WHOLE = 0.85

/** The box round everything seen on a picture (its pixels, RGBA), or nothing when it is all dark. */
export function seenIn(data: ArrayLike<number>, w: number, h: number): Box | undefined {
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (Math.max(data[i], data[i + 1], data[i + 2]) < SEEN) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  return x1 < 0 ? undefined : [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h]
}

const around = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
const area = (b: Box) => (b[2] - b[0]) * (b[3] - b[1])
const inside = (a: Box, b: Box) => a[0] >= b[0] - 1e-6 && a[1] >= b[1] - 1e-6 && a[2] <= b[2] + 1e-6 && a[3] <= b[3] + 1e-6

/**
 * The part of the map to show: what's seen and every spot something is drawn at (`spots`), with a little
 * room round it. Nothing means the whole map. `was`, the frame up now, is kept while it still suits, so
 * the screen doesn't lurch at every step the party takes. `shape`: the map's width over its height.
 */
export function frameFor(seen: Box | undefined, spots: readonly [number, number][], shape: number, was?: Box): Box | undefined {
  if (!seen) return undefined
  let b = seen
  for (const [x, y] of spots) if (x >= 0 && x <= 1 && y >= 0 && y <= 1) b = around(b, [x, y, x, y])
  if (b[2] - b[0] > WHOLE && b[3] - b[1] > WHOLE) return undefined
  // (measured in the same length both ways: fractions of the longer side)
  const wide = shape >= 1 ? 1 : shape
  const high = shape >= 1 ? 1 / shape : 1
  const room = ROOM * Math.max((b[2] - b[0]) * wide, (b[3] - b[1]) * high)
  const grow = (lo: number, hi: number, side: number): [number, number] => {
    const least = Math.min(1, CLOSEST / side)
    const half = Math.max((hi - lo) / 2 + room / side, least / 2)
    const mid = Math.min(1 - Math.min(half, 0.5), Math.max(Math.min(half, 0.5), (lo + hi) / 2))
    return [Math.max(0, mid - half), Math.min(1, mid + half)]
  }
  const [x0, x1] = grow(b[0], b[2], wide)
  const [y0, y1] = grow(b[1], b[3], high)
  const next: Box = [x0, y0, x1, y1]
  if (was && inside(b, was) && area(next) > 0.5 * area(was)) return was
  return next
}

const load = (url: string) =>
  new Promise<HTMLImageElement>((ok, no) => {
    const img = new Image()
    img.onload = () => ok(img)
    img.onerror = no
    img.src = url
  })

/** What's seen of a picture with the pieces heard live laid over it (the box round it, or nothing when all of it is dark). */
async function lookAt(url: string | undefined, patches: readonly MapPatch[], [h, w]: [number, number]): Promise<Box | undefined | 'unknown'> {
  const scale = LOOK / Math.max(w, h)
  const canvas = document.createElement('canvas')
  const cw = (canvas.width = Math.max(1, Math.round(w * scale)))
  const ch = (canvas.height = Math.max(1, Math.round(h * scale)))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 'unknown'
  if (url) ctx.drawImage(await load(url), 0, 0, cw, ch)
  for (const p of patches) ctx.drawImage(await load(p.url), p.box[0] * cw, p.box[1] * ch, (p.box[2] - p.box[0]) * cw, (p.box[3] - p.box[1]) * ch)
  return seenIn(ctx.getImageData(0, 0, cw, ch).data, cw, ch)
}

/** What's seen on a shown map: its picture with the pieces heard live laid over it, looked at again whenever either changes. */
export function useSeenGround(on: boolean, url: string | undefined, patches: MapPatch[], size: [number, number]): Box | undefined {
  const [seen, setSeen] = useState<Box>()
  const [h, w] = size
  // (the list is made afresh at every drawing: a piece is known by its version)
  const pieces = patches.map((p) => p.v).join(',')
  useEffect(() => {
    if (!on || (!url && !patches.length)) return
    let gone = false
    void lookAt(url, patches, [h, w])
      .then((now) => {
        if (!gone && now !== 'unknown') setSeen((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now))
      })
      .catch(() => {})
    return () => {
      gone = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, url, pieces, w, h])
  return on ? seen : undefined
}

/**
 * Whether a map a player is looking at is dark from edge to edge (MAPSPLAY-26): then a word says so, or a
 * covered map looks like a broken screen. Read from their own picture, like all of the above, so it never
 * says whether ground is covered or only unlit.
 */
export function useAllDark(on: boolean, url: string | undefined, patches: MapPatch[], size: [number, number]): boolean {
  const [dark, setDark] = useState<string>()
  const [h, w] = size
  const pieces = patches.map((p) => p.v).join(',')
  const key = `${url}|${pieces}`
  useEffect(() => {
    if (!on || !url) return
    let gone = false
    void lookAt(url, patches, [h, w])
      .then((now) => {
        if (!gone) setDark(now === undefined ? key : undefined)
      })
      .catch(() => {})
    return () => {
      gone = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, key, w, h])
  return on && dark === key
}

/** The word itself, over the middle of the dark (styles in src/liveMap.css). */
export const ALL_DARK = 'Nothing to see here yet. The map opens up as you explore.'
