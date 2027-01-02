import { db, type Asset } from './db'

/**
 * Smaller copies of very large map pictures, which this device makes for itself so that a map opens quickly
 * (the sums of it: docs/notes/maps.md; made in src/makeSmallPicture.ts, drawn by src/mapPicture.tsx).
 *
 * They are for looking only. Nothing reads a dot from one, nothing is saved from one, and none ever leaves
 * the device: they live in a database of their own, apart from the app's, so no sync, backup, export or count
 * of cloud space can meet them.
 *
 * A copy can never stand in for a picture it wasn't made from. It is read only with the picture's own row in
 * hand (`readSmall`) and only when its mark (which file, when it last changed, how big) is that row's. And
 * whatever changes or deletes a file, on any screen, takes its copy along: every write to the app's files
 * passes `watch` below. What that misses (a write in an older tab, the app closed half way) goes at the next
 * start (`sweep`), and until then its mark keeps it from being drawn.
 */

const NAME = 'atlas-small-pictures'
/** The copies, and apart from them what is known of each: a row that holds a picture is never put back as it was (src/keptFiles.ts). */
const COPIES = 'copies'
const NOTES = 'notes'

/** The longer side of a copy, in dots: as much as the app's own pictures for players have (src/fog.ts), and no more than an iPhone's canvas holds. */
export const SMALL_SIDE = 4096
/** A picture less than this much over that gets no copy: it would save next to nothing. */
export const WORTH_IT = 1.2
/** At most this many copies, and this much of them together: the ones looked at longest ago go first. */
const MOST = 30
const MOST_BYTES = 80 * 1024 * 1024
/** A making that began and never ended (a phone out of memory shuts the page) is tried again a day later at the soonest, and this many times at most. */
const GOES = 3
const A_DAY = 24 * 3600_000

interface Copy {
  id: string
  mark: string
  blob: Blob
  width: number
  height: number
}
interface Note {
  id: string
  mark: string
  /** How big the copy is; none while it is still to be made. */
  size?: number
  /** When it was last looked at. */
  at: number
  /** How often its making was begun without ending in a copy, and when last. */
  goes?: number
  begun?: number
}
export type SmallPicture = Omit<Copy, 'id'>

/** Which picture this is, as it is now: changed bytes are another mark (the same idea as `stamp` in src/pictureLayers.ts). */
export const markOf = (a: Pick<Asset, 'id' | 'updatedAt' | 'createdAt' | 'size'>) => `${a.id}@${a.updatedAt ?? a.createdAt}:${a.size}`

const answer = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })
const finished = (t: IDBTransaction) =>
  new Promise<void>((ok, no) => {
    t.oncomplete = () => ok()
    t.onabort = t.onerror = () => no(t.error)
  })

let opening: Promise<IDBDatabase> | undefined
/** Everything was just taken off this device: nothing is kept again before the app starts afresh. */
let over = false

function box(): Promise<IDBDatabase> {
  if (over || typeof indexedDB === 'undefined') return Promise.reject(new Error('No small pictures here'))
  return (opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(NAME, 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore(COPIES, { keyPath: 'id' })
      r.result.createObjectStore(NOTES, { keyPath: 'id' })
    }
    r.onerror = () => no(r.error)
    r.onsuccess = () => {
      const open = r.result
      const shut = () => {
        opening = undefined
      }
      open.onclose = shut
      // (another tab takes everything off the device)
      open.onversionchange = () => {
        open.close()
        shut()
      }
      ok(open)
    }
  }).catch((err: unknown) => {
    opening = undefined
    throw err
  }))
}
const both = (b: IDBDatabase) => b.transaction([COPIES, NOTES], 'readwrite')

/** Opens the box ahead of the first map, so that looking in it takes no time. A browser that keeps nothing has none. */
export const openSmallPictures = () => void box().catch(() => {})

/** The small copy of a picture, if this device has one made from exactly this file. Never throws. */
export async function readSmall(file: Asset): Promise<SmallPicture | undefined> {
  try {
    const mark = markOf(file)
    const found = (await answer((await box()).transaction(COPIES).objectStore(COPIES).get(file.id))) as Copy | undefined
    if (found?.mark !== mark || !found.blob?.size) return undefined
    void note(file, (n) => ({ ...n, at: Date.now() }))
    return found
  } catch {
    return undefined
  }
}

/** Changes what is known of a picture's copy, as long as it is still of this file. */
async function note(file: Asset, change: (n: Note) => Note) {
  try {
    const store = (await box()).transaction(NOTES, 'readwrite').objectStore(NOTES)
    const was = (await answer(store.get(file.id))) as Note | undefined
    if (was?.mark === markOf(file)) store.put(change(was))
  } catch {
    // Nothing is kept here.
  }
}

/** Whether to try making a copy of this picture now: written down first, so a browser that dies of it doesn't die of it at every opening. */
export async function beginSmall(file: Asset): Promise<boolean> {
  try {
    const mark = markOf(file)
    const t = (await box()).transaction(NOTES, 'readwrite')
    const store = t.objectStore(NOTES)
    const was = (await answer(store.get(file.id))) as Note | undefined
    const now = Date.now()
    const same = was?.mark === mark ? was : undefined
    if (same && ((same.goes ?? 0) >= GOES || now - (same.begun ?? 0) < A_DAY)) return false
    store.put({ id: file.id, mark, at: now, goes: (same?.goes ?? 0) + 1, begun: now } satisfies Note)
    await finished(t)
    return true
  } catch {
    return false
  }
}

