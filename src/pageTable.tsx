import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, Check, Funnel, Lock } from '@phosphor-icons/react'
import type { Detail, Entity, SheetField, WorldCalendar } from './db'
import { columnKindOf, compareSort, guessColumnKind, isTicked, linkedPage, pickColour, sortValue, type ColumnKind } from './details'
import { saveFile } from './saveFile'
import { detailKey } from './encounters'
import { Help } from './help'
import { Ico } from './icons'
import { nameIndex } from './links'
import { pagePath } from './paths'
import { SeenMark } from './reveal'
import { detailFor, sheetDetails, ticksOf } from './sheetSetup'
import { TickBoxes } from './sheetSlots'
import { finishKeeping, keepChoices, passes, type TableChoices } from './tableChoices'
import { fold, nameOrder } from './text'
import { TagLink } from './tagLinks'
import './pageTable.css'

/**
 * A kind of page as a table: a row for each page, a column for each detail. The columns come from
 * the kind's sheet (World settings › Kinds of page) and from whatever details its pages have, so it
 * works with no setting up; a sheet makes links, dates and pick-lists sort and show as what they
 * are. Which columns show, the sorting, the grouping and a filter on any column are remembered for
 * each kind (src/tableChoices.ts): with the world for its owner, on the device for a player.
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
  builtIn?: 'summary' | 'tags' | 'where' | 'kind'
}

type Saved = TableChoices

/** Every column the pages could have: the sheet's details, then other details by how many pages have them, then summary, tags and where it sits. */
function columnsFor(pages: Entity[], sheet: SheetField[], byId: Map<string, Entity>, kinds = false): Column[] {
  // Pages of many kinds together (what an import brought in): which kind each is comes first.
  const out: Column[] = kinds ? [{ id: 'b:kind', label: 'Kind', kind: 'text', builtIn: 'kind' }] : []
  out.push(...sheetDetails(sheet).map((x) => ({ id: `d:${detailKey(x.name)}`, label: x.name, kind: columnKindOf(x) ?? 'text', field: x }) satisfies Column))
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
  // Beside a detail called Where, the page it is filed inside says so (PAGES-7: no two columns called Where).
  if (pages.some((p) => p.parentId && byId.has(p.parentId))) out.push({ id: 'b:where', label: out.some((c) => fold(c.label) === 'where') ? 'Filed inside' : 'Where', kind: 'link', builtIn: 'where' })
  return out
}

/** The columns a table starts with: the sheet's (not its paragraphs), else the details most pages have, else summary and tags. Five at most. */
function startColumns(all: Column[], pages: Entity[]) {
  // A sheet's column only when some page has filled it: never a row of empty ones (PAGES-7).
  const filled = (c: Column) => pages.some((p) => !!detailIn(p, c)?.value.trim())
  const sheet = all.filter((c) => c.field && c.field.kind !== 'long' && filled(c))
  const common = all.filter((c) => c.key && pages.filter((p) => p.fields.some((f) => detailKey(f.key) === c.key && f.value.trim())).length >= Math.max(1, Math.ceil(pages.length / 3)))
  const picked = [...sheet, ...(sheet.length < 3 ? common : [])].slice(0, 5)
  const kind = all.filter((c) => c.builtIn === 'kind')
  if (kind.length) return [...kind, ...all.filter((c) => c.builtIn === 'summary' || c.builtIn === 'tags' || c.builtIn === 'where')].map((c) => c.id)
  return (picked.length ? picked : all.filter((c) => c.builtIn === 'summary' || c.builtIn === 'tags')).map((c) => c.id)
}

const detailIn = (p: Entity, c: Column) => (c.field ? detailFor(p, c.field) : c.key ? p.fields.find((f) => detailKey(f.key) === c.key) : undefined)

