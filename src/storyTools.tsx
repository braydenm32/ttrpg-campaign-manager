import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DownloadSimple, Images, MagnifyingGlass, PencilSimpleLine, UploadSimple } from '@phosphor-icons/react'
import { useAiHidden } from './ai/hidden'
import { OpenedNote, OpenInChat, type Opened } from './ai/OpenInChat'
import { pageText, sessionText } from './ai/worldText'
import { useWords } from './building'
import { cloudErrorMessage } from './cloud/client'
import { suggestPage } from './cloud/players'
import { Modal, useMenu } from './components'
import type { Entity, Session, World } from './db'
import { Help } from './help'
import { saveFileAsAsset, useAssetUrl, useVisibleEntities } from './hooks'
import { Ico } from './icons'
import { ImagePicker } from './ImagePicker'
import { storyPath, worldPath } from './paths'
import { tellMySuggestions } from './players/Suggestions'
import { checkPrompt, countWords, pagesNamedIn, pieceLine, STORY_FONTS, STORY_PAGES, storyNote, wordsLabel } from './story'
import { authorOf, deleteStory, patchPage, withAuthor } from './storyActions'
import { saveBook } from './storyFiles'
import { TextArea } from './stretch'
import { saveFailed, toast } from './undo'
import { inApp } from './saveFile'
import { canPrint } from './appKind'
import { PrintElsewhere } from './printButton'

/**
 * The story writer's side tools, each a small box of its own: about the story (its name, who reads
 * it, deleting it), taking it away as a file, checking it for things that don't agree, and (for a
 * player) writing a chapter to send to the GM.
 */

