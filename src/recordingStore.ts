import { useSyncExternalStore } from 'react'
import { db, newId, type Bookmark, type RecordingChunk, type Session } from './db'
import { saveFileAsAsset } from './hooks'
import { freshRows } from './keptFiles'
import { startRecording, type ActiveRecording, type RecordingTrouble, type RecordSource } from './recorder'
import { saveFile } from './saveFile'
import { stayAwake } from './stayAwake'

/**
 * The recording in progress, kept outside any one screen so it carries on while the GM moves
 * around the app (to the Lectern, a map, a page). Every few seconds of audio is also saved to this
 * device straight away, so if the browser crashes or the tab closes, the session page can put the
 * recording back together.
 */
export interface LiveRecording {
  recordingId: string
  sessionId: string
  worldId: string
  sessionNumber: number
  rec: ActiveRecording
  bookmarks: Bookmark[]
  bytes: number
  /** Pieces that couldn't be saved as it went (the device is nearly full, say): a crash now would lose them. */
  unsaved: number
  /** The sound stopped or went quiet (src/recorder.ts), shown loudly until it's back or the GM saves. */
  trouble?: RecordingTrouble
  source: RecordSource
}

let live: LiveRecording | undefined
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const recordingStore = {
  get: () => live,
  subscribe: (l: () => void) => {
    listeners.add(l)
    return () => listeners.delete(l)
  },
}

export const useLiveRecording = () => useSyncExternalStore(recordingStore.subscribe, recordingStore.get)

/** How long it has recorded, in seconds: the clock stops where the sound did. */
export const recordedFor = (live: LiveRecording, now: number) => ((live.trouble?.kind === 'stopped' ? live.trouble.at : now) - live.rec.startedAt) / 1000

const fileName = (n: number, startedAt: number, mime: string) =>
  `Session ${n} – ${new Date(startedAt).toLocaleString()}.${mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'}`

/** Lets the screen go dark again once nothing is recorded (it is kept on meanwhile: a phone that locks stops hearing, LAUNCH-17). */
let letSleep: (() => void) | undefined

const warnOnLeave = (e: BeforeUnloadEvent) => e.preventDefault()

export async function beginRecording(session: Session, source: RecordSource) {
  if (live) throw new Error(`Session #${live.sessionNumber} is already being recorded. Stop that one first.`)
  const recordingId = newId()
  let seq = 0
  const rec = await startRecording(
    source,
    (piece, bytes) => {
      const current = live
      if (!current || current.recordingId !== recordingId) return
      current.bytes = bytes
      emit()
      db.recordingChunks
        .add({ recordingId, sessionId: session.id, worldId: session.worldId, startedAt: current.rec.startedAt, seq: seq++, mime: current.rec.mime, blob: piece, bookmarks: current.bookmarks })
        .catch(() => {
          // Storage full or blocked: the recording still lives in memory until Stop, but the GM is told
          // it no longer survives a crash.
          if (live?.recordingId !== recordingId) return
          live = { ...live, unsaved: live.unsaved + 1 }
          emit()
        })
    },
    (trouble) => {
      if (live?.recordingId !== recordingId) return
      // Once nothing is recorded, that stays said (the sound coming back can't restart the recorder).
      if (live.trouble?.kind === 'stopped' || (trouble === undefined && live.trouble?.kind !== 'muted')) return
      live = { ...live, trouble }
      emit()
    },
  )
  live = { recordingId, sessionId: session.id, worldId: session.worldId, sessionNumber: session.number, rec, bookmarks: [], bytes: 0, unsaved: 0, source }
  window.addEventListener('beforeunload', warnOnLeave)
  letSleep?.()
  letSleep = stayAwake()
  emit()
}

export function addBookmark(text: string) {
  if (!live) return
  live = { ...live, bookmarks: [...live.bookmarks, { id: newId(), t: (Date.now() - live.rec.startedAt) / 1000, text: text.trim() || 'Moment' }] }
  emit()
}

/** Recordings being saved after Stop: their pieces are still there for a moment, but they aren't cut off. */
const saving = new Set<string>()

/**
 * Stops the recording and saves it as one file on the session. Saving needs about as much free space
 * again as the recording takes, so on a full device it can fail: then the recording is handed over as
 * a downloaded file instead of being lost.
 */
