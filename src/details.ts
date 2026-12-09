import { toDays } from './calendar'
import type { Detail, Entity, SheetField, WorldCalendar } from './db'
import { yearsIn, yearStart } from './timelineScale'

/**
 * Details that are more than a word or two: a link to a page, a date, one of a short list, yes or
 * no (the kinds a sheet can give them: src/sheetSetup.ts). Every detail still reads as plain text
 * (`value`); a link also keeps the page's id (`to`) and a calendar date its day (`when`), which is
 * what lets a link be followed, a date be sorted, and the server leave a link out for a player who
 * can't see its page.
 */

/** What a ticked "yes or no" detail says. Unticked, the page doesn't keep the detail. */
export const TICKED = 'Yes'

/** Whether a "yes or no" detail is ticked, however it was typed. */
export const isTicked = (value: string | undefined) => /^(yes|y|true|x|✓|✔|1|on|ticked)$/i.test((value ?? '').trim())

/**
 * The details a player gets of a page: none marked GM only, and no link to a page they can't see
 * (`seen` says whether they have a page). public.player_view does the same on the server; this is
 * for the GM's "view as player" and for anything made for players on the GM's device.
 */
export const playersDetails = (fields: Detail[], seen: (id: string) => boolean) => fields.filter((f) => !f.gm && (!f.to || seen(f.to)))

/**
 * The page a link detail points at, among the pages the reader has: by its id, or (a link typed
 * as plain text, or brought in from a file) by the name written, when `byName` is given.
 */
export function linkedPage(d: Pick<Detail, 'to' | 'value'>, byId: Map<string, Entity>, byName?: Map<string, Entity>) {
  if (d.to) return byId.get(d.to)
  const name = d.value.trim().replace(/^\[\[|\]\]$/g, '').trim().toLowerCase()
  return name ? byName?.get(name) : undefined
}

/**
 * A detail with a new value. The page it linked to and its calendar day go unless they're given
 * again, so a detail someone retypes as plain words is never still a link underneath.
 */
export function withValue(d: Detail, value: string, more: Pick<Detail, 'to' | 'when'> = {}): Detail {
  const { to: _to, when: _when, ...rest } = d
  return { ...rest, value, ...(more.to ? { to: more.to } : {}), ...(more.when ? { when: more.when } : {}) }
}

/**
 * Details as they're saved: one the sheet says is a link, written as plain words that name a page,
 * becomes a real link to it (`isLink` says which details the sheet treats as links). That is what
 * keeps the page's name from a player who can't see it, and lets the link follow a rename.
 */
export function adoptLinks(fields: Detail[], isLink: (key: string) => boolean, byName: Map<string, Entity>): Detail[] {
  let changed = false
  const out = fields.map((f) => {
    if (f.to || !f.value.trim() || !isLink(f.key)) return f
    const page = linkedPage(f, new Map(), byName)
    if (!page) return f
    changed = true
    return { ...f, value: page.name, to: page.id }
  })
  return changed ? out : fields
}

/** How a table column is sorted and shown: a sheet's kind, or a guess from what the pages hold. */
export type ColumnKind = 'text' | 'number' | 'date' | 'link' | 'pick' | 'check' | 'ticks'

/** The kind of column a sheet field makes. */
export const columnKindOf = (x: SheetField | undefined): ColumnKind | undefined =>
  !x ? undefined : x.kind === 'track' ? 'number' : x.kind === 'long' || x.kind === 'heading' ? 'text' : x.kind

/** With no sheet to say: a column of calendar dates is dates, of links is links, of numbers is numbers, else words. */
export function guessColumnKind(details: Detail[]): ColumnKind {
  const filled = details.filter((d) => d.value.trim())
  if (!filled.length) return 'text'
  if (filled.some((d) => d.when)) return 'date'
  if (filled.some((d) => d.to)) return 'link'
  if (filled.every((d) => /^\s*[-−+]?\d/.test(d.value))) return 'number'
  return 'text'
}

/**
 * Where a detail sorts in its column: a number for numbers, dates (days on the world's calendar,
 * or the first year written) and ticks; lower-case words otherwise. Undefined sorts last.
 */
export function sortValue(d: Detail | undefined, kind: ColumnKind, calendar: WorldCalendar | undefined, options?: string[]): number | string | undefined {
  if (!d || !d.value.trim()) return undefined
  const v = d.value.trim()
  if (kind === 'number' || kind === 'ticks') {
    const m = v.replace(/,(?=\d{3}\b)/g, '').match(/[-−]?\d+(\.\d+)?/)
    return m ? Number(m[0].replace('−', '-')) : undefined
  }
  if (kind === 'date') {
    if (d.when && calendar) return toDays(calendar, d.when)
    const y = yearsIn(v, calendar)
    const year = y.from ?? y.to
    return year === undefined ? undefined : yearStart(calendar, year)
  }
  if (kind === 'check') return isTicked(v) ? 0 : 1
  if (kind === 'pick' && options?.length) {
    const i = options.findIndex((o) => o.toLowerCase() === v.toLowerCase())
    return i < 0 ? options.length : i
  }
  return v.toLowerCase()
}

/** Compares two sort values: numbers by size, words by the alphabet (numbers inside them by size), nothing last. */
export function compareSort(a: number | string | undefined, b: number | string | undefined, order: Intl.Collator) {
  if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return order.compare(String(a), String(b))
}

/** A colour for a pick-list choice, by its place in the list (the same six the timeline's bars use). */
export const PICK_COLOURS = 6
export const pickColour = (options: string[] | undefined, value: string) => {
  const i = (options ?? []).findIndex((o) => o.toLowerCase() === value.trim().toLowerCase())
  return i < 0 ? undefined : i % PICK_COLOURS
}
