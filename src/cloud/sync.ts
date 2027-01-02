import Dexie from 'dexie'
import { told, type Told } from './mergeLectern'
import { same, stableStringify, unpainted, whoSees } from './mergeParts'
import { answered, charactersIn, letGo, markOf, meet, meetFight, noteSend, refused, stranger, takeMark, type Meeting, type Sends, type Settled } from './ownSends'
import { loadInBackground } from '../worldLoading'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { db, keepVersion, newId, type Asset, type Entity, type Pin, type Session, type SyncMeta, type Transcript, type World } from '../db'
import { WORLD_GONE } from './gone'
import { joinRoom, sendOnce } from './live'
import { binRemovedElsewhere } from '../bin'
import { freshBlob, freshRow } from '../keptFiles'
import { dropWarning, fileRefused, onToastChange, undoHolds, warnUntilClosed } from '../undo'
import { supabase, cloudErrorMessage, isDeviceFull } from './client'
import { deleteMyPackFiles, shareWorldPacks } from '../packs/store'
import { cleanEntity, cleanMap, cleanWorld } from '../incoming'
import { changeCollector, type Changes } from './changes'
import { partyPictures, pictureWait } from './pictureHold'
import { SHOWN, shownChanged } from './shown'
import {
  TRANSCRIPTS,
  cleanTranscript,
  markTranscriptGone,
  sessionWithoutTranscripts,
  transcriptGone,
  transcriptId,
  transcriptOf,
  transcriptRowOk,
  transcriptRows,
  transcriptWorld,
  transcriptsIn,
} from './transcriptRows'
import { isLiftPicture, isLiftPin, liftFileId } from '../liftPins'
import { liftMayGo, liftPinMayGo, liftsNotSent } from '../pictureLifts'
import { isPlayersPicture, mayGo, pictureTroubles, settleWorld, troubleWords, unsafeInCloud } from '../pictureSettle'
import { cloudLimit, heldNotes, type Held } from './cloudLimits'
import { looksAndWrites, SEND_TRIES, sendTogether, type Look } from './sendTogether'
import { fullWhy, isFull, refusedUpload, waitsForRoom, worldStorage, type Space } from './storageSpace'

/**
 * Cloud sync for worlds the GM has opted in.
 *
 * Each local row is stored in the cloud `records` table as JSON. A device remembers a fingerprint
 * of every row it last synced (`syncMeta`), so it only uploads rows that really changed and can tell
 * a local edit from a remote one. Rules:
 *  - Pull first, then push.
 *  - If a row changed on this device and in the cloud, this device's edit wins (it gets pushed).
 *  - Deletes are uploaded as tombstones so other devices remove the row too.
 *  - Files (assets) go to Supabase Storage at <world id>/<asset id>.
 * Other devices hear that something changed over a private Realtime channel only the world's GMs may
 * listen on (20261231200000_gms_hear_changes.sql), and fetch it within a few seconds. Where the server
 * refuses the channel, or it drops, the slow poll brings the change instead. `listening` says which it is.
 *
 * Cost: a sync only downloads rows changed since the last one, and only uploads rows whose
 * fingerprint changed, so a quiet world costs almost nothing. The safety-net poll runs every few
 * minutes and skips hidden tabs; edits wait for a short pause in typing before syncing. An ordinary
 * sync after an edit reads and compares only the rows the database says changed (src/cloud/changes.ts);
 * every row of a world is read the first time it syncs after the app opens, after a problem, when the
 * app comes back to the front, on the safety-net poll and when a button asks for a sync.
 */

/** How long after the last local edit to sync (typing keeps pushing it back). */
const EDIT_DELAY = 3000
/** The safety-net check, in case a Realtime message was missed. Paused while the app is hidden. */
const POLL_EVERY = 5 * 60_000

export const SYNCED_TABLES = ['worlds', 'campaigns', 'entities', 'maps', 'pins', 'sessions', 'assets', 'boards', 'sounds', 'reputation'] as const
type SyncedTable = (typeof SYNCED_TABLES)[number]
/**
 * The kinds of row in the cloud: the device's own tables, and a session's transcripts, which are
 * cloud rows of their own but live in their session on the device (src/cloud/transcriptRows.ts).
 */
type CloudTable = SyncedTable | typeof TRANSCRIPTS

/** The rows changed on this device since the last sync, as the database tells it (every tab's saves). */
const changes = changeCollector(db.name, SYNCED_TABLES)
/** When each world was last read whole and synced without a problem, this app session. */
const scanned = new Map<string, number>()
/** This device has now sent everything it has of a world: from here on, a row with no note is one made since (see keepNews). */
const markSentWhole = (worldId: string) =>
  db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      if (w.cloud?.enabled && !w.cloud.sentWhole) w.cloud = { ...w.cloud, sentWhole: true }
    })
/** How long an ordinary sync may go on reading only changed rows before it reads a world whole again. */
const WHOLE_EVERY = POLL_EVERY
/** The next sync reads every row of every world (a button, the poll, the app back in front). */
let wholeNext = false
/** Each world's files that couldn't upload, and its files this device couldn't download, as the last whole read found them. */
const failedBefore = new Map<string, Map<string, string>>()
const missingBefore = new Map<string, number>()
/** Each world's things the cloud has no room for (its limits, src/cloud/cloudLimits.ts): kept here, tried again on each whole read. */
const heldRows = new Map<string, Held>()

interface Row {
  table: CloudTable
  id: string
  data: Record<string, unknown>
  blob?: Blob
}

export type SyncState = {
  status: 'off' | 'idle' | 'syncing' | 'offline' | 'error'
  lastSync?: number
  message?: string
  /** The worlds whose last sync left files that couldn't upload (so the account doesn't have them). */
  unsent?: string[]
  /** Another tab of this browser is syncing, and this one is waiting its turn. */
  waiting?: boolean
  /** What the last sync read to find what changed: rows compared, and worlds read whole. */
  looked?: { rows: number; whole: number }
  /** The worlds whose changes elsewhere are heard of as they happen, right now: the others wait for the next look. */
  listening?: string[]
}

// ---------- status store (read by React with useSyncExternalStore) ----------

let state: SyncState = { status: 'off' }
const listeners = new Set<() => void>()
const setState = (s: Partial<SyncState>) => {
  state = { ...state, ...s }
  listeners.forEach((l) => l())
}
export const syncStore = {
  get: () => state,
  subscribe: (l: () => void) => {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

// ---------- notes about a clash between two devices: kept until someone closes them ----------

/**
 * A sync's note lives in the sync state, and the next sync (half a second later, after hearing its
 * own writes) wipes it. For "you changed this on two devices, and the other version is in History"
 * that made a silent overwrite of it (DATASAFE-1), so those notes also go out as a warning that
 * stays until it is closed. They are kept on the device as well: the tab that syncs may be one in
 * the background, or be reloaded before anyone looks, and every tab of this device shows them.
 */
const CLASH_NOTES = 'atlas.sync.clashNotes'
function clashNotes(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(CLASH_NOTES) ?? '[]')
    return Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string') : []
  } catch {
    return []
  }
}
function keepClashNotes(list: string[]) {
  try {
    if (list.length) localStorage.setItem(CLASH_NOTES, JSON.stringify(list.slice(-20)))
    else localStorage.removeItem(CLASH_NOTES)
  } catch {
    // Storage blocked: this tab still shows the note until it is closed.
  }
}
let shownClashNotes: string[] = []
/** Shows the notes waiting on this device, and takes away the ones closed in another tab. */
function showWaitingClashNotes() {
  const now = clashNotes()
  for (const t of shownClashNotes) if (!now.includes(t)) dropWarning(t)
  for (const text of now)
    if (!shownClashNotes.includes(text))
      warnUntilClosed(text, {
        onClose: () => {
          shownClashNotes = shownClashNotes.filter((t) => t !== text)
          keepClashNotes(clashNotes().filter((t) => t !== text))
        },
      })
  shownClashNotes = now
}
function clashNote(text: string) {
  keepClashNotes([...clashNotes().filter((t) => t !== text), text])
  // Storage blocked: nothing was kept, so it is shown from here.
  if (!clashNotes().includes(text)) return warnUntilClosed(text)
  showWaitingClashNotes()
}
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => e.key === CLASH_NOTES && showWaitingClashNotes())

// ---------- when each world was last pulled on this device ----------

const pulledKey = (worldId: string) => `atlas.pulled.${worldId}`
const pulledMemory = new Map<string, number>()
const pulledListeners = new Set<() => void>()
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => e.key?.startsWith('atlas.pulled.') && pulledListeners.forEach((l) => l()))

/** A world's changes were just pulled here (in whichever tab of this device syncs): noted on the device, for a page that waits for it (the master screen). */
function notePulled(worldId: string) {
  const now = Date.now()
  pulledMemory.set(worldId, now)
  try {
    localStorage.setItem(pulledKey(worldId), String(now))
  } catch {
    // Storage blocked: this tab remembers.
  }
  pulledListeners.forEach((l) => l())
}

/** When a world's changes were last pulled on this device (0: not that this device knows). */
export function pulledAt(worldId: string) {
  try {
    const v = Number(localStorage.getItem(pulledKey(worldId)))
    if (v > 0) return v
  } catch {
    // Storage blocked: what this tab remembers.
  }
  return pulledMemory.get(worldId) ?? 0
}

/** Calls fn when a world's changes may have just been pulled on this device (any tab). Returns a function that stops it. */
export function onPulled(fn: () => void) {
  pulledListeners.add(fn)
  return () => void pulledListeners.delete(fn)
}

// ---------- helpers ----------

export { stableStringify }
const fingerprint = (data: unknown) => stableStringify(data)
const metaKey = (table: string, id: string) => `${table}:${id}`

/**
 * Half an emoji (DATASAFE-9). An emoji is kept as two halves, and a name cut to 60 or 80 characters
 * can end on the first. The device keeps that; the cloud refuses the row every time, and the world
 * stops syncing with an error nobody could read. A half on its own is dropped on the way up.
 */
function wholeChars(s: string) {
  if (!/[\uD800-\uDFFF]/.test(s)) return s
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) out += s[i] + s[++i]
    } else if (c < 0xdc00 || c > 0xdfff) out += s[i]
  }
  return out
}

/**
 * Text with a "nothing" character in it (it comes along when copying from some PDFs) is refused by
 * the cloud, and one such row would stop the whole world syncing, so those characters are dropped.
 * Returns the same object when there's nothing to drop.
 */
function withoutNul<T>(v: T): T {
  if (typeof v === 'string') return wholeChars(v.includes('\0') ? v.replaceAll('\0', '') : v) as T
  if (!v || typeof v !== 'object' || v instanceof Blob) return v
  if (Array.isArray(v)) {
    const out = v.map(withoutNul)
    return (out.some((x, i) => x !== v[i]) ? out : v) as T
  }
  let out: Record<string, unknown> | undefined
  for (const [k, x] of Object.entries(v)) {
    const y = withoutNul(x)
    if (y !== x) (out ??= { ...(v as Record<string, unknown>) })[k] = y
  }
  return (out ?? v) as T
}

/** The parts of a row that are uploaded: device-only fields and file contents are left out. */
function toData(table: SyncedTable, row: Record<string, unknown>): Record<string, unknown> {
  if (table === 'worlds') {
    const { cloud: _c, shared: _s, ...rest } = row as unknown as World
    return withoutNul(rest as unknown as Record<string, unknown>)
  }
  if (table === 'assets') {
    const { blob: _b, ...rest } = row as unknown as Asset
    return withoutNul(rest as unknown as Record<string, unknown>)
  }
  // A session's transcripts go up as rows of their own.
  // (An older version of the app keeps the mark that says whose sends are in it: src/cloud/ownSends.ts.)
  if (table === 'sessions') return withoutNul(sessionWithoutTranscripts(takeMark(row).data))
  return withoutNul(row)
}

/** A session's transcripts as cloud rows. */
const transcriptsOf = (session: Record<string, unknown>): Row[] => transcriptRows(session).map(({ id, data }) => ({ table: TRANSCRIPTS, id, data: withoutNul(data) }))
/** Where a world's transcripts' sync notes are filed (see transcriptWorld). */
const TW = transcriptWorld
/** The sync notes of a session's transcripts, whatever their recordings (a transcript gone since is among them). */
const transcriptMetas = async (worldId: string, sessionId: string) =>
  (
    await db.syncMeta
      .where('key')
      .between(`${TRANSCRIPTS}:${sessionId}/`, `${TRANSCRIPTS}:${sessionId}/\uffff`)
      .toArray()
  ).filter((m) => m.worldId === TW(worldId))

/**
 * A row's sync note with the copy it starts from. A note written before notes kept one (and the one of a world just
 * put down to be downloaded over) has only its fingerprint; that is the row itself, written out with its keys in
 * order, so the copy is read back from it. Then “changed here since?” and a merge work for it as for any other.
 * An older version of the app also kept a session with the mark that says whose sends are in it: set apart here.
 * Never a file's (one that couldn't upload has the fingerprint of what is still to go up), nor a deleted row's.
 */
function fullNote<M extends SyncMeta | undefined>(meta: M): M {
  if (!meta || meta.deleted || meta.failed || meta.key.startsWith('assets:') || meta.key.startsWith(`${TRANSCRIPTS}:`)) return meta
  let base = meta.base
  if (!base && meta.hash.startsWith('{'))
    try {
      base = JSON.parse(meta.hash) as Record<string, unknown>
    } catch {
      // Not a row written out: nothing to start from (keepNews keeps the other version then).
    }
  if (!base) return meta
  if (meta.key.startsWith('sessions:') && 'sends' in base) {
    const { data, sends } = takeMark(base)
    return { ...meta, base: data, hash: meta.hash === fingerprint(base) ? fingerprint(data) : meta.hash, sends: meta.sends ?? sends }
  }
  return base === meta.base ? meta : { ...meta, base }
}

/**
 * A session's sync note as this version keeps it. One written by an older version (or by a tab
 * still running one) holds the session as it was last synced with its transcripts inside. They
 * become notes of their own, each starting from what was last synced of it (so an edit made here
 * since still counts as one, and one made elsewhere since isn't taken for one here), and still to go
 * up as rows; the session's note keeps the session without them, so the rest of it is compared and
 * merged as before. One taken off here since that sync is marked to go up as deleted.
 */
async function newStyleSessionMeta(worldId: string, note: SyncMeta | undefined): Promise<{ meta: SyncMeta | undefined; made: SyncMeta[] }> {
  const meta = fullNote(note)
  if (!meta?.base || meta.deleted || meta.worldId !== worldId || !meta.key.startsWith('sessions:')) return { meta, made: [] }
  const base = sessionWithoutTranscripts(meta.base)
  if (base === meta.base) return { meta, made: [] }
  const sessionId = meta.key.slice('sessions:'.length)
  const next: SyncMeta = { ...meta, base, hash: meta.hash === fingerprint(meta.base) ? fingerprint(base) : meta.hash }
  const made: SyncMeta[] = []
  await db.transaction('rw', db.sessions, db.syncMeta, async () => {
    const have = new Set((await transcriptMetas(worldId, sessionId)).map((m) => m.key))
    const local = await db.sessions.get(sessionId)
    const recordings = local?.worldId === worldId ? local.recordings : []
    for (const { id, data } of transcriptRows({ ...meta.base!, id: sessionId, worldId })) {
      const key = metaKey(TRANSCRIPTS, id)
      if (have.has(key)) continue
      made.push({ key, worldId: TW(worldId), hash: UNSENT, base: withoutNul(data) })
      if (recordings.some((r) => r.assetId === data.assetId && !r.transcript)) markTranscriptGone(id)
    }
    await db.syncMeta.bulkPut([...made, next])
  })
  return { meta: next, made }
}

/** Whether a session's note holds its transcripts (an older version's: newStyleSessionMeta). */
function holdsTranscripts(m: SyncMeta) {
  if (!m.key.startsWith('sessions:') || m.deleted) return false
  const { base } = fullNote(m)
  return !!base && sessionWithoutTranscripts(base) !== base
}

/** Every session's note of a world as this version keeps it (newStyleSessionMeta), with the notes it made. */
async function newStyleSessionMetas(worldId: string) {
  const old = await db.syncMeta
    .where({ worldId })
    .filter(holdsTranscripts)
    .toArray()
  const out: SyncMeta[] = []
  for (const m of old) {
    const { meta, made } = await newStyleSessionMeta(worldId, m)
    out.push(...(meta ? [meta] : []), ...made)
  }
  return out
}

const tableOf = (t: SyncedTable) => db[t] as unknown as Dexie.Table<Record<string, unknown>, string>

/**
 * An older version of the app kept a session with the mark it came down with (whose sends are in it). It belongs in
 * the cloud alone: taken off here, so no backup holds it.
 */
async function takeMarksOff(ids: string[]) {
  if (ids.length) await quietly(() => db.sessions.where('id').anyOf(ids).modify((s) => void delete (s as { sends?: Sends }).sends))
}

async function localRows(worldId: string): Promise<Row[]> {
  const out: Row[] = []
  const world = await db.worlds.get(worldId)
  if (world) out.push({ table: 'worlds', id: world.id, data: toData('worlds', world as never) })
  for (const table of ['campaigns', 'entities', 'maps', 'pins', 'sessions', 'boards', 'sounds', 'reputation'] as const) {
    const rows = await tableOf(table).where({ worldId }).toArray()
    if (table === 'sessions') await takeMarksOff(rows.filter((r) => 'sends' in r).map((r) => r.id as string))
    for (const r of rows) {
      out.push({ table, id: r.id as string, data: toData(table, r) })
      if (table === 'sessions') out.push(...transcriptsOf(r))
    }
  }
  for (const a of await db.assets.where({ worldId }).toArray())
    out.push({ table: 'assets', id: a.id, data: toData('assets', a as never), blob: a.blob })
  return out
}

