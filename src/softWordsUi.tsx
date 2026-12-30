import type { World } from './db'
import { useBuilding } from './building'
import { Help } from './help'
import { softens, useSoftWords } from './softWords'

/** World settings › Players and sharing: the filter on what players write, on unless the GM says otherwise. */
export function CoarseWordsSetting({ world, update }: { world: World; update: (patch: Partial<World>) => unknown }) {
  const building = useBuilding(world)
  return (
    <section id="settings-coarse-words" className="coarse-words">
      <h3 className="share-heading">
        What {building ? 'people who join' : 'players'} write <Help topic="coarseWords" />
      </h3>
      <label className="check">
        <input type="checkbox" checked={softens(world)} onChange={(e) => update({ coarseWords: e.target.checked ? undefined : true })} />
        <span>Filter coarse words in what {building ? 'they' : 'players'} write</span>
      </label>
      <p className="muted small">Slurs show as a first letter and dots, in notes, questions, suggestions and names. Nothing is stopped from being typed.</p>
    </section>
  )
}

/** Under something a player sent that the GM is about to take into the world: its hidden words go in as they were written. */
export function SoftWordsNote({ texts }: { texts: (string | undefined)[] }) {
  const soft = useSoftWords()
  const hidden = texts.some((t) => t && ![t, '…'].includes(soft(t)))
  return hidden ? <p className="notice small">Coarse words show as dots here. Taking this puts them on the page as they were written.</p> : null
}
