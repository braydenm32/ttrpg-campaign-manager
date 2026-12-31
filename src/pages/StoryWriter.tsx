import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { NothingHere } from '../NothingHere'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookOpen, Books, ArrowsOut, BookmarksSimple, DotsSixVertical, DotsThreeOutline, DownloadSimple, Eye, GearSix, Lock, PenNib, Plus, Printer, Trash, UsersThree } from '@phosphor-icons/react'
import { BookMenu } from '../bookMenu'
import { useWords } from '../building'
import type { PageSuggestion } from '../cloud/players'
import { Empty, Skeleton, useMenu } from '../components'
import { db, keepVersion, type Entity, type World } from '../db'
import type { Inserter } from '../editor/FormattedEditor'
import { Help } from '../help'
import { HistoryButton } from '../History'
import { useAssetUrl, useFromAddress, useStoryPages, useVisibleEntities, useWorld } from '../hooks'
import { Ico } from '../icons'
import { Markdown } from '../Markdown'
import { storyPath, worldPath } from '../paths'
import { MySuggestions, ReviewSuggestion } from '../players/Suggestions'
import { SecretNamesWarning } from '../SecretNamesWarning'
import { useInbox } from '../Sidebar'
import { bookTitle, chaptersOf, chapterTitle, countWords, inBook, isChapter, isPart, isStory, onlyChapters, partLabel, pieceStory, placesOf, storyNote, wordsLabel, type Place } from '../story'
import { addChapter, addPart, authorOf, deleteChapter, patchPage, setAside, shiftChapter } from '../storyActions'
import { useChapterDrag } from '../storyDrag'
import type { Margin } from '../editor/margin'
import type { Picked } from '../storyComments'
import { StoryPanel, type PanelTab } from '../storyPanel'
import { AboutStory, CheckButton, WriteChapterButton } from '../storyTools'
import { TextEditor } from '../TextEditor'
import { useCampaigns, useWorldSessions } from '../threads'
import { markSaved, saveFailed, SavedMark, toast } from '../undo'
import { useViewMode } from '../viewMode'
import '../story.css'

/**
 * One story. For its writer (the GM, in their own world) it is the writing screen: the chapters
 * down one side, the chapter in hand in the middle, and what it can draw on beside it. For anyone
 * else (players, readers of the wiki, the GM looking as a player or pressing Read) it is the book
 * to read: only what is Public, with private passages left out.
 */
export default function StoryScreen() {
  const { worldId, world } = useWorld()
  const { storyId = '' } = useParams()
  const [params] = useSearchParams()
  const { isGM } = useViewMode()
  const stored = useFromAddress('entities', storyId)
  const pages = useStoryPages(worldId)
  if (stored === undefined || pages === undefined || !world) return <Skeleton />
  const story = pages.find((p) => p.id === stored?.id && isStory(p))
  if (!story) return <NothingHere what="story" />
  const writer = isGM && !world.shared
  return writer && params.get('read') !== '1' ? <Writer world={world} story={story} pages={pages} /> : <Reader world={world} story={story} pages={pages} writer={writer} />
}

// ---------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------

