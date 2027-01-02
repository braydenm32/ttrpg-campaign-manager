import { useId, useRef, useState } from 'react'
import type { Entity } from './db'
import { Lock } from '@phosphor-icons/react'
import { useWords } from './building'
import { Ico, TypeIcon } from './icons'
import { fold } from './text'
import { MakeInPicker, type MakeKind } from './pickerMake'

/**
 * Find a page by typing, instead of scrolling a list of every page. Without `value` it is an "add" box:
 * picking a page calls onPick and clears. With `value` (a page id, or '' for none) it works like a
 * choice box, showing the picked page and a way to clear it. `suggested` ids are listed first; with
 * `recent`, the rest of the empty list starts with the pages changed most recently (the ones you're
 * working on), instead of in the order given.
 */
export function PagePicker({
  entities,
  value,
  onPick,
  placeholder = 'Find a page…',
  suggested = [],
  recent = false,
  className,
  label,
  make,
  locks,
}: {
  entities: Entity[]
  value?: string
  /** The page picked; a page just made here comes as `made` too, since it isn't in `entities` yet. */
  onPick: (id: string, made?: Entity) => void
  placeholder?: string
  suggested?: string[]
  /** Empty box: most recently changed pages first. */
  recent?: boolean
  className?: string
  /** The box's name for screen readers and tests, when it isn't the placeholder. */
  label?: string
  /**
   * A name nothing answers to can be made into a page right here (the GM's only, PAGES-4): by default
   * as the kinds the list holds; give the kinds to offer, or false for a box that only finds pages.
   */
  make?: false | MakeKind[]
  /** A lock on each page players can't see yet: where what is picked may end up in front of them (MAPSPLAY-16). */
  locks?: boolean
}) {
  const words = useWords()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  // The line the arrow keys are on; undefined until they move: the first page found, or none when nothing is.
  const [moved, setMoved] = useState<number>()
  const listId = useId()
  const list = useRef<HTMLUListElement>(null)
  const picked = value ? entities.find((e) => e.id === value) : undefined
  const needle = fold(q.trim())
  const names = (e: Entity) => [e.name, ...(e.aliases ?? [])].map(fold)
  // An exact name first (its own name, then another name), then names that start with what was typed (CAMPAIGN-7).
  const rank = (e: Entity) => {
    const all = names(e)
    return all[0] === needle ? 3 : all.includes(needle) ? 2 : all.some((n) => n.startsWith(needle)) ? 1 : 0
  }
  const found = needle
    ? entities.filter((e) => names(e).some((n) => n.includes(needle))).sort((a, b) => rank(b) - rank(a))
    : [
        ...entities.filter((e) => suggested.includes(e.id)),
        // Random tables last until something is typed: a world's tables (the Beast ones, say) shouldn't fill the first look (WORLDBUILDING-14).
        ...(recent ? [...entities].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)) : entities).filter((e) => !suggested.includes(e.id)).sort((a, b) => Number(a.type === 'table') - Number(b.type === 'table')),
      ]
  const shown = found.slice(0, 12)
  // The arrows go through Clear, the pages and then the Make buttons, in the order they are drawn (A11Y-7).
  const clears = value !== undefined && picked ? 1 : 0
  const makes = clears + shown.length
  const active = moved ?? (shown.length ? clears : -1)
  const optionId = (i: number) => `${listId}-${i}`
  const lineAt = (i: number) => list.current?.querySelector<HTMLElement>(`#${CSS.escape(optionId(i))}`)
  const moveTo = (i: number) => {
    setMoved(i)
    lineAt(i)?.scrollIntoView({ block: 'nearest' })
  }
  const choose = (id: string, made?: Entity) => {
    onPick(id, made)
    setQ('')
    setOpen(false)
  }
  return (
    <div className={`page-picker ${className ?? ''}`}>
      <input
        role="combobox"
        aria-expanded={open}
        aria-label={label ?? placeholder}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        autoComplete="off"
        value={open || !picked ? q : picked.name}
        placeholder={picked && open ? picked.name : placeholder}
        onFocus={() => {
          setOpen(true)
          setMoved(undefined)
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQ(e.target.value)
          setMoved(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!open) return setOpen(true)
            const to = active + (e.key === 'ArrowDown' ? 1 : -1)
            if (lineAt(to)) moveTo(to)
          } else if (e.key === 'Enter' && (open || q.trim())) {
            // Enter here never presses the page's own Save while a name is being typed: that closed the
            // editor and lost the name (A11Y-8). With nothing found it goes to the first Make button.
            e.preventDefault()
            if (!open) return setOpen(true)
            const lit = lineAt(active)
            if (lit) lit.querySelector('button')?.click()
            else if (lineAt(makes)) moveTo(makes)
          } else if (e.key === 'Escape') setOpen(false)
        }}
      />
      {open && (
        <span className="sr-only" role="status">
          {shown.length === 0 && 'Nothing matches.'}
        </span>
      )}
      {open && (
        // (tabIndex: a list that scrolls is a Tab stop of its own in some browsers, and Tab here should go on to the next box.)
        <ul className="page-picker-list" role="listbox" id={listId} ref={list} tabIndex={-1} aria-label={label ?? placeholder}>
          {clears > 0 && (
            <li id={optionId(0)} role="option" aria-selected={active === 0} className={active === 0 ? 'active' : ''}>
              <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setMoved(0)} onClick={() => choose('')}>
                <span className="muted">Clear</span>
              </button>
            </li>
          )}
          {shown.map((e, i) => (
            <li key={e.id} id={optionId(clears + i)} role="option" aria-selected={clears + i === active} className={clears + i === active ? 'active' : ''}>
              <button type="button" tabIndex={-1} onMouseDown={(ev) => ev.preventDefault()} onMouseEnter={() => setMoved(clears + i)} onClick={() => choose(e.id)}>
                <TypeIcon type={e.type} /> {e.name}
                {locks && e.visibility === 'gm' && (
                  <span className="page-picker-lock" title={words.hidden}>
                    {' '}
                    <Ico as={Lock} />
                    <span className="sr-only"> ({words.hidden})</span>
                  </span>
                )}
                {suggested.includes(e.id) && !needle && <small className="muted"> · here</small>}
                {e.summary && recent && <small className="muted page-picker-summary"> · {e.summary.length > 60 ? `${e.summary.slice(0, 58).trim()}…` : e.summary}</small>}
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className="muted small" role="option" aria-selected="false" aria-disabled="true">Nothing matches.</li>}
          {make !== false && needle && !entities.some((e) => names(e).includes(needle)) && (
            <MakeInPicker name={q.trim()} entities={entities} kinds={make} onMade={(e) => choose(e.id, e)} lit={active - makes} idFor={(i) => optionId(makes + i)} />
          )}
          {found.length > shown.length && <li className="muted small" role="option" aria-selected="false" aria-disabled="true">{found.length - shown.length} more. Keep typing to narrow it down.</li>}
        </ul>
      )}
    </div>
  )
}
