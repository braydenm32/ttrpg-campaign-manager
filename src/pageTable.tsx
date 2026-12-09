import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Check, Lock } from '@phosphor-icons/react'
import type { Detail, Entity, SheetField, WorldCalendar } from './db'
import { columnKindOf, compareSort, guessColumnKind, isTicked, linkedPage, pickColour, sortValue, type ColumnKind } from './details'
import { detailKey } from './encounters'
import { Help } from './help'
import { Ico } from './icons'
import { nameIndex } from './links'
import { pagePath } from './paths'
import { SeenMark } from './reveal'
import { detailFor, sheetDetails, ticksOf } from './sheetSetup'
import { TickBoxes } from './sheetSlots'
import { nameOrder } from './text'
import './pageTable.css'

/**
 * A kind of page as a table: a row for each page, a column for each detail. The columns come from
 * the kind's sheet (World settings › Kinds of page) and from whatever details its pages have, so it
 * works with no setting up; a sheet makes links, dates and pick-lists sort and show as what they
 * are. Which columns show, the sorting and the grouping are remembered on this device for each kind.
 * It reads only the pages it is given: for a player those are their own copies, which never hold a
 * GM-only detail or a link to a page they can't see.
 */

interface Column {
  id: string
  label: string
  kind: ColumnKind
  /** A detail column: the sheet's field for it, or the detail's name as pages write it. */
  field?: SheetField
  key?: string
  builtIn?: 'summary' | 'tags' | 'where'
}

interface Saved {
  cols?: string[]
  sort?: string
  desc?: boolean
  group?: string
}

const storeKey = (worldId: string, kind: string) => `atlas:table:${worldId}:${kind}`
function readSaved(worldId: string, kind: string): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(storeKey(worldId, kind)) ?? '{}') as Saved
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

/** Whether a kind's list opens as a table on this device (the Cards | Table switch remembers). */
export const tableRemembered = (worldId: string, kind: string) => {
  try {
    return localStorage.getItem(`${storeKey(worldId, kind)}:on`) === '1'
  } catch {
    return false
  }
}
export const rememberTable = (worldId: string, kind: string, on: boolean) => {
  try {
    if (on) localStorage.setItem(`${storeKey(worldId, kind)}:on`, '1')
    else localStorage.removeItem(`${storeKey(worldId, kind)}:on`)
  } catch {
    // Private browsing: the choice lasts as long as the address does.
  }
}

/** Every column the pages could have: the sheet's details, then other details by how many pages have them, then summary, tags and where it sits. */
function columnsFor(pages: Entity[], sheet: SheetField[], byId: Map<string, Entity>): Column[] {
  const out: Column[] = sheetDetails(sheet).map((x) => ({ id: `d:${detailKey(x.name)}`, label: x.name, kind: columnKindOf(x) ?? 'text', field: x }))
  const others = new Map<string, { label: string; n: number; details: Detail[] }>()
  for (const p of pages)
    for (const f of p.fields) {
      const k = detailKey(f.key)
      if (!k || sheetDetails(sheet).some((x) => detailFor({ fields: [f] }, x))) continue
      const o = others.get(k) ?? { label: f.key.trim(), n: 0, details: [] }
      o.n++
      o.details.push(f)
      others.set(k, o)
    }
  for (const [k, o] of [...others].sort((a, b) => b[1].n - a[1].n || nameOrder.compare(a[1].label, b[1].label)))
    out.push({ id: `d:${k}`, label: o.label, kind: guessColumnKind(o.details), key: k })
  if (pages.some((p) => p.summary.trim())) out.push({ id: 'b:summary', label: 'Summary', kind: 'text', builtIn: 'summary' })
  if (pages.some((p) => p.tags.length)) out.push({ id: 'b:tags', label: 'Tags', kind: 'text', builtIn: 'tags' })
  if (pages.some((p) => p.parentId && byId.has(p.parentId))) out.push({ id: 'b:where', label: 'Where', kind: 'link', builtIn: 'where' })
  return out
}