/** About this story: its title, the line under it, who wrote it, who can read it and whether players may send chapters. */
export function AboutStory({
  world,
  story,
  pages,
  onClose,
  onCancel = onClose,
}: {
  world: World
  story: Entity
  pages: Entity[]
  onClose: () => void
  /** Closed without Save (Cancel, Escape, a click outside): a story just started that nothing was given takes itself away here. */
  onCancel?: () => void
}) {
  const words = useWords()
  const navigate = useNavigate()
  const [name, setName] = useState(story.name)
  const [line, setLine] = useState(story.summary)
  const [author, setAuthor] = useState(authorOf(story))
  const [shown, setShown] = useState(story.visibility === 'players')
  const [open, setOpen] = useState(!!story.storyOpen)
  const [cover, setCover] = useState(story.imageId)
  const [font, setFont] = useState(story.storyFont ?? STORY_FONTS[0].id)
  const [size, setSize] = useState(story.storyPage ?? STORY_PAGES[0].id)
  const [picking, setPicking] = useState(false)
  const coverUrl = useAssetUrl(cover)
  const entities = useVisibleEntities(world.id)
  const [sure, setSure] = useState(false)
  const save = async () => {
    try {
      await patchPage(story.id, {
        name: name.trim() || 'Untitled story',
        summary: line.trim(),
        fields: withAuthor(story, author),
        visibility: shown ? 'players' : 'gm',
        storyOpen: open || undefined,
        imageId: cover,
        // The first of each list is what an unset story gets, so it isn't written down.
        storyFont: font === STORY_FONTS[0].id ? undefined : font,
        storyPage: size === STORY_PAGES[0].id ? undefined : size,
      })
      onClose()
    } catch (err) {
      saveFailed('the story', err)
    }
  }
  return (
    <Modal title="About this story" onClose={onCancel}>
      <form
        className="form about-story"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label>
          Title
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
        </label>
        <label>
          In one line
          <input value={line} onChange={(e) => setLine(e.target.value)} maxLength={300} placeholder="What a reader should know before the first page" />
        </label>
        <label>
          Written by
          <input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={120} placeholder="Your name, for the title page" />
        </label>
        <fieldset className="story-look">
          <legend>
            The book <Help topic="storyLook" keep />
          </legend>
          <div className="story-cover-pick">
            {coverUrl ? <img className="story-cover-thumb" src={coverUrl} alt="The cover" /> : <span className="story-cover-thumb empty">No cover</span>}
            <span className="row wrap">
              <label className="button small">
                <Ico as={UploadSimple} /> {cover ? 'Upload a new cover' : 'Upload a cover'}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (ev) => {
                    const f = ev.target.files?.[0]
                    ev.target.value = ''
                    if (!f) return
                    try {
                      setCover(await saveFileAsAsset(world.id, f, f.name, [name.trim() || 'Story', 'cover']))
                    } catch (err) {
                      saveFailed(`“${f.name}”`, err)
                    }
                  }}
                />
              </label>
              <button type="button" className="small" onClick={() => setPicking(true)}>
                <Ico as={Images} /> Use an existing picture
              </button>
              {cover && (
                <button type="button" className="small ghost" onClick={() => setCover(undefined)}>
                  No cover
                </button>
              )}
            </span>
          </div>
          <div className="grid-2">
            <label>
              Typeface
              <select value={font} onChange={(e) => setFont(e.target.value)}>
                {STORY_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Page size
              <select value={size} onChange={(e) => setSize(e.target.value)}>
                {STORY_PAGES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="small muted">For the Word file and the printed book. An ebook keeps the typeface; its reader picks the page.</p>
        </fieldset>
        {picking && <ImagePicker worldId={world.id} entities={entities} pageName={name} current={cover} onPick={(id) => setCover(id)} onClose={() => setPicking(false)} />}
        <label className="check">
          <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
          <span>
            {words.building ? 'Readers of your wiki can open this story' : 'Players can open this story'}
            <br />
            <span className="muted small">They read only the chapters you also mark “{words.shown}”. Private passages inside a chapter are never sent.</span>
          </span>
        </label>
        {/* A world with no game has no players to send chapters (WORLDBUILDING-2): kept as it is, not offered. */}
        {(!words.building || open) && (
        <label className="check">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
          <span>
            Players can send in chapters <Help topic="storyPlayers" keep />
            <br />
            <span className="muted small">
              A player who has joined writes a chapter and sends it to you. It arrives marked as theirs and sits beside the story until you add it in.
              {open && !shown ? ' They can only do that once the story itself can be opened: tick the box above too.' : ''}
            </span>
          </span>
        </label>
        )}
        <div className="row wrap">
          <button className="primary">Save</button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <span className="grow" />
          {sure ? (
            <>
              <button
                type="button"
                className="danger"
                onClick={async () => {
                  onClose()
                  navigate(storyPath(world.id))
                  await deleteStory(story, pages)
                }}
              >
                Yes, delete the story
              </button>
              <button type="button" className="ghost" onClick={() => setSure(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button type="button" className="ghost danger" onClick={() => setSure(true)}>
              Delete this story…
            </button>
          )}
        </div>
        {sure && <p className="small muted">The story and every chapter go to Recently deleted (World settings › Data and backups), where they can be restored.</p>}
      </form>
    </Modal>
  )
}

/** Export: the book as a Word file or an ebook, made here, or the print screen for a PDF. */
export function ExportMenu({ world, story, chapters }: { world: World; story: Entity; chapters: Entity[] }) {
  const menu = useMenu()
  const navigate = useNavigate()
  const save = async (kind: 'docx' | 'epub') => {
    menu.setOpen(false)
    try {
      const saved = await saveBook(kind, story, chapters)
      if (saved === undefined) return toast('There are no chapters in this story to export yet.')
      // Closed the desktop or phone app's save box without saving.
      if (!saved) return
      const look = inApp() ? '' : ' Look in your downloads.'
      toast(kind === 'docx' ? `Saved as a Word file.${look}` : `Saved as an ebook.${look}`)
    } catch (err) {
      console.warn('Export failed', err)
      toast(canPrint() ? 'That export didn’t work. Try again, or use PDF.' : 'That export didn’t work. Try again.')
    }
  }
  return (
    <span className="menu-wrap story-export" {...menu.wrapProps}>
      <button {...menu.buttonProps}>
        <Ico as={DownloadSimple} /> Export ▾
      </button>
      {menu.open && (
        <span className="menu" {...menu.menuProps}>
          <button role="menuitem" onClick={() => void save('docx')}>
            Word (.docx)
          </button>
          <button role="menuitem" onClick={() => void save('epub')}>
            Ebook (.epub)
          </button>
          {canPrint() ? (
            <button
              role="menuitem"
              onClick={() => {
                menu.setOpen(false)
                navigate(`${worldPath(world.id)}/print/b/${story.id}`)
              }}
            >
              PDF (print or save)
            </button>
          ) : (
            <PrintElsewhere short />
          )}
        </span>
      )}
    </span>
  )
}

/**
 * Check for inconsistencies: opens Claude or ChatGPT (or copies) with the story and the writer's own
 * notes on everything it names, asking only for what doesn't agree. Nothing here writes the story.
 */
export function CheckButton(props: { world: World; story: Entity; chapters: { n: number; chapter: Entity }[]; current?: Entity; entities: Entity[]; sessions: Session[] }) {
  const [open, setOpen] = useState(false)
  if (useAiHidden()) return null
  return (
    <>
      <button onClick={() => setOpen(true)} disabled={!props.chapters.length}>
        <Ico as={MagnifyingGlass} /> Check for inconsistencies
      </button>
      {open && <CheckStory {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

function CheckStory({ world, story, chapters, current, entities, sessions, onClose }: { world: World; story: Entity; chapters: { n: number; chapter: Entity }[]; current?: Entity; entities: Entity[]; sessions: Session[]; onClose: () => void }) {
  const one = chapters.find((c) => c.chapter.id === current?.id)
  const [whole, setWhole] = useState(!one)
  const [opened, setOpened] = useState<Opened>()
  const picked = whole || !one ? chapters : [one]
  const text = picked.map((c) => c.chapter.body).join('\n\n')
  const named = pagesNamedIn(text, entities)
  const drawn = [...new Set(picked.map((c) => storyNote(world, c.chapter.id).session).filter(Boolean))].flatMap((id) => sessions.filter((s) => s.id === id))
  const count = countWords(text)
  const prompt = () =>
    checkPrompt({
      world,
      story,
      chapters: picked,
      whole: picked.length === chapters.length,
      pages: named.map((e) => pageText(e, world, entities)),
      sessions: drawn.map((s) => sessionText(s, world)),
    })
  return (
    <Modal title="Check for inconsistencies" onClose={onClose}>
      <div className="check-story">
        <p className="small">
          Opens a new chat with your story and your own notes on everything it names, and asks one thing: where do they not agree? Names, who is alive, who was where, dates, what someone knows. It lists what it finds for you to fix here. It doesn’t write or rewrite anything.{' '}
          <Help topic="storyCheck" keep />
        </p>
        {one && chapters.length > 1 && (
          <div className="segmented" role="group" aria-label="What to check">
            <button type="button" className={!whole ? 'on' : ''} aria-pressed={!whole} onClick={() => setWhole(false)}>
              This chapter
            </button>
            <button type="button" className={whole ? 'on' : ''} aria-pressed={whole} onClick={() => setWhole(true)}>
              The whole story
            </button>
          </div>
        )}
        <p className="small muted">
          Goes with it: {wordsLabel(count)} of story
          {named.length ? `, your notes on ${named.length} page${named.length === 1 ? '' : 's'} it names (${named.slice(0, 4).map((e) => e.name).join(', ')}${named.length > 4 ? '…' : ''})` : ', and no world pages (it names none yet)'}
          {drawn.length ? `, and session${drawn.length === 1 ? '' : 's'} ${drawn.map((s) => `#${s.number}`).join(', ')}` : ''}. Your private notes are included, so it can check against them.
        </p>
        <div className="row wrap">
          <OpenInChat text={prompt} onOpened={setOpened} disabled={!count} />
        </div>
        {!count && <p className="small muted">Write something first: there is nothing to check yet.</p>}
        {opened && <OpenedNote opened={opened} back="read what it found and fix the story here yourself" />}
      </div>
    </Modal>
  )
}

/** For a player who has joined: write a chapter for this story and send it to the GM. */
export function WriteChapterButton({ world, story }: { world: World; story: Entity }) {
  const [open, setOpen] = useState(false)
  const cloudId = world.shared?.memberOf
  if (!cloudId || !story.storyOpen) return null
  return (
    <>
      <button className="primary" onClick={() => setOpen(true)}>
        <Ico as={PencilSimpleLine} /> Write a chapter
      </button>
      {open && <WriteChapter cloudId={cloudId} story={story} onClose={() => setOpen(false)} />}
    </>
  )
}

const DRAFT = (storyId: string) => `atlas.storyDraft.${storyId}`
function readDraft(storyId: string): { name: string; body: string } {
  try {
    const v = JSON.parse(localStorage.getItem(DRAFT(storyId)) ?? 'null') as { name?: unknown; body?: unknown } | null
    return { name: typeof v?.name === 'string' ? v.name : '', body: typeof v?.body === 'string' ? v.body : '' }
  } catch {
    return { name: '', body: '' }
  }
}

function WriteChapter({ cloudId, story, onClose }: { cloudId: string; story: Entity; onClose: () => void }) {
  // What's typed is kept on this device until it's sent, so closing the box by accident loses nothing.
  const [page, setPage] = useState(() => readDraft(story.id))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch: Partial<typeof page>) =>
    setPage((p) => {
      const next = { ...p, ...patch }
      try {
        localStorage.setItem(DRAFT(story.id), JSON.stringify(next))
      } catch {
        // Storage blocked: the draft lasts while the box is open.
      }
      return next
    })
  return (
    <Modal title={`A chapter for ${story.name || 'this story'}`} onClose={onClose}>
      <form
        className="form suggest-form write-chapter"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError('')
          try {
            await suggestPage(cloudId, '', { name: page.name.trim(), summary: pieceLine(story.id), body: page.body })
            try {
              localStorage.removeItem(DRAFT(story.id))
            } catch {
              // Nothing to clear.
            }
            tellMySuggestions()
            toast('Sent to your GM. It joins the story if they take it.')
            onClose()
          } catch (err) {
            setError(cloudErrorMessage(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <p className="muted small">
          Tell part of the story your way: a scene from your character’s side, a letter, what happened while the others were away. Only your GM sees it until they take it, and it goes in under your name.{' '}
          <Help topic="storyWrite" keep />
        </p>
        <label>
          Chapter title
          <input value={page.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} required autoFocus />
        </label>
        <label>
          Your chapter
          <TextArea rows={14} value={page.body} onChange={(e) => set({ body: e.target.value })} maxLength={50000} box="story-chapter" />
        </label>
        <p className="small muted">{wordsLabel(countWords(page.body))}. Kept on this device until you send it.</p>
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="row">
          <button className="primary" disabled={busy || !page.name.trim() || !page.body.trim()}>
            {busy ? 'Sending…' : 'Send to my GM'}
          </button>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </form>
    </Modal>
  )
}