/** This world's rows among those changed since the last sync (the rest are another world's, or deleted). */
async function changedRows(worldId: string, look: Changes): Promise<Row[]> {
  const out: Row[] = []
  for (const [name, ids] of look.rows) {
    const table = name as SyncedTable
    if (table === 'worlds') {
      const world = ids.has(worldId) ? await db.worlds.get(worldId) : undefined
      if (world) out.push({ table, id: world.id, data: toData(table, world as never) })
      continue
    }
    for (const r of await tableOf(table).bulkGet([...ids])) {
      if (!r || r.worldId !== worldId) continue
      out.push({ table, id: r.id as string, data: toData(table, r), blob: table === 'assets' ? (r.blob as Blob | undefined) : undefined })
      if (table === 'sessions') out.push(...transcriptsOf(r))
    }
  }
  return out
}

const storagePath = (worldId: string, assetId: string) => `${worldId}/${assetId}`

/** Rows this device just uploaded (when, and what), so their Realtime echoes don't trigger another sync. */
const justPushed = new Map<string, { at: number; sig: string }>()
/** What a row's upload looked like, to tell its echo from another device's change to the same row. */
const signature = (data: unknown, deleted: boolean) => (deleted ? 'deleted' : fingerprint(data))

// ---------- pull / push ----------

/** Each pull re-reads the last minute too: a save that began before the last pull but finished after it would otherwise be missed. */
const OVERLAP_MS = 60_000
/**
 * Raised to make every device read its synced worlds from the start once. v2: earlier pulls could
 * skip rows. (When transcripts became rows of their own, each world was read from the start once
 * more: that is `cloud.transcriptRows`, not a v3, because a tab still running an older version
 * writes its own version back, and the two tabs would take turns reading everything.)
 */
const PULL_VERSION = 2
/**
 * Files that failed to download, and how often; a file is retried on later pulls a few times, then
 * left until the app next opens (it's remembered in syncMeta as DOWNLOAD_FAILED, and counted in the
 * sync message so it isn't silently missing).
 */
const downloadTries = new Map<string, number>()
export const DOWNLOAD_FAILED = 'download'
/** Files from other devices this one had no room to keep, by world, this sync (for its note). */
const noRoom = new Map<string, number>()
/**
 * Files that failed to upload, and how often this run. One that failed (a dropped connection, a
 * server hiccup) is tried again on the next few syncs, then left until the app next opens; one
 * that's too big waits until it changes. Until it's up it's named in every sync's note, so nothing
 * looks saved that isn't (and "Sign out and remove everything" warns about it).
 */
const uploadTries = new Map<string, number>()
const UPLOAD_TRIES = 5

/** By sync key: when this tab last sent a players' picture (see PICTURE_EVERY in src/cloud/pictureHold.ts). */
const pictureSent = new Map<string, number>()
let pictureLater: { at: number; timer: ReturnType<typeof setTimeout> } | undefined

/** Whether a changed picture waits (pictureWait): if so, a sync is set for when it may go. */
function pictureWaits(key: string, id: string, uploaded: boolean, party: ReadonlySet<string>) {
  const now = Date.now()
  const at = pictureWait(id, uploaded, party, pictureSent.get(key), now)
  if (at === undefined) return false
  if (!pictureLater || pictureLater.at > at) {
    if (pictureLater) clearTimeout(pictureLater.timer)
    pictureLater = {
      at,
      timer: setTimeout(() => {
        pictureLater = undefined
        schedule(0)
      }, at - now),
    }
  }
  return true
}
const TOO_BIG = 'too big: a file can be up to 50 MB'
/** An upload that failed (not a download): its newer copy is still to go up. */
const uploadFailed = (meta: SyncMeta | undefined) => !!meta?.failed && meta.failed !== DOWNLOAD_FAILED && meta.failed !== WAITING
/** A transcript that came before its session (or its recording) reached this device: kept in its sync note until they come. */
const WAITING = 'waiting for its session'
/** A sync note's hash for a transcript the cloud has only inside its session's row (an older version's): still to go up as a row. */
const UNSENT = 'not a row in the cloud yet'
/** A session's sync note's hash once its row in the cloud is found to hold transcripts: sent again without them. */
const INSIDE = 'transcripts inside'

/** Things deleted on another device that a pull removed here, so they can go in the bin. */
type Removed = Parameters<typeof binRemovedElsewhere>[1]
const BINNED = new Set<string>(['campaigns', 'sessions', 'assets', 'boards', 'sounds', 'maps', 'pins'])

type Pulled = { table_name: CloudTable; id: string; data: Record<string, unknown> | null; deleted: boolean; updated_at: string }

/** Files being fetched in the background after a world was downloaded: pulls leave them alone. */
const fetchingLater = new Set<string>()

/**
 * Pulls a world's changes. With `later`, files this device has no copy of yet aren't downloaded
 * here but collected in it, so the world can open first (see downloadCloudWorld).
 */
async function pullWorld(worldId: string, later?: Pulled[]) {
  const removed: Removed = []
  const world = await db.worlds.get(worldId)
  const last = (world?.cloud?.pullVersion ?? 1) >= PULL_VERSION && world?.cloud?.transcriptRows ? world?.cloud?.lastPulledAt : undefined
  // The first pull since transcripts became rows of their own: what was last synced of each moves into its own note first.
  if (world?.cloud && !world.cloud.transcriptRows) await newStyleSessionMetas(worldId)
  // The cloud gives times to the microsecond, which some browsers can't read: keep milliseconds.
  const lastMs = last ? Date.parse(last.replace(/(\.\d{3})\d+/, '$1')) : NaN
  const since = Number.isNaN(lastMs) ? '1970-01-01T00:00:00Z' : new Date(lastMs - OVERLAP_MS).toISOString()
  let newest = last ?? since
  let retryFrom: string | undefined
  // Rows saved together share a time, so pages are ordered by time, then kind and id, and each page
  // carries on from the exact row the last one ended at.
  let after: { at: string; table: string; id: string } | undefined
  // What waits, each row once: one changed again (or deleted) while the pull reads comes down twice, and the
  // later copy is the one that counts, whichever of these it is for (`lay`).
  const queue = () => new Map<string, Pulled>()
  // Fights and the pages of characters wait until everything is read, and are then kept together: a page
  // kept a moment before its fight would be copied onto it, and the hit would count twice (applyFights). A
  // pull cut off before that keeps none of them, and the next one starts from the same place.
  const fights = queue()
  const withFights = queue()
  // Ordinary rows are kept a hundred to a write: one write each drew the open screen again for every one, and
  // a fight waited for all of them.
  const plain = queue()
  // The maps and the world's own row (its list of pictures laid over maps) come after the pictures that go with
  // them: a list that is here before its picture looks like a picture gone wrong (src/pictureSettle.ts).
  const mapsAndWorld = queue()
  // Files come last, one after another: a hit, or a page, never waits for a picture.
  const files = queue()
  const lay = (to: Map<string, Pulled> | undefined, key: string, rec: Pulled) => {
    for (const q of [fights, withFights, plain, mapsAndWorld, files]) q.delete(key)
    to?.set(key, rec)
  }
  const keepRows = async (from: Map<string, Pulled>) => {
    const rows = [...from.values()]
    from.clear()
    for (let i = 0; i < rows.length; i += 100)
      await keepNews(
        worldId,
        rows
          .slice(i, i + 100)
          .filter((r) => rowOf(worldId, r.table_name as SyncedTable, r.id, r.data) || !leftOut(r.table_name, r.id))
          .map((r) => newsOf(r.table_name as MergedTable, r.id, r.data!)),
      )
  }
  const keepFiles = async (recs: Pulled[]) => {
    for (const rec of recs) {
      const key = metaKey(rec.table_name, rec.id)
      // One left for later (or already on its way), or one that couldn't be fetched, holds the next pull back to it.
      const leave = fetchingLater.has(key) || (!!later && !(await db.assets.get(rec.id)))
      if (leave && !fetchingLater.has(key)) later?.push(rec)
      if (!leave) {
        if (await applyRemote(worldId, rec.table_name, rec.id, rec.data, rec.deleted)) continue
        const tries = (downloadTries.get(key) ?? 0) + 1
        downloadTries.set(key, tries)
        if (tries >= 5) {
          // Given up for now. With no copy here at all, remember it, so it's counted and tried again next time.
          if (!(await db.assets.get(rec.id))) await db.syncMeta.put({ key, worldId, hash: '', deleted: true, failed: DOWNLOAD_FAILED })
          continue
        }
      }
      if (!retryFrom || rec.updated_at < retryFrom) retryFrom = rec.updated_at
    }
  }
  for (;;) {
    let query = supabase.from('records').select('table_name, id, data, deleted, updated_at').eq('world_id', worldId).gte('updated_at', since)
    if (after) {
      const at = `"${after.at}"`
      query = query.or(
        `updated_at.gt.${at},and(updated_at.eq.${at},table_name.gt."${after.table}"),and(updated_at.eq.${at},table_name.eq."${after.table}",id.gt."${after.id}")`,
      )
    }
    const { data, error } = await query.order('updated_at').order('table_name').order('id').limit(500)
    if (error) throw error
    if (!data.length) break
    for (const rec of data as Pulled[]) {
      const key = metaKey(rec.table_name, rec.id)
      after = { at: rec.updated_at, table: rec.table_name, id: rec.id }
      if (rec.updated_at > newest) newest = rec.updated_at
      if (rec.table_name === 'maps' || rec.table_name === 'assets' || rec.table_name === 'worlds') mapsCame.add(worldId)
      if (ofFight(rec)) lay(fights, key, rec)
      else if (!rec.deleted && rec.data && (rec.table_name === 'maps' || rec.table_name === 'worlds')) lay(mapsAndWorld, key, rec)
      else if (!rec.deleted && rec.data && rec.table_name === 'assets') lay(files, key, rec)
      else if (!rec.deleted && rec.data && PLAIN.has(rec.table_name)) {
        lay(plain, key, rec)
        if (plain.size >= 100) await keepRows(plain)
      }
      // A transcript of a session that waits comes after it.
      else if (rec.table_name === TRANSCRIPTS && fights.has(metaKey('sessions', rec.id.slice(0, rec.id.indexOf('/'))))) lay(withFights, key, rec)
      else {
        lay(undefined, key, rec)
        await applyRemote(worldId, rec.table_name, rec.id, rec.data, rec.deleted, removed)
      }
    }
    if (data.length < 500) break
  }
  await keepRows(plain)
  await applyFights(worldId, [...fights.values()])
  for (const rec of withFights.values()) await applyRemote(worldId, rec.table_name, rec.id, rec.data, rec.deleted, removed)
  if (removed.length) await binRemovedElsewhere(worldId, removed)
  const ofMaps = filesOfMaps([...mapsAndWorld.values()])
  const isOfMap = (rec: Pulled) => ofMaps.has(rec.id) || isPlayersPicture(rec.data!)
  await keepFiles([...files.values()].filter(isOfMap))
  await keepRows(mapsAndWorld)
  const others = [...files.values()].filter((rec) => !isOfMap(rec))
  // The rows are kept, so what clashed is told now: the app may be closed before the last picture is here.
  if (others.length) toldInPull.set(worldId, [...(toldInPull.get(worldId) ?? []), ...(await tellClashes(worldId))])
  await keepFiles(others)
  // A file that couldn't be fetched holds the next pull back to it, so it's tried again.
  const pulledTo = retryFrom ?? newest
  const latest = await db.worlds.get(worldId)
  // Only while still syncing: if the GM stopped syncing (or deleted the cloud copy) meanwhile, it stays off.
  if (latest?.cloud?.enabled && (latest.cloud.lastPulledAt !== pulledTo || latest.cloud.pullVersion !== PULL_VERSION || !latest.cloud.transcriptRows))
    await db.worlds.update(worldId, { cloud: { ...latest.cloud, lastPulledAt: pulledTo, pullVersion: PULL_VERSION, transcriptRows: true } })
}

/** The files these maps, and the pictures laid over maps in this world's row, are drawn from. */
function filesOfMaps(rows: Pulled[]) {
  const ids = new Set<unknown>()
  for (const { table_name, data } of rows) {
    if (table_name === 'maps') {
      ids.add(data?.imageId).add(data?.playerImageId).add((data?.fog as { imageId?: string } | null | undefined)?.imageId)
      continue
    }
    const over = (data?.gmScreen as { pictureLayers?: unknown } | null | undefined)?.pictureLayers
    for (const list of over && typeof over === 'object' ? Object.values(over) : []) if (Array.isArray(list)) for (const l of list) ids.add((l as { imageId?: string } | null)?.imageId)
  }
  return ids as Set<string>
}

/** Files this device gave up downloading: tried once more each time the app opens (and syncs this world). */
const retriedMissing = new Set<string>()
async function retryMissing(worldId: string) {
  if (retriedMissing.has(worldId)) return
  retriedMissing.add(worldId)
  const keys = (await db.syncMeta.where({ worldId }).filter((m) => m.failed === DOWNLOAD_FAILED).toArray()).map((m) => m.key)
  const ids = keys.filter((k) => k.startsWith('assets:')).map((k) => k.slice('assets:'.length))
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('records').select('table_name, id, data, deleted').eq('world_id', worldId).eq('table_name', 'assets').in('id', ids.slice(i, i + 100))
    if (error) throw error
    for (const rec of data as { id: string; data: Record<string, unknown> | null; deleted: boolean }[]) {
      downloadTries.delete(metaKey('assets', rec.id))
      await applyRemote(worldId, 'assets', rec.id, rec.data, rec.deleted)
    }
  }
}

/** Parts of a session, board or world in plain words, for the sync note. */
const PART_NAMES: Record<string, string> = {
  notes: 'plan',
  happened: 'what happened',
  prep: 'prep',
  lectern: 'Lectern',
  recap: 'recap',
  cards: 'cards',
  strings: 'strings',
  highlights: 'highlights',
  gmScreen: 'GM-only things',
  calendar: 'calendar',
  drawing: 'drawing',
  fog: 'fog',
  description: 'description',
  schedule: 'dates',
  note: 'note',
  history: 'history',
}
/** Clashes this sync kept the other version of, per world, for the sync note. */
const keptTheirs = new Map<string, string[]>()
/** Pages both devices changed in the same place this sync: the other version is in each page's History. */
const keptInHistory = new Map<string, string[]>()

/** What a row is called in the sync note and in Recently deleted. */
function clashName(table: SyncedTable, theirs: Record<string, unknown>) {
  const named = (fallback: string) => String(theirs.name || theirs.label || theirs.title || fallback)
  switch (table) {
    case 'sessions':
      return `#${theirs.number ?? ''} ${theirs.title ?? ''}`.trim()
    case 'worlds':
      return `${theirs.name ?? 'The world'}’s settings`
    case 'maps':
      return `The map “${named('Untitled')}”`
    case 'pins':
      return theirs.picture ? 'An earlier picture of a map, as players have it' : `A pin (${named('no name')})`
    case 'campaigns':
      return `The campaign “${named('Untitled')}”`
    case 'boards':
      return named('A corkboard')
    case 'sounds':
      return `The sound “${named('Untitled')}”`
    case 'reputation':
      return `Reputation with ${named('someone')}`
    default:
      return named(table)
  }
}

/**
 * Both devices changed the same part of something (a map's drawing, a pin's note, a campaign's
 * plan, a session): this device's version is kept (and sent), and the other device's version of
 * those parts goes in Recently deleted, as "changed on another device", so the GM can look at it
 * and bring it back. A page keeps the other version in its History instead (see applyRemote).
 */
async function keepTheirs(worldId: string, table: SyncedTable, theirs: Record<string, unknown>, clashed: string[]) {
  const label = `${clashName(table, theirs)} (${clashed.map((k) => PART_NAMES[k] ?? k).join(', ')})`
  await db.bin.add({ id: newId(), worldId, at: Date.now(), kind: 'conflict', label, rows: [{ table: table as Exclude<MergedTable, 'entities'>, rows: [theirs] }], fields: clashed })
  return label
}

/**
 * Whether a row from the cloud is the row it arrived as, and of the world being pulled: its own id
 * is the row's id, and it's the world itself or one of its things. Other devices write these rows
 * (a co-GM's, say), so this is checked before anything is kept.
 */
const rowOf = (worldId: string, table: SyncedTable, id: string, data: Record<string, unknown> | null) =>
  table === 'worlds' ? id === worldId && (!data || data.id === worldId) : !data || (data.id === id && data.worldId === worldId)

/** A row from the cloud that isn't what it says it is: left alone (it could change another world here). */
function leftOut(table: string, id: string) {
  console.warn(`Sync left out a ${table} row (${id}): it isn’t the row it claims to be, or it belongs to another world.`)
  return true
}

/** What another device sent, made safe to keep (see incoming.ts). A world's device-only parts never come from elsewhere. */
function cleanRow(table: SyncedTable, data: Record<string, unknown>) {
  if (table === 'worlds') {
    const { cloud: _c, shared: _s, ...rest } = data
    return cleanWorld(rest)
  }
  return table === 'maps' ? cleanMap(data) : table === 'entities' ? cleanEntity(data) : data
}

/**
 * Applies one row from the cloud. Returns false when its file couldn't be downloaded (try again later).
 * Rows it removes because they were deleted elsewhere are added to `removed`, for the bin.
 */