/** Keeps a copy just made (fresh from a canvas), and answers whether it is kept: not when the picture changed or went while it was being made. */
export async function keepSmall(file: Asset, copy: Omit<SmallPicture, 'mark'>): Promise<boolean> {
  const mark = markOf(file)
  try {
    const t = both(await box())
    t.objectStore(COPIES).put({ id: file.id, mark, ...copy } satisfies Copy)
    t.objectStore(NOTES).put({ id: file.id, mark, size: copy.blob.size, at: Date.now() } satisfies Note)
    await finished(t)
  } catch {
    return false
  }
  // Looked at after it is kept: a picture deleted or changed meanwhile, in this tab or another, leaves none behind.
  const now = await db.assets.get(file.id).catch(() => undefined)
  if (!now || markOf(now) !== mark) {
    await forget(new Map([[file.id, now && markOf(now)]]))
    return false
  }
  await trim().catch(() => {})
  return true
}

/** Takes away the copies of these files, but for one made from the file as it is now (its mark). */
async function forget(files: ReadonlyMap<string, string | undefined>) {
  try {
    const t = both(await box())
    const notes = t.objectStore(NOTES)
    for (const [id, mark] of files) {
      const kept = (await answer(notes.get(id))) as Note | undefined
      if (!kept || kept.mark === mark) continue
      notes.delete(id)
      t.objectStore(COPIES).delete(id)
    }
    await finished(t)
  } catch {
    // Nothing is kept here.
  }
}

/** Keeps the box small: the copies looked at longest ago go. */
async function trim() {
  const t = both(await box())
  const notes = (await answer(t.objectStore(NOTES).getAll())) as Note[]
  let count = 0
  let bytes = 0
  for (const n of notes.filter((n) => n.size).sort((a, b) => b.at - a.at)) {
    count++
    bytes += n.size!
    if (count === 1 || (count <= MOST && bytes <= MOST_BYTES)) continue
    t.objectStore(NOTES).delete(n.id)
    t.objectStore(COPIES).delete(n.id)
  }
  await finished(t)
}

/** Takes away every copy whose picture isn't on this device any more, or isn't the one it was made from. */
export async function sweep() {
  try {
    const notes = (await answer((await box()).transaction(NOTES).objectStore(NOTES).getAll())) as Note[]
    if (!notes.length) return
    const now = new Map<string, string | undefined>()
    for (const n of notes) {
      const file = await db.assets.get(n.id)
      now.set(n.id, file && markOf(file))
    }
    await forget(now)
    await trim()
  } catch {
    // Nothing is kept here, or the app's own files can't be read just now: the marks still guard what is drawn.
  }
}

/** Takes them all off this device (signing out with everything removed). A browser that doesn't answer isn't waited for. */
export const forgetAllSmall = () => Promise.race([emptyBox(), new Promise<void>((done) => setTimeout(done, 3000))])

async function emptyBox() {
  const open = await box().catch(() => undefined)
  over = true
  if (!open) return
  try {
    const t = both(open)
    t.objectStore(COPIES).clear()
    t.objectStore(NOTES).clear()
    await finished(t)
  } catch {
    // The whole box goes next.
  }
  open.close()
  await new Promise<void>((done) => {
    const r = indexedDB.deleteDatabase(NAME)
    r.onsuccess = r.onerror = r.onblocked = () => done()
  })
}

// ---------- kept in step with the app's own files ----------

let changed = new Map<string, string | undefined>()
let waiting = false
let whole = false

/** After the write, and outside it: inside one, only the app's own database can be waited for. */
function soon() {
  if (waiting) return
  waiting = true
  setTimeout(() => {
    const [files, all] = [changed, whole]
    changed = new Map()
    waiting = whole = false
    void forget(files).then(() => (all ? sweep() : undefined))
  }, 0)
}

// Every way a file changes or goes (a new upload in its place, fog painted again, a refresh that sends a player less, a deleted world) is a write to this table.
db.use({
  stack: 'dbcore',
  name: 'smallPictures',
  create: (down) => ({
    ...down,
    table: (name) => {
      const table = down.table(name)
      if (name !== 'assets') return table
      return {
        ...table,
        mutate: (req) =>
          table.mutate(req).then((done) => {
            if (req.type === 'delete') for (const id of req.keys) changed.set(String(id), undefined)
            else if (req.type === 'deleteRange') whole = true
            // (one that is new to the device has no copy yet)
            else if (req.type === 'put') for (const a of req.values as Asset[]) changed.set(a.id, markOf(a))
            if (changed.size || whole) soon()
            return done
          }),
      }
    },
  }),
})

// (a quiet moment after the app opens; in the tests' own readings of the code there is no window)
if (typeof window !== 'undefined') setTimeout(() => void sweep(), 6_000)
