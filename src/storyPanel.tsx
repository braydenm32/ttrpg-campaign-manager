import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, LinkSimple, Lock, Plus } from '@phosphor-icons/react'
import { useWords } from './building'
import type { Campaign, Entity, Session, World } from './db'
import { Help } from './help'
import { Ico, PageIcon } from './icons'
import { pagePath, worldPath } from './paths'
import type { PageSuggestion } from './cloud/players'
import { isPlayed } from './sessions'
import { BIT_LABEL, dropText, pagesNamedIn, sessionBits, storyNote, usedIn, type Bit } from './story'
import { noteChapter } from './storyActions'
import { MarginComments, type Picked } from './storyComments'
import { fold } from './text'

/**
 * Beside the chapter being written: what its session holds (moments, quotes, the recap, the GM's
 * own notes) to drop in and rework, the world's pages to link, and what players have sent.
 * Nothing here writes for the writer: a dropped-in line is the session's own words, theirs to rewrite.
 */

export type PanelTab = 'sessions' | 'pages' | 'players' | 'comments'

/** What the comments tab needs from the writer (see src/storyComments.tsx). */
export interface CommentsHook {
  found: string[] | null
  active: string | undefined
  pending: Picked | undefined
  onActive: (id: string | undefined) => void
  onShow: (id: string) => boolean
  onPendingDone: () => void
}