async function applyRemote(worldId: string, table: CloudTable, id: string, data: Record<string, unknown> | null, deleted: boolean, removed?: Removed): Promise<boolean> {
  if (table === TRANSCRIPTS) return applyTranscript(worldId, id, data, deleted)
  // A kind of row this version of the app doesn't know about: skip it rather than fail the whole sync.
  if (!SYNCED_TABLES.includes(table)) return true
  if (table !== 'sessions') return applyRow(worldId, table, id, data, deleted, removed)
  // A session saved by an older version of the app has its transcripts inside: the session is taken
  // without them, and each is taken as if it had come as a row of its own (still to go up as one).
  const inside = deleted || !data ? [] : transcriptRows(data)
  const wasHere = inside.length > 0 && !!(await db.sessions.get(id))
  const ok = await applyRow(worldId, table, id, data, deleted, removed)
  await sessionCame(worldId, id, deleted || !data, inside, wasHere)
  return ok
}

/** What follows a session's row: the transcripts that waited for it, and the ones that came inside it. */
async function sessionCame(worldId: string, id: string, gone: boolean, inside: ReturnType<typeof transcriptRows>, wasHere: boolean) {
  await afterSession(worldId, id, gone)
  for (const t of inside) await applyTranscript(worldId, t.id, withoutNul(t.data), false, wasHere ? 'session here' : 'session back')
  if (inside.length) {
    // And the cloud's copy of the session goes up again without them.
    const key = metaKey('sessions', id)
    const meta = await db.syncMeta.get(key)
    if (meta && !meta.deleted && meta.worldId === worldId && (await db.sessions.get(id))?.worldId === worldId) {
      await db.syncMeta.put({ ...meta, hash: INSIDE })
      // Looked at by the sync that follows this one, even if nothing here changed.
      changes.again('sessions', id)
      heardWhileQuiet = true
    }
  }
}

/** A session's row, with the transcripts this device has for it put back on its recordings. */
function keepTranscripts(row: Record<string, unknown>, local: Record<string, unknown> | undefined) {
  const have = local ? transcriptsIn(local) : undefined
  if (!have?.size || !Array.isArray(row.recordings)) return row
  return { ...row, recordings: (row.recordings as Record<string, unknown>[]).map((r) => (r && !r.transcript && typeof r.assetId === 'string' && have.has(r.assetId) ? { ...r, transcript: have.get(r.assetId) } : r)) }
}

/** Puts a transcript on (or, with none, takes it off) one recording of a session on this device. */
async function setTranscript(worldId: string, sessionId: string, assetId: string, transcript: Transcript | undefined) {
  await db.transaction('rw', db.sessions, async () => {
    const s = await db.sessions.get(sessionId)
    if (!s || s.worldId !== worldId) return
    const recordings = s.recordings.map((r) => {
      if (r.assetId !== assetId) return r
      if (transcript) return { ...r, transcript }
      const { transcript: _t, ...rest } = r
      return rest
    })
    await db.sessions.put({ ...s, recordings })
  })
}

/**
 * After a session's row from the cloud: transcripts that came before it (or before their recording)
 * go on its recordings. A session deleted elsewhere takes its transcripts' notes with it, so they
 * aren't sent up as deleted from here too: if it's brought back elsewhere they come back with it.
 */
async function afterSession(worldId: string, sessionId: string, gone: boolean) {
  const metas = await transcriptMetas(worldId, sessionId)
  if (!metas.length) return
  if (gone) {
    if (await db.sessions.get(sessionId)) {
      // Kept here, because it was changed here since (it goes up again): so do its transcripts, and
      // the cloud's deleting them doesn't take them off here. With no starting point, this device's copy wins.
      const live = metas.filter((m) => !m.deleted && !m.failed)
      if (live.length) await db.syncMeta.bulkPut(live.map((m) => ({ key: m.key, worldId: m.worldId, hash: UNSENT })))
      return
    }
    const live = metas.filter((m) => !m.deleted || m.failed)
    if (live.length) await db.syncMeta.bulkPut(live.map((m) => ({ key: m.key, worldId: m.worldId, hash: '', deleted: true })))
    return
  }
  const waiting = metas.filter((m) => m.failed === WAITING && m.base)
  if (!waiting.length) return
  await db.transaction('rw', db.sessions, db.syncMeta, async () => {
    const s = await db.sessions.get(sessionId)
    if (!s || s.worldId !== worldId) return
    const add = new Map<string, Transcript>()
    const arrived: SyncMeta[] = []
    for (const m of waiting) {
      const assetId = m.base!.assetId as string
      const r = s.recordings.find((x) => x.assetId === assetId)
      if (!r) continue
      if (!r.transcript && !transcriptGone(transcriptId(sessionId, assetId))) add.set(assetId, transcriptOf(m.base!))
      // What the cloud has of it, so a transcript this device had of its own (which it keeps) goes up over it.
      arrived.push({ key: m.key, worldId: m.worldId, hash: fingerprint(m.base), base: m.base })
    }
    if (add.size) await db.sessions.put({ ...s, recordings: s.recordings.map((r) => (add.has(r.assetId) ? { ...r, transcript: add.get(r.assetId) } : r)) })
    if (arrived.length) await db.syncMeta.bulkPut(arrived)
  })
}

/** Another device's version of a transcript, when both changed it: kept in Recently deleted, as a session's clashing part is. */
async function keepTheirTranscript(worldId: string, session: Session, assetId: string, theirs: Record<string, unknown>) {
  // Only that recording's transcript goes back on restore (`transcript`, src/bin.ts). The whole list
  // is kept all the same: a tab still on an older version puts back the whole list it finds.
  const copy = { ...session, recordings: session.recordings.map((r) => (r.assetId === assetId ? { ...r, transcript: transcriptOf(theirs) } : r)) }
  const label = `${clashName('sessions', copy as unknown as Record<string, unknown>)} (transcript)`
  await db.bin.add({ id: newId(), worldId, at: Date.now(), kind: 'conflict', label, rows: [{ table: 'sessions', rows: [copy] }], fields: ['recordings'], transcript: assetId })
  keptTheirs.set(worldId, [...(keptTheirs.get(worldId) ?? []), label])
}

/**
 * Applies one transcript from the cloud to its session's recording on this device (see
 * src/cloud/transcriptRows.ts). With `inside`, it came inside a session saved by an older version:
 * the cloud has no row of it yet, so whatever this device keeps of it still goes up as one.
 */
async function applyTranscript(
  worldId: string,
  id: string,
  data: Record<string, unknown> | null,
  deleted: boolean,
  inside?: 'session here' | 'session back',
): Promise<boolean> {
  const gone = deleted || !data
  if (!transcriptRowOk(id, worldId, gone ? null : data)) return leftOut(TRANSCRIPTS, id)
  const key = metaKey(TRANSCRIPTS, id)
  const sessionId = id.slice(0, id.indexOf('/'))
  const assetId = id.slice(id.indexOf('/') + 1)
  const session = await db.sessions.get(sessionId)
  if (session && session.worldId !== worldId) return leftOut(TRANSCRIPTS, id)
  // The session's note may still be an older version's, holding what was last synced of this one.
  if (session) await newStyleSessionMeta(worldId, await db.syncMeta.get(metaKey('sessions', sessionId)))
  const meta = await db.syncMeta.get(key)
  if (meta && meta.worldId !== TW(worldId)) return leftOut(TRANSCRIPTS, id)
  const theirs = gone ? undefined : cleanTranscript(withoutNul(data!))
  if (!gone && !theirs) return leftOut(TRANSCRIPTS, id)
  const recording = session?.recordings.find((r) => r.assetId === assetId)
  const mine = recording?.transcript && session ? transcriptsOf(session as unknown as Record<string, unknown>).find((r) => r.id === id)?.data : undefined
  const localHash = mine ? fingerprint(mine) : undefined
  const remoteHash = theirs ? fingerprint(theirs) : undefined
  /** What this device last synced of it (the starting point for "changed here" and "changed there"). */
  const synced = meta && !meta.deleted && !meta.failed ? meta.base : undefined
  const syncedHash = synced ? fingerprint(synced) : undefined
  /** The note for a copy of the cloud's: one that came inside a session isn't a row there yet. */
  const noteOf = (t: Record<string, unknown>, hash: string): SyncMeta => ({ key, worldId: TW(worldId), hash: inside && meta?.hash !== hash ? UNSENT : hash, base: t })

  // The cloud has this one as a row (or has it as deleted): a copy inside a session from a device
  // still on an older version is no news of it, only what that device last had, so it never goes
  // over a newer edit or brings back one deleted on purpose. If it differs, it's kept once in
  // Recently deleted, in case it was an edit made there. Unless the session itself has just come back
  // (deleted, then brought back on that device): then its transcripts come back with it.
  if (inside && meta && !meta.failed && meta.hash !== UNSENT && !(meta.deleted && inside === 'session back')) {
    if (theirs && session && remoteHash !== localHash && remoteHash !== syncedHash && remoteHash !== meta.seen) {
      await keepTheirTranscript(worldId, session as Session, assetId, theirs)
      await db.syncMeta.put({ ...meta, seen: remoteHash })
    }
    return true
  }

  // The same here as there.
  if (remoteHash && remoteHash === localHash) {
    if (syncedHash !== remoteHash || (!inside && meta!.hash !== remoteHash)) await db.syncMeta.put(noteOf(theirs!, remoteHash))
    markTranscriptGone(id, false)
    return true
  }
  // Deleted there, and not here either: nothing left to send.
  if (!theirs && !mine) {
    if (!meta?.deleted || meta.failed) await db.syncMeta.put({ key, worldId: TW(worldId), hash: '', deleted: true })
    markTranscriptGone(id, false)
    return true
  }
  // Changed here since the last sync, this device's copy goes up next and wins: taken off here (its
  // session or recording deleted, or the transcript itself on purpose), or edited. One missing from a
  // recording that is still here without being taken off on purpose was lost some other way, and isn't a change.
  const changedHere = mine ? !syncedHash || syncedHash !== localHash : !!synced && (!session || !recording || transcriptGone(id))
  if (changedHere) {
    // Changed there too: theirs is kept in Recently deleted, and becomes the starting point, so it's kept only once.
    if (mine && theirs && session && syncedHash !== remoteHash) {
      await keepTheirTranscript(worldId, session as Session, assetId, theirs)
      await db.syncMeta.put(noteOf(theirs, remoteHash!))
    }
    return true
  }
  if (!theirs) {
    if (recording?.transcript) await setTranscript(worldId, sessionId, assetId, undefined)
    await db.syncMeta.put({ key, worldId: TW(worldId), hash: '', deleted: true })
    markTranscriptGone(id, false)
    return true
  }
  if (!recording) {
    await db.syncMeta.put({ key, worldId: TW(worldId), hash: '', deleted: true, failed: WAITING, base: theirs })
    return true
  }
  await setTranscript(worldId, sessionId, assetId, transcriptOf(theirs))
  await db.syncMeta.put(noteOf(theirs, remoteHash!))
  markTranscriptGone(id, false)
  return true
}

/** A row that came down, with the mark a session came with set apart, made safe to compare and keep. */
interface News {
  table: MergedTable
  id: string
  data: Record<string, unknown>
  hash: string
  sends?: Sends
}
/** The tables whose rows are merged (a file is never: this device's copy wins). */
type MergedTable = Exclude<SyncedTable, 'assets'>
function newsOf(table: MergedTable, id: string, came: Record<string, unknown>): News {
  if (table !== 'sessions') {
    const data = cleanRow(table, came)
    return { table, id, data, hash: fingerprint(data) }
  }
  const { data, sends } = takeMark(came)
  const row = sessionWithoutTranscripts(data)
  return { table, id, data: row, hash: fingerprint(row), sends }
}
/** Whether it says something this device's note of it doesn't. The same session with another mark does: another device's 5 instead of this one's 5, say. */
const isNews = (n: News, meta: SyncMeta | undefined) => !meta || meta.hash !== n.hash || (n.table === 'sessions' && !same(n.sends ?? {}, meta.sends ?? {}))

/** Fighters whose hit points two devices left in a way no sum can settle, by world: the lower number stays, and the GM is told. */
const toCheck = new Map<string, Set<string>>()
/** Pictures over a map that two devices changed at once, by world: the GM is told who sees each now. */
const layersTold = new Map<string, Told['layers']>()
/** Worlds this sync read a map, a file or the list of layers of: every map's picture for players is looked at then (src/pictureSettle.ts). */
const mapsCame = new Set<string>()

/** The kinds of row that need nothing but to be merged and kept. */
const PLAIN = new Set<string>(['campaigns', 'entities', 'pins', 'boards', 'sounds', 'reputation'])
const isLiftRow = (n: News) => n.table === 'pins' && isLiftPin(n.data as unknown as Pin)
/** Whether a row that came down waits for the end of the pull: a fight with characters in it, or a character's page. */
const ofFight = (rec: Pulled) =>
  !rec.deleted && !!rec.data && ((rec.table_name === 'entities' && rec.data.type === 'pc') || (rec.table_name === 'sessions' && charactersIn(rec.data).length > 0))

/**
 * Keeps rows that came down, in one write that first reads what is here and noted now: a hit pressed in the
 * same moment is merged too instead of written over (DATASAFE-8), and a fight and its characters' pages are
 * never seen one without the other. What was done here since is put onto what came down
 * (src/cloud/ownSends.ts). Nothing outside the database may be waited for inside it.
 */
