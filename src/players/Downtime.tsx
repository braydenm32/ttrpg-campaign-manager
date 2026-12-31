import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { showDayOf } from '../text'
import { Link } from 'react-router-dom'
import { Hourglass } from '@phosphor-icons/react'
import { useAuthSession } from '../cloud/auth'
import { cloudErrorMessage, supabase } from '../cloud/client'
import { askAfresh, oneAnswer } from '../cloud/oneAnswer'
import { tellPlayers } from '../cloud/sync'
import { tellDowntime, useTable } from '../cloud/table'
import { db, type Entity, type World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { worldPath } from '../paths'
import { needsAnswer } from '../counts'
import { removeWithUndo, toast } from '../undo'
import { linkInNote } from '../groupPost'
import { TextArea } from '../stretch'
import { useSoftWords } from '../softWords'

/**
 * Downtime: between sessions, a player says what their character spends the time doing (research
 * the ritual, work the forge, look up an old friend). Only the GM sees it, and only that player
 * sees the GM's answer. Kept on the server like questions, never in the world itself.
 */

export interface DowntimeAction {
  id: string
  userId: string
  /** The character it's for, by name, as the player chose. */
  character: string
  body: string
  answer: string | null
  answeredAt: string | null
  createdAt: string
}

type Row = { id: string; user_id: string; character: string; body: string; answer: string | null; answered_at: string | null; created_at: string }
const fromRow = (r: Row): DowntimeAction => ({ id: r.id, userId: r.user_id, character: r.character, body: r.body, answer: r.answer, answeredAt: r.answered_at, createdAt: r.created_at })

/** The GM gets every player's; a player gets only their own (the server sees to that). */
const listDowntime = (cloudId: string) => oneAnswer('downtime', cloudId, () => fetchDowntime(cloudId))

async function fetchDowntime(cloudId: string) {
  const { data, error } = await supabase
    .from('downtime_actions')
    .select('id, user_id, character, body, answer, answered_at, created_at')
    .eq('world_id', cloudId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data as Row[]).map(fromRow)
}

async function sendDowntime(cloudId: string, character: string, body: string) {
  const { error } = await supabase.rpc('send_downtime', { wid: cloudId, who: character, body })
  if (error) throw error
  askAfresh(cloudId)
  void tellDowntime(cloudId)
}

export async function answerDowntime(cloudId: string, id: string, answer: string) {
  const a = answer.trim()
  const { error } = await supabase
    .from('downtime_actions')
    .update({ answer: a || null, answered_at: a ? new Date().toISOString() : null })
    .eq('world_id', cloudId)
    .eq('id', id)
  if (error) throw error
  askAfresh(cloudId)
  void tellDowntime(cloudId)
  await tellPlayers(cloudId)
}

export async function deleteDowntime(cloudId: string, id: string) {
  const { error } = await supabase.from('downtime_actions').delete().eq('world_id', cloudId).eq('id', id)
  if (error) throw error
  askAfresh(cloudId)
}

/** Downtime in a synced or joined world, refreshed every couple of minutes while open. */
export function useDowntime(world: World | null | undefined) {
  const { user } = useAuthSession()
  const cloudId = !world || !user ? undefined : world.shared?.memberOf ?? (!world.shared && world.cloud?.enabled ? world.id : undefined)
  const [list, setList] = useState<DowntimeAction[]>()
  const [error, setError] = useState('')
  // A player sending one (or the GM answering) says so on the live link: reload straight away.
  const { downtime: changed } = useTable(cloudId)
  const reader = world?.shared ? 'player' : 'gm'
  const reload = useCallback(async () => {
    if (!cloudId) return
    try {
      setList(await listDowntime(cloudId))
      setError('')
    } catch (e) {
      // Before the server knows about downtime there's nothing to show; say nothing.
      const msg = cloudErrorMessage(e, { reader, doing: 'refreshing' })
      setError(/downtime_actions/.test(msg) ? '' : msg)
      setList([])
    }
  }, [cloudId, reader])
  useEffect(() => {
    if (!cloudId) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    reload()
    const t = setInterval(() => !document.hidden && reload(), 2 * 60_000)
    const onVisible = () => !document.hidden && reload()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [cloudId, reload])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (changed) reload()
  }, [changed, reload])
  return { list: cloudId ? (list ?? []) : [], loaded: !!cloudId && list !== undefined, reload, error, cloudId }
}

