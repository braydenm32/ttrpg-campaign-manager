import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Help } from '../help'
import { useAuthSession } from '../cloud/auth'
import { listGroupNotes, replyInGroupNotes, savePlayerNote, type NoteClash } from '../cloud/players'
import { cloudErrorMessage } from '../cloud/client'
import type { Entity, PlayerNote, World } from '../db'
import { Markdown } from '../Markdown'
import { Ico } from '../icons'
import { Notepad } from '@phosphor-icons/react'
import { TextArea } from '../stretch'
import { forDevice } from '../onPhone'
import { ReportButton } from '../report'
import { useSoftWords } from '../softWords'

/**
 * Players' own notes on a page (or, with entityId '', the world's scratchpad).
 * Players get "My notes" (only them) and "Group notes" (every player, and the GM can read them).
 * The GM sees the group's notes read-only.
 */
export function PlayerNotesBox({
  world,
  entityId,
  entities,
  big,
  start = 'mine',
}: {
  world: World
  entityId: string
  entities: Entity[]
  big?: boolean
  /** Which notes open first: your own, or the group's. */
  start?: 'mine' | 'group'
}) {
  const memberOf = world.shared?.memberOf
  if (memberOf) return <MemberNotes world={world} memberOf={memberOf} entityId={entityId} entities={entities} big={big} start={start} />
  if (!world.shared && world.cloud?.enabled) return <GmGroupNotes world={world} entityId={entityId} entities={entities} big={big} />
  return null
}

function MemberNotes({ world, memberOf, entityId, entities, big, start }: { world: World; memberOf: string; entityId: string; entities: Entity[]; big?: boolean; start: 'mine' | 'group' }) {
  const [tab, setTab] = useState<'mine' | 'group'>(start)
  const notes = world.shared?.notes ?? []
  const find = (shared: boolean) => notes.find((n) => n.entityId === entityId && n.shared === shared)
  const names = new Map((world.shared?.members ?? []).map((m) => [m.userId, m.name || 'A player']))
  const group = find(true)

  return (
    <section className={`player-notes ${big ? 'scratchpad' : ''}`}>
      {!big && (
        <h2>
          <Ico as={Notepad} /> Notes <Help topic="playerNotes" />
        </h2>
      )}
      <div className="tabs segmented">
        <button className={tab === 'mine' ? 'on' : ''} aria-pressed={tab === 'mine'} onClick={() => setTab('mine')}>
          My notes
        </button>
        <button className={tab === 'group' ? 'on' : ''} aria-pressed={tab === 'group'} onClick={() => setTab('group')}>
          Group notes{group?.body ? ' •' : ''}
        </button>
      </div>
      {tab === 'mine' ? (
        <NoteEditor
          key={`${entityId}:mine`}
          saved={find(false)?.body ?? ''}
          hint="Only you can see these."
          placeholder={big ? 'Anything you want to remember…' : 'What you know, suspect or want to ask about this…'}
          onSave={(body, expected, basedOn) => savePlayerNote(memberOf, entityId, false, body, expected, basedOn)}
          nameOf={() => ''}
          keepAs={`${memberOf}:${entityId}:mine`}
        />
      ) : (
        <GroupNotes
          key={entityId}
          world={world}
          memberOf={memberOf}
          entityId={entityId}
          entities={entities}
          saved={group?.body ?? ''}
          savedAt={group?.updatedAt}
          who={names.get(world.shared?.me ?? '') ?? 'A player'}
          nameOf={(id) => (id === world.shared?.me ? 'You' : (names.get(id) ?? 'Another player'))}
          hint={
            <>
              Every player can read and edit these, and your GM can read them.
              {group?.updatedBy && ` Last edited by ${group.updatedBy === world.shared?.me ? 'you' : (names.get(group.updatedBy) ?? 'a player')}.`}
            </>
          }
          placeholder={big ? 'The party’s shared notes: names, clues, plans, who owes whom…' : 'Shared with the whole party…'}
        />
      )}
    </section>
  )
}

/**
 * The party's notes: read as they are written (names in bold, the GM's replies set apart), with a
 * box to add a line signed with your name. "Edit the whole notebook" opens the plain text for the
 * rare rewrite.
 */