export async function endRecording() {
  const cur = live
  if (!cur) return
  saving.add(cur.recordingId)
  live = undefined
  window.removeEventListener('beforeunload', warnOnLeave)
  letSleep?.()
  letSleep = undefined
  emit()
  try {
    const blob = await cur.rec.stop()
    try {
      await attach(cur.sessionId, cur.worldId, cur.sessionNumber, cur.rec.startedAt, blob, cur.bookmarks)
    } catch (err) {
      const name = fileName(cur.sessionNumber, cur.rec.startedAt, blob.type)
      const why = (err as Error).message || 'this device may be full'
      // In the desktop or phone app this asks where to put it; closing that loses the recording, so it asks again once.
      const saved = (await saveFile(blob, name).catch(() => false)) || (await saveFile(blob, name).catch(() => false))
      throw new Error(
        saved
          ? `The recording couldn’t be saved in the app (${why}), so it has been saved as a file instead: ${name}. Keep that file somewhere safe.`
          : `The recording couldn’t be saved in the app (${why}), and it wasn’t saved as a file either.`,
      )
    }
    await db.recordingChunks.where({ recordingId: cur.recordingId }).delete()
  } finally {
    saving.delete(cur.recordingId)
  }
}

/** After the sound stopped: saves what was recorded and starts a new recording of the same session (once the GM has fixed the microphone). */
export async function saveAndRecordAgain() {
  const cur = live
  if (!cur) return
  await endRecording()
  const session = await db.sessions.get(cur.sessionId)
  if (session) await beginRecording(session, cur.source)
}

async function attach(sessionId: string, worldId: string, n: number, startedAt: number, blob: Blob, bookmarks: Bookmark[]) {
  const assetId = await saveFileAsAsset(worldId, blob, fileName(n, startedAt, blob.type), ['recording'])
  await db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => {
      s.recordings = [...s.recordings, { assetId, startedAt, bookmarks }]
    })
}

/** Recordings of a session that were cut off (the app closed before Stop), as saved so far. */
export async function unsavedRecordings(sessionId: string) {
  const pieces = await db.recordingChunks.where({ sessionId }).toArray()
  const byId = new Map<string, RecordingChunk[]>()
  for (const p of pieces) if (p.recordingId !== live?.recordingId && !saving.has(p.recordingId)) byId.set(p.recordingId, [...(byId.get(p.recordingId) ?? []), p])
  return [...byId.entries()].map(([recordingId, list]) => {
    list.sort((a, b) => a.seq - b.seq)
    return { recordingId, startedAt: list[0].startedAt, bytes: list.reduce((n, p) => n + p.blob.size, 0), seconds: list.length * 5, pieces: list }
  })
}

/**
 * Joins the saved pieces of a cut-off recording into one file on its session. It runs once at a
 * time (a second tap while it works does nothing, rather than adding a second copy). Joining needs
 * about as much free space again as the recording; on a full device it fails with a plain reason,
 * and the pieces stay, so it can be tried again.
 */
export async function recoverRecording(sessionId: string, recordingId: string, sessionNumber: number) {
  if (saving.has(recordingId)) return
  saving.add(recordingId)
  try {
    const list = (await db.recordingChunks.where({ recordingId }).toArray()).sort((a, b) => a.seq - b.seq)
    if (!list.length) return
    // Its pieces go once it is saved, so the whole is made of their bytes, never of pointers to them (src/keptFiles.ts).
    const blob = new Blob((await freshRows(list)).map((p) => p.blob), { type: list[0].mime })
    try {
      await attach(sessionId, list[0].worldId, sessionNumber, list[0].startedAt, blob, list.at(-1)!.bookmarks)
    } catch (err) {
      console.warn('Recovering a recording failed', err)
      const full = err instanceof Error && /quota/i.test(`${err.name} ${err.message}`)
      throw new Error(
        full
          ? `Couldn’t recover the recording: this device has run out of room. Recovering needs about as much free space again as the recording takes (${Math.round(blob.size / 1e6)} MB). Free some space (old recordings, big files, or Recently deleted in World settings › Data and backups), then press Recover it again. Nothing has been lost.`
          : 'Couldn’t recover the recording. Nothing has been lost: press Recover it to try again.',
      )
    }
    await db.recordingChunks.where({ recordingId }).delete()
  } finally {
    saving.delete(recordingId)
  }
}

export const discardRecording = (recordingId: string) => db.recordingChunks.where({ recordingId }).delete()
