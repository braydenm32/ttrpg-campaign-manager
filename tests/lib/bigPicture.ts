import { deflateSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { putBack, type Row } from './records'

/**
 * A map with a very large picture, put straight in the app's database, and what the device keeps of it: its small
 * copy (src/smallPictures.ts). For tests/big-pictures.spec.ts and, in the other browsers, tests/smoke.spec.ts.
 */

export const GREEN = [42, 127, 98]
export const BLUE = [20, 40, 220]
export const PINK = [240, 20, 200]
export type Colour = number[]

/** A PNG of two colours, one bit a dot, so even a very large one is a few KB. */
export function flat(w: number, h: number, left: Colour, rest: Colour) {
  const table = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
    return n >>> 0
  })
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    let c = 0xffffffff
    for (const x of body) c = table[(c ^ x) & 0xff] ^ (c >>> 8)
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE((c ^ 0xffffffff) >>> 0)
    return Buffer.concat([size, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([1, 3], 8) // one bit, colours from a list
  const row = Buffer.alloc(1 + Math.ceil(w / 8), 0xff)
  row.fill(0, 0, 1 + Math.round(w / 80))
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('PLTE', Buffer.from([...left, ...rest])), chunk('IDAT', deflateSync(Buffer.alloc(row.length * h, row), { level: 1 })), chunk('IEND', Buffer.alloc(0))])
  return png.toString('base64')
}
export const LARGE = [6000, 4500] as const
export const green = flat(...LARGE, GREEN, GREEN)
export const blue = flat(...LARGE, BLUE, BLUE)

/** Puts a file in the app's database, straight: another device's write, or an older tab's. */
export const putFile = (page: Page, row: Record<string, unknown>, b64: string) =>
  page.evaluate(
    async ({ row, b64 }) => {
      const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' })
      const db = await new Promise<IDBDatabase>((ok) => {
        const r = indexedDB.open('ttrpg-campaign-manager')
        r.onsuccess = () => ok(r.result)
      })
      const t = db.transaction('assets', 'readwrite')
      t.objectStore('assets').put({ mime: 'image/png', tags: ['map'], visibility: 'gm', createdAt: 1, ...row, size: blob.size, blob })
      await new Promise((ok) => (t.oncomplete = ok))
      db.close()
    },
    { row, b64 },
  )

export const MAP = 'big-picture-map'
export const FILE = 'big-picture-file'
export async function putMap(page: Page, worldId: string, b64 = green, [width, height]: readonly [number, number] = LARGE, more: Record<string, unknown> = {}) {
  await putFile(page, { id: FILE, worldId, name: 'Big picture', updatedAt: 1 }, b64)
  await putBack(page, 'maps', [[MAP, { id: MAP, worldId, name: 'Big picture', imageId: FILE, width, height, visibility: 'players', createdAt: 1, ...more } as Row]])
}
export const takeAway = async (page: Page) => {
  await putBack(page, 'maps', [[MAP, null]])
  await putBack(page, 'assets', [[FILE, null]])
  await emptyBox(page)
}

/** What the box of small copies holds: each copy's picture, its mark and the colour of its middle. */
export const inBox = (page: Page) =>
  page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === 'atlas-small-pictures')) return []
    const db = await new Promise<IDBDatabase>((ok) => {
      const r = indexedDB.open('atlas-small-pictures')
      r.onsuccess = () => ok(r.result)
    })
    try {
      if (!db.objectStoreNames.contains('copies')) return []
      const all = (store: string) =>
        new Promise<{ id: string; mark: string; blob: Blob; width: number }[]>((ok) => {
          const r = db.transaction(store).objectStore(store).getAll()
          r.onsuccess = () => ok(r.result)
        })
      const copies = await all('copies')
      const out = []
      for (const c of copies) {
        const b = await createImageBitmap(c.blob)
        const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
        g.drawImage(b, b.width / 2, b.height / 2, 1, 1, 0, 0, 1, 1)
        out.push({ id: c.id, mark: c.mark, width: b.width, colour: [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)] })
      }
      return out
    } finally {
      db.close()
    }
  })
export const ids = async (page: Page) => (await inBox(page)).map((c) => c.id)
/** Gone as the write is made, not only at the next start's sweep (six seconds after the page opens). */
export const AT_ONCE = { timeout: 3000 }
export const emptyBox = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((ok) => {
        const r = indexedDB.deleteDatabase('atlas-small-pictures')
        r.onsuccess = r.onerror = r.onblocked = () => ok()
      }),
  )
export const near = (a: Colour, b: Colour) => a.every((v, i) => Math.abs(v - b[i]) < 14)

export const PICTURES = '.leaflet-map img.leaflet-image-layer:not(.fog-layer):not(.dark-layer)'
/** How wide each of the map's pictures on the screen is, in its own dots, the lowest first. */
export const widths = (page: Page) => page.locator(PICTURES).evaluateAll((all) => (all as HTMLImageElement[]).sort((a, b) => Number(a.style.zIndex) - Number(b.style.zIndex)).map((i) => i.naturalWidth))
