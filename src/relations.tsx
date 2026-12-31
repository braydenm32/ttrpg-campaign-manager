import { PagePicker } from './PagePicker'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Help } from './help'
import { db, newId, type Entity, type Relation } from './db'
import { Ico, TypeIcon } from './icons'
import { byKeyboard, keepFocus } from './keepFocus'
import { CaretDown, Graph } from '@phosphor-icons/react'
import { kindsToMake } from './pickerMake'
import { toast } from './undo'
import { useWordsHere } from './building'
import { askIfNamed } from './SecretNamesWarning'
import { pagePath, worldPath } from './paths'
import { familyOtherSide, familyTie } from './familyWords'

/**
 * Relationships between pages: family, friends and foes, who serves whom. Each link is stored once,
 * on the page it was added from, and shown on both pages: turned round on the other one when the
 * words can be (“parent of” is “child of” there), else said the plain way round with the other page
 * first (“Kettle answers to Posy”). Nothing is stored for the other side (PAGES-3, CAMPAIGN-15).
 */

/** The common relationships, most used first: the list under the Relationship box's arrow. Any other words work too. */
export const RELATION_KINDS: { kind: string; inverse: string; family?: 'parent' | 'partner' | 'sibling' }[] = [
  { kind: 'friend of', inverse: 'friend of' },
  { kind: 'ally of', inverse: 'ally of' },
  { kind: 'enemy of', inverse: 'enemy of' },
  { kind: 'rival of', inverse: 'rival of' },
  { kind: 'lover of', inverse: 'lover of' },
  { kind: 'married to', inverse: 'married to', family: 'partner' },
  { kind: 'partner of', inverse: 'partner of', family: 'partner' },
  { kind: 'parent of', inverse: 'child of', family: 'parent' },
  { kind: 'child of', inverse: 'parent of', family: 'parent' },
  { kind: 'sibling of', inverse: 'sibling of', family: 'sibling' },
  { kind: 'mentor of', inverse: 'student of' },
  { kind: 'student of', inverse: 'mentor of' },
  { kind: 'serves', inverse: 'served by' },
  { kind: 'works for', inverse: 'employs' },
  { kind: 'member of', inverse: 'has member' },
  { kind: 'leads', inverse: 'led by' },
  { kind: 'loves', inverse: 'loved by' },
  { kind: 'hates', inverse: 'hated by' },
  { kind: 'owes', inverse: 'is owed by' },
  { kind: 'knows a secret about', inverse: 'has a secret known by' },
]

const byKind = new Map(RELATION_KINDS.map((k) => [k.kind, k]))
/** "employs" typed by hand reads back as "works for" on the other page, too. */
const byInverse = new Map(RELATION_KINDS.filter((k) => !byKind.has(k.inverse)).map((k) => [k.inverse, k.kind]))
const norm = (kind: string) => kind.trim().toLowerCase()
/** How a relationship's words read from the other page, when they can be turned round. */
export const inverseOf = (kind: string): string | undefined => byKind.get(norm(kind))?.inverse ?? byInverse.get(norm(kind)) ?? familyOtherSide(kind)
/** The family tree's reading of a relationship, in everyday words too (“mother of”, “Wife of”). */
export const familyOf = (kind: string) => {
  const tie = familyTie(kind)
  return tie === 'child' ? 'parent' : tie === 'descendant' ? 'ancestor' : tie
}
/** Friendly, hostile or neither, for colouring lines. */
export function toneOf(kind: string) {
  if (/enemy|rival|hate|owes|secret/.test(kind)) return 'hostile'
  if (/friend|ally|love|married|partner|parent|child|sibling|mentor|student/.test(kind)) return 'friendly'
  return 'neutral'
}

export interface PageLink {
  rel: Relation
  /** The page the link is written on. */
  owner: Entity
  /** The page at the other end, seen from this one. */
  other: Entity
  /** The words, read from this page's side; with `back`, the words as written on the other page. */
  label: string
  /** Words nobody can turn round: read “{other} {label} {this page}”. */
  back?: boolean
  /** The same tie is written on the other page too, and shown once here. */
  alsoOn?: Entity
  /** That other page's own line for it: ticking or removing the one shown does the same to it, or players would still get the tie from there. */
  alsoRel?: Relation
}

/**
 * Every link involving a page, read from its side: "parent of Mira", "served by the Iron Guard".
 * A tie written on both pages (“parent of” here, “child of” there; “cousin of” on each) shows once:
 * the line written on this page stays. It only ever drops a line the reader has another of, so a
 * reader learns nothing new from it.
 */