async function keepNews(worldId: string, news: News[]) {
  if (!news.length) return
  const tables = new Set<SyncedTable>(news.map((n) => n.table))
  // (Read before the transaction below, which may not hold the worlds.)
  const sentWhole = !!(await db.worlds.get(worldId))?.cloud?.sentWhole
  const by = thisDevice()
  /** Another device goes by this one's made-up name. */
  let twin = false
  const fight = news.some((n) => n.table === 'sessions' || (n.table === 'entities' && n.data.type === 'pc'))
  if (fight) (tables.add('sessions'), tables.add('entities'))
  const clashes: string[] = []
  const inHistory: string[] = []
  const say = told()
  await db.transaction('rw', [...[...tables].map(tableOf), db.syncMeta, db.history, db.bin], async () => {
    clashes.length = inHistory.length = 0
    twin = false
    say.check.clear()
    say.layers.clear()
    /** A row as it is here and noted here, read once. */
    const here = new Map<string, { raw?: Record<string, unknown>; mine?: Record<string, unknown>; meta?: SyncMeta; news?: News }>()
    const look = async (table: SyncedTable, id: string, n?: News) => {
      const key = metaKey(table, id)
      const had = here.get(key)
      if (had) return had
      const raw = await tableOf(table).get(id)
      const got = { raw, mine: raw && toData(table, raw), meta: fullNote(await db.syncMeta.get(key)), news: n }
      here.set(key, got)
      return got
    }
    const now = Date.now()
    const came: News[] = []
    /**
     * Changed here, or new here, with no copy to start from: nothing to put together with. This device's stands and
     * goes up; the other is kept to go back to, once, and the GM is told. (Not until this device has sent all it
     * has (cloud.sentWhole): in a world's first sync it sends its own copy over the cloud's because it was asked and said
     * so, wouldOverwriteCloud, and that can be cut off and carried on.) Which picture was painted for players from a
     * map is no change of it: each device paints its own (mergeFog says the same of the fog's).
     */
    const nothingToStartFrom = async (n: News, mine: Record<string, unknown>, first: boolean) => {
      if (first) return
      // (the pin of a picture with a layer lifted off is worked out on every device, and put right after this: src/pictureLifts.ts)
      const parts = isLiftRow(n) ? [] : [...new Set([...Object.keys(mine), ...Object.keys(n.data)])].filter((k) => k !== 'updatedAt' && !(n.table === 'maps' && k === 'playerImageId') && !same(unpainted(k, mine[k]), unpainted(k, n.data[k])))
      if (parts.length && n.table === 'entities') {
        await keepVersion({ ...(n.data as unknown as Entity) }, 'conflict')
        inHistory.push(`“${String(n.data.name ?? 'A page')}”`)
      } else if (parts.length) clashes.push(await keepTheirs(worldId, n.table, n.data, parts))
      await db.syncMeta.put({ key: metaKey(n.table, n.id), worldId, hash: n.hash, base: n.data, sends: n.sends })
      changes.again(n.table, n.id)
      heardWhileQuiet = true
    }
    for (const n of news) {
      const { raw, mine, meta } = await look(n.table, n.id)
      const at = here.get(metaKey(n.table, n.id))!
      if ((meta && meta.worldId !== worldId) || (raw && n.table !== 'worlds' && raw.worldId !== worldId)) {
        leftOut(n.table, n.id)
        continue
      }
      if (n.table === 'sessions' && stranger(meta, by, n.sends)) twin = true
      // Already seen (pulls overlap a little): nothing to do.
      if (!isNews(n, meta)) continue
      // Deleted here since the last sync: this device's delete wins, but their version of a page is kept in
      // its history, so "Recently deleted" brings back the newer one.
      if (!mine && meta && !meta.deleted) {
        if (n.table === 'entities') await keepVersion({ ...(n.data as unknown as Entity) }, 'deleted')
        continue
      }
      // No copy to start from: the same here as there is agreed; anything else, this device's stands.
      if (mine && !meta?.base && !meta?.own?.length) {
        if (fingerprint(mine) === n.hash) await db.syncMeta.put({ key: metaKey(n.table, n.id), worldId, hash: n.hash, base: n.data, sends: n.sends })
        else await nothingToStartFrom(n, mine, !meta && !sentWhole)
        continue
      }
      at.news = n
      came.push(n)
    }
    const meeting = (table: SyncedTable, id: string): Meeting => {
      const h = here.get(metaKey(table, id))!
      // (A note of something deleted holds nothing to start from.)
      return { id, mine: h.mine, meta: h.meta?.deleted ? undefined : h.meta, news: h.news }
    }
    const settled = new Map<string, Settled>()
    const keep = (table: SyncedTable, got: Map<string, Settled>) => got.forEach((v, id) => here.has(metaKey(table, id)) && settled.set(metaKey(table, id), v))
    const sessions = came.filter((n) => n.table === 'sessions').map((n) => n.id)
    const pages = came.filter((n) => n.table === 'entities' && n.data.type === 'pc').map((n) => n.id)
    if (sessions.length || pages.length) {
      // A character's page came without its fight (a player changed it): the fights being played that have them.
      if (pages.length)
        for (const s of await db.sessions.where({ worldId }).toArray()) {
          if (sessions.includes(s.id) || s.playedAt || !charactersIn(s as never).some((id) => pages.includes(id))) continue
          const { meta } = await look('sessions', s.id)
          if (s.startedAt || s.liveAt || s.lectern?.combat.activeId || meta?.own?.length) sessions.push(s.id)
        }
      // A fight came without its pages: they are here. And a page sent with a fight needs that fight's mark.
      for (const id of [...sessions]) {
        const h = here.get(metaKey('sessions', id))!
        for (const page of new Set([...charactersIn(h.mine), ...charactersIn(h.news?.data)])) if (!pages.includes(page) && (await look('entities', page)).mine) pages.push(page)
      }
      for (const id of [...pages])
        for (const w of here.get(metaKey('entities', id))!.meta?.own ?? []) if (w.with && !sessions.includes(w.with) && (await look('sessions', w.with)).mine) sessions.push(w.with)
      const got = meetFight(sessions.map((id) => meeting('sessions', id)), pages.map((id) => meeting('entities', id)), now, say)
      keep('sessions', new Map(sessions.map((id) => [id, got.get(id)!])))
      keep('entities', new Map(pages.map((id) => [id, got.get(id)!])))
    }
    for (const n of came) {
      const key = metaKey(n.table, n.id)
      if (settled.has(key)) continue
      const { mine, meta } = meeting(n.table, n.id)
      const m = mine && meet(n.table, meta ?? {}, mine, n.data, undefined, (s) => s.hash === n.hash, now, say)
      if (m && n.table === 'worlds') {
        // A picture over a map made GM only here, and shown again by a device that sent in the same moment: GM only still, and sent again.
        const gmScreen = whoSees(mine.gmScreen, n.data.gmScreen, m.merged.gmScreen, say)
        if (gmScreen !== m.merged.gmScreen) {
          m.merged = { ...m.merged, gmScreen }
          changes.again('worlds', n.id)
          heardWhileQuiet = true
        }
      }
      settled.set(key, m ? { ...m, row: m.merged } : { row: n.data, clashed: [], note: { base: n.data } })
    }
    for (const [key, got] of settled) {
      const table = key.slice(0, key.indexOf(':')) as MergedTable
      const { raw, mine, news: n } = here.get(key)!
      if (got.apart) {
        // Sent from here for the first time, never answered, and somebody else's row under the same name is there.
        if (n && mine) await nothingToStartFrom(n, mine, false)
        continue
      }
      if (n && got.clashed.length && !isLiftRow(n)) {
        // Where both changed the same part this device's edit wins; keep the other version to go back to
        // (a page's in its History, anything else in Recently deleted).
        if (table === 'entities') {
          await keepVersion({ ...(n.data as unknown as Entity) }, 'conflict')
          inHistory.push(`“${String(n.data.name ?? 'A page')}”`)
        } else clashes.push(await keepTheirs(worldId, table, n.data, got.clashed))
      }
      if (!mine || !same(got.row, mine)) {
        // Keep this device's copy of a page before another device's change replaces it.
        if (n && raw && table === 'entities' && same(got.row, n.data)) await keepVersion(raw as unknown as Entity, 'synced')
        if (table === 'worlds')
          // Never switches sync back on: a world row only arrives for a world that's syncing (or being downloaded).
          await db.worlds.put({ ...(got.row as unknown as World), cloud: (raw as unknown as World | undefined)?.cloud, ...(raw?.shared ? { shared: raw.shared as World['shared'] } : {}) })
        else await tableOf(table).put(table === 'sessions' ? keepTranscripts(got.row, raw) : got.row)
      } else if (table === 'sessions' && raw && 'sends' in raw) await tableOf(table).put(takeMark(raw).data)
      if (n) await db.syncMeta.put({ key, worldId, hash: n.hash, ...got.note })
    }
  })
  if (twin) newDeviceName()
  if (clashes.length) keptTheirs.set(worldId, [...(keptTheirs.get(worldId) ?? []), ...clashes])
  if (inHistory.length) keptInHistory.set(worldId, [...(keptInHistory.get(worldId) ?? []), ...inHistory])
  if (say.layers.size) layersTold.set(worldId, new Map([...(layersTold.get(worldId) ?? []), ...say.layers]))
  if (say.check.size) toCheck.set(worldId, new Set([...(toCheck.get(worldId) ?? []), ...say.check]))
}

/** Fights and characters' pages that came down, kept together (keepNews), each session with its transcripts after it. */
async function applyFights(worldId: string, recs: Pulled[]) {
  const news: News[] = []
  const came: { id: string; inside: ReturnType<typeof transcriptRows>; wasHere: boolean }[] = []
  for (const r of recs) {
    const table = r.table_name as MergedTable
    if (!rowOf(worldId, table, r.id, r.data)) {
      leftOut(table, r.id)
      continue
    }
    if (table === 'sessions') {
      const inside = transcriptRows(r.data!)
      came.push({ id: r.id, inside, wasHere: inside.length > 0 && !!(await db.sessions.get(r.id)) })
      // An older version's note on a session holds its transcripts: compared with it, every session with one would look edited here.
      await newStyleSessionMeta(worldId, await db.syncMeta.get(metaKey('sessions', r.id)))
    }
    news.push(newsOf(table, r.id, r.data!))
  }
  await keepNews(worldId, news)
  for (const s of came) await sessionCame(worldId, s.id, false, s.inside, s.wasHere)
}

/** Applies one row of the device's own tables from the cloud (applyRemote): merged with what is here (keepNews), or, for a file or something deleted, taken or left. */
async function applyRow(
  worldId: string,
  table: SyncedTable,
  id: string,
  data: Record<string, unknown> | null,
  deleted: boolean,
  removed?: Removed,
): Promise<boolean> {
  if (table !== 'assets' && data && !deleted) {
    if (!rowOf(worldId, table, id, data)) return leftOut(table, id)
    if (table === 'sessions') await newStyleSessionMeta(worldId, await db.syncMeta.get(metaKey(table, id)))
    await keepNews(worldId, [newsOf(table, id, data)])
    return true
  }
  const key = metaKey(table, id)
  let meta = await db.syncMeta.get(key)
  const local = await tableOf(table).get(id)
  // A row that isn't the one it came as, or that has the id of another world's row on this device,
  // could replace or delete that world's pages (or the world itself): it's left alone.
  if (!rowOf(worldId, table, id, data) || (meta && meta.worldId !== worldId) || (local && table !== 'worlds' && local.worldId !== worldId)) return leftOut(table, id)
  // An older version's note on a session holds its transcripts: compared with it, every session with one would look edited here.
  if (table === 'sessions') meta = (await newStyleSessionMeta(worldId, meta)).meta
  const localHash = local ? fingerprint(toData(table, local)) : undefined
  const remoteHash = deleted || !data ? undefined : fingerprint(data)

  // A file this device couldn't download has since been deleted: it's no longer missing.
  if (meta?.failed === DOWNLOAD_FAILED && !remoteHash) {
    await db.syncMeta.put({ key, worldId, hash: '', deleted: true })
    return true
  }

  // Nothing new for this device.
  if (remoteHash && remoteHash === localHash) {
    if (meta?.hash !== remoteHash || !meta.base) await db.syncMeta.put({ key, worldId, hash: remoteHash, base: data! })
    return true
  }
  // Already seen (pulls overlap a little): nothing to do.
  if (meta && (remoteHash ? meta.hash === remoteHash : meta.deleted)) return true
  // Edited here since the last sync (a file whose upload failed too: its newer copy is still to go up,
  // so the cloud's older one mustn't come back over it).
  const dirty = local ? !meta || meta.deleted || meta.hash !== localHash || uploadFailed(meta) : !!meta && !meta.deleted
  // (A file isn't merged, and what was changed here isn't deleted: this device's copy goes up next.)
  if (dirty) return true
  // Keep this device's copy of a page before another device's change replaces it.
  if (table === 'entities' && local) await keepVersion(local as unknown as Entity, deleted || !data ? 'deleted' : 'synced')

  if (deleted || !data) {
    if (local) {
      if (BINNED.has(table)) removed?.push({ table: table as Removed[number]['table'], row: await freshRow(local) })
      await tableOf(table).delete(id)
    }
    await db.syncMeta.put({ key, worldId, hash: '', deleted: true })
    return true
  }
  if (table === 'assets') {
    // Only the details changed (a new name or tags): keep the file already here instead of downloading it again.
    const have = local as unknown as Asset | undefined
    // (made afresh from its bytes, src/keptFiles.ts; one that can't be read is downloaded again)
    let file: Blob | null | undefined
    if (have?.blob && have.size === data.size && have.updatedAt === data.updatedAt) {
      file = await freshBlob(have.blob).catch(() => undefined)
      // Changed here while it was being read: that edit stays, and this one is looked at again by the next pull.
      const now = await tableOf(table).get(id)
      if (!now || fingerprint(toData(table, now)) !== localHash) return false
    }
    if (!file) {
      gotSomewhere()
      const { data: got, error } = await supabase.storage.from('assets').download(storagePath(worldId, id))
      if (error || !got) return false
      file = got
    }
    try {
      await db.assets.put({ ...(data as unknown as Asset), blob: file })
    } catch (err) {
      // No room on this device for the file, or the browser refused the picture: like a failed download, it's
      // tried again later, and the rest of the sync (this device's own edits included) carries on. The row
      // that was here is as it was.
      if (isDeviceFull(err)) noRoom.set(worldId, (noRoom.get(worldId) ?? 0) + 1)
      else if (!fileRefused(err)) throw err
      return false
    }
  }
  await db.syncMeta.put({ key, worldId, hash: remoteHash!, base: data })
  return true
}

/**
 * The part of a row that can reach players (roughly what `player_view` sends), or undefined when
 * they get none of it. Comparing it before and after a push tells whether players need to refresh:
 * GM-only pages, notes, prep and the Lectern change often and shouldn't make every player reload.
 */
function playerPart(table: string, data: Record<string, unknown> | null | undefined): unknown {
  if (!data) return undefined
  const without = (...keys: string[]) => Object.fromEntries(Object.entries(data).filter(([k]) => !keys.includes(k)))
  switch (table) {
    case 'worlds':
      return without('updatedAt')
    case 'campaigns':
      return data.visibility === 'gm' ? undefined : data
    case 'entities':
      // A page with a "reveal on" date counts too: players get it on that date without another save.
      if (data.visibility !== 'players' && !(data.revealedTo as unknown[] | undefined)?.length && typeof data.revealAt !== 'number') return undefined
      return without('gmNotes', 'gmTags', 'aliases', 'updatedAt')
    case 'maps':
      return data.visibility === 'players' ? without('drawing', 'updatedAt') : undefined
    case 'pins':
      // A GM-only pin shown to some players counts too, so ticking them (or a change to it) reaches them.
      return data.visibility === 'players' || (data.revealedTo as unknown[] | undefined)?.length ? data : undefined
    case 'reputation': {
      // Keep in step with what player_view sends of it (20261103000003_reputation.sql).
      const known = (list: unknown) => ((list as { known?: boolean }[] | undefined) ?? []).filter((x) => x.known)
      return { of: data.of, reach: data.reach, lean: data.lean, levels: data.levels, notes: known(data.notes), history: known(data.history) }
    }
    case 'sessions': {
      if (data.visibility !== 'players') return undefined
      // Keep in step with the session fields player_view sends (supabase/migrations): change both together.
      const { campaignId, number, title, date, worldDate, recap, entityIds, highlights, present } = data
      return { campaignId, number, title, date, worldDate, recap, entityIds, highlights, present }
    }
    default:
      return undefined
  }
}
const playersCare = (table: string, before: Record<string, unknown> | null | undefined, after: Record<string, unknown> | null | undefined) =>
  stableStringify(playerPart(table, before)) !== stableStringify(playerPart(table, after))

/** Pages on players' screens now: the one shown, or those among several shown at once. */
function pagesOnScreen(w: World | undefined) {
  const ids = new Set<string>()
  if (w?.showing?.entityId) ids.add(w.showing.entityId)
  const up = new Set(w?.spread?.items.map((i) => i.handoutId))
  for (const h of w?.handouts ?? []) if (h.entityId && up.has(h.id)) ids.add(h.entityId)
  return ids
}

/** Pictures players can receive: ones marked for players, plus those used by something they can see (map pictures are redrawn in place). */
function picturesForPlayers(rows: Row[]) {
  const ids = new Set<string>()
  const add = (id: unknown) => typeof id === 'string' && ids.add(id)
  const inText = (text: unknown) => typeof text === 'string' && [...text.matchAll(/asset:([0-9a-fA-F-]{36})/g)].forEach((m) => ids.add(m[1]))
  for (const { table, id, data: d } of rows) {
    if (table === 'assets' && d.visibility === 'players') ids.add(id)
    if (table === 'worlds') {
      add(d.coverId)
      add((d.showing as { assetId?: string } | null)?.assetId)
      add((d.sceneArt as { assetId?: string } | null)?.assetId)
      ;((d.handouts as { assetId?: string }[] | undefined) ?? []).forEach((h) => add(h.assetId))
    }
    if (table === 'maps' && d.visibility === 'players') {
      add(d.imageId)
      add(d.playerImageId)
      add((d.fog as { imageId?: string } | undefined)?.imageId)
    }
    if (table === 'entities' && playerPart(table, d)) {
      add(d.imageId)
      inText(d.body)
      inText(d.playerBody)
    }
    if (table === 'sessions' && d.visibility === 'players') inText(d.recap)
    if (table === 'pins' && playerPart(table, d)) inText(d.note)
  }
  return ids
}

type Upsert = { world_id: string; table_name: string; id: string; data: unknown; deleted: boolean }
/** One row to send, with what to remember once it's in the cloud. */
interface Send {
  upsert: Upsert
  meta: SyncMeta
  /** What to call it in a message, e.g. a page's name. */
  label: string
}
interface FileSend extends Send {
  blob: Blob
  /** A map picture players get as it is now: sent before the map rows (see pushWorld). */
  first: boolean
}

/** The map pictures players get once these rows are in the cloud (the players' copy or fogged one where there is one). */
function mapFacesForPlayers(rows: Row[]) {
  const ids = new Set<string>()
  for (const { table, data: d } of rows) {
    if (table !== 'maps' || d.visibility !== 'players') continue
    const fog = d.fog as { on?: boolean; imageId?: string } | undefined
    const id = fog?.on ? fog.imageId : (d.playerImageId as string | undefined) || (d.imageId as string | undefined)
    if (id) ids.add(id)
    // (the picture under the fog goes with the fogged one made from it, so another device never has the one without the other for long)
    if (fog?.on && typeof d.playerImageId === 'string') ids.add(d.playerImageId)
  }
  return ids
}

const labelOf = (table: string, data: Record<string, unknown> | undefined, id: string) =>
  (typeof data?.name === 'string' && data.name) || (typeof data?.title === 'string' && data.title) || `${table.replace(/s$/, '')} ${id.slice(0, 8)}`

/** Thrown when the GM stops syncing a world while it's being sent, so the rest isn't sent. */
class Stopped extends Error {}
async function stillSyncing(worldId: string) {
  if (closing.has(worldId) || !(await db.worlds.get(worldId))?.cloud?.enabled) throw new Stopped()
}

/** Whether a page reaches players it didn't before: revealed to everyone, or to someone new by name. */
function newlyRevealed(before: Record<string, unknown> | undefined, after: Record<string, unknown>) {
  if (after.visibility === 'players' && before?.visibility !== 'players') return true
  const had = new Set((before?.revealedTo as string[] | undefined) ?? [])
  return ((after.revealedTo as string[] | undefined) ?? []).some((id) => !had.has(id))
}

/** Set while a reveal is held back: syncs again as soon as no Undo note holds it (undoHolds). */
let stopWaitingForUndo: (() => void) | undefined
function syncWhenUndoGone() {
  if (stopWaitingForUndo) return
  stopWaitingForUndo = onToastChange(() => {
    if (undoHolds()) return
    stopWaitingForUndo?.()
    stopWaitingForUndo = undefined
    schedule(200)
  })
}

/**
 * Works out what changed on this device since the last sync: by reading every row of the world, or,
 * with `look`, only the rows the database says changed (never a file: see syncAll).
 */