function GroupNotes({
  world,
  memberOf,
  entityId,
  entities,
  saved,
  savedAt,
  who,
  nameOf,
  hint,
  placeholder,
}: {
  world: World
  memberOf: string
  entityId: string
  entities: Entity[]
  saved: string
  savedAt?: string
  who: string
  nameOf: (userId: string) => string
  hint: ReactNode
  placeholder: string
}) {
  const [editAll, setEditAll] = useState(false)
  const others = (world.shared?.members ?? []).filter((m) => m.userId !== world.shared?.me && m.role === 'player').map((m) => ({ userId: m.userId, name: m.name || 'A player' }))
  const page = entities.find((e) => e.id === entityId)
  const [line, setLine] = useState('')
  const [state, setState] = useState('')
  if (editAll)
    return (
      <>
        <NoteEditor saved={saved} savedAt={savedAt} nameOf={nameOf} hint={hint} placeholder={placeholder} onSave={(body, expected, basedOn) => savePlayerNote(memberOf, entityId, true, body, expected, basedOn)} keepAs={`${memberOf}:${entityId}:group`} />
        <button type="button" className="small" onClick={() => setEditAll(false)}>
          Done editing
        </button>
      </>
    )
  return (
    <>
      {saved.trim() ? (
        <div className="side-box group-notes-read">
          <NotesText text={saved} entities={entities} worldId={world.id} />
        </div>
      ) : (
        <p className="muted small">Nothing yet. {placeholder}</p>
      )}
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault()
          const text = line.trim()
          if (!text) return
          setState('Saving…')
          try {
            await addToPartyNotes(world, who, text, entityId)
            setLine('')
            setState('')
          } catch {
            setState('Couldn’t save. Check your connection.')
          }
        }}
      >
        <input value={line} onChange={(e) => setLine(e.target.value)} placeholder="Add a line…" aria-label="Add a line to the group notes" maxLength={500} />
        <button disabled={!line.trim()}>Add a line</button>
      </form>
      <span className="note-meta">
        {state || hint}{' '}
        <span className="note-links">
          <button type="button" className="link" onClick={() => setEditAll(true)}>
            Edit the whole notebook
          </button>
          <ReportButton className="link" about={{ kind: 'player', world, people: others, page }}>
            Report what someone wrote
          </ReportButton>
        </span>
      </span>
    </>
  )
}

/** A player's own note (on a page, or '' for their scratchpad), as a small box. */
export function MyNote({ world, entityId, placeholder }: { world: World; entityId: string; placeholder: string }) {
  const memberOf = world.shared?.memberOf
  if (!memberOf) return null
  const saved = world.shared?.notes?.find((n) => n.entityId === entityId && !n.shared)?.body ?? ''
  return (
    <NoteEditor
      key={`${entityId}:mine`}
      rows={3}
      saved={saved}
      hint="Only you can see this."
      placeholder={placeholder}
      onSave={(body, expected, basedOn) => savePlayerNote(memberOf, entityId, false, body, expected, basedOn)}
      nameOf={() => ''}
      keepAs={`${memberOf}:${entityId}:mine`}
    />
  )
}

/**
 * Adds a line to the party's shared scratchpad, signed with who wrote it. If someone else saved in
 * the meantime the line goes on the end of their version, so nothing is lost.
 */
export async function addToPartyNotes(world: World, who: string, line: string, entityId = '') {
  const memberOf = world.shared!.memberOf!
  const note = world.shared?.notes?.find((n) => n.entityId === entityId && n.shared)
  // "GM" is how the GM's replies are signed, so a player of that name signs as a player.
  const name = /^\s*gm\s*$/i.test(who) ? `${who.trim()} (a player)` : who
  const add = (body = '') => `${body.trimEnd()}${body.trim() ? '\n' : ''}- **${name}:** ${line}`
  const clash = await savePlayerNote(memberOf, entityId, true, add(note?.body), note?.updatedAt ?? null)
  if (clash) await savePlayerNote(memberOf, entityId, true, add(clash.body), clash.updatedAt)
}

const KEPT = (key: string) => `codex.noteDraft.${key}`
type Kept = { body: string; base: string | null; from?: string }
function readKept(key: string | undefined): Kept | null {
  if (!key) return null
  try {
    const v = JSON.parse(localStorage.getItem(KEPT(key)) ?? 'null') as { body?: unknown; base?: unknown; from?: unknown } | null
    return v && typeof v.body === 'string' ? { body: v.body, base: typeof v.base === 'string' ? v.base : null, from: typeof v.from === 'string' ? v.from : undefined } : null
  } catch {
    return null
  }
}
function keepDraft(key: string | undefined, v: Kept | null) {
  if (!key) return
  try {
    if (v) localStorage.setItem(KEPT(key), JSON.stringify(v))
    else localStorage.removeItem(KEPT(key))
  } catch {
    // Storage full or blocked: the box still has it while the screen is open.
  }
}

