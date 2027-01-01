import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Lock, PenNib, UsersThree } from '@phosphor-icons/react'
import { useWords } from '../building'
import { Empty, Skeleton } from '../components'
import { ToolAsked } from '../toolAsked'
import { Help } from '../help'
import type { Entity } from '../db'
import { useAssetUrl, useStoryPages, useWorld } from '../hooks'
import { Ico } from '../icons'
import { storyPath } from '../paths'
import { useInbox } from '../Sidebar'
import { chaptersOf, countWords, inBook, isStory, onlyChapters, pieceStory, wordsLabel } from '../story'
import { createStory } from '../storyActions'
import { saveFailed } from '../undo'
import { useViewMode } from '../viewMode'
import '../story.css'

/** The book as it stands on the shelf: its cover, or a plain bound one with its name on it (HISTORY-20). */
function ShelfCover({ story }: { story: Entity }) {
  const cover = useAssetUrl(story.imageId)
  return (
    <span className={`shelf-book ${cover ? '' : 'plain'}`} aria-hidden="true">
      {cover ? <img src={cover} alt="" loading="lazy" /> : <span>{story.name || 'Untitled story'}</span>}
    </span>
  )
}

/**
 * Stories: the books written in this world. The GM sees every story and can start one; players and
 * readers of the wiki see the ones made Public, to read.
 */
export default function Stories() {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const words = useWords()
  const navigate = useNavigate()
  const pages = useStoryPages(worldId)
  const inbox = useInbox()
  const [busy, setBusy] = useState(false)
  if (!world || pages === undefined) return <Skeleton />
  const writer = isGM && !world.shared
  const stories = pages.filter(isStory).sort((a, b) => b.updatedAt - a.updatedAt)
  const start = async () => {
    setBusy(true)
    try {
      const { story, first } = await createStory(worldId)
      navigate(`${storyPath(worldId, story.id, first.id)}&new=1`)
    } catch (err) {
      saveFailed('the new story', err)
      setBusy(false)
    }
  }
  return (
    <div className="page stories-page">
      <header className="page-header">
        <div>
          <h1>
            <Ico as={PenNib} /> Stories <Help topic={writer ? 'stories' : 'storiesRead'} />
          </h1>
        </div>
        {writer && stories.length > 0 && (
          <div className="row">
            <button className="primary" disabled={busy} onClick={start}>
              + New story
            </button>
          </div>
        )}
      </header>
      <ToolAsked />
      {stories.length === 0 ? (
        writer ? (
          <div className="calm-note card stories-empty">
            <Ico as={PenNib} size="2em" />
            <h2>Write the story of this world</h2>
            <p>
              A story is a book of chapters, written here beside the world it is about. Name a place or a person and it links to their page.
              {words.building ? '' : ' Each chapter can draw on a session: its moments, quotes and recap sit beside the page, ready to drop in and rework.'}
            </p>
            <p className="muted">It stays {words.building ? 'private' : 'GM only'} until you say otherwise, and it comes out as a Word file, an ebook or a PDF whenever you like.</p>
            <button className="primary" disabled={busy} onClick={start}>
              + Start a story
            </button>
          </div>
        ) : (
          <Empty>No stories to read here yet.</Empty>
        )
      ) : (
        <div className="card-grid stories-grid">
          {stories.map((s) => {
            const chapters = chaptersOf(s.id, pages)
            const book = inBook(chapters)
            const total = book.reduce((n, c) => n + countWords(c.body), 0)
            const waiting = writer ? inbox.suggestions.filter((x) => pieceStory(x.suggestion) === s.id).length : 0
            return (
              <Link key={s.id} className="card story-card" to={storyPath(worldId, s.id)}>
                <ShelfCover story={s} />
                <div className="story-card-words">
                <h3>
                  {s.name || 'Untitled story'}{' '}
                  {writer && s.visibility === 'gm' && (
                    <span className="badge gm" title={`${words.hidden}: only you can open it`}>
                      <Ico as={Lock} />
                    </span>
                  )}
                </h3>
                {s.summary && <p>{s.summary}</p>}
                <p className="small">
                  {onlyChapters(book).length} chapter{onlyChapters(book).length === 1 ? '' : 's'} · {wordsLabel(total)}
                </p>
                {waiting > 0 && (
                  <p className="small story-waiting">
                    <Ico as={UsersThree} /> {waiting} chapter{waiting === 1 ? '' : 's'} from players to read
                  </p>
                )}
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}