function Writer({ world, story, pages }: { world: World; story: Entity; pages: Entity[] }) {
  const worldId = world.id
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const entities = useVisibleEntities(worldId)
  const sessions = useWorldSessions(worldId)
  const campaigns = useCampaigns(worldId)
  const inbox = useInbox()
  const chapters = chaptersOf(story.id, pages)
  const book = inBook(chapters)
  const aside = chapters.filter((c) => c.storyAside)
  const current = chapters.find((c) => c.id === params.get('ch')) ?? book[0] ?? aside[0]
  const [about, setAbout] = useState(params.get('new') === '1')
  const [reading, setReading] = useState<PageSuggestion>()
  // On a phone About, Check and Export wait behind ⋯, so the writing starts higher (HISTORY-19).
  const [more, setMore] = useState(false)
  const waiting = inbox.suggestions.filter((s) => pieceStory(s.suggestion) === story.id)
  const total = book.reduce((n, c) => n + countWords(c.body), 0)
  const places = placesOf(book)
  // The chapter in hand takes words from the panel beside it through this.
  const adder = useRef<((markdown: string, inline?: boolean) => void) | null>(null)
  const open = (id: string) => setParams({ ch: id }, { replace: true })
  const add = async (part = false) => {
    try {
      open((await (part ? addPart(story, pages) : addChapter(story, pages))).id)
    } catch (err) {
      saveFailed(part ? 'the new part' : 'the new chapter', err)
    }
  }
  const numbered = onlyChapters(book).map((chapter, i) => ({ n: i + 1, chapter }))

  // Comments in the margin: the tab beside the chapter, the comment open, words waiting for a comment,
  // and which comments' words the text still holds (told by the editor).
  const [tab, setTab] = useState<PanelTab>()
  const [found, setFound] = useState<string[] | null>(null)
  const [active, setActive] = useState<string>()
  const [pending, setPending] = useState<Picked>()
  const showWords = useRef<((id: string) => boolean) | null>(null)
  // Another chapter opened: the comment open and any words waiting were the last chapter's.
  const currentId = current?.id
  const [commentsFor, setCommentsFor] = useState(currentId)
  if (commentsFor !== currentId) {
    setCommentsFor(currentId)
    setActive(undefined)
    setPending(undefined)
  }
  const comments = current ? (storyNote(world, current.id).comments ?? []) : []
  const margin: Margin = {
    notes: comments.filter((c) => !c.done).map((c) => ({ id: c.id, quote: c.quote, nth: c.nth, active: c.id === active })),
    onAdd: (at) => {
      setPending(at)
      setActive(undefined)
      setTab('comments')
    },
    onFound: setFound,
    onOpen: (id) => {
      setActive(id)
      setTab('comments')
    },
    show: showWords,
  }
  return (
    <div className="page story-screen story-writer-page">
      <header className="page-header story-top">
        <div>
          <Link className="small story-back" to={storyPath(worldId)}>
            <Ico as={ArrowLeft} /> Stories
          </Link>
          <h1>
            <Ico as={PenNib} /> {story.name || 'Untitled story'} <Help topic="storyWriter" />
          </h1>
          {story.summary && <p className="muted story-line">{story.summary}</p>}
        </div>
        <div className="row wrap story-tools">
          <Link className="button" to={`${storyPath(worldId, story.id)}?read=1${current ? `&ch=${current.id}` : ''}`}>
            <Ico as={BookOpen} /> Read
          </Link>
          <button type="button" className="story-more" aria-label="More for this story" aria-expanded={more} onClick={() => setMore(!more)}>
            <Ico as={DotsThreeOutline} />
          </button>
          <span className={`row wrap story-extra ${more ? 'open' : ''}`}>
          <button onClick={() => setAbout(true)}>
            <Ico as={GearSix} /> About
          </button>
          <CheckButton world={world} story={story} chapters={numbered} current={current} entities={entities} sessions={sessions} />
          <BookMenu world={world} story={story} chapters={chapters} writer>
            <Ico as={DownloadSimple} /> Export
          </BookMenu>
          </span>
        </div>
      </header>
      <div className="story-writer">
        <ChapterList
          story={story}
          book={book}
          places={places}
          aside={aside}
          current={current}
          total={total}
          waiting={waiting.length}
          onOpen={open}
          onAdd={add}
        />
        <section className="card story-desk" aria-label="The chapter">
          {current ? (
            <ChapterEditor
              key={current.id}
              world={world}
              story={story}
              pages={pages}
              chapter={current}
              place={places.get(current.id)}
              index={book.indexOf(current)}
              size={book.length}
              last={numbered.length}
              entities={entities}
              margin={margin}
              session={sessions.find((s) => s.id === storyNote(world, current.id).session)}
              adder={adder}
              onGone={() => navigate(storyPath(worldId, story.id), { replace: true })}
            />
          ) : (
            <div className="calm-note">
              <p>This story has no chapters yet.</p>
              <button className="primary" onClick={() => add()}>
                <Ico as={Plus} /> Add the first chapter
              </button>
            </div>
          )}
        </section>
        <StoryPanel
          world={world}
          story={story}
          chapter={current}
          chapters={chapters}
          sessions={sessions}
          campaigns={campaigns}
          entities={entities}
          waiting={waiting}
          nameOf={inbox.nameOf}
          onRead={setReading}
          add={(markdown, inline) => adder.current?.(markdown, inline)}
          tab={tab}
          onTab={setTab}
          comments={{ found, active, pending, onActive: setActive, onShow: (id) => showWords.current?.(id) ?? false, onPendingDone: () => setPending(undefined) }}
        />
      </div>
      {about && (
        <AboutStory
          world={world}
          story={story}
          pages={pages}
          onClose={() => {
            setAbout(false)
            if (params.get('new')) setParams(current ? { ch: current.id } : {}, { replace: true })
          }}
          onCancel={async () => {
            setAbout(false)
            // “+ New story” left without a word: the empty story and its empty first chapter go again, so nothing is left behind.
            const untouched = story.name === 'Untitled story' && !story.summary.trim() && !story.imageId && chapters.every((c) => !c.name.trim() && !c.body.trim())
            if (params.get('new') && untouched) {
              navigate(storyPath(worldId), { replace: true })
              await db.entities.bulkDelete([story.id, ...chapters.map((c) => c.id)])
              return
            }
            if (params.get('new')) setParams(current ? { ch: current.id } : {}, { replace: true })
          }}
        />
      )}
      {reading && <ReviewSuggestion world={world} suggestion={reading} player={inbox.nameOf(reading.userId)} onClose={() => setReading(undefined)} onDone={inbox.reload} />}
    </div>
  )
}

