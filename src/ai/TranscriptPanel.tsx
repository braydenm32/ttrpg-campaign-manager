import { useEffect, useRef, useState } from 'react'
import { withoutAi } from './hidden'
import { Help } from '../help'
import { Link } from 'react-router-dom'
import { db, type Recording, type Session, type Transcript, type TranscriptLine } from '../db'
import { useLiveQuery } from 'dexie-react-hooks'
import { formatTime } from '../recorder'
import { DEVICE_MODELS, getAiSettings, setAiSettings, useAiSettings } from './settings'
import { saveTranscript, speakerLabels, speakerName } from './transcript'
import { Ico } from '../icons'
import { Cloud, Desktop, Scroll, UserSound, UsersThree } from '@phosphor-icons/react'
import { worldPath } from '../paths'
import { removeWithUndo, toast } from '../undo'
import { sure } from '../review'
import { partyOf } from '../sessions'
import { forgetVoices, keepPrints, rememberVoice, savedVoices } from './voicesSaved'

type Engine = 'device' | 'cloud'

const TRIES_AGAIN = 'The app tries again each time you open a session’s recordings on this device, or you can delete it in your AssemblyAI account.'

/** Deletes AssemblyAI's copy of every job sent from this device that nothing here waits on any more. */
async function deleteAssemblyLeftovers(key: string) {
  const { deleteCloudLeftovers } = await import('./cloud')
  await deleteCloudLeftovers(key)
}

/**
 * When sessions go for good (a whole world deleted): AssemblyAI's copies of transcripts they're still
 * waiting on are deleted there too, unless the GM keeps copies there. If a delete fails it's tried
 * again later (see cloud.ts). Returns the jobs it let go of.
 */
export async function forgetCloudTranscripts(sessions: Session[]) {
  const { assemblyKey, keepAtAssembly } = getAiSettings()
  if (keepAtAssembly) return []
  const { forgetCloudJob, jobsInUse } = await import('./cloud')
  const ids = [...jobsInUse(sessions)]
  for (const id of ids) void forgetCloudJob(id, assemblyKey.trim())
  return ids
}

/** How many transcripts still being made dropCloudTranscripts would stop (none when the GM keeps copies at AssemblyAI), to say so before deleting. */
export async function transcriptsBeingMade(sessions: Session[]) {
  if (getAiSettings().keepAtAssembly) return 0
  const { jobsInUse } = await import('./cloud')
  return jobsInUse(sessions).size
}

/**
 * Before sessions are deleted to the bin (a session, or a campaign with its sessions): the same, and
 * the transcripts still being made are taken off them, so a restored session doesn't wait on a job
 * that's gone. Returns the jobs it stopped.
 */
export async function dropCloudTranscripts(sessions: Session[]) {
  const ids = await forgetCloudTranscripts(sessions)
  for (const s of sessions) for (const r of s.recordings) if (r.transcript?.pending?.jobId && ids.includes(r.transcript.pending.jobId)) await saveTranscript(s.id, r.assetId, undefined)
  return ids
}

/**
 * Under each recording: turn it into text (on this device, or in the cloud with speaker labels),
 * then read it, search it, click a line to hear it, and name the speakers.
 */