/** What a cell says in words: for sorting by, searching, grouping and the spreadsheet. */
function cellText(p: Entity, c: Column, byId: Map<string, Entity>, byName?: Map<string, Entity>, kindOf?: (p: Entity) => string) {
  if (c.builtIn === 'kind') return kindOf?.(p) ?? ''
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
  kept,
  picks,
  kindOf,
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
  /** The choices to start from (the owner's from the world, else this device's). */
  kept: TableChoices
  /**
   * For the owner: ticking rows. Given the pages ticked (of the rows on show) and a way to untick
   * them all, it draws what can be done with them together (src/pageTablePicks.tsx).
   */
  picks?: (ticked: Entity[], clear: () => void) => ReactNode
  /** Pages of many kinds in one table: each one's kind in words, in a column of its own. What is chosen in such a table isn't kept: the next one holds other pages. */
  kindOf?: (p: Entity) => string
}) {
  const byId = useMemo(() => new Map(all.map((p) => [p.id, p])), [all])
  const byName = useMemo(() => (ownPages ? nameIndex(all) : undefined), [all, ownPages])
  // Words that are exactly the name of a page the reader has link to it (PAGES-14).
  const named = useMemo(() => nameIndex(all), [all])
  const columns = useMemo(() => columnsFor(pages, ownPages ? sheet : [], byId, !!kindOf), [pages, sheet, ownPages, byId, kindOf])
  // What was chosen here wins for as long as the table is open; until then, what was kept.
  const [chosen, setChosen] = useState<Saved>()
  const saved = chosen ?? kept
  const [choosing, setChoosing] = useState(false)
  const [filtering, setFiltering] = useState(() => Object.keys(kept.filters ?? {}).length > 0)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set())
  // A choice made a moment before this screen was last left may not have reached the world yet.
  useEffect(() => {
    if (ownPages && !kindOf) finishKeeping(worldId, kind)
  }, [ownPages, worldId, kind, kindOf])
  const save = (patch: Partial<Saved>) => {
    const next = { ...saved, ...patch }
    setChosen(next)
    if (!kindOf) void keepChoices(worldId, kind, next, ownPages)
  }
  const start = useMemo(() => startColumns(columns, pages), [columns, pages])
  const shownIds = (saved.cols ?? start).filter((id) => columns.some((c) => c.id === id))
  const shown = shownIds.map((id) => columns.find((c) => c.id === id)!)
  const sortCol = saved.sort && saved.sort !== 'name' ? shown.find((c) => c.id === saved.sort) : undefined
  const groupCol = saved.group ? columns.find((c) => c.id === saved.group) : undefined

  const text = (p: Entity, c: Column) => cellText(p, c, byId, byName, kindOf)
  const order = (p: Entity, c: Column) => (c.builtIn || c.kind === 'link' || c.kind === 'text' ? text(p, c).toLowerCase() || undefined : sortValue(detailIn(p, c), c.kind, calendar, c.field?.options))
  // A filter on a column counts only while its column shows (the name always does).
  const filters = Object.fromEntries(Object.entries(saved.filters ?? {}).filter(([id]) => id === 'name' || shownIds.includes(id)))
  const filtered = Object.keys(filters).length
  const setFilter = (id: string, v: string) => {
    const next = { ...filters }
    if (v) next[id] = v
    else delete next[id]
    save({ filters: Object.keys(next).length ? next : undefined })
  }
  const rows = pages
    .filter((p) => filter(p.name) || filter(p.summary) || shown.some((c) => filter(text(p, c))))
    .filter((p) => passes(p.name, filters.name, fold) && shown.every((c) => passes(text(p, c), filters[c.id], fold)))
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
      const name = text(p, groupCol)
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
    // A column that goes takes its filter with it: a filter nobody can see would hide rows for no reason on show.
    const kept = Object.fromEntries(Object.entries(filters).filter(([k]) => k === 'name' || on.includes(k)))
    save({ cols: on, filters: Object.keys(kept).length ? kept : undefined, ...(saved.sort === id && !on.includes(id) ? { sort: undefined, desc: false } : {}) })
  }
  // What a column's filter offers: the things it says, when they are few (a pick-list, a tick box, a realm), else a box to type in.
  const choicesOf = (c: Column) => {
    if (c.builtIn === 'summary' || c.builtIn === 'tags') return undefined
    const said = [...new Set(pages.map((p) => text(p, c)).filter(Boolean))]
    if (c.kind !== 'pick' && c.kind !== 'check' && c.kind !== 'link' && !(c.kind === 'text' && said.length <= 8 && said.length < pages.length)) return undefined
    if (said.length > 40) return undefined
    const at = (v: string) => (c.kind === 'pick' ? (c.field?.options ?? []).findIndex((o) => o.toLowerCase() === v.toLowerCase()) : -1)
    return said.sort((a, b) => (at(a) < 0 ? 1e9 : at(a)) - (at(b) < 0 ? 1e9 : at(b)) || nameOrder.compare(a, b))
  }
  const filterBox = (id: string, label: string, choices?: string[]) => {
    const v = filters[id] ?? ''
    return choices ? (
      <select value={v.startsWith('=') ? v : ''} onChange={(e) => setFilter(id, e.target.value)} aria-label={`Filter by ${label}`} className={v ? 'on' : undefined}>
        <option value="">All</option>
        {/* A filter kept from before stays in the list, even when no page says that any more. */}
        {(v.length > 1 && v.startsWith('=') && !choices.includes(v.slice(1)) ? [...choices, v.slice(1)] : choices).map((x) => (
          <option key={x} value={`=${x}`}>
            {x}
          </option>
        ))}
        <option value="=">Nothing written</option>
      </select>
    ) : (
      <input type="search" value={v.startsWith('=') ? '' : v} onChange={(e) => setFilter(id, e.target.value.replace(/^=+/, ''))} placeholder="has…" aria-label={`Filter by ${label}`} className={v ? 'on' : undefined} />
    )
  }
  // Ticked rows: only ever the ones on show, so nothing is changed that can't be seen.
  const onShow = new Set(rows.map((p) => p.id))
  // A row a filter hides, or that is gone, is let go for good: it doesn't come back ticked when the filter lifts.
  if ([...ticked].some((id) => !onShow.has(id))) setTicked(new Set([...ticked].filter((id) => onShow.has(id))))
  const tickedRows = picks ? rows.filter((p) => ticked.has(p.id)) : []
  const tick = (id: string, on: boolean) => {
    const next = new Set([...ticked].filter((x) => onShow.has(x)))
    if (on) next.add(id)
    else next.delete(id)
    setTicked(next)
  }
  const allTicked = rows.length > 0 && tickedRows.length === rows.length
  const download = () => {
    const lines = [['Name', ...shown.map((c) => c.label)], ...groups.flatMap((g) => g.rows.map((p) => [p.name, ...shown.map((c) => text(p, c))]))]
    // The mark at the start tells spreadsheet programs the file is UTF-8, so accents and dashes survive.
    const csv = new Blob(['﻿' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
    void saveFile(csv, `${many.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Pages'}.csv`)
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
    if (c.builtIn === 'kind') return kindOf?.(p)
    if (c.builtIn === 'summary') return <span className="page-table-long">{p.summary}</span>
    if (c.builtIn === 'tags')
      return (
        <span className="tags">
          {p.tags.map((t) => (
            <TagLink key={t} worldId={worldId} tag={t} />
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
    const page =
      c.kind === 'link' || d.to
        ? linkedPage(d, byId, c.field ? byName : undefined)
        : c.kind === 'text' && !c.field?.kind?.match(/pick|check|ticks/)
          ? (() => {
              const x = named.get(d.value.trim().toLowerCase())
              return x && x.id !== p.id ? x : undefined
            })()
          : undefined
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
          <span className={d.value.length > 60 ? 'page-table-long' : 'page-table-short'} title={d.value.length > 24 ? d.value : undefined}>{d.value}</span>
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
        <button type="button" className={`small ${filtered ? 'on' : ''}`} onClick={() => setFiltering(!filtering)} aria-expanded={filtering}>
          <Ico as={Funnel} /> {filtered ? `Filters (${filtered})` : 'Filters'}
        </button>
        {filtered > 0 && (
          <button type="button" className="link small" onClick={() => save({ filters: undefined })}>
            Clear filters
          </button>
        )}
        <button type="button" className="small" onClick={download} disabled={!rows.length}>
          Download as a spreadsheet
        </button>
        <Help topic="pageTable" keep />
      </div>
      {picks && tickedRows.length > 0 && picks(tickedRows, () => setTicked(new Set()))}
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
      {rows.length === 0 && !filtering ? (
        <p className="muted">Nothing matches.</p>
      ) : (
        <div className="table-scroll" tabIndex={0} role="region" aria-label={`${many} as a table`}>
          <table>
            <thead>
              <tr>
                {picks && (
                  <th scope="col" className="page-table-tick">
                    <input type="checkbox" checked={allTicked} onChange={(e) => setTicked(new Set(e.target.checked ? rows.map((p) => p.id) : []))} aria-label={allTicked ? 'Untick every page' : `Tick all ${rows.length} pages on show`} />
                  </th>
                )}
                {head('name', 'Name')}
                {shown.map((c) => head(c.id, c.label))}
              </tr>
              {filtering && (
                <tr className="page-table-filters">
                  {picks && <td />}
                  <td>{filterBox('name', 'Name')}</td>
                  {shown.map((c) => (
                    <td key={c.id}>{filterBox(c.id, c.label, choicesOf(c))}</td>
                  ))}
                </tr>
              )}
            </thead>
            {rows.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={shown.length + 1 + (picks ? 1 : 0)} className="muted">
                    Nothing matches.
                  </td>
                </tr>
              </tbody>
            )}
            {groups.map((g) => (
              <tbody key={g.name || '-'}>
                {groupCol && (
                  <tr className="page-table-group">
                    <th colSpan={shown.length + 1 + (picks ? 1 : 0)} scope="colgroup">
                      {g.name || `No ${groupCol.label.toLowerCase()}`} <span className="muted">· {g.rows.length}</span>
                    </th>
                  </tr>
                )}
                {g.rows.map((p) => (
                  <tr key={p.id} className={ticked.has(p.id) ? 'ticked-row' : undefined}>
                    {picks && (
                      <td className="page-table-tick">
                        <input type="checkbox" checked={ticked.has(p.id)} onChange={(e) => tick(p.id, e.target.checked)} aria-label={`Tick ${p.name}`} />
                      </td>
                    )}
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
        {rows.length === pages.length ? `${rows.length} ${rows.length === 1 ? 'page' : 'pages'}.` : `${rows.length} of ${pages.length}.`} Press a heading to sort by it, and a name to open its page.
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
