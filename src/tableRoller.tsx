import { latestUnderWay } from './threads'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { blankEntity, db, type Entity } from './db'
import { Markdown, stripSecrets } from './Markdown'
import { Ico } from './icons'
import { ArrowsClockwise, Copy, DiceFive, FloppyDisk, NotePencil, Television } from '@phosphor-icons/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { pagePath } from './paths'
import { addHappened, sessionStage } from './sessions'
import { secretNamesInPlain } from './links'
import { useReview } from './reveal'
import { useWords } from './building'
import { toast } from './undo'
import { hideHiddenTables, rerollable, rerollPart, rolledText, rollTable, type Rolled, type UsedLines } from './tables'
import { showWithUndo } from './showing'
import { stillReading } from './hooks'
import './tables.css'

/*
 * The table roller and the result card, apart from tables.tsx: that file is read by Markdown's inline
 * rolls on every screen, and these reach the session, reveal and Show players screens.
 */

/** Saves which lines a GM's roll used up on tables that use each line once. */
function saveUsed(worldId: string, used: UsedLines) {
  return db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      w.gmScreen = { pages: [], rolls: [], ...w.gmScreen, usedLines: used }
      w.updatedAt = Date.now()
    })
}

/** "Start over": every line of a table that uses each line once can come up again (with Undo). */
export async function startTableOver(worldId: string, tableId: string, name: string) {
  const w = await db.worlds.get(worldId)
  const before = w?.gmScreen?.usedLines?.[tableId]
  if (!before?.length) return
  const set = (lines: string[] | undefined) =>
    db.worlds
      .where('id')
      .equals(worldId)
      .modify((x) => {
        const used = { ...(x.gmScreen?.usedLines ?? {}) }
        if (lines) used[tableId] = lines
        else delete used[tableId]
        x.gmScreen = { pages: [], rolls: [], ...x.gmScreen, usedLines: used }
        x.updatedAt = Date.now()
      })
  await set(undefined)
  toast(`${name} starts over: every line can come up again.`, () => set(before))
}

/** What a player's roll on a table sends to the whole table (see SharedTableRoller in src/atTheTable.tsx). */
export type OnRolled = (r: { table: string; n: number; text: string }) => Promise<string | undefined>

/**
 * Pick a table (or use the one given) and roll on it. Used on table pages, the Generators page, the
 * Lectern and Bookmarks. Every roll is kept while you're here (the newest first, the rest folded), and
 * each one has the same buttons (ResultCard): Copy, Add to What happened, Show this result, Save as page.
 * Each roll says the number it came to, and a part of it (dice, another table) can be rolled again on
 * its own. The GM's rolls skip lines already used on a table that uses each line once.
 */
