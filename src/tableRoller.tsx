import { useState } from 'react'
import { Link } from 'react-router-dom'
import { blankEntity, db, type Entity } from './db'
import { Markdown, stripSecrets } from './Markdown'
import { Ico } from './icons'
import { Copy, DiceFive, FloppyDisk, NotePencil, Television } from '@phosphor-icons/react'
import { pagePath } from './paths'
import { addHappened, sessionStage } from './sessions'
import { secretNamesInPlain } from './links'
import { useReview } from './reveal'
import { toast } from './undo'
import { hideHiddenTables, rollOnTable } from './tables'
import { showWithUndo } from './showing'

/*
 * The table roller and the result card, apart from tables.tsx: that file is read by Markdown's inline
 * rolls on every screen, and these reach the session, reveal and Show players screens.
 */

/**
 * Pick a table (or use the one given) and roll on it. Used on table pages, the Generators page, the
 * Lectern and Bookmarks. Every roll is kept while you're here (the newest first, the rest folded), and
 * each one has the same buttons (ResultCard): Copy, Add to What happened, Show players, Save as page.
 */
export function TableRoller({ tables, worldId, entities, fixed, showSecrets, sessionId }: { tables: Entity[]; worldId: string; entities: Entity[]; fixed?: Entity; showSecrets: boolean; sessionId?: string }) {
  const [chosen, setChosen] = useState('')
  const [results, setResults] = useState<{ id: string; table: string; tableId: string; text: string }[]>([])
  const table = fixed ?? tables.find((t) => t.id === chosen) ?? tables[0]
  if (!table) return null
  const go = () => {
    const text = rollOnTable(table, tables)
    setResults((r) => [{ id: crypto.randomUUID(), table: table.name, tableId: table.id, text: showSecrets ? text : hideHiddenTables(text, tables) }, ...r].slice(0, 30))
  }
  const [first, ...older] = results
  const result = (r: (typeof results)[number], old = false) => (
    <div key={r.id} className={`table-result ${old ? 'old' : ''}`}>
      {!fixed && <span className="muted small">{r.table}: </span>}
      <Markdown text={r.text} entities={entities} worldId={worldId} showSecrets={showSecrets} />
      <ResultCard worldId={worldId} title={r.table} text={r.text} from={r.tableId} gm={showSecrets} sessionId={sessionId} entities={entities} quiet={old} />
    </div>
  )
  return (
    <div className="table-roller">
      <div className="row wrap">
        {!fixed && (
          <select value={table.id} onChange={(e) => setChosen(e.target.value)} aria-label="Which table">
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        <button className="primary" onClick={go}>
          <Ico as={DiceFive} /> Roll{fixed ? ` on ${table.name}` : ''}
        </button>
        {!fixed && (
          <Link className="small" to={`${pagePath(worldId, table.id)}`}>
            Open table
          </Link>
        )}
      </div>
      {first && result(first)}
      {older.length > 0 && (
        <details className="table-older">
          <summary className="small">Earlier rolls ({older.length})</summary>
          {older.map((r) => result(r, true))}
        </details>
      )}
    </div>
  )
}

/** The session being played in a world right now, if any (for "Add to What happened"). */
export async function playingSession(worldId: string) {
  const sessions = await db.sessions.where({ worldId }).toArray()
  return sessions.find((s) => !s.playedAt && sessionStage(s) === 'playing')
}

/** Adds a line, with the time, to a session's "What happened". */
export function addToHappened(sessionId: string, line: string) {
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => addHappened(s, `- ${time} ${line}`))
}

/** Text as plain words (links as their names), for copying and for notes. */
const plain = (text: string) => text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, n: string, l?: string) => l ?? n).replace(/\*\*?([^*]+)\*\*?/g, '$1')

/**
 * The one result card: the same buttons after any roll on a table or a generator. Copy (anyone); for
 * the GM, Add to What happened (while a session is being played), Show players (as text, with
 * secret passages taken out and a question first if a GM-only name is in it), and Save as page (a new
 * page, GM only until you reveal it). `quiet`: the smaller version, for older rolls.
 */
