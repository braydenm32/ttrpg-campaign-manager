import { isBuilding, wordsFor } from '../building'
import { db, isStoryPage, type Asset } from '../db'
import { renderPlayerFog } from '../fog'
import { privateIds, publicCopy, type LeftOut, type WorldRows } from './publicCopy'
import { buildWiki } from './wiki'
import { loadArms } from '../arms/lib'
import { lookOfWorld } from '../looks'
import { fontFaces, wikiLooks, WIKI_SCRIPT } from './wikiShell'
import { writtenOn } from '../paintedNames'
import { saveFile } from '../saveFile'
import { paintForGm } from '../pictureLayers'
import { layeredMaps, settlePictures } from '../pictureSettle'
import { picturesOver, shownPictures, visiblePictures } from '../pictureLayerList'

/**
 * A world as one web page: a single .html file with every page, the lists, the timeline and the
 * maps in it, pictures included, that opens in any browser with no account, no internet and
 * nothing else beside it. Two copies:
 *
 *  - the public copy (the default): what a stranger with the wiki link would get. The world's
 *    rows are cut down first (publicCopy), then drawn (buildWiki), so the drawing never has a
 *    private thing in its hands to draw by mistake. Before it is handed over, the finished file
 *    is searched for the id of anything private, and nothing is saved if one turns up;
 *  - the whole world: the owner's own copy, private pages, notes and passages marked.
 *
 * The file carries its own security policy: it may load nothing but pictures, and run no script
 * but its own (named by its hash), so nothing typed into a page can run or phone home from it.
 */

export interface OneFileOptions {
  /** The owner's own copy, with everything in it. Left out: the public copy. */
  whole?: boolean
  /** Pictures and map pictures go in (made smaller). */
  pictures?: boolean
  onProgress?: (words: string) => void
}

export interface OneFile {
  file: Blob
  name: string
  whole: boolean
  counts: { pages: number; maps: number; sessions: number; pictures: number }
  /** What the public copy left behind. */
  left?: LeftOut
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error ?? new Error('Couldn’t read a picture'))
    r.readAsDataURL(blob)
  })

/** One see-through dot, for a picture that couldn't be read after all. */
const NOTHING = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='

/**
 * A picture small enough to send: no longer than `max` on its longest side, saved again as WebP
 * (or JPEG where the browser can't write WebP and the picture has no see-through parts). Whichever
 * of the new and the old is smaller is kept; a GIF (it may move) and an SVG stay as they are.
 */
async function sized(blob: Blob, mime: string, max: number): Promise<Blob> {
  const typed = blob.type === mime ? blob : new Blob([blob], { type: mime })
  if (/gif|svg/i.test(mime) || typeof createImageBitmap !== 'function') return typed
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(blob)
  } catch {
    return typed
  }
  try {
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height, 1))
    if (scale === 1 && blob.size < 250_000) return typed
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bmp.width * scale))
    canvas.height = Math.max(1, Math.round(bmp.height * scale))
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const save = (type: string, q: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q))
    let out = await save('image/webp', 0.82)
    if (out && out.type !== 'image/webp') out = /jpe?g/i.test(mime) ? await save('image/jpeg', 0.85) : scale < 1 ? out : null
    return out && out.size < blob.size ? out : typed
  } finally {
    bmp.close()
  }
}

