import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Skeleton } from '../components'
import { answerQuestion, type CharacterRequest, type PageSuggestion } from '../cloud/players'
import { cloudErrorMessage } from '../cloud/client'
import { changeEntity, db, saveEntity, type PlayerQuestion, type World } from '../db'
import { Help } from '../help'
import { useWorld } from '../hooks'
import { AskForm, pageLink, QuestionList } from '../players/Questions'
import { useViewMode } from '../viewMode'
import { DowntimeItem } from '../players/Downtime'
import { ClaimNameClash, ReviewCharacter } from '../players/NewCharacters'
import { ReviewSuggestion } from '../players/Suggestions'
import { approveClaimLater, declineClaimLater, deleteDowntimeLater, deleteQuestionLater } from '../players/inboxActions'
import { useInbox } from '../Sidebar'
import { Ico } from '../icons'
import { ChatCircleDots, EyeClosed, FilePlus, Hourglass, MaskHappy, NotePencil, Question, Tray, UserCirclePlus, UsersThree } from '@phosphor-icons/react'
import { pagePath, storyPath, worldPath } from '../paths'
import { pieceStory } from '../story'
import { toast } from '../undo'
import { askToReveal, useReview } from '../reveal'
import { linkInNote } from '../groupPost'
import { FeedbackInInbox } from '../players/StarsWishes'
import { TextArea } from '../stretch'
import { useSoftWords } from '../softWords'

/** Questions: the GM's Inbox (everything players sent), or a player's own questions and answers. */
export default function Questions() {
  const { world } = useWorld()
  const { isGM } = useViewMode()
  if (!world) return null
  if (world.shared?.memberOf) return <PlayerQuestions world={world} memberOf={world.shared.memberOf} />
  if (!isGM)
    return (
      <div className="page questions-page more-screen">
        <div className="calm-note card">
          <Ico as={Question} size="2em" />
          <h1>Questions for your GM</h1>
          {world.shared?.token ? (
            <p>Questions are for players who have joined this world with an invite.</p>
          ) : (
            <p>Players ask you things here from their own copy of the world, and read your answers. Switch back to the GM view to read your Inbox.</p>
          )}
        </div>
      </div>
    )
  return <GmInbox world={world} />
}

/** A joined player's questions: ask something new, then what they asked, with the GM's answers. */
function PlayerQuestions({ world, memberOf }: { world: World; memberOf: string }) {
  const names = useLiveQuery(async () => new Map((await db.entities.where({ worldId: world.id }).toArray()).map((e) => [e.id, e.name])), [world.id])
  const asked = world.shared?.questions ?? []
  const waiting = asked.filter((q) => !q.answer).length
  return (
    <div className="page questions-page more-screen">
      <header className="page-header">
        <div>
          <h1>
            <Ico as={Question} /> Questions for your GM <Help topic="questions" />
          </h1>
          <p className="lead">Ask your GM anything. Only you see the answer.</p>
        </div>
      </header>
      <div className="card ask-card">
        <AskForm memberOf={memberOf} entityId="" placeholder="What do you want to ask your GM?" />
      </div>
      <h2>
        Your questions{asked.length > 0 && <span className="muted small"> · {waiting ? `${waiting} waiting for an answer` : 'all answered'}</span>}
      </h2>
      {asked.length ? (
        <QuestionList questions={asked} memberOf={memberOf} pageName={(q) => pageLink(world.id, q.entityId, names?.get(q.entityId))} />
      ) : (
        <p className="muted">Nothing asked yet. You can also ask about one page from the foot of that page.</p>
      )}
    </div>
  )
}

/** "Tue 28 Oct, 19:40": when something arrived. */
const arrived = (iso: string) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '')

const KINDS = {
  question: { label: 'Question', icon: ChatCircleDots },
  downtime: { label: 'Downtime', icon: Hourglass },
  claim: { label: 'Claim', icon: MaskHappy },
  character: { label: 'New character', icon: UserCirclePlus },
  edit: { label: 'Suggested edit', icon: NotePencil },
  page: { label: 'Suggested page', icon: FilePlus },
}