export function TableRoller({
  tables,
  worldId,
  entities,
  fixed,
  showSecrets,
  sessionId,
  onRolled,
  choices,
}: {
  tables: Entity[]
  /** The tables to pick from, when not all of `tables` (which other tables' "{Name}" can still roll on). */
  choices?: Entity[]
  worldId: string
  entities: Entity[]
  fixed?: Entity
  showSecrets: boolean
  sessionId?: string
  /** A player's roll on a table their GM lets them roll: it goes to the whole table too. */
  onRolled?: OnRolled
}) {
  const [chosen, setChosen] = useState('')
  const [results, setResults] = useState<{ id: string; rolled: Rolled }[]>([])
  const [note, setNote] = useState('')
  const world = useLiveQuery(() => (showSecrets ? db.worlds.get(worldId) : undefined), [worldId, showSecrets])
  const pickable = choices ?? tables
  const table = fixed ?? pickable.find((t) => t.id === chosen) ?? pickable[0]
  if (!table) return null
  const usedNow = world?.gmScreen?.usedLines ?? {}
  // Not before the world's pages (another table's "{Name}" would stay unrolled) and, for the GM, the lines already used are read.
  const reading = stillReading(entities) || (showSecrets && world === undefined)
  // The GM's rolls use lines up; a player's never do (they can't see which are used).
  const once = (t: Entity) => showSecrets && !!t.tableOnce
  const go = async () => {
    const used = structuredClone(usedNow)
    const rolled = rollTable(table, tables, showSecrets ? { used } : {})
    setResults((r) => [{ id: crypto.randomUUID(), rolled }, ...r].slice(0, 30))
    setNote('')
    if (showSecrets && JSON.stringify(used) !== JSON.stringify(usedNow)) await saveUsed(worldId, used)
    if (onRolled) setNote((await onRolled({ table: table.name, n: rolled.n, text: shown(rolledText(rolled)) })) ?? '')
  }
  const again = async (id: string, path: number[]) => {
    const r = results.find((x) => x.id === id)
    if (!r) return
    const used = structuredClone(usedNow)
    const rolled = rerollPart(r.rolled, path, tables, showSecrets ? { used } : {})
    setResults((all) => all.map((x) => (x.id === id ? { ...x, rolled } : x)))
    if (showSecrets && JSON.stringify(used) !== JSON.stringify(usedNow)) await saveUsed(worldId, used)
  }
  const shown = (text: string) => (showSecrets ? text : hideHiddenTables(text, tables))
  const usedHere = usedNow[table.id]?.length ?? 0
  const [first, ...older] = results
  const result = (r: (typeof results)[number], old = false) => {
    const text = shown(rolledText(r.rolled))
    const parts = rerollable(r.rolled)
    return (
      <div key={r.id} className={`table-result ${old ? 'old' : ''}`}>
        <span className="muted small table-rolled" title={`Rolled ${r.rolled.die}`}>
          {!fixed && `${r.rolled.table}: `}
          {r.rolled.n > 0 && <b className="table-number">{r.rolled.n}</b>}
        </span>
        <Markdown text={text} entities={entities} worldId={worldId} showSecrets={showSecrets} />
        {!old && parts.length > 0 && (
          <div className="row wrap small reroll-parts" role="group" aria-label="Roll one part again">
            <span className="muted">Again:</span>
            {parts.map((p) => (
              <button key={p.path.join('.')} className="ghost small" onClick={() => void again(r.id, p.path)} title={`Roll ${p.label} again, keep the rest`}>
                <Ico as={ArrowsClockwise} /> {p.label}
              </button>
            ))}
          </div>
        )}
        <ResultCard worldId={worldId} title={r.rolled.table} text={text} from={r.rolled.tableId} gm={showSecrets} sessionId={sessionId} entities={entities} quiet={old} />
      </div>
    )
  }
  return (
    <div className="table-roller">
      <div className="row wrap">
        {!fixed && (
          <select value={table.id} onChange={(e) => setChosen(e.target.value)} aria-label="Which table">
            {pickable.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
        <button className="primary roll-table-go" disabled={reading} aria-busy={reading} onClick={() => void go()}>
          <Ico as={DiceFive} /> Roll{fixed ? ` on ${table.name}` : ''}
        </button>
        {!fixed && !onRolled && (
          <Link className="small" to={`${pagePath(worldId, table.id)}`}>
            Open table
          </Link>
        )}
        {once(table) && usedHere > 0 && (
          <button className="ghost small" onClick={() => void startTableOver(worldId, table.id, table.name)} title="Every line can come up again">
            Start over ({usedHere} used)
          </button>
        )}
      </div>
      {note && <p className="small muted">{note}</p>}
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
  return latestUnderWay(sessions.filter((s) => !s.playedAt && sessionStage(s) === 'playing'))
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
 * the GM, Add to What happened (while a session is being played), Show this result (as text, with
 * secret passages taken out and a question first if a GM-only name is in it), and Save as page (a new
 * page, GM only until you reveal it); a worldbuilding world has only Copy and Save as page. `quiet`: the smaller version, for older rolls.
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
  /** No Show this result (a generated person: their secret is in the text). */
  noShow?: boolean
  /** Saving does something of its own (a generated NPC becomes a person in the scene). */
  onSave?: () => Promise<unknown>
}) {
  const [done, setDone] = useState<Record<string, boolean>>({})
  // A world with no game has no session to write it in and no players to show it to: Copy and Save as page only (WORLDBUILDING-3).
  const words = useWords()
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
    // A table players can't see doesn't lend its name to the handout ("Sleeper Dreams" would tell them it's there).
    const table = from ? pages.find((e) => e.id === from) : undefined
    const heading = table && table.visibility !== 'players' ? 'A roll' : title
    const named = secretNamesInPlain(`${heading}\n${safe}`, pages)
    if (named.length) {
      const answer = await ask({
        title: 'Show this to players?',
        note: 'It goes on every player’s screen and the table screen, and into their Handouts.',
        see: [plain(safe).slice(0, 200)],
        warn: `It has ${named.length === 1 ? 'a GM-only name' : 'GM-only names'} in it: ${named.join(', ')}.`,
        confirm: 'Show it anyway',
      })
      if (answer !== 'ok') return
    }
    await showWithUndo(worldId, { kind: 'text', title: heading, text: safe })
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
    toast(`Saved as “${page.name}”, ${words.hidden}.`, () => db.entities.delete(page.id))
  }
  return (
    <div className={`row wrap result-card ${quiet ? 'quiet' : ''}`} role="group" aria-label="What to do with this result">
      <button className="ghost small" onClick={copy}>
        <Ico as={Copy} /> {done.copy ? 'Copied' : 'Copy'}
      </button>
      {gm && (
        <>
          {!words.building && (
            <button className="ghost small" onClick={note} disabled={done.note} title="Adds it to What happened of the session being played, with the time">
              <Ico as={NotePencil} /> {done.note ? 'In What happened' : 'Add to What happened'}
            </button>
          )}
          {!noShow && !words.building && (
            <button className="ghost small" onClick={show} disabled={done.show} title="Puts it on every player’s screen as text">
              <Ico as={Television} /> {done.show ? 'Shown' : 'Show this result'}
            </button>
          )}
          <button className="ghost small" onClick={save} disabled={done.save} title={words.building ? 'Keeps it as a new page, Private until you make it Public' : 'Keeps it as a new page, GM only until you reveal it'}>
            <Ico as={FloppyDisk} /> {done.save ? 'Saved' : 'Save as page'}
          </button>
        </>
      )}
      {dialog}
    </div>
  )
}
