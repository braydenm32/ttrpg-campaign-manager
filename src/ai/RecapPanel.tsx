import { useEffect, useRef, useState } from 'react'
import { withoutAi } from './hidden'
import { Help } from '../help'
import { Link, useLocation } from 'react-router-dom'
import { db, type Entity, type RecapDraft, type Session, type World } from '../db'
import { Markdown } from '../Markdown'
import { SecretNamesWarning } from '../SecretNamesWarning'
import { useSessionSystem } from '../gameSystem'
import { buildRecapPrompt, estimateTokens, parseRecap, RECAP_MODEL, recapCost, recapWithClaude } from './recap'
import { useAiSettings } from './settings'
import { Ico } from '../icons'
import { Eye, Lock, PenNib, Sparkle } from '@phosphor-icons/react'
import { worldPath } from '../paths'
import { WorldUpdatesReview } from './WorldUpdatesReview'
import { HighlightsDraft } from '../highlights'
import { costNote, dollarRange } from './claude'
import { ModelTag } from './ClaudeJob'
import { copyNow, OpenedNote, OpenInChat, type Opened } from './OpenInChat'
import { moveJob, startJob, stopJob, takeFinished, useJob } from './jobs'
import { TextArea } from '../stretch'
import { useReview } from '../review'
import { toast } from '../undo'

/**
 * Turns a session's transcript (and the GM's notes: Plan and What happened) into a GM summary and a player recap.
 * Two ways: open Claude or ChatGPT with everything filled in (free with an account there),
 * or one click with the GM's own Anthropic API key. Either way, the GM reviews before anything is saved.
 */