/**
 * A notes box that keeps what you're typing even if a refresh brings in a newer copy, and shows the
 * newest saved text whenever you aren't mid-edit. For group notes, if someone else saved while you
 * were typing, nothing is overwritten: you choose to keep both, use yours or use theirs.
 */
function NoteEditor({
  saved,
  savedAt,
  hint,
  placeholder,
  onSave,
  nameOf,
  rows = 6,
  keepAs,
}: {
  rows?: number
  /** Where an unsent draft waits on this device (no signal at the table), so leaving the screen never loses it. */
  keepAs?: string
  saved: string
  savedAt?: string
  hint: ReactNode
  placeholder: string
  /** basedOn: the saved text the draft started from, so a newer save (from this player's other device too) is caught. */
  onSave: (body: string, expected: string | null, basedOn: string | null) => Promise<NoteClash | null>
  nameOf: (userId: string) => string
}) {
  // A draft that couldn't be sent last time comes back, and is sent once the connection is.
  const [kept] = useState(() => readKept(keepAs))
  const [draft, setDraft] = useState<string | null>(kept && kept.body !== saved ? kept.body : null)
  // When the note you started from was saved, so a newer save by someone else is caught.
  const [base, setBase] = useState<string | null>(kept && kept.body !== saved ? kept.base : null)
  // The saved text the draft started from (PLAYER-2: the same player's other device counts as a clash too).
  const [from, setFrom] = useState<string | null>(kept && kept.body !== saved ? (kept.from ?? null) : null)
  const [clash, setClash] = useState<NoteClash | null>(null)
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'error'>(kept && kept.body !== saved ? 'error' : '')
  useEffect(() => {
    if (kept && kept.body === saved) keepDraft(keepAs, null)
  }, [kept, saved, keepAs])
  const text = draft ?? saved
  const soft = useSoftWords()
  // The text last sent to be saved, so leaving while it's on its way doesn't send it twice.
  const sent = useRef<string | null>(null)
  const save = async (body = draft, expected: string | null = base ?? savedAt ?? null, basedOn: string | null = from ?? saved) => {
    if (body === null || (body === saved && !clash)) {
      setDraft(null)
      keepDraft(keepAs, null)
      return
    }
    setState('saving')
    sent.current = body
    try {
      const theirs = await onSave(body, expected, basedOn)
      if (theirs) {
        setClash(theirs)
        setState('')
        return
      }
      setDraft(null)
      setBase(null)
      setFrom(null)
      setClash(null)
      setState('saved')
      keepDraft(keepAs, null)
    } catch {
      sent.current = null
      setState('error')
    }
  }
  // Typing, then leaving without clicking away (another screen, another app, closing the tab) still saves.
  const pending = useRef({ save, waiting: false, draft })
  const waiting = draft !== null && draft !== saved && !clash
  useEffect(() => {
    pending.current = { save, waiting, draft }
  })
  useEffect(() => {
    const unsaved = () => pending.current.waiting && pending.current.draft !== sent.current
    const onHide = () => document.hidden && unsaved() && void pending.current.save()
    const warn = (e: BeforeUnloadEvent) => unsaved() && e.preventDefault()
    // Back online: what waited on this device goes.
    const onOnline = () => unsaved() && void pending.current.save()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('beforeunload', warn)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('beforeunload', warn)
      window.removeEventListener('online', onOnline)
      if (unsaved()) void pending.current.save()
    }
  }, [])
  return (
    <>
      <TextArea
        rows={rows}
        value={text}
        onChange={(e) => {
          const at = draft === null ? (savedAt ?? null) : base
          const was = draft === null ? saved : (from ?? saved)
          if (draft === null) {
            setBase(at)
            setFrom(was)
          }
          setDraft(e.target.value)
          keepDraft(keepAs, { body: e.target.value, base: at, from: was })
          setState('')
        }}
        onBlur={() => !clash && save()}
        placeholder={placeholder}
        maxLength={50000}
      />
      {clash && draft !== null && (
        <div className="note-clash" role="alert">
          <p>
            <strong>
              {['', 'You'].includes(nameOf(clash.updatedBy)) ? 'You changed these notes on another device while you were typing here.' : `${nameOf(clash.updatedBy)} changed these notes while you were typing.`}
            </strong>{' '}
            Nothing has been overwritten yet. The other version:
          </p>
          <pre className="note-clash-theirs">{soft(clash.body)}</pre>
          <div className="row wrap">
            {/* Saved over the version shown here (a later one would be caught again). */}
            <button className="primary" onClick={() => save(`${clash.body.trimEnd()}\n\n${draft.trim()}`, clash.updatedAt, clash.body)}>
              Keep both
            </button>
            <button onClick={() => save(draft, clash.updatedAt, clash.body)}>Use what I typed here</button>
            <button
              onClick={() => {
                keepDraft(keepAs, null)
                setDraft(null)
                setBase(null)
                setFrom(null)
                setClash(null)
              }}
            >
              Use the other version
            </button>
          </div>
        </div>
      )}
      <span className="note-meta">
        {state === 'saving' ? 'Saving…' : state === 'saved' ? '✓ Saved. ' : state === 'error' ? (keepAs ? 'Not saved yet: it’s kept on this device and goes once you’re connected again. ' : forDevice('Couldn’t save. Check your connection and click away to try again. ')) : ''}
        {state !== 'saving' && hint}
        {state === '' && !clash && forDevice(' Saves when you click away.')}
      </span>
    </>
  )
}

