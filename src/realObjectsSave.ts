import { blankEntity, db, type Detail } from './db'
import { saveFileAsAsset } from './hooks'
import { endsBy, fitted, isMuseumPicture, MUSEUMS, PICTURE_MOST, readMet, withSource, type RealObject } from './realObjects'

/**
 * Copying a museum's picture into the world (see src/realObjects.ts): the device fetches it from the
 * museum's own picture server and nowhere else, makes it 1280 px at most, and keeps it as a file of
 * the world like any upload (GM only until a page that shows it is revealed).
 */

const PICTURE = /^image\/(jpeg|png|webp)$/

/** One picture, read a piece at a time so one that is far too big is given up on. */
async function download(url: string, signal?: AbortSignal): Promise<Blob | undefined> {
  if (!isMuseumPicture(url)) return undefined
  const wait = endsBy(45_000, signal)
  try {
    const res = await fetch(url, { signal: wait.signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!res.ok || !PICTURE.test(type) || Number(res.headers.get('content-length')) > PICTURE_MOST) return undefined
    const reader = res.body?.getReader()
    if (!reader) return undefined
    const parts: Uint8Array<ArrayBuffer>[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if ((size += value.length) > PICTURE_MOST) {
        await reader.cancel().catch(() => undefined)
        return undefined
      }
      parts.push(value)
    }
    return new Blob(parts, { type })
  } catch {
    return undefined
  } finally {
    wait.done()
  }
}

/** The picture at 1280 px on its longest side, as a JPEG on white (a picture already that small is kept as it came). */
async function shrunk(blob: Blob): Promise<Blob | undefined> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(blob)
  } catch {
    return undefined
  }
  try {
    const { width, height } = fitted(bitmap.width, bitmap.height)
    if (width === bitmap.width && height === bitmap.height && blob.size < 1024 * 1024) return blob
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return undefined
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(bitmap, 0, 0, width, height)
    return (await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.88))) ?? undefined
  } finally {
    bitmap.close()
  }
}

/**
 * An object from the shelf as The Met has it today (the shelf doesn't keep whose gift it was, and a
 * picture can move). When The Met can't be asked, the shelf's own words do.
 */
async function asToday(o: RealObject, signal?: AbortSignal): Promise<RealObject> {
  if (o.source !== 'met' || o.credit) return o
  const wait = endsBy(15_000, signal)
  try {
    const res = await fetch(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${o.id}`, { signal: wait.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
    const now = res.ok ? readMet(await res.json()) : undefined
    return now?.id === o.id ? now : o
  } catch {
    return o
  } finally {
    wait.done()
  }
}

export class NoPicture extends Error {}
/** The finder was closed, or left, before the picture was kept: nothing was changed and nothing needs saying. */
export class GivenUp extends Error {}

/**
 * The object's picture as a file of the world, and the object as the museum has it now.
 * Throws NoPicture when the museum won't hand one over (and whatever saveFileAsAsset throws when the device is full).
 */
export async function keepPicture(worldId: string, object: RealObject, pageName: string, signal?: AbortSignal): Promise<{ assetId: string; object: RealObject }> {
  const o = await asToday(object, signal)
  for (const url of o.pictures) {
    const got = await download(url, signal)
    if (signal?.aborted) break
    const small = got && (await shrunk(got))
    if (signal?.aborted) break
    if (!small) continue
    const assetId = await saveFileAsAsset(worldId, small, `${o.title} (${MUSEUMS[o.source].short})`, [pageName.trim() || o.title, 'museum'])
    // Given up on while it was being kept (the finder was closed): the copy goes again, and nothing is handed back.
    if (signal?.aborted) {
      await db.assets.delete(assetId)
      break
    }
    return { assetId, object: o }
  }
  if (signal?.aborted) throw new GivenUp()
  throw new NoPicture(`Couldn’t copy that picture from ${MUSEUMS[o.source].short}. Check you’re online and try again, or pick another. You can also open it at the museum, save its picture there and upload it to the page.`)
}

/** A new page for the object (an item, GM only like every new page), with its picture and its Source. */
export async function keepAsPage(worldId: string, object: RealObject, signal?: AbortSignal) {
  const { assetId, object: o } = await keepPicture(worldId, object, object.title, signal)
  const page = blankEntity(worldId, 'item', o.title)
  page.summary = o.line ?? ''
  page.imageId = assetId
  page.fields = withSource<Detail>([], o, (key, value) => ({ key, value }))
  if (signal?.aborted) {
    await db.assets.delete(assetId)
    throw new GivenUp()
  }
  await db.entities.add(page)
  return page
}
