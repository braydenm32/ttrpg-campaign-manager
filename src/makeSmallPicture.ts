import type { Asset } from './db'
import { imageSize } from './hooks'
import { beginSmall, keepSmall, SMALL_SIDE, WORTH_IT } from './smallPictures'

/** A copy larger than this isn't worth its room (a see-through picture as a PNG, in a browser that can't write WebP). */
const TOO_BIG = 16 * 1024 * 1024
/** Rows looked at in one go for a dot that is see-through. */
const ROWS = 256

/** Whether a picture of this size is large enough for a copy. */
export const wantsSmall = (width: number, height: number) => Math.max(width, height) > SMALL_SIDE * WORTH_IT

async function seeThrough(g: CanvasRenderingContext2D, width: number, height: number) {
  for (let y = 0; y < height; y += ROWS) {
    const { data } = g.getImageData(0, y, width, Math.min(ROWS, height - y))
    for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true
    // (a breath between, so a phone goes on answering)
    await new Promise((r) => setTimeout(r, 0))
  }
  return false
}

const as = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))

/**
 * Makes and keeps the small copy of a picture, away from the screen: the browser opens and shrinks the file
 * in the background (in Chromium and in Safari's engine nothing waits for it), and only writing the copy
 * down stops the page for a moment (`still` waits until nobody is moving the map). Answers whether there is
 * one now. Anything that goes wrong means there is none, and the app goes on with the full picture as before.
 */
export async function makeSmall(file: Asset, still: () => Promise<void>): Promise<boolean> {
  if (typeof createImageBitmap !== 'function' || /gif|svg/.test(file.mime)) return false
  let canvas: HTMLCanvasElement | undefined
  let small: ImageBitmap | undefined
  try {
    const full = await imageSize(file.blob)
    if (!wantsSmall(full.width, full.height) || !(await beginSmall(file))) return false
    const scale = SMALL_SIDE / Math.max(full.width, full.height)
    const width = Math.max(1, Math.round(full.width * scale))
    const height = Math.max(1, Math.round(full.height * scale))
    small = await createImageBitmap(file.blob, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' })
    // (one that doesn't know these wishes gives the whole picture back; one lying on its side isn't this picture)
    if (Math.abs(small.width / small.height - width / height) > 0.01 * (width / height)) return false
    await still()
    canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    // (by its first bytes: a file's name can say anything)
    const [a, b] = new Uint8Array(await file.blob.slice(0, 2).arrayBuffer())
    const jpeg = a === 0xff && b === 0xd8
    const g = canvas.getContext('2d', { willReadFrequently: !jpeg })
    if (!g) return false
    g.imageSmoothingQuality = 'high'
    g.drawImage(small, 0, 0, width, height)
    small.close()
    // JPEG is quickest to write and to open again, but it has no see-through.
    const clear = !jpeg && (await seeThrough(g, width, height))
    const blob = clear ? await as(canvas, 'image/webp', 0.85) : await as(canvas, 'image/jpeg', 0.9)
    if (!blob || blob.size > TOO_BIG) return false
    return await keepSmall(file, { blob, width, height })
  } catch (err) {
    console.info('No small copy of a map picture was made', err)
    return false
  } finally {
    small?.close()
    if (canvas) canvas.width = canvas.height = 0
  }
}