/** The GM's read-only look at what the party has written together. */
function GmGroupNotes({ world, entityId, entities, big }: { world: World; entityId: string; entities: Entity[]; big?: boolean }) {
  const { user } = useAuthSession()
  const [notes, setNotes] = useState<PlayerNote[] | null>(null)
  const load = useCallback(async () => {
    if (!user) return
    try {
      setNotes(await listGroupNotes(world.id))
    } catch {
      // Offline: nothing to show for now.
    }
  }, [user, world.id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const note = notes?.find((n) => n.entityId === entityId)
  if (!big && !note?.body) return null
  return (
    <section className="player-notes">
      {!big && (
        <h2>
          <Ico as={Notepad} /> Group notes <Help topic="gmPlayerNotes" />
        </h2>
      )}
      <span className="note-meta">
        What your players have written here together. Only they can edit it, and their private notes stay private.{' '}
        <button className="link" onClick={load}>
          Refresh
        </button>
      </span>
      {note?.body ? (
        <div className="side-box">
          <NotesText text={note.body} entities={entities} worldId={world.id} />
        </div>
      ) : (
        <p className="muted">{notes ? 'Nothing yet.' : user ? 'Loading…' : 'Sign in to see your players’ notes.'}</p>
      )}
      {user && notes && <GmReply worldId={world.id} entityId={entityId} onSent={load} />}
    </section>
  )
}

/** The GM adds a line to the party's notes, signed "GM". */
function GmReply({ worldId, entityId, onSent }: { worldId: string; entityId: string; onSent: () => void }) {
  const [line, setLine] = useState('')
  const [state, setState] = useState('')
  return (
    <form
      className="row gm-reply"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!line.trim()) return
        setState('Sending…')
        try {
          await replyInGroupNotes(worldId, entityId, line.trim())
          setLine('')
          setState('')
          onSent()
        } catch (err) {
          setState(cloudErrorMessage(err, { reader: 'gm' }))
        }
      }}
    >
      <input value={line} onChange={(e) => setLine(e.target.value)} placeholder="Reply in their notes (signed GM)" aria-label="Reply in the party’s notes" maxLength={2000} />
      <button disabled={!line.trim()}>Reply</button>
      <Help topic="gmReply" />
      {state && <span className="small muted">{state}</span>}
    </form>
  )
}

/**
 * The party's notes, with the GM's replies set apart. Only the GM can add a "- **GM:**" line: the
 * server relabels one a player types or changes (public.save_player_note). Players wrote the rest,
 * so it all renders as player-written: HTML shows as typed and ":::" passages don't count, so a
 * player can't make a box that looks like the GM's reply or a secret "just for you".
 */
export function NotesText({ text, entities, worldId }: { text: string; entities: Entity[]; worldId: string }) {
  const soft = useSoftWords()
  // Runs of ordinary lines render together (so lists and paragraphs hold); each GM line stands out.
  const parts: { gm: boolean; text: string }[] = []
  for (const line of text.split('\n')) {
    const gm = GM_LINE.test(line)
    const last = parts[parts.length - 1]
    if (!gm && last && !last.gm) last.text += '\n' + line
    else parts.push({ gm, text: gm ? line.replace(GM_LINE, '') : line })
  }
  return (
    <>
      {parts.map((p, i) =>
        p.gm ? (
          <div key={i} className="gm-line">
            <b>GM:</b> <Markdown text={p.text} entities={entities} worldId={worldId} showSecrets={false} playerWritten />
          </div>
        ) : (
          <Markdown key={i} text={soft(p.text)} entities={entities} worldId={worldId} showSecrets={false} playerWritten />
        ),
      )}
    </>
  )
}
const GM_LINE = /^\s*[-*]\s+\*\*GM:\*\*\s*/
