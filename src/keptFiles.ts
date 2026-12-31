import Dexie, { type Table } from 'dexie'
import { db, type Asset } from './db'

/**
 * Saving a row that holds a picture (or a sound, or any file) again.
 *
 * A picture read from the device is only a pointer to the browser's own copy on disk. Saving the row puts
 * the whole row again, pointer and all, even for a new name alone, and in Safari's engine that has lost the
 * picture and refused the save after it (WebKit; tests/smoke.spec.ts, December 2026). So before such a row is
 * put again its picture is made afresh from its bytes, and the browser is handed a new picture, as on the day
 * it was uploaded. What is stored is a Blob as before.
 *
 * Every write of a row whose Blob came out of the database goes through here: `changeAsset` for some of a
 * file's details, `freshRows` / `freshRow` for whole rows. The bytes are read BEFORE the transaction
 * (waiting for anything but the database ends one), and before the row they came from is deleted or
 * replaced, as the pointer dies with it: an Undo that keeps a file keeps it fresh. A Blob the app has just
 * drawn, downloaded or been given needs none of this. `tests/kept-files.spec.ts` holds the app to it.
 */

/** Read this much at a time, so a long recording isn't asked for in one piece. */
const SLICE = 32 * 1024 * 1024

/** Blobs made here: their bytes are in memory, so they needn't be read again. (Read back from the database, a Blob is another object.) */
const made = new WeakSet<Blob>()

async function readWhole(blob: Blob): Promise<Blob> {
  const parts: BlobPart[] = []
  for (let at = 0; at < blob.size; at += SLICE) {
    const bytes = await (blob.size <= SLICE ? blob : blob.slice(at, at + SLICE)).arrayBuffer()
    // (a piece at a time is handed to the browser, which may put it on disk)
    parts.push(blob.size <= SLICE ? bytes : new Blob([bytes]))
  }
  const fresh = new Blob(parts, { type: blob.type })
  if (fresh.size !== blob.size) throw new DOMException('The file could not be read whole', 'NotReadableError')
  return fresh
}

/** The same picture made afresh from its bytes. Throws when they can't be read. */
export async function freshBlob(blob: Blob): Promise<Blob> {
  if (made.has(blob)) return blob
  // Read before the transaction wherever that can be done; inside one, Dexie is asked to keep it open.
  const fresh = await (Dexie.currentTransaction ? Dexie.waitFor(readWhole(blob)) : readWhole(blob))
  made.add(fresh)
  return fresh
}

type Held = { blob?: Blob }

/** A row with its picture made afresh. One that can't be read stays as it is: a broken file can still be deleted, or put back as far as it goes. */
export async function freshRow<T extends object>(row: T): Promise<T> {
  const blob = (row as Held).blob
  if (!(blob instanceof Blob)) return row
  try {
    return { ...row, blob: await freshBlob(blob) }
  } catch (err) {
    console.warn('A file on this device couldn’t be read', err)
    return row
  }
}

/** Rows with their pictures made afresh, one after another. Rows that hold none come back as they are, with nothing waited for. */
export async function freshRows<T extends object>(rows: T[]): Promise<T[]> {
  if (!rows.some((r) => (r as Held).blob instanceof Blob)) return rows
  const out: T[] = []
  for (const r of rows) out.push(await freshRow(r))
  return out
}

/** What tells one state of a file's bytes from another (`updatedAt` moves when they change). */
const sameBytes = (a: Partial<Asset>, b: Partial<Asset>) => a.size === b.size && a.mime === b.mime && a.updatedAt === b.updatedAt

/** A file's row as it is now, with the picture read from an earlier look at the same file if it is still that one. */
export const withFresh = (now: Asset, fresh: Asset | undefined): Asset => (fresh && fresh.id === now.id && sameBytes(now, fresh) ? { ...now, blob: fresh.blob } : now)

/**
 * Changes some of what is kept beside a file, never the file: the row as it is now, with the change on it
 * and its picture made afresh. Throws, with the row as it was, when the picture can't be read or the save
 * is refused. Answers false when the row is gone.
 */
async function changeRow<T extends { blob: Blob }>(table: Table<T, string>, key: string, patch: Partial<Omit<T, 'blob'>>): Promise<boolean> {
  for (let tries = 0; ; tries++) {
    const read = await table.get(key)
    if (!read) return false
    const blob = await freshBlob(read.blob)
    const done = await db.transaction('rw', table, async () => {
      const now = await table.get(key)
      if (!now) return false
      // Another picture was saved over it meanwhile: that one is read, and the change goes on it.
      if (!sameBytes(now as Partial<Asset>, read as Partial<Asset>)) return undefined
      const next = { ...now, ...patch, blob } as Record<string, unknown>
      for (const k of Object.keys(patch)) if (next[k] === undefined) delete next[k]
      await table.put(next as unknown as T)
      return true
    })
    if (done !== undefined) return done
    if (tries >= 4) throw new Error('This file keeps changing. Try again in a moment.')
  }
}

export type AssetDetails = Partial<Omit<Asset, 'id' | 'worldId' | 'blob' | 'size' | 'mime' | 'updatedAt'>>

/** Changes waiting for the one being saved, a file each: a name typed letter by letter is one or two saves, not one a letter. */
const waiting = new Map<string, { patch: AssetDetails; done: Promise<boolean> }>()
const running = new Map<string, Promise<unknown>>()

/** Changes a file's name, tags or who sees it. Throws, with everything as it was, when it can't be saved. */
export function changeAsset(id: string, patch: AssetDetails): Promise<boolean> {
  const next = waiting.get(id)
  if (next) {
    Object.assign(next.patch, patch)
    return next.done
  }
  const before = running.get(id)
  const change = { patch: { ...patch } }
  const start = () => {
    waiting.delete(id)
    const run = changeRow(db.assets, id, change.patch).finally(() => {
      if (running.get(id) === run) running.delete(id)
    })
    running.set(id, run)
    return run
  }
  if (!before) return start()
  const done = before.then(start, start)
  waiting.set(id, { ...change, done })
  return done
}

/** Notes that a map pack's picture has gone up to the cloud. */
export const packFileSent = (key: string) => changeRow(db.packFiles as unknown as Table<{ blob: Blob; unsent?: boolean }, string>, key, { unsent: false })