/** The top line of an inbox item: what it is, who sent it and when. */
function ItemHead({ kind, who, at, extra }: { kind: keyof typeof KINDS; who: string; at: string; extra?: ReactNode }) {
  return (
    <div className="inbox-head">
      <span className="chip inbox-kind">
        <Ico as={KINDS[kind].icon} /> {KINDS[kind].label}
      </span>
      <strong>{who}</strong>
      {extra}
      <span className="muted small inbox-when">{arrived(at)}</span>
    </div>
  )
}

/**
 * The GM's Inbox: everything players sent that waits on you (questions, downtime, claims on a
 * character, new characters), oldest first, each answered right here. It reads the same inbox as
 * the Desk and the badges, so answering one clears it everywhere.
 */
function GmInbox({ world }: { world: World }) {
  const inbox = useInbox()
  const soft = useSoftWords()
  const pages = useLiveQuery(() => db.entities.where({ worldId: world.id }).toArray(), [world.id]) ?? []
  const sessions = useLiveQuery(() => db.sessions.where({ worldId: world.id }).toArray(), [world.id]) ?? []
  const [reading, setReading] = useState<CharacterRequest>()
  const [suggested, setSuggested] = useState<PageSuggestion>()
  const [params] = useSearchParams()
  const focus = params.get('item')
  useEffect(() => {
    if (!focus) return
    const el = document.getElementById(`item-${focus}`)
    el?.scrollIntoView({ block: 'center' })
    el?.querySelector<HTMLElement>('textarea, button')?.focus({ preventScroll: true })
  }, [focus, inbox.loaded])
  // Opened: ask the server again, so what a player sent a minute ago is here without Refresh (LIVE-5).
  // The first look of all is the frame's own, so that one isn't asked for twice.
  const { settled, reload } = inbox
  const asked = useRef(!settled)
  useEffect(() => {
    if (asked.current || !settled) return
    asked.current = true
    void reload()
  }, [settled, reload])
  if (!inbox.available) return <InboxEmpty world={world} />
  if (!inbox.settled) return <Skeleton />
  const name = (id: string) => pages.find((p) => p.id === id)?.name ?? 'a character'
  const downtimeItem = (d: (typeof inbox.downtime)[number]) => (
    <DowntimeItem
      key={d.id}
      cloudId={world.id}
      d={d}
      who={inbox.nameOf(d.userId)}
      onChange={inbox.reload}
      onDelete={() => deleteDowntimeLater(world.id, d.id, inbox.reload)}
      head={<ItemHead kind="downtime" who={inbox.nameOf(d.userId)} at={d.createdAt} extra={d.character && <span className="muted">as {soft(d.character)}</span>} />}
    />
  )
  const items = [
    ...inbox.questions.map((q) => ({ at: q.createdAt, node: <QuestionItem key={q.id} world={world} q={q} who={inbox.nameOf(q.userId)} pages={pages} onChange={inbox.reload} /> })),
    ...inbox.downtime.map((d) => ({ at: d.createdAt, node: downtimeItem(d) })),
    ...inbox.claims.map((c) => ({
      at: c.createdAt,
      node: (
        <div key={c.entityId} className="card question inbox-item" data-kind="claim" id={`item-${c.entityId}`}>
          <ItemHead kind="claim" who={c.who} at={c.createdAt} />
          <p>
            Asked to play <Link to={pagePath(world.id, c.entityId)}>{name(c.entityId)}</Link>. Approving lets them edit that character’s sheet and read the passages written for them.
          </p>
          <ClaimNameClash worldId={world.id} entityId={c.entityId} player={c.who} />
          <div className="row wrap">
            <button className="primary" onClick={() => approveClaimLater(world.id, c, inbox.reload)}>
              ✓ Approve
            </button>
            <button onClick={() => declineClaimLater(world.id, c, inbox.reload)}>Decline</button>
          </div>
        </div>
      ),
    })),
    ...inbox.requests.map((r) => ({
      at: r.createdAt,
      node: (
        <div key={r.id} className="card question inbox-item" data-kind="character" id={`item-${r.id}`}>
          <ItemHead kind="character" who={inbox.nameOf(r.userId)} at={r.createdAt} />
          <p>
            <b>{soft(r.sheet.name)}</b>
            {r.sheet.summary && <span className="muted"> · {soft(r.sheet.summary)}</span>}
          </p>
          <div className="row wrap">
            <button className="primary" onClick={() => setReading(r)}>
              Read it
            </button>
          </div>
        </div>
      ),
    })),
    ...inbox.suggestions.map((x) => {
      const edit = !!x.suggestion.base
      return {
        at: x.createdAt,
        node: (
          <div key={x.id} className="card question inbox-item" data-kind={edit ? 'edit' : 'page'} id={`item-${x.id}`}>
            <ItemHead kind={edit ? 'edit' : 'page'} who={inbox.nameOf(x.userId)} at={x.createdAt} />
            <p>
              {edit ? (
                <>
                  Suggested an edit to <Link to={pagePath(world.id, x.entityId)}>{pages.find((p) => p.id === x.entityId)?.name ?? x.suggestion.base?.name}</Link>. Nothing changes until you take it.
                </>
              ) : pieceStory(x.suggestion) ? (
                <>
                  Wrote a chapter for{' '}
                  {pages.some((p) => p.id === pieceStory(x.suggestion)) ? (
                    <Link to={storyPath(world.id, pieceStory(x.suggestion))}>{pages.find((p) => p.id === pieceStory(x.suggestion))?.name || 'your story'}</Link>
                  ) : (
                    'a story'
                  )}
                  : <b>{soft(x.suggestion.name)}</b>
                </>
              ) : (
                <>
                  Suggested a new page: <b>{soft(x.suggestion.name)}</b>
                  {x.suggestion.summary && <span className="muted"> · {soft(x.suggestion.summary)}</span>}
                </>
              )}
            </p>
            <div className="row wrap">
              <button className="primary" onClick={() => setSuggested(x)}>
                Read it
              </button>
            </div>
          </div>
        ),
      }
    }),
  ].sort((a, b) => (a.at || '0').localeCompare(b.at || '0'))
  const answered = [
    ...inbox.answered.map((q) => ({ at: q.answeredAt ?? q.createdAt, node: <QuestionItem key={q.id} world={world} q={q} who={inbox.nameOf(q.userId)} pages={pages} onChange={inbox.reload} /> })),
    ...inbox.answeredDowntime.map((d) => ({ at: d.answeredAt ?? d.createdAt, node: downtimeItem(d) })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  return (
    <div className="page inbox-page">
      <header className="page-header">
        <h1>
          <Ico as={Tray} /> Inbox <Help topic="inbox" />
        </h1>
        <button onClick={() => inbox.reload()}>↻ Refresh</button>
      </header>
      {inbox.error && <p className="error" role="alert">{inbox.error}</p>}
      {items.length > 0 ? (
        <>
          <p className="muted inbox-lead" data-inbox-count={items.length}>
            {items.length} waiting for you, oldest first. Answer each one right here.
          </p>
          <div className="inbox-list">{items.map((i) => i.node)}</div>
        </>
      ) : (
        <div className="inbox-empty card" data-inbox-count={0}>
          <Ico as={Tray} size="2em" />
          <p>
            <b>Nothing waiting.</b> When a player asks you something, says what they do between sessions, asks to play a character, sends one they wrote up or
            suggests a change to a page, it arrives here.
          </p>
        </div>
      )}
      <FeedbackInInbox world={world} sessions={sessions} nameOf={inbox.nameOf} />
      {answered.length > 0 && (
        <details className="inbox-answered">
          <summary>Answered ({answered.length})</summary>
          {answered.map((a) => a.node)}
        </details>
      )}
      {reading && <ReviewCharacter world={world} request={reading} player={inbox.nameOf(reading.userId)} onClose={() => setReading(undefined)} onDone={inbox.reload} />}
      {suggested && <ReviewSuggestion world={world} suggestion={suggested} player={inbox.nameOf(suggested.userId)} onClose={() => setSuggested(undefined)} onDone={inbox.reload} />}
    </div>
  )
}

/** Before any player can write in: what arrives here, and what it takes. */
function InboxEmpty({ world }: { world: World }) {
  const cloud = !!world.cloud?.enabled
  return (
    <div className="page inbox-page">
      <h1>
        <Ico as={Tray} /> Inbox <Help topic="inbox" />
      </h1>
      <div className="inbox-empty card" data-inbox-count={0}>
        <Ico as={Tray} size="2em" />
        <p>
          <b>Your players write to you here.</b> Questions about a page or anything at all, what their characters do between sessions, asking to play a
          character, new characters they wrote up, and changes they suggest to pages. Each one is answered right here, oldest first.
        </p>
        <p className="muted">
          {cloud ? 'Sign in on this device to see what your players have sent.' : 'It needs your players invited: turn on cloud sync for this world, then send them an invite link.'}
        </p>
        <Link className="button primary" to={`${worldPath(world.id)}/settings?tab=players`}>
          <Ico as={UsersThree} /> Players and sharing
        </Link>
      </div>
    </div>
  )
}

function QuestionItem({
  world,
  q,
  who,
  pages,
  onChange,
}: {
  world: World
  q: PlayerQuestion
  who: string
  pages: { id: string; name: string; visibility: string; revealedTo?: string[] }[]
  onChange: () => Promise<unknown>
}) {
  const [answer, setAnswer] = useState(q.answer ?? '')
  const soft = useSoftWords()
  const { ask, dialog } = useReview()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const page = pages.find((p) => p.id === q.entityId)
  const hidden = page && page.visibility === 'gm' && !page.revealedTo?.includes(q.userId ?? '')
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await onChange()
    } catch (e) {
      setError(cloudErrorMessage(e, { reader: 'gm' }))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card question inbox-item" data-kind="question" id={`item-${q.id}`}>
      <ItemHead kind="question" who={who} at={q.createdAt} />
      {pageLink(world.id, q.entityId, page?.name)}
      <p>{soft(q.body)}</p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          act(async () => {
            const first = !q.answer
            await answerQuestion(world.id, q.id, answer)
            if (first && answer.trim()) linkInNote(world, `Your GM answered ${who}’s question. It’s waiting in the Common Room.`, true)
          })
        }}
      >
        <TextArea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={`Your answer, seen only by ${who}`} aria-label={`Answer ${who}`} />
        <div className="row wrap">
          <button className="primary" disabled={busy || answer.trim() === (q.answer ?? '')}>
            {q.answer ? 'Update answer' : 'Send answer'}
          </button>
          {hidden && q.userId && (
            <button
              type="button"
              disabled={busy}
              title="Let just this player see the page"
              onClick={() =>
                act(async () => {
                  const e = await db.entities.get(page.id)
                  if (!e) return
                  const ok = await askToReveal(ask, [e], { title: `Reveal “${e.name}” to ${who}?`, note: `Only ${who} gets it; the rest of the table doesn’t.`, confirm: `Reveal to ${who}`, some: true })
                  if (!ok) return
                  // (the page as it is once the question is answered: it may have been written in meanwhile)
                  await changeEntity(e.id, (now) => ({ ...now, revealedTo: [...new Set([...(now.revealedTo ?? []), q.userId!])] }))
                  toast(`${page.name} revealed to ${who}.`, async () => {
                    const now = await db.entities.get(page.id)
                    if (now) await saveEntity({ ...now, revealedTo: e.revealedTo, updatedAt: Date.now() })
                  })
                })
              }
            >
              <Ico as={EyeClosed} /> Reveal this page to {who}
            </button>
          )}
          <button type="button" className="ghost danger" disabled={busy} onClick={() => deleteQuestionLater(world.id, q.id, onChange)}>
            Delete
          </button>
        </div>
        {error && <p className="error small" role="alert">{error}</p>}
      </form>
      {dialog}
    </div>
  )
}
