import { useMemo, useRef } from 'react'
import { ArrowCounterClockwise } from '@phosphor-icons/react'
import { Link } from 'react-router-dom'
import { useWords } from './building'
import { Empty } from './components'
import { typeLabel, type Entity, type World } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { nPages, takeImportBack, useLastImport } from './lastImport'
import { PageTable } from './pageTable'
import { PickedPages } from './pageTablePicks'
import { worldPath } from './paths'
import { sure } from './review'
import { toast } from './undo'

/**
 * What the last import brought in, all kinds together in one table (Everything with ?new=1; “See
 * them” after an import, FIRSTRUN-17, 34): tick some to give them another kind, reveal or tag them,
 * and the whole import can still be taken back. The owner's only, in their own world.
 */
export function NewPages({ worldId, world, all }: { worldId: string; world: World; all: Entity[] }) {
  const words = useWords()
  const made = useLastImport(worldId)
  const top = useRef<HTMLElement>(null)
  const kindOf = useMemo(() => (e: Entity) => typeLabel(e, world).one, [world])
  const pages = useMemo(() => {
    const ids = new Set(made?.pages.map(([id]) => id))
    return all.filter((e) => ids.has(e.id))
  }, [made, all])
  const undo = async () => {
    const yes = await sure({
      title: 'Undo the import?',
      note: `The ${nPages(pages.length)} here ${pages.length === 1 ? 'is' : 'are'} taken out of the world again${made?.maps.length ? ', with the maps that came too' : ''}. Any page or map changed since the import stays. The file you brought them in from isn’t touched, so you can import it again.`,
      confirm: 'Undo the import',
      danger: true,
    })
    if (!yes) return
    toast(await takeImportBack(worldId))
    top.current?.focus()
  }
  return (
    <section className="new-pages" ref={top} tabIndex={-1} aria-labelledby="new-pages">
      <div className="row wrap new-pages-head">
        <h2 id="new-pages">
          Just brought in <Help topic="newPages" />
        </h2>
        <span className="grow" />
        {pages.length > 0 && (
          <button type="button" className="small" onClick={() => void undo()}>
            <Ico as={ArrowCounterClockwise} /> Undo the import
          </button>
        )}
        <Link className="button small" to={`${worldPath(worldId)}/everything`} replace>
          Show everything
        </Link>
      </div>
      {pages.length === 0 ? (
        <Empty>Nothing from the last import is here on this device. The pages in this world are under Show everything.</Empty>
      ) : (
        <>
          <p className="muted small">The kind of each page is a guess. Tick the ones that are something else and choose Kind; the same bar tags them, files them under a page, or {words.building ? 'makes several public' : 'reveals several'} at once.</p>
          <PageTable
            kept={{}}
            kind="new"
            kindOf={kindOf}
            many="New pages"
            worldId={worldId}
            pages={pages}
            all={all}
            sheet={[]}
            calendar={world.calendar}
            isGM
            ownPages
            filter={() => true}
            picks={(ticked, clear) => <PickedPages worldId={worldId} picked={ticked} all={all} clear={clear} />}
          />
        </>
      )}
    </section>
  )
}