export function linksOf(e: Entity, entities: Entity[]): PageLink[] {
  const byId = new Map(entities.map((x) => [x.id, x]))
  const out: PageLink[] = []
  const own = new Map<string, PageLink>()
  for (const r of e.relations ?? []) {
    const other = byId.get(r.to)
    if (!other) continue
    const link: PageLink = { rel: r, owner: e, other, label: r.kind }
    out.push(link)
    own.set(`${other.id}|${norm(r.kind)}`, link)
  }
  for (const x of entities)
    if (x.id !== e.id)
      for (const r of x.relations ?? []) {
        if (r.to !== e.id) continue
        const turned = inverseOf(r.kind)
        const same = turned && own.get(`${x.id}|${norm(turned)}`)
        if (same) {
          same.alsoOn = x
          same.alsoRel = r
          continue
        }
        out.push(turned ? { rel: r, owner: x, other: x, label: turned } : { rel: r, owner: x, other: x, label: r.kind, back: true })
      }
  return out
}

/** A link as one sentence, for notes and screen readers: “parent of Mira”, “Kettle answers to Posy”. */
export const linkWords = (l: PageLink, here: Entity) => (l.back ? `${l.other.name} ${l.label} ${here.name}` : `${l.label} ${l.other.name}`)

async function changeRelations(entityId: string, fn: (list: Relation[]) => Relation[]) {
  await db.entities
    .where('id')
    .equals(entityId)
    .modify((x) => {
      x.relations = fn(x.relations ?? [])
      x.updatedAt = Date.now()
    })
}