function TranscriptPanelWithAi({
  sessionId,
  recording,
  worldId,
  seek,
  focus,
}: {
  sessionId: string
  recording: Recording
  worldId: string
  seek: (t: number) => void
  /** A moment (in seconds) to open the transcript at and highlight. */
  focus?: number
}) {
  const t = recording.transcript
  const [job, setJob] = useState<{ engine: Engine; detail: string; fraction: number; abort: AbortController }>()
  const [error, setError] = useState('')
  /** Said under the finished transcript, e.g. when AssemblyAI couldn't delete its copy. */
  const [note, setNote] = useState('')
  const settings = useAiSettings()

  const running = useRef<AbortController>(undefined)
  const busy = !!job

  // Leaving the page would stop on-device transcription; ask first. (It can carry on later.)
  useEffect(() => {
    if (!busy) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])
  // Moving to another page in the app stops the job too; progress so far is already saved.
  useEffect(() => () => running.current?.abort(), [])
  // Copies left at AssemblyAI (a transcript started over, a session deleted, a delete that failed): try again.
  const assemblyKey = settings.assemblyKey.trim()
  useEffect(() => {
    if (assemblyKey && !settings.keepAtAssembly) void deleteAssemblyLeftovers(assemblyKey)
  }, [assemblyKey, settings.keepAtAssembly])

  const run = async (engine: Engine) => {
    setError('')
    setNote('')
    // Checking on a cloud transcript already under way needs no audio: AssemblyAI has it.
    const resuming = engine === 'cloud' && t?.engine === 'cloud' && !!t.pending?.jobId
    const asset = resuming ? undefined : await db.assets.get(recording.assetId)
    if (!resuming && !asset) return setError('The audio file for this recording is missing.')
    // The first time on this device, check the table agreed to their voices going to a US company.
    if (engine === 'cloud' && !resuming && !getAiSettings().assemblyAgreed) {
      if (
        !(await sure({
          title: 'Did everyone agree to sending it to AssemblyAI?',
          note: '“Transcribe in the cloud” uploads the whole recording to AssemblyAI, a company in the United States, to be turned into text. Ask everyone who was recorded first.',
          confirm: 'Everyone agreed: send it',
          danger: true,
        }))
      )
        return
      setAiSettings({ assemblyAgreed: true })
    }
    const abort = new AbortController()
    running.current = abort
    const progress = (detail: string, fraction = 0) => setJob({ engine, detail, fraction, abort })
    progress('Starting…')
    try {
      if (engine === 'device') await runDevice(asset!.blob, abort.signal, progress)
      else await runCloud(asset?.blob, abort.signal, progress)
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError((err as Error).message || 'The transcript couldn’t be made. The recording is safe: try again.')
    } finally {
      running.current = undefined
      setJob(undefined)
    }
  }

  const runDevice = async (blob: Blob, signal: AbortSignal, progress: (d: string, f?: number) => void) => {
    const { transcribeOnDevice, recordingDuration } = await import('./device')
    const model = DEVICE_MODELS[settings.deviceModel].id
    // Carry on from an earlier, unfinished on-device run with the same model.
    const resume = t?.engine === 'device' && t.pending && t.model === model ? t : undefined
    const duration = resume?.pending?.duration || (await recordingDuration(blob))
    let lines: TranscriptLine[] = resume?.lines ?? []
    const base: Transcript = { engine: 'device', model, lines, speakers: t?.speakers, createdAt: Date.now() }
    await transcribeOnDevice({
      blob,
      model,
      language: settings.language === 'en' ? 'en' : undefined,
      from: resume?.pending?.doneUntil ?? 0,
      duration,
      signal,
      onProgress: (p) => progress(p.detail, p.fraction),
      onLines: async (more, doneUntil) => {
        lines = [...lines, ...more]
        await saveTranscript(sessionId, recording.assetId, { ...base, lines, pending: { doneUntil, duration } })
      },
    })
    await saveTranscript(sessionId, recording.assetId, { ...base, lines })
  }

  const runCloud = async (blob: Blob | undefined, signal: AbortSignal, progress: (d: string, f?: number) => void) => {
    const { forgetCloudJob, keepCloudJob, noteCloudJob, startCloudJob, waitForCloudJob } = await import('./cloud')
    const key = settings.assemblyKey.trim()
    // A job started earlier may still be running at AssemblyAI; pick it up instead of paying twice.
    let jobId = t?.engine === 'cloud' ? t.pending?.jobId : undefined
    if (!jobId) {
      if (!blob) throw new Error('The audio file for this recording is missing.')
      progress(`Uploading ${Math.round(blob.size / 1e6)} MB to AssemblyAI…`)
      jobId = await startCloudJob(blob, key, settings.language, signal)
      // Noted on this device until AssemblyAI's copy is deleted, whatever happens to the transcript here.
      noteCloudJob(jobId, key, worldId)
      await saveTranscript(sessionId, recording.assetId, {
        engine: 'cloud',
        lines: [],
        speakers: t?.speakers,
        pending: { jobId },
        createdAt: Date.now(),
      })
    }
    progress('AssemblyAI is transcribing. This usually takes a few minutes; you can leave this page and come back.', 0.5)
    const lines = await waitForCloudJob(jobId, key, signal)
    await saveTranscript(sessionId, recording.assetId, { engine: 'cloud', model: 'AssemblyAI', lines, speakers: t?.speakers, createdAt: Date.now() })
    // Saved here, so AssemblyAI's copy can go (unless the GM chose to keep one there).
    if (settings.keepAtAssembly) keepCloudJob(jobId)
    else if (!(await forgetCloudJob(jobId, key))) setNote(`The transcript is saved here, but AssemblyAI didn’t delete its copy yet. ${TRIES_AGAIN}`)
  }

  const startOver = async (was: Transcript) => {
    const jobId = was.engine === 'cloud' ? was.pending?.jobId : undefined
    if (!jobId || settings.keepAtAssembly)
      return removeWithUndo(
        'Transcript started over.',
        () => saveTranscript(sessionId, recording.assetId, undefined),
        () => saveTranscript(sessionId, recording.assetId, was),
      )
    // AssemblyAI's copy goes first, so the table's talk isn't left there; it can't be picked up again afterwards.
    if (
      !(await sure({
        title: 'Start the transcript over?',
        note: 'The cloud transcript is deleted from AssemblyAI too, so it can’t be picked up again.',
        confirm: 'Start over',
        danger: true,
      }))
    )
      return
    setNote('')
    await saveTranscript(sessionId, recording.assetId, undefined)
    const { forgetCloudJob } = await import('./cloud')
    if (!(await forgetCloudJob(jobId, settings.assemblyKey.trim()))) setNote(`Started over. AssemblyAI didn’t delete its copy yet (it may still be working on it). ${TRIES_AGAIN}`)
  }

  if (job)
    return (
      <div className="transcript-job">
        <div className="row spread">
          <span className="small">
            {job.engine === 'device' ? '💻' : '☁️'} {job.detail}
          </span>
          <button className="ghost small" onClick={() => job.abort.abort()}>
            {job.engine === 'cloud' ? 'Stop waiting' : 'Pause'}
          </button>
        </div>
        <progress value={job.fraction || undefined} max={1} />
        {job.engine === 'device' && (
          <p className="muted small">Keep this page open. If you leave or pause, it will carry on from where it got to next time.</p>
        )}
      </div>
    )

  if (!t || t.pending)
    return (
      <div className="transcript-start">
        {t?.pending && (
          <p className="small">
            {t.engine === 'cloud'
              ? '☁️ A cloud transcript was started for this recording.'
              : `💻 Transcribed ${formatTime(t.pending.doneUntil ?? 0)} so far.`}
          </p>
        )}
        <div className="row wrap">
          <button onClick={() => run('device')} title="Free and private. Slower; voices are told apart afterwards if you ask.">
            <Ico as={Desktop} /> {t?.pending && t.engine === 'device' ? 'Carry on transcribing' : 'Transcribe on this device'}
          </button>
          <button
            onClick={() => run('cloud')}
            disabled={!settings.assemblyKey.trim()}
            title={settings.assemblyKey.trim() ? 'Uses your AssemblyAI account. Faster, and tells speakers apart.' : 'Add an AssemblyAI key in World settings first.'}
          >
            <Ico as={Cloud} /> {t?.pending && t.engine === 'cloud' ? 'Check on cloud transcript' : 'Transcribe in the cloud'}
          </button>
          <Help topic="transcript" />
          {t?.pending && (
            <button className="ghost small" onClick={() => startOver(t)}>
              Start over
            </button>
          )}
        </div>
        <p className="muted small">
          On this device: free and private, but slow (roughly real time); it can tell voices apart afterwards, on this device too. In the cloud: a few
          minutes, names each speaker, and costs well under a dollar for a long session on your own{' '}
          <Link to={`${worldPath(worldId)}/settings?tab=device`}>AssemblyAI key</Link> (AssemblyAI is in the United States).
        </p>
        {note && <p className="notice small">{note}</p>}
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    )

  return (
    <>
      {note && <p className="notice small">{note}</p>}
      <TranscriptView
        sessionId={sessionId}
        worldId={worldId}
        recording={recording}
        transcript={t}
        seek={seek}
        focus={focus}
        onRedo={() =>
          removeWithUndo(
            'Transcript thrown away, ready to make a new one.',
            () => saveTranscript(sessionId, recording.assetId, undefined),
            () => saveTranscript(sessionId, recording.assetId, t),
          )
        }
      />
    </>
  )
}

