/**
 * The “Still says…” card (the owner's 17c, 18b and 19a): on the page something happened to, every
 * line in the world that still says otherwise; on each page such a line is on, that page's lines.
 * Worked out again from the pages each time it is drawn. Each line: Use this (a modest new wording),
 * Edit it, or Leave it, each with its own Undo; a line players read before they are told gets its new
 * words as a GM-only passage beside it, swapped in by Tell players now. The Desk counts what waits.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, CaretDown, CaretRight, Eye, Lightning, Lock, MapPin, Notebook } from '@phosphor-icons/react'
import { LIFE_STATUS, type Entity, type HappenedNote, type World } from '../db'
import { Ico, LIFE_ICONS } from '../icons'
import { plainWords } from '../historyDiff'
import { keepFocus } from '../keepFocus'
import { StatusBadge } from '../status'
import { pagePath, worldPath } from '../paths'
import { linkWordsOnly, secretNamesInPlain } from '../links'
import { TextArea } from '../stretch'
import { toast } from '../undo'
import { askFirst, useReview } from '../review'
import { whoByName } from '../reveal'
import { useWorldPlayers } from '../players/Secrets'
import { useBuilding, wordsFor } from '../building'
import { Help } from '../help'
import { KIND_LABEL, pageOpen, tagFor } from './sums'
import { changeLine, eventWords, leaveLine, leaveRest, notesOf, pendingWords, secretsForReaders, tellNow, tellPlan } from './keep'
import { countWords, dateWordsOf, sortElsewhere, sortLines, useWorldRows, type CardLine } from './useLines'

const them = (e: Entity) => (e.type === 'npc' || e.type === 'pc' ? 'them' : 'it')

/** A card with more lines than this is folded to one line, so the page under it can be read (JOURNEYS-21). */
const LONG = 3