async function planPush(worldId: string, look?: Changes) {
  // Sync's own notes first, then the rows: if another tab changes a row in between, the row just
  // looks edited here and is sent again, rather than an old copy going over a newer one.
  let metas: Map<string, SyncMeta>
  let rows: Row[]
  if (look) {
    const sessionIds = [...(look.rows.get('sessions') ?? [])]
    for (const id of sessionIds) await newStyleSessionMeta(worldId, await db.syncMeta.get(metaKey('sessions', id)))
    const keys = [...look.rows].flatMap(([table, ids]) => [...ids].map((id) => metaKey(table, id)))
    // A changed session's transcripts too: one taken off since the last sync goes up as deleted.
    const transcripts = (await Promise.all(sessionIds.map((id) => transcriptMetas(worldId, id)))).flat()
    metas = new Map([...(await db.syncMeta.bulkGet(keys)).filter((m): m is SyncMeta => !!m && m.worldId === worldId), ...transcripts].map((m) => [m.key, m]))
    rows = await changedRows(worldId, look)
  } else {
    // Transcripts' notes are filed apart (see transcriptWorld).
    const all = await db.syncMeta.where('worldId').anyOf(worldId, TW(worldId)).toArray()
    metas = new Map(all.map((m) => [m.key, m]))
    // What was sent more than ten minutes ago and is in the cloud is let go of (src/cloud/ownSends.ts): nothing else
    // does it for a session nobody plays any more.
    const now = Date.now()
    const old = all.filter((m) => letGo(m, now) !== m).map((m) => m.key)
    if (old.length)
      await db.transaction('rw', db.syncMeta, async () => {
        for (const m of await db.syncMeta.bulkGet(old)) if (m) (await db.syncMeta.put(letGo(m, now)), metas.set(m.key, letGo(m, now)))
      })
    for (const m of all) {
      if (m.worldId !== worldId || !holdsTranscripts(m)) continue
      const { meta, made } = await newStyleSessionMeta(worldId, metas.get(m.key))
      for (const x of [meta!, ...made]) metas.set(x.key, x)
    }
    rows = await localRows(worldId)
  }
  const records: Send[] = []
  const files: FileSend[] = []
  /** Files that couldn't upload before and haven't changed since, by their sync key. */
  const failed = new Map<string, string>()
  let forPlayers = false
  // What's on players' screens is different now: they're told so at once (src/cloud/shown.ts).
  let shown = false
  let pictures: Set<string> | undefined
  const pictureForPlayers = (id: string) => (pictures ??= picturesForPlayers(rows)).has(id)
  const faces = mapFacesForPlayers(rows)
  // Session recordings are big, so new ones stay on the device that made them (their transcripts
  // sync with the session). Ones uploaded before this rule keep syncing as they were.
  let recordingIds: Set<string> | undefined
  const isRecording = async (id: string) =>
    (recordingIds ??= new Set((await db.sessions.where({ worldId }).toArray()).flatMap((x) => x.recordings.map((r) => r.assetId)))).has(id)
  let held: Set<string> | undefined
  // A page just revealed waits while an Undo note is up, so Undo takes it back before any player
  // gets it; it goes once the note has gone. A page put on players' screens goes at once: the table is waiting.
  const holding = undoHolds()
  const onScreen = holding ? pagesOnScreen(await db.worlds.get(worldId)) : undefined
  /** The sessions read, as they go up (without transcripts), by id. */
  const sessionsHere = new Map(rows.filter((r) => r.table === 'sessions').map((r) => [r.id, r.data]))
  /** Transcripts missing here though their recording isn't, and not taken off on purpose: put back, not deleted everywhere. */
  const putBack: SyncMeta[] = []

  for (const r of rows) {
    const key = metaKey(r.table, r.id)
    const hash = fingerprint(r.data)
    // A file that arrived from the cloud between the two reads above (see fetchLater) has its note by now.
    const noted = metas.get(key) ?? (r.table === 'assets' ? await db.syncMeta.get(key) : undefined)
    metas.delete(key)
    const agreed = (m: SyncMeta | undefined) => !!m && !m.deleted && !uploadFailed(m) && m.hash === hash
    if (agreed(noted)) continue
    const meta = fullNote(noted)
    if (agreed(meta)) continue
    if (holding && r.table === 'entities' && !onScreen?.has(r.id) && newlyRevealed(meta && !meta.deleted ? meta.base : undefined, r.data)) {
      // Looked at again by the sync that runs once the note has gone.
      changes.again(r.table, r.id)
      syncWhenUndoGone()
      continue
    }
    if (r.table === 'assets' && (!meta || meta.deleted || meta.failed) && (await isRecording(r.id))) continue
    // A file that couldn't upload and hasn't changed since: tried again (see uploadTries), or named in the note.
    if (uploadFailed(meta) && meta!.hash === hash && (meta!.failed === TOO_BIG || ((uploadTries.get(key) ?? 0) >= UPLOAD_TRIES && !isPlayersPicture(r.data)))) {
      failed.set(key, `${labelOf(r.table, r.data, r.id)} (${meta!.failed})`)
      continue
    }
    const send: Send = {
      upsert: { world_id: worldId, table_name: r.table, id: r.id, data: r.data, deleted: false },
      meta: { key, worldId: r.table === TRANSCRIPTS ? TW(worldId) : worldId, hash, base: r.data },
      label: r.table === TRANSCRIPTS ? `the transcript of ${labelOf('sessions', sessionsHere.get(r.data.sessionId as string), r.id)}` : labelOf(r.table, r.data, r.id),
    }
    if (r.table === 'worlds' && shownChanged(meta && !meta.deleted ? meta.base : undefined, r.data)) shown = true
    // A row synced before this device kept its last version can't be compared, so count it.
    if (!forPlayers)
      forPlayers =
        r.table === 'assets'
          ? pictureForPlayers(r.id) || meta?.base?.visibility === 'players'
          : meta && !meta.deleted && !meta.base
            ? true
            : playersCare(r.table, meta?.deleted ? undefined : meta?.base, r.data)
    // The file itself goes up only when it's new or changed: renaming or tagging it just sends its details.
    const base = meta && !meta.deleted && !meta.failed ? meta.base : undefined
    if (r.table === 'assets' && r.blob && (!base || base.size !== r.data.size || base.updatedAt !== r.data.updatedAt)) {
      // The players' picture of a map in Party's view, sent a moment ago: it goes again a little later (see PICTURE_EVERY).
      if (pictureWaits(key, r.id, !!base, (held ??= partyPictures(rows)))) {
        changes.again(r.table, r.id)
        continue
      }
      files.push({ ...send, blob: r.blob, first: faces.has(r.id) || isLiftPicture(r.data) })
    } else records.push(send)
  }
  // Anything synced before but gone now was deleted on this device.
  let missing = 0
  for (const meta of metas.values()) {
    if (meta.failed === DOWNLOAD_FAILED) missing++
    if (meta.deleted) continue
    const [table, ...rest] = meta.key.split(':')
    const id = rest.join(':')
    if (table === TRANSCRIPTS && meta.base) {
      const recordings = sessionsHere.get(id.slice(0, id.indexOf('/')))?.recordings
      const assetId = id.slice(id.indexOf('/') + 1)
      if (Array.isArray(recordings) && recordings.some((r) => (r as { assetId?: unknown })?.assetId === assetId) && !transcriptGone(id)) {
        putBack.push(meta)
        continue
      }
    }
    records.push({
      upsert: { world_id: worldId, table_name: table, id, data: null, deleted: true },
      // Filed where it was (a transcript's apart from the world's own).
      meta: { key: meta.key, worldId: meta.worldId, hash: '', deleted: true },
      label: labelOf(table, meta.base, id),
    })
    if (!forPlayers) forPlayers = !meta.base || (table === 'assets' ? meta.base.visibility === 'players' : playersCare(table, meta.base, undefined))
  }
  if (putBack.length)
    await quietly(async () => {
      for (const m of putBack) await setTranscript(worldId, m.base!.sessionId as string, m.base!.assetId as string, transcriptOf(m.base!))
    })
  return { records, files, failed, missing, forPlayers, shown, looked: rows.length }
}

/** Remembers rows just sent, so their Realtime echoes are recognised. */
function pushed(upserts: Upsert[]) {
  const now = Date.now()
  for (const [k, t] of justPushed) if (now - t.at > 15_000) justPushed.delete(k)
  for (const u of upserts) justPushed.set(metaKey(u.table_name, u.id), { at: now, sig: signature(u.data, u.deleted) })
}

/** A file upload error in plain words. */
const uploadProblem = (message: string) =>
  /maximum allowed size|too large|payload|413/i.test(message) ? TOO_BIG : cloudErrorMessage(new Error(message), { reader: 'gm', doing: 'refreshing' })

/**
 * Uploads files, each followed straight away by its row, and remembers each one as soon as it's in
 * (so a sync that fails part way doesn't upload them all again). Returns the files that couldn't upload.
 */
async function sendFiles(worldId: string, files: FileSend[]) {
  /** By sync key. */
  const failures = new Map<string, string>()
  if (!files.length) return failures
  // A full account's files aren't even tried (one question, not an upload each). Not knowing (a cloud
  // without the update) means trying as before.
  let space = await worldStorage(worldId)
  const unsafe = new Set<string>()
  if (space && isFull(space)) for (const f of files) if (isPlayersPicture(f.upsert.data as Asset) && (await unsafeInCloud(worldId, f.upsert.id))) unsafe.add(f.upsert.id)
  const waitForRoom = async (f: FileSend, s: Space) => {
    const why = fullWhy(s)
    failures.set(f.meta.key, `${f.label} (${why})`)
    // Not a failed try: it's looked at again whenever the world is read whole, and goes once there's room.
    uploadTries.delete(f.meta.key)
    await db.syncMeta.put({ key: f.meta.key, worldId, hash: f.meta.hash, failed: why })
  }
  for (const f of files) {
    await stillSyncing(worldId)
    gotSomewhere()
    // A picture painted for players goes only while it is the newest here and fits the GM's list of layers as it
    // stands this moment (src/pictureSettle.ts): one that doesn't is looked at again, and put right, by the next sync.
    const forPlayers = isPlayersPicture(f.upsert.data as Asset)
    if (forPlayers && !(await mayGo(worldId, f.upsert.id, f.upsert.data as Asset))) {
      changes.again('assets', f.upsert.id)
      continue
    }
    // No room for the new one: one players still have that holds something GM only now is taken down, which makes room too.
    if (forPlayers && space && isFull(space) && unsafe.has(f.upsert.id)) {
      await supabase.storage.from('assets').remove([storagePath(worldId, f.upsert.id)])
      space = await worldStorage(worldId)
    }
    if (space && isFull(space)) {
      await waitForRoom(f, space)
      continue
    }
    const { error } = await supabase.storage
      .from('assets')
      .upload(storagePath(worldId, f.upsert.id), f.blob, { upsert: true, contentType: (f.upsert.data as Asset).mime || 'application/octet-stream' })
    if (error) {
      // The cloud refusing a file it would have taken before: the account may have just filled up.
      if (refusedUpload(error)) {
        space = await worldStorage(worldId)
        if (space && isFull(space)) {
          await waitForRoom(f, space)
          continue
        }
      }
      const why = uploadProblem(error.message)
      failures.set(f.meta.key, `${f.label} (${why})`)
      uploadTries.set(f.meta.key, (uploadTries.get(f.meta.key) ?? 0) + 1)
      await db.syncMeta.put({ key: f.meta.key, worldId, hash: f.meta.hash, failed: why })
      continue
    }
    uploadTries.delete(f.meta.key)
    pictureSent.set(f.meta.key, Date.now())
    const { error: rowError } = await supabase.from('records').upsert(f.upsert, { onConflict: 'table_name,id' })
    if (rowError && cloudLimit(rowError)) {
      const why = rowError.message
      failures.set(f.meta.key, `${f.label} (${why})`)
      uploadTries.set(f.meta.key, UPLOAD_TRIES)
      await db.syncMeta.put({ key: f.meta.key, worldId, hash: f.meta.hash, failed: why })
      continue
    }
    if (rowError) throw new Error(`“${f.label}” couldn’t be saved to the cloud: ${cloudErrorMessage(rowError, { reader: 'gm', doing: 'refreshing' })}`)
    await db.syncMeta.put(f.meta)
    pushed([f.upsert])
  }
  return failures
}

/** This device's made-up name in the mark a session goes up with: nothing about the person or the device. */
const DEVICE = 'atlas.syncDevice'
let deviceName: string | undefined
function thisDevice() {
  try {
    deviceName = localStorage.getItem(DEVICE) ?? deviceName
    if (!deviceName) localStorage.setItem(DEVICE, (deviceName = newId().slice(0, 13)))
  } catch {
    // Storage blocked: a name for as long as the tab is open. (Each note keeps the name it was sent under.)
  }
  return (deviceName ??= newId().slice(0, 13))
}

/**
 * Another device has this one's name (a copied browser profile, a phone put back from a backup): from here on this
 * one goes by another. What it sent before keeps the name it went under (src/cloud/ownSends.ts, `doubt`).
 */
function newDeviceName() {
  deviceName = newId().slice(0, 13)
  try {
    localStorage.setItem(DEVICE, deviceName)
  } catch {
    // Storage blocked: for as long as the tab is open.
  }
}

/** The fights a character's page takes along when it goes up: the ones being played that they are in, and that the cloud has. */
async function fightsWith(worldId: string, chunk: Send[]) {
  const characters = chunk.filter((r) => fightRow(r) && r.upsert.table_name === 'entities').map((r) => r.upsert.id)
  if (!characters.length) return []
  const ids = (await db.sessions.where({ worldId }).toArray())
    .filter((s) => !s.playedAt && (s.startedAt || s.liveAt || s.lectern?.combat.activeId) && charactersIn(s as never).some((id) => characters.includes(id)))
    .map((s) => s.id)
  const metas = await db.syncMeta.bulkGet(ids.map((id) => metaKey('sessions', id)))
  return ids.filter((_, i) => !!metas[i]?.hash)
}

/** Rows that are merged with their notes; a file's details and a transcript are not. */
const mergedRow = (u: Upsert) => !u.deleted && u.table_name !== 'assets' && u.table_name !== TRANSCRIPTS

/** The time the last pull began to read from: whatever in the cloud changed before it is here. Nothing when this world was never pulled. */
function readFrom(w: World | undefined) {
  const at = Date.parse((w?.cloud?.lastPulledAt ?? '').replace(/(\.\d{3})\d+/, '$1'))
  return Number.isNaN(at) ? undefined : new Date(at - OVERLAP_MS).toISOString()
}

/** Whether a row read just before (or while) sending says something not known here. (Something deleted there meanwhile and changed here goes up again, as after any pull.) */
const movedOn = (worldId: string, rec: Pulled, meta: SyncMeta | undefined) =>
  !rec.deleted && !!rec.data && rowOf(worldId, rec.table_name as SyncedTable, rec.id, rec.data) && meta?.hash !== INSIDE && isNews(newsOf(rec.table_name as MergedTable, rec.id, rec.data), meta)

/** Merges rows that moved in the cloud, as a pull does, and works out again what is to be sent of `chunk` (and of the fights it takes along). */
async function mergeMoved(worldId: string, chunk: Send[], moved: Pulled[], along: string[] = []): Promise<Send[]> {
  await quietly(async () => {
    await applyFights(worldId, moved.filter(ofFight))
    for (const rec of moved) if (!ofFight(rec)) await applyRemote(worldId, rec.table_name, rec.id, rec.data, rec.deleted)
  })
  // What was merged, and a fight or a page it took along, as they are now.
  const rows = new Map<string, Set<string>>()
  for (const r of chunk) if (mergedRow(r.upsert)) rows.set(r.upsert.table_name, (rows.get(r.upsert.table_name) ?? new Set()).add(r.upsert.id))
  for (const id of along) rows.set('sessions', (rows.get('sessions') ?? new Set()).add(id))
  const plan = await planPush(worldId, { all: false, rows })
  return [...plan.records.filter((r) => mergedRow(r.upsert)), ...chunk.filter((r) => !mergedRow(r.upsert))]
}

/**
 * One last look at the cloud, just before sending: another device may have sent one of these rows since the
 * pull, and it would be written over. What moved is merged here first, and what is to be sent is worked out
 * again. (Between this look and the send there is still a moment, which only the server can close: `seen` is
 * what it is told was seen here, src/cloud/sendTogether.ts.)
 */
async function lookAgain(worldId: string, chunk: Send[], alone: boolean, seen?: Look): Promise<Send[]> {
  for (let round = 0; round < 3; round++) {
    const along = alone ? [] : await fightsWith(worldId, chunk)
    const ids = [...new Set([...chunk.filter((r) => mergedRow(r.upsert)).map((r) => r.meta.key), ...along.map((id) => metaKey('sessions', id))])]
    const known = (await db.syncMeta.bulkGet(ids)).map(fullNote).filter((m): m is SyncMeta => !!m && !!m.hash && !m.deleted)
    if (!known.length) return chunk
    const since = readFrom(await db.worlds.get(worldId))
    if (!since) return chunk
    const metas = new Map(known.map((m) => [m.key, m]))
    const moved: Pulled[] = []
    const rowIds = known.map((m) => m.key.slice(m.key.indexOf(':') + 1))
    for (let i = 0; i < rowIds.length; i += 100) {
      const { data, error } = await supabase.from('records').select('table_name, id, data, deleted, updated_at').eq('world_id', worldId).gte('updated_at', since).in('id', rowIds.slice(i, i + 100))
      if (error) throw error
      for (const rec of (data ?? []) as Pulled[]) {
        const meta = metas.get(metaKey(rec.table_name, rec.id))
        if (!meta) continue
        seen?.seen.set(meta.key, rec.updated_at)
        if (movedOn(worldId, rec, meta)) moved.push(rec)
      }
    }
    if (!moved.length) return chunk
    chunk = await mergeMoved(worldId, chunk, moved, along)
  }
  return chunk
}

/**
 * Writes down exactly what is about to be sent, before it is (src/cloud/ownSends.ts), and reads it one last
 * time in the same moment, so a fight and its characters' pages go up as one: a page that changed goes with
 * its fight, a fight with its pages (not `alone`: one of them the cloud has refused). Gives back what to
 * send, and the number it goes under.
 */