/** The columns a table starts with: the sheet's (not its paragraphs), else the details most pages have, else summary and tags. Five at most. */
function startColumns(all: Column[], pages: Entity[]) {
  const sheet = all.filter((c) => c.field && c.field.kind !== 'long')
  const common = all.filter((c) => c.key && pages.filter((p) => p.fields.some((f) => detailKey(f.key) === c.key)).length >= Math.max(1, Math.ceil(pages.length / 3)))
  const picked = [...sheet, ...(sheet.length < 2 ? common : [])].slice(0, 5)
  return (picked.length ? picked : all.filter((c) => c.builtIn === 'summary' || c.builtIn === 'tags')).map((c) => c.id)
}

const detailIn = (p: Entity, c: Column) => (c.field ? detailFor(p, c.field) : c.key ? p.fields.find((f) => detailKey(f.key) === c.key) : undefined)

/** What a cell says in words: for sorting by, searching, grouping and the spreadsheet. */
function cellText(p: Entity, c: Column, byId: Map<string, Entity>, byName?: Map<string, Entity>) {
  if (c.builtIn === 'summary') return p.summary.trim()
  if (c.builtIn === 'tags') return p.tags.join(', ')
  if (c.builtIn === 'where') return (p.parentId && byId.get(p.parentId)?.name) || ''
  const d = detailIn(p, c)
  if (!d) return ''
  if (c.kind === 'link') return linkedPage(d, byId, c.field ? byName : undefined)?.name ?? d.value.trim()
  if (c.kind === 'check') return isTicked(d.value) ? 'Yes' : d.value.trim()
  return d.value.trim()
}