/** A line as a reader reads it: links as their words, and none of Markdown's marks (PAGES-12). */
const read = (text: string) => plainWords(text.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')).trim()

/** Old words, and the new words with what changed marked. */
function Changed({ from, to }: { from: string; to: string }) {
  const a = read(from)
  const b = read(to)
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let e = 0
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++
  // Mark the words added as a whole: “ (died …)”, never “died …) (”.
  while (s > 0 && e < b.length && /[( ]/.test(b[s - 1]) && b[s - 1] === b[b.length - e - 1]) {
    s--
    e++
  }
  return (
    <>
      {b.slice(0, s)}
      <mark>{b.slice(s, b.length - e)}</mark>
      {b.slice(b.length - e)}
    </>
  )
}

/** The new words of a long line with a little of what stands round the change: “…Reeve Odile Fairweather (died …) runs the town…”. */
function around(was: string, now: string, room = 60) {
  let s = 0
  while (s < was.length && s < now.length && was[s] === now[s]) s++
  let e = 0
  while (e < was.length - s && e < now.length - s && was[was.length - 1 - e] === now[now.length - 1 - e]) e++
  const from = Math.max(0, s - room)
  const to = Math.min(now.length, now.length - e + room)
  return `${from > 0 ? '…' : ''}${now.slice(from, to)}${to < now.length ? '…' : ''}`
}

const whereOf = (l: CardLine, notes: string) =>
  l.part === 'summary' ? 'Summary' : l.part === 'body' ? 'Description' : l.part === 'gmNotes' ? notes : `Detail · ${l.detail ?? ''}`

function LineRow({ l, worldId, pageId, building, canTell }: { l: CardLine; worldId: string; pageId: string; building: boolean; canTell: boolean }) {
  const words = wordsFor(building)
  const [own, setOwn] = useState<string>()
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async (text: string, how?: 'show' | 'gm') => {
    setBusy(true)
    setWhy('')
    const r = await changeLine(worldId, pageId, l, text, how)
    setBusy(false)
    if ('why' in r) return setWhy(r.why)
    if ('secret' in r) {
      // The new words would put a GM-only page's name in front of players: asked first, the safe way focused.
      const reader = building ? 'readers' : 'players'
      const answer = await askFirst({
        title: building ? 'Put a private name where readers read it?' : 'Put a GM-only name where players read it?',
        see: [`“${linkWordsOnly(around(l.line, l.line.replace(l.piece, () => text.replace(/\s*[\r\n]+\s*/g, ' ').trim())))}”`],
        warn: `The new words have ${r.secret.length === 1 ? `a ${words.hidden} name` : `${words.hidden} names`} in them, so ${reader} would read ${r.secret.length === 1 ? 'it' : 'them'}: ${r.secret.join(', ')}.`,
        confirm: r.aside ? (building ? 'Keep it private' : 'Keep it GM only') : 'Leave the line as it is',
        others: [{ label: building ? 'Write it, readers see it' : 'Write it, players read it', value: 'show' }],
        cancel: r.aside ? 'Back' : false,
      })
      if (answer === 'show') return save(text, 'show')
      if (answer === 'ok' && r.aside) return save(text, 'gm')
      return
    }
    setOwn(undefined)
    toast(l.mode === 'aside' || how === 'gm' ? `The new words wait beside the line, ${words.hidden}.` : 'Changed.', r.undo)
  }
  const shown = l.readers === 'players' ? (building ? 'Readers see this' : 'Players read this') : l.readers === 'some' ? 'Some players read this' : words.hidden
  return (
    <li className="hap-line">
      <div className="hap-where small">
        <span>{whereOf(l, words.notes)}</span>
        <span className={`hap-tag ${l.readers === 'gm' ? 'gm' : ''}`}>
          <Ico as={l.readers === 'gm' ? Lock : Eye} /> {shown}
        </span>
      </div>
      <p className="hap-old">“{read(l.piece)}”</p>
      {l.proposal && own === undefined && l.mode !== 'waits' && (
        <p className="hap-new">
          <Ico as={ArrowRight} />
          <span>
            <Changed from={l.piece} to={l.proposal} />
          </span>
        </p>
      )}
      {own !== undefined && <TextArea className="hap-own-text" value={own} onChange={(e) => setOwn(e.target.value)} rows={2} aria-label={`New words for ${whereOf(l, words.notes)}`} />}
      {l.mode === 'aside' && (
        <p className="hap-warn small">
          {building ? 'Readers' : 'Players'} read this line, so it stays as it is for now: the new words wait beside it, {words.hidden},{' '}
          {canTell ? `until you ${building ? 'make it public' : 'tell players'}.` : `until you change the line yourself.`}
        </p>
      )}
      {l.mode === 'waits' && <p className="hap-warn small">{building ? 'Readers' : 'Players'} read this, so it waits until you {canTell ? (building ? 'make it public' : 'tell them') : 'change it yourself'}.</p>}
      {why && <p className="error small" role="alert">{why}</p>}
      <div className="hap-choose row">
        {own === undefined ? (
          <>
            {l.proposal && l.mode !== 'waits' && (
              <button type="button" className="small" disabled={busy} onClick={() => void save(l.proposal!)}>
                Use this
              </button>
            )}
            {l.mode !== 'waits' && (
              <button type="button" className="small" disabled={busy} onClick={() => setOwn(l.proposal ?? l.piece)}>
                Edit it
              </button>
            )}
          </>
        ) : (
          <>
            <button type="button" className="small primary" disabled={busy} onClick={() => void save(own)}>
              Save my words
            </button>
            <button type="button" className="small" onClick={() => setOwn(undefined)}>
              Cancel
            </button>
          </>
        )}
        <button
          type="button"
          className="small"
          disabled={busy}
          onClick={async () => {
            const undo = await leaveLine(worldId, pageId, l)
            toast('Left as it is.', undo)
          }}
        >
          Leave it
        </button>
      </div>
    </li>
  )
}

function Fold({ label, note, children }: { label: string; note: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="hap-past">
      <button type="button" className="ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide' : 'Show'} {label}
      </button>
      <span className="muted small">{note}</span>
      {open && children}
    </div>
  )
}

function Groups({ lines, worldId, pageId, heads, byId, building, canTell }: { lines: CardLine[]; worldId: string; pageId: string; heads: boolean; byId: Map<string, Entity>; building: boolean; canTell: boolean }) {
  const groups = new Map<string, CardLine[]>()
  for (const l of lines) groups.set(l.rowId, [...(groups.get(l.rowId) ?? []), l])
  return (
    <ul className="hap-groups">
      {[...groups].map(([rowId, list]) => (
        <li key={rowId} className="hap-group">
          {heads && (
            <h4>
              <Link to={pagePath(worldId, rowId)}>{byId.get(rowId)?.name ?? 'A page'}</Link>
            </h4>
          )}
          <ul className="hap-lines">
            {list.map((l) => (
              <LineRow key={l.key} l={l} worldId={worldId} pageId={pageId} building={building} canTell={canTell} />
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}

/** Every “Still says…” card for the page on screen: its own, and one for each thing that happened that its lines still contradict. */
export function StillSaysCards({ page, world }: { page: Entity; world: World }) {
  const notes = notesOf(world)
  if (!Object.keys(notes).length) return null
  return <Cards page={page} world={world} notes={notes} />
}

function Cards({ page, world, notes }: { page: Entity; world: World; notes: Record<string, HappenedNote> }) {
  const rows = useWorldRows(world.id)
  const byId = useMemo(() => new Map(rows.pages.map((e) => [e.id, e])), [rows.pages])
  return (
    <>
      {Object.entries(notes).map(([id, note]) => {
        const subject = byId.get(id)
        return subject ? <Card key={id} subject={subject} note={note} here={page} world={world} rows={rows} byId={byId} /> : null
      })}
    </>
  )
}

/** Tell players now, as the card and the page's own chip offer it: whether there is anything to tell, what the button says, and the review that asks first. */
function useTell(subject: Entity, note: HappenedNote, world: World, pages: Entity[], byId: Map<string, Entity>, date: string, on: boolean) {
  const building = useBuilding(world)
  const words = wordsFor(building)
  const { ask, dialog } = useReview()
  const plan = on ? tellPlan(subject, note, pages) : undefined
  // Whoever reads the page is told: every player, or the players it was shown to by name.
  const open = pageOpen(subject)
  const players = useWorldPlayers(on && subject.visibility !== 'players' && subject.revealedTo?.length ? world : undefined, pages)
  const shownTo = subject.visibility === 'players' ? '' : whoByName(subject, players.filter((p) => subject.revealedTo?.includes(p.userId)).map((p) => p.name))
  const canTell = open && !!plan && (plan.asides.length > 0 || plan.status || plan.waits || plan.events.length > 0 || plan.details.length > 0)
  const tellWord = building ? 'Make it public' : shownTo ? 'Tell the players it was shown to' : 'Tell players now'

  const tell = async () => {
    if (!plan) return false
    const see: ReactNode[] = []
    const w = plan.pending
    const status = w?.status ?? (plan.status ? subject.status : undefined)
    if (status && (status === 'dead' || status === 'captured')) see.push(`${subject.name}’s page shows ${LIFE_STATUS[status].label}`)
    if (w?.name) see.push(`${subject.name} is called ${w.name}, and links to the old name follow`)
    if (w?.heldBy) see.push(`${subject.name} is with ${w.heldBy === 'party' ? 'the party' : (byId.get(w.heldBy)?.name ?? 'someone else')}`)
    if (w?.parentId) see.push(`${subject.name} is filed under ${byId.get(w.parentId)?.name ?? 'a new place'}`)
    // A detail linking to a GM-only page goes to nobody: the server leaves the whole detail out.
    const details = plan.details.filter((f) => !f.to || byId.get(f.to)?.visibility === 'players')
    for (const f of details) see.push(`The detail ${f.key} on ${subject.name}’s page: ${f.value}`)
    for (const ev of plan.events) see.push(`On the timeline: “${ev.name}”${ev === byId.get(note.event ?? '') && date ? `, ${date}` : ''}`)
    for (const a of plan.asides) see.push(`On ${a.page.name}: “${around(linkWordsOnly(a.line), linkWordsOnly(a.newLine))}”`)
    // Every word that goes out, checked for GM-only names: the events (their own names no secret), the details, and each new wording (names already in its line are no news).
    const names = new Set([
      ...plan.events.flatMap((ev) => secretsForReaders(eventWords(ev), subject, pages, ev.id)),
      ...secretsForReaders([w?.name ?? '', ...details.map((f) => f.value)].join('\n'), subject, pages),
      ...plan.asides.flatMap((a) => secretNamesInPlain(a.newLine, pages, a.line)),
    ])
    const answer = await ask({
      title: `${building ? 'Make public' : shownTo ? `Tell ${shownTo}` : 'Tell players'}: ${plan.events[plan.events.length - 1]?.name ?? `${subject.name}, ${KIND_LABEL[note.kind].toLowerCase()}`}?`,
      note: shownTo ? `Only ${shownTo} read ${subject.name}’s page, so only they are told of it. A new wording on another page goes to whoever reads that page.` : undefined,
      see,
      kept: [`${words.notes} and every line marked ${words.hidden}`, 'The lines still on this card: each changes only when you use it'],
      warn: names.size ? `These ${words.hidden} pages are named in it, so ${words.them} will read their names: ${[...names].join(', ')}.` : undefined,
      confirm: building ? 'Make it public' : shownTo ? `Tell ${shownTo}` : 'Tell players',
      others: [{ label: building ? 'Keep it private' : 'Keep it GM only', value: 'gm' }],
    })
    if (answer !== 'ok') return false
    const r = await tellNow(world.id, subject.id)
    if ('why' in r) {
      toast(r.why)
      return false
    }
    toast([building ? 'Made public.' : shownTo ? `${shownTo} told.` : 'Players told.', r.note].filter(Boolean).join(' '), r.undo)
    return true
  }

  return { plan, canTell, tellWord, tell, dialog }
}

/**
 * On the page itself, beside what players see of it: “Dead · players not told” and a Tell players
 * button, while something that happened waits for them (PAGES-20: the page went on saying Alive, so
 * it looked as if nothing had been recorded). In the GM's view only; players' view keeps the status they know.
 */
export function NotToldChip({ page, world }: { page: Entity; world: World }) {
  const note = notesOf(world)[page.id]
  return note && !note.told ? <Untold page={page} world={world} note={note} /> : <StatusBadge entity={page} showAlive />
}

function Untold({ page, world, note }: { page: Entity; world: World; note: HappenedNote }) {
  const building = useBuilding(world)
  const { pages } = useWorldRows(world.id)
  const byId = useMemo(() => new Map(pages.map((e) => [e.id, e])), [pages])
  const date = dateWordsOf(world, note.event ? byId.get(note.event) : undefined)
  const { plan, canTell, tell, dialog } = useTell(page, note, world, pages, byId, date, pages.length > 0)
  if (!canTell) return <StatusBadge entity={page} showAlive />
  // The status that waits takes the place of the one players still read; anything else stands beside it.
  const status = plan?.pending?.status ?? (plan?.status ? page.status : undefined)
  return (
    <>
      {!status && <StatusBadge entity={page} showAlive />}
      <span className={`tag status-life hap-untold ${status ? `status-${status}` : ''}`}>
        <Ico as={status ? LIFE_ICONS[status] : Lightning} /> {status ? LIFE_STATUS[status].label : KIND_LABEL[note.kind]} · {building ? 'readers' : 'players'} not told
      </span>
      <button
        type="button"
        className="small hap-tell-here"
        onClick={async () => {
          if (await tell()) keepFocus(() => document.querySelector<HTMLElement>('.page-actions button'))
        }}
      >
        {building ? 'Make it public' : 'Tell players'}
      </button>
      {dialog}
    </>
  )
}

function Card({ subject, note, here, world, rows, byId }: { subject: Entity; note: HappenedNote; here: Entity; world: World; rows: ReturnType<typeof useWorldRows>; byId: Map<string, Entity> }) {
  const building = useBuilding(world)
  const { ask, dialog } = useReview()
  const [unfolded, setUnfolded] = useState(false)
  const isSubject = here.id === subject.id
  const sorted = useMemo(() => sortLines(subject, note, rows.pages, world), [subject, note, rows.pages, world])
  const elsewhere = useMemo(() => (isSubject ? sortElsewhere(subject, note, rows.pages, rows) : undefined), [isSubject, subject, note, rows])
  const mine = (list: CardLine[]) => (isSubject ? list : list.filter((l) => l.rowId === here.id))
  const named = mine(sorted.named)
  const other = mine(sorted.other)
  const open = pageOpen(subject)
  const date = sorted.wording.date
  const { plan, canTell, tellWord, tell, dialog: tellDialog } = useTell(subject, note, world, rows.pages, byId, date, isSubject)
  const what = tagFor(note.kind, date, sorted.wording.toName)
  const pins = elsewhere?.pins ?? []
  const planned = elsewhere?.planned ?? []
  const played = elsewhere?.played ?? 0
  // A change still waiting on a page nobody but the GM reads now: the card stays to say so (Leave the rest can make it).
  const stillWaiting = isSubject && !open ? pendingWords(note.pending, byId) : []
  if (!named.length && !other.length && !canTell && !pins.length && !planned.length && !stillWaiting.length) return null
  if (!isSubject && note.closed?.includes(here.id)) return null
  const mapName = (id: string) => rows.maps.find((m) => m.id === id)?.name ?? 'a map'

  const leaveTheRest = async () => {
    const waiting = isSubject ? pendingWords(note.pending, byId) : []
    let apply = false
    if (waiting.length) {
      const gmOnly = !open
      const answer = await ask({
        title: 'Leave the rest?',
        note: `${waiting.join('. ')}.${
          gmOnly
            ? ` Nobody but you reads ${subject.name}’s page now, so it can be made for you alone.`
            : ` ${building ? 'Readers' : 'Players'} read ${subject.name}’s page, so it waits until you tell them; leaving the rest drops it.`
        }`,
        confirm: gmOnly ? 'Make it, then leave the rest' : 'Keep it waiting',
        others: [{ label: gmOnly ? 'Leave the rest without it' : 'Leave the rest and drop it', value: 'drop' }],
        cancel: gmOnly ? 'Back' : false,
      })
      if (answer === null || (!gmOnly && answer === 'ok')) return
      apply = gmOnly && answer === 'ok'
    }
    const r = await leaveRest(world.id, subject.id, here.id, apply)
    if (typeof r !== 'function') return toast(r.why)
    toast(isSubject ? (apply ? 'Made, and the rest are left as they are.' : 'The rest are left as they are.') : 'This page is left as it is.', r)
  }

  // A long card is one line until it is wanted: the page under it is what one came to read.
  const long = named.length > LONG && !stillWaiting.length
  const folded = long && !unfolded
  const counted = `${countWords(named)} still ${named.length === 1 ? 'reads' : 'read'} as before`
  return (
    <section className={`card still-says ${folded ? 'folded' : ''}`} aria-label="Still says">
      <header>
        <h2>
          <Ico as={Lightning} /> Still says… <Help topic="stillSays" />
        </h2>
        <p className="small muted">
          {isSubject ? (
            folded ? (
              `${counted}.`
            ) : (
              <>
                {subject.name}: {what}. {named.length ? counted : `Nothing names ${them(subject)} by name now`}
                {other.length ? `, and ${other.length} more use another name` : ''}.
              </>
            )
          ) : (
            <>
              <Link to={pagePath(world.id, subject.id)}>{subject.name}</Link>: {what}. {long ? `${named.length} lines here still read as before.` : 'This page still reads as before.'}
            </>
          )}
        </p>
        {long && (
          <button type="button" className="small hap-unfold" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}>
            <Ico as={unfolded ? CaretDown : CaretRight} /> {unfolded ? 'Fold them away' : 'Go through them'}
          </button>
        )}
      </header>
      {!folded && (
        <>
          {stillWaiting.length > 0 && <p className="small hap-warn">{stillWaiting.join('. ')}. Nobody but you reads this page now: Leave the rest can make it for you alone.</p>}
          {canTell && (
            <div className="hap-tellnow">
              <p className="small">
                {building ? 'Readers' : 'Players'} don’t know yet{plan?.asides.length ? `: ${plan.asides.length} new ${plan.asides.length === 1 ? 'wording waits' : 'wordings wait'} beside lines they read` : ''}.
              </p>
              <button type="button" className="small" onClick={() => void tell()}>
                {tellWord}
              </button>
            </div>
          )}
          {named.length > 0 && <Groups lines={named} worldId={world.id} pageId={subject.id} heads={isSubject} byId={byId} building={building} canTell={open} />}
          {other.length > 0 && (
            <Fold label={`${other.length} ${other.length === 1 ? 'line' : 'lines'} that use another name`} note={` ${[...new Set(other.map((l) => `“${l.byOther}”`))].join(', ')}: some may mean someone else.`}>
              <Groups lines={other} worldId={world.id} pageId={subject.id} heads={isSubject} byId={byId} building={building} canTell={open} />
            </Fold>
          )}
          {(pins.length > 0 || planned.length > 0 || played > 0) && (
            <div className="hap-elsewhere small">
              {pins.length > 0 && (
                <p>
                  <Ico as={MapPin} /> On maps:{' '}
                  {pins.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && ', '}
                      <Link to={`${worldPath(world.id)}/maps/${p.mapId}?pin=${p.id}`}>
                        “{p.label}” on {mapName(p.mapId)}
                      </Link>
                    </span>
                  ))}
                </p>
              )}
              {planned.length > 0 && (
                <p>
                  <Ico as={Notebook} /> Planned:{' '}
                  {planned.map((s, i) => (
                    <span key={s.id}>
                      {i > 0 && ', '}
                      <Link to={`${worldPath(world.id)}/s/${s.id}?tab=prep`}>
                        #{s.number} {s.title}
                      </Link>
                    </span>
                  ))}
                </p>
              )}
              {played > 0 && (
                <p className="muted">
                  {played} past {played === 1 ? 'session names' : 'sessions name'} {them(subject)}: what happened then stays as it was.
                </p>
              )}
            </div>
          )}
          <button
            type="button"
            className="ghost small hap-rest"
            onClick={() => void leaveTheRest()}
          >
            Leave the rest
          </button>
        </>
      )}
      {dialog}
      {tellDialog}
    </section>
  )
}
