import { db, type Entity } from './db'
import { authorOf } from './storyActions'
import { bookOf, DOCX_MIME, EPUB_MIME, fileName, hasChapters, saveFile, toDocx, toEpub, type Cover } from './storyExport'

/**
 * Saving a story as a file, in the browser: the story's picture made ready as its cover, the book
 * put together, and the file handed to the browser. (The files themselves are made in
 * src/storyExport.ts, which has no screen and no database, so tests can read them.)
 */

/** The longest side a cover keeps: enough for any ebook reader and a printed page, without a huge file. */
const COVER_MOST = 2400

/**
 * The story's picture as a cover: a JPEG or PNG (WebP and the rest are drawn again as JPEG, since
 * Word and older ebook readers can't show them), and no bigger than it needs to be.
 */
export async function coverOf(imageId: string | undefined): Promise<Cover | undefined> {
  if (!imageId) return undefined
  const asset = await db.assets.get(imageId)
  if (!asset?.blob || !asset.mime.startsWith('image/')) return undefined
  try {
    const bitmap = await createImageBitmap(asset.blob)
    const { width, height } = bitmap
    const keep = (asset.mime === 'image/jpeg' || asset.mime === 'image/png') && Math.max(width, height) <= COVER_MOST
    if (keep) {
      bitmap.close()
      return { bytes: new Uint8Array(await asset.blob.arrayBuffer()), mime: asset.mime as Cover['mime'], width, height }
    }
    const scale = Math.min(1, COVER_MOST / Math.max(width, height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const g = canvas.getContext('2d')!
    // JPEG has no see-through parts: white behind them, like paper.
    g.fillStyle = '#fff'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.9))
    if (!blob) return undefined
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/jpeg', width: canvas.width, height: canvas.height }
  } catch (err) {
    // A picture the browser can't read: the book goes without a cover rather than not at all.
    console.warn('Cover left out', err)
    return undefined
  }
}

/**
 * Makes the story's Word file or ebook and saves it. Says whether it was saved (false when the app's
 * save box was closed without saving), or undefined when there is no chapter to put in it.
 */
export async function saveBook(kind: 'docx' | 'epub', story: Entity, chapters: Entity[]): Promise<boolean | undefined> {
  const book = bookOf(story, chapters, authorOf(story), await coverOf(story.imageId))
  if (!hasChapters(book)) return undefined
  if (kind === 'docx') return saveFile(toDocx(book), `${fileName(book.title)}.docx`, DOCX_MIME)
  return saveFile(toEpub(book), `${fileName(book.title)}.epub`, EPUB_MIME)
}
