import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ArrowsMerge } from '@phosphor-icons/react'
import { Modal } from './components'
import { isStoryPage, type Entity } from './db'
import { Help } from './help'
import { useVisibleEntities } from './hooks'
import { Ico } from './icons'
import { PagePicker } from './PagePicker'
import { pagePath } from './paths'
import { mergeInto, mergeWhy } from './mergePages'
import { toast, warnUntilClosed } from './undo'
import { useWordsHere } from './building'

/** “Merge into another page…” on a page's More menu (the owner's 15f, JOURNEYS-16). */
export function MergeButton({ entity }: { entity: Entity }) {
  const [open, setOpen] = useState(false)
  // A player character is never merged away: a player's claim, their notes and its wants are filed under it.
  if (entity.type === 'pc') return null
  return (
    <>
      <button type="button" className="ghost" onClick={() => setOpen(true)}>
        <Ico as={ArrowsMerge} /> Merge into another page…
      </button>
      {open && createPortal(<MergeBox entity={entity} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

function MergeBox({ entity, onClose }: { entity: Entity; onClose: () => void }) {
  const navigate = useNavigate()
  const words = useWordsHere()
  const pages = useVisibleEntities(entity.worldId).filter((e) => e.id !== entity.id && !e.template && !isStoryPage(e))
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const keep = pages.find((e) => e.id === to)
  const why = keep && mergeWhy(entity, keep)
  return (
    <Modal title={`Merge “${entity.name}” into another page`} onClose={onClose}>
      <p className="muted small">
        Pick the page to keep. It takes this page’s words under a heading “From ‘{entity.name}’”, its details, relationships, tags and other names, and its
        pins, the pages filed inside it and every link to it now point at the kept page. This page goes to Recently deleted, so it can be brought back, and
        one Undo puts everything back as it was. <Help topic="mergePages" />
      </p>
      <PagePicker entities={pages} value={to} onPick={setTo} placeholder="The page to keep…" label="The page to keep" className="merge-keep" recent make={false} />
      {why && keep && (
        <p className="notice small merge-hide">
          {why === 'hidden'
            ? `This page is ${words.hidden} and ${words.them} can read “${keep.name}”`
            : `This page belongs to one campaign, and players of others can read “${keep.name}”`}
          , so its words go into the kept page’s {words.notes}, its details, tags and relationships stay hidden from {words.them}, and pins, pages and sentences
          they can read are not pointed at “{keep.name}”, so nothing tells them the two are one.
        </p>
      )}
      <div className="row end merge-go">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={!keep || busy}
          onClick={async () => {
            if (!keep) return
            setBusy(true)
            const done = await mergeInto(entity.id, keep.id)
            setBusy(false)
            if ('why' in done) {
              warnUntilClosed(done.why)
              return
            }
            onClose()
            navigate(pagePath(keep.worldId, keep.id))
            toast(`“${entity.name}” is merged into “${keep.name}”.`, done.undo)
            if (done.note) warnUntilClosed(done.note)
          }}
        >
          Merge
        </button>
      </div>
    </Modal>
  )
}
