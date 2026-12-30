import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, isStoryPage, lowerKind, typeLabel, type World } from '../db'
import { Modal } from '../components'
import { Help } from '../help'
import { toast } from '../undo'
import { errorText } from '../errorWords'
import { matches } from '../finder'
import { NAME_MOST, NAMES_MOST } from './kitNames'

/**
 * “Make a kit from this world” (the owner's 25c), in World settings › Data and backups, for the owner of
 * a world with a game in it: pick which pages' names a new GM is asked for, each with what it is and a
 * line on its role, and save a kit file (src/kit/kitFile.ts says what one keeps and leaves out).
 * Nothing is kept in the world: the ticks live only in this box.
 */
export function MakeKitSection({ world }: { world: World }) {
  const [open, setOpen] = useState(false)
  return (
    <section id="settings-make-kit">
      <h2>
        Save as a starter world <Help topic="makeKit" />
      </h2>
      <p className="muted">A file a new world can start from, yours or a friend’s, with “Starter worlds” under Your worlds. Everything in it starts GM only. The file holds your pages in full, GM notes and GM-only passages included, so anyone you give it to can read them. Player characters, players and what they saw stay out; their names may still appear in what you wrote.</p>
      <button onClick={() => setOpen(true)}>Save as a starter world…</button>
      {open && <MakeKit world={world} onClose={() => setOpen(false)} />}
    </section>
  )
}

interface Ask {
  what: string
  role: string
}

function MakeKit({ world, onClose }: { world: World; onClose: () => void }) {
  const pages = useLiveQuery(
    () => db.entities.where({ worldId: world.id }).filter((e) => !e.template && e.type !== 'pc' && !isStoryPage(e) && !(e.type === 'event' && e.eventEra === 'campaign')).sortBy('name'),
    [world.id],
  )
  const [title, setTitle] = useState(world.name)
  const [line, setLine] = useState('')
  const [asks, setAsks] = useState<Record<string, Ask>>({})
  const [find, setFind] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  if (!pages) return null
  const ticked = pages.filter((p) => asks[p.id])
  const rest = pages.filter((p) => !asks[p.id] && (!find.trim() || matches(find, p.name)))
  const shown = [...ticked, ...rest.slice(0, 40)]
  const full = ticked.length >= NAMES_MOST
  const save = async () => {
    setBusy(true)
    setProblem('')
    try {
      const { saveKitFile } = await import('./kitFile')
      const names = ticked.map((p) => ({ id: p.id, what: asks[p.id].what.trim() || p.name, role: asks[p.id].role.trim() }))
      const saved = await saveKitFile(world.id, { title: title.trim() || world.name, line: line.trim() }, names)
      if (saved) {
        toast('Saved the starter world file. Start a world from it with “Starter worlds” › “A starter world file…” under Your worlds.')
        onClose()
      }
    } catch (err) {
      setProblem(errorText('Couldn’t make the starter world file. Try again.', err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Save as a starter world" onClose={onClose}>
      <form
        className="form make-kit"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label>
          The starter world’s name
          <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          One line about it
          <input value={line} maxLength={200} onChange={(e) => setLine(e.target.value)} placeholder="A market town, an inn and trouble on the road" />
        </label>
        <fieldset>
          <legend>Names a new GM is asked for ({ticked.length})</legend>
          <p className="muted small">Tick a page to put its name on its “Make it yours” card, and say what it is (“The innkeeper”) and its part in one line.</p>
          <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a page" aria-label="Find a page" />
          <ul className="make-kit-pages">
            {shown.map((p) => {
              const ask = asks[p.id]
              return (
                <li key={p.id}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!ask}
                      disabled={!ask && full}
                      onChange={(e) => {
                        const next = { ...asks }
                        if (e.target.checked) next[p.id] = { what: `The ${lowerKind(typeLabel(p, world).one)}`, role: '' }
                        else delete next[p.id]
                        setAsks(next)
                      }}
                    />
                    {p.name} <span className="muted small">{typeLabel(p, world).one}</span>
                  </label>
                  {ask && (
                    <div className="row wrap make-kit-ask">
                      <input aria-label={`What ${p.name} is`} value={ask.what} maxLength={NAME_MOST} onChange={(e) => setAsks({ ...asks, [p.id]: { ...ask, what: e.target.value } })} />
                      <input aria-label={`${p.name}’s part, in one line`} className="grow" value={ask.role} maxLength={160} placeholder="Its part, in one line" onChange={(e) => setAsks({ ...asks, [p.id]: { ...ask, role: e.target.value } })} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {rest.length > 40 && <p className="muted small">{rest.length - 40} more: find one by name.</p>}
          {full && <p className="muted small">That is as many as one card asks for ({NAMES_MOST}).</p>}
        </fieldset>
        <p className="muted small">
          It keeps the places, people, factions, quests and other pages, the sessions not yet played as plans, the maps and their pins, and the pictures they use, all GM only, with the first campaign for players as a new world’s is. It leaves out the player characters, your players and who saw what, players’ writing, recordings and transcripts, played sessions and what happened in them, stories, the fog as played, tokens, the table’s safety tools (lines and veils), the soundboard, reputation and your own settings.
        </p>
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        <div className="row end wrap">
          <button type="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save the file'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
