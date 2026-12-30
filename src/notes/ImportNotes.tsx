import { useEffect, useMemo, useRef, useState } from 'react'
import { withoutAi } from '../ai/hidden'
import { useGameSystem } from '../gameSystem'
import { markImported } from '../importedMark'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { Camera, Eye, Lock, NotePencil, Question, X } from '@phosphor-icons/react'
import { ClaudeJob } from '../ai/ClaudeJob'
import { Modal } from '../components'
import { db, ENTITY_LABELS, kindLabel, newId, type Entity, type EntityType } from '../db'
import { Help } from '../help'
import { useWords } from '../building'
import { Ico } from '../icons'
import { nameIndex } from '../links'
import { pagePath } from '../paths'
import { toast } from '../undo'
import { applyNotes } from './apply'
import { notesFromReply, notesRequest, type NotePage, type NotesPlan } from './claude'
import { MAX_PHOTOS, readNotePhoto, type NotePhoto } from './photos'
import { TextArea } from '../stretch'

const TYPES = (Object.keys(ENTITY_LABELS) as EntityType[]).filter((t) => t !== 'table' && t !== 'custom')

/**
 * "Import hand-written notes": photos or scans of the GM's notebook (or typed notes) go to Claude,
 * which sorts them into pages. The GM looks over every page before anything is added.
 */