/** A cell for a spreadsheet: quoted, and never read as a formula when the file is opened. */
const csvCell = (text: string) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`

export function PageTable({
  worldId,
  kind,
  many,
  pages,
  all,
  sheet,
  calendar,
  isGM,
  ownPages,
  filter,
}: {
  worldId: string
  /** The kind of page, as its sheet is kept ("faction", "custom:<id>"): what the choices are remembered under. */
  kind: string
  /** "Factions": the file's name, and the count under the table. */
  many: string
  /** The pages of this kind (after the tag filter). */
  pages: Entity[]
  /** Every page the reader has, for links. */
  all: Entity[]
  /** The kind's sheet, for the GM in their own world; empty for players. */
  sheet: SheetField[]
  calendar?: WorldCalendar
  isGM: boolean
  /** The GM's own world: a link typed as plain words finds its page by name. */
  ownPages: boolean
  /** What's typed in the filter box, folded (matches names, summaries and the cells on show). */
  filter: (text: string) => boolean
}) {
  const byId = useMemo(() => new Map(all.map((p) => [p.id, p])), [all])
  const byName = useMemo(() => (ownPages ? nameIndex(all) : undefined), [all, ownPages])
  const columns = useMemo(() => columnsFor(pages, ownPages ? sheet : [], byId), [pages, sheet, ownPages, byId])
  const [saved, setSaved] = useState<Saved>(() => readSaved(worldId, kind))
  const [choosing, setChoosing] = useState(false)
  const save = (patch: Partial<Saved>) => {
    const next = { ...saved, ...patch }
    setSaved(next)
    try {
      localStorage.setItem(storeKey(worldId, kind), JSON.stringify(next))
    } catch {
      // Private browsing: the choice lasts until the screen is left.
    }
  }
  const start = useMemo(() => startColumns(columns, pages), [columns, pages])
  const shownIds = (saved.cols ?? start).filter((id) => columns.some((c) => c.id === id))
  const shown = shownIds.map((id) => columns.find((c) => c.id === id)!)
  const sortCol = saved.sort && saved.sort !== 'name' ? shown.find((c) => c.id === saved.sort) : undefined
  const groupCol = saved.group ? columns.find((c) => c.id === saved.group) : undefined

  const text = (p: Entity, c: Column) => cellText(p, c, byId, byName)
  const order = (p: Entity, c: Column) => (c.builtIn || c.kind === 'link' || c.kind === 'text' ? text(p, c).toLowerCase() || undefined : sortValue(detailIn(p, c), c.kind, calendar, c.field?.options))
  const rows = pages
    .filter((p) => filter(p.name) || filter(p.summary) || shown.some((c) => filter(text(p, c))))
    .sort((a, b) => {
      const by = sortCol ? compareSort(order(a, sortCol), order(b, sortCol), nameOrder) : 0
      // Pages with nothing in the column stay last whichever way it's sorted.
      const blank = sortCol ? Number(order(a, sortCol) === undefined) - Number(order(b, sortCol) === undefined) : 0
      return blank || (saved.desc ? -by : by) || (!sortCol && saved.desc ? -1 : 1) * nameOrder.compare(a.name, b.name)
    })

  // Grouped: a block of rows for each thing the column says, in the column's own order (a pick-list's order), nothing last.
  const groups = (() => {
    if (!groupCol) return [{ name: '', rows }]
    const found = new Map<string, { name: string; at: number | string | undefined; rows: Entity[] }>()
    for (const p of rows) {
      const name = cellText(p, groupCol, byId, byName)
      const g = found.get(name.toLowerCase()) ?? { name, at: name ? (groupCol.kind === 'pick' ? sortValue(detailIn(p, groupCol), 'pick', calendar, groupCol.field?.options) : name.toLowerCase()) : undefined, rows: [] }
      g.rows.push(p)
      found.set(name.toLowerCase(), g)
    }
    return [...found.values()].sort((a, b) => compareSort(a.at, b.at, nameOrder))
  })()

  // Columns worth grouping by: a pick-list, a tick box, a link, or words that repeat.
  const groupable = columns.filter((c) => {
    if (c.builtIn === 'summary' || c.builtIn === 'tags') return false
    if (c.kind === 'pick' || c.kind === 'check' || c.kind === 'link') return true
    const said = pages.map((p) => text(p, c).toLowerCase()).filter(Boolean)
    return c.kind === 'text' && said.length > 1 && new Set(said).size < said.length && new Set(said).size <= 12
  })

  const sortBy = (id: string) => save(saved.sort === id || (id === 'name' && !saved.sort) ? { desc: !saved.desc } : { sort: id, desc: false })
  const ariaSort = (id: string) => ((saved.sort ?? 'name') === id ? (saved.desc ? 'descending' : 'ascending') : undefined)
  const toggle = (id: string) => {
    const on = shownIds.includes(id) ? shownIds.filter((x) => x !== id) : columns.filter((c) => c.id === id || shownIds.includes(c.id)).map((c) => c.id)
    save({ cols: on, ...(saved.sort === id && !on.includes(id) ? { sort: undefined, desc: false } : {}) })
  }
  const download = () => {
    const lines = [['Name', ...shown.map((c) => c.label)], ...groups.flatMap((g) => g.rows.map((p) => [p.name, ...shown.map((c) => text(p, c))]))]
    const a = document.createElement('a')
    // The mark at the start tells spreadsheet programs the file is UTF-8, so accents and dashes survive.
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
    a.download = `${many.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Pages'}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const head = (id: string, label: string) => (
    <th key={id} scope="col" aria-sort={ariaSort(id)}>
      <button type="button" className="link sort-by" onClick={() => sortBy(id)} title={`Sort by ${label}`}>
        {label}
        {(saved.sort ?? 'name') === id && <Ico as={saved.desc ? ArrowDown : ArrowUp} />}
      </button>
    </th>
  )
  const cell = (p: Entity, c: Column) => {
    if (c.builtIn === 'summary') return <span className="page-table-long">{p.summary}</span>
    if (c.builtIn === 'tags')
      return (
        <span className="tags">
          {p.tags.map((t) => (
            <span key={t} className="tag">
              {t}
            </span>
          ))}
        </span>
      )
    if (c.builtIn === 'where') {
      const parent = p.parentId ? byId.get(p.parentId) : undefined
      return parent ? <Link to={pagePath(worldId, parent.id)}>{parent.name}</Link> : null
    }
    const d = detailIn(p, c)
    if (!d || !d.value.trim()) return null
    const lock = d.gm ? (
      <span className="cell-lock" title="Only you see this">
        <Ico as={Lock} />
        <span className="sr-only">Only you see this: </span>
      </span>
    ) : null
    const page = c.kind === 'link' || d.to ? linkedPage(d, byId, c.field ? byName : undefined) : undefined
    return (
      <>
        {lock}
        {page ? (
          <Link to={pagePath(worldId, page.id)}>{page.name}</Link>
        ) : c.kind === 'pick' ? (
          <span className={`tag pick-chip ${pickColour(c.field?.options, d.value) === undefined ? '' : `pick-${pickColour(c.field?.options, d.value)}`}`}>{d.value}</span>
        ) : c.kind === 'check' && isTicked(d.value) ? (
          <span className="ticked" title="Yes">
            <Ico as={Check} />
            <span className="sr-only">Yes</span>
          </span>
        ) : c.field?.kind === 'ticks' ? (
          <TickBoxes n={ticksOf(d.value, c.field.boxes).n} max={ticksOf(d.value, c.field.boxes).max || c.field.boxes || 3} label={c.label} />
        ) : (
          <span className={d.value.length > 60 ? 'page-table-long' : undefined}>{d.value}</span>
        )}
      </>
    )
  }

  return (
    <div className="page-table">
      <div className="row wrap page-table-tools">
        <button type="button" className="small" onClick={() => setChoosing(!choosing)} aria-expanded={choosing}>
          {choosing ? 'Done' : 'Columns'}
        </button>
        {groupable.length > 0 && (
          <label className="row small">
            <span className="muted">Group by</span>
            <select value={groupCol && groupable.includes(groupCol) ? groupCol.id : ''} onChange={(e) => save({ group: e.target.value || undefined })} aria-label="Group the rows by">
              <option value="">Nothing</option>
              {groupable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="small" onClick={download} disabled={!rows.length}>
          Download as a spreadsheet
        </button>
        <Help topic="pageTable" keep />
      </div>
      {choosing && (
        <fieldset className="page-table-columns">
          <legend className="sr-only">Columns to show</legend>
          {columns.map((c) => (
            <label key={c.id} className="row small">
              <input type="checkbox" checked={shownIds.includes(c.id)} onChange={() => toggle(c.id)} /> {c.label}
            </label>
          ))}
          {columns.length === 0 && <span className="muted small">These pages have no details yet. Add some on a page, or give every page of this kind the same ones in World settings › Sheets and pages.</span>}
          {saved.cols && (
            <button type="button" className="link small" onClick={() => save({ cols: undefined })}>
              Back to the usual columns
            </button>
          )}
        </fieldset>
      )}
      {rows.length === 0 ? (
        <p className="muted">Nothing matches.</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={`${many} as a table`}>
          <table>
            <thead>
              <tr>
                {head('name', 'Name')}
                {shown.map((c) => head(c.id, c.label))}
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.name || '-'}>
                {groupCol && (
                  <tr className="page-table-group">
                    <th colSpan={shown.length + 1} scope="colgroup">
                      {g.name || `No ${groupCol.label.toLowerCase()}`} <span className="muted">· {g.rows.length}</span>
                    </th>
                  </tr>
                )}
                {g.rows.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">
                      <Link to={pagePath(worldId, p.id)}>{p.name}</Link> {isGM && <SeenMark entity={p} />}
                    </th>
                    {shown.map((c) => (
                      <td key={c.id}>{cell(p, c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      <p className="muted small">
        {rows.length === pages.length ? `${rows.length} ${rows.length === 1 ? 'page' : 'pages'}.` : `${rows.length} of ${pages.length}.`} Click a heading to sort by it, and a name to open its page.
        {isGM && rows.some((p) => shown.some((c) => detailIn(p, c)?.gm)) && (
          <>
            {' '}
            <Ico as={Lock} /> marks a detail only you see.
          </>
        )}
      </p>
    </div>
  )
}