function TranscriptView({
  sessionId,
  worldId,
  recording,
  transcript: t,
  seek,
  focus,
  onRedo,
}: {
  sessionId: string
  worldId: string
  recording: Recording
  transcript: Transcript
  seek: (t: number) => void
  focus?: number
  onRedo: () => void
}) {
  const [q, setQ] = useState('')
  const [naming, setNaming] = useState(false)
  const [voicing, setVoicing] = useState(false)
  // Scroll to the linked line once per link, not every time the session changes.
  const scrolledTo = useRef<number>(undefined)
  const scrollOnce = (el: HTMLLIElement | null) => {
    if (!el || scrolledTo.current === focus) return
    scrolledTo.current = focus
    el.scrollIntoView({ block: 'center' })
  }
  const known = useKnownSpeakers(worldId, sessionId, recording.assetId)
  const labels = speakerLabels(t)
  const query = q.trim().toLowerCase()
  const shown = query ? t.lines.filter((l) => l.text.toLowerCase().includes(query) || speakerName(t, l.speaker).toLowerCase().includes(query)) : t.lines

  const rename = async (label: string, name: string) => {
    if ((t.speakers?.[label] ?? '') === name) return
    await db.sessions
      .where('id')
      .equals(sessionId)
      .modify((s) => {
        const tr = s.recordings.find((r) => r.assetId === recording.assetId)?.transcript
        if (tr) tr.speakers = { ...tr.speakers, [label]: name }
      })
    // A voice told apart on this device is remembered under its name, for next time.
    if (t.engine === 'device') rememberVoice(worldId, recording.assetId, label, name)
  }

  return (
    <details className="transcript" open={focus !== undefined || undefined}>
      <summary>
        <Ico as={Scroll} /> Transcript <span className="muted small">({t.lines.length} lines, {t.engine === 'cloud' ? 'cloud' : 'this device'})</span>
      </summary>

      <div className="row wrap transcript-tools">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the transcript" />
        {labels.length > 0 && (
          <button className="ghost small" onClick={() => setNaming(!naming)}>
            <Ico as={UserSound} /> Name speakers
          </button>
        )}
        {t.engine === 'device' && t.lines.length > 0 && (
          <button className="ghost small" aria-expanded={voicing} onClick={() => setVoicing(!voicing)}>
            <Ico as={UsersThree} /> {labels.length ? 'Tell voices apart again' : 'Tell voices apart'}
          </button>
        )}
        <button
          className="ghost small"
          // No question: the note's Undo puts the transcript back.
          onClick={onRedo}
        >
          Redo
        </button>
      </div>
      {voicing && (
        <VoicesPanel
          sessionId={sessionId}
          worldId={worldId}
          recording={recording}
          transcript={t}
          onDone={() => {
            setVoicing(false)
            setNaming(true)
          }}
        />
      )}
      {naming && (
        <div className="speaker-names">
          {known.last && (
            <p className="small">
              <button className="small" onClick={() => setSpeakers(sessionId, recording.assetId, labels, known.last!)}>
                Same as last time
              </button>{' '}
              <span className="muted">
                Fills in {Object.values(known.last).filter(Boolean).slice(0, 4).join(', ')}
                {Object.values(known.last).filter(Boolean).length > 4 ? '…' : ''} by speaker letter. AssemblyAI letters people in the order they first speak, so
                check each one against what they first say.
              </span>
            </p>
          )}
          <datalist id={`speakers-${recording.assetId}`}>
            {known.names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
          {labels.map((l) => (
            // Keyed by the saved name too, so "Same as last time" refills the boxes, but naming one
            // speaker doesn't rebuild the others (Tab moves on to the next box as it should).
            <label key={`${l}:${t.speakers?.[l] ?? ''}`} className="row small">
              <span className="speaker-chip">{l}</span>
              <input
                defaultValue={t.speakers?.[l] ?? ''}
                list={`speakers-${recording.assetId}`}
                placeholder={`Who is speaker ${l}? e.g. “Sam (Wren)”`}
                onBlur={(e) => rename(l, e.target.value)}
              />
              <span className="muted">first says “{t.lines.find((x) => x.speaker === l)?.text.slice(0, 60)}…”</span>
            </label>
          ))}
          {t.engine === 'device' && <ForgetVoices worldId={worldId} />}
        </div>
      )}
      {t.lines.length === 0 ? (
        <p className="muted small">No speech was found in this recording.</p>
      ) : (
        <ol className="transcript-lines">
          {shown.slice(0, query ? 300 : undefined).map((l, i) => (
            <li
              key={`${l.start}-${i}`}
              className={focus !== undefined && Math.floor(l.start) === focus ? 'focus' : undefined}
              ref={focus !== undefined && Math.floor(l.start) === focus ? scrollOnce : undefined}
            >
              <button className="link" onClick={() => seek(l.start)} title="Play from here">
                <code>{formatTime(l.start)}</code>
              </button>
              {l.speaker && <strong className={`speaker speaker-${labels.indexOf(l.speaker) % 6}`}>{speakerName(t, l.speaker)}</strong>}
              <span>{l.text}</span>
            </li>
          ))}
        </ol>
      )}
    </details>
  )
}

/**
 * Speaker names used before in this world: every name given in any transcript (for the name boxes'
 * suggestions), and the names from the latest other transcript that has them ("Same as last time").
 */
function useKnownSpeakers(worldId: string, sessionId: string, assetId: string) {
  return (
    useLiveQuery(async () => {
      const sessions = await db.sessions.where({ worldId }).toArray()
      const named = sessions
        .flatMap((s) => s.recordings.map((r) => ({ s, r })))
        .filter(({ r }) => r.assetId !== assetId && r.transcript?.speakers && Object.values(r.transcript.speakers).some((n) => n.trim()))
        .sort((a, b) => b.r.startedAt - a.r.startedAt)
      const names = [...new Set(named.flatMap(({ r }) => Object.values(r.transcript!.speakers!).map((n) => n.trim()).filter(Boolean)))].sort()
      const last = named.find(({ s }) => s.id !== sessionId)?.r.transcript?.speakers ?? named[0]?.r.transcript?.speakers
      return { names, last }
    }, [worldId, sessionId, assetId]) ?? { names: [] as string[], last: undefined as Record<string, string> | undefined }
  )
}

/** Copies names onto this transcript's speakers by letter, keeping any already given. */
function setSpeakers(sessionId: string, assetId: string, labels: string[], from: Record<string, string>) {
  return db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => {
      const tr = s.recordings.find((r) => r.assetId === assetId)?.transcript
      if (!tr) return
      const next = { ...tr.speakers }
      for (const l of labels) if (!next[l]?.trim() && from[l]?.trim()) next[l] = from[l]
      tr.speakers = next
    })
}