export function ImportNotes({ worldId, onClose }: { worldId: string; onClose: () => void }) {
  const words = useWords()
  const world = useLiveQuery(() => db.worlds.get(worldId), [worldId])
  const game = useGameSystem(world)
  const entities = useLiveQuery(() => db.entities.where({ worldId }).toArray(), [worldId])
  const [photos, setPhotos] = useState<NotePhoto[]>([])
  const [text, setText] = useState('')
  const [hints, setHints] = useState('')
  const [plan, setPlan] = useState<NotesPlan>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  // Let go of the little previews when the dialog closes.
  const shown = useRef<NotePhoto[]>([])
  useEffect(() => {
    shown.current = photos
  }, [photos])
  useEffect(() => () => shown.current.forEach((p) => p.preview && URL.revokeObjectURL(p.preview)), [])
  const remove = (i: number) => {
    const p = photos[i]
    if (p.preview) URL.revokeObjectURL(p.preview)
    setPhotos((all) => all.filter((_, j) => j !== i))
  }

  const add = async (list: FileList | null) => {
    if (!list?.length) return
    setError('')
    const room = MAX_PHOTOS - photos.length
    const files = [...list].slice(0, Math.max(0, room))
    if (list.length > room) setError(`Up to ${MAX_PHOTOS} photos at a time. Import these, then do the rest.`)
    setBusy(`Getting ${files.length === 1 ? 'the photo' : `${files.length} photos`} ready…`)
    const read: NotePhoto[] = []
    for (const f of files) {
      try {
        read.push(await readNotePhoto(f))
      } catch (e) {
        setError((e as Error).message)
      }
    }
    setPhotos((p) => [...p, ...read])
    setBusy('')
  }

  const ready = photos.length > 0 || text.trim().length > 0

  return (
    <Modal title="Import hand-written notes" onClose={onClose}>
      {!plan ? (
        <div className="form sheet-import notes-import">
          <p className="muted small">
            <Help topic="importNotes" /> Claude reads your notes and sorts them into pages: people, places, factions, items, quests and what happened at the table.
            Nothing is added until you’ve looked it over, and it all arrives <Ico as={Lock} /> {words.hidden}.
          </p>

          <div className="sheet-way">
            <h3>
              <Ico as={Camera} /> Photos or scans
            </h3>
            <label className="button">
              {photos.length ? 'Add more photos' : 'Add photos or scans'}
              <input type="file" className="sr-only" multiple accept="image/*,application/pdf,.pdf" onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
            </label>
            <p className="muted small">
              One page per photo works best: flat, in good light, the right way up. A PDF from a scanner app is fine too. Up to {MAX_PHOTOS} at a time.
            </p>
            {photos.length > 0 && (
              <ol className="note-photos">
                {photos.map((p, i) => (
                  <li key={`${p.name}-${i}`}>
                    {p.preview ? <img src={p.preview} alt={`Photo ${i + 1}`} /> : <span className="note-pdf">PDF</span>}
                    <span className="small">
                      {i + 1}. {p.name}
                    </span>
                    <button className="ghost small" aria-label={`Remove ${p.name}`} onClick={() => remove(i)}>
                      <Ico as={X} />
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="sheet-way">
            <h3>
              <Ico as={NotePencil} /> Typed notes <span className="muted small">(if you have any)</span>
            </h3>
            <TextArea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste notes from your phone, a document or an email." />
          </div>

          <div className="sheet-way">
            <h3>
              <Ico as={Question} /> Anything Claude should know? <span className="muted small">(optional)</span>
            </h3>
            <TextArea
              rows={3}
              value={hints}
              onChange={(e) => setHints(e.target.value)}
              placeholder="e.g. Bram, Ysolde and Kit are the players’ characters. “The Crow” is Lady Vess. Red ink means secret."
            />
          </div>

          {ready && world && entities && (
            <ClaudeJob
              worldId={worldId}
              jobId={`notes:${worldId}`}
              jobTitle="Reading your notes"
              label="Read my notes"
              build={() => notesRequest({ worldName: world.name, system: game, entities, photos, text, hints })}
              priceKey={`${photos.map((p) => p.name).join('|')}:${text.length}:${hints.length}`}
              onResult={(reply) => {
                setError('')
                try {
                  setPlan(notesFromReply(reply))
                } catch (e) {
                  setError((e as Error).message)
                }
              }}
            />
          )}
        </div>
      ) : (
        entities && (
          <NotesReview
            worldId={worldId}
            plan={plan}
            entities={entities}
            onBack={() => setPlan(undefined)}
            onAnswers={(answers) => {
              // Back to the first step with the answers added, so the next read uses them.
              setHints((h) => [h.trim(), answers].filter(Boolean).join('\n\n'))
              setPlan(undefined)
            }}
            onClose={onClose}
          />
        )
      )}
      {busy && <p className="muted small">{busy}</p>}
      {error && <p className="error small" role="alert">{error}</p>}
    </Modal>
  )
}

interface Row {
  page: NotePage
  pick: boolean
  /** The world's page to add to, or '' for a new one. */
  into: string
  /** Players may see it (Claude's guess to start with). */
  show: boolean
}

/** Whether players (all, or some by name) can see a page. */
const seen = (e?: Entity) => !!e && (e.visibility !== 'gm' || !!e.revealedTo?.length)

/** Every page Claude found, to tick, rename, retype or point at a page the world already has. */
function NotesReview({
  worldId,
  plan,
  entities,
  onBack,
  onAnswers,
  onClose,
}: {
  worldId: string
  plan: NotesPlan
  entities: Entity[]
  onBack: () => void
  /** The GM's answers to Claude's questions, as text for another read. */
  onAnswers: (text: string) => void
  onClose: () => void
}) {
  const navigate = useNavigate()
  const words = useWords()
  const world = useLiveQuery(() => db.worlds.get(worldId), [worldId])
  const campaigns = useLiveQuery(() => db.campaigns.where({ worldId }).sortBy('createdAt'), [worldId]) ?? []
  const pages = useMemo(() => entities.filter((e) => !e.template), [entities])
  const names = useMemo(() => nameIndex(pages), [pages])
  const byId = useMemo(() => new Map(pages.map((e) => [e.id, e])), [pages])
  const [rows, setRows] = useState<Row[]>(() =>
    plan.pages.map((page) => {
      const into = (page.existing && names.get(page.existing.toLowerCase())?.id) || names.get(page.name.toLowerCase())?.id || ''
      // A page already in the world keeps its own visibility: only notes for one players can see may be shown.
      return { page, pick: true, into, show: page.known && (!into || seen(byId.get(into))) }
    }),
  )
  const [answers, setAnswers] = useState(() => plan.unsure.map(() => ''))
  const answered = plan.unsure.flatMap((q, i) => (answers[i].trim() ? [`About “${q}”: ${answers[i].trim()}`] : []))
  const [sessions, setSessions] = useState(() => plan.sessions.map(() => true))
  const [campaign, setCampaign] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const chosenCampaign = campaign || campaigns.at(-1)?.id || ''

  const set = (i: number, r: Partial<Row>) => setRows((all) => all.map((x, j) => (j === i ? { ...x, ...r } : x)))
  const setPage = (i: number, p: Partial<NotePage>) => setRows((all) => all.map((x, j) => (j === i ? { ...x, page: { ...x.page, ...p } } : x)))

  const picked = rows.filter((r) => r.pick && r.page.name.trim())
  const pickedSessions = plan.sessions.filter((_, i) => sessions[i])
  const newCount = picked.filter((r) => !r.into).length
  const addCount = picked.length - newCount

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      let campaignId = chosenCampaign
      if (pickedSessions.length && !campaignId && world) {
        // Sessions belong to a campaign; a world without one gets one, named after it.
        campaignId = newId()
        await db.campaigns.add({ id: campaignId, worldId, name: world.name, description: '', system: world.system, status: 'active', createdAt: Date.now() })
      }
      const res = await applyNotes(
        worldId,
        picked.map((r) => ({ page: { ...r.page, name: r.page.name.trim() }, into: r.into, show: r.show && (!r.into || seen(byId.get(r.into))) })),
        pickedSessions,
        campaignId || undefined,
      )
      // Getting started's first step ticks on a real import.
      if (res.made || res.updated || res.sessions) markImported(worldId)
      const said = [
        res.made && `${res.made} new page${res.made === 1 ? '' : 's'}${res.shown ? ` (${res.shown} ${words.building ? 'of them Public' : 'that players can see'})` : ''}`,
        res.updated && `${res.updated} page${res.updated === 1 ? '' : 's'} updated`,
        res.sessions && `${res.sessions} session${res.sessions === 1 ? '' : 's'}`,
      ].filter(Boolean)
      toast(`From your notes: ${said.join(', ')}.${res.shown ? '' : ` All ${words.hidden} until you ${words.building ? 'make them Public' : 'reveal them'}.`}`)
      onClose()
      if (res.first) navigate(pagePath(worldId, res.first))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="form notes-review">
      {plan.unsure.length > 0 && (
        <div className="notice small notes-check">
          <strong>Check these: words Claude wasn’t sure it read right, and questions about what your notes mean.</strong>
          <ol>
            {plan.unsure.map((u, i) => (
              <li key={i}>
                <span>{u}</span>
                <input
                  value={answers[i]}
                  onChange={(e) => setAnswers((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder="Your answer (optional)"
                  aria-label={`Answer ${i + 1}`}
                />
              </li>
            ))}
          </ol>
          {answered.length > 0 ? (
            <button onClick={() => onAnswers(answered.join('\n'))}>Read again with my answers</button>
          ) : (
            <span className="muted">Fix a name below, answer and read again, or fix things on the pages afterwards.</span>
          )}
        </div>
      )}

      <p className="small">
        Claude found <strong>{plan.pages.length}</strong> page{plan.pages.length === 1 ? '' : 's'}
        {plan.sessions.length > 0 && (
          <>
            {' '}
            and <strong>{plan.sessions.length}</strong> session{plan.sessions.length === 1 ? '' : 's'}
          </>
        )}
        . Untick any you don’t want.
      </p>

      <ul className="notes-pages">
        {rows.map((r, i) => {
          const same = pages.filter((e) => e.type === r.page.type || e.id === r.into).sort((a, b) => a.name.localeCompare(b.name))
          return (
            <li key={i} className={r.pick ? undefined : 'notes-off'}>
              <div className="row">
                <input type="checkbox" checked={r.pick} onChange={(e) => set(i, { pick: e.target.checked })} aria-label={`Import ${r.page.name}`} />
                <input className="notes-name" value={r.page.name} onChange={(e) => setPage(i, { name: e.target.value })} aria-label="Name" />
              </div>
              <div className="notes-where">
                <select value={r.page.type} onChange={(e) => setPage(i, { type: e.target.value as EntityType })} aria-label="Kind" disabled={!!r.into}>
                  {TYPES.map((t) => (
                    <option key={t} value={t}>
                      {kindLabel(t, worldId).one}
                    </option>
                  ))}
                </select>
                <select value={r.into} onChange={(e) => set(i, { into: e.target.value })} aria-label="Where it goes">
                  <option value="">A new page</option>
                  {same.map((e) => (
                    <option key={e.id} value={e.id}>
                      Add to {e.name}
                    </option>
                  ))}
                </select>
              </div>
              {r.into && !seen(byId.get(r.into)) ? (
                <p className="muted small"><Ico as={Lock} /> That page is {words.hidden}, so the notes added to it are too.</p>
              ) : (
                <label className="inline-check small">
                  <input type="checkbox" checked={r.show} onChange={(e) => set(i, { show: e.target.checked })} />
                  <Ico as={Eye} /> {words.building ? (r.into ? 'Readers can see the added notes' : 'Readers can see this page') : r.into ? 'Players can see the added notes' : 'Players can see this page'}
                  {r.page.known && <span className="muted"> (Claude thinks they know it)</span>}
                </label>
              )}
              {r.page.summary && <p className="muted small">{r.page.summary}</p>}
              <details>
                <summary className="small">What it says</summary>
                {r.page.fields.length > 0 && (
                  <dl className="sheet-fields">
                    {r.page.fields.map((f) => (
                      <div key={f.key}>
                        <dt>{f.key}</dt>
                        <dd>{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {r.page.body && (
                  <>
                    {r.show && <p className="small"><Ico as={Eye} /> {words.building ? 'Readers' : 'Players'} see:</p>}
                    <pre className="sheet-body">{r.page.body}</pre>
                  </>
                )}
                {r.page.secrets && (
                  <>
                    <p className="small"><Ico as={Lock} /> Into {words.notes}:</p>
                    <pre className="sheet-body">{r.page.secrets}</pre>
                  </>
                )}
                {r.page.in && <p className="muted small">In: {r.page.in}</p>}
              </details>
            </li>
          )
        })}
      </ul>

      {plan.sessions.length > 0 && (
        <>
          <h3 className="small">Sessions</h3>
          <ul className="notes-pages">
            {plan.sessions.map((s, i) => (
              <li key={i} className={sessions[i] ? undefined : 'notes-off'}>
                <label className="inline-check small">
                  <input type="checkbox" checked={sessions[i]} onChange={(e) => setSessions((all) => all.map((x, j) => (j === i ? e.target.checked : x)))} />
                  <strong>{s.title || 'A session'}</strong>
                  {s.date && <span className="muted"> · {s.date}</span>}
                </label>
                <details>
                  <summary className="small">What happened</summary>
                  <pre className="sheet-body">{s.notes}</pre>
                </details>
              </li>
            ))}
          </ul>
          {pickedSessions.length > 0 &&
            (campaigns.length > 1 ? (
              <label className="small">
                Add them to
                <select value={chosenCampaign} onChange={(e) => setCampaign(e.target.value)}>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="muted small">
                {campaigns.length
                  ? `They go at the end of ${campaigns[0].name}, as played, with your notes under “What happened”.`
                  : 'This world has no campaign yet, so one is made for them, named after the world.'}
              </p>
            ))}
        </>
      )}

      <p className="muted small">
        Pages ticked “{words.building ? 'Readers' : 'Players'} can see this page” are {words.building ? 'made Public' : 'revealed to your players'}; the rest are {words.hidden}. Secrets always go into {words.notes}, which {words.building ? 'readers' : 'players'} never see. Notes for a page you
        already have are added under “From my notes” ({words.hidden} unless ticked), and its old version stays in its history. Sessions keep your notes under “What happened” ({words.hidden}).
      </p>
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="row end">
        <button type="button" onClick={onBack}>
          Back
        </button>
        <button className="primary" disabled={busy || (!picked.length && !pickedSessions.length)} onClick={save}>
          {[newCount && `Add ${newCount} page${newCount === 1 ? '' : 's'}`, addCount && `update ${addCount}`, pickedSessions.length && `add ${pickedSessions.length} session${pickedSessions.length === 1 ? '' : 's'}`]
            .filter(Boolean)
            .join(', ')
            .replace(/^./, (c) => c.toUpperCase()) || 'Import'}
        </button>
      </div>
    </div>
  )
}

/** The button that opens it. */
function ImportNotesButtonWithAi({ worldId, className, label = 'Import hand-written notes' }: { worldId: string; className?: string; label?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={className} onClick={() => setOpen(true)} title="Turn photos of your notebook, or typed notes, into pages">
        <Ico as={NotePencil} /> {label}
      </button>
      {open && <ImportNotes worldId={worldId} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Hidden while the world's AI tools are (World settings › Hide AI tools): reading hand-writing is Claude's job. */
export const ImportNotesButton = withoutAi(ImportNotesButtonWithAi)