function RecapPanelWithAi({ world, session, entities }: { world: World; session: Session; entities: Entity[] }) {
  const game = useSessionSystem(world, session)
  const settings = useAiSettings()
  const [mode, setMode] = useState<'idle' | 'paste'>('idle')
  const [pasted, setPasted] = useState('')
  const [opened, setOpened] = useState<Opened>()
  const [error, setError] = useState('')
  const [cost, setCost] = useState('')
  // The recap keeps writing if the GM leaves the page, and saves its draft when it's done (see jobs.ts).
  const jobId = `recap:${session.id}`
  const job = useJob(jobId)
  const writing = job?.status === 'writing' ? job : undefined
  const { pathname, search } = useLocation()
  useEffect(() => {
    if (!job) return
    if (job.status === 'writing') return moveJob(job.id, pathname, pathname + search)
    takeFinished(job, undefined, setError, setCost)
  }, [job, pathname, search])

  const transcribed = session.recordings.filter((r) => r.transcript && !r.transcript.pending).length
  // Either notes box will do: what happened, or (for a session from before there were two) the one box.
  const hasMaterial = transcribed > 0 || session.notes.trim().length > 0 || !!session.happened?.trim()
  const recapPrompt = () => buildRecapPrompt(world, session, entities, game)
  const estimate = hasMaterial ? recapCost(estimateTokens(recapPrompt()), 6000) : undefined
  // Another tab or device writing this recap right now (it says so on the session while it writes).
  const elsewhere = session.recapWriting && session.recapWriting.tab !== THIS_TAB && Date.now() - session.recapWriting.since < STALE ? session.recapWriting : undefined

  const saveDraft = (text: string, source: 'claude-api' | 'pasted', extra?: Partial<RecapDraft>) =>
    db.sessions.update(session.id, { recapDraft: { ...parseRecap(text), source, createdAt: Date.now(), ...extra } })

  const onOpened = (o: Opened) => {
    setError('')
    setOpened(o)
    setMode('paste')
  }

  const write = () => {
    setError('')
    setCost('')
    const key = settings.anthropicKey.trim()
    const text = recapPrompt()
    const title = `The write-up of session ${session.number}`
    const sessionId = session.id
    startJob(
      { id: jobId, worldId: world.id, title, path: pathname, href: `${pathname}${search}`, model: RECAP_MODEL },
      async ({ signal, onText }) => {
        // Other tabs and devices see that this one is writing, so the same recap isn't paid for twice.
        const since = Date.now()
        await db.sessions.update(sessionId, { recapWriting: { since, tab: THIS_TAB } })
        try {
          const res = await recapWithClaude(text, key, onText, signal)
          const note = costNote(RECAP_MODEL, res.usage, 'That recap')
          // Saved as soon as it's done, wherever the GM is by then, unless the GM has started
          // editing a draft that arrived meanwhile (from another tab or device).
          const now = await db.sessions.get(sessionId)
          if (now?.recapDraft?.editedAt && now.recapDraft.createdAt > since)
            return { note: `${note} You were already editing a draft that arrived from another tab or device, so this one wasn’t put over it.` }
          await saveDraft(res.text, 'claude-api', res.cutOff ? { cutOff: true } : {})
          return { note, warning: res.warning }
        } finally {
          await db.sessions
            .where('id')
            .equals(sessionId)
            .modify((s) => {
              if (s.recapWriting?.tab === THIS_TAB) delete s.recapWriting
            })
        }
      },
    )
  }

  if (session.recapDraft) return <RecapDraftReview world={world} session={session} entities={entities} note={[error, cost].filter(Boolean).join(' ')} />

  return (
    <section className="recap-panel">
      <h2>
        <Ico as={Sparkle} /> Write up this session <Help topic="recap" />
      </h2>
      <p className="muted small">
        {transcribed
          ? `Claude reads the transcript${transcribed > 1 ? 's' : ''} and your notes (Plan and What happened), then drafts a GM summary, a player recap and updates for your pages, for you to check.`
          : session.recordings.length
            ? 'Transcribe a recording above first (or write down what happened), then Claude can draft a GM summary and a player recap.'
            : 'Record the session, or write down what happened, and Claude can draft a GM summary and a player recap from them.'}
      </p>

      {writing ? (
        <div className="recap-writing">
          <div className="row spread">
            <span className="small"><Ico as={PenNib} /> Claude is writing…</span>
            <button className="ghost small" onClick={() => stopJob(jobId)}>
              Stop
            </button>
          </div>
          {writing.text ? <pre className="recap-stream">{writing.text}</pre> : <progress />}
        </div>
      ) : (
        <div className="row wrap">
          <OpenInChat text={recapPrompt} onOpened={onOpened} disabled={!hasMaterial} />
          <button
            className="primary"
            onClick={write}
            disabled={!hasMaterial || !settings.anthropicKey.trim()}
            title={settings.anthropicKey.trim() ? 'Uses your Anthropic API key' : 'Add an Anthropic API key in World settings first'}
          >
            <Ico as={Sparkle} /> {elsewhere ? 'Write it anyway' : 'Write it now'}{estimate ? ` (about ${dollarRange(estimate)})` : ''}
          </button>
          {hasMaterial && settings.anthropicKey.trim() && <ModelTag model={RECAP_MODEL} />}
          {mode === 'idle' && (
            <button className="ghost small" onClick={() => setMode('paste')}>
              Paste a reply
            </button>
          )}
        </div>
      )}
      {elsewhere && !writing && (
        <p className="flavour-warn small" role="status">
          Claude is already writing this recap in another tab or on another device (started {Math.max(1, Math.round((Date.now() - elsewhere.since) / 60000))} min ago). Its draft will show here when it’s done; writing it here too would be paid for twice.
        </p>
      )}
      {!settings.anthropicKey.trim() && !writing && (
        <p className="muted small">
          “Open in Claude” and “Open in ChatGPT” are free with your own account there. To do it in one press, add an Anthropic API key in{' '}
          <Link to={`${worldPath(world.id)}/settings?tab=device`}>World settings › This device</Link>.
        </p>
      )}

      {mode === 'paste' && !writing && (
        <div className="recap-paste">
          {opened && <OpenedNote opened={opened} onCopyAgain={() => void copyNow(recapPrompt()).then((copied) => setOpened({ ...opened, copied }))} />}
          <TextArea rows={6} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste the reply here" />
          <div className="row">
            <button
              className="primary"
              disabled={!pasted.trim()}
              onClick={async () => {
                await saveDraft(pasted, 'pasted')
                setPasted('')
                setMode('idle')
                setOpened(undefined)
              }}
            >
              Check the draft
            </button>
            <button className="ghost" onClick={() => setMode('idle')}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </section>
  )
}

/** The GM checks and edits both drafts, then chooses where each one goes. Nothing reaches players until then. */
function RecapDraftReview({ world, session, entities, note }: { world: World; session: Session; entities: Entity[]; note: string }) {
  const worldId = world.id
  const draft = session.recapDraft!
  const [gm, setGm] = useState(draft.gm)
  const [players, setPlayers] = useState(draft.players)
  const [preview, setPreview] = useState(false)
  const [done, setDone] = useState<{ gm?: boolean; players?: boolean }>({})
  // Edits are kept with the draft (checked every second), so following a link and coming back doesn't lose them.
  const latest = useRef({ gm, players, changed: false })
  const sessionId = session.id
  useEffect(() => {
    const keep = () => {
      if (!latest.current.changed) return
      latest.current.changed = false
      const { gm, players } = latest.current
      void db.sessions
        .where('id')
        .equals(sessionId)
        .modify((s) => {
          if (s.recapDraft) Object.assign(s.recapDraft, { gm, players, editedAt: Date.now() })
        })
    }
    const timer = setInterval(keep, 1000)
    return () => {
      clearInterval(timer)
      keep()
    }
  }, [sessionId])
  const editGm = (v: string) => {
    latest.current = { gm: v, players, changed: true }
    setGm(v)
  }
  const editPlayers = (v: string) => {
    latest.current = { gm, players: v, changed: true }
    setPlayers(v)
  }

  const append = (existing: string, text: string) => (existing.trim() ? `${existing.trimEnd()}\n\n${text}` : text)
  const updatesLeft = !!draft.updates?.length && !draft.updatesDone
  const finish = async () => {
    if (
      (done.gm || done.players) &&
      updatesLeft &&
      (await ask({
        title: 'Close the draft?',
        note: 'You haven’t added the suggested world updates yet. Closed, the draft and its updates are gone.',
        confirm: 'Close the draft',
        cancel: 'Keep it open',
        danger: true,
      })) !== 'ok'
    )
      return
    // Nothing of it used yet: no question, the note's Undo puts the draft back with your edits.
    const unused = !done.gm && !done.players
    const was: RecapDraft = { ...draft, gm, players }
    await db.sessions.update(session.id, { recapDraft: undefined })
    if (unused) toast('Draft thrown away.', () => db.sessions.update(session.id, { recapDraft: was }))
  }

  const useGm = async () => {
    // A summary of the session belongs with what happened, not with the plan.
    await db.sessions.update(session.id, { happened: append(session.happened ?? '', `## Summary\n\n${gm.trim()}`) })
    setDone((d) => ({ ...d, gm: true }))
  }
  const { ask, dialog } = useReview()
  const usePlayers = async () => {
    // A recap already written: three honest answers, and Cancel changes nothing.
    const answer = session.recap.trim()
      ? await ask({
          title: 'This session already has a player recap',
          note: 'Replace it with Claude’s draft, or add the draft underneath what is there?',
          confirm: 'Replace it',
          others: [{ label: 'Add underneath', value: 'add' }],
        })
      : 'ok'
    if (!answer) return
    const was = session.recap
    await db.sessions.update(session.id, { recap: answer === 'add' ? append(session.recap, players.trim()) : players.trim() })
    setDone((d) => ({ ...d, players: true }))
    if (was.trim())
      toast(answer === 'add' ? 'Added underneath the player recap.' : 'The player recap is replaced.', async () => {
        await db.sessions.update(session.id, { recap: was })
        setDone((d) => ({ ...d, players: false }))
      })
  }

  return (
    <section className="recap-panel recap-review">
      {dialog}
      <div className="row spread">
        <h2><Ico as={Sparkle} /> Claude’s draft</h2>
        <label className="row small">
          <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} /> Preview
        </label>
      </div>
      {draft.cutOff && !draft.cutOffSeen && (
        <div className="flavour-warn recap-cut-off" role="alert">
          <p>
            <strong>This draft is unfinished.</strong> Claude ran out of room before the end, so the last part is missing (often the player recap or the world updates). Read it through before you use it, or write the missing part yourself.
          </p>
          <button className="small" onClick={() => db.sessions.where('id').equals(session.id).modify((s) => { if (s.recapDraft) s.recapDraft.cutOffSeen = true })}>
            Got it
          </button>
        </div>
      )}
      {note && <p className="muted small">{note}</p>}
      <p className="muted small">Check it over and fix anything Claude misheard. Nothing is saved to the session until you choose below.</p>

      <h3><Ico as={Lock} /> GM summary</h3>
      {preview ? (
        <Markdown text={gm} entities={entities} worldId={worldId} showSecrets />
      ) : (
        <TextArea rows={10} value={gm} onChange={(e) => editGm(e.target.value)} />
      )}
      <div className="row">
        <button onClick={useGm} disabled={!gm.trim() || done.gm}>
          {done.gm ? '✓ Added to What happened' : 'Add to What happened'}
        </button>
      </div>

      <h3><Ico as={Eye} /> Player recap</h3>
      {preview ? (
        <Markdown text={players} entities={entities} worldId={worldId} showSecrets={false} />
      ) : (
        <TextArea rows={8} value={players} onChange={(e) => editPlayers(e.target.value)} />
      )}
      <SecretNamesWarning worldId={worldId} texts={[players]} />
      <div className="row">
        <button onClick={usePlayers} disabled={!players.trim() || done.players}>
          {done.players ? '✓ Saved as the player recap' : 'Use as the player recap'}
        </button>
        {session.visibility === 'gm' && done.players && (
          <span className="muted small">Players will see it once you reveal this session.</span>
        )}
      </div>

      <HighlightsDraft session={session} entities={entities} worldId={worldId} />

      <WorldUpdatesReview world={world} session={session} entities={entities} />

      <div className="row end">
        <button className={done.gm || done.players ? 'primary' : 'ghost'} onClick={finish}>
          {done.gm || done.players ? 'Done' : 'Discard draft'}
        </button>
      </div>
    </section>
  )
}

/** This tab, for the "Claude is writing" mark on a session (see write). */
const THIS_TAB = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random())
/** A mark older than this is from a tab that closed mid-recap, so it no longer counts. */
const STALE = 20 * 60_000

/** Hidden while the world's AI tools are (World settings › Hide AI tools). */
export const RecapPanel = withoutAi(RecapPanelWithAi)
