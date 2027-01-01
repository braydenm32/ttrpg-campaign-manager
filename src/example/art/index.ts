/**
 * The example world's pictures. Vael Ardith's people have painted portraits, shipped as image files
 * in portraits/ (one per `sil:` key, `portrait-<key>.webp`); everything else is drawn in ink on the
 * spot: silhouettes for anyone without a portrait (the player characters, any new page), faction
 * crests, holy symbols, item sketches, handouts and the cover. Keys arrive by prefix (`sil:`,
 * `crest:`, `holy:`, `item:`, `handout:`) or as `cover` (`cover:meridew` for the small setting's).
 */
import type { ExPage } from '../types'
import { drawCover } from './cover'
import { drawCrest } from './crests'
import { drawHandout } from './handouts'
import { drawHoly } from './holy'
import type { Ctx } from './ink'
import { drawItem } from './items'
import { drawSilhouette } from './silhouettes'
import { drawMeridewCover } from '../meridew/cover'
import { classicBlob } from '../../pictureBlob'

type Draw = (ctx: Ctx, w: number, h: number) => void | Promise<void>

/**
 * The painted portraits, by file: only their addresses are here, and each is fetched when a world
 * that uses it loads (kept out of the offline cache's first download in vite.config.ts).
 */
const PORTRAITS = import.meta.glob<string>('./portraits/portrait-*.webp', { eager: true, query: '?url', import: 'default' })

/** A `sil:` key's painted portrait, or nothing if it has none or it can't be fetched (offline): then the silhouette is drawn. */
async function portrait(key: string): Promise<Blob | undefined> {
  const url = key.startsWith('sil:') ? PORTRAITS[`./portraits/portrait-${key.slice(4)}.webp`] : undefined
  if (!url) return undefined
  try {
    const r = await fetch(url)
    if (!r.ok) return undefined
    const bytes = await r.arrayBuffer()
    return bytes.byteLength ? new Blob([bytes], { type: 'image/webp' }) : undefined
  } catch {
    return undefined
  }
}

/** Finds the drawing for a key: its size and a function that draws it, or nothing. */
function pick(key: string, page?: ExPage): { w: number; h: number; draw: Draw } | undefined {
  const i = key.indexOf(':')
  const family = i < 0 ? key : key.slice(0, i)
  const name = i < 0 ? '' : key.slice(i + 1)
  switch (family) {
    case 'sil':
      return { w: 640, h: 480, draw: (ctx, w, h) => drawSilhouette(ctx, w, h, name, page) }
    case 'crest': {
      const d = drawCrest(name)
      return d && { w: 512, h: 512, draw: d }
    }
    case 'holy': {
      const d = drawHoly(name)
      return d && { w: 512, h: 512, draw: d }
    }
    case 'item': {
      const d = drawItem(name)
      return d && { w: 512, h: 512, draw: d }
    }
    case 'handout': {
      const d = drawHandout(name)
      return d && { w: 900, h: 1200, draw: d }
    }
    case 'cover':
      // "cover" is Vael Ardith's; "cover:meridew" is the small setting's
      return { w: 1600, h: 900, draw: name === 'meridew' ? drawMeridewCover : drawCover }
    default:
      return undefined
  }
}

/**
 * One picture: a character's painted portrait (WebP) where there is one, else the drawing, kept as the
 * drawn maps are (WebP; where the browser can't make one, JPEG, or PNG for a see-through silhouette),
 * or nothing if there is no drawing by that name. `page` is the page the picture belongs to, so a
 * silhouette can follow its Ancestry and Role fields.
 */
export async function drawArt(key: string, page?: ExPage): Promise<Blob | undefined> {
  const painted = await portrait(key)
  if (painted) return painted
  const a = pick(key, page)
  if (!a) return undefined
  const canvas = document.createElement('canvas')
  canvas.width = a.w
  canvas.height = a.h
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined
  await a.draw(ctx, a.w, a.h)
  return classicBlob(canvas, true)
}