async function noteBefore(worldId: string, chunk: Send[], alone: boolean): Promise<{ chunk: Send[]; n: number; again: boolean; noted: Map<string, { sends?: Sends; keep: boolean }> }> {
  const holding = undoHolds()
  const onScreen = holding ? pagesOnScreen(await db.worlds.get(worldId)) : undefined
  const by = thisDevice()
  const noted = new Map<string, { sends?: Sends; keep: boolean }>()
  const others = chunk.filter((r) => !mergedRow(r.upsert) || !['sessions', 'entities'].includes(r.upsert.table_name))
  const of = (table: string) => new Map(chunk.filter((r) => mergedRow(r.upsert) && r.upsert.table_name === table).map((r) => [r.upsert.id, r]))
  return db.transaction('rw', db.sessions, db.entities, db.syncMeta, async () => {
    const [sessions, pages] = [of('sessions'), of('entities')]
    const metas = new Map<string, SyncMeta | undefined>()
    const metaOf = async (key: string) => (metas.has(key) ? metas.get(key) : (metas.set(key, fullNote(await db.syncMeta.get(key))), metas.get(key)))
    /** A row as it is this moment, to be sent, or nothing when it is gone. */
    const fresh = async (table: 'sessions' | 'entities', id: string): Promise<Send | undefined> => {
      const row = await tableOf(table).get(id)
      if (!row || row.worldId !== worldId) return undefined
      const data = toData(table, row)
      const key = metaKey(table, id)
      return { upsert: { world_id: worldId, table_name: table, id, data, deleted: false }, meta: { key, worldId, hash: fingerprint(data), base: data }, label: labelOf(table, data, id) }
    }
    // A character's page takes the fight they are in along: its mark speaks for the page.
    if (!alone)
      for (const id of await fightsWith(worldId, [...pages.values()])) {
        const r = sessions.has(id) ? undefined : await fresh('sessions', id)
        if (r) sessions.set(id, r)
      }
    const withSession = new Map<string, string>()
    const held = new Set<string>()
    for (const id of [...sessions.keys()]) {
      const r = await fresh('sessions', id)
      if (!r) {
        sessions.delete(id)
        continue
      }
      sessions.set(id, r)
      const inIt = alone ? [] : [...charactersIn(r.upsert.data as Record<string, unknown>), ...charactersIn((await metaOf(r.meta.key))?.base)]
      for (const page of new Set(inIt)) {
        // (One the cloud has no room for stays here; the fight goes without it.)
        if (heldRows.get(worldId)?.has(metaKey('entities', page))) continue
        const p = await fresh('entities', page)
        const meta = await metaOf(metaKey('entities', page))
        if (!p || (meta && !meta.deleted && meta.hash === p.meta.hash)) continue
        // Just revealed, and still waiting for its Undo note: the fight waits with it.
        if (holding && !onScreen?.has(page) && newlyRevealed(meta && !meta.deleted ? meta.base : undefined, p.upsert.data as Record<string, unknown>)) {
          held.add(id)
          held.add(page)
        }
        if (playersCare('entities', meta?.base, p.upsert.data as Record<string, unknown>)) careToo.add(worldId)
        pages.set(page, p)
        withSession.set(page, id)
      }
    }
    if (held.size) {
      for (const id of held) (changes.again(sessions.has(id) ? 'sessions' : 'entities', id), sessions.delete(id), pages.delete(id))
      syncWhenUndoGone()
    }
    const going: { r: Send; meta: SyncMeta; with?: string }[] = []
    for (const r of [...others.filter((o) => mergedRow(o.upsert)), ...pages.values(), ...sessions.values()]) {
      const meta = await metaOf(r.meta.key)
      // Never seen in the cloud: only a fight and its characters are worth a note (a whole new world has thousands of rows).
      const live = meta && !meta.deleted && meta.hash
      if (!live && r.upsert.table_name !== 'sessions' && !withSession.has(r.upsert.id)) continue
      going.push({ r, meta: live || meta?.own ? meta! : { key: r.meta.key, worldId, hash: '' }, with: withSession.get(r.upsert.id) })
    }
    const { metas: kept, n, again } = noteSend(going.map((g) => ({ meta: g.meta, sent: g.r.upsert.data as Record<string, unknown>, hash: g.r.meta.hash, with: g.with })), by, Date.now())
    await db.syncMeta.bulkPut(kept)
    going.forEach((g, i) => {
      const session = g.r.upsert.table_name === 'sessions'
      const sends = session ? markOf(kept[i], by, n) : undefined
      noted.set(g.r.meta.key, { sends, keep: session || !!g.with })
      if (session) g.r.upsert = { ...g.r.upsert, data: { ...(g.r.upsert.data as Record<string, unknown>), sends } }
    })
    // (Transcripts taken off go last, after their session: see pushWorld.)
    const last = others.filter((r) => r.upsert.table_name === TRANSCRIPTS && r.upsert.deleted)
    return { chunk: [...others.filter((r) => !last.includes(r)), ...pages.values(), ...sessions.values(), ...last], n, again, noted }
  })
}

/** Worlds where something players can see changed between working out what to send and sending it. */
const careToo = new Set<string>()

/** The answer came: what was sent is what the cloud has. */
async function noteAfter(chunk: Send[], n: number, noted: Map<string, { sends?: Sends; keep: boolean }>) {
  await db.transaction('rw', db.syncMeta, async () => {
    const now = Date.now()
    const metas = await db.syncMeta.bulkGet(chunk.map((r) => r.meta.key))
    await db.syncMeta.bulkPut(
      chunk.map((r, i) => {
        const how = noted.get(r.meta.key)
        return how ? { ...r.meta, ...answered(metas[i] ?? {}, n, r.meta.base!, how.sends, how.keep, now) } : r.meta
      }),
    )
  })
}

/** Rows that must go up in one request: fights and the pages of their characters. */
const fightRow = (r: Send) => mergedRow(r.upsert) && (r.upsert.table_name === 'sessions' || (r.upsert.table_name === 'entities' && (r.upsert.data as Entity).type === 'pc'))

const cantSave = (r: Send, error: { message: string }) => new Error(`“${r.label}” couldn’t be saved to the cloud: ${cloudErrorMessage(error, { reader: 'gm', doing: 'refreshing' })}`)

/**
 * Sends rows in chunks, remembering each chunk once it's in. A chunk the cloud refuses is sent a row at a
 * time, to name the row at fault. What it has no room for (one row too big, or new things in a full
 * world) is held here and noted while the rest goes up; never a transcript, whose session must not go
 * up without it.
 */
async function sendRecords(worldId: string, records: Send[], alone = false) {
  // More than one request's worth: the fights, their pages and what follows them start a new one.
  if (records.length > 200 && !records.every(fightRow)) {
    const first = records.filter((r) => !fightRow(r) && !(r.upsert.table_name === TRANSCRIPTS && r.upsert.deleted))
    if (first.length && first.length < records.length) {
      await sendRecords(worldId, first)
      return sendRecords(worldId, records.filter((r) => !first.includes(r)))
    }
  }
  for (let i = 0; i < records.length; i += 200) {
    await stillSyncing(worldId)
    const look = await looking(worldId)
    await sendBatch(worldId, await lookAgain(worldId, records.slice(i, i + 200), alone, look), alone, look)
  }
}

/**
 * What the last look sees is kept, for the server to check in the same step as the send (src/cloud/sendTogether.ts).
 * Nothing when the server can't do that yet: then it is sent as ever. Nor in a world's first sync, cut off and
 * carried on or not: that one goes over the cloud because the person was asked (cloud.sentWhole, see
 * nothingToStartFrom in keepNews).
 */
async function looking(worldId: string): Promise<Look | undefined> {
  if (!(await db.worlds.get(worldId))?.cloud?.sentWhole || !(await looksAndWrites(worldId))) return undefined
  const before = readFrom(await db.worlds.get(worldId))
  return before ? { before, seen: new Map() } : undefined
}

/** Pins of lifted pictures held back by the last send that had them. */
const liftsWaiting = new Set<string>()

/**
 * A batch without the pins that would give players a picture with a layer lifted off before its time: one that isn't
 * in the cloud yet, or that the GM's list, as it is here this moment, doesn't ask for (another device's list may have
 * come in since it was painted and sent, with a layer on it made GM only). Asked before every send, here alone: what
 * is to go is worked out again in mid-send (mergeMoved), and a pin can come into it then. One held back is looked at
 * again by a sync that follows, which paints and sends the picture first; the second time in a row it waits for the
 * next sync there is, so nothing ever goes round and round.
 */
async function liftPinsReady(batch: Send[]): Promise<Send[]> {
  const out: Send[] = []
  for (const r of batch) {
    const pin = r.upsert.table_name === 'pins' && r.upsert.data ? (r.upsert.data as unknown as Pin) : undefined
    if (pin && isLiftPin(pin) && pin.visibility === 'players') {
      const [map, file] = [await db.maps.get(pin.mapId), pin.lift && (await db.assets.get(liftFileId(pin.mapId, pin.lift.n)))]
      if (!map || !file || !(await liftPinMayGo(pin)) || !(await liftMayGo([map], file))) {
        changes.again('pins', pin.id)
        if (!liftsWaiting.has(pin.id)) schedule()
        liftsWaiting.add(pin.id)
        continue
      }
      liftsWaiting.delete(pin.id)
    }
    out.push(r)
  }
  return out
}

/**
 * Sends one batch of sendRecords. What moved in the cloud since `look` is merged and sent again, SEND_TRIES
 * times in all; what still moves then is left to the next sync.
 */
async function sendBatch(worldId: string, batch: Send[], alone: boolean, look: Look | undefined) {
  for (let turn = 1; ; turn++) {
    const { chunk, n, again, noted } = await noteBefore(worldId, await liftPinsReady(batch), alone)
    if (!chunk.length) return
    const gone = chunk.filter((r) => r.upsert.table_name === 'assets' && r.upsert.deleted).map((r) => storagePath(worldId, r.upsert.id))
    if (gone.length) await supabase.storage.from('assets').remove(gone)
    const metas = look ? (await db.syncMeta.bulkGet(chunk.map((r) => r.meta.key))).map(fullNote) : []
    const { error, status, moved, out, twice } = await sendTogether<Pulled>(
      chunk.map((r, k) => ({ row: r.upsert, known: !!metas[k]?.hash && !metas[k]!.deleted, merged: mergedRow(r.upsert), together: fightRow(r) })),
      look,
    )
    // No answer at all: whether the cloud took it nobody can say. The note stays, and the next pull tells.
    if (error && !error.code && (!status || status >= 502)) throw cantSave(chunk[0], error)
    /** The cloud doesn't have these after all: what was done here is still to send. */
    const takeBack = (keys: string[]) =>
      db.transaction('rw', db.syncMeta, async () => {
        const metas = await db.syncMeta.bulkGet(keys)
        await db.syncMeta.bulkPut(metas.filter((m): m is SyncMeta => !!m).map((m) => refused(m, n)))
      })
    if (error) {
      if (!again) await takeBack([...noted.keys()])
      const limit = cloudLimit(error)
      if (limit && !chunk.some((r) => r.upsert.table_name === TRANSCRIPTS && !r.upsert.deleted)) {
        const hold = (r: Send) => heldFor(worldId).set(r.meta.key, { label: r.label, why: limit })
        if (chunk.length === 1) {
          hold(chunk[0])
          return
        }
        if (limit === 'world-full') {
          // Only new things are refused: changes and deletes of what the cloud has still go.
          const known = await db.syncMeta.bulkGet(chunk.map((r) => r.meta.key))
          const there = chunk.filter((_, k) => known[k]?.hash)
          if (there.length < chunk.length) {
            chunk.filter((_, k) => !known[k]?.hash).forEach(hold)
            await sendRecords(worldId, there)
            return
          }
        }
      }
      if (chunk.length === 1) throw cantSave(chunk[0], error)
      // One at a time, but a fight and its pages still together, unless it is one of them that is refused.
      const fight = chunk.filter(fightRow)
      if (fight.length > 1 && fight.length < chunk.length) await sendRecords(worldId, fight)
      for (const r of fight.length > 1 && fight.length < chunk.length ? chunk.filter((x) => !fightRow(x)) : chunk) await sendRecords(worldId, [r], true)
      return
    }
    const went = out.size ? chunk.filter((r) => !out.has(r.meta.key)) : chunk
    await noteAfter(went, n, noted)
    for (const r of went) heldRows.get(worldId)?.delete(r.meta.key)
    pushed(went.map((r) => r.upsert))
    if (!out.size) return
    // Another device sent some of these between the last look and this send: merged as a pull would, and sent again.
    const left = chunk.filter((r) => out.has(r.meta.key))
    // A row that is there just as it was sent, or a session that comes back with this very send in its mark: the request
    // went twice (a browser does that when the line dies under it) and the first arrived, so what was done here is in
    // the cloud and is not to be added again. (A page sent alone, in no fight, has no mark: nothing tells it from one
    // that only crossed with another device's.)
    const arrived = twice || moved.some((r) => r.table_name === 'sessions' && !!r.data && (takeMark(r.data).sends[thisDevice()] ?? 0) >= n)
    if (!again && !arrived) await takeBack(left.map((r) => r.meta.key))
    const notes = new Map((await db.syncMeta.bulkGet(moved.map((r) => metaKey(r.table_name, r.id)))).flatMap((m) => (m ? [[m.key, fullNote(m)]] : [])))
    batch = await mergeMoved(worldId, left, moved.filter((r) => movedOn(worldId, r, notes.get(metaKey(r.table_name, r.id)))))
    if (!batch.length) return
    if (turn === SEND_TRIES) {
      for (const r of batch) changes.again(r.upsert.table_name, r.upsert.id)
      return schedule()
    }
    await stillSyncing(worldId)
  }
}

const heldFor = (worldId: string) => {
  const held: Held = heldRows.get(worldId) ?? new Map()
  heldRows.set(worldId, held)
  return held
}

/** The cloud refusing a kind of row it doesn't know yet. */
const refusedKind = (e: unknown) => !(e instanceof Stopped) && /records_table_name_check|violates check constraint/i.test(String((e as Error)?.message))

/**
 * Kinds of row the cloud only takes once a newer server update is in (the reputation table, from
 * 20261103000003_reputation.sql). Until then the cloud refuses them: they stay on this device and
 * are tried again on the next sync, and the rest of the world syncs as usual. Each kind is sent on its own.
 */
const NEWER = new Set(['reputation'])
async function sendNewer(worldId: string, records: Send[]) {
  if (!records.length) return
  try {
    await sendRecords(worldId, records)
  } catch (e) {
    if (!refusedKind(e)) throw e
  }
}

/**
 * Transcripts go up before anything else of the world. A cloud without the server update that
 * takes them (20261214100000_transcripts.sql) refuses them: then nothing more of the world is sent,
 * because its sessions would go up without their transcripts and the cloud's only copy (inside the
 * sessions) would be lost. The sync says so, and everything waits on this device.
 */
async function sendTranscripts(worldId: string, records: Send[]) {
  if (!records.length) return
  try {
    await sendRecords(worldId, records)
  } catch (e) {
    // (Sent with other rows too: only the cloud refusing the kind of row is this.)
    if (!refusedKind(e) || !/records_table_name_check/.test(String((e as Error)?.message))) throw e
    throw new Error('The cloud can’t take transcripts yet, so this world’s changes are waiting on this device.')
  }
}

/**
 * Uploads everything that changed on this device. Says how many rows were sent, whether any of them
 * can reach players, and which files are missing from the cloud or from this device.
 *
 * Order matters: map pictures players get go up first, then the rows, then other files. Rows go
 * before big files so another device's edit made during a long upload isn't overwritten by an older
 * copy, and a map's picture never changes in place while the cloud still tells players it's theirs
 * (adding the first secret to a shown map, say).
 */
async function pushWorld(worldId: string, look?: Changes): Promise<{ sent: number; forPlayers: boolean; shown: boolean; failed: string[]; missing: number; looked: number }> {
  let plan = await planPush(worldId, look)
  const { forPlayers, shown } = plan
  let looked = plan.looked
  const started = Date.now()
  const firsts = plan.files.filter((f) => f.first)
  const failures = await sendFiles(worldId, firsts)
  let sent = firsts.length
  if (firsts.length && Date.now() - started > 2000) {
    // That took a while: catch up with changes made elsewhere meanwhile, so they're merged rather than sent over.
    await quietly(() => pullWorld(worldId))
    if (await settlePictures(worldId, true)) look = undefined
    plan = await planPush(worldId, look)
    looked += plan.looked
    const more = plan.files.filter((f) => f.first)
    for (const [k, v] of await sendFiles(worldId, more)) failures.set(k, v)
    sent += more.length
  }
  // A picture with a layer lifted off goes before the pin players get it by. One that couldn't go: its pin is made GM only, or waits (liftPinsReady).
  await liftsNotSent(worldId, [...failures.keys()])
  const { records } = plan
  // Transcripts before sessions: a session goes up without its transcripts only once the cloud has
  // taken them. Transcripts deleted go last, after their session if it was deleted too, so another
  // device puts the session in its Recently deleted with its transcripts still on it.
  // (In the same request, so they share the cloud's time, and every device reads sessions first.)
  const transcripts = records.filter((r) => r.upsert.table_name === TRANSCRIPTS)
  // What was held back by a limit is found again by this read, or isn't there any more.
  if (!look) heldRows.delete(worldId)
  else for (const [table, ids] of look.rows) for (const id of ids) heldRows.get(worldId)?.delete(metaKey(table, id))
  try {
    await sendTranscripts(worldId, transcripts.filter((r) => !r.upsert.deleted))
  } catch (e) {
    // A full world with a new transcript: what was deleted here still goes, or it could never make room.
    if (/most the cloud keeps for one world/.test(String((e as Error)?.message)))
      await sendRecords(worldId, records.filter((r) => r.upsert.deleted && r.upsert.table_name !== TRANSCRIPTS && r.upsert.table_name !== 'sessions'))
    throw e
  }
  await sendTranscripts(worldId, [
    ...records.filter((r) => !NEWER.has(r.upsert.table_name) && r.upsert.table_name !== TRANSCRIPTS),
    ...transcripts.filter((r) => r.upsert.deleted),
  ])
  for (const kind of NEWER) await sendNewer(worldId, records.filter((r) => r.upsert.table_name === kind))
  const later = plan.files.filter((f) => !f.first)
  for (const [k, v] of await sendFiles(worldId, later)) failures.set(k, v)
  sent += records.length + later.length
  // Keep the name shown in "your cloud" lists up to date.
  const worldRow = plan.records.find((r) => r.upsert.table_name === 'worlds' && !r.upsert.deleted)
  if (worldRow) await supabase.from('cloud_worlds').update({ name: (worldRow.upsert.data as World).name }).eq('id', worldId)
  // Files still not up are named in every sync's note until they are: a sync that read only some
  // rows keeps what the last whole read found for the rest.
  const failed = new Map(look ? failedBefore.get(worldId) : undefined)
  if (look) for (const [table, ids] of look.rows) for (const id of ids) failed.delete(metaKey(table, id))
  for (const [k, v] of [...plan.failed, ...failures]) failed.set(k, v)
  failedBefore.set(worldId, failed)
  if (!look) missingBefore.set(worldId, plan.missing)
  const care = careToo.delete(worldId)
  return { sent, forPlayers: forPlayers || plan.forPlayers || care, shown: shown || plan.shown, failed: [...new Set(failed.values())], missing: missingBefore.get(worldId) ?? plan.missing, looked }
}

