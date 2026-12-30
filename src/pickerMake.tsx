import { blankEntity, db, isStoryPage, typeLabel, type Entity, type EntityType } from './db'
import { TypeIcon } from './icons'
import { useViewMode } from './viewMode'
import { useWorld } from './hooks'
import { useWordsHere } from './building'
import { MAKE_TYPES } from './wanted'
import { toast } from './undo'

/** A kind of page a picker may make: a built-in kind, or one of the world's own. */
export interface MakeKind {
  type: EntityType
  customType?: string
}

const keyOf = (k: MakeKind) => `${k.type}:${k.customType ?? ''}`

/**
 * The kinds a picker offers to make (PAGES-4): the kinds of page it lists, the commonest first, at
 * most four (a box of places offers a place, a box of people a person); a list of every kind, or an
 * empty one, offers the usual few. So does one whose only pages are the party: that is a new world
 * just after its characters were added, not a list of characters (CAMPAIGN-11).
 */
export function kindsToMake(entities: Entity[]): MakeKind[] {
  const count = new Map<string, { kind: MakeKind; n: number }>()
  for (const e of entities) {
    if (e.template || isStoryPage(e)) continue
    const kind: MakeKind = e.type === 'custom' ? { type: e.type, customType: e.customType } : { type: e.type }
    const c = count.get(keyOf(kind)) ?? { kind, n: 0 }
    c.n++
    count.set(keyOf(kind), c)
  }
  if (!count.size || count.size > 6 || [...count.values()].every((c) => c.kind.type === 'pc')) return MAKE_TYPES.slice(0, 4).map((type) => ({ type }))
  return [...count.values()].sort((a, b) => b.n - a.n).slice(0, 4).map((c) => c.kind)
}

/**
 * The line under a page picker's list when no page has the name typed: “Make “Wick Harrow” as a
 * person / place…”. Only the GM gets it; the page starts GM only (Private), is saved at once and is
 * picked, and a note says so (the page is in its list, ready to be written up).
 *
 * `lit` is the button the picker's arrow keys are on (from 0), `idFor` its id: the keys stay in the box.
 */
export function MakeInPicker({ name, entities, kinds, onMade, lit, idFor }: { name: string; entities: Entity[]; kinds?: MakeKind[]; onMade: (e: Entity) => void; lit: number; idFor: (i: number) => string }) {
  const { isGM } = useViewMode()
  const { world } = useWorld()
  const words = useWordsHere()
  if (!isGM || !world || !name) return null
  const offered = kinds ?? kindsToMake(entities)
  const make = async (k: MakeKind) => {
    const e: Entity = { ...blankEntity(world.id, k.type, name), ...(k.customType ? { customType: k.customType } : {}) }
    await db.entities.add(e)
    onMade(e)
    toast(`Made the page “${name}”. It starts ${words.hidden}.`)
  }
  return (
    <li className="page-picker-make" role="group" aria-label={`Make “${name}” (${words.hidden}) as`}>
      <span className="muted small">
        Make “{name}” ({words.hidden}) as:
      </span>
      <span className="page-picker-make-kinds">
        {offered.map((k, i) => (
          <span key={keyOf(k)} id={idFor(i)} role="option" aria-selected={i === lit} aria-label={`Make “${name}” as ${typeLabel(k, world).one}`} className={i === lit ? 'active' : ''}>
            <button type="button" tabIndex={-1} className="ghost small" onMouseDown={(ev) => ev.preventDefault()} onClick={() => void make(k)}>
              <TypeIcon type={k.type} /> {typeLabel(k, world).one}
            </button>
          </span>
        ))}
      </span>
    </li>
  )
}
