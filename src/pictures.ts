import { useEffect, useSyncExternalStore } from 'react'
import { db } from './db'
import { outOfRoom, warnUntilClosed } from './undo'

/**
 * A browser that can't keep pictures. Safari in a private window keeps the app's words but refuses a
 * picture file, so a map waited on “Loading map…” for good and a portrait never came, with no word why.
 * When a picture can't be written or read (or a map's isn't there), the browser is asked once, with a
 * two-letter file in a store of its own; if it can't keep even that, the app says so, in a note and
 * where the picture would be. A device that is full is told so elsewhere (`saveFailed`).
 */

export const CANT_KEEP_PICTURES = 'This window can’t keep pictures (private browsing). Open The Warded Atlas in an ordinary window.'

let cant = false
const listeners = new Set<() => void>()
let asked: Promise<void> | undefined

/** Asks the browser, once, whether it can keep a picture, and says so if it can't. */
export function askIfPicturesKept(): Promise<void> {
  return (asked ??= keepsOne().then((kept) => {
    if (kept) return
    cant = true
    listeners.forEach((l) => l())
    warnUntilClosed(CANT_KEEP_PICTURES, { calm: true })
  }))
}

const TRY = 'atlas-picture-check'

async function keepsOne(): Promise<boolean> {
  const answer = <T,>(r: IDBRequest<T>) =>
    new Promise<T>((ok, no) => {
      r.onsuccess = () => ok(r.result)
      r.onerror = () => no(r.error)
    })
  let box: IDBDatabase | undefined
  try {
    const opening = indexedDB.open(TRY, 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('files')
    box = await answer(opening)
    const files = () => box!.transaction('files', 'readwrite').objectStore('files')
    await answer(files().put(new Blob(['ok']), 'one'))
    const back: unknown = await answer(files().get('one'))
    return back instanceof Blob && (await back.text()) === 'ok'
  } catch (err) {
    return outOfRoom(err)
  } finally {
    box?.close()
    try {
      indexedDB.deleteDatabase(TRY)
    } catch {
      // Nothing was kept, so there is nothing to take away.
    }
  }
}

// Every way a picture is saved (an upload, a drawn map, a player's downloads, a backup) is a write to this table.
db.use({
  stack: 'dbcore',
  name: 'picturesKept',
  create: (down) => ({
    ...down,
    table: (name) => {
      const table = down.table(name)
      if (name !== 'assets') return table
      // (asked after the write is over: inside it, only the app's own database can be waited for)
      const failed = (err: unknown) => {
        if (err && !outOfRoom(err)) setTimeout(() => void askIfPicturesKept(), 0)
      }
      return {
        ...table,
        mutate: (req) =>
          table.mutate(req).then(
            (done) => {
              if (done.numFailures) failed(Object.values(done.failures)[0])
              return done
            },
            (err: unknown) => {
              failed(err)
              throw err
            },
          ),
      }
    },
  }),
})

/** Whether this browser was found not to keep pictures. `missing`: a picture that should be here isn't, so it is worth asking. */
export function useCantKeepPictures(missing = false) {
  useEffect(() => {
    if (missing) void askIfPicturesKept()
  }, [missing])
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => cant,
  )
}