// ---------- engine ----------

/** The sync in progress, if any: one at a time, and a world download waits its turn too. */
let running: Promise<void> | undefined
let again = false
/** Something changed, or asked for a sync, since the last run started. */
let wanted = false
let timer: ReturnType<typeof setTimeout> | undefined
let poll: ReturnType<typeof setInterval> | undefined
const channels = new Map<string, RealtimeChannel>()
let stopMutationListener: (() => void) | undefined
let suppress = 0
/** A save was heard while sync was writing what it pulled: it may be an edit, so another sync follows this one. */
let heardWhileQuiet = false
/** Worlds being switched off or deleted from the cloud right now: left out of syncing meanwhile. */
const closing = new Set<string>()
/** Worlds whose cloud copy has been seen to exist since the app opened. */
const confirmed = new Set<string>()
/** After a failed sync it's tried again after these waits, then left to the next edit or check. */
const RETRY_AFTER = [5_000, 30_000, 120_000]
let retries = 0

/** Waits until no sync (or world download) is running. */
async function idle() {
  while (running) await running.catch(() => {})
}

/** Runs fn with sync's own writes not counted as edits. */
async function quietly<T>(fn: () => Promise<T>) {
  suppress++
  try {
    return await fn()
  } finally {
    suppress--
  }
}

// ---------- one tab at a time ----------
//
// Only one tab of this browser syncs at a time (a second tab, or the installed app beside a browser
// tab, waits its turn). The turn is a browser lock, and a lock is only given back when its holder
// finishes or is closed. A tab left hanging (asleep on a phone half way through a sync, or stuck
// half way through an app update) kept the turn for good once, and every other tab waited in
// silence: nothing synced and nothing said why. So the tab with the turn now leaves a mark every
// few seconds while it is awake and getting somewhere, a tab that is waiting says so, and when the
// mark has not moved for TURN_WAIT the waiting tab goes ahead anyway. Two tabs syncing at once is
// no worse than two devices doing it.

/** When the tab with the turn last showed it was at work: kept where every tab of this browser can read it. */
const TURN_MARK = 'atlas.syncTurn'
/**
 * How long the mark may stand still before a waiting tab goes ahead without the turn. Longer than
 * a minute, because a browser lets a tab in the background run its timers only once a minute.
 */
const TURN_WAIT = 90_000
/** A tab that is awake but has got nowhere for this long (one request that never comes back) stops leaving its mark. */
const STUCK_AFTER = 10 * 60_000
/** When this tab's sync last got somewhere, and when it last left its mark. */
let progressed = 0
let marked = 0

function leaveMark() {
  marked = Date.now()
  try {
    localStorage.setItem(TURN_MARK, String(marked))
  } catch {
    // Nowhere to leave the mark: a waiting tab goes ahead without waiting.
  }
}

/** Called as a sync gets somewhere (a world done, a file sent). Costs nothing when called often. */
function gotSomewhere() {
  progressed = Date.now()
  if (progressed - marked >= 2000) leaveMark()
}

function quietFor() {
  try {
    return Date.now() - Number(localStorage.getItem(TURN_MARK) ?? 0)
  } catch {
    return Infinity
  }
}

async function oneTabAtATime<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator === 'undefined' || !navigator.locks) return fn()
  const locks = navigator.locks
  let mine: Promise<T> | undefined
  const run = () => {
    progressed = Date.now()
    leaveMark()
    // A long upload is still work: the mark keeps moving while this tab is awake, and stops when it is put to sleep.
    const beat = setInterval(() => Date.now() - progressed < STUCK_AFTER && leaveMark(), 5000)
    return (mine = fn().finally(() => clearInterval(beat)))
  }
  // The turn was taken from this tab while it was still working (it looked stuck to another tab):
  // the work carries on all the same, so wait for it rather than calling it a failure.
  const finish = (err: unknown): Promise<T> => {
    if (mine) return mine
    throw err
  }
  // Free? Take it.
  let took = false
  const first = await locks
    .request('atlas-sync', { ifAvailable: true }, async (lock) => {
      if (!lock) return undefined
      took = true
      return await run()
    })
    .catch(finish)
  if (took) return first as T
  // Another tab has the turn: say so, and wait while it keeps getting somewhere.
  setState({ waiting: true })
  try {
    for (;;) {
      const quiet = quietFor()
      if (quiet >= TURN_WAIT) return await (locks.request('atlas-sync', { steal: true }, run) as Promise<T>).catch(finish)
      const stop = new AbortController()
      // Looked at again every few seconds, so a tab that stops getting anywhere is noticed soon after TURN_WAIT.
      const timer = setTimeout(() => stop.abort(), Math.min(TURN_WAIT - quiet + 250, 5000))
      try {
        return await (locks.request('atlas-sync', { signal: stop.signal }, () => {
          clearTimeout(timer)
          return run()
        }) as Promise<T>)
      } catch (err) {
        if (mine) return await mine
        // Our own wait ran out: look at the mark again. Anything else is a real problem.
        if (!stop.signal.aborted) throw err
      } finally {
        clearTimeout(timer)
      }
    }
  } finally {
    setState({ waiting: false })
  }
}

/**
 * Whether this world syncs for the account signed in now. A world remembers which account turned
 * sync on for it on this device: someone else signing in here (a player borrowing the laptop, the
 * GM's second account) never syncs it, and so never marks its cloud copy as gone.
 */
const syncsFor = (w: World, userId: string) => !!w.cloud?.enabled && !w.shared && (!w.cloud.by || w.cloud.by === userId)

async function syncedWorldIds(userId: string) {
  return (await db.worlds.toArray()).filter((w) => syncsFor(w, userId) && !w.cloud!.gone && !closing.has(w.id)).map((w) => w.id)
}

/** The account the last sync ran for, and the "cloud copy is gone" worlds checked again since it signed in. */
let syncedFor: string | undefined
const recheckedGone = new Set<string>()

/**
 * Worlds whose cloud copy looked gone are looked for again once each time someone signs in (or the
 * account changes): one that's there after all (it was only out of sight to another account, or
 * the GM was invited back) syncs again, without the GM having to do anything.
 */
async function recheckGone(userId: string) {
  for (const w of await db.worlds.toArray()) {
    if (!syncsFor(w, userId) || !w.cloud!.gone || recheckedGone.has(w.id)) continue
    recheckedGone.add(w.id)
    const { data, error } = await supabase.from('cloud_worlds').select('id, owner').eq('id', w.id).maybeSingle()
    if (error || !data) continue
    const now = await db.worlds.get(w.id)
    if (now?.cloud?.enabled) await db.worlds.update(w.id, { cloud: { ...now.cloud, gone: undefined, by: userId, mine: data.owner === userId } })
    confirmed.add(w.id)
  }
}

/**
 * Whether this world's cloud copy is still there (checked once after the app opens, and again after
 * a problem). When it was deleted on another device, or this GM was removed from it, sync stops for
 * the world and its settings ask what to do, instead of saying "Synced" and then failing on every edit.
 */
async function cloudCopyThere(worldId: string, userId: string) {
  if (confirmed.has(worldId)) return true
  const { data, error } = await supabase.from('cloud_worlds').select('id, owner').eq('id', worldId).maybeSingle()
  if (error) throw error
  if (data) {
    confirmed.add(worldId)
    // A world that synced before worlds remembered their account: it's this one's.
    // And whether the copy is this account's own or one it helps run, for the day it is gone (LIVE-3).
    const w = await db.worlds.get(worldId)
    const mine = typeof data.owner === 'string' ? data.owner === userId : w?.cloud?.mine
    if (w?.cloud?.enabled && (!w.cloud.by || w.cloud.mine !== mine)) await db.worlds.update(worldId, { cloud: { ...w.cloud, by: w.cloud.by ?? userId, mine } })
    return true
  }
  const w = await db.worlds.get(worldId)
  if (w?.cloud?.enabled) await db.worlds.update(worldId, { cloud: { ...w.cloud, gone: true } })
  return false
}

/**
 * Runs one full sync of every opted-in world. Calls made while one is running are merged into one
 * more run. Asked for by a button (or with `whole`), it reads every row of every world; an ordinary
 * sync after an edit reads only the rows that changed.
 */
export function syncNow(whole = true): Promise<void> {
  if (whole) wholeNext = true
  if (running) {
    again = true
    return running
  }
  wanted = false
  running = oneTabAtATime(syncAll).finally(() => {
    running = undefined
    // An edit saved while this sync was writing what it pulled (here or in another tab) wasn't among
    // the changes it took: one more sync sends it. (What the pull itself wrote is found unchanged then.)
    if (heardWhileQuiet) {
      heardWhileQuiet = false
      again = true
    }
    if (again) {
      again = false
      schedule(500)
    }
  })
  return running
}

/**
 * Syncs until the account has everything changed up to now: a sync that was already running when
 * asked, or an edit made while one ran, gets one more run (a few at most, so edits that keep
 * coming can't hold it up for ever).
 */
export async function syncEverythingNow() {
  for (let runs = 0; runs < 3; runs++) {
    const fresh = !running
    await syncNow()
    if (fresh && !wanted) return
  }
}

/** How long a picture from another device that doesn't fit the list here is given before the cloud is asked again (its list goes up after it), twice. */
const PICTURE_MOMENTS = [1500, 3000]
/**
 * Puts right what players get of a world's maps with layers (src/pictureSettle.ts), before anything of it is
 * sent. Answers whether anything was painted, so the send reads everything.
 */
async function settlePictures(worldId: string, all: boolean) {
  let { changed, soon } = await settleWorld(worldId, all)
  for (const wait of PICTURE_MOMENTS) {
    if (!soon.length) break
    await new Promise((r) => setTimeout(r, wait))
    await quietly(() => pullWorld(worldId))
    const next = await settleWorld(worldId, all)
    changed ||= next.changed
    soon = next.soon
  }
  if (soon.length) changed = (await settleWorld(worldId, all, true)).changed || changed
  return changed
}

/** Notes for the pictures over maps that two devices changed at once: who sees each now. */
async function layerNotes(worldId: string, name: string) {
  const list = [...(layersTold.get(worldId)?.values() ?? [])]
  layersTold.delete(worldId)
  const out: string[] = []
  for (const l of list) {
    const map = await db.maps.get(l.mapId)
    if (!map) continue
    out.push(
      `“${name}”: the picture layer “${l.name}” on the map “${map.name}” was changed on two devices at the same time. ${
        l.players ? 'Players see it now. If they shouldn’t, open the map and hide it under Layers.' : 'It is GM only again, so players don’t see it. To show it to them, open the map’s Layers.'
      }`,
    )
  }
  return out
}

/** Notes about clashes told while a pull still had files to fetch, for the message at the end of that sync. */
const toldInPull = new Map<string, string[]>()
/** Tells the GM what two devices changed in the same place since this was last asked, in notes that stay until they are closed. */
async function tellClashes(worldId: string) {
  const out: string[] = []
  const name = (await db.worlds.get(worldId))?.name ?? 'A world'
  const clashes = keptTheirs.get(worldId)
  keptTheirs.delete(worldId)
  if (clashes?.length)
    out.push(
      `“${name}”: ${clashes.join('; ')} ${clashes.length === 1 ? 'was' : 'were'} changed here and on another device at the same time. This device’s version was kept; the other is in Recently deleted (World settings › Data and backups), marked “changed on another device”, if you want it back.`,
    )
  out.push(...(await layerNotes(worldId, name)))
  const check = toCheck.get(worldId)
  toCheck.delete(worldId)
  if (check?.size) {
    const who = [...check].map((n) => `“${n}”`).join(', ')
    out.push(`“${name}”: the hit points of ${who} were changed on two devices in a way that can’t be added up for certain. The lower number was kept, so please check ${check.size === 1 ? 'it' : 'them'}.`)
  }
  const pages = keptInHistory.get(worldId)
  keptInHistory.delete(worldId)
  if (pages?.length)
    out.push(`“${name}”: ${pages.join(', ')} ${pages.length === 1 ? 'was' : 'were'} changed here and on another device in the same place. This device’s version was kept; the other is in the page’s History.`)
  out.forEach(clashNote)
  return out
}

async function syncAll() {
  const { data } = await supabase.auth.getSession()
  if (!data.session) {
    syncedFor = undefined
    return setState({ status: 'off' })
  }
  if (!navigator.onLine) return setState({ status: 'offline' })
  const userId = data.session.user.id
  // Signed in again, or as someone else: what was seen of the cloud before doesn't count.
  if (userId !== syncedFor) {
    syncedFor = userId
    confirmed.clear()
    recheckedGone.clear()
    scanned.clear()
    refusedSignal.clear()
  }
  setState({ status: 'syncing' })
  try {
    await recheckGone(userId)
    const ids = await syncedWorldIds(userId)
    await subscribeRealtime(ids)
    // One world failing doesn't stop the others.
    const problems: string[] = []
    const notes: string[] = []
    const unsent: string[] = []
    // What changed since the last sync. A world not read whole lately (or ever, since the app opened),
    // or a file among the changes (which pictures players get depends on every row), means reading
    // everything again. Changes made from here on are the next sync's.
    const run = changes.take()
    const whole = wholeNext || run.all || run.rows.has('assets')
    wholeNext = false
    // A world not syncing now (switched off, its cloud copy gone) misses these changes: read it whole when it's back.
    for (const id of [...scanned.keys()]) if (!ids.includes(id)) scanned.delete(id)
    const looked = { rows: 0, whole: 0 }
    for (const id of ids) {
      const name = (await db.worlds.get(id))?.name ?? 'A world'
      // Until this world syncs without a problem again, the next sync reads it whole.
      const last = scanned.get(id)
      scanned.delete(id)
      try {
        gotSomewhere()
        // A sync that reads everything (Sync now, the app back in front, the five-minute look) asks again whether
        // the cloud copy is still there (LIVE-7): a device with nothing of its own to send said “Synced” for good
        // over a world that had been deleted from the cloud.
        if (whole) confirmed.delete(id)
        if (!(await cloudCopyThere(id, userId))) continue
        await quietly(async () => {
          await pullWorld(id)
          await retryMissing(id)
        })
        notePulled(id)
        gotSomewhere()
        // What players get of the maps with layers, put right before anything is sent: the list may have been merged just now.
        const repainted = await settlePictures(id, whole || run.rows.has('maps') || mapsCame.has(id))
        mapsCame.delete(id)
        const readAt = Date.now()
        // A file that couldn't upload is tried again on the next few syncs, and files are only found by reading everything.
        // (One waiting for room in the cloud is looked at again on the next whole read, not every sync.)
        const retrying = [...(failedBefore.get(id) ?? [])].some(([key, text]) => !text.includes(TOO_BIG) && !waitsForRoom(text) && (uploadTries.get(key) ?? 0) < UPLOAD_TRIES)
        const look = whole || repainted || retrying || last === undefined || readAt - last >= WHOLE_EVERY ? undefined : run
        const { forPlayers, shown, failed, missing, looked: rows } = await pushWorld(id, look)
        scanned.set(id, look ? last! : readAt)
        if (!look) await quietly(() => markSentWhole(id))
        looked.rows += rows
        if (!look) looked.whole++
        gotSomewhere()
        // Players only refresh when something they can see changed. Telling them doesn't hold up the next world.
        if (forPlayers) void notifyShareViewers(id, shown).catch(() => {})
        const waiting = failed.filter(waitsForRoom)
        const others = failed.filter((f) => !waitsForRoom(f))
        if (waiting.length) {
          // "Harbour sketch (your 300 MB of cloud space is full)": the names, and the reason once.
          const why = /\(([^()]*cloud space is full)\)$/.exec(waiting[0])?.[1] ?? 'the cloud space is full'
          const names = waiting.map((f) => f.replace(/ \([^()]*cloud space is full\)$/, ''))
          const one = names.length === 1
          notes.push(
            `“${name}”: ${why}, so ${one ? 'a new file stays' : `${names.length} new files stay`} on this device for now: ${names.join('; ')}. Other devices and players get ${one ? 'it' : 'them'} once there’s room: deleting files you no longer need makes some (Your account shows how much is used). Everything else still syncs.`,
          )
        }
        if (others.length) notes.push(`“${name}”: some files couldn’t upload, so other devices and players don’t get them: ${others.join('; ')}.`)
        const held = heldNotes(name, heldRows.get(id))
        notes.push(...held)
        if (failed.length || held.length) unsent.push(name)
        notes.push(...(await tellClashes(id)), ...(toldInPull.get(id) ?? []))
        toldInPull.delete(id)
        // Said here for a world that isn't open; the open one says it itself (src/pictureLayersHost.tsx).
        const { troubles } = await pictureTroubles(id)
        if (troubles.length) notes.push(...troubles.map((t) => `“${name}”: ${troubleWords(t, false)}`))
        if (missing) notes.push(`“${name}”: ${missing === 1 ? 'one file' : `${missing} files`} couldn’t be downloaded to this device; ${missing === 1 ? 'it’s' : 'they’re'} tried again next time the app opens.`)
        const full = noRoom.get(id)
        noRoom.delete(id)
        if (full)
          notes.push(
            `“${name}”: this device is out of storage space, so ${full === 1 ? 'a file' : `${full} files`} from another device couldn’t be kept here. Your own changes still went up. Free some space and ${full === 1 ? 'it' : 'they'}’ll come down by themselves.`,
          )
      } catch (err) {
        if (err instanceof Stopped) continue
        confirmed.delete(id)
        problems.push(`“${name}”: ${cloudErrorMessage(err, { reader: 'gm', doing: 'refreshing' })}`)
      }
    }
    const gone = (await db.worlds.toArray()).filter((w) => syncsFor(w, userId) && w.cloud!.gone)
    for (const w of gone) notes.push(`“${w.name}”: its cloud copy is gone (deleted on another device, or you’re no longer its GM). Open its World settings › Players and sharing to decide what to do.`)
    if (problems.length) throw new Error(problems.join(' '))
    retries = 0
    // Problems that don't stop syncing stay on show until they're sorted, rather than "Synced" hiding them.
    setState({ status: 'idle', lastSync: Date.now(), message: notes.length ? notes.join(' ') : undefined, unsent: unsent.length ? unsent : undefined, looked })
  } catch (err) {
    // The changes this sync took may not all have gone: the next one reads everything.
    scanned.clear()
    const online = navigator.onLine
    setState({ status: online ? 'error' : 'offline', message: cloudErrorMessage(err, { reader: 'gm', doing: 'refreshing' }) })
    // A hiccup (the server waking up, say) is tried again soon, a few times, before waiting for the next edit or check.
    if (online && retries < RETRY_AFTER.length) schedule(RETRY_AFTER[retries++])
  }
}