/** For a player, on their character tab: what you're doing until next time, and the GM's answers. */
export function PlayerDowntime({ world, mine }: { world: World; mine: Entity[] }) {
  const { list, reload, error, cloudId } = useDowntime(world)
  const [text, setText] = useState('')
  const [who, setWho] = useState(mine[0]?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  if (!world.shared?.memberOf || !cloudId) return null
  const character = mine.some((c) => c.name === who) ? who : (mine[0]?.name ?? '')
  return (
    <section className="card room-card downtime">
      <h3>
        <Ico as={Hourglass} /> Downtime <Help topic="downtime" />
      </h3>
      <p className="muted small">What your character does between sessions</p>
      <p className="muted small">Train, research, craft, look someone up… Only your GM sees this.</p>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!text.trim()) return
          setBusy(true)
          setProblem('')
          try {
            await sendDowntime(cloudId, character, text.trim())
            setText('')
            await reload()
          } catch (err) {
            setProblem(cloudErrorMessage(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        {mine.length > 1 && (
          <select value={character} onChange={(e) => setWho(e.target.value)} aria-label="Which character">
            {mine.map((c) => (
              <option key={c.id}>{c.name}</option>
            ))}
          </select>
        )}
        <TextArea rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. I spend the week in the temple library looking for anything on the Ninth Ward." />
        <div className="row end">
          <button className="primary" disabled={busy || !text.trim()}>
            {busy ? 'Sending…' : 'Send to my GM'}
          </button>
        </div>
        {(problem || error) && <p className="error small" role="alert">{problem || error}</p>}
      </form>
      {list.length > 0 && (
        <ul className="questions">
          {list.map((d) => (
            <li key={d.id} className="question card">
              <div className="muted small">
                {d.character && `${d.character} · `}
                {showDayOf(d.createdAt)}
              </div>
              <div>{d.body}</div>
              {d.answer ? (
                <div className="answer">
                  <b>Your GM:</b> {d.answer}
                </div>
              ) : (
                <div className="muted small row spread">
                  Waiting for your GM.
                  <button
                    className="link small"
                    onClick={() =>
                      removeWithUndo(
                        'Downtime taken back.',
                        () => deleteDowntime(cloudId, d.id).then(reload),
                        () => sendDowntime(cloudId, d.character, d.body).then(reload, () => toast('Couldn’t send it again. Check your connection.')),
                      ).catch((err) => setProblem(cloudErrorMessage(err)))
                    }
                  >
                    Take it back
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** For the GM, in the Inbox: one player's downtime, with a box to answer it. Delete waits out its Undo (onDelete). */
export function DowntimeItem({ cloudId, d, who, onChange, onDelete, head }: { cloudId: string; d: DowntimeAction; who: string; onChange: () => void; onDelete: () => void; head?: ReactNode }) {
  const [answer, setAnswer] = useState(d.answer ?? '')
  const soft = useSoftWords()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      onChange()
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: 'gm' }))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card question inbox-item" data-kind="downtime" id={`item-${d.id}`}>
      {head ?? (
        <div className="row spread">
          <strong>
            {who}
            {d.character && <span className="muted"> as {soft(d.character)}</span>}
          </strong>
          <span className="muted small">{new Date(d.createdAt).toLocaleString()}</span>
        </div>
      )}
      <p>{soft(d.body)}</p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          act(async () => {
            await answerDowntime(cloudId, d.id, answer)
            if (!d.answer && answer.trim()) linkInNote(await db.worlds.get(cloudId), `Your GM answered ${who}’s downtime. It’s waiting in the Common Room.`, true)
          })
        }}
      >
        <TextArea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={`What happens? Seen only by ${who}`} />
        <div className="row wrap">
          <button className="primary" disabled={busy || answer.trim() === (d.answer ?? '')}>
            {d.answer ? 'Update answer' : 'Send answer'}
          </button>
          <button type="button" className="ghost danger" disabled={busy} onClick={onDelete}>
            Delete
          </button>
        </div>
        {error && <p className="error small" role="alert">{error}</p>}
      </form>
    </div>
  )
}

/**
 * For the GM, on every screen: a note when a player sends downtime, with a link to answer it. What
 * was already waiting when the world opened is in the Inbox and the Desk's "Needs you" instead.
 */
export function DowntimeToast({ world }: { world: World }) {
  const { list, loaded } = useDowntime(world)
  const seen = useRef<Set<string> | null>(null)
  const soft = useSoftWords()
  const [fresh, setFresh] = useState<DowntimeAction[]>([])
  const key = list.map((d) => d.id).join(',')
  useEffect(() => {
    if (!loaded) return
    if (!seen.current) {
      seen.current = new Set(list.map((d) => d.id))
      return
    }
    const added = list.filter((d) => needsAnswer(d) && !seen.current!.has(d.id))
    for (const d of added) seen.current.add(d.id)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (added.length) setFresh((f) => [...f, ...added].slice(-4))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, key])
  if (!fresh.length) return null
  const close = (id: string) => setFresh((f) => f.filter((d) => d.id !== id))
  return (
    <div className="table-signals downtime-toasts" role="status">
      {fresh.map((d) => (
        <div key={d.id} className="table-signal">
          <span>
            <Ico as={Hourglass} /> <b>{soft(d.character) || 'A player'}</b> sent downtime: <span className="muted">{soft(d.body.length > 90 ? `${d.body.slice(0, 90)}…` : d.body)}</span>
          </span>
          <Link className="button primary small" to={`${worldPath(world.id)}/questions?item=${d.id}`} onClick={() => close(d.id)}>
            Answer
          </Link>
          <button className="small" onClick={() => close(d.id)}>
            Later
          </button>
        </div>
      ))}
    </div>
  )
}