/** The chapters of the book in order, the ones kept beside it, and the story's running total. */
function ChapterList({
  story,
  book,
  places,
  aside,
  current,
  total,
  waiting,
  onOpen,
  onAdd,
}: {
  story: Entity
  book: Entity[]
  places: Map<string, Place>
  aside: Entity[]
  current: Entity | undefined
  total: number
  waiting: number
  onOpen: (id: string) => void
  onAdd: (part?: boolean) => void
}) {
  const words = useWords()
  // Folded away on a phone, where the chapter itself needs the room.
  const [open, setOpen] = useState(() => typeof window === 'undefined' || !window.matchMedia('(max-width: 800px)').matches)
  const chapters = onlyChapters(book).length
  const drag = useChapterDrag(story, book, (c) => bookTitle(c, places.get(c.id)))
  /** The grip a finger drags a chapter by (a mouse can take the row anywhere). */
  const grip = (c: Entity) => !c.storyAside && book.length > 1 && (
    <span className="chapter-grip" data-chapter-grip aria-hidden="true" title="Drag to move it in the book">
      <Ico as={DotsSixVertical} />
    </span>
  )
  const row = (c: Entity, n: number) =>
    isPart(c) ? (
      <li key={c.id} {...drag.row(c, 'part-row')}>
        {grip(c)}
        <button type="button" className={`chapter-link part-link ${c.id === current?.id ? 'on' : ''}`} aria-current={c.id === current?.id ? 'true' : undefined} onClick={() => onOpen(c.id)}>
          <span className="chapter-name">
            <span className="part-label">{partLabel(places.get(c.id)?.part ?? 1)}</span>
            {c.name.trim() && <span className="part-name">{c.name.trim()}</span>}
          </span>
          <span className="chapter-words muted small">{c.visibility === 'gm' && story.visibility === 'players' && <Ico as={Lock} aria-label={words.hidden} />}</span>
        </button>
      </li>
    ) : (
    <li key={c.id} {...drag.row(c, '')}>
      {grip(c)}
      <button type="button" className={`chapter-link ${c.id === current?.id ? 'on' : ''}`} aria-current={c.id === current?.id ? 'true' : undefined} onClick={() => onOpen(c.id)}>
        <span className="chapter-name">
          {n ? `${n}. ` : ''}
          {c.name.trim() || <span className="muted">{n ? 'Untitled' : 'Untitled chapter'}</span>}
          {c.storyBy && <span className="story-by-tag" title={`Written by ${c.storyBy}`}> · {c.storyBy}</span>}
        </span>
        <span className="chapter-words muted small">
          {c.visibility === 'gm' && story.visibility === 'players' && <Ico as={Lock} aria-label={words.hidden} />} {countWords(c.body).toLocaleString('en')}
        </span>
      </button>
    </li>
    )
  return (
    <nav className="card story-chapters" aria-label="Chapters">
      <button type="button" className="ghost story-chapters-fold" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <h2>Chapters</h2>
        <span className="muted small story-chapters-count">
          {chapters} · {wordsLabel(total)} {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <>
          <ol className={`chapter-list ${book.length > 1 ? 'can-drag' : ''} ${drag.id ? 'dragging' : ''}`} {...drag.list}>{book.map((c) => row(c, places.get(c.id)?.n ?? 0))}</ol>
          <span className="row chapter-adds">
            <button type="button" className="ghost chapter-add" onClick={() => onAdd()}>
              <Ico as={Plus} /> Chapter
            </button>
            <button type="button" className="ghost chapter-add" onClick={() => onAdd(true)} title="Start a part of the book: the chapters after it are in it">
              <Ico as={Books} /> Part
            </button>
          </span>
          {aside.length > 0 && (
            <>
              <h3 className="chapter-aside-head">
                Beside the story <Help topic="storyAside" />
              </h3>
              <ul className="chapter-list">{aside.map((c) => row(c, 0))}</ul>
            </>
          )}
          {waiting > 0 && (
            <p className="small story-waiting">
              <Ico as={UsersThree} /> {waiting} from players to read (see Players, beside the chapter)
            </p>
          )}
          <p className="muted small chapter-total">
            {wordsLabel(total)} in {chapters} chapter{chapters === 1 ? '' : 's'}.{' '}
            {story.visibility === 'gm' ? `${words.hidden}: only you can open this story.` : `${words.shown === 'Public' ? 'Public' : 'Players can open it'}: they read the chapters without a lock.`}
          </p>
        </>
      )}
    </nav>
  )
}