export function schedule(delay = EDIT_DELAY) {
  wanted = true
  clearTimeout(timer)
  timer = setTimeout(() => syncNow(false), delay)
}

/** Schedules a sync that reads every row (one this tab may not have heard of was saved meanwhile). */
function scheduleWhole(delay: number) {
  wholeNext = true
  schedule(delay)
}

/**
 * Worlds whose "something changed" room the server refused, and when: a server without the rule for it
 * (20261231200000_gms_hear_changes.sql), or a sign-in that ran out while the device slept. Asked for
 * again no sooner than the slow look comes round, so a refusal never turns into asking all day.
 */
const refusedSignal = new Map<string, number>()

/** Worlds whose room this app is in, so a change made elsewhere is heard of as it happens. */
const heard = new Set<string>()
const listening = (id: string, yes: boolean) => {
  if (heard.has(id) === yes) return
  if (yes) heard.add(id)
  else heard.delete(id)
  setState({ listening: [...heard] })
}

async function subscribeRealtime(worldIds: string[]) {
  for (const [id, ch] of channels)
    if (!worldIds.includes(id)) {
      supabase.removeChannel(ch)
      channels.delete(id)
      listening(id, false)
    }
  for (const id of worldIds) {
    if (channels.has(id) || Date.now() - (refusedSignal.get(id) ?? -Infinity) < POLL_EVERY - 1000) continue
    let was = false
    const ch = supabase
      // Private: the server lets only this world's GMs in, and sends a changed row only to who may read it.
      .channel(`records:${id}`, { config: { private: true } })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: `world_id=eq.${id}` }, (payload) => {
        // Our own uploads come straight back; only changes from another device or a co-GM need a pull.
        // The echo is recognised by what it holds, so a co-GM's quick edit to the same row still comes through.
        const row = payload.new as { table_name?: string; id?: string; data?: unknown; deleted?: boolean } | undefined
        const mine = row?.table_name && justPushed.get(metaKey(row.table_name, row.id ?? ''))
        if (mine && Date.now() - mine.at < 15_000 && mine.sig === signature(row.data ?? null, !!row.deleted)) return
        schedule(800)
      })
      // The server saying no is not asked about again until the slow look (LIVE-1: the app went on asking
      // every ten seconds for as long as the tab was open). Changes still come at the next sync: on an
      // edit here, Sync now, the app back in front, or the five-minute look.
      .subscribe((status, err) => {
        if (channels.get(id) !== ch) return
        listening(id, status === 'SUBSCRIBED')
        if (status === 'SUBSCRIBED') {
          // Back after a drop: what changed meanwhile was not heard.
          if (was) schedule(800)
          was = true
        }
        if (status !== 'CHANNEL_ERROR' || !/PrivateOnly|private channels|Unauthorized/i.test(err?.message ?? '')) return
        refusedSignal.set(id, Date.now())
        channels.delete(id)
        void supabase.removeChannel(ch)
      })
    channels.set(id, ch)
  }
}

/**
 * Tells anyone viewing this world's share link, and any players who joined it, to refresh. When what is
 * on players' screens changed (`shown`), the players' apps are told in the GM's room first, and fetch at once.
 */
async function notifyShareViewers(worldId: string, shown: boolean) {
  const push = shown ? newId() : undefined
  if (push) void sendOnce(`table:${worldId}`, SHOWN, { push })
  await broadcastChanged(`members:${worldId}`, push)
  const { data } = await supabase.from('cloud_worlds').select('share_token').eq('id', worldId).maybeSingle()
  const token = data?.share_token as string | undefined
  if (token) await broadcastChanged(`share:${token}`)
}

/** Tells the players who joined a world to refresh their copy (after the GM answers a question, say). */
export const tellPlayers = (worldId: string) => broadcastChanged(`members:${worldId}`)

async function broadcastChanged(name: string, push?: string) {
  // Never wait more than a few seconds: a lost connection must not hold up syncing.
  await sendOnce(name, 'changed', push ? { push } : {})
}

/** Starts background syncing. Safe to call more than once. */
export function startSync() {
  if (!stopMutationListener) {
    // Any local change to a synced table schedules a sync, except the writes sync itself makes while
    // pulling. (Device-only tables, like a recording being saved as it goes, don't.)
    const onChange = (parts: Record<string, unknown>) => {
      // Noted even while sync writes what it pulled: an edit in another tab can come at the same moment.
      changes.note(parts)
      if (suppress) return void (heardWhileQuiet = true)
      const tables = Object.keys(parts ?? {}).map((k) => k.split('/')[3])
      if (!tables.length || tables.some((t) => !t || (SYNCED_TABLES as readonly string[]).includes(t))) schedule()
    }
    Dexie.on('storagemutated', onChange)
    stopMutationListener = () => Dexie.on('storagemutated').unsubscribe(onChange)
    window.addEventListener('online', () => schedule(200))
    window.addEventListener('offline', () => setState({ status: 'offline' }))
    poll = setInterval(() => !document.hidden && scheduleWhole(0), POLL_EVERY)
    // Catch up straight away when the app comes back to the front. A tab asleep in the background
    // hears of no saves made meanwhile in another, so it reads everything.
    document.addEventListener('visibilitychange', () => !document.hidden && scheduleWhole(200))
  }
  showWaitingClashNotes()
  scheduleWhole(200)
}

export function stopSync() {
  stopMutationListener?.()
  stopMutationListener = undefined
  clearInterval(poll)
  clearTimeout(timer)
  for (const ch of channels.values()) supabase.removeChannel(ch)
  channels.clear()
  heard.clear()
  setState({ status: 'off', listening: undefined })
}

// ---------- opting worlds in and out ----------

/**
 * Turns sync on (or back on) for a world on this device. The owner (or someone making its first
 * cloud copy) creates or renames the cloud copy; a co-GM turning sync back on leaves the owner's
 * copy as it is (only its owner may change it) and just starts syncing again.
 */
export async function enableCloud(worldId: string) {
  const world = await db.worlds.get(worldId)
  if (!world) throw new Error('This world isn’t on this device any more.')
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) throw new Error('Sign in first, then turn sync on.')
  const { data: row, error: readError } = await supabase.from('cloud_worlds').select('id, owner').eq('id', worldId).maybeSingle()
  if (readError) throw readError
  if (!row) {
    const { error } = await supabase.from('cloud_worlds').insert({ id: worldId, name: world.name })
    if (error)
      throw new Error(
        error.code === '23505' || /duplicate|row-level security/i.test(error.message)
          ? 'This world’s cloud copy belongs to another account, and you’re not one of its GMs. Ask its owner to invite you as a co-GM, then try again.'
          : cloudErrorMessage(error, { reader: 'gm' }),
      )
  } else if (row.owner === auth.user.id) {
    const { error } = await supabase.from('cloud_worlds').update({ name: world.name }).eq('id', worldId)
    if (error) throw error
  }
  // A brand-new (or emptied) cloud copy gets everything, not just what changed since the last sync.
  // (A failed count is not an empty copy: forgetting what was synced would send this device's old rows over newer ones.)
  const { count, error: countError } = await supabase.from('records').select('id', { count: 'exact', head: true }).eq('world_id', worldId)
  if (countError) throw countError
  if (!count) await db.syncMeta.where('worldId').anyOf(worldId, TW(worldId)).delete()
  await db.worlds.update(worldId, { cloud: { enabled: true, by: auth.user.id, mine: !row || row.owner === auth.user.id } })
  confirmed.add(worldId)
  await syncNow()
  // co-GMs can draw with the world's map packs once the cloud knows which they are
  const w = await db.worlds.get(worldId)
  if (w) void shareWorldPacks(w)
}

/**
 * Whether turning sync on would send this device's copy over a cloud copy it has never synced with
 * (or has forgotten): then every row here looks like an edit, and would replace newer changes made on
 * other devices. Worth a warning first.
 */
export async function wouldOverwriteCloud(worldId: string) {
  const { count, error } = await supabase.from('records').select('id', { count: 'exact', head: true }).eq('world_id', worldId)
  // Can't tell (offline, say): stop rather than skip the warning.
  if (error) throw error
  if (!count) return false
  return (await db.syncMeta.where({ worldId }).filter((m) => !!m.hash || !!m.deleted).count()) === 0
}

/**
 * Stops syncing this world on this device. What was last synced is remembered, so turning it back
 * on picks up deletes and changes made elsewhere instead of pushing every old row back up. A sync
 * already running stops sending this world, and is waited for, so it can't switch syncing back on.
 */
export async function disableCloud(worldId: string, forget = false) {
  closing.add(worldId)
  try {
    await db.worlds.update(worldId, { cloud: undefined })
    await idle()
    if (forget) await db.syncMeta.where('worldId').anyOf(worldId, TW(worldId)).delete()
    const ch = channels.get(worldId)
    if (ch) {
      supabase.removeChannel(ch)
      channels.delete(worldId)
      listening(worldId, false)
    }
  } finally {
    closing.delete(worldId)
    confirmed.delete(worldId)
  }
}

/** Removes the cloud copy (and its share link) entirely. Local data on this device is kept. */
export async function deleteCloudCopy(worldId: string) {
  // No sync sends this world while its files are being removed (it would leave files behind).
  closing.add(worldId)
  // The players' open apps are told once it is gone (LIVE-7): the room is entered first, while the server
  // still knows whose world it is.
  const table = joinRoom(`table:${worldId}`)
  try {
    await idle()
    // Files are listed a thousand at a time; keep going until none are left (or nothing more can be removed).
    for (let round = 0; round < 100; round++) {
      const { data: files, error } = await supabase.storage.from('assets').list(worldId, { limit: 1000 })
      if (error) throw error
      if (!files?.length) break
      const { error: removeError } = await supabase.storage.from('assets').remove(files.map((f) => `${worldId}/${f.name}`))
      if (removeError) throw removeError
    }
    const { error } = await supabase.from('cloud_worlds').delete().eq('id', worldId)
    if (error) throw error
    await table.send(WORLD_GONE, {}, 2000)
    await disableCloud(worldId, true)
  } finally {
    table.leave()
    closing.delete(worldId)
  }
}

/**
 * Deletes the signed-in person's account: the cloud copy and files of every world they own, then
 * the account itself (which also removes their memberships, claimed characters, notes and
 * questions in other people's worlds). Worlds saved on this device are kept.
 */
export async function deleteMyAccount() {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) throw new Error('Not signed in')
  const { data: owned, error } = await supabase.from('cloud_worlds').select('id').eq('owner', auth.user.id)
  if (error) throw error
  // The pictures of their map packs first (the packs' rows go with the account): if they can't all be
  // removed, nothing else is, so none are left online that nobody could remove afterwards.
  await deleteMyPackFiles().catch((e) => {
    console.warn('Map pack pictures', e)
    throw new Error('Your map pack pictures couldn’t all be removed from the cloud, so your account hasn’t been deleted. Nothing else was changed. Try again in a minute.')
  })
  for (const w of owned ?? []) await deleteCloudCopy(w.id)
  const { error: deleteError } = await supabase.rpc('delete_my_account')
  if (deleteError) throw deleteError
  await supabase.auth.signOut({ scope: 'local' })
}

export interface CloudWorld {
  id: string
  name: string
  share_token: string | null
  updated_at: string
}

export async function listCloudWorlds(): Promise<CloudWorld[]> {
  // Worlds you own or are a co-GM of: worlds you joined as a player are opened as read-only copies instead.
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return []
  const [own, gm] = await Promise.all([
    supabase.from('cloud_worlds').select('id, name, share_token, updated_at').eq('owner', auth.user.id),
    supabase.from('world_members').select('world_id, cloud_worlds(id, name, share_token, updated_at)').eq('user_id', auth.user.id).eq('role', 'gm'),
  ])
  if (own.error) throw own.error
  const coGm = ((gm.data ?? []) as unknown as { cloud_worlds: CloudWorld | null }[]).flatMap((r) => (r.cloud_worlds ? [r.cloud_worlds] : []))
  return [...(own.data as CloudWorld[]), ...coGm].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

/** Brings a cloud world onto this device (e.g. a second computer or a tablet). */
export async function downloadCloudWorld(cw: CloudWorld) {
  // Counts as a sync, so a sync started meanwhile waits for it instead of downloading every file a second time.
  await idle()
  // The pages come first, so the world opens; its files follow in the background.
  const later: Pulled[] = []
  const by = (await supabase.auth.getSession()).data.session?.user.id
  const job = oneTabAtATime(async () => {
    if (!(await db.worlds.get(cw.id))) {
      const now = Date.now()
      // Placeholder until the real world row arrives in the first pull. Noted as what was last synced, so the
      // cloud's version replaces it, and something changed on it before that arrives (the line dropped, and the
      // empty world was opened) goes onto the real one instead of the blank going over it. (With an empty list of
      // the GM's own things, so those merge each kind on its own: mergeGmScreen needs a start.)
      const placeholder: World = { id: cw.id, name: cw.name, description: '', system: 'System agnostic', createdAt: now, updatedAt: now, gmScreen: { pages: [], rolls: [] }, cloud: { enabled: true, by } }
      await db.worlds.add(placeholder)
      await db.syncMeta.put({ key: metaKey('worlds', cw.id), worldId: cw.id, hash: fingerprint(toData('worlds', placeholder as never)), base: toData('worlds', placeholder as never) })
    } else {
      await db.worlds.update(cw.id, { cloud: { enabled: true, by } })
    }
    confirmed.add(cw.id)
    await quietly(() => pullWorld(cw.id, later))
    for (const rec of later) fetchingLater.add(metaKey('assets', rec.id))
  })
  running = job.finally(() => {
    running = undefined
  })
  await running
  void fetchLater(cw.id, later)
  schedule(200)
}

/** Downloads a newly arrived world's files, pictures first and recordings last, while it's open. */
async function fetchLater(worldId: string, files: Pulled[]) {
  const rank = (r: Pulled) => (/^(audio|video)\//.test(String(r.data?.mime ?? '')) ? 1 : 0)
  try {
    await loadInBackground(worldId, 'downloading', [...files].sort((a, b) => rank(a) - rank(b)), async (rec) => {
      const key = metaKey('assets', rec.id)
      try {
        // As in applyRemote: a file row that isn't the file it came as is left alone.
        if (!rowOf(worldId, 'assets', rec.id, rec.data)) return void leftOut('assets', rec.id)
        const { data: file, error } = await supabase.storage.from('assets').download(storagePath(worldId, rec.id))
        // One that fails is fetched again by the next sync.
        if (error || !file || !rec.data) return
        // The file and its sync record are saved together, so a sync running meanwhile never takes
        // it for a new upload; only these writes are kept from counting as edits.
        const kept = await quietly(() =>
          db.transaction('rw', [db.worlds, db.assets, db.syncMeta], async () => {
            if (!(await db.worlds.get(worldId))) return false
            // Already here, or deleted on another device while it waited.
            if ((await db.assets.get(rec.id)) || (await db.syncMeta.get(key))?.deleted) return true
            await db.assets.put({ ...(rec.data as unknown as Asset), blob: file })
            await db.syncMeta.put({ key, worldId, hash: fingerprint(rec.data!), base: rec.data! })
            return true
          }),
        )
        // The world was deleted meanwhile.
        if (!kept) return false
      } catch {
        // Fetched again by the next sync.
      } finally {
        fetchingLater.delete(key)
      }
    })
  } finally {
    for (const rec of files) fetchingLater.delete(metaKey('assets', rec.id))
    schedule(200)
  }
}