/** The Relationships box on a page: links both ways, and (for the GM) adding and removing them. */
export function RelationsBox({ entity, entities, isGM, worldId }: { entity: Entity; entities: Entity[]; isGM: boolean; worldId: string }) {
  const links = linksOf(entity, entities)
  const [adding, setAdding] = useState(false)
  // Opened from the keyboard, the form takes the focus (its button is gone by then).
  const [toBox, setToBox] = useState(false)
  const open = (ev: React.MouseEvent) => {
    setToBox(byKeyboard(ev))
    setAdding(true)
  }
  const words = useWordsHere()
  // The form often opens below the screen: bring it into sight with the cursor in its first box, or the button seems dead.
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    const form = adding ? box.current?.querySelector<HTMLElement>('.add-relation') : undefined
    if (!form) return
    form.scrollIntoView({ block: 'center' })
    form.querySelector('input')?.focus({ preventScroll: true })
  }, [adding])
  // Pressed while the page is still being read, its links arrive above the open form and push it off the screen: bring it back.
  useEffect(() => {
    const form = box.current?.querySelector<HTMLElement>('.add-relation')
    if (form?.contains(document.activeElement)) form.scrollIntoView({ block: 'center' })
  }, [links.length])
  if (!links.length && !isGM) return null
  if (!links.length && !adding)
    return (
      <button className="add-extra" data-add-relation onClick={open}>
        <Ico as={Graph} /> + Relationship
      </button>
    )
  return (
    <section className="relations" id="page-relations" ref={box}>
      <div className="section-header">
        <h2>
          <Ico as={Graph} /> Relationships <Help topic="relations" />
        </h2>
        <div className="row">
          <Link className="small" to={`${worldPath(worldId)}/web?focus=${entity.id}`}>
            See the web
          </Link>
          {isGM && !adding && <button data-add-relation onClick={open}>+ Relationship</button>}
        </div>
      </div>
      {links.length > 0 && (
        <ul className="entity-list relation-list relation-rows">
          {links.map((l) => {
            const { rel, owner, other, label } = l
            const said = linkWords(l, entity)
            const to = (
              <Link to={`${pagePath(worldId, other.id)}`}>
                <TypeIcon type={other.type} /> {other.name}
              </Link>
            )
            return (
              <li key={rel.id} className={`tone-${toneOf(rel.kind)}`}>
                {/* Two columns (PAGES-27): the words, with the note on a line of its own under them, and the tools at the right. */}
                <div className="relation-words">
                  {l.back ? (
                    <>
                      {to} <span className="muted">{label} {entity.name}</span>
                    </>
                  ) : (
                    <>
                      <span className="muted">{label}</span> {to}
                    </>
                  )}
                  {(rel.note || (isGM && l.alsoOn)) && (
                    <span className="muted small relation-said">{[rel.note, isGM && l.alsoOn && 'written on both pages'].filter(Boolean).join(' · ')}</span>
                  )}
                </div>
                {isGM && (
                  <span className="row relation-tools">
                    <label className="small inline-check" title={`${words.building ? 'Readers' : 'Players'} can see this link and its note (when they can see both pages)`}>
                      <input
                        type="checkbox"
                        checked={!!rel.known}
                        onChange={async (e) => {
                          const known = e.target.checked
                          const both = l.alsoOn && l.alsoRel
                          if (known && !(await sureOfTie(owner, rel.to, rel.kind, rel.note, both?.kind, both?.note))) return
                          await changeRelations(owner.id, (l) => l.map((r) => (r.id === rel.id ? { ...r, known: known || undefined } : r)))
                          const twin = l.alsoOn && l.alsoRel
                          if (twin) await changeRelations(l.alsoOn!.id, (list) => list.map((r) => (r.id === twin.id ? { ...r, known: known || undefined } : r)))
                        }}
                      />{' '}
                      {words.building ? 'Public' : 'Players know'}
                    </label>
                    <button
                      className="ghost small"
                      title="Remove this link"
                      aria-label={`Remove “${said}”`}
                      onClick={async (ev) => {
                        // The keyboard goes on to the next link's ×, or to + Relationship after the last.
                        const rows = ev.currentTarget.closest('ul')
                        const at = rows ? [...rows.children].indexOf(ev.currentTarget.closest('li')!) : 0
                        keepFocus(() => {
                          const left = rows?.isConnected ? [...rows.querySelectorAll<HTMLElement>('.relation-tools > button')] : []
                          return left[Math.min(at, left.length - 1)] ?? document.querySelector<HTMLElement>('[data-add-relation]')
                        })
                        const twin = l.alsoOn && l.alsoRel ? { on: l.alsoOn.id, rel: l.alsoRel } : undefined
                        await changeRelations(owner.id, (list) => list.filter((r) => r.id !== rel.id))
                        if (twin) await changeRelations(twin.on, (list) => list.filter((r) => r.id !== twin.rel.id))
                        toast(`Removed “${said}”.`, async () => {
                          await changeRelations(owner.id, (list) => (list.some((r) => r.id === rel.id) ? list : [...list, rel]))
                          if (twin) await changeRelations(twin.on, (list) => (list.some((r) => r.id === twin.rel.id) ? list : [...list, twin.rel]))
                        })
                      }}
                    >
                      ×
                    </button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {isGM && adding && <AddRelation entity={entity} entities={entities} focusFirst={toBox} onDone={() => {
        keepFocus(() => document.querySelector<HTMLElement>('[data-add-relation]'))
        setAdding(false)
      }} />}
    </section>
  )
}

const KNOWN_KEY = 'codex.relationKnown'

/** Whether “is” goes before a relationship's words: “Tibbet is rival of…”, but “Tibbet serves…”, “Tibbet has member…”. */
const needsIs = (kind: string) => {
  const first = norm(kind).split(' ')[0]
  return !!first && !/^(?:is|was|were|has|had)$/.test(first) && !/[^s]s$/.test(first)
}

/**
 * Before “Players know” goes on a relationship: asks when its words or its note name a GM-only page (the
 * owner's answer to digest 1's question 4, part 4). Players get a tie once they can see both pages, so those
 * two names are no secret by then; asked even while one is still hidden, as revealing that one wouldn't
 * show what is written here.
 */
const sureOfTie = (a: Pick<Entity, 'id' | 'worldId'>, b: string, ...said: (string | undefined)[]) =>
  askIfNamed(a.worldId, said, { open: [a.id, b], when: ' once they can see both pages' })

/** The add form, for a page's Relationships box and the web's side panel. */
export function AddRelation({ entity, entities, onDone, focusFirst }: { entity: Entity; entities: Entity[]; onDone: () => void; /** The Relationship box takes the focus as the form opens. */ focusFirst?: boolean }) {
  const words = useWordsHere()
  const [kind, setKind] = useState('')
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const [known, setKnown] = useState(() => {
    try {
      return localStorage.getItem(KNOWN_KEY) === '1'
    } catch {
      return false
    }
  })
  const candidates = entities.filter((x) => x.id !== entity.id && x.type !== 'table')
  // A person's tie, or a family one, is to a person first, also in a world that has no other person yet (JOURNEYS-14).
  const usual = kindsToMake(candidates)
  const makes = entity.type === 'npc' || entity.type === 'pc' || familyOf(kind) ? [{ type: 'npc' as const }, ...usual.filter((k) => k.type !== 'npc')].slice(0, 4) : usual
  return (
    <form
      className="row wrap add-relation"
      onSubmit={async (ev) => {
        ev.preventDefault()
        if (!to || !kind.trim()) return
        try {
          localStorage.setItem(KNOWN_KEY, known ? '1' : '0')
        } catch {
          // Storage blocked; the default just isn't remembered.
        }
        // (on a no it is added all the same, for the GM only)
        const tell = known && (await sureOfTie(entity, to, kind, note))
        await changeRelations(entity.id, (l) => [...l, { id: newId(), to, kind: kind.trim(), note: note.trim() || undefined, known: tell || undefined }])
        setTo('')
        setNote('')
        onDone()
      }}
    >
      <span className="muted">
        {entity.name}
        {needsIs(kind) && ' is'}
      </span>
      <RelationKindPicker
        autoFocus={focusFirst}
        value={kind}
        onChange={setKind}
        entities={entities}
        onChosen={(input) => input.closest('form')?.querySelector<HTMLInputElement>('.relation-who input')?.focus()}
      />
      <PagePicker entities={candidates} value={to} onPick={setTo} placeholder="Who? Type a name…" label="Who" recent make={makes} className="relation-who" />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="relation-note" aria-label="Note" />
      <label className="small inline-check" title={`${words.building ? 'Readers' : 'Players'} can see this link and its note (when they can see both pages)`}>
        <input type="checkbox" checked={known} onChange={(e) => setKnown(e.target.checked)} /> {words.building ? 'Public' : 'Players know'}
      </label>
      <button className="primary" disabled={!to || !kind.trim()}>
        Add
      </button>
      <button type="button" onClick={onDone}>
        Cancel
      </button>
    </form>
  )
}

/**
 * The Relationship box: type anything ("sworn to", "owes a life debt to"), with matching suggestions
 * popping up as you type. The arrow lists the common ones, plus any your world already uses.
 */
function RelationKindPicker({
  value,
  onChange,
  entities,
  onChosen,
  autoFocus,
}: {
  autoFocus?: boolean
  value: string
  onChange: (kind: string) => void
  entities: Entity[]
  /** After a suggestion is picked, e.g. to move on to the "Who?" box. */
  onChosen?: (input: HTMLInputElement) => void
}) {
  // 'typing' shows what matches the words in the box; 'all' (the arrow) shows the whole list.
  const [open, setOpen] = useState<false | 'typing' | 'all'>(false)
  const [active, setActive] = useState(-1)
  const listId = useId()
  const common = RELATION_KINDS.map((k) => k.kind)
  const used = new Map<string, number>()
  for (const e of entities)
    for (const r of e.relations ?? []) {
      const k = r.kind.trim()
      if (k && !byKind.has(norm(k))) used.set(k, (used.get(k) ?? 0) + 1)
    }
  const yours = [...used.keys()].sort((a, b) => used.get(b)! - used.get(a)! || a.localeCompare(b))
  const all = [...common, ...yours]
  const needle = norm(value)
  const shown =
    open === 'typing' && needle
      ? all
          .filter((k) => norm(k).includes(needle) && norm(k) !== needle)
          .sort((a, b) => Number(norm(b).startsWith(needle)) - Number(norm(a).startsWith(needle)))
          .slice(0, 10)
      : all
  const isOpen = !!open && shown.length > 0
  const choose = (kind: string, input: HTMLInputElement | null) => {
    onChange(kind)
    setOpen(false)
    setActive(-1)
    if (input) onChosen?.(input)
  }
  return (
    <div className="kind-picker">
      <input
        role="combobox"
        aria-label="Relationship"
        autoFocus={autoFocus}
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-activedescendant={isOpen && shown[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={value}
        placeholder="Relationship, e.g. friend of"
        onFocus={() => setOpen('typing')}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen('typing')
          setActive(-1)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!isOpen) setOpen(needle ? 'typing' : 'all')
            setActive((a) => Math.max(0, Math.min(shown.length - 1, a + (e.key === 'ArrowDown' ? 1 : -1))))
          } else if (e.key === 'Enter' && isOpen && shown[active]) {
            e.preventDefault()
            choose(shown[active], e.currentTarget)
          } else if (e.key === 'Escape' && isOpen) {
            e.preventDefault()
            setOpen(false)
          }
        }}
      />
      <button
        type="button"
        className="kind-picker-arrow"
        tabIndex={-1}
        aria-label="Show common relationships"
        title="Show common relationships"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          const input = e.currentTarget.parentElement?.querySelector('input')
          if (open === 'all') setOpen(false)
          else {
            setOpen('all')
            setActive(-1)
            input?.focus()
          }
        }}
      >
        <Ico as={CaretDown} />
      </button>
      {isOpen && (
        <ul className="page-picker-list kind-picker-list" role="listbox" id={listId} tabIndex={-1} aria-label="Relationships">
          {shown.map((k, i) => (
            <li key={k} id={`${listId}-${i}`} role="option" aria-selected={i === active} className={i === active ? 'active' : ''}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(ev) => ev.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={(ev) => choose(k, ev.currentTarget.closest('.kind-picker')?.querySelector('input') ?? null)}
              >
                {k}
                {used.has(k) && <small className="muted"> · used in this world</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