export function StoryPanel({
  world,
  story,
  chapter,
  chapters,
  sessions,
  campaigns,
  entities,
  waiting,
  nameOf,
  onRead,
  add,
  tab: wanted,
  onTab,
  comments,
}: {
  world: World
  story: Entity
  chapter: Entity | undefined
  chapters: Entity[]
  sessions: Session[]
  campaigns: Campaign[]
  entities: Entity[]
  /** Chapters players have sent for this story, still to read. */
  waiting: PageSuggestion[]
  nameOf: (userId: string | undefined) => string
  onRead: (s: PageSuggestion) => void
  /** Puts words into the chapter: a paragraph of its own, or (inline) right where the caret is. */
  add: (markdown: string, inline?: boolean) => void
  /** The tab showing, kept by the writer so a comment can open its own. */
  tab: PanelTab | undefined
  onTab: (t: PanelTab) => void
  comments: CommentsHook
}) {
  const words = useWords()
  const hasSessions = sessions.length > 0
  const tab: PanelTab = wanted ?? (hasSessions ? 'sessions' : 'pages')
  const showPlayers = !!story.storyOpen || waiting.length > 0 || chapters.some((c) => c.storyBy)
  const open = chapter ? (storyNote(world, chapter.id).comments ?? []).filter((c) => !c.done).length : 0
  const tabs: { id: PanelTab; label: string }[] = [
    ...(hasSessions ? [{ id: 'sessions' as const, label: 'Sessions' }] : []),
    { id: 'pages', label: 'World pages' },
    ...(showPlayers ? [{ id: 'players' as const, label: `Players${waiting.length ? ` (${waiting.length})` : ''}` }] : []),
    { id: 'comments', label: `Comments${open ? ` (${open})` : ''}` },
  ]
  return (
    <aside className="card story-panel" aria-label={tab === 'comments' ? 'Comments' : 'To draw on'}>
      {tab === 'comments' ? (
        <h2>
          In the margin <Help topic="storyComments" />
        </h2>
      ) : (
        <h2>
          {hasSessions ? 'From your sessions' : 'From your world'} <Help topic="storyDraw" />
        </h2>
      )}
      {tabs.length > 1 && (
        <div className="segmented story-panel-tabs" role="group" aria-label="Beside the chapter">
          {tabs.map((t) => (
            <button key={t.id} type="button" className={tab === t.id ? 'on' : ''} aria-pressed={tab === t.id} onClick={() => onTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      )}
      {!chapter ? (
        <p className="muted small">Add a chapter to start drawing on your {hasSessions ? 'sessions' : 'world'}.</p>
      ) : tab === 'sessions' ? (
        <FromSessions key={chapter.id} world={world} chapter={chapter} chapters={chapters} sessions={sessions} campaigns={campaigns} add={add} />
      ) : tab === 'comments' ? (
        <MarginComments key={chapter.id} worldId={world.id} chapterId={chapter.id} comments={storyNote(world, chapter.id).comments ?? []} {...comments} />
      ) : tab === 'pages' ? (
        <FromPages world={world} chapter={chapter} entities={entities} add={add} />
      ) : (
        <FromPlayers world={world} story={story} chapters={chapters} waiting={waiting} nameOf={nameOf} onRead={onRead} building={words.building} />
      )}
      {tab === 'pages' && !words.building && <p className="small muted story-panel-foot">A link opens that page from the story, and follows the page if you rename it.</p>}
    </aside>
  )
}

const sessionName = (s: Session, campaigns: Campaign[]) => `${campaigns.length > 1 ? `${campaigns.find((c) => c.id === s.campaignId)?.name ?? 'Campaign'} · ` : ''}#${s.number}${s.title ? ` ${s.title}` : ''}`

/** What a session has to draw on, after its name in the list. */
const holds = (s: Session) => {
  const n = sessionBits(s).length
  return n ? ` (${n} to draw on)` : ''
}

function FromSessions({ world, chapter, chapters, sessions, campaigns, add }: { world: World; chapter: Entity; chapters: Entity[]; sessions: Session[]; campaigns: Campaign[]; add: (markdown: string, inline?: boolean) => void }) {
  const note = storyNote(world, chapter.id)
  const ordered = [...sessions].sort((a, b) => campaigns.findIndex((c) => c.id === a.campaignId) - campaigns.findIndex((c) => c.id === b.campaignId) || a.number - b.number)
  // Until the chapter has a session of its own, the last one with something written up is on show, so the panel is blank only when every session is.
  const latest = [...ordered].reverse()
  const fallback = latest.find((s) => sessionBits(s).length > 0) ?? latest.find((s) => isPlayed(s)) ?? latest[0]
  const [looking, setLooking] = useState<string>()
  const session = ordered.find((s) => s.id === (looking ?? note.session)) ?? fallback
  const bits = session ? sessionBits(session) : []
  const used = usedIn(world, chapters)
  const mine = new Set(note.used ?? [])
  const usedHere = bits.filter((b) => used.has(b.key)).length
  const drop = async (b: Bit) => {
    add(dropText(b))
    await noteChapter(world.id, chapter.id, (now) => ({ session: now.session ?? session!.id, used: [...new Set([...(now.used ?? []), b.key])] }))
  }
  const undrop = (b: Bit) => noteChapter(world.id, chapter.id, (now) => ({ used: (now.used ?? []).filter((k) => k !== b.key) }))
  return (
    <div className="story-from">
      <label className="form story-session-pick">
        <span className="sr-only">Session</span>
        <select
          value={session?.id ?? ''}
          onChange={(e) => {
            const picked = e.target.value
            setLooking(picked)
            // Choosing a session says the chapter draws on it. (Read above: the save runs later.)
            void noteChapter(world.id, chapter.id, () => ({ session: picked }))
          }}
        >
          {ordered.map((s) => (
            <option key={s.id} value={s.id}>
              {sessionName(s, campaigns)}
              {/* (which have something written up to draw on, HISTORY-25) */}
              {holds(s)}
            </option>
          ))}
        </select>
      </label>
      {session && (
        <p className="small muted story-from-count">
          {bits.length ? `${usedHere} of ${bits.length} used` : 'Nothing written up yet'} ·{' '}
          <Link to={`${worldPath(world.id)}/s/${session.id}?tab=notes`}>Open its wrap-up</Link>
        </p>
      )}
      {session && !bits.length && <p className="small muted">Moments, quotes and the recap come from the session’s Wrap up. Write them there and they appear here.</p>}
      <ul className="story-bits">
        {bits.map((b) => {
          const done = used.has(b.key)
          const here = mine.has(b.key)
          return (
            <li key={b.key} className={done ? 'used' : ''}>
              <div className="story-bit-text">
                <span className="story-bit-kind muted">
                  {b.own && <Ico as={Lock} aria-label="From your own notes" />} {BIT_LABEL[b.kind]}
                </span>
                <span>
                  {b.kind === 'quote' ? `“${b.text}”` : b.text} {b.who && <span className="muted">{b.kind === 'quote' ? b.who : `(${b.who})`}</span>}
                </span>
              </div>
              {done ? (
                <button
                  type="button"
                  className="small ghost story-bit-used"
                  disabled={!here}
                  title={here ? 'In this chapter. Press to mark it not used (the words stay where you put them).' : 'Used in another chapter of this story'}
                  onClick={() => undrop(b)}
                >
                  <Ico as={Check} /> Used
                </button>
              ) : (
                <button type="button" className="small" onClick={() => drop(b)} aria-label={`Add to the chapter: ${b.text.slice(0, 60)}`}>
                  <Ico as={Plus} /> Add
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function FromPages({ world, chapter, entities, add }: { world: World; chapter: Entity; entities: Entity[]; add: (markdown: string, inline?: boolean) => void }) {
  const [q, setQ] = useState('')
  const typed = fold(q.trim())
  const named = pagesNamedIn(chapter.body, entities, 12)
  const pages = entities.filter((e) => e.type !== 'table')
  const found = typed ? pages.filter((e) => fold(e.name).includes(typed) || e.aliases?.some((a) => fold(a).includes(typed))).slice(0, 30) : named
  return (
    <div className="story-from">
      <label className="form">
        <span className="sr-only">Find a page</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a place, a person…" />
      </label>
      {!typed && <p className="small muted story-from-count">{named.length ? 'Named in this chapter' : 'Type a name to find its page. You can also type @ or [[ in the chapter itself.'}</p>}
      {typed && !found.length && <p className="small muted">No page by that name.</p>}
      <ul className="story-bits story-pages">
        {found.map((e) => (
          <li key={e.id}>
            <div className="story-bit-text">
              <Link to={pagePath(world.id, e.id)}>
                <PageIcon page={e} world={world} /> {e.name}
              </Link>
              {e.summary && <span className="small muted">{e.summary}</span>}
            </div>
            <button type="button" className="small" onClick={() => add(`[[${e.name}]]`, true)} aria-label={`Link ${e.name} in the chapter`}>
              <Ico as={LinkSimple} /> Link
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function FromPlayers({ world, story, chapters, waiting, nameOf, onRead, building }: { world: World; story: Entity; chapters: Entity[]; waiting: PageSuggestion[]; nameOf: (userId: string | undefined) => string; onRead: (s: PageSuggestion) => void; building: boolean }) {
  const theirs = chapters.filter((c) => c.storyBy)
  return (
    <div className="story-from">
      {waiting.length > 0 && (
        <ul className="story-bits">
          {waiting.map((s) => (
            <li key={s.id}>
              <div className="story-bit-text">
                <span className="story-bit-kind muted">Sent by {nameOf(s.userId)}</span>
                <span>{s.suggestion.name}</span>
              </div>
              <button type="button" className="small primary" onClick={() => onRead(s)}>
                Read it
              </button>
            </li>
          ))}
        </ul>
      )}
      {!waiting.length && (
        <p className="small muted">
          {story.storyOpen
            ? story.visibility === 'players'
              ? world.cloud?.enabled
                ? 'Nothing waiting. A player who has joined can open this story and press “Write a chapter”; it arrives here and in your Inbox.'
                : `Players can send chapters once this world is shared with them (World settings › ${building ? 'Readers' : 'Players'} and sharing).`
              : 'Players can’t open this story yet, so they can’t write for it: tick “Players can open this story” in About.'
            : 'Players can’t send chapters for this story. Tick “Players can send in chapters” in About to let them.'}
        </p>
      )}
      {theirs.length > 0 && (
        <p className="small muted story-from-count">
          {theirs.length} chapter{theirs.length === 1 ? '' : 's'} by players: {theirs.filter((c) => !c.storyAside).length} in the story, {theirs.filter((c) => c.storyAside).length} beside it.
        </p>
      )}
    </div>
  )
}
