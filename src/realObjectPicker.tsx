import { ArrowSquareOut, MagnifyingGlass } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Empty, Modal } from './components'
import { Help } from './help'
import { Ico } from './icons'
import { newTab } from './appKind'
import { MUSEUMS, museumPage, searchObjects, type Museum, type RealObject } from './realObjects'
import { GivenUp, NoPicture, keepPicture } from './realObjectsSave'
import { SHELVES, onShelf, type Shelf } from './realObjectsShelf'
import { outOfRoom } from './undo'

/**
 * “Find a real object” (sums in src/realObjects.ts): a shelf of props picked by hand, and a search of
 * The Met and Smithsonian 3D. A card's button does what the screen it is on is for (“Use this
 * picture” in a page's editor, “Keep as a page” in Look it up); with no button (a player) a card only
 * links to the museum. Its search form stops its own submit, so inside a page's editor it never saves the page.
 */
export function ObjectFinder({ use }: { use?: { label: string; doing: string; run: (o: RealObject, signal: AbortSignal) => Promise<void> } }) {
  const [museum, setMuseum] = useState<Museum>('met')
  const [words, setWords] = useState('')
  /** The search that was made (the box may have been typed in since). */
  const [asked, setAsked] = useState('')
  const [found, setFound] = useState<{ objects: RealObject[]; next?: number }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shelf, setShelf] = useState<Shelf>(SHELVES[0][0])
  const [using, setUsing] = useState('')
  /** Pictures that didn't come: a card with no picture isn't shown. */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const latest = useRef(0)
  /** The search on its way, and (apart from it, so a new search never cancels it) the picture being kept. */
  const stop = useRef<AbortController>(undefined)
  const keeping = useRef<AbortController>(undefined)
  useEffect(
    () => () => {
      stop.current?.abort()
      keeping.current?.abort()
    },
    [],
  )
  // Back online: pictures that didn't come get another try.
  useEffect(() => {
    const again = () => setGone(new Set())
    window.addEventListener('online', again)
    return () => window.removeEventListener('online', again)
  }, [])

  const search = async (where: Museum, what: string, from = 0) => {
    const mine = ++latest.current
    stop.current?.abort()
    const ctl = (stop.current = new AbortController())
    setAsked(what)
    setError('')
    if (!from) setGone(new Set())
    if (!what) {
      setFound(undefined)
      setBusy(false)
      return
    }
    setBusy(true)
    if (!from) setFound(undefined)
    try {
      const got = await searchObjects(where, what, from, ctl.signal)
      if (mine !== latest.current) return
      setFound((old) => {
        if (!from || !old) return got
        const fresh = got.objects.filter((o) => !old.objects.some((x) => x.id === o.id))
        // A museum that answers with the same page again has no more to show.
        return { objects: [...old.objects, ...fresh], next: fresh.length ? got.next : undefined }
      })
    } catch {
      if (mine !== latest.current) return
      setError(`Couldn’t reach ${MUSEUMS[where].short}. Check you’re online and try again; if it keeps happening the museum’s search may be down for a while.`)
    } finally {
      if (mine === latest.current) setBusy(false)
    }
  }

  const run = async (o: RealObject) => {
    if (!use || using) return
    const ctl = (keeping.current = new AbortController())
    setUsing(o.id)
    setError('')
    try {
      await use.run(o, ctl.signal)
    } catch (e) {
      if (!ctl.signal.aborted && !(e instanceof GivenUp))
        setError(e instanceof NoPicture ? e.message : outOfRoom(e) ? 'There isn’t room on this device for the picture. Free some space, then try again.' : 'Couldn’t keep that picture. Try again, or pick another.')
    } finally {
      if (!ctl.signal.aborted) setUsing('')
    }
  }

  const list = (asked ? (found?.objects ?? []) : onShelf(shelf)).filter((o) => !gone.has(`${o.source}:${o.id}`))
  const shown = asked ? found?.objects.length : onShelf(shelf).length

  return (
    <div className="object-finder">
      <form
        className="row wrap object-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          e.stopPropagation()
          void search(museum, words.trim())
        }}
      >
        <div className="segmented" role="group" aria-label="Which museum to search">
          {(Object.keys(MUSEUMS) as Museum[]).map((m) => (
            <button
              key={m}
              type="button"
              className={m === museum ? 'on' : ''}
              aria-pressed={m === museum}
              disabled={!!using}
              onClick={() => {
                setMuseum(m)
                if (asked) void search(m, asked)
              }}
            >
              {MUSEUMS[m].short}
            </button>
          ))}
        </div>
        <input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder={MUSEUMS[museum].hint} aria-label={`Search ${MUSEUMS[museum].short}`} maxLength={80} />
        <button className="primary" disabled={!words.trim() || busy || !!using}>
          <Ico as={MagnifyingGlass} /> Search
        </button>
        {asked && (
          <button type="button" className="ghost" disabled={!!using} onClick={() => (setWords(''), void search(museum, ''))}>
            Back to the shelf
          </button>
        )}
      </form>

      {!asked && (
        <div className="row wrap object-shelves" role="group" aria-label="The shelf">
          <span className="muted small">Or take one from the shelf:</span>
          {SHELVES.map(([id, name]) => (
            <button key={id} type="button" className={`ghost small ${id === shelf ? 'on' : ''}`} aria-pressed={id === shelf} disabled={!!using} onClick={() => (setShelf(id), setGone(new Set()))}>
              {name}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {busy && !found && <p className="muted">Asking {MUSEUMS[museum].short}…</p>}

      {list.length > 0 && (
        <ul className="object-cards" aria-label={asked ? `Found at ${MUSEUMS[museum].short}` : 'On the shelf'}>
          {list.map((o) => {
            const page = museumPage(o.source, o.id)
            return (
              <li key={`${o.source}:${o.id}`} className="object-card">
                <span className="object-thumb">
                  <img src={o.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setGone((old) => new Set(old).add(`${o.source}:${o.id}`))} />
                </span>
                <span className="object-words">
                  <strong>{o.title}</strong>
                  <span className="muted small">{[o.line, MUSEUMS[o.source].short].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="object-acts">
                  {use && (
                    <button type="button" className="small" disabled={!!using} onClick={() => void run(o)} aria-label={`${use.label}: ${o.title}`}>
                      {using === o.id ? use.doing : use.label}
                    </button>
                  )}
                  {page && (
                    <a className="small" href={page} target="_blank" rel="noreferrer" aria-label={`${MUSEUMS[o.source].open}: ${o.title} (opens in ${newTab()})`}>
                      {MUSEUMS[o.source].open} <Ico as={ArrowSquareOut} />
                    </a>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {!busy && !error && asked && found && found.objects.length === 0 && (
        <Empty>
          Nothing at {MUSEUMS[museum].short} with a picture that is free to use matches “{asked}”. Try one plain word{museum === 'si3d' ? ', or The Met: the Smithsonian’s 3D models are mostly bones, shells and fossils' : ''}.
        </Empty>
      )}
      {!busy && !error && !!shown && list.length === 0 && (
        <Empty>
          The pictures didn’t come. Check you’re online, then{' '}
          <button type="button" className="link" onClick={() => setGone(new Set())}>
            try again
          </button>
          .
        </Empty>
      )}
      {asked && found?.next !== undefined && (
        <button type="button" className="ghost show-all" disabled={busy || !!using} onClick={() => void search(museum, asked, found.next)}>
          {busy ? 'Asking…' : 'Show more'}
        </button>
      )}
      <p className="muted small object-note">
        From the open collections of The Metropolitan Museum of Art and the Smithsonian, which give these pictures to everyone (public domain, CC0). The small pictures load from the museums, and a search sends your
        words to the museum you picked. The Warded Atlas isn’t connected to either museum, and neither endorses it.
      </p>
    </div>
  )
}

/**
 * The finder as a dialog over a page's editor: “Use this picture” copies the picture into the world
 * and hands it back with the object, for the page's picture and its Source detail. In a portal, like
 * “Use an existing image”, so nothing in it can save the page.
 */
export function RealObjectPicker({ worldId, pageName, onPick, onClose }: { worldId: string; pageName: string; onPick: (assetId: string, object: RealObject) => void; onClose: () => void }) {
  return createPortal(
    <Modal title="Find a real object" onClose={onClose}>
      <div className="object-picker">
        <p className="muted small">
          A real thing from a museum to stand for one in your world. Its picture is copied into this world’s files, and the page says where it came from. <Help topic="realObject" />
        </p>
        <ObjectFinder
          use={{
            label: 'Use this picture',
            doing: 'Fetching…',
            run: async (o, signal) => {
              const kept = await keepPicture(worldId, o, pageName, signal)
              onPick(kept.assetId, kept.object)
              onClose()
            },
          }}
        />
      </div>
    </Modal>,
    document.body,
  )
}
