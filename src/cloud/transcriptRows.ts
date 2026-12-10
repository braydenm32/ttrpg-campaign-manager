import type { Transcript } from '../db'

/**
 * A session's transcripts in the cloud (src/cloud/sync.ts). On the device a transcript lives in its
 * session (`Recording.transcript`), as it always has. In the cloud each one is a row of its own,
 * kind `transcripts`, id `<session id>/<recording's file id>`, so a session's row stays small: a
 * change to its notes doesn't send hours of transcript again, other devices don't download it again,
 * and the server doesn't read through it each time players open the world. Players never get these
 * rows (`player_view` reads none of them), as they never got the transcripts inside sessions.
 *
 * A session row written by an older version of the app can still hold its transcripts inside: they
 * are taken out on the way in (`transcriptsIn`), kept, and sent up as rows of their own.
 */

export const TRANSCRIPTS = 'transcripts'

export const transcriptId = (sessionId: string, assetId: string) => `${sessionId}/${assetId}`

/**
 * The `worldId` a transcript's sync note is filed under (`syncMeta`). Not the world's own: a tab
 * still running a version from before transcripts were rows of their own reads every note filed
 * under the world, takes a note with no row of its own behind it for a row deleted on this device,
 * and would send each transcript up as deleted. Notes filed here it never sees.
 */
export const transcriptWorld = (worldId: string) => `transcripts:${worldId}`

/**
 * Transcripts taken off a recording on this device on purpose (Start over, say), by their id
 * (`transcriptId`), kept where every tab of this browser reads them. Sync sends such a transcript
 * up as deleted. One missing from a recording that is still there without this mark was lost some
 * other way (a tab still running an older version put an older copy of the session over it): sync
 * puts back the copy it last synced, rather than deleting it everywhere.
 */
const GONE = 'atlas.transcriptsGone'
const goneList = (): string[] => {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(GONE) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
const saveGone = (ids: string[]) => {
  try {
    if (ids.length) globalThis.localStorage?.setItem(GONE, JSON.stringify(ids.slice(-1000)))
    else globalThis.localStorage?.removeItem(GONE)
  } catch {
    // No room, or no storage: the transcript is put back from the cloud's copy, never lost.
  }
}
export const transcriptGone = (id: string) => goneList().includes(id)
export function markTranscriptGone(id: string, gone = true) {
  const ids = goneList().filter((x) => x !== id)
  if (gone) ids.push(id)
  else if (ids.length === goneList().length) return
  saveGone(ids)
}

type Data = Record<string, unknown>
const recordingsOf = (session: Data) => (Array.isArray(session.recordings) ? (session.recordings as Data[]) : [])
const isTranscript = (t: unknown): t is Transcript => !!t && typeof t === 'object' && !Array.isArray(t)

/** A session's row as it goes to the cloud: its recordings without their transcripts. */
export function sessionWithoutTranscripts(session: Data): Data {
  if (!recordingsOf(session).some((r) => r && typeof r === 'object' && 'transcript' in r)) return session
  return {
    ...session,
    recordings: recordingsOf(session).map((r) => {
      if (!r || typeof r !== 'object') return r
      const { transcript: _t, ...rest } = r
      return rest
    }),
  }
}

/** The transcripts inside a session's row, by the file id of their recording. */
export function transcriptsIn(session: Data): Map<string, Transcript> {
  const out = new Map<string, Transcript>()
  for (const r of recordingsOf(session)) {
    if (!r || typeof r !== 'object' || typeof r.assetId !== 'string' || !isTranscript(r.transcript)) continue
    const t = cleanTranscript(r.transcript)
    if (t) out.set(r.assetId, t)
  }
  return out
}

/** A session's transcripts as the cloud keeps them, each with its own id and whose it is. */
export function transcriptRows(session: Data): { id: string; data: Data }[] {
  const sessionId = session.id as string
  const worldId = session.worldId as string
  return [...transcriptsIn(session)].map(([assetId, t]) => {
    const id = transcriptId(sessionId, assetId)
    return { id, data: { ...t, id, worldId, sessionId, assetId } }
  })
}

/** The transcript in a cloud row, without the row's own id and whose it is. */
export function transcriptOf(data: Data): Transcript {
  const { id: _i, worldId: _w, sessionId: _s, assetId: _a, ...t } = data
  return t as unknown as Transcript
}

/**
 * A transcript (or a transcript's cloud row) made safe to keep: its lines must be a list of lines,
 * its speakers' names words. Anything else on it is kept as it is, so a transcript that was fine to
 * begin with comes out exactly the same (sync compares them). Undefined when it isn't one at all.
 */
export function cleanTranscript<T extends Data | Transcript>(t: T): T | undefined {
  if (!isTranscript(t)) return undefined
  const d = t as unknown as Data
  const lines = Array.isArray(d.lines) ? d.lines : []
  const goodLines = lines.filter((l) => !!l && typeof l === 'object' && typeof (l as Data).text === 'string' && Number.isFinite((l as Data).start))
  const speakers = d.speakers && typeof d.speakers === 'object' && !Array.isArray(d.speakers) ? (d.speakers as Data) : undefined
  const goodSpeakers = speakers && Object.values(speakers).every((n) => typeof n === 'string')
  if (goodLines.length === lines.length && Array.isArray(d.lines) && (!d.speakers || goodSpeakers)) return t
  const out: Data = { ...d, lines: goodLines }
  if (d.speakers && !goodSpeakers) {
    if (speakers) out.speakers = Object.fromEntries(Object.entries(speakers).filter(([, n]) => typeof n === 'string'))
    else delete out.speakers
  }
  return out as T
}

/** Whether a cloud row is the transcript it says it is: its id, session and recording agree. */
export function transcriptRowOk(id: string, worldId: string, data: Data | null) {
  if (!data) return id.includes('/')
  return data.id === id && data.worldId === worldId && typeof data.sessionId === 'string' && typeof data.assetId === 'string' && transcriptId(data.sessionId, data.assetId) === id
}
