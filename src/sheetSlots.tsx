import { useMemo, useState } from 'react'
import { CalendarBlank, Eye, Lock } from '@phosphor-icons/react'
import { CalDateInput, formatDate } from './calendar'
import type { Detail, Entity, SheetField, WorldCalendar } from './db'
import { isTicked, linkedPage, TICKED, withValue } from './details'
import { Ico } from './icons'
import { nameIndex } from './links'
import { PagePicker } from './PagePicker'
import { isField, sheetDetails, sheetGroups, sheetKindOf, ticksOf, ticksText, trackOf, trackText } from './sheetSetup'
import './sheetSetup.css'

/** Which of a page's details each sheet field uses (the first one it finds by name), by detail index. */
export function sheetMatches(details: Detail[], sheet: SheetField[]) {
  const used = new Map<number, SheetField>()
  for (const x of sheet) {
    const i = details.findIndex((d, j) => !used.has(j) && isField(x, d.key))
    if (i >= 0) used.set(i, x)
  }
  return used
}

/**
 * A page's details as it shows them: with a sheet that has headings, the sheet's details in the
 * sheet's order under their headings, and any other detail the page has before the first heading;
 * otherwise just as the page keeps them.
 */
export function detailsUnderHeadings(details: Detail[], sheet: SheetField[]): { name: string; details: Detail[] }[] {
  const groups = sheetGroups(sheet)
  if (!groups.some((g) => g.name)) return [{ name: '', details }]
  const matches = sheetMatches(details, sheet)
  const of = (x: SheetField) => [...matches.entries()].filter(([, y]) => y === x).map(([i]) => details[i])
  const out = groups.map((g) => ({ name: g.name, details: g.fields.flatMap(of) }))
  const other = details.filter((_, i) => !matches.has(i))
  if (out[0]?.name === '') out[0].details.push(...other)
  else out.unshift({ name: '', details: other })
  return out.filter((g) => g.details.length)
}

/**
 * The page's sheet in the editor: each detail of its kind's sheet, under its heading, ready to fill
 * in. Typing into one the page doesn't have yet adds it (locked, if the sheet says GM only); emptying
 * it takes it off again, so a page only keeps the details it has. `pages` are the pages a link can
 * point at, and `calendar` the world's, for dates.
 */
