import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { isBuilding } from './building'
import { Modal } from './components'
import { copyPagesTo } from './copyPages'
import { db, type Entity } from './db'
import { Copy } from '@phosphor-icons/react'
import { Help } from './help'
import { Ico } from './icons'
import { worldPath } from './paths'
import { outOfRoom, toast } from './undo'
import { errorText } from './errorWords'
import './pageTable.css'

/**
 * "Copy to another world…": pick one of your other worlds, and the pages go there as copies (src/
 * copyPages.ts says what comes along). The copies start GM only; the note afterwards has an Undo.
 */
export function CopyPagesDialog({ pages, worldId, onClose, onDone }: { pages: Entity[]; worldId: string; onClose: () => void; onDone?: () => void }) {
  const worlds = useLiveQuery(async () => (await db.worlds.toArray()).filter((w) => !w.shared && w.id !== worldId).sort((a, b) => a.name.localeCompare(b.name)), [worldId])
  const [to, setTo] = useState('')
  // The copies wear the words of the world they land in: Private in a worldbuilding world, GM only in one with a game.
  const theirCampaigns = useLiveQuery(() => (to ? db.campaigns.where({ worldId: to }).count() : 0), [to])
  const startsAs = isBuilding(worlds?.find((w) => w.id === to), theirCampaigns) ? 'Private' : 'GM only'
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ world: string; id: string; copied: number; skipped: string[] }>()
  const [error, setError] = useState('')
  const n = pages.length
  const go = async () => {
    const target = worlds?.find((w) => w.id === to)
    if (!target) return
    setBusy(true)
    setError('')
    try {
      const r = await copyPagesTo(pages, worldId, target.id)
      setDone({ world: target.name, id: target.id, copied: r.pages.length, skipped: r.skipped.map((e) => e.name) })
      if (r.pages.length) toast(`${r.pages.length} ${r.pages.length === 1 ? 'page' : 'pages'} copied to ${target.name}.`, r.undo)
      onDone?.()
    } catch (e) {
      setError(errorText(outOfRoom(e) ? 'Couldn’t copy them: this device has run out of room. Free some space, then try again.' : 'Couldn’t copy them. Try again.', e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={n === 1 ? `Copy “${pages[0].name}” to another world` : `Copy ${n} pages to another world`} onClose={onClose}>
      <div className="review-step copy-pages help-keep">
        {done ? (
          <>
            <p role="status">
              {done.copied === 0 ? 'Nothing was copied.' : `${done.copied} ${done.copied === 1 ? 'page is' : 'pages are'} now in ${done.world}, ${startsAs} until you say otherwise there.`}
            </p>
            {done.skipped.length > 0 && (
              <p className="small muted">
                Left out, because {done.world} already has {done.skipped.length === 1 ? 'a page' : 'pages'} of that name: {done.skipped.join(', ')}.
              </p>
            )}
            <div className="row end wrap review-step-buttons">
              <button type="button" onClick={onClose}>
                Done
              </button>
              {done.copied > 0 && (
                <Link className="button primary" to={worldPath(done.id)}>
                  Open {done.world}
                </Link>
              )}
            </div>
          </>
        ) : worlds && worlds.length === 0 ? (
          <>
            <p>You have no other world on this device to copy into. Make one from the front page, then come back.</p>
            <div className="row end wrap review-step-buttons">
              <button type="button" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : (
          <>
            <label>
              <span>
                Copy into <Help topic="copyPages" keep />
              </span>
              <select value={to} onChange={(e) => setTo(e.target.value)} autoFocus>
                <option value="">Pick a world…</option>
                {worlds?.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="small muted">
              Everything written on {n === 1 ? 'the page' : 'each page'} comes along, with its picture, and so does whatever ties the copied pages to each other. The copies start {startsAs}. This world doesn’t change.
            </p>
            {error && (
              <p className="error small" role="alert">
                {error}
              </p>
            )}
            <div className="row end wrap review-step-buttons">
              <button type="button" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="primary" disabled={!to || busy} onClick={go}>
                {busy ? 'Copying…' : n === 1 ? 'Copy it' : `Copy ${n} pages`}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

/** "Copy to another world…" on a page's More menu: the same thing for one page. */
export function CopyToWorldButton({ entity, className = 'ghost' }: { entity: Entity; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <Ico as={Copy} /> Copy to another world…
      </button>
      {open && createPortal(<CopyPagesDialog pages={[entity]} worldId={entity.worldId} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}
