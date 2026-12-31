import { Link } from 'react-router-dom'
import { showDayOf } from '../text'
import { Empty, Skeleton } from '../components'
import type { Showing } from '../db'
import { Help } from '../help'
import '../more.css'
import { useVisibleEntities, useWorld } from '../hooks'
import { curtainDown, removeHandout, revealAndShow, revealShowNote, ShowingView, ShowPanel, showToSome, showWithUndo } from '../showing'
import { TvControls } from '../tvScreen'
import { useViewMode } from '../viewMode'
import { useState } from 'react'
import { Ico } from '../icons'
import { Cards, FileText, Image, Newspaper, Television, TextT } from '@phosphor-icons/react'
import { pagePath } from '../paths'
import { useVisibleHandouts } from '../counts'
import { toast } from '../undo'
import { stripSecrets } from '../Markdown'
import { whoByName } from '../reveal'
import { useWorldPlayers } from '../players/Secrets'
import { useKeepScroll } from '../jump'

/**
 * The GM's Show players screen (the owner's 23b; its address is still /handouts): the Lectern's Show
 * players panel laid out wide, the handouts ready to show, and Handouts, everything the GM has shown
 * at the table, newest first. Players get only that list, called Handouts as before: they can read a
 * letter or look at a picture again long after the GM pressed Stop. The GM can show one again or
 * take it away.
 */