/** How long typing rests before the chapter is saved. */
const SAVE_AFTER = 700
/** While writing, an earlier version is kept this often (and when the chapter is opened), for History. */
const VERSION_EVERY = 10 * 60_000


/** What was typed into a chapter as the tab went (src/pages/StoryWriter.tsx), kept on this device until it is saved. */
const chapterDraftKey = (id: string) => `codex.chapterDraft.${id}`
function keepChapterDraft(id: string, d: { name: string; body: string }) {
  try {
    localStorage.setItem(chapterDraftKey(id), JSON.stringify({ ...d, at: Date.now() }))
  } catch {
    // Storage full or blocked: the save to the database is still tried.
  }
}
function readChapterDraft(id: string): { name: string; body: string; at: number } | null {
  try {
    const d = JSON.parse(localStorage.getItem(chapterDraftKey(id)) ?? 'null')
    return d && typeof d.name === 'string' && typeof d.body === 'string' && typeof d.at === 'number' ? d : null
  } catch {
    return null
  }
}
function dropChapterDraft(id: string) {
  try {
    localStorage.removeItem(chapterDraftKey(id))
  } catch {
    // (nothing kept anyway)
  }
}

function ChapterEditor({
  world,
  story,
  pages,
  chapter,
  place,
  index,
  size,
  last,
  entities,
  margin,
  session,
  adder,
  onGone,
}: {
  world: World
  story: Entity
  pages: Entity[]
  chapter: Entity
  /** Its number in the book (and its part's); none when it sits beside the story. */
  place: Place | undefined
  /** Where it is among the pages of the book (parts too), and how many there are: for moving it. -1 beside the story. */
  index: number
  size: number
  /** How many chapters the book has. */
  last: number
  entities: Entity[]
  margin: Margin
  session: { id: string; number: number; title: string } | undefined
  adder: RefObject<((markdown: string, inline?: boolean) => void) | null>
  onGone: () => void
}) {
  const words = useWords()
  const menu = useMenu()
  // Typing kept on the device as the tab closed or reloaded (the save to the database can't finish
  // then): brought back here, and saved, unless the chapter was changed since somewhere else.
  const [left] = useState(() => {
    const d = readChapterDraft(chapter.id)
    return d && d.at > chapter.updatedAt && (d.name !== chapter.name || d.body !== chapter.body) ? d : null
  })
  const [name, setName] = useState(left?.name ?? chapter.name)
  const [body, setBody] = useState(left?.body ?? chapter.body)
  const latest = useRef({ name: left?.name ?? chapter.name, body: left?.body ?? chapter.body })
  const dirty = useRef(!!left)
  // One older than the chapter as it is now (it was changed since, somewhere else) isn't wanted.
  useEffect(() => {
    if (!left) dropChapterDraft(chapter.id)
  }, [left, chapter.id])
  const keptAt = useRef(0)
  const inserter = useRef<Inserter | null>(null)
  const openFull = useRef<(() => void) | null>(null)

  const save = useCallback(async () => {
    if (!dirty.current) return
    dirty.current = false
    const { name: nextName, body: nextBody } = latest.current
    try {
      const now = await db.entities.get(chapter.id)
      // Deleted meanwhile (here or on another device): nothing to save into.
      if (!now) return
      if (now.name === nextName && now.body === nextBody) return void (dirty.current || dropChapterDraft(chapter.id))
      if (Date.now() - keptAt.current > VERSION_EVERY) {
        await keepVersion(now, 'edit')
        keptAt.current = Date.now()
      }
      await db.entities.update(chapter.id, { name: nextName, body: nextBody, updatedAt: Date.now() })
      if (!dirty.current) dropChapterDraft(chapter.id)
      markSaved()
    } catch (err) {
      dirty.current = true
      saveFailed('this chapter', err)
    }
  }, [chapter.id])

  const change = (patch: { name?: string; body?: string }) => {
    latest.current = { ...latest.current, ...patch }
    dirty.current = true
    if (patch.name !== undefined) setName(patch.name)
    if (patch.body !== undefined) setBody(patch.body)
  }

  // Saved a moment after the typing stops, when the tab is hidden, and on the way out.
  useEffect(() => {
    const t = setTimeout(save, SAVE_AFTER)
    return () => clearTimeout(t)
  }, [name, body, save])
  useEffect(() => {
    const now = () => {
      // Kept on the device at once, for a tab closing before the save below finishes.
      if (dirty.current) keepChapterDraft(chapter.id, latest.current)
      void save()
    }
    const hidden = () => document.visibilityState === 'hidden' && now()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', now)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', now)
      now()
    }
  }, [save, chapter.id])

  // Changed somewhere else (another device, an earlier version brought back): follow it, unless there is typing still to save.
  useEffect(() => {
    if (dirty.current) return
    if (chapter.name === latest.current.name && chapter.body === latest.current.body) return
    latest.current = { name: chapter.name, body: chapter.body }
    setName(chapter.name)
    setBody(chapter.body)
  }, [chapter.name, chapter.body])

  // Words from the panel: where the caret is when the formatted text can take them, else at the end.
  useEffect(() => {
    adder.current = (markdown, inline) => {
      if (inserter.current?.(markdown, inline)) return
      const now = latest.current.body
      change({ body: inline ? `${now}${now && !/\s$/.test(now) ? ' ' : ''}${markdown}` : `${now.trim() ? `${now.replace(/\s+$/, '')}\n\n` : ''}${markdown}\n` })
      toast(inline ? 'Added at the end of the chapter.' : 'Dropped in at the end of the chapter. It’s yours to rewrite.')
    }
    return () => {
      adder.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adder])

  const part = isPart(chapter)
  const n = place?.n ?? 0
  const title = bookTitle({ name, storyPart: chapter.storyPart }, place)
  const shown = chapter.visibility === 'players'
  const toggleShown = async () => {
    await save()
    await patchPage(chapter.id, { visibility: shown ? 'gm' : 'players' })
    if (!shown && story.visibility === 'gm')
      toast(`This chapter is ${words.shown === 'Public' ? 'Public' : 'for players'} now, but the story itself is still ${words.hidden}, so nobody can open it yet.`, () => patchPage(story.id, { visibility: 'players' }), `Open the story too`)
  }
  const act = (run: () => unknown) => async () => {
    menu.setOpen(false)
    await save()
    await run()
  }
  return (
    <>
      <div className="chapter-head">
        {part && (
          <h2 className="part-kicker">
            {partLabel(place?.part ?? 1)} <Help topic="storyParts" />
          </h2>
        )}
        <div className="chapter-title-row">
        <input
          className="chapter-title"
          aria-label={part ? 'Name of the part' : 'Chapter title'}
          value={name}
          placeholder={part ? 'Name of this part (or leave it as a number)' : n ? `Chapter ${n}` : 'Chapter title'}
          maxLength={160}
          onChange={(e) => change({ name: e.target.value })}
        />
        {/* (on a phone the same button stands here, beside the title, not under the edge of the screen: HISTORY-19) */}
        <button type="button" className="ghost chapter-full" aria-label="Write full screen" title="Write full screen" onClick={() => openFull.current?.()}>
          <Ico as={ArrowsOut} />
        </button>
        </div>
        <div className="row wrap chapter-meta">
          <span className="muted small">
            {part ? 'A part of the book' : n ? `Chapter ${n} of ${last}` : 'Beside the story'} · {wordsLabel(countWords(body))}
          </span>
          <SavedMark />
          {chapter.storyBy && (
            <span className="story-by" title="A player wrote this chapter">
              <Ico as={UsersThree} /> Written by {chapter.storyBy}
            </span>
          )}
          {session && (
            <Link className="story-chip" to={`${worldPath(world.id)}/s/${session.id}?tab=notes`} title="The session this chapter draws on">
              From session {session.number}
            </Link>
          )}
          <span className="grow" />
          {chapter.storyAside && (
            <button type="button" className="small primary" onClick={act(() => setAside(story, pages, chapter, false))}>
              <Ico as={Plus} /> Add to the story
            </button>
          )}
          <span className="row chapter-acts">
            <button type="button" className={`small vis-toggle ${shown ? 'players' : 'gm'}`} onClick={toggleShown} title={shown ? `${words.shown}. Press to make it ${(words.building ? 'private' : 'GM only')}.` : `${words.hidden}. Press to let ${words.them} read it.`}>
              <Ico as={shown ? Eye : Lock} /> {shown ? words.shown : words.hidden}
            </button>
            <HistoryButton entity={chapter} />
            <span className="menu-wrap" {...menu.wrapProps}>
              <button type="button" className="small ghost" aria-label="More for this chapter" {...menu.buttonProps}>
                <Ico as={DotsThreeOutline} />
              </button>
              {menu.open && (
                <span className="menu" {...menu.menuProps}>
                  {index > 0 && (
                    <button role="menuitem" onClick={act(() => shiftChapter(story, chapter.id, -1))}>
                      <Ico as={ArrowUp} /> Move earlier
                    </button>
                  )}
                  {index >= 0 && index < size - 1 && (
                    <button role="menuitem" onClick={act(() => shiftChapter(story, chapter.id, 1))}>
                      <Ico as={ArrowDown} /> Move later
                    </button>
                  )}
                  {!chapter.storyAside && !part && (
                    <button role="menuitem" onClick={act(() => setAside(story, pages, chapter, true))}>
                      <Ico as={BookmarksSimple} /> Keep beside the story
                    </button>
                  )}
                  <button
                    role="menuitem"
                    onClick={act(async () => {
                      await deleteChapter(chapter, title)
                      onGone()
                    })}
                  >
                    <Ico as={Trash} /> {part ? 'Delete this part (its chapters stay)' : 'Delete this chapter'}
                  </button>
                </span>
              )}
            </span>
          </span>
        </div>
      </div>
      {part && <p className="small muted part-note">The chapters after this, up to the next part, are in it. Words here (an opening line, a verse, a map) go on the part’s own page, before its first chapter. Most parts have none.</p>}
      <TextEditor
        worldId={world.id}
        value={body}
        onChange={(v) => change({ body: v })}
        label={part ? 'Part' : 'Chapter'}
        rows={part ? 6 : 20}
        placeholder={part ? 'Nothing, or a few lines for the part’s page.' : 'Start writing. Type @ or [[ to link a place or a person.'}
        preview={entities}
        everyHeading
        inserter={inserter}
        margin={margin}
        openFull={openFull}
      />
      <SecretNamesWarning worldId={world.id} texts={[body]} show={shown && story.visibility === 'players'} />
    </>
  )
}

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