/** The app's own fonts, to carry in the file (a file without them still reads fine, in the device's own serif). */
async function fonts() {
  const one = async (file: string) => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}fonts/${file}`)
      if (!res.ok) return undefined
      return await dataUrl(new Blob([await res.arrayBuffer()], { type: 'font/woff2' }))
    } catch {
      return undefined
    }
  }
  const [cinzel, garamond, italic] = await Promise.all([one('cinzel-latin.woff2'), one('eb-garamond-latin.woff2'), one('eb-garamond-italic-latin.woff2')])
  return fontFaces({ cinzel, garamond, italic })
}

async function sha256(text: string) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return btoa(String.fromCharCode(...hash))
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/** Makes the file (nothing is downloaded: saveOneFile does that). */
export async function makeOneFile(worldId: string, { whole = false, pictures = true, onProgress }: OneFileOptions = {}): Promise<OneFile> {
  const say = (w: string) => onProgress?.(w)
  say('Reading the world…')
  const world = await db.worlds.get(worldId)
  if (!world) throw new Error('This world isn’t on this device any more.')
  if (world.shared) throw new Error('Only the world’s owner can save it as a file.')
  // (and each map's picture for readers has the layers shown to them on it as they are now: src/pictureLayers.ts)
  if (!whole) for (const mapId of await layeredMaps(worldId, true)) await settlePictures(mapId, true).catch(() => {})
  // A fogged map goes out as its fogged picture: make sure each one is there and up to date first.
  if (!whole) for (const m of await db.maps.where({ worldId }).toArray()) if (m.visibility === 'players' && m.fog?.on) await renderPlayerFog(m.id).catch(() => {})
  const everyPage = await db.entities.where({ worldId }).toArray()
  const all: WorldRows = {
    world,
    campaigns: await db.campaigns.where({ worldId }).toArray(),
    // Stories and their chapters are pages too, but in no list of pages: the file gives them a shelf of their own.
    entities: everyPage.filter((e) => !isStoryPage(e)),
    stories: everyPage.filter((e) => isStoryPage(e)),
    maps: await db.maps.where({ worldId }).toArray(),
    pins: await db.pins.where({ worldId }).toArray(),
    sessions: await db.sessions.where({ worldId }).toArray(),
  }
  const words = wordsFor(isBuilding(world, all.campaigns.length))
  const open = whole ? undefined : publicCopy(all)
  const rows: WorldRows = open ? open.rows : { ...all, entities: all.entities.filter((e) => !e.template), stories: all.stories?.filter((e) => !e.template) }
  const secret = open ? privateIds(all, open.rows) : new Set<string>()

  const files = new Map<string, Asset>((await db.assets.where({ worldId }).toArray()).map((a) => [a.id, a]))
  // Your own copy has the pictures you laid over a map on it, but for those that start hidden (the public copy's map picture has the shown ones already).
  if (whole && pictures)
    for (const m of all.maps) {
      const own = files.get(m.imageId)
      const over = own && (await paintForGm(m, visiblePictures(picturesOver(world, m.id))).catch(() => undefined))
      if (own && over) files.set(m.imageId, { ...own, blob: over, size: over.size, mime: over.type })
    }
  const canEmbed = (id: string) => pictures && !secret.has(id) && /^image\//i.test(files.get(id)?.mime ?? '')
  say('Writing the pages…')
  const madeAt = new Date()
  // The pages are drawn in one go, with no second look: the code that draws coats of arms has to be here first.
  if (rows.entities.some((e) => e.arms)) await loadArms()
  // The names each map's picture writes itself, worked out here: the public rows have no drawing to ask.
  const writes = new Map(all.maps.map((m) => [m.id, writtenOn(m, whole, (whole ? visiblePictures : shownPictures)(picturesOver(world, m.id)).length > 0)]))
  const wiki = await buildWiki({ rows, whole, words, canEmbed, writes: (mapId, name) => pictures && !!writes.get(mapId)?.(name), madeOn: madeAt.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) })

  // Each picture, at each size it is shown, once.
  const urls = new Map<string, string>()
  let n = 0
  for (const [key, { id, max }] of wiki.pictures) {
    say(`Adding pictures… ${++n} of ${wiki.pictures.size}`)
    const a = files.get(id)
    try {
      urls.set(key, a && canEmbed(id) ? await dataUrl(await sized(a.blob, a.mime, max)) : NOTHING)
    } catch {
      urls.set(key, NOTHING)
    }
  }

  say('Putting the file together…')
  const csp = `default-src 'none'; img-src data: https: http:; style-src 'unsafe-inline'; font-src data:; script-src 'sha256-${await sha256(WIKI_SCRIPT)}'; base-uri 'none'; form-action 'none'`
  // The file wears the look the GM gave the world, if any (rows.world is the public copy's own world).
  const looks = wikiLooks(lookOfWorld(rows.world))
  const head =
    `<!doctype html>\n<html lang="en" ${looks.page}>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<meta http-equiv="Content-Security-Policy" content="${esc(csp)}">\n<meta name="referrer" content="no-referrer">\n<meta name="generator" content="The Warded Atlas">\n` +
    `<title>${esc(wiki.title)}</title>\n<style>${await fonts()}${looks.css}</style>\n</head>\n<body${whole ? ' class="whole"' : ''}>\n`
  // The page's own words and each picture in turn, so a big world is never one enormous string.
  const parts: string[] = [head]
  const text: string[] = [head]
  let at = 0
  for (const m of wiki.body.matchAll(/src="asset:([^"@]+@\d+)"/g)) {
    const before = wiki.body.slice(at, m.index)
    parts.push(before, `src="${urls.get(m[1]) ?? NOTHING}"`)
    text.push(before)
    at = m.index + m[0].length
  }
  const tail = `${wiki.body.slice(at)}\n<script>${WIKI_SCRIPT}</script>\n</body>\n</html>\n`
  parts.push(tail)
  text.push(tail)

  // The last look before a public file leaves: the id of a private page, map, pin, session or
  // picture anywhere in it means something went wrong above, and nothing is handed over.
  if (!whole) {
    const found = text.flatMap((t) => t.match(UUID) ?? []).find((id) => secret.has(id.toLowerCase()) || secret.has(id))
    if (found) throw new Error('The file wasn’t made, because something private was about to go into it. Please email us (the address is at the foot of the Terms of service).')
  }

  const safe = world.name.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^[._]+|_+$/g, '') || 'world'
  return {
    file: new Blob(parts, { type: 'text/html' }),
    name: `${safe}-${whole ? 'everything' : 'wiki'}-${madeAt.toISOString().slice(0, 10)}.html`,
    whole,
    counts: { ...wiki.counts, pictures: [...urls.values()].filter((u) => u !== NOTHING).length },
    left: open?.left,
  }
}

/** Makes the file and hands it to the browser to save. */
export async function saveOneFile(worldId: string, options: OneFileOptions = {}) {
  const made = await makeOneFile(worldId, options)
  // In the desktop or phone app the GM picks where it goes, and can close that without saving.
  const saved = await saveFile(made.file, made.name)
  return { ...made, saved }
}