export function ResultCard({
  worldId,
  title,
  text,
  from,
  gm,
  sessionId,
  entities,
  quiet,
  noShow,
  onSave,
}: {
  worldId: string
  /** What it was rolled on ("Tavern rumours"), for the shown title and the note. */
  title: string
  text: string
  /** The table's page id, linked from a saved page. */
  from?: string
  gm: boolean
  /** The session to add it to; else the one being played now, if any. */
  sessionId?: string
  entities: Entity[]
  quiet?: boolean
  /** No Show players (a generated person: their secret is in the text). */
  noShow?: boolean
  /** Saving does something of its own (a generated NPC becomes a person in the scene). */
  onSave?: () => Promise<unknown>
}) {
  const [done, setDone] = useState<Record<string, boolean>>({})
  const { ask, dialog } = useReview()
  const mark = (k: string) => setDone((d) => ({ ...d, [k]: true }))
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plain(stripSecrets(text)).trim())
      mark('copy')
    } catch {
      toast('Couldn’t copy here. Select the text and copy it yourself.')
    }
  }
  const note = async () => {
    const id = sessionId ?? (await playingSession(worldId))?.id
    if (!id) return toast('No session is being played right now, so there’s no What happened to add it to.')
    await addToHappened(id, `${title}: ${plain(text).trim()}`)
    mark('note')
  }
  const show = async () => {
    const safe = stripSecrets(text).trim()
    if (!safe) return toast('Everything in that result is secret, so there’s nothing to show.')
    const pages = await db.entities.where({ worldId }).toArray()
    const named = secretNamesInPlain(safe, pages)
    if (named.length) {
      const answer = await ask({
        title: 'Show this to players?',
        note: 'It goes on every player’s screen and the TV, and into their Handouts.',
        see: [plain(safe).slice(0, 200)],
        warn: `It has ${named.length === 1 ? 'a GM-only name' : 'GM-only names'} in it: ${named.join(', ')}.`,
        confirm: 'Show it anyway',
      })
      if (answer !== 'ok') return
    }
    await showWithUndo(worldId, { kind: 'text', title, text: safe })
    mark('show')
  }
  const save = async () => {
    if (onSave) {
      await onSave()
      return mark('save')
    }
    const firstLine = plain(stripSecrets(text)).split('\n').find((l) => l.trim())?.trim() ?? title
    const page: Entity = {
      ...blankEntity(worldId, 'lore', firstLine.length > 60 ? `${firstLine.slice(0, 57).trimEnd()}…` : firstLine),
      body: `${text.trim()}\n\n*Rolled on ${from ? `[[${entities.find((e) => e.id === from)?.name ?? title}]]` : title}.*`,
      visibility: 'gm',
    }
    await db.entities.add(page)
    mark('save')
    toast(`Saved as “${page.name}”, GM only.`, () => db.entities.delete(page.id))
  }
  return (
    <div className={`row wrap result-card ${quiet ? 'quiet' : ''}`} role="group" aria-label="What to do with this result">
      <button className="ghost small" onClick={copy}>
        <Ico as={Copy} /> {done.copy ? 'Copied' : 'Copy'}
      </button>
      {gm && (
        <>
          <button className="ghost small" onClick={note} disabled={done.note} title="Adds it to What happened of the session being played, with the time">
            <Ico as={NotePencil} /> {done.note ? 'In What happened' : 'Add to What happened'}
          </button>
          {!noShow && (
            <button className="ghost small" onClick={show} disabled={done.show} title="Puts it on every player’s screen as text">
              <Ico as={Television} /> {done.show ? 'Shown' : 'Show players'}
            </button>
          )}
          <button className="ghost small" onClick={save} disabled={done.save} title="Keeps it as a new page, GM only until you reveal it">
            <Ico as={FloppyDisk} /> {done.save ? 'Saved' : 'Save as page'}
          </button>
        </>
      )}
      {dialog}
    </div>
  )
}