function Reader({ world, story, pages, writer }: { world: World; story: Entity; pages: Entity[]; writer: boolean }) {
  const worldId = world.id
  const [params] = useSearchParams()
  const entities = useVisibleEntities(worldId)
  const chapters = chaptersOf(story.id, pages).filter(isChapter)
  const book = inBook(chapters)
  const aside = chapters.filter((c) => c.storyAside)
  const wanted = params.get('ch')
  const current = chapters.find((c) => c.id === wanted || c.id.replace(/@.*$/, '') === wanted?.replace(/@.*$/, '')) ?? book[0] ?? aside[0]
  const at = current ? book.indexOf(current) : -1
  const places = placesOf(book)
  const titleOf = (c: Entity) => bookTitle(c, places.get(c.id))
  const author = authorOf(story)
  const link = (c: Entity) => `${storyPath(worldId, story.id)}?${writer ? 'read=1&' : ''}ch=${c.id}`
  const gmStoryId = story.id.replace(/@m[0-9a-f]{8}$/, '')
  const cover = useAssetUrl(story.imageId)
  // Another chapter (the button at the foot, or Contents on a phone) starts at its top, not wherever the last one was left.
  const sheet = useRef<HTMLElement>(null)
  const readingId = useRef(current?.id)
  useEffect(() => {
    if (readingId.current === current?.id) return
    const first = readingId.current === undefined
    readingId.current = current?.id
    const top = sheet.current?.getBoundingClientRect().top ?? 0
    if (!first && (top < 0 || top > window.innerHeight * 0.6)) sheet.current?.scrollIntoView({ block: 'start' })
  }, [current?.id])
  // ← and → turn the chapters, as the buttons at the foot do (HISTORY-5): not while typing, in a menu, or over something that uses the arrows itself.
  const navigate = useNavigate()
  const turn = (by: -1 | 1) => (at >= 0 && book[at + by] ? link(book[at + by]) : undefined)
  const [before, after] = [turn(-1), turn(1)]
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const to = e.key === 'ArrowLeft' ? before : e.key === 'ArrowRight' ? after : undefined
      const on = e.target as HTMLElement | null
      if (!to || on?.closest?.('input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"], audio, video, .menu-wrap') || document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      e.preventDefault()
      navigate(to, { replace: true })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [navigate, before, after])
  const words = useWords()
  const lock = (c: Entity) => writer && c.visibility === 'gm' && <Ico as={Lock} aria-label={words.hidden} />
  return (
    <div className="page story-screen story-reader">
      <header className="page-header story-top">
        <div>
          <Link className="small story-back" to={writer ? storyPath(worldId, story.id, current?.id) : storyPath(worldId)}>
            <Ico as={ArrowLeft} /> {writer ? 'Back to writing' : 'Stories'}
          </Link>
          <h1>
            <Ico as={BookOpen} /> {story.name || 'Untitled story'} <Help topic="storiesRead" />
          </h1>
          {story.summary && <p className="muted story-line">{story.summary}</p>}
          {author && <p className="muted small">by {author}</p>}
        </div>
        <div className="row wrap story-tools">
          <WriteChapterButton world={world} story={story} />
          {book.length > 0 && (
            <BookMenu world={world} story={story} chapters={chapters} writer={writer}>
              <Ico as={Printer} /> Take it with you
            </BookMenu>
          )}
        </div>
      </header>
      {writer && (
        <p className="notice small">
          The story as a book, to read it through: private passages are left out. A chapter with a lock is still {(words.building ? 'private' : 'GM only')}, so only you can read it. To see exactly what {words.them} get, switch “Viewing as” to {words.building ? 'A reader' : 'Player'}.
        </p>
      )}
      {world.shared?.memberOf && <MySuggestions world={world} entities={entities} story={gmStoryId} />}
      {!chapters.length ? (
        <Empty>{writer ? 'No chapter of this story is marked for readers yet.' : 'No chapters to read yet.'}</Empty>
      ) : (
        <div className="story-read">
          <nav className="card story-contents" aria-label="Contents">
            <h2>Contents</h2>
            {cover && <img className="story-cover-small" src={cover} alt="" />}
            <ol className="chapter-list">
              {book.map((c) => {
                const place = places.get(c.id)
                return isPart(c) ? (
                  <li key={c.id} className="part-row">
                    <Link className={`chapter-link part-link ${c.id === current?.id ? 'on' : ''}`} aria-current={c.id === current?.id ? 'true' : undefined} to={link(c)} replace>
                      <span className="chapter-name">
                        <span className="part-label">{partLabel(place?.part ?? 1)}</span>
                        {c.name.trim() && <span className="part-name">{c.name.trim()}</span>} {lock(c)}
                      </span>
                    </Link>
                  </li>
                ) : (
                  <li key={c.id}>
                    <Link className={`chapter-link ${c.id === current?.id ? 'on' : ''}`} aria-current={c.id === current?.id ? 'true' : undefined} to={link(c)} replace>
                      <span className="chapter-name">
                        {place?.n}. {chapterTitle(c, place?.n ?? 1)}
                        {c.storyBy && <span className="story-by-tag"> · {c.storyBy}</span>} {lock(c)}
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ol>
            {aside.length > 0 && (
              <>
                <h3 className="chapter-aside-head">Beside the story</h3>
                <ul className="chapter-list">
                  {aside.map((c) => (
                    <li key={c.id}>
                      <Link className={`chapter-link ${c.id === current?.id ? 'on' : ''}`} aria-current={c.id === current?.id ? 'true' : undefined} to={link(c)} replace>
                        <span className="chapter-name">
                          {chapterTitle(c, 1)}
                          {c.storyBy && <span className="story-by-tag"> · {c.storyBy}</span>} {lock(c)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </nav>
          {current && (
            <article ref={sheet} className={`card story-chapter ${isPart(current) ? 'story-part' : ''}`} aria-label={at >= 0 ? titleOf(current) : chapterTitle(current, 1)}>
              <p className="muted small story-chapter-n">{at < 0 ? 'Beside the story' : isPart(current) ? partLabel(places.get(current.id)?.part ?? 1) : `Chapter ${places.get(current.id)?.n}`}</p>
              <h2>{at < 0 ? chapterTitle(current, 1) : isPart(current) ? current.name.trim() || partLabel(places.get(current.id)?.part ?? 1) : titleOf(current)}</h2>
              {current.storyBy && (
                <p className="story-by">
                  <Ico as={UsersThree} /> Written by {current.storyBy}
                </p>
              )}
              <div className="story-prose">
                {current.body.trim() ? <Markdown text={current.body} entities={entities} worldId={worldId} showSecrets={false} allHeadings playerWritten={!!current.storyBy} /> : isPart(current) ? null : <p className="muted">Nothing written here yet.</p>}
              </div>
              <div className="row spread story-turn">
                {at > 0 ? (
                  <Link className="button" to={link(book[at - 1])} replace>
                    <Ico as={ArrowLeft} /> {titleOf(book[at - 1])}
                  </Link>
                ) : (
                  <span />
                )}
                {at >= 0 && at < book.length - 1 && (
                  <Link className="button primary" to={link(book[at + 1])} replace>
                    {titleOf(book[at + 1])} <Ico as={ArrowRight} />
                  </Link>
                )}
              </div>
            </article>
          )}
        </div>
      )}
    </div>
  )
}