/**
 * “Tell voices apart” under a transcript made on this device (src/ai/voices.ts): how many people
 * talk, then a second listen with a voice model on this device that letters each line by voice.
 */
function VoicesPanel({ sessionId, worldId, recording, transcript: t, onDone }: { sessionId: string; worldId: string; recording: Recording; transcript: Transcript; onDone: () => void }) {
  // A guess at how many talk: the characters at the table and the GM (or the party, or the letters already found).
  const guess = useLiveQuery(async () => {
    const s = await db.sessions.get(sessionId)
    if (!s) return 4
    const party = partyOf(await db.entities.where({ worldId }).toArray(), s.campaignId, { activeOnly: true })
    return (s.present?.length ?? party.length) + 1
  }, [sessionId, worldId])
  const [count, setCount] = useState<number>()
  const [job, setJob] = useState<{ detail: string; fraction: number; abort: AbortController }>()
  const [error, setError] = useState('')
  const voices = Math.max(2, Math.min(12, count ?? Math.max(speakerLabels(t).length, guess ?? 4, 2)))
  // Leaving the page stops it; nothing is saved until it's done.
  useEffect(() => {
    if (!job) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [job])
  // Moving to another page in the app stops it too.
  const running = useRef<AbortController>(undefined)
  useEffect(() => () => running.current?.abort(), [])
  const run = async () => {
    setError('')
    const asset = await db.assets.get(recording.assetId)
    if (!asset) return setError('The audio file for this recording is missing.')
    const abort = new AbortController()
    running.current = abort
    setJob({ detail: 'Starting…', fraction: 0, abort })
    try {
      const { tellVoicesApart } = await import('./voices')
      const out = await tellVoicesApart({ blob: asset.blob, lines: t.lines, voices, worldId, signal: abort.signal, onProgress: (p) => setJob({ detail: p.detail, fraction: p.fraction, abort }) })
      keepPrints(recording.assetId, out.prints)
      await db.sessions
        .where('id')
        .equals(sessionId)
        .modify((s) => {
          const tr = s.recordings.find((r) => r.assetId === recording.assetId)?.transcript
          if (!tr || tr.lines.length !== out.labels.length) return
          tr.lines = tr.lines.map((l, i) => ({ ...l, speaker: out.labels[i] }))
          // The old names went with the old letters.
          tr.speakers = out.named
        })
      const found = Object.keys(out.prints).length
      const named = Object.values(out.named)
      toast(
        `Found ${found} voice${found === 1 ? '' : 's'}.${named.length ? ` ${named.join(', ')} ${named.length === 1 ? 'was' : 'were'} named from earlier sessions: check ${named.length === 1 ? 'it' : 'them'}.` : ''} Name the rest from what each first says.`,
      )
      onDone()
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setError((err as Error).message || 'Telling the voices apart didn’t work.')
    } finally {
      running.current = undefined
      setJob(undefined)
    }
  }
  if (job)
    return (
      <div className="transcript-job">
        <div className="row spread">
          <span className="small"><Ico as={UsersThree} /> {job.detail}</span>
          <button className="ghost small" onClick={() => job.abort.abort()}>
            Stop
          </button>
        </div>
        <progress value={job.fraction || undefined} max={1} />
        <p className="muted small">Keep this page open. Stopping keeps the transcript as it was.</p>
      </div>
    )
  return (
    <div className="voices-panel">
      <p className="small">
        Listens to each line again on this device and sorts the lines by voice, so you can name who said what. <Help topic="voices" />
      </p>
      <label className="row small">
        How many people talk in this recording?
        <input type="number" min={2} max={12} value={voices} onChange={(e) => setCount(Number(e.target.value) || undefined)} style={{ width: '4.5em' }} />
      </label>
      <p className="muted small">
        The first time, it downloads a voice model to this device; after that it works offline, and nothing leaves this device. It takes a while for a long session.
        {speakerLabels(t).length > 0 && ' The speakers you named here are replaced.'}
      </p>
      <div className="row wrap">
        <button className="primary" onClick={() => void run()}>
          <Ico as={UsersThree} /> Tell {voices} voices apart
        </button>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  )
}

/** Forgets the voices this device remembers in this world (and the prints of each recording's letters). */
function ForgetVoices({ worldId }: { worldId: string }) {
  const [count, setCount] = useState(() => savedVoices(worldId).length)
  const assets = useLiveQuery(async () => (await db.sessions.where({ worldId }).toArray()).flatMap((s) => s.recordings.map((r) => r.assetId)), [worldId])
  if (!count) return null
  return (
    <p className="small muted">
      This device remembers {count} voice{count === 1 ? '' : 's'} by name, to name them in the next session’s transcript.{' '}
      <button
        className="small ghost"
        onClick={async () => {
          if (
            !(await sure({
              title: 'Forget every voice?',
              note: 'This device forgets every voice it remembers in this world, for good. Names already given stay.',
              confirm: 'Forget them',
              danger: true,
            }))
          )
            return
          forgetVoices(worldId, assets ?? [])
          setCount(0)
        }}
      >
        Forget them
      </button>
    </p>
  )
}

/** Hidden while the world's AI tools are (World settings › Hide AI tools). */
export const TranscriptPanel = withoutAi(TranscriptPanelWithAi)