export default function Handouts() {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const [open, setOpen] = useState<string>()
  // A page handout being removed: the page itself can stay revealed or be hidden again.
  const [removing, setRemoving] = useState<string>()
  // A ready handout whose "players will see" review is open.
  const [reviewing, setReviewing] = useState<string>()
  const entities = useVisibleEntities(worldId)
  // Players (and the GM previewing as one) get only the handouts the server sends them.
  const list = useVisibleHandouts(world, entities)
  // Players a page was revealed to by name keep it when it's hidden, so say who.
  const players = useWorldPlayers(isGM ? world : undefined, entities)
  // `?at=handouts-list` (the Lectern's “Handouts (3)”) lands on the list, below the panel.
  useKeepScroll(!!world)
  if (!world) return <Skeleton />
  const hidePage = async (handoutId: string, page: (typeof entities)[number], keepers: string, alsoNamed: boolean) => {
    setRemoving(undefined)
    const undo = await removeHandout(worldId, handoutId, page.id, alsoNamed)
    toast(keepers && !alsoNamed ? `“${page.name}” is off the handouts and hidden from players. ${keepers} can still see it.` : `“${page.name}” is off the handouts and GM only again.`, undo)
  }
  // Handouts prepared ahead: GM-only pages tagged "handout", waiting for the moment to show them.
  const ready = isGM ? entities.filter((e) => e.visibility === 'gm' && e.tags.includes('handout')) : []
  return (
    <div className="page more-screen">
      <header className="page-header">
        <h1>
          {isGM ? (
            <>
              <Ico as={Television} /> Show players <Help topic="handouts" />
            </>
          ) : (
            <>
              <Ico as={Newspaper} /> Handouts <Help topic="handouts" />
            </>
          )}
        </h1>
      </header>
      {isGM && (
        <div className="handouts-show">
          <ShowPanel world={world} tv={() => <TvControls world={world} />} wide sectionId="handouts-show" heading="At the table" />
        </div>
      )}
      {isGM && (
        <section>
          {/* Spreads (several at once) are the Spreads tab of Show players, just above: one place, not two. */}
          <h2>
            Ready to show <Help topic="handoutsReady" />
          </h2>
          {ready.length === 0 ? (
            <Empty>Tag a GM-only page “handout” (a letter, a poster, a map scrap) and it waits here until you show it.</Empty>
          ) : (
            <ul className="handout-list">
              {ready.map((e) => (
                <li key={e.id} className="card">
                  <div className="handout-row">
                    <div className="handout-text">
                      <Link to={pagePath(worldId, e.id)}>
                        <strong>{e.name}</strong>
                      </Link>
                      {e.summary && <span className="muted small">{e.summary}</span>}
                    </div>
                    {reviewing !== e.id && (
                      <button className="small" onClick={() => setReviewing(e.id)} title="Reveal this page to every player and put it on their screens">
                        <Ico as={Television} /> Reveal and show…
                      </button>
                    )}
                  </div>
                  {reviewing === e.id && (
                    <div className="players-review" role="group" aria-label="What players will see">
                      <strong>
            Players will see <Help topic="playersWillSee" />
          </strong>
                      <ul className="small">
                        <li>the page “{e.name}”{e.summary ? ', its summary' : ''}{stripSecrets(e.body).trim() ? ' and its text' : ''}{e.imageId ? ', with its picture' : ''}</li>
                        <li>on every player’s screen now, and in their handouts afterwards</li>
                      </ul>
                      <p className="muted small">Its GM notes and GM-only passages stay GM only, and so do the pages it links to unless they’re revealed already.</p>
                      <div className="row wrap">
                        <button
                          className="primary"
                          onClick={async () => {
                            setReviewing(undefined)
                            const held = await curtainDown(worldId)
                            const undo = await revealAndShow(worldId, e)
                            toast(revealShowNote(e.name, held), undo, 'Hide it again')
                          }}
                        >
                          <Ico as={Television} /> Reveal and show
                        </button>
                        <button onClick={() => setReviewing(undefined)}>Not yet</button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <h2 id="handouts-list">Handouts</h2>
        </section>
      )}
      <p className="muted">
        {isGM
          ? 'Everything you’ve shown players, newest first. Players can open these any time. Remove a picture or text to take it back; a page stays revealed unless you hide it too.'
          : 'Everything your GM has shown the table, newest first.'}
      </p>
      {list.length === 0 ? (
        <Empty>{isGM ? 'Nothing yet. Whatever you show (above, at the Lectern or on a page) lands here.' : 'Nothing yet.'}</Empty>
      ) : (
        <ul className="handout-list">
          {list.map((h: Showing) => {
            const page = h.kind === 'page' ? entities.find((e) => e.id === h.entityId) : undefined
            const revealed = page?.visibility === 'players'
            const keepers = page ? whoByName(page, players.filter((p) => page.revealedTo?.includes(p.userId)).map((p) => p.name)) : ''
            return (
              <li key={h.id} className="card">
                <div className="handout-row">
                  <div className="handout-text">
                  <button className="link" onClick={() => setOpen(open === h.id ? undefined : h.id)}>
                    <strong>
                      <Ico as={h.cards ? Cards : { image: Image, page: FileText, text: TextT }[h.kind]} /> {h.title}
                    </strong>
                  </button>
                  <span className="muted small">{showDayOf(h.at)}</span>
                  {isGM && !!h.to?.length && (
                    <span className="chip small" title="Shown to these players only, never on the table screen">
                      Only for {players.filter((p) => h.to!.includes(p.userId)).map((p) => p.name).join(', ') || `${h.to.length} player${h.to.length > 1 ? 's' : ''}`}
                    </span>
                  )}
                  {h.kind === 'page' && h.entityId && <Link to={`${pagePath(worldId, h.entityId)}`} className="small">Open page</Link>}
                  </div>
                  {isGM && (
                    <span className="row handout-actions">
                      <button
                        className="small"
                        onClick={async () => {
                          // One shown to some players only goes to them again, and nobody else.
                          if (!h.to?.length) return showWithUndo(worldId, h)
                          const { id: _id, at: _at, to, ...what } = h
                          const waits = await curtainDown(worldId)
                          const undo = await showToSome(worldId, what, to)
                          if (undo) toast(waits ? `“${h.title.trim() || 'Untitled'}” waits behind the curtain, and goes to their phones again when you open it.` : `“${h.title.trim() || 'Untitled'}” is on their phones again.`, undo)
                        }}
                      >
                        <Ico as={Television} /> Show again
                      </button>
                      <button
                        className="small ghost"
                        onClick={() =>
                          revealed
                            ? setRemoving(h.id)
                            : // No question: the note's Undo puts it back.
                              void removeHandout(worldId, h.id).then((undo) =>
                                toast(h.kind === 'page' ? `“${h.title}” is off the handouts.` : `“${h.title}” is taken back from the players.`, undo),
                              )
                        }
                      >
                        Remove
                      </button>
                    </span>
                  )}
                </div>
                {isGM && removing === h.id && page && (
                  <div className="notice small" role="alert">
                    <p>
                      Taking “{h.title}” off the handouts doesn’t hide the page: players can still read it in the world unless you hide it again.
                      {keepers && <> If you hide it, <strong>{keepers} can still see it</strong>: it was revealed to them by name.</>}
                    </p>
                    <div className="row wrap">
                      <button className="small" onClick={() => removeHandout(worldId, h.id)}>
                        Remove, keep the page revealed
                      </button>
                      <button className="small primary" onClick={() => hidePage(h.id, page, keepers, false)}>
                        {keepers ? 'Remove and hide the page from everyone else' : 'Remove and hide the page'}
                      </button>
                      {keepers && (
                        <button className="small" onClick={() => hidePage(h.id, page, keepers, true)}>
                          Remove and hide from {keepers} too
                        </button>
                      )}
                      <button className="small ghost" onClick={() => setRemoving(undefined)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {open === h.id && <ShowingView showing={h} worldId={worldId} />}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