export function SheetSlots({
  details,
  sheet,
  onChange,
  pages = [],
  calendar,
  building = false,
}: {
  details: Detail[]
  sheet: SheetField[]
  onChange: (next: Detail[]) => void
  pages?: Entity[]
  calendar?: WorldCalendar
  building?: boolean
}) {
  if (!sheetDetails(sheet).length) return null
  const matches = sheetMatches(details, sheet)
  const indexOf = (x: SheetField) => [...matches.entries()].find(([, y]) => y === x)?.[0]
  const write = (x: SheetField, value: string, more?: Pick<Detail, 'to' | 'when'>) => {
    const i = indexOf(x)
    if (i === undefined) {
      if (value.trim()) onChange([...details, withValue({ key: x.name, value: '', ...(x.gm ? { gm: true } : {}) }, value, more)])
      return
    }
    if (!value.trim()) onChange(details.filter((_, j) => j !== i))
    else onChange(details.map((d, j) => (j === i ? withValue(d, value, more) : d)))
  }
  const lock = (i: number) => onChange(details.map((d, j) => (j === i ? { ...d, gm: !d.gm || undefined } : d)))
  return (
    <div className="sheet-slots" role="group" aria-label="Sheet">
      {sheetGroups(sheet).map((g, n) =>
        g.fields.length === 0 ? null : (
          <div key={`${n}-${g.name}`} className="sheet-slots">
            {g.name && <div className="label sheet-group-name">{g.name}</div>}
            {g.fields.map((x) => {
              const i = indexOf(x)
              const d = i === undefined ? undefined : details[i]
              return (
                <div key={x.name} className={`sheet-slot ${d ? '' : 'missing'} ${(d?.gm ?? x.gm) ? 'gm-field' : ''}`}>
                  <span className="sheet-slot-name">{d && d.key !== x.name ? `${x.name} (${d.key})` : x.name}</span>
                  <SlotInput x={x} detail={d} onChange={(v, more) => write(x, v, more)} pages={pages} calendar={calendar} />
                  {d ? (
                    <button
                      type="button"
                      className={`ghost field-lock ${d.gm ? 'on' : ''}`}
                      title={
                        building
                          ? d.gm
                            ? 'Private: only you see this detail. Click to make it public with the page.'
                            : 'Public with the page. Click to keep this detail private.'
                          : d.gm
                            ? 'GM only: players never see this. Click so players know it once the page is revealed.'
                            : 'Players know this once the page is revealed. Click to make it GM only.'
                      }
                      aria-label={d.gm ? `${x.name}: ${building ? 'Private' : 'GM only'}` : `${x.name}: ${building ? 'public' : 'players know'}`}
                      aria-pressed={!!d.gm}
                      onClick={() => lock(i!)}
                    >
                      <Ico as={d.gm ? Lock : Eye} />
                    </button>
                  ) : (
                    <span className="muted small" title={x.gm ? (building ? 'Starts private' : 'Starts GM only') : 'Not on this page yet'}>
                      {x.gm ? <Ico as={Lock} /> : ''}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        ),
      )}
    </div>
  )
}

const noEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && e.preventDefault()

type SlotProps = { x: SheetField; detail?: Detail; onChange: (v: string, more?: Pick<Detail, 'to' | 'when'>) => void; pages: Entity[]; calendar?: WorldCalendar }

function SlotInput({ x, detail, onChange, pages, calendar }: SlotProps) {
  const value = detail?.value ?? ''
  if (x.kind === 'track') {
    const t = trackOf(value)
    return (
      <span className="track-inputs">
        <input inputMode="numeric" value={t.now} placeholder="now" aria-label={`${x.name}: now`} onKeyDown={noEnter} onChange={(e) => onChange(trackText(e.target.value, t.max))} />
        <span className="muted">/</span>
        <input inputMode="numeric" value={t.max} placeholder="most" aria-label={`${x.name}: most`} onKeyDown={noEnter} onChange={(e) => onChange(trackText(t.now, e.target.value))} />
      </span>
    )
  }
  if (x.kind === 'ticks') {
    const t = ticksOf(value, x.boxes)
    return <TickBoxes n={t.n} max={t.max || x.boxes || 3} label={x.name} onSet={(n) => onChange(n || value ? ticksText(n, t.max || x.boxes || 3) : '')} />
  }
  if (x.kind === 'link') return <LinkSlot x={x} detail={detail} onChange={onChange} pages={pages} />
  if (x.kind === 'date') return <DateSlot x={x} detail={detail} onChange={onChange} calendar={calendar} />
  if (x.kind === 'pick') {
    const options = x.options ?? []
    const other = value.trim() && !options.some((o) => o.toLowerCase() === value.trim().toLowerCase())
    return (
      <select value={other ? value : (options.find((o) => o.toLowerCase() === value.trim().toLowerCase()) ?? '')} aria-label={x.name} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not said</option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
        {other && <option value={value}>{value} (not on the list)</option>}
      </select>
    )
  }
  if (x.kind === 'check')
    return (
      <span className="check-slot">
        <input type="checkbox" checked={isTicked(value)} aria-label={x.name} onChange={(e) => onChange(e.target.checked ? TICKED : '')} />
        <span className="muted small">{isTicked(value) ? 'Yes' : value.trim() ? value : 'No'}</span>
      </span>
    )
  if (x.kind === 'long') return <textarea rows={2} value={value} aria-label={x.name} onChange={(e) => onChange(e.target.value)} />
  return <input inputMode={x.kind === 'number' ? 'numeric' : undefined} value={value} aria-label={x.name} onKeyDown={noEnter} onChange={(e) => onChange(e.target.value)} />
}

/** A link to a page: find it by typing. The sheet's kind of page comes first in the list; typing finds any page. */
function LinkSlot({ x, detail, onChange, pages }: Omit<SlotProps, 'calendar'>) {
  const byId = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages])
  const byName = useMemo(() => nameIndex(pages), [pages])
  const offered = useMemo(() => (x.of ? [...pages.filter((p) => sheetKindOf(p) === x.of), ...pages.filter((p) => sheetKindOf(p) !== x.of)] : pages), [pages, x.of])
  const page = detail ? linkedPage(detail, byId, byName) : undefined
  const written = detail && !page ? detail.value.trim() : ''
  return (
    <span className="link-slot">
      <PagePicker entities={offered} value={page?.id ?? ''} onPick={(id) => onChange(byId.get(id)?.name ?? '', { to: id || undefined })} placeholder="Find a page…" label={x.name} />
      {written && <span className="muted small">Written as “{written}”, which isn’t a page here. Pick a page to link it.</span>}
      {page && page.visibility === 'gm' && !detail?.gm && <span className="muted small">{page.name} is hidden, so this detail stays hidden too until that page is shown.</span>}
    </span>
  )
}

/** A date: written however you like, or picked on the world's calendar (which is what sorts it exactly). */
function DateSlot({ x, detail, onChange, calendar }: Omit<SlotProps, 'pages'>) {
  const [picking, setPicking] = useState(false)
  const value = detail?.value ?? ''
  return (
    <span className="date-slot">
      <span className="row">
        <input value={value} aria-label={x.name} placeholder={calendar?.era ? `e.g. 1742 ${calendar.era}` : 'e.g. 1742, or 12 Highsun 1742'} onKeyDown={noEnter} onChange={(e) => onChange(e.target.value)} />
        {calendar && (
          <button type="button" className={`ghost ${picking || detail?.when ? 'on' : ''}`} aria-label={`${x.name}: pick on the calendar`} aria-expanded={picking} title="Pick the day on your calendar" onClick={() => setPicking((p) => !p)}>
            <Ico as={CalendarBlank} />
          </button>
        )}
      </span>
      {calendar && picking && <CalDateInput calendar={calendar} value={detail?.when} onChange={(when) => onChange(when ? formatDate(calendar, when, false) : '', { when })} />}
    </span>
  )
}

/**
 * Tick boxes ("2 / 6"): a row of small squares. With onSet they can be tapped: a box ticks it and
 * every one before it, and tapping the last ticked box takes one off.
 */
export function TickBoxes({ n, max, label, onSet, busy }: { n: number; max: number; label: string; onSet?: (n: number) => void; busy?: boolean }) {
  const boxes = Array.from({ length: Math.max(0, Math.min(20, max)) }, (_, i) => i)
  if (!onSet)
    return (
      <span className="tick-boxes" role="img" aria-label={`${label}: ${n} of ${max}`} title={`${n} of ${max}`}>
        {boxes.map((i) => (
          <span key={i} className={`tick-box ${i < n ? 'on' : ''}`} />
        ))}
      </span>
    )
  return (
    <span className="tick-boxes tappable" role="group" aria-label={`${label}: ${n} of ${max}`}>
      {boxes.map((i) => (
        <button
          key={i}
          type="button"
          className={`tick-box ${i < n ? 'on' : ''}`}
          disabled={busy}
          aria-pressed={i < n}
          aria-label={`${label} ${i + 1}`}
          onClick={() => onSet(i + 1 === n ? i : i + 1)}
        />
      ))}
    </span>
  )
}
